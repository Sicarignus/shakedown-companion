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
    ArchivedHistoryStats,
    DraftHistoryEntry,
    DraftHistoryResult,
    DraftHistorySlot,
    MAX_HISTORY_ENTRIES_PER_MODE,
    PostGamePlayerLike,
    SummonerIdentityLike,
    addDraftHistoryEntry,
    createEmptyArchivedHistoryStats,
    extractLocalChampionKeyFromPlayers,
    extractLockedHistorySlots,
    isCompleteLocked5v5,
    normalizeBanSlots,
    pruneModeEntriesWithArchive,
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
    buildArenaHistoryEntry,
    filterHistoryEntriesByMode,
    getHistoryEntryMode,
} from "../utils/historyMode";
import { createErrorToast, createSuccessToast } from "../utils/toast";

export const DRAFT_HISTORY_STORAGE_KEY = "shakedown-draft-history";

type ArchivedStatsByMode = Record<StoredHistoryMode, ArchivedHistoryStats>;

type StoredDraftHistoryV2 = {
    version: 2;
    entries: AppDraftHistoryEntry[];
    archivedStats: ArchivedStatsByMode;
};

function createEmptyArchivedStatsByMode(): ArchivedStatsByMode {
    return {
        sr: createEmptyArchivedHistoryStats(),
        aram: createEmptyArchivedHistoryStats(),
        arena: createEmptyArchivedHistoryStats(),
    };
}

function sanitizeArchivedCounters(raw: unknown) {
    if (!raw || typeof raw !== "object") {
        return { wins: 0, losses: 0 };
    }
    const obj = raw as { wins?: unknown; losses?: unknown };
    return {
        wins:
            typeof obj.wins === "number" && Number.isFinite(obj.wins) && obj.wins > 0
                ? Math.floor(obj.wins)
                : 0,
        losses:
            typeof obj.losses === "number" &&
            Number.isFinite(obj.losses) &&
            obj.losses > 0
                ? Math.floor(obj.losses)
                : 0,
    };
}

function sanitizeArchivedStats(raw: unknown): ArchivedHistoryStats {
    if (!raw || typeof raw !== "object") {
        return createEmptyArchivedHistoryStats();
    }
    const obj = raw as Partial<Record<keyof ArchivedHistoryStats, unknown>>;
    return {
        overall: sanitizeArchivedCounters(obj.overall),
        aboveOrEqual50: sanitizeArchivedCounters(obj.aboveOrEqual50),
        below50: sanitizeArchivedCounters(obj.below50),
    };
}

function generateEntryId() {
    if (
        typeof crypto !== "undefined" &&
        typeof crypto.randomUUID === "function"
    ) {
        return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeEntryArray(raw: unknown): AppDraftHistoryEntry[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
        (item): item is AppDraftHistoryEntry =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as AppDraftHistoryEntry).id === "string" &&
            typeof (item as AppDraftHistoryEntry).createdAt === "string" &&
            Array.isArray((item as AppDraftHistoryEntry).allyTeam) &&
            Array.isArray((item as AppDraftHistoryEntry).opponentTeam),
    );
}

function hydrateStoredHistory(raw: unknown): {
    entries: AppDraftHistoryEntry[];
    archivedStats: ArchivedStatsByMode;
} {
    let rawEntries: AppDraftHistoryEntry[] = [];
    let rawArchived: ArchivedStatsByMode = createEmptyArchivedStatsByMode();

    if (Array.isArray(raw)) {
        rawEntries = sanitizeEntryArray(raw);
    } else if (raw && typeof raw === "object") {
        const obj = raw as Partial<StoredDraftHistoryV2>;
        rawEntries = sanitizeEntryArray(obj.entries);
        const archivedObj = obj.archivedStats as
            | Partial<Record<StoredHistoryMode, unknown>>
            | undefined;
        rawArchived = {
            sr: sanitizeArchivedStats(archivedObj?.sr),
            aram: sanitizeArchivedStats(archivedObj?.aram),
            arena: sanitizeArchivedStats(archivedObj?.arena),
        };
    }

    const pruned = pruneModeEntriesWithArchive(
        rawEntries,
        getHistoryEntryMode,
        rawArchived,
        MAX_HISTORY_ENTRIES_PER_MODE,
    );
    return {
        entries: pruned.entries,
        archivedStats: pruned.archivedByMode,
    };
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
    const { isLoaded, dataset, dataset30Days, aramDataset, arenaDataset } =
        useDataset();
    const { effectiveMode } = useGameMode();
    const { allyTeam, opponentTeam, bans, loadDraftFromHistory } = useDraft();
    const {
        allyTeamComp,
        opponentTeamComp,
        allyDraftAnalysis,
        draftAnalysisConfig,
    } = useDraftAnalysis();

    const [entries, setEntries] = createSignal<AppDraftHistoryEntry[]>([]);
    const [archivedStats, setArchivedStats] = createSignal<ArchivedStatsByMode>(
        createEmptyArchivedStatsByMode(),
    );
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
    const persistState = (
        nextEntries: AppDraftHistoryEntry[],
        nextArchived: ArchivedStatsByMode = archivedStats(),
    ) => {
        const payload: StoredDraftHistoryV2 = {
            version: 2,
            entries: nextEntries,
            archivedStats: nextArchived,
        };
        writeQueue = writeQueue
            .then(() => set(DRAFT_HISTORY_STORAGE_KEY, payload))
            .catch((err) => {
                console.error("Failed to persist draft history:", err);
            });
        return writeQueue;
    };

    const persistEntries = (nextEntries: AppDraftHistoryEntry[]) =>
        persistState(nextEntries, archivedStats());

    const commitEntriesWithCap = (nextRawEntries: AppDraftHistoryEntry[]) => {
        const pruned = pruneModeEntriesWithArchive(
            nextRawEntries,
            getHistoryEntryMode,
            archivedStats(),
            MAX_HISTORY_ENTRIES_PER_MODE,
        );
        setEntries(pruned.entries);
        setArchivedStats(pruned.archivedByMode);
        return persistState(pruned.entries, pruned.archivedByMode);
    };

    const hydrationPromise = get<unknown>(DRAFT_HISTORY_STORAGE_KEY)
        .then((stored) => {
            const hydrated = hydrateStoredHistory(stored);
            setEntries(hydrated.entries);
            setArchivedStats(hydrated.archivedStats);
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
        localChampionKey?: string,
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
            ...(localChampionKey ? { localChampionKey } : {}),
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
            trioChampionKeys?: readonly string[];
            localChampionKey?: string;
            arenaPlacement?: number;
        },
    ) => {
        const currentMode = effectiveMode();
        if (currentMode === "unsupported") return false;
        const targetMode = options?.mode ?? currentMode;

        await hydrationPromise;

        let snapshot: AppDraftHistoryEntry | undefined;
        if (targetMode === "arena") {
            const trioKeys = (
                options?.trioChampionKeys ??
                options?.allyChampionKeys ??
                []
            )
                .filter((k) => Boolean(k))
                .slice(0, 3);
            if (trioKeys.length === 0) return false;
            snapshot = buildArenaHistoryEntry({
                id: generateEntryId(),
                patch: arenaDataset()?.version ?? dataset()?.version ?? "",
                gameId,
                trioChampionKeys: trioKeys,
                localChampionKey: options?.localChampionKey,
                arenaPlacement: options?.arenaPlacement,
                result: "pending",
            });
        } else if (targetMode === "aram") {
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
                options?.localChampionKey,
            );
            snapshot = srSnapshot ? { ...srSnapshot, mode: "sr" } : undefined;
        }

        if (!snapshot) return false;

        const outcome = addDraftHistoryEntry(
            entries(),
            snapshot,
            Number.MAX_SAFE_INTEGER,
        );
        let nextEntries = outcome.entries as AppDraftHistoryEntry[];
        let changed = nextEntries !== entries();

        if (outcome.deduplicated) {
            const existing = outcome.savedEntry as AppDraftHistoryEntry;
            const needsLocalKey =
                Boolean(snapshot.localChampionKey) && !existing.localChampionKey;
            const needsBetterTrio =
                targetMode === "arena" &&
                snapshot.allyTeam.length > existing.allyTeam.length &&
                snapshot.allyTeam.length <= 3;
            const needsArenaPlacement =
                targetMode === "arena" &&
                snapshot.arenaPlacement !== undefined &&
                existing.arenaPlacement === undefined;
            if (needsLocalKey || needsBetterTrio || needsArenaPlacement) {
                nextEntries = nextEntries.map((entry) =>
                    entry.id === existing.id
                        ? {
                              ...entry,
                              ...(needsLocalKey
                                  ? { localChampionKey: snapshot!.localChampionKey }
                                  : {}),
                              ...(needsBetterTrio
                                  ? { allyTeam: snapshot!.allyTeam }
                                  : {}),
                              ...(needsArenaPlacement
                                  ? {
                                        arenaPlacement: snapshot!.arenaPlacement,
                                        result: snapshot!.result,
                                    }
                                  : {}),
                          }
                        : entry,
                );
                changed = true;
            }
        }

        if (changed) {
            await commitEntriesWithCap(nextEntries);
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

        const outcome = addDraftHistoryEntry(
            entries(),
            snapshot,
            Number.MAX_SAFE_INTEGER,
        );
        setLoadedEntryId(outcome.savedEntry.id);
        await commitEntriesWithCap(outcome.entries as AppDraftHistoryEntry[]);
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
            ...(target.localChampionKey
                ? { localChampionKey: target.localChampionKey }
                : {}),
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

            const backfilledLocalKey =
                entry.localChampionKey ??
                extractLocalChampionKeyFromPlayers(postGamePlayers, summoner);
            const localKeyChanged =
                backfilledLocalKey !== undefined &&
                backfilledLocalKey !== entry.localChampionKey;

            if (entry.roleSource === "manual") {
                if (!localKeyChanged) return entry;
                updatedRoles = true;
                return {
                    ...entry,
                    localChampionKey: backfilledLocalKey,
                };
            }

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
                ...(backfilledLocalKey
                    ? { localChampionKey: backfilledLocalKey }
                    : {}),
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

    const resolveArenaMatchResult = async (
        gameId: number,
        placement: number,
    ) => {
        if (!Number.isInteger(placement) || placement < 1 || placement > 6) {
            return false;
        }
        await hydrationPromise;
        const outcome: DraftHistoryResult = placement <= 3 ? "win" : "loss";
        let matchedByGameId = false;
        let updated = false;
        let nextEntries = entries().map((entry) => {
            if (getHistoryEntryMode(entry) !== "arena") return entry;
            if (entry.gameId !== gameId) return entry;
            matchedByGameId = true;
            if (entry.arenaPlacement === placement && entry.result === outcome) {
                return entry;
            }
            updated = true;
            return {
                ...entry,
                arenaPlacement: placement,
                result: outcome,
            };
        });

        // Early-elimination fallback: if Champ Select / InProgress saved a single recent
        // pending Arena entry without gameId, attach gameId + placement instead of dropping it.
        if (!matchedByGameId && gameId > 0) {
            const nowMs = Date.now();
            const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
            const fallbackIdx = nextEntries.findIndex((entry) => {
                if (getHistoryEntryMode(entry) !== "arena") return false;
                if (entry.gameId !== undefined || entry.result !== "pending") {
                    return false;
                }
                const createdMs = Date.parse(entry.createdAt);
                return (
                    Number.isFinite(createdMs) &&
                    Math.abs(nowMs - createdMs) <= THREE_HOURS_MS
                );
            });
            if (fallbackIdx !== -1) {
                const target = nextEntries[fallbackIdx]!;
                nextEntries = [...nextEntries];
                nextEntries[fallbackIdx] = {
                    ...target,
                    gameId,
                    arenaPlacement: placement,
                    result: outcome,
                };
                updated = true;
            }
        }

        if (!updated) return false;
        setEntries(nextEntries);
        await persistEntries(nextEntries);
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
            setArchivedStats(createEmptyArchivedStatsByMode());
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
        const nextArchived: ArchivedStatsByMode = {
            ...archivedStats(),
            [mode]: createEmptyArchivedHistoryStats(),
        };
        const currentLoaded = loadedEntry();
        if (currentLoaded && getHistoryEntryMode(currentLoaded) === mode) {
            setLoadedEntryId(undefined);
        }
        setEntries(remaining);
        setArchivedStats(nextArchived);
        const hasAnyArchived =
            nextArchived.sr.overall.wins +
                nextArchived.sr.overall.losses +
                nextArchived.aram.overall.wins +
                nextArchived.aram.overall.losses +
                nextArchived.arena.overall.wins +
                nextArchived.arena.overall.losses >
            0;
        if (remaining.length === 0 && !hasAnyArchived) {
            writeQueue = writeQueue
                .then(() => del(DRAFT_HISTORY_STORAGE_KEY))
                .catch((err) => {
                    console.error("Failed to clear draft history:", err);
                });
            await writeQueue;
        } else {
            await persistState(remaining, nextArchived);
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
                ((e.roleSource !== "post_game" && e.roleSource !== "manual") ||
                    e.localChampionKey === undefined),
        );
    };

    return {
        entries: entries as Accessor<AppDraftHistoryEntry[]>,
        filteredEntries,
        archivedStats,
        isHydrated,
        loadedEntry,
        clearLoadedEntry,
        saveAutoDraft,
        saveManualDraft,
        updateLoadedDraftEntry,
        updateEntrySlotRole,
        resolveMatchResult,
        resolveArenaMatchResult,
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
