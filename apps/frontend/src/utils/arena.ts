import type {
    CoreBuildEntry,
    ItemStatEntry,
    SkillMaxOrderEntry,
    StarterBuildEntry,
} from "@shakedown/core/src/builds/types";
import type { SummonerIdentityLike } from "@shakedown/core/src/draft/history";
import type { LiveGameSnapshot } from "../api/live-api";
import type {
    ArenaAugmentFilterRarity,
    ArenaAugmentMeta,
    ArenaAugmentStat,
    ArenaBuildSnapshot,
    ArenaChampionStats,
    ArenaDataset,
    ArenaItemBuildsDataset,
    ArenaStaticData,
    ArenaStaticItemMeta,
    ArenaSynergyTuple,
    ArenaTrioMeta,
    ResolvedArenaBuild,
} from "../types/Arena";
import type { LolEndOfGameStatsBlock } from "../types/Lcu";
import { resolveDatasetChampionKey } from "./loadingRoleSync";
import { matchesActiveRiotId } from "./matchPhase";

export const ARENA_MIN_PATCH_GAMES = 150;
export const ARENA_BLEND_MIN_PATCH_GAMES = 2500;
export const ARENA_SYNERGY_PRIOR_GAMES = 80;
export const ARENA_MAX_TEAM_SIZE = 3;

export const ARENA_AUGMENT_PRIOR_WEIGHT = 120;
export const ARENA_PRISMATIC_PRIOR_WEIGHT = 120;
export const ARENA_CORE_PRIOR_WEIGHT = 80;
export const ARENA_SITUATIONAL_PRIOR_WEIGHT = 80;

export const ARENA_LOW_SAMPLE_MIN_GAMES = 40;
export const ARENA_LOW_SAMPLE_MIN_PR = 0.004; // 0.4%

export const ARENA_DEFAULT_VISIBLE_AUGMENTS = 10;
export const ARENA_DEFAULT_VISIBLE_PRISMATICS = 8;

const KNOWN_ARENA_ANVIL_IDS = new Set([
    "220000", // Stat Bonus
    "220001", // Legendary Fighter Item Anvil
    "220002", // Legendary Marksman Item Anvil
    "220003", // Legendary Assassin Item Anvil
    "220004", // Legendary Mage Item Anvil
    "220005", // Legendary Tank Item Anvil
    "220006", // Legendary Support Item Anvil
    "220007", // Prismatic Item Anvil
    "220008", // Anvil Voucher
    "220009", // Gold Stat Anvil Voucher
    "220010", // Prismatic Stat Voucher
    "220011", // Bravery Voucher
]);

export type ResolvedArenaChampionStats = {
    stats: ArenaChampionStats;
    used30DayData: boolean;
};

export type ArenaPairSynergyDetail = {
    teammateKey: string;
    teammateName: string;
    winrate: number;
    rawDelta: number;
    shrunkDelta: number;
    games: number;
};

export type ArenaTierListEntry = {
    championKey: string;
    id: string;
    name: string;
    winrate: number; // Top-3 rate (0..1)
    firstPlaceRate: number;
    avgPlacement: number;
    placements: [number, number, number, number, number, number];
    pickrate: number;
    banrate: number;
    games: number;
    tier?: string;
    used30DayData: boolean;
    synergyScore: number; // base Top-3 WR + shrunk trio synergy delta
    synergyDelta: number | null; // null when no teammates selected/available
    pairDetails: ArenaPairSynergyDetail[];
    stats: ArenaChampionStats;
};

export type EvaluatedArenaAugmentEntry = {
    id: number;
    name: string;
    description?: string;
    rarity: ArenaAugmentMeta["rarity"];
    iconUrl: string;
    games: number;
    pickrate: number;
    winrate: number; // Bayesian-adjusted WR used for sorting & primary display
    rawWinrate: number;
    priorWinrate: number;
    delta: number; // adjusted WR - champion base WR
    rawDelta: number;
    isLowSample: boolean;
    slots: [number, number, number, number];
    matchesName: boolean;
};

export type EvaluatedArenaItemEntry = ItemStatEntry & {
    rawWinrate: number;
    priorWinrate: number;
    delta: number; // adjusted WR - champion base WR
    rawDelta: number;
    isLowSample: boolean;
};

export type EvaluatedArenaCoreBuildEntry = CoreBuildEntry & {
    rawWinrate: number;
    priorWinrate: number;
    isLowSample: boolean;
    hasAnvil: boolean;
    badge: "popular" | "best_wr" | "rank";
    rankNumber: number;
};

/**
 * Central Bayesian shrinkage formula for Arena winrates:
 * `adjustedWr = (games * rawWr + priorWeight * priorWr) / (games + priorWeight)`.
 */
export function computeBayesianWinrate(
    rawWinrate: number,
    games: number,
    priorWinrate: number,
    priorWeight: number,
): number {
    const safeGames = Number.isFinite(games) && games > 0 ? games : 0;
    const safePrior = Number.isFinite(priorWinrate)
        ? Math.min(1, Math.max(0, priorWinrate))
        : 0.5;
    const safeRaw = Number.isFinite(rawWinrate)
        ? Math.min(1, Math.max(0, rawWinrate))
        : safePrior;
    const safeWeight = Number.isFinite(priorWeight) && priorWeight > 0 ? priorWeight : 0;
    const denom = safeGames + safeWeight;
    if (denom <= 0) return safePrior;
    return (safeGames * safeRaw + safeWeight * safePrior) / denom;
}

/**
 * Computes sample-weighted mean winrate across a group of items/builds
 * (prevents survivorship bias when shrinking 3-item Core Builds or late Situational items).
 */
export function computeWeightedMeanWinrate(
    entries: readonly { games: number; winrate: number }[],
    fallbackWinrate = 0.5,
): number {
    let totalGames = 0;
    let totalWins = 0;
    for (const e of entries) {
        if (!Number.isFinite(e.games) || e.games <= 0) continue;
        if (!Number.isFinite(e.winrate)) continue;
        totalGames += e.games;
        totalWins += e.games * Math.min(1, Math.max(0, e.winrate));
    }
    return totalGames > 0 ? totalWins / totalGames : fallbackWinrate;
}

export function isLowSampleArenaEntry(
    games: number,
    pickrate: number,
    minGames = ARENA_LOW_SAMPLE_MIN_GAMES,
    minPickrate = ARENA_LOW_SAMPLE_MIN_PR,
): boolean {
    if (!Number.isFinite(games) || games < minGames) return true;
    if (!Number.isFinite(pickrate) || pickrate < minPickrate) return true;
    return false;
}

/**
 * Identifies Arena Item/Stat Anvil IDs (`220000`..`220011` and metadata fallback)
 * so Core Build Paths can cap Anvil gambling paths cleanly.
 */
export function isArenaAnvilItemId(
    itemId: string,
    itemMeta?: Record<string, ArenaStaticItemMeta>,
): boolean {
    const clean = itemId.trim();
    if (KNOWN_ARENA_ANVIL_IDS.has(clean)) return true;
    const meta = itemMeta?.[clean];
    if (!meta) return false;
    const name = meta.name.trim();
    if (
        /\banvil\b/i.test(name) ||
        /^legendary\s+\w+\s+item$/i.test(name) ||
        /^prismatic\s+item$/i.test(name) ||
        /^stat\s+bonus$/i.test(name)
    ) {
        return true;
    }
    if (meta.description && /semi-random selection/i.test(meta.description)) {
        return true;
    }
    return false;
}

export function formatArenaPlacementOrdinal(placement: number | undefined): string {
    if (placement === 1) return "1st";
    if (placement === 2) return "2nd";
    if (placement === 3) return "3rd";
    if (placement !== undefined && placement >= 4 && placement <= 6) {
        return `${placement}th`;
    }
    return "—";
}

export function resolveArenaChampionStats(
    championKey: string,
    arenaDataset?: ArenaDataset,
    arenaDataset30Days?: ArenaDataset,
    minPatchGames = ARENA_MIN_PATCH_GAMES,
): ResolvedArenaChampionStats | undefined {
    const primary = arenaDataset?.championData[championKey];
    const fallback = arenaDataset30Days?.championData[championKey];

    if (primary && primary.games >= minPatchGames) {
        return { stats: primary, used30DayData: false };
    }
    if (fallback && fallback.games > 0) {
        return { stats: fallback, used30DayData: true };
    }
    if (primary && primary.games > 0) {
        return { stats: primary, used30DayData: false };
    }
    if (primary) return { stats: primary, used30DayData: false };
    if (fallback) return { stats: fallback, used30DayData: true };
    return undefined;
}

function lookupPairSynergy(
    candidate: ArenaChampionStats,
    teammateKey: string,
    teammateStats: ArenaChampionStats | undefined,
): ArenaSynergyTuple | undefined {
    const direct = candidate.synergies?.[teammateKey];
    if (direct && direct[2] > 0) return direct;
    const reverse = teammateStats?.synergies?.[candidate.key];
    if (reverse && reverse[2] > 0) return reverse;
    return undefined;
}

/**
 * Computes combined Trio Synergy Score for a candidate champion alongside 1 or 2 teammates.
 * Uses Bayesian shrinkage (`n / (n + prior)`) on each teammate's `team.middle` `delta1`
 * so tiny-sample flukes never distort the Arena tier list.
 */
export function computeArenaTrioSynergyScore(params: {
    candidateKey: string;
    teammateKeys: readonly (string | undefined)[];
    arenaDataset?: ArenaDataset;
    arenaDataset30Days?: ArenaDataset;
    priorGames?: number;
}): {
    baseWinrate: number;
    synergyScore: number;
    synergyDelta: number | null;
    pairDetails: ArenaPairSynergyDetail[];
} {
    const resolved = resolveArenaChampionStats(
        params.candidateKey,
        params.arenaDataset,
        params.arenaDataset30Days,
    );
    const baseWinrate = resolved?.stats.winrate ?? 0.5;
    if (!resolved) {
        return {
            baseWinrate,
            synergyScore: baseWinrate,
            synergyDelta: null,
            pairDetails: [],
        };
    }

    const priorGames = params.priorGames ?? ARENA_SYNERGY_PRIOR_GAMES;
    const uniqueMates: string[] = [];
    for (const key of params.teammateKeys) {
        if (
            !key ||
            key === "0" ||
            key === params.candidateKey ||
            uniqueMates.includes(key)
        ) {
            continue;
        }
        uniqueMates.push(key);
        if (uniqueMates.length >= 2) break; // Arena trio = self + max 2 teammates
    }

    if (uniqueMates.length === 0) {
        return {
            baseWinrate,
            synergyScore: baseWinrate,
            synergyDelta: null,
            pairDetails: [],
        };
    }

    const pairDetails: ArenaPairSynergyDetail[] = [];
    let totalShrunkDelta = 0;

    for (const mateKey of uniqueMates) {
        const mateResolved = resolveArenaChampionStats(
            mateKey,
            params.arenaDataset,
            params.arenaDataset30Days,
        );
        const pair = lookupPairSynergy(
            resolved.stats,
            mateKey,
            mateResolved?.stats,
        );
        if (!pair) continue;

        const [wr, rawDelta, games] = pair;
        const shrinkFactor = games / (games + priorGames);
        const shrunkDelta = rawDelta * shrinkFactor;
        totalShrunkDelta += shrunkDelta;
        pairDetails.push({
            teammateKey: mateKey,
            teammateName: mateResolved?.stats.name ?? mateKey,
            winrate: wr,
            rawDelta,
            shrunkDelta,
            games,
        });
    }

    if (pairDetails.length === 0) {
        return {
            baseWinrate,
            synergyScore: baseWinrate,
            synergyDelta: null,
            pairDetails: [],
        };
    }

    // Average pairwise synergy deltas when 2 teammates are present to stay calibrated.
    const combinedDelta =
        pairDetails.length === 2 ? totalShrunkDelta * 0.75 : totalShrunkDelta;
    const synergyScore = Math.max(
        0.01,
        Math.min(0.99, baseWinrate + combinedDelta),
    );

    return {
        baseWinrate,
        synergyScore,
        synergyDelta: combinedDelta,
        pairDetails,
    };
}

/**
 * Estimates a Trio's expected Top-3 winrate (1..3 slots, strictly capped at 3).
 */
export function estimateArenaTrioWinrate(
    trioKeys: readonly (string | undefined)[],
    arenaDataset?: ArenaDataset,
    arenaDataset30Days?: ArenaDataset,
): {
    estimatedWinrate: number;
    avgPlacement: number;
    validChampions: number;
    synergyBonus: number;
} {
    const cleanKeys: string[] = [];
    for (const k of trioKeys) {
        if (!k || k === "0" || cleanKeys.includes(k)) continue;
        cleanKeys.push(k);
        if (cleanKeys.length >= ARENA_MAX_TEAM_SIZE) break;
    }

    let wrSum = 0;
    let placeSum = 0;
    let validChampions = 0;
    for (const key of cleanKeys) {
        const resolved = resolveArenaChampionStats(
            key,
            arenaDataset,
            arenaDataset30Days,
        );
        if (!resolved || resolved.stats.games <= 0) continue;
        wrSum += resolved.stats.winrate;
        placeSum += resolved.stats.avgPlacement;
        validChampions += 1;
    }

    if (validChampions === 0) {
        return {
            estimatedWinrate: 0.5,
            avgPlacement: 3.5,
            validChampions: 0,
            synergyBonus: 0,
        };
    }

    let synergyBonus = 0;
    let pairCount = 0;
    for (let i = 0; i < cleanKeys.length; i++) {
        for (let j = i + 1; j < cleanKeys.length; j++) {
            const a = resolveArenaChampionStats(
                cleanKeys[i]!,
                arenaDataset,
                arenaDataset30Days,
            );
            const b = resolveArenaChampionStats(
                cleanKeys[j]!,
                arenaDataset,
                arenaDataset30Days,
            );
            if (!a || !b) continue;
            const pair = lookupPairSynergy(a.stats, b.stats.key, b.stats);
            if (!pair) continue;
            const shrink = pair[2] / (pair[2] + ARENA_SYNERGY_PRIOR_GAMES);
            synergyBonus += pair[1] * shrink;
            pairCount += 1;
        }
    }
    const avgSynergy = pairCount > 0 ? synergyBonus / pairCount : 0;
    const baseWr = wrSum / validChampions;
    return {
        estimatedWinrate: Math.max(0.01, Math.min(0.99, baseWr + avgSynergy)),
        avgPlacement: Math.round((placeSum / validChampions) * 100) / 100,
        validChampions,
        synergyBonus: avgSynergy,
    };
}

export function listSortedArenaChampions(
    arenaDataset?: ArenaDataset,
    arenaDataset30Days?: ArenaDataset,
    teammateKeys: readonly (string | undefined)[] = [],
): ArenaTierListEntry[] {
    const allKeys = new Set<string>([
        ...Object.keys(arenaDataset?.championData ?? {}),
        ...Object.keys(arenaDataset30Days?.championData ?? {}),
    ]);

    const hasTeammates = teammateKeys.some(Boolean);
    const entries: ArenaTierListEntry[] = [];

    for (const key of allKeys) {
        const resolved = resolveArenaChampionStats(
            key,
            arenaDataset,
            arenaDataset30Days,
        );
        if (!resolved || resolved.stats.games <= 0) continue;

        const synergy = computeArenaTrioSynergyScore({
            candidateKey: key,
            teammateKeys,
            arenaDataset,
            arenaDataset30Days,
        });

        entries.push({
            championKey: key,
            id: resolved.stats.id,
            name: resolved.stats.name,
            winrate: resolved.stats.winrate,
            firstPlaceRate: resolved.stats.firstPlaceRate,
            avgPlacement: resolved.stats.avgPlacement,
            placements: resolved.stats.placements,
            pickrate: resolved.stats.pickrate,
            banrate: resolved.stats.banrate,
            games: resolved.stats.games,
            tier: resolved.stats.tier,
            used30DayData: resolved.used30DayData,
            synergyScore: synergy.synergyScore,
            synergyDelta: synergy.synergyDelta,
            pairDetails: synergy.pairDetails,
            stats: resolved.stats,
        });
    }

    entries.sort((a, b) => {
        const scoreA = hasTeammates ? a.synergyScore : a.winrate;
        const scoreB = hasTeammates ? b.synergyScore : b.winrate;
        if (Math.abs(scoreB - scoreA) > 1e-6) return scoreB - scoreA;
        if (Math.abs(b.firstPlaceRate - a.firstPlaceRate) > 1e-6) {
            return b.firstPlaceRate - a.firstPlaceRate;
        }
        return a.name.localeCompare(b.name);
    });

    return entries;
}

function blendAugmentLists(
    current: readonly ArenaAugmentStat[],
    thirty: readonly ArenaAugmentStat[],
    totalGamesCur: number,
    totalGames30: number,
): ArenaAugmentStat[] {
    const map = new Map<
        number,
        {
            id: number;
            gamesWeight: number;
            weightedWins: number;
            displayGames: number;
            slots: [number, number, number, number];
        }
    >();
    const denomGames = Math.max(1, totalGamesCur + totalGames30);

    const add = (list: readonly ArenaAugmentStat[]) => {
        for (const a of list) {
            if (!Number.isFinite(a.id) || a.id <= 0 || a.games <= 0) continue;
            const cur = map.get(a.id) ?? {
                id: a.id,
                gamesWeight: 0,
                weightedWins: 0,
                displayGames: 0,
                slots: [0, 0, 0, 0] as [number, number, number, number],
            };
            cur.gamesWeight += a.games;
            cur.weightedWins += a.games * a.winrate;
            cur.displayGames = Math.max(cur.displayGames, a.games);
            cur.slots = [
                cur.slots[0] + a.slots[0],
                cur.slots[1] + a.slots[1],
                cur.slots[2] + a.slots[2],
                cur.slots[3] + a.slots[3],
            ];
            map.set(a.id, cur);
        }
    };

    add(current);
    add(thirty);

    return Array.from(map.values())
        .map((e) => ({
            id: e.id,
            games: e.displayGames,
            pickrate: Math.min(1, e.gamesWeight / denomGames),
            winrate: e.gamesWeight > 0 ? e.weightedWins / e.gamesWeight : 0.5,
            slots: e.slots,
        }))
        .sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);
}

function blendItemStatLists(
    current: readonly ItemStatEntry[],
    thirty: readonly ItemStatEntry[],
    totalGamesCur: number,
    totalGames30: number,
): ItemStatEntry[] {
    const map = new Map<
        string,
        { itemId: string; gamesWeight: number; weightedWins: number; displayGames: number }
    >();
    const denomGames = Math.max(1, totalGamesCur + totalGames30);

    const add = (list: readonly ItemStatEntry[]) => {
        for (const item of list) {
            if (!item.itemId || item.games <= 0) continue;
            const cur = map.get(item.itemId) ?? {
                itemId: item.itemId,
                gamesWeight: 0,
                weightedWins: 0,
                displayGames: 0,
            };
            cur.gamesWeight += item.games;
            cur.weightedWins += item.games * item.winrate;
            cur.displayGames = Math.max(cur.displayGames, item.games);
            map.set(item.itemId, cur);
        }
    };

    add(current);
    add(thirty);

    return Array.from(map.values())
        .map((e) => ({
            itemId: e.itemId,
            games: e.displayGames,
            pickrate: Math.min(1, e.gamesWeight / denomGames),
            winrate: e.gamesWeight > 0 ? e.weightedWins / e.gamesWeight : 0.5,
        }))
        .sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);
}

function blendStarterLists(
    current: readonly StarterBuildEntry[],
    thirty: readonly StarterBuildEntry[],
    totalGamesCur: number,
    totalGames30: number,
): StarterBuildEntry[] {
    const map = new Map<
        string,
        { itemIds: string[]; gamesWeight: number; weightedWins: number; displayGames: number }
    >();
    const denomGames = Math.max(1, totalGamesCur + totalGames30);

    const add = (list: readonly StarterBuildEntry[]) => {
        for (const st of list) {
            if (!st.itemIds.length || st.games <= 0) continue;
            const key = st.itemIds.join("_");
            const cur = map.get(key) ?? {
                itemIds: [...st.itemIds],
                gamesWeight: 0,
                weightedWins: 0,
                displayGames: 0,
            };
            cur.gamesWeight += st.games;
            cur.weightedWins += st.games * st.winrate;
            cur.displayGames = Math.max(cur.displayGames, st.games);
            map.set(key, cur);
        }
    };

    add(current);
    add(thirty);

    return Array.from(map.values())
        .map((e) => ({
            itemIds: e.itemIds,
            games: e.displayGames,
            pickrate: Math.min(1, e.gamesWeight / denomGames),
            winrate: e.gamesWeight > 0 ? e.weightedWins / e.gamesWeight : 0.5,
        }))
        .sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);
}

function blendCoreBuildLists(
    current: readonly CoreBuildEntry[],
    thirty: readonly CoreBuildEntry[],
    totalGamesCur: number,
    totalGames30: number,
): CoreBuildEntry[] {
    const map = new Map<
        string,
        {
            itemIds: [string, string, string];
            label: CoreBuildEntry["label"];
            gamesWeight: number;
            weightedWins: number;
            displayGames: number;
        }
    >();
    const denomGames = Math.max(1, totalGamesCur + totalGames30);

    const add = (list: readonly CoreBuildEntry[]) => {
        for (const core of list) {
            if (core.itemIds.length !== 3 || core.games <= 0) continue;
            const key = core.itemIds.join("_");
            const cur = map.get(key) ?? {
                itemIds: [...core.itemIds] as [string, string, string],
                label: core.label,
                gamesWeight: 0,
                weightedWins: 0,
                displayGames: 0,
            };
            cur.gamesWeight += core.games;
            cur.weightedWins += core.games * core.winrate;
            cur.displayGames = Math.max(cur.displayGames, core.games);
            map.set(key, cur);
        }
    };

    add(current);
    add(thirty);

    return Array.from(map.values())
        .map((e) => ({
            label: e.label,
            itemIds: e.itemIds,
            games: e.displayGames,
            pickrate: Math.min(1, e.gamesWeight / denomGames),
            winrate: e.gamesWeight > 0 ? e.weightedWins / e.gamesWeight : 0.5,
        }))
        .sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);
}

function blendSkillMaxOrders(
    current: readonly SkillMaxOrderEntry[] | undefined,
    thirty: readonly SkillMaxOrderEntry[] | undefined,
): SkillMaxOrderEntry[] | undefined {
    const curList = current ?? [];
    const thirtyList = thirty ?? [];
    if (curList.length === 0 && thirtyList.length === 0) return undefined;

    const map = new Map<
        string,
        {
            order: string[];
            gamesWeight: number;
            weightedWins: number;
            displayGames: number;
            earlySkillOrder?: Array<"Q" | "W" | "E" | "R">;
        }
    >();

    const add = (list: readonly SkillMaxOrderEntry[]) => {
        for (const entry of list) {
            if (!entry.order.length || entry.games <= 0) continue;
            const key = entry.order.join(">");
            const cur = map.get(key) ?? {
                order: [...entry.order],
                gamesWeight: 0,
                weightedWins: 0,
                displayGames: 0,
                earlySkillOrder: entry.earlySkillOrder,
            };
            cur.gamesWeight += entry.games;
            cur.weightedWins += entry.games * entry.winrate;
            cur.displayGames = Math.max(cur.displayGames, entry.games);
            if (!cur.earlySkillOrder && entry.earlySkillOrder) {
                cur.earlySkillOrder = entry.earlySkillOrder;
            }
            map.set(key, cur);
        }
    };

    add(curList);
    add(thirtyList);

    const totalWeight = Array.from(map.values()).reduce(
        (sum, e) => sum + e.gamesWeight,
        0,
    );
    return Array.from(map.values())
        .map((e) => ({
            order: e.order,
            games: e.displayGames,
            pickrate: totalWeight > 0 ? e.gamesWeight / totalWeight : 0,
            winrate: e.gamesWeight > 0 ? e.weightedWins / e.gamesWeight : 0.5,
            ...(e.earlySkillOrder ? { earlySkillOrder: e.earlySkillOrder } : {}),
        }))
        .sort((a, b) => b.games - a.games || b.pickrate - a.pickrate);
}

/**
 * Sample-weighted blend of Current Patch and 30-Day Arena build snapshots.
 */
export function blendArenaBuildSnapshots(
    current: ArenaBuildSnapshot,
    thirty: ArenaBuildSnapshot,
): ArenaBuildSnapshot {
    const skillMaxOrders = blendSkillMaxOrders(
        current.skillMaxOrders,
        thirty.skillMaxOrders,
    );
    return {
        games: Math.max(current.games, thirty.games),
        augments: blendAugmentLists(
            current.augments,
            thirty.augments,
            current.games,
            thirty.games,
        ),
        prismatics: blendItemStatLists(
            current.prismatics,
            thirty.prismatics,
            current.games,
            thirty.games,
        ),
        starters: blendStarterLists(
            current.starters,
            thirty.starters,
            current.games,
            thirty.games,
        ),
        boots: blendItemStatLists(
            current.boots,
            thirty.boots,
            current.games,
            thirty.games,
        ),
        coreBuilds: blendCoreBuildLists(
            current.coreBuilds,
            thirty.coreBuilds,
            current.games,
            thirty.games,
        ),
        situational: blendItemStatLists(
            current.situational,
            thirty.situational,
            current.games,
            thirty.games,
        ),
        ...(skillMaxOrders?.[0]?.earlySkillOrder ??
        current.earlySkillOrder ??
        thirty.earlySkillOrder
            ? {
                  earlySkillOrder:
                      skillMaxOrders?.[0]?.earlySkillOrder ??
                      current.earlySkillOrder ??
                      thirty.earlySkillOrder,
              }
            : {}),
        ...(skillMaxOrders && skillMaxOrders.length > 0
            ? { skillMaxOrders }
            : {}),
    };
}

/**
 * Resolves an Arena build with automatic sample-weighted 30D blend whenever
 * `currentPatch.games < ARENA_BLEND_MIN_PATCH_GAMES` (2500 by default).
 */
export function resolveArenaBuild(
    builds: ArenaItemBuildsDataset["builds"] | undefined,
    championId: string | number,
    options?: {
        use30DayStabilize?: boolean;
        minBlendPatchGames?: number;
    },
): ResolvedArenaBuild | null {
    if (!builds) return null;
    const entry = builds[String(championId)];
    if (!entry) return null;

    const use30DayStabilize = options?.use30DayStabilize ?? true;
    const minBlendGames =
        options?.minBlendPatchGames ?? ARENA_BLEND_MIN_PATCH_GAMES;

    const current = entry.currentPatch;
    const thirty = entry.thirtyDays;
    const curGames = current?.games ?? 0;
    const thirtyGames = thirty?.games ?? 0;

    if (!use30DayStabilize) {
        return current && curGames > 0
            ? {
                  snapshot: current,
                  used30DayData: false,
                  source: "current-patch",
                  currentPatchGames: curGames,
                  thirtyDayGames: thirtyGames,
              }
            : null;
    }

    if (
        current &&
        curGames >= minBlendGames &&
        (current.augments.length > 0 || current.coreBuilds.length > 0)
    ) {
        return {
            snapshot: current,
            used30DayData: false,
            source: "current-patch",
            currentPatchGames: curGames,
            thirtyDayGames: thirtyGames,
        };
    }

    if (
        current &&
        curGames > 0 &&
        thirty &&
        thirtyGames > 0
    ) {
        return {
            snapshot: blendArenaBuildSnapshots(current, thirty),
            used30DayData: true,
            source: "blend",
            currentPatchGames: curGames,
            thirtyDayGames: thirtyGames,
        };
    }

    if (thirty && thirtyGames > 0) {
        return {
            snapshot: thirty,
            used30DayData: true,
            source: "30-days",
            currentPatchGames: curGames,
            thirtyDayGames: thirtyGames,
        };
    }

    if (current && curGames > 0) {
        return {
            snapshot: current,
            used30DayData: false,
            source: "current-patch",
            currentPatchGames: curGames,
            thirtyDayGames: 0,
        };
    }

    return null;
}

/**
 * Filters & ranks Arena augments with Bayesian shrinkage (`m = 120` against champion base WR).
 * - Strictly excludes `id <= 0`.
 * - Low-sample entries (`< 40` games or `< 0.4%` PR) are hidden in the default list
 *   (unless no solid entries exist) and remain searchable with `isLowSample: true`.
 */
export function filterAndSortArenaAugments(params: {
    augments: readonly ArenaAugmentStat[];
    augmentMeta: ArenaStaticData["augments"] | undefined;
    baseWinrate: number;
    query?: string;
    rarity?: ArenaAugmentFilterRarity;
    sortBy?: "winrate" | "delta" | "pickrate";
    priorWeight?: number;
    includeLowSample?: boolean;
}): EvaluatedArenaAugmentEntry[] {
    const query = (params.query ?? "").trim().toLowerCase();
    const rarityFilter = params.rarity ?? "all";
    const sortBy = params.sortBy ?? "winrate";
    const priorWeight = params.priorWeight ?? ARENA_AUGMENT_PRIOR_WEIGHT;
    const metaMap = params.augmentMeta ?? {};
    const hasSearch = query.length > 0;

    const allCandidates: EvaluatedArenaAugmentEntry[] = [];
    for (const aug of params.augments) {
        if (!Number.isFinite(aug.id) || aug.id <= 0 || aug.games <= 0) continue;
        const meta = metaMap[String(aug.id)];
        const rarity = meta?.rarity ?? "silver";
        if (rarityFilter !== "all" && rarity !== rarityFilter) continue;

        const name = meta?.name ?? `Augment ${aug.id}`;
        const description = meta?.description;
        const matchesName =
            query.length === 0 || name.toLowerCase().includes(query);
        const matchesDesc =
            !matchesName &&
            Boolean(description && description.toLowerCase().includes(query));
        if (hasSearch && !matchesName && !matchesDesc) continue;

        const adjustedWr = computeBayesianWinrate(
            aug.winrate,
            aug.games,
            params.baseWinrate,
            priorWeight,
        );
        const isLowSample = isLowSampleArenaEntry(aug.games, aug.pickrate);

        allCandidates.push({
            id: aug.id,
            name,
            ...(description ? { description } : {}),
            rarity,
            iconUrl: meta?.iconUrl ?? "",
            games: aug.games,
            pickrate: aug.pickrate,
            winrate: adjustedWr,
            rawWinrate: aug.winrate,
            priorWinrate: params.baseWinrate,
            delta: adjustedWr - params.baseWinrate,
            rawDelta: aug.winrate - params.baseWinrate,
            isLowSample,
            slots: aug.slots,
            matchesName,
        });
    }

    const shouldKeepLow =
        params.includeLowSample === true ||
        hasSearch ||
        !allCandidates.some((e) => !e.isLowSample);

    const results = shouldKeepLow
        ? allCandidates
        : allCandidates.filter((e) => !e.isLowSample);

    results.sort((a, b) => {
        if (hasSearch && a.matchesName !== b.matchesName) {
            return a.matchesName ? -1 : 1;
        }
        if (a.isLowSample !== b.isLowSample) {
            return a.isLowSample ? 1 : -1;
        }
        if (sortBy === "pickrate") {
            return b.pickrate - a.pickrate || b.games - a.games;
        }
        if (sortBy === "delta") {
            return b.delta - a.delta || b.games - a.games;
        }
        return b.winrate - a.winrate || b.games - a.games;
    });

    return results;
}

/**
 * Filters & ranks Arena Prismatic items with Bayesian shrinkage (`m = 120` against champion base WR).
 * Low-sample items are hidden by default (unless searching or all items are low-sample).
 */
export function filterArenaPrismatics(params: {
    prismatics: readonly ItemStatEntry[];
    itemMeta: Record<string, ArenaStaticItemMeta> | undefined;
    baseWinrate?: number;
    query?: string;
    sortBy?: "winrate" | "pickrate";
    priorWeight?: number;
    includeLowSample?: boolean;
}): EvaluatedArenaItemEntry[] {
    const query = (params.query ?? "").trim().toLowerCase();
    const sortBy = params.sortBy ?? "winrate";
    const priorWeight = params.priorWeight ?? ARENA_PRISMATIC_PRIOR_WEIGHT;
    const priorWr =
        params.baseWinrate !== undefined
            ? params.baseWinrate
            : computeWeightedMeanWinrate(params.prismatics, 0.5);
    const metaMap = params.itemMeta ?? {};
    const hasSearch = query.length > 0;

    const allCandidates: EvaluatedArenaItemEntry[] = [];
    for (const entry of params.prismatics) {
        if (!entry.itemId || entry.games <= 0) continue;
        const name = metaMap[entry.itemId]?.name ?? entry.itemId;
        if (hasSearch && !name.toLowerCase().includes(query)) continue;

        const adjustedWr = computeBayesianWinrate(
            entry.winrate,
            entry.games,
            priorWr,
            priorWeight,
        );
        allCandidates.push({
            ...entry,
            winrate: adjustedWr,
            rawWinrate: entry.winrate,
            priorWinrate: priorWr,
            delta: adjustedWr - priorWr,
            rawDelta: entry.winrate - priorWr,
            isLowSample: isLowSampleArenaEntry(entry.games, entry.pickrate),
        });
    }

    const shouldKeepLow =
        params.includeLowSample === true ||
        hasSearch ||
        !allCandidates.some((e) => !e.isLowSample);

    const filtered = shouldKeepLow
        ? allCandidates
        : allCandidates.filter((e) => !e.isLowSample);

    filtered.sort((a, b) => {
        if (a.isLowSample !== b.isLowSample) {
            return a.isLowSample ? 1 : -1;
        }
        if (sortBy === "pickrate") {
            return b.pickrate - a.pickrate || b.games - a.games;
        }
        return b.winrate - a.winrate || b.games - a.games;
    });

    return filtered;
}

/**
 * Ranks Arena Core Build Paths with:
 * 1. Survivorship-bias-safe Bayesian shrinkage against the sample-weighted mean of
 *    this champion's own Core Builds (`m = 80`), NEVER against the lower champion base WR.
 * 2. Hard Anvil cap: at most **1** build containing any Arena Anvil ID (`220000`–`220011` etc.).
 * 3. Honest `Popular` / `Best WR` badges computed strictly from Bayesian-adjusted WR
 *    and excluding low-sample builds from `Best WR`.
 */
export function selectArenaCoreBuilds(params: {
    coreBuilds: readonly CoreBuildEntry[];
    itemMeta: Record<string, ArenaStaticItemMeta> | undefined;
    fallbackBaseWinrate?: number;
    maxBuilds?: number;
    maxAnvilBuilds?: number;
    priorWeight?: number;
}): EvaluatedArenaCoreBuildEntry[] {
    const maxBuilds = params.maxBuilds ?? 5;
    const maxAnvilBuilds = params.maxAnvilBuilds ?? 1;
    const priorWeight = params.priorWeight ?? ARENA_CORE_PRIOR_WEIGHT;
    const priorWr = computeWeightedMeanWinrate(
        params.coreBuilds,
        params.fallbackBaseWinrate ?? 0.5,
    );

    const enriched = params.coreBuilds
        .filter((c) => c.itemIds.length === 3 && c.games > 0)
        .map((c) => {
            const adjustedWr = computeBayesianWinrate(
                c.winrate,
                c.games,
                priorWr,
                priorWeight,
            );
            const hasAnvil = c.itemIds.some((id) =>
                isArenaAnvilItemId(id, params.itemMeta),
            );
            return {
                ...c,
                winrate: adjustedWr,
                rawWinrate: c.winrate,
                priorWinrate: priorWr,
                isLowSample: isLowSampleArenaEntry(c.games, c.pickrate),
                hasAnvil,
            };
        });

    if (enriched.length === 0) return [];

    // Prefer solid sample builds first, then popularity (games/pickrate)
    enriched.sort((a, b) => {
        if (a.isLowSample !== b.isLowSample) return a.isLowSample ? 1 : -1;
        return b.games - a.games || b.pickrate - a.pickrate;
    });

    const selected: typeof enriched = [];
    let anvilCount = 0;

    for (const candidate of enriched) {
        if (selected.length >= maxBuilds) break;
        if (candidate.hasAnvil) {
            if (anvilCount >= maxAnvilBuilds) continue;
            anvilCount += 1;
        }
        selected.push(candidate);
    }

    if (selected.length === 0) return [];

    const popularWr = selected[0]!.winrate;
    let bestWrIdx = -1;
    let bestWrVal = popularWr;

    for (let i = 1; i < selected.length; i++) {
        const entry = selected[i]!;
        if (entry.isLowSample) continue;
        if (entry.winrate > bestWrVal + 1e-4) {
            bestWrVal = entry.winrate;
            bestWrIdx = i;
        }
    }

    return selected.map((entry, idx) => ({
        ...entry,
        badge: idx === 0 ? "popular" : idx === bestWrIdx ? "best_wr" : "rank",
        rankNumber: idx + 1,
    }));
}

/**
 * Evaluates Arena Situational items with Bayesian shrinkage (`m = 80`) against
 * the sample-weighted mean of situational items (survivorship-bias safe).
 */
export function evaluateArenaSituationalItems(params: {
    situational: readonly ItemStatEntry[];
    fallbackBaseWinrate?: number;
    priorWeight?: number;
    maxItems?: number;
}): EvaluatedArenaItemEntry[] {
    const priorWeight = params.priorWeight ?? ARENA_SITUATIONAL_PRIOR_WEIGHT;
    const maxItems = params.maxItems ?? 6;
    const priorWr = computeWeightedMeanWinrate(
        params.situational,
        params.fallbackBaseWinrate ?? 0.5,
    );

    const enriched = params.situational
        .filter((s) => Boolean(s.itemId) && s.games > 0)
        .map((s) => {
            const adjustedWr = computeBayesianWinrate(
                s.winrate,
                s.games,
                priorWr,
                priorWeight,
            );
            return {
                ...s,
                winrate: adjustedWr,
                rawWinrate: s.winrate,
                priorWinrate: priorWr,
                delta: adjustedWr - priorWr,
                rawDelta: s.winrate - priorWr,
                isLowSample: isLowSampleArenaEntry(s.games, s.pickrate),
            };
        });

    enriched.sort((a, b) => {
        if (a.isLowSample !== b.isLowSample) return a.isLowSample ? 1 : -1;
        return b.winrate - a.winrate || b.games - a.games;
    });

    const solid = enriched.filter((e) => !e.isLowSample);
    return (solid.length > 0 ? solid : enriched).slice(0, maxItems);
}

/**
 * Evaluates Arena Boots with Bayesian shrinkage (`m = 80`) against sample-weighted boots mean.
 */
export function evaluateArenaBoots(params: {
    boots: readonly ItemStatEntry[];
    fallbackBaseWinrate?: number;
    priorWeight?: number;
    maxItems?: number;
}): EvaluatedArenaItemEntry[] {
    const priorWeight = params.priorWeight ?? ARENA_SITUATIONAL_PRIOR_WEIGHT;
    const maxItems = params.maxItems ?? 4;
    const priorWr = computeWeightedMeanWinrate(
        params.boots,
        params.fallbackBaseWinrate ?? 0.5,
    );

    const enriched = params.boots
        .filter((b) => Boolean(b.itemId) && b.games > 0)
        .map((b) => {
            const adjustedWr = computeBayesianWinrate(
                b.winrate,
                b.games,
                priorWr,
                priorWeight,
            );
            return {
                ...b,
                winrate: adjustedWr,
                rawWinrate: b.winrate,
                priorWinrate: priorWr,
                delta: adjustedWr - priorWr,
                rawDelta: b.winrate - priorWr,
                isLowSample: isLowSampleArenaEntry(b.games, b.pickrate),
            };
        });

    enriched.sort((a, b) => {
        if (a.isLowSample !== b.isLowSample) return a.isLowSample ? 1 : -1;
        return b.pickrate - a.pickrate || b.games - a.games;
    });

    return enriched.slice(0, maxItems);
}

function normalizeRiotId(raw: string | null | undefined) {
    return (raw ?? "").trim().toLowerCase();
}

function stripTag(raw: string) {
    return raw.split("#")[0]?.trim().toLowerCase() ?? "";
}

/**
 * Defense-in-depth Arena Trio teammate resolver for the frontend.
 * - NEVER uses `player.team === snapshot.activePlayerTeam` (`ORDER`/`CHAOS`).
 * - Hard-capped at 3 players (local player first + max 2 verified teammates).
 * - Falls back strictly to local player only on ANY ambiguity or unverified data.
 */
export function resolveArenaVerifiedTeammateKeys(params: {
    snapshot?: LiveGameSnapshot | null;
    arenaTrio?: ArenaTrioMeta | null;
    champSelectAllyKeys?: readonly (string | undefined)[];
    championData?: Record<string, { id: string; name: string }>;
    localChampionKey?: string;
}): {
    championKeys: string[];
    verified: boolean;
} {
    const cleanPush = (list: string[], key: string | undefined) => {
        if (!key || list.includes(key) || list.length >= ARENA_MAX_TEAM_SIZE) {
            return;
        }
        list.push(key);
    };

    const result: string[] = [];
    cleanPush(result, params.localChampionKey);

    const champData = params.championData;
    const snap = params.snapshot;
    const snapActive =
        snap && snap.phase !== "not_in_game" && snap.players.length > 0;

    // 1. Prefer verified Riot IDs emitted by Rust's strict Arena resolver (<= 3).
    if (
        snapActive &&
        snap.arenaTrioVerified &&
        snap.arenaVerifiedAllyRiotIds &&
        snap.arenaVerifiedAllyRiotIds.length > 0 &&
        snap.arenaVerifiedAllyRiotIds.length <= ARENA_MAX_TEAM_SIZE &&
        champData
    ) {
        const selfPlayer = snap.players.find((p) =>
            matchesActiveRiotId(p, snap.activePlayerRiotId),
        );
        if (selfPlayer) {
            cleanPush(result, resolveDatasetChampionKey(selfPlayer, champData));
        }
        for (const riotId of snap.arenaVerifiedAllyRiotIds) {
            const normTarget = normalizeRiotId(riotId);
            if (!normTarget) continue;
            const matches = snap.players.filter(
                (p) => normalizeRiotId(p.riotId) === normTarget,
            );
            if (matches.length !== 1) continue;
            cleanPush(result, resolveDatasetChampionKey(matches[0]!, champData));
        }
        return {
            championKeys: result.slice(0, ARENA_MAX_TEAM_SIZE),
            verified: result.length >= 1,
        };
    }

    // 2. Next, use verified LCU trio (gameflow subteamId or champ-select myTeam <= 3).
    const trio = params.arenaTrio;
    if (
        trio?.verified &&
        trio.players.length > 0 &&
        trio.players.length <= ARENA_MAX_TEAM_SIZE
    ) {
        if (trio.localPlayerChampionId && trio.localPlayerChampionId > 0) {
            cleanPush(result, String(trio.localPlayerChampionId));
        }
        for (const member of trio.players) {
            if (member.championId && member.championId > 0) {
                cleanPush(result, String(member.championId));
                continue;
            }
            if (!snapActive || !champData) continue;
            const targetRiot = normalizeRiotId(member.riotId);
            const targetName = stripTag(member.summonerName ?? "");
            if (targetRiot) {
                const exact = snap.players.filter(
                    (p) => normalizeRiotId(p.riotId) === targetRiot,
                );
                if (exact.length === 1) {
                    cleanPush(
                        result,
                        resolveDatasetChampionKey(exact[0]!, champData),
                    );
                }
            } else if (targetName) {
                const byName = snap.players.filter(
                    (p) => stripTag(p.riotId) === targetName,
                );
                if (byName.length === 1) {
                    cleanPush(
                        result,
                        resolveDatasetChampionKey(byName[0]!, champData),
                    );
                }
            }
        }
        return {
            championKeys: result.slice(0, ARENA_MAX_TEAM_SIZE),
            verified: result.length >= 1,
        };
    }

    // 3. In Champ Select directly, only accept explicit myTeam keys when <= 3.
    const csKeys = (params.champSelectAllyKeys ?? []).filter(
        (k): k is string => Boolean(k),
    );
    if (!snapActive && csKeys.length > 0 && csKeys.length <= ARENA_MAX_TEAM_SIZE) {
        for (const key of csKeys) cleanPush(result, key);
        return {
            championKeys: result.slice(0, ARENA_MAX_TEAM_SIZE),
            verified: true,
        };
    }

    // 4. Fail-safe: local player ONLY (never guess from ORDER/CHAOS).
    if (snapActive && champData) {
        const selfPlayer = snap.players.find((p) =>
            matchesActiveRiotId(p, snap.activePlayerRiotId),
        );
        if (selfPlayer) {
            cleanPush(result, resolveDatasetChampionKey(selfPlayer, champData));
        }
    }
    return {
        championKeys: result.slice(0, 1),
        verified: false,
    };
}

/**
 * Extracts local Arena end-of-game placement (1..6) from `eog-stats-block`.
 */
export function extractArenaEogPlacement(
    eog: LolEndOfGameStatsBlock | null | undefined,
    summoner?: SummonerIdentityLike,
): number | undefined {
    if (!eog) return undefined;
    const isValidPlace = (val: unknown): val is number =>
        typeof val === "number" &&
        Number.isInteger(val) &&
        val >= 1 &&
        val <= 6;

    if (isValidPlace(eog.arenaPlacement)) return eog.arenaPlacement;

    const readPlayerPlace = (
        p: NonNullable<LolEndOfGameStatsBlock["localPlayer"]>,
    ) => {
        if (isValidPlace(p.subteamPlacement)) return p.subteamPlacement;
        if (isValidPlace(p.placement)) return p.placement;
        if (isValidPlace(p.stats?.SUBTEAM_PLACEMENT)) {
            return p.stats.SUBTEAM_PLACEMENT;
        }
        if (isValidPlace(p.stats?.PLACEMENT)) return p.stats.PLACEMENT;
        return undefined;
    };

    if (eog.localPlayer) {
        const place = readPlayerPlace(eog.localPlayer);
        if (place !== undefined) return place;
    }

    if (summoner) {
        for (const team of eog.teams ?? []) {
            for (const p of team.players ?? []) {
                const matched =
                    (summoner.puuid && p.puuid === summoner.puuid) ||
                    (summoner.summonerId &&
                        summoner.summonerId > 0 &&
                        p.summonerId === summoner.summonerId);
                if (!matched) continue;
                const place = readPlayerPlace(p);
                if (place !== undefined) return place;
            }
        }
    }

    if (isValidPlace(eog.subteamPlacement)) return eog.subteamPlacement;
    if (isValidPlace(eog.placement)) return eog.placement;
    return undefined;
}
