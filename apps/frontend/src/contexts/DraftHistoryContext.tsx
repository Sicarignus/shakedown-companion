import {
    Accessor,
    JSXElement,
    createContext,
    createMemo,
    createSignal,
    useContext,
} from "solid-js";
import { del, get, set } from "idb-keyval";
import { analyzeDraft } from "@shakedown/core/src/draft/analysis";
import { Role } from "@shakedown/core/src/models/Role";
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
} from "@shakedown/core/src/draft/history";
import { useDataset } from "./DatasetContext";
import { useDraft } from "./DraftContext";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useGameMode } from "./GameModeContext";
import type { AppDraftHistoryEntry, StoredHistoryMode } from "../types/Aram";
import {
    buildAramHistoryEntry,
    filterHistoryEntriesByMode,
    getHistoryEntryMode,
} from "../utils/historyMode";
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

function sanitizeStoredEntries(raw: unknown): AppDraftHistoryEntry[] {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter(
            (item): item is AppDraftHistoryEntry =>
                Boolean(item) &&
                typeof item === "object" &&
                typeof (item as AppDraftHistoryEntry).id === "string" &&
                typeof (item as AppDraftHistoryEntry).createdAt === "string" &&
                Array.isArray((item as AppDraftHistoryEntry).allyTeam) &&
                Array.isArray((item as AppDraftHistoryEntry).opponentTeam),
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
    const { isLoaded, dataset, dataset30Days, aramDataset } = useDataset();
    const { effectiveMode } = useGameMode();
    const { allyTeam, opponentTeam, bans, loadDraftFromHistory } = useDraft();
    const {
        allyTeamComp,
        opponentTeamComp,
        allyDraftAnalysis,
        draftAnalysisConfig,
    } = useDraftAnalysis();

    const [entries, setEntries] = createSignal<AppDraftHistoryEntry[]>([]);
    const [isHydrated, setIsHydrated] = createSignal(false);
    const [loadedEntryId, setLoadedEntryId] = createSignal<string | undefined>();

    const filteredEntries = createMemo<AppDraftHistoryEntry[]>(() => {
        const mode = effectiveMode();
        if (mode === "unsupported") return [];
        return filterHistoryEntriesByMode(entries(), mode);
    });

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
    ): AppDraftHistoryEntry | undefined => {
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
            mode: "sr",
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
        options?: {
            mode?: StoredHistoryMode;
            allyChampionKeys?: readonly string[];
            opponentChampionKeys?: readonly string[];
            localChampionKey?: string;
        },
    ) => {
        const currentMode = effectiveMode();
        if (currentMode === "unsupported") return false;
        const targetMode = options?.mode ?? currentMode;

        await hydrationPromise;

        let snapshot: AppDraftHistoryEntry | undefined;
        if (targetMode === "aram") {
            const allyKeys =
                options?.allyChampionKeys ??
                allyTeam
                    .filter((p) => p.championKey !== undefined && !p.hovered)
                    .map((p) => p.championKey!);
            const enemyKeys =
                options?.opponentChampionKeys ??
                opponentTeam
                    .filter((p) => p.championKey !== undefined && !p.hovered)
                    .map((p) => p.championKey!);
            if (allyKeys.length !== 5 || enemyKeys.length !== 5) return false;

            snapshot = buildAramHistoryEntry({
                id: generateEntryId(),
                patch: aramDataset()?.version ?? dataset()?.version ?? "",
                gameId,
                allyChampionKeys: allyKeys,
                opponentChampionKeys: enemyKeys,
                localChampionKey: options?.localChampionKey,
                result: "pending",
            });
        } else {
            if (!isCompleteLocked5v5(allyTeam, opponentTeam)) return false;
            const srSnapshot = buildEntrySnapshot(
                "auto",
                "pending",
                gameId,
                smiteInfo,
            );
            snapshot = srSnapshot ? { ...srSnapshot, mode: "sr" } : undefined;
        }

        if (!snapshot) return false;

        const outcome = addDraftHistoryEntry(entries(), snapshot);
        if (outcome.entries !== entries()) {
            setEntries(outcome.entries as AppDraftHistoryEntry[]);
            await persistEntries(outcome.entries as AppDraftHistoryEntry[]);
        }
        return !outcome.deduplicated;
    };

    const saveManualDraft = async () => {
        if (effectiveMode() !== "sr") return undefined;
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
        if (!target || getHistoryEntryMode(target) !== "sr") return undefined;

        const snapshot = buildEntrySnapshot(target.source, target.result, target.gameId);
        if (!snapshot) {
            createErrorToast(
                "Cannot update draft",
                "Pick at least one locked champion before updating.",
            );
            return undefined;
        }

        const updatedEntry: AppDraftHistoryEntry = {
            ...snapshot,
            id: target.id,
            createdAt: target.createdAt,
            mode: "sr",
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
        if (!target || getHistoryEntryMode(target) !== "sr") return false;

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
        list: AppDraftHistoryEntry[],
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
            if (getHistoryEntryMode(entry) !== "sr") return entry;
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

    const clearAllHistory = async (mode?: StoredHistoryMode) => {
        await hydrationPromise;
        if (!mode) {
            setLoadedEntryId(undefined);
            setEntries([]);
            writeQueue = writeQueue
                .then(() => del(DRAFT_HISTORY_STORAGE_KEY))
                .catch((err) => {
                    console.error("Failed to clear draft history:", err);
                });
            await writeQueue;
            return;
        }

        const remaining = entries().filter(
            (entry) => getHistoryEntryMode(entry) !== mode,
        );
        const currentLoaded = loadedEntry();
        if (currentLoaded && getHistoryEntryMode(currentLoaded) === mode) {
            setLoadedEntryId(undefined);
        }
        setEntries(remaining);
        if (remaining.length === 0) {
            writeQueue = writeQueue
                .then(() => del(DRAFT_HISTORY_STORAGE_KEY))
                .catch((err) => {
                    console.error("Failed to clear draft history:", err);
                });
            await writeQueue;
        } else {
            await persistEntries(remaining);
        }
    };

    const loadEntryIntoAnalysis = (entry: AppDraftHistoryEntry) => {
        if (getHistoryEntryMode(entry) !== "sr") return;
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
                getHistoryEntryMode(e) === "sr" &&
                e.source === "auto" &&
                e.gameId !== undefined &&
                e.roleSource !== "post_game" &&
                e.roleSource !== "manual",
        );
    };

    return {
        entries: entries as Accessor<AppDraftHistoryEntry[]>,
        filteredEntries,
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
