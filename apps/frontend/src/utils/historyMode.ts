import type {
    ArchivedHistoryGroupCounters,
    DraftHistoryEntry,
    DraftHistoryGroupStats,
    DraftHistoryResult,
} from "@shakedown/core/src/draft/history";
import type { AppDraftHistoryEntry, StoredHistoryMode } from "../types/Aram";

const NEUTRAL_BREAKDOWN = {
    base: 0,
    matchups: 0,
    synergy: 0,
    blindPick: 0,
} as const;

/**
 * Returns the storage mode for a history entry (`sr` fallback for pre-ARAM/Arena entries).
 */
export function getHistoryEntryMode(
    entry: DraftHistoryEntry | AppDraftHistoryEntry,
): StoredHistoryMode {
    if ("mode" in entry && entry.mode === "aram") return "aram";
    if ("mode" in entry && entry.mode === "arena") return "arena";
    return "sr";
}

/**
 * Filters persisted draft history strictly by app mode.
 */
export function filterHistoryEntriesByMode<
    T extends DraftHistoryEntry | AppDraftHistoryEntry,
>(entries: readonly T[], mode: StoredHistoryMode): T[] {
    return entries.filter((entry) => getHistoryEntryMode(entry) === mode);
}

/**
 * Builds an ARAM history entry cleanly without running SR draft analysis or role solvers.
 */
export function buildAramHistoryEntry(params: {
    id: string;
    createdAt?: string;
    patch: string;
    gameId?: number;
    allyChampionKeys: readonly string[];
    opponentChampionKeys: readonly string[];
    localChampionKey?: string;
    result?: DraftHistoryResult;
}): AppDraftHistoryEntry | undefined {
    if (
        params.allyChampionKeys.length !== 5 ||
        params.opponentChampionKeys.length !== 5
    ) {
        return undefined;
    }

    return {
        id: params.id,
        createdAt: params.createdAt ?? new Date().toISOString(),
        patch: params.patch,
        source: "auto",
        mode: "aram",
        gameId: params.gameId && params.gameId > 0 ? params.gameId : undefined,
        ...(params.localChampionKey
            ? { localChampionKey: params.localChampionKey }
            : {}),
        allyTeam: params.allyChampionKeys.map((championKey) => ({
            championKey,
            role: undefined,
        })),
        opponentTeam: params.opponentChampionKeys.map((championKey) => ({
            championKey,
            role: undefined,
        })),
        allyBans: [null, null, null, null, null],
        opponentBans: [null, null, null, null, null],
        draftScore: 50,
        breakdown: { ...NEUTRAL_BREAKDOWN },
        result: params.result ?? "pending",
    };
}

/**
 * Builds an Arena history entry strictly storing up to 3 verified trio slots
 * (never enemies or unverified lobby players).
 */
export function buildArenaHistoryEntry(params: {
    id: string;
    createdAt?: string;
    patch: string;
    gameId?: number;
    trioChampionKeys: readonly string[];
    localChampionKey?: string;
    arenaPlacement?: number;
    result?: DraftHistoryResult;
}): AppDraftHistoryEntry | undefined {
    const cleanTrio = params.trioChampionKeys
        .filter((k) => Boolean(k))
        .slice(0, 3);
    if (cleanTrio.length === 0) return undefined;

    const validPlacement =
        params.arenaPlacement !== undefined &&
        Number.isInteger(params.arenaPlacement) &&
        params.arenaPlacement >= 1 &&
        params.arenaPlacement <= 6
            ? params.arenaPlacement
            : undefined;

    const derivedResult: DraftHistoryResult =
        validPlacement !== undefined
            ? validPlacement <= 3
                ? "win"
                : "loss"
            : (params.result ?? "pending");

    return {
        id: params.id,
        createdAt: params.createdAt ?? new Date().toISOString(),
        patch: params.patch,
        source: "auto",
        mode: "arena",
        gameId: params.gameId && params.gameId > 0 ? params.gameId : undefined,
        ...(params.localChampionKey
            ? { localChampionKey: params.localChampionKey }
            : {}),
        ...(validPlacement !== undefined
            ? { arenaPlacement: validPlacement }
            : {}),
        allyTeam: cleanTrio.map((championKey) => ({
            championKey,
            role: undefined,
        })),
        opponentTeam: [],
        allyBans: [null, null, null, null, null],
        opponentBans: [null, null, null, null, null],
        draftScore: 50,
        breakdown: { ...NEUTRAL_BREAKDOWN },
        result: derivedResult,
    };
}

/**
 * Computes summary stats for Arena history entries (Top-3 = win, 1st count, avg placement).
 */
export function computeArenaPlacementStats(
    entries: readonly AppDraftHistoryEntry[],
    archived?: ArchivedHistoryGroupCounters,
) {
    let wins = archived?.wins ?? 0;
    let losses = archived?.losses ?? 0;
    let firstPlaces = 0;
    let placementSum = 0;
    let placementCount = 0;

    for (const entry of entries) {
        if (entry.result === "win") wins++;
        else if (entry.result === "loss") losses++;
        if (
            entry.arenaPlacement !== undefined &&
            entry.arenaPlacement >= 1 &&
            entry.arenaPlacement <= 6
        ) {
            placementSum += entry.arenaPlacement;
            placementCount += 1;
            if (entry.arenaPlacement === 1) firstPlaces += 1;
        }
    }

    const totalDecided = wins + losses;
    return {
        wins,
        losses,
        totalDecided,
        top3RatePct: totalDecided > 0 ? (wins / totalDecided) * 100 : 0,
        firstPlaces,
        avgPlacement:
            placementCount > 0 ? placementSum / placementCount : undefined,
    };
}

/**
 * Computes overall Win/Loss summary stats without SR draft-score splits.
 */
export function computeSimpleWinLossStats(
    entries: readonly Pick<DraftHistoryEntry, "result">[],
    archived?: ArchivedHistoryGroupCounters,
): DraftHistoryGroupStats {
    let wins = archived?.wins ?? 0;
    let losses = archived?.losses ?? 0;
    for (const entry of entries) {
        if (entry.result === "win") wins++;
        else if (entry.result === "loss") losses++;
    }
    const totalDecided = wins + losses;
    return {
        wins,
        losses,
        totalDecided,
        winratePct: totalDecided > 0 ? (wins / totalDecided) * 100 : 0,
    };
}
