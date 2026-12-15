import {
    LOW_SAMPLE_PATCH_GAMES_THRESHOLD,
    type ResolvedRoleBuild,
    type RoleBuildSnapshot,
} from "@shakedown/core/src/builds";
import type {
    TeamDamageProfileSummary,
    TeamDamageWarning,
} from "@shakedown/core/src/damage-distribution/damage-distribution";
import type { ChampionDamageProfile } from "@shakedown/core/src/models/dataset/ChampionDamageProfile";
import type {
    AramChampionBuildData,
    AramChampionStats,
    AramDataset,
    AramItemBuildsDataset,
    LolChampSelectBenchChampion,
} from "../types/Aram";

export const ARAM_MIN_PATCH_GAMES = 150;
export const ARAM_TEAM_DAMAGE_SKEW_THRESHOLD = 0.65;
export const ARAM_SKEW_PENALTY_FULL = 0.85;
export const ARAM_MAX_SKEW_PENALTY = 0.02;
export const ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD = 0.55;
export const ARAM_BEST_PICK_MIN_DELTA = 0.005;
export const ARAM_BUILD_MIN_PATCH_GAMES = LOW_SAMPLE_PATCH_GAMES_THRESHOLD;

const WR_EPS = 1e-4;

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

export type AramTeamWinrateEstimate = {
    estimatedWinrate: number;
    baseWinrate: number;
    skewPenalty: number;
    teamBalance: AramTeamDamageBalance;
    validChampions: number;
};

export type ResolvedAramChampionStats = {
    stats: AramChampionStats;
    used30DayData: boolean;
    breakdown: ChampionDamageBreakdown;
};

export type EvaluatedAramBenchEntry = {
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
    delta: number | null;
    swappedTeamWinrate: number | null;
    balanceTag: AramBalanceBadge;
    isBestPick: boolean;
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

export function clampAramWinrate(wr: number) {
    if (!Number.isFinite(wr)) return 0.5;
    return Math.min(1 - WR_EPS, Math.max(WR_EPS, wr));
}

export function logit(probability: number) {
    const p = clampAramWinrate(probability);
    return Math.log(p / (1 - p));
}

export function sigmoid(logOdds: number) {
    return 1 / (1 + Math.exp(-logOdds));
}

function resolveDatasetAvgWinrate(
    used30DayData: boolean,
    aramDataset?: AramDataset,
    aramDataset30Days?: AramDataset,
) {
    const primaryAvg = aramDataset?.avgWinrate;
    const thirtyAvg = aramDataset30Days?.avgWinrate;
    const candidate = used30DayData
        ? (thirtyAvg ?? primaryAvg)
        : (primaryAvg ?? thirtyAvg);
    if (
        typeof candidate === "number" &&
        Number.isFinite(candidate) &&
        candidate > 0 &&
        candidate < 1
    ) {
        return candidate;
    }
    return 0.5;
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
 * Sums raw `damageProfile.{physical, magic, true}` across active team members so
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
 * Continuous piecewise-linear damage-skew penalty:
 * `0` up to 65% physical/magic share, then linear to `-0.02` at `>= 85%`.
 */
export function computeDamageSkewPenalty(teamBalance: AramTeamDamageBalance) {
    if (teamBalance.validChampions === 0) return 0;
    const dominantShare = Math.max(
        teamBalance.physicalPct,
        teamBalance.magicPct,
    );
    if (dominantShare <= ARAM_TEAM_DAMAGE_SKEW_THRESHOLD) {
        return 0;
    }
    if (dominantShare >= ARAM_SKEW_PENALTY_FULL) {
        return ARAM_MAX_SKEW_PENALTY;
    }
    const progress =
        (dominantShare - ARAM_TEAM_DAMAGE_SKEW_THRESHOLD) /
        (ARAM_SKEW_PENALTY_FULL - ARAM_TEAM_DAMAGE_SKEW_THRESHOLD);
    return ARAM_MAX_SKEW_PENALTY * progress;
}

/**
 * Estimates calibrated ARAM team winrate by summing log-odds deltas centered around
 * dataset `avgWinrate` (fallback 0.50), converting via sigmoid, and subtracting the
 * continuous damage-skew penalty.
 */
export function estimateAramTeamWinrate(
    allyChampKeys: readonly (string | undefined)[],
    aramDataset?: AramDataset,
    aramDataset30Days?: AramDataset,
): AramTeamWinrateEstimate {
    let sumLogOddsDelta = 0;
    let validChampions = 0;

    for (const rawKey of allyChampKeys) {
        if (!rawKey) continue;
        const resolved = resolveAramChampionStats(
            rawKey,
            aramDataset,
            aramDataset30Days,
        );
        if (!resolved || resolved.stats.games <= 0) continue;

        const avgWr = resolveDatasetAvgWinrate(
            resolved.used30DayData,
            aramDataset,
            aramDataset30Days,
        );
        sumLogOddsDelta += logit(resolved.stats.winrate) - logit(avgWr);
        validChampions += 1;
    }

    const baseWinrate = validChampions > 0 ? sigmoid(sumLogOddsDelta) : 0.5;
    const teamBalance = computeAramTeamDamageBalance(
        allyChampKeys,
        aramDataset,
        aramDataset30Days,
    );
    const skewPenalty = computeDamageSkewPenalty(teamBalance);
    const estimatedWinrate = clampAramWinrate(baseWinrate - skewPenalty);

    return {
        estimatedWinrate,
        baseWinrate,
        skewPenalty,
        teamBalance,
        validChampions,
    };
}

/**
 * Evaluates counterfactual swap deltas for each bench champion when swapped into
 * `localPlayerSlotIndex`, preserving the EXACT LCU bench array order (no sorting).
 */
export function evaluateAramBenchDeltas(params: {
    benchChampions: readonly LolChampSelectBenchChampion[];
    allyChampKeys: readonly (string | undefined)[];
    localPlayerSlotIndex: number;
    aramDataset?: AramDataset;
    aramDataset30Days?: AramDataset;
}): {
    teamEstimate: AramTeamWinrateEstimate;
    entries: EvaluatedAramBenchEntry[];
} {
    const teamEstimate = estimateAramTeamWinrate(
        params.allyChampKeys,
        params.aramDataset,
        params.aramDataset30Days,
    );

    const hasValidLocalSlot =
        params.localPlayerSlotIndex >= 0 &&
        params.localPlayerSlotIndex < Math.max(5, params.allyChampKeys.length);

    const seen = new Set<number>();
    const rawEntries: EvaluatedAramBenchEntry[] = [];
    let maxPositiveDelta = -Infinity;

    for (const bench of params.benchChampions) {
        if (bench.championId <= 0 || seen.has(bench.championId)) continue;
        seen.add(bench.championId);

        const key = String(bench.championId);
        const resolved = resolveAramChampionStats(
            key,
            params.aramDataset,
            params.aramDataset30Days,
        );
        const hasStats = Boolean(resolved && resolved.stats.games > 0);

        if (!resolved) {
            rawEntries.push({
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
                delta: null,
                swappedTeamWinrate: null,
                balanceTag: null,
                isBestPick: false,
            });
            continue;
        }

        let delta: number | null = null;
        let swappedTeamWinrate: number | null = null;
        let balanceTag: AramBalanceBadge = null;

        if (hasValidLocalSlot && hasStats) {
            const slotCount = Math.max(5, params.allyChampKeys.length);
            const swappedKeys = Array.from({ length: slotCount }, (_, i) =>
                i === params.localPlayerSlotIndex
                    ? key
                    : params.allyChampKeys[i],
            );
            const swappedEst = estimateAramTeamWinrate(
                swappedKeys,
                params.aramDataset,
                params.aramDataset30Days,
            );
            swappedTeamWinrate = swappedEst.estimatedWinrate;
            delta = swappedEst.estimatedWinrate - teamEstimate.estimatedWinrate;
            if (delta > maxPositiveDelta) {
                maxPositiveDelta = delta;
            }

            const penaltyReduction =
                teamEstimate.skewPenalty - swappedEst.skewPenalty;
            const currentNeeded = teamEstimate.teamBalance.neededType;
            if (currentNeeded === "magic") {
                const skewImprovedSignificantly =
                    penaltyReduction >= 0.0015 ||
                    (teamEstimate.teamBalance.physicalPct >=
                        ARAM_SKEW_PENALTY_FULL &&
                        swappedEst.teamBalance.physicalPct <=
                            teamEstimate.teamBalance.physicalPct - 0.05);
                if (
                    skewImprovedSignificantly &&
                    resolved.breakdown.magicShare >=
                        ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD
                ) {
                    balanceTag = "+AP";
                }
            } else if (currentNeeded === "physical") {
                const skewImprovedSignificantly =
                    penaltyReduction >= 0.0015 ||
                    (teamEstimate.teamBalance.magicPct >=
                        ARAM_SKEW_PENALTY_FULL &&
                        swappedEst.teamBalance.magicPct <=
                            teamEstimate.teamBalance.magicPct - 0.05);
                if (
                    skewImprovedSignificantly &&
                    resolved.breakdown.physicalShare >=
                        ARAM_CHAMPION_BALANCE_SHARE_THRESHOLD
                ) {
                    balanceTag = "+AD";
                }
            }
        }

        rawEntries.push({
            championKey: key,
            name: resolved.stats.name,
            alias: resolved.stats.id,
            isPriority: bench.isPriority,
            hasStats,
            winrate: resolved.stats.winrate,
            pickrate: resolved.stats.pickrate,
            games: resolved.stats.games,
            tier: resolved.stats.tier,
            used30DayData: resolved.used30DayData,
            breakdown: resolved.breakdown,
            delta,
            swappedTeamWinrate,
            balanceTag,
            isBestPick: false,
        });
    }

    if (maxPositiveDelta >= ARAM_BEST_PICK_MIN_DELTA) {
        let marked = false;
        for (const entry of rawEntries) {
            if (
                !marked &&
                entry.delta !== null &&
                entry.delta >= maxPositiveDelta - 1e-6
            ) {
                entry.isBestPick = true;
                marked = true;
            }
        }
    }

    return {
        teamEstimate,
        entries: rawEntries,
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

export type AramManualChampionStatus =
    | "available"
    | "ally_picked"
    | "enemy_picked"
    | "banned";

/**
 * Determines champion availability in Custom ARAM manual pick modes (`BLIND_PICK`,
 * `DRAFT_MODE`, `TOURNAMENT_DRAFT`). Blind pick only marks locked own-team slots
 * because cross-team mirrors are allowed and bans are disabled; Draft and Tournament
 * mark both teams and bans across teams.
 */
export function getAramManualChampionStatus(params: {
    championKey: string;
    pickType: string | null;
    allyTeam: readonly { championKey?: string; hovered?: boolean }[];
    opponentTeam: readonly { championKey?: string; hovered?: boolean }[];
    allyBans: readonly (string | undefined)[];
    opponentBans: readonly (string | undefined)[];
}): AramManualChampionStatus {
    const isBlindPick = params.pickType === "BLIND_PICK";

    if (!isBlindPick) {
        if (
            params.allyBans.includes(params.championKey) ||
            params.opponentBans.includes(params.championKey)
        ) {
            return "banned";
        }
    }

    if (
        params.allyTeam.some(
            (slot) => slot.championKey === params.championKey && !slot.hovered,
        )
    ) {
        return "ally_picked";
    }

    if (
        !isBlindPick &&
        params.opponentTeam.some(
            (slot) => slot.championKey === params.championKey && !slot.hovered,
        )
    ) {
        return "enemy_picked";
    }

    return "available";
}
