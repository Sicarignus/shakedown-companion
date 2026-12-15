import {
    LOW_SAMPLE_PATCH_GAMES_THRESHOLD,
    type ResolvedRoleBuild,
    type RoleBuildSnapshot,
} from "@draftgap/core/src/builds";
import type {
    TeamDamageProfileSummary,
    TeamDamageWarning,
} from "@draftgap/core/src/damage-distribution/damage-distribution";
import type { ChampionDamageProfile } from "@draftgap/core/src/models/dataset/ChampionDamageProfile";
import type {
    AramChampionBuildData,
    AramChampionStats,
    AramDataset,
    AramItemBuildsDataset,
    LolChampSelectBenchChampion,
} from "../types/Aram";

export const ARAM_MIN_PATCH_GAMES = 150;
export const ARAM_TEAM_DAMAGE_SKEW_THRESHOLD = 0.65;
export const ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD = 0.55;
export const ARAM_MAX_BALANCE_BONUS = 0.02;
export const ARAM_BUILD_MIN_PATCH_GAMES = LOW_SAMPLE_PATCH_GAMES_THRESHOLD;

export type DamageBalanceNeed = "physical" | "magic" | null;
export type DominantDamageType = "physical" | "magic" | "true" | "mixed";
export type AramBalanceBadge = "+AP" | "+AD" | null;

export type ChampionDamageBreakdown = {
    rawPhysical: number;
    rawMagic: number;
    rawTrue: number;
    rawTotal: number;
    physicalShare: number;
    magicShare: number;
    trueShare: number;
    dominantType: DominantDamageType;
};

export type AramTeamDamageBalance = {
    totalPhysical: number;
    totalMagic: number;
    totalTrue: number;
    totalDamage: number;
    physicalPct: number;
    magicPct: number;
    truePct: number;
    neededType: DamageBalanceNeed;
    skewLabel: string | null;
    validChampions: number;
};

export type ResolvedAramChampionStats = {
    stats: AramChampionStats;
    used30DayData: boolean;
    breakdown: ChampionDamageBreakdown;
};

export type RankedAramBenchEntry = {
    championKey: string;
    name: string;
    alias: string;
    isPriority: boolean;
    hasStats: boolean;
    winrate: number;
    pickrate: number;
    games: number;
    tier?: string;
    used30DayData: boolean;
    breakdown: ChampionDamageBreakdown;
    balanceBadge: AramBalanceBadge;
    balanceBonus: number;
    benchScore: number;
};

export type AramTierListEntry = {
    championKey: string;
    id: string;
    name: string;
    winrate: number;
    pickrate: number;
    games: number;
    tier?: string;
    used30DayData: boolean;
    breakdown: ChampionDamageBreakdown;
    stats: AramChampionStats;
};

function sanitizeDamageComponent(value: unknown) {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Computes raw & fractional physical/magic/true damage breakdown for one champion.
 */
export function getChampionDamageBreakdown(
    profile: ChampionDamageProfile | undefined,
): ChampionDamageBreakdown {
    const rawPhysical = sanitizeDamageComponent(profile?.physical);
    const rawMagic = sanitizeDamageComponent(profile?.magic);
    const rawTrue = sanitizeDamageComponent(profile?.true);
    const rawTotal = rawPhysical + rawMagic + rawTrue;

    if (rawTotal <= 0) {
        return {
            rawPhysical: 0,
            rawMagic: 0,
            rawTrue: 0,
            rawTotal: 0,
            physicalShare: 0,
            magicShare: 0,
            trueShare: 0,
            dominantType: "mixed",
        };
    }

    const physicalShare = rawPhysical / rawTotal;
    const magicShare = rawMagic / rawTotal;
    const trueShare = rawTrue / rawTotal;

    let dominantType: DominantDamageType = "mixed";
    if (physicalShare >= 0.55) {
        dominantType = "physical";
    } else if (magicShare >= 0.55) {
        dominantType = "magic";
    } else if (trueShare >= 0.55) {
        dominantType = "true";
    }

    return {
        rawPhysical,
        rawMagic,
        rawTrue,
        rawTotal,
        physicalShare,
        magicShare,
        trueShare,
        dominantType,
    };
}

/**
 * Resolves ARAM champion stats from `aramDataset`, falling back to `aramDataset30Days`
 * when a champion is absent or below `minPatchGames` (150 by default).
 */
export function resolveAramChampionStats(
    championKey: string,
    aramDataset?: AramDataset,
    aramDataset30Days?: AramDataset,
    minPatchGames = ARAM_MIN_PATCH_GAMES,
): ResolvedAramChampionStats | undefined {
    const primary = aramDataset?.championData[championKey];
    const fallback = aramDataset30Days?.championData[championKey];

    let chosen: AramChampionStats | undefined;
    let used30DayData = false;

    if (primary && primary.games >= minPatchGames) {
        chosen = primary;
        used30DayData = false;
    } else if (fallback && fallback.games > 0) {
        chosen = fallback;
        used30DayData = true;
    } else if (primary && primary.games > 0) {
        chosen = primary;
        used30DayData = false;
    } else if (primary) {
        chosen = primary;
        used30DayData = false;
    } else if (fallback) {
        chosen = fallback;
        used30DayData = true;
    }

    if (!chosen) return undefined;

    let breakdown = getChampionDamageBreakdown(chosen.damageProfile);
    if (breakdown.rawTotal <= 0 && !used30DayData && fallback) {
        const fbBreakdown = getChampionDamageBreakdown(fallback.damageProfile);
        if (fbBreakdown.rawTotal > 0) {
            breakdown = fbBreakdown;
        }
    }

    return {
        stats: chosen,
        used30DayData,
        breakdown,
    };
}

/**
 * Sums raw `damageProfile.{physical, magic, true}` across all active team members so
 * high-damage carries carry proportionally higher weight than low-damage tanks.
 */
export function computeAramTeamDamageBalance(
    championKeys: readonly (string | undefined)[],
    aramDataset?: AramDataset,
    aramDataset30Days?: AramDataset,
): AramTeamDamageBalance {
    let totalPhysical = 0;
    let totalMagic = 0;
    let totalTrue = 0;
    let validChampions = 0;

    for (const rawKey of championKeys) {
        if (!rawKey) continue;
        const resolved = resolveAramChampionStats(
            rawKey,
            aramDataset,
            aramDataset30Days,
        );
        if (!resolved || resolved.breakdown.rawTotal <= 0) continue;

        totalPhysical += resolved.breakdown.rawPhysical;
        totalMagic += resolved.breakdown.rawMagic;
        totalTrue += resolved.breakdown.rawTrue;
        validChampions += 1;
    }

    const totalDamage = totalPhysical + totalMagic + totalTrue;
    if (totalDamage <= 0) {
        return {
            totalPhysical: 0,
            totalMagic: 0,
            totalTrue: 0,
            totalDamage: 0,
            physicalPct: 0,
            magicPct: 0,
            truePct: 0,
            neededType: null,
            skewLabel: null,
            validChampions: 0,
        };
    }

    const physicalPct = totalPhysical / totalDamage;
    const magicPct = totalMagic / totalDamage;
    const truePct = totalTrue / totalDamage;

    let neededType: DamageBalanceNeed = null;
    let skewLabel: string | null = null;
    if (physicalPct >= ARAM_TEAM_DAMAGE_SKEW_THRESHOLD) {
        neededType = "magic";
        skewLabel = "Heavy AD · Needs AP";
    } else if (magicPct >= ARAM_TEAM_DAMAGE_SKEW_THRESHOLD) {
        neededType = "physical";
        skewLabel = "Heavy AP · Needs AD";
    }

    return {
        totalPhysical,
        totalMagic,
        totalTrue,
        totalDamage,
        physicalPct,
        magicPct,
        truePct,
        neededType,
        skewLabel,
        validChampions,
    };
}

/**
 * Adapts raw-weighted ARAM opponent team damage balance into the shared
 * `TeamDamageProfileSummary` structure used by `buildEnemyMatchCallouts`.
 */
export function toEnemyTeamDamageSummary(
    balance: AramTeamDamageBalance,
): TeamDamageProfileSummary {
    let warning: TeamDamageWarning = null;
    if (balance.physicalPct >= 0.82) {
        warning = "FULL_AD";
    } else if (balance.physicalPct >= 0.72) {
        warning = "HEAVY_AD";
    } else if (balance.magicPct >= 0.82) {
        warning = "FULL_AP";
    } else if (balance.magicPct >= 0.72) {
        warning = "HEAVY_AP";
    }

    return {
        physicalShare: balance.physicalPct,
        magicShare: balance.magicPct,
        trueShare: balance.truePct,
        warning,
        validChampions: balance.validChampions,
    };
}

function computeCappedBalanceBonus(
    championNeedShare: number,
    teamSkewShare: number,
) {
    const shareProgress = Math.min(
        1,
        Math.max(
            0,
            (championNeedShare - ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD) /
                (1 - ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD),
        ),
    );
    const skewProgress = Math.min(
        1,
        Math.max(
            0,
            (teamSkewShare - ARAM_TEAM_DAMAGE_SKEW_THRESHOLD) /
                (1 - ARAM_TEAM_DAMAGE_SKEW_THRESHOLD),
        ),
    );
    const rawBonus = 0.012 + 0.008 * (0.5 * shareProgress + 0.5 * skewProgress);
    return Math.min(ARAM_MAX_BALANCE_BONUS, Math.max(0, rawBonus));
}

export function evaluateBenchBalanceFit(
    teamBalance: AramTeamDamageBalance,
    championBreakdown: ChampionDamageBreakdown,
): {
    balanceBadge: AramBalanceBadge;
    balanceBonus: number;
} {
    if (
        teamBalance.validChampions === 0 ||
        championBreakdown.rawTotal <= 0 ||
        teamBalance.neededType === null
    ) {
        return { balanceBadge: null, balanceBonus: 0 };
    }

    if (
        teamBalance.neededType === "magic" &&
        championBreakdown.magicShare >= ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD
    ) {
        return {
            balanceBadge: "+AP",
            balanceBonus: computeCappedBalanceBonus(
                championBreakdown.magicShare,
                teamBalance.physicalPct,
            ),
        };
    }

    if (
        teamBalance.neededType === "physical" &&
        championBreakdown.physicalShare >= ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD
    ) {
        return {
            balanceBadge: "+AD",
            balanceBonus: computeCappedBalanceBonus(
                championBreakdown.physicalShare,
                teamBalance.magicPct,
            ),
        };
    }

    return { balanceBadge: null, balanceBonus: 0 };
}

/**
 * Ranks live ARAM bench champions by `ARAM Base Winrate + capped Damage Balance Bonus`
 * while preserving true raw winrates for UI display.
 */
export function rankAramBenchChampions(params: {
    benchChampions: readonly LolChampSelectBenchChampion[];
    allyChampKeys: readonly (string | undefined)[];
    aramDataset?: AramDataset;
    aramDataset30Days?: AramDataset;
}): {
    teamBalance: AramTeamDamageBalance;
    entries: RankedAramBenchEntry[];
} {
    const teamBalance = computeAramTeamDamageBalance(
        params.allyChampKeys,
        params.aramDataset,
        params.aramDataset30Days,
    );

    const seen = new Set<number>();
    const entries: RankedAramBenchEntry[] = [];

    for (const bench of params.benchChampions) {
        if (bench.championId <= 0 || seen.has(bench.championId)) continue;
        seen.add(bench.championId);

        const key = String(bench.championId);
        const resolved = resolveAramChampionStats(
            key,
            params.aramDataset,
            params.aramDataset30Days,
        );

        if (!resolved) {
            entries.push({
                championKey: key,
                name: key,
                alias: key,
                isPriority: bench.isPriority,
                hasStats: false,
                winrate: 0,
                pickrate: 0,
                games: 0,
                used30DayData: false,
                breakdown: getChampionDamageBreakdown(undefined),
                balanceBadge: null,
                balanceBonus: 0,
                benchScore: -1,
            });
            continue;
        }

        const { balanceBadge, balanceBonus } = evaluateBenchBalanceFit(
            teamBalance,
            resolved.breakdown,
        );

        entries.push({
            championKey: key,
            name: resolved.stats.name,
            alias: resolved.stats.id,
            isPriority: bench.isPriority,
            hasStats: true,
            winrate: resolved.stats.winrate,
            pickrate: resolved.stats.pickrate,
            games: resolved.stats.games,
            tier: resolved.stats.tier,
            used30DayData: resolved.used30DayData,
            breakdown: resolved.breakdown,
            balanceBadge,
            balanceBonus,
            benchScore: resolved.stats.winrate + balanceBonus,
        });
    }

    entries.sort((a, b) => {
        if (a.hasStats !== b.hasStats) return a.hasStats ? -1 : 1;
        if (Math.abs(b.benchScore - a.benchScore) > 1e-6) {
            return b.benchScore - a.benchScore;
        }
        if (Math.abs(b.winrate - a.winrate) > 1e-6) {
            return b.winrate - a.winrate;
        }
        if (Math.abs(b.pickrate - a.pickrate) > 1e-6) {
            return b.pickrate - a.pickrate;
        }
        return a.name.localeCompare(b.name);
    });

    return { teamBalance, entries };
}

/**
 * Returns all ARAM champions sorted by ARAM winrate descending (using 30-day fallback
 * when current patch samples are small or absent).
 */
export function listSortedAramChampions(
    aramDataset?: AramDataset,
    aramDataset30Days?: AramDataset,
): AramTierListEntry[] {
    const keys = new Set<string>([
        ...Object.keys(aramDataset?.championData ?? {}),
        ...Object.keys(aramDataset30Days?.championData ?? {}),
    ]);

    const entries: AramTierListEntry[] = [];
    for (const key of keys) {
        const resolved = resolveAramChampionStats(
            key,
            aramDataset,
            aramDataset30Days,
        );
        if (!resolved || resolved.stats.games <= 0) continue;

        entries.push({
            championKey: key,
            id: resolved.stats.id,
            name: resolved.stats.name,
            winrate: resolved.stats.winrate,
            pickrate: resolved.stats.pickrate,
            games: resolved.stats.games,
            tier: resolved.stats.tier,
            used30DayData: resolved.used30DayData,
            breakdown: resolved.breakdown,
            stats: resolved.stats,
        });
    }

    entries.sort((a, b) => {
        if (Math.abs(b.winrate - a.winrate) > 1e-6) {
            return b.winrate - a.winrate;
        }
        if (b.games !== a.games) {
            return b.games - a.games;
        }
        return a.name.localeCompare(b.name);
    });

    return entries;
}

/**
 * Resolves an ARAM build snapshot from `aram-item-builds.json`, applying automatic
 * 30-day stabilization when current patch sample size is small or core builds are empty.
 */
export function resolveAramBuild(
    builds: AramItemBuildsDataset["builds"] | undefined,
    championId: string | number,
    options?: {
        use30DayStabilize?: boolean;
        minPatchGames?: number;
    },
): ResolvedRoleBuild | null {
    if (!builds) return null;
    const entry: AramChampionBuildData | undefined = builds[String(championId)];
    if (!entry) return null;

    const use30DayStabilize = options?.use30DayStabilize ?? true;
    const minPatchGames =
        options?.minPatchGames ?? ARAM_BUILD_MIN_PATCH_GAMES;

    const wrap = (
        snapshot: RoleBuildSnapshot,
        used30DayData: boolean,
        source: "current-patch" | "30-days",
    ): ResolvedRoleBuild => ({
        role: "aram",
        snapshot,
        used30DayData,
        source,
    });

    const current = entry.currentPatch;
    const thirty = entry.thirtyDays;

    if (!use30DayStabilize) {
        return current && current.games > 0
            ? wrap(current, false, "current-patch")
            : null;
    }

    if (
        current &&
        current.games >= minPatchGames &&
        current.coreBuilds.length > 0
    ) {
        return wrap(current, false, "current-patch");
    }

    if (thirty && thirty.games > 0) {
        return wrap(thirty, true, "30-days");
    }

    if (current && current.games > 0) {
        return wrap(current, false, "current-patch");
    }

    return null;
}
