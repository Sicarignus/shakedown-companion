import type { CoreBuildEntry } from "@shakedown/core/src/builds/types";

export type CoreBuildBadgeKind =
    | "popular_best_wr"
    | "popular"
    | "best_wr"
    | "rank";

export type RankedCoreBuild<T extends { itemIds: readonly string[]; games: number; pickrate: number; winrate: number }> = {
    entry: T;
    badge: CoreBuildBadgeKind;
    rankNumber: number;
};

export const HIGHEST_WR_BADGE_TOOLTIP =
    "Highest winrate among qualified builds shown (≥1% pickrate or ≥300 games).";

/**
 * Orders SR/ARAM Core Build Paths strictly descending by pickrate (never pinning
 * `Best WR` artificially to row 2). The `Best WR` badge is placed at the natural
 * pickrate position of the highest-WR qualified build — or combined into
 * `Popular · Best WR` when row 1 is both most popular and highest winrate.
 */
export function orderSrAramCoreBuilds(
    coreBuilds: readonly CoreBuildEntry[],
    maxBuilds = 5,
): RankedCoreBuild<CoreBuildEntry>[] {
    const sorted = [...coreBuilds]
        .filter((c) => c.itemIds.length > 0 && c.games > 0)
        .sort((a, b) => b.pickrate - a.pickrate || b.games - a.games)
        .slice(0, maxBuilds);

    if (sorted.length === 0) return [];

    let bestWrIdx = 0;
    let bestWrVal = sorted[0]!.winrate;

    for (let i = 1; i < sorted.length; i++) {
        const entry = sorted[i]!;
        const qualified =
            entry.label === "HIGHEST_WR" ||
            entry.pickrate >= 0.01 ||
            entry.games >= 300;
        if (!qualified) continue;
        if (entry.winrate > bestWrVal + 1e-4) {
            bestWrVal = entry.winrate;
            bestWrIdx = i;
        }
    }

    return sorted.map((entry, idx) => {
        const badge: CoreBuildBadgeKind =
            idx === 0
                ? bestWrIdx === 0
                    ? "popular_best_wr"
                    : "popular"
                : idx === bestWrIdx
                  ? "best_wr"
                  : "rank";
        return {
            entry,
            badge,
            rankNumber: idx + 1,
        };
    });
}
