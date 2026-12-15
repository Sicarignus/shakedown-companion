import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "@shakedown/core/src/builds/itemBuilds";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import type { Role } from "@shakedown/core/src/models/Role";

export { LOW_SAMPLE_PATCH_GAMES_THRESHOLD };

export type LowPatchSampleStabilizeInfo = {
    currentPatchGames: number;
    thirtyDaysGames: number;
};

function formatGamesCount(games: number) {
    const rounded = Math.max(0, Math.round(games));
    return `${rounded.toLocaleString()} ${rounded === 1 ? "game" : "games"}`;
}

/**
 * Returns sample counts when 30D stabilization is active and a champion-role
 * has fewer than 1,000 current-patch games (with non-zero 30-day fallback data).
 */
export function getLowPatchSampleStabilizeInfo(
    currDataset: Dataset | undefined,
    fullDataset: Dataset | undefined,
    championKey: string | undefined,
    role: Role | undefined,
    blend30DaysBase: boolean,
) {
    if (
        !blend30DaysBase ||
        !currDataset ||
        !championKey ||
        role === undefined
    ) {
        return undefined;
    }

    const currGames =
        currDataset.championData[championKey]?.statsByRole[role]?.games ?? 0;
    if (currGames >= LOW_SAMPLE_PATCH_GAMES_THRESHOLD) {
        return undefined;
    }

    const fullGames =
        fullDataset?.championData[championKey]?.statsByRole[role]?.games ?? 0;
    if (fullGames <= 0) {
        return undefined;
    }

    return {
        currentPatchGames: Math.max(0, Math.round(currGames)),
        thirtyDaysGames: Math.round(fullGames),
    } satisfies LowPatchSampleStabilizeInfo;
}

export function formatStabilize30DTooltip(info: LowPatchSampleStabilizeInfo) {
    const threshold = LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString();
    if (info.currentPatchGames <= 0) {
        return `0 games on current patch (< ${threshold}) — using 30D data (${formatGamesCount(info.thirtyDaysGames)})`;
    }
    return `Low current-patch sample (${formatGamesCount(info.currentPatchGames)} < ${threshold}) — stabilized with 30D data (${formatGamesCount(info.thirtyDaysGames)})`;
}
