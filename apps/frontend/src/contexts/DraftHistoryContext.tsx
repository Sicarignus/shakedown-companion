import {
    Accessor,
    JSXElement,
    createContext,
    createMemo,
    createSignal,
    useContext,
} from "solid-js";
import { del, get, set } from "idb-keyval";
import { analyzeDraft } from "@draftgap/core/src/draft/analysis";
import { Role } from "@draftgap/core/src/models/Role";
import {
    DraftHistoryEntry,
    DraftHistoryResult,
    DraftHistorySlot,
    MAX_DRAFT_HISTORY_ENTRIES,
    PostGamePlayerLike,
    SummonerIdentityLike,
    addDraftHistoryEntry,
    extractLockedHistorySlots,
    isCompleteLocked5v5,
    normalizeBanSlots,
    recalculateHistoryEntryScore,
    reconcileDraftHistoryResult,
    resolvePostGameEntryRolesAndRecalculate,
    resolveTeamRolesWithSmite,
    toggleDraftHistoryResult,
    updateHistorySlotRoleWithSwap,
} from "@draftgap/core/src/draft/history";
import { useDataset } from "./DatasetContext";
import { useDraft } from "./DraftContext";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { createErrorToast, createSuccessToast } from "../utils/toast";

export const DRAFT_HISTORY_STORAGE_KEY = "shakedown-draft-history";

function generateEntryId() {
    if (
        typeof crypto !== "undefined" &&
        typeof crypto.randomUUID === "function"
    ) {
        return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeStoredEntries(raw: unknown): DraftHistoryEntry[] {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter(
            (item): item is DraftHistoryEntry =>
                Boolean(item) &&
                typeof item === "object" &&
                typeof (item as DraftHistoryEntry).id === "string" &&
                typeof (item as DraftHistoryEntry).createdAt === "string" &&
                Array.isArray((item as DraftHistoryEntry).allyTeam) &&
                Array.isArray((item as DraftHistoryEntry).opponentTeam),
        )
        .slice(0, MAX_DRAFT_HISTORY_ENTRIES);
}

function slotsToTeamComp(
    slots: readonly DraftHistorySlot[],
    fallbackComp: ReadonlyMap<Role, string>,
) {
    const comp = new Map<Role, string>();
    const fallbackRoleByKey = new Map<string, Role>();
    for (const [role, key] of fallbackComp.entries()) {
        fallbackRoleByKey.set(key, role);
    }

    for (const slot of slots) {
        const resolvedRole = slot.role ?? fallbackRoleByKey.get(slot.championKey);
        if (resolvedRole !== undefined && !comp.has(resolvedRole)) {
            comp.set(resolvedRole, slot.championKey);
        }
    }
    return comp;
}

export function createDraftHistoryContext() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { allyTeam, opponentTeam, bans, loadDraftFromHistory } = useDraft();
    const {
        allyTeamComp,
        opponentTeamComp,
        allyDraftAnalysis,
        draftAnalysisConfig,
    } = useDraftAnalysis();

    const [entries, setEntries] = createSignal<DraftHistoryEntry[]>([]);
    const [isHydrated, setIsHydrated] = createSignal(false);
    const [loadedEntryId, setLoadedEntryId] = createSignal<string | undefined>();

    const loadedEntry = createMemo(() => {
        const id = loadedEntryId();
        return id ? entries().find((e) => e.id === id) : undefined;
    });

    const clearLoadedEntry = () => setLoadedEntryId(undefined);

    let writeQueue: Promise<void> = Promise.resolve();
    const persistEntries = (nextEntries: DraftHistoryEntry[]) => {
        writeQueue = writeQueue
            .then(() => set(DRAFT_HISTORY_STORAGE_KEY, nextEntries))
            .catch((err) => {
                console.error("Failed to persist draft history:", err);
            });
        return writeQueue;
    };

    const hydrationPromise = get<unknown>(DRAFT_HISTORY_STORAGE_KEY)
        .then((stored) => {
            setEntries(sanitizeStoredEntries(stored));
        })
        .catch((err) => {
            console.error("Failed to load draft history:", err);
        })
        .finally(() => {
            setIsHydrated(true);
        });

    const buildEntrySnapshot = (
        source: "auto" | "manual",
        result: DraftHistoryResult,
        gameId?: number,
        smiteInfo?: {
            allySmiteKeys: ReadonlySet<string>;
            opponentSmiteKeys: ReadonlySet<string>;
            allySelectedPositions?: ReadonlyMap<string, Role>;
            opponentSelectedPositions?: ReadonlyMap<string, Role>;
        },
    ): DraftHistoryEntry | undefined => {
        if (!isLoaded()) return undefined;
        const currDataset = dataset()!;
        const fullDataset = dataset30Days()!;

        const allyComp = allyTeamComp();
        const enemyComp = opponentTeamComp();
        let allySlots = extractLockedHistorySlots(allyTeam, allyComp);
        let enemySlots = extractLockedHistorySlots(opponentTeam, enemyComp);

        if (source === "auto" && (allySlots.length !== 5 || enemySlots.length !== 5)) {
            return undefined;
        }
        if (allySlots.length === 0 && enemySlots.length === 0) {
            return undefined;
        }

        let roleSource: DraftHistoryEntry["roleSource"] =
            source === "auto" ? "champ_select" : "manual";

        if (
            smiteInfo &&
            (smiteInfo.allySmiteKeys.size > 0 ||
                smiteInfo.opponentSmiteKeys.size > 0)
        ) {
            const toResolvable = (
                picks: typeof allyTeam,
                slots: DraftHistorySlot[],
            ) =>
                slots.map((slot) => {
                    const pick = picks.find(
                        (p) => p.championKey === slot.championKey,
                    );
                    return {
                        championKey: slot.championKey,
                        role: slot.role,
                        roleOverridden: pick?.roleOverridden,
                    };
                });

            if (smiteInfo.allySmiteKeys.size > 0) {
                allySlots = resolveTeamRolesWithSmite(
                    toResolvable(allyTeam, allySlots),
                    currDataset,
                    fullDataset,
                    smiteInfo.allySmiteKeys,
                    smiteInfo.allySelectedPositions,
                );
                roleSource = "in_progress_smite";
            }
            if (smiteInfo.opponentSmiteKeys.size > 0) {
                enemySlots = resolveTeamRolesWithSmite(
                    toResolvable(opponentTeam, enemySlots),
                    currDataset,
                    fullDataset,
                    smiteInfo.opponentSmiteKeys,
                    smiteInfo.opponentSelectedPositions,
                );
                roleSource = "in_progress_smite";
            }
        }

        const hasHoveredAlly = allyTeam.some(
            (p) => p.hovered && p.championKey !== undefined,
        );
        const needCustomAnalysis =
            hasHoveredAlly || roleSource === "in_progress_smite";
        const analysis = needCustomAnalysis
            ? analyzeDraft(
                  currDataset,
                  fullDataset,
                  slotsToTeamComp(allySlots, allyComp),
                  slotsToTeamComp(enemySlots, enemyComp),
                  draftAnalysisConfig(),
              )
            : allyDraftAnalysis();

        if (!analysis) return undefined;

        return {
            id: generateEntryId(),
            createdAt: new Date().toISOString(),
            patch: currDataset.version,
            source,
            roleSource,
            gameId: gameId && gameId > 0 ? gameId : undefined,
            allyTeam: allySlots,
            opponentTeam: enemySlots,
            allyBans: normalizeBanSlots(bans.ally),
            opponentBans: normalizeBanSlots(bans.opponent),
            draftScore: analysis.draftScore,
            breakdown: { ...analysis.breakdown },
            result,
        };
    };

    const saveAutoDraft = async (
        gameId?: number,
        smiteInfo?: {
            allySmiteKeys: ReadonlySet<string>;
            opponentSmiteKeys: ReadonlySet<string>;
            allySelectedPositions?: ReadonlyMap<string, Role>;
            opponentSelectedPositions?: ReadonlyMap<string, Role>;
        },
    ) => {
        if (!isCompleteLocked5v5(allyTeam, opponentTeam)) return false;
        await hydrationPromise;

        const snapshot = buildEntrySnapshot("auto", "pending", gameId, smiteInfo);
        if (!snapshot) return false;

        const outcome = addDraftHistoryEntry(entries(), snapshot);
        if (outcome.entries !== entries()) {
            setEntries(outcome.entries);
            await persistEntries(outcome.entries);
        }
        return !outcome.deduplicated;
    };

    const saveManualDraft = async () => {
        await hydrationPromise;

        const snapshot = buildEntrySnapshot("manual", null);
        if (!snapshot) {
            createErrorToast(
                "Cannot save draft",
                "Pick at least one locked champion before saving.",
            );
            return undefined;
        }

        const outcome = addDraftHistoryEntry(entries(), snapshot);
        setEntries(outcome.entries);
        setLoadedEntryId(outcome.savedEntry.id);
        await persistEntries(outcome.entries);
        createSuccessToast(
            "Draft saved",
            "Added snapshot to Draft History.",
        );
        return outcome.savedEntry;
    };

    const updateLoadedDraftEntry = async () => {
        await hydrationPromise;
        const target = loadedEntry();
        if (!target) return undefined;

        const snapshot = buildEntrySnapshot(target.source, target.result, target.gameId);
        if (!snapshot) {
            createErrorToast(
                "Cannot update draft",
                "Pick at least one locked champion before updating.",
            );
            return undefined;
        }

        const updatedEntry: DraftHistoryEntry = {
            ...snapshot,
            id: target.id,
            createdAt: target.createdAt,
            roleSource: "manual",
        };
        const nextEntries = entries().map((entry) =>
            entry.id === target.id ? updatedEntry : entry,
        );
        setEntries(nextEntries);
        await persistEntries(nextEntries);
        createSuccessToast(
            "Saved draft updated",
            "Updated roles, picks, and recalculated Draft Score.",
        );
        return updatedEntry;
    };

    const updateEntrySlotRole = async (
        entryId: string,
        team: "ally" | "opponent",
        slotIndex: number,
        newRole: Role,
    ) => {
        await hydrationPromise;
        const target = entries().find((e) => e.id === entryId);
        if (!target) return false;

        let updatedEntry: DraftHistoryEntry = {
            ...target,
            roleSource: "manual",
            allyTeam:
                team === "ally"
                    ? updateHistorySlotRoleWithSwap(
                          target.allyTeam,
                          slotIndex,
                          newRole,
                      )
                    : target.allyTeam,
            opponentTeam:
                team === "opponent"
                    ? updateHistorySlotRoleWithSwap(
                          target.opponentTeam,
                          slotIndex,
                          newRole,
                      )
                    : target.opponentTeam,
        };

        if (isLoaded()) {
            updatedEntry = recalculateHistoryEntryScore(
                updatedEntry,
                dataset()!,
                dataset30Days()!,
                draftAnalysisConfig(),
            );
        }

        const nextEntries = entries().map((e) =>
            e.id === entryId ? updatedEntry : e,
        );
        setEntries(nextEntries);
        await persistEntries(nextEntries);
        return true;
    };

    const applyPostGameRolesToEntries = (
        list: DraftHistoryEntry[],
        gameId: number,
        postGamePlayers: readonly PostGamePlayerLike[] | undefined,
        summoner?: SummonerIdentityLike,
        markVerified = false,
    ) => {
        if (!postGamePlayers || postGamePlayers.length === 0 || !isLoaded()) {
            return { entries: list, updatedRoles: false };
        }

        let updatedRoles = false;
        const curr = dataset()!;
        const full = dataset30Days()!;
        const cfg = draftAnalysisConfig();

        const nextEntries = list.map((entry) => {
            if (entry.gameId !== gameId) return entry;
            if (entry.roleSource === "manual") return entry;

            const corrected = resolvePostGameEntryRolesAndRecalculate(
                entry,
                postGamePlayers,
                curr,
                full,
                cfg,
                summoner,
            );
            updatedRoles = true;
            return {
                ...corrected,
                roleSource: markVerified ? ("post_game" as const) : entry.roleSource,
            };
        });

        return { entries: nextEntries, updatedRoles };
    };

    const resolveMatchResult = async (
        gameId: number,
        outcome: "win" | "loss",
        postGamePlayers?: readonly PostGamePlayerLike[],
        summoner?: SummonerIdentityLike,
        markRolesVerified = false,
    ) => {
        await hydrationPromise;
        const reconciled = reconcileDraftHistoryResult(
            entries(),
            gameId,
            outcome,
        );
        const withRoles = applyPostGameRolesToEntries(
            reconciled.entries,
            gameId,
            postGamePlayers,
            summoner,
            markRolesVerified,
        );
        if (!reconciled.updated && !withRoles.updatedRoles) return false;

        setEntries(withRoles.entries);
        await persistEntries(withRoles.entries);
        return true;
    };

    const reconcilePostGameRoles = async (
        gameId: number,
        postGamePlayers: readonly PostGamePlayerLike[],
        summoner?: SummonerIdentityLike,
        markRolesVerified = true,
    ) => {
        await hydrationPromise;
        const { entries: nextEntries, updatedRoles } =
            applyPostGameRolesToEntries(
                entries(),
                gameId,
                postGamePlayers,
                summoner,
                markRolesVerified,
            );
        if (!updatedRoles) return false;

        setEntries(nextEntries);
        await persistEntries(nextEntries);
        return true;
    };

    const toggleEntryResult = async (id: string) => {
        await hydrationPromise;
        const nextEntries = entries().map((entry) =>
            entry.id === id
                ? { ...entry, result: toggleDraftHistoryResult(entry.result) }
                : entry,
        );
        setEntries(nextEntries);
        await persistEntries(nextEntries);
    };

    const deleteEntry = async (id: string) => {
        await hydrationPromise;
        const nextEntries = entries().filter((entry) => entry.id !== id);
        if (loadedEntryId() === id) setLoadedEntryId(undefined);
        setEntries(nextEntries);
        await persistEntries(nextEntries);
    };

    const clearAllHistory = async () => {
        await hydrationPromise;
        setLoadedEntryId(undefined);
        setEntries([]);
        writeQueue = writeQueue
            .then(() => del(DRAFT_HISTORY_STORAGE_KEY))
            .catch((err) => {
                console.error("Failed to clear draft history:", err);
            });
        await writeQueue;
    };

    const loadEntryIntoAnalysis = (entry: DraftHistoryEntry) => {
        setLoadedEntryId(entry.id);
        loadDraftFromHistory(entry);
    };

    const getPendingEntries = async () => {
        await hydrationPromise;
        return entries().filter((e) => e.result === "pending");
    };

    const getEntriesNeedingPostGameRoles = async () => {
        await hydrationPromise;
        return entries().filter(
            (e) =>
                e.source === "auto" &&
                e.gameId !== undefined &&
                e.roleSource !== "post_game" &&
                e.roleSource !== "manual",
        );
    };

    return {
        entries: entries as Accessor<DraftHistoryEntry[]>,
        isHydrated,
        loadedEntry,
        clearLoadedEntry,
        saveAutoDraft,
        saveManualDraft,
        updateLoadedDraftEntry,
        updateEntrySlotRole,
        resolveMatchResult,
        reconcilePostGameRoles,
        toggleEntryResult,
        deleteEntry,
        clearAllHistory,
        loadEntryIntoAnalysis,
        getPendingEntries,
        getEntriesNeedingPostGameRoles,
    };
}

export const DraftHistoryContext =
    createContext<ReturnType<typeof createDraftHistoryContext>>();

export function DraftHistoryProvider(props: { children: JSXElement }) {
    const ctx = createDraftHistoryContext();

    return (
        <DraftHistoryContext.Provider value={ctx}>
            {props.children}
        </DraftHistoryContext.Provider>
    );
}

export function useDraftHistory() {
    const useCtx = useContext(DraftHistoryContext);
    if (!useCtx) throw new Error("No DraftHistoryContext found");
    return useCtx;
}
