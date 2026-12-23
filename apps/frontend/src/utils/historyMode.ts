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
 * Returns the storage mode for a history entry (`sr` fallback for pre-ARAM entries).
 */
export function getHistoryEntryMode(
    entry: DraftHistoryEntry | AppDraftHistoryEntry,
): StoredHistoryMode {
    return "mode" in entry && entry.mode === "aram" ? "aram" : "sr";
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
