import type { ItemStatEntry } from "@shakedown/core/src/builds/types";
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
export const ARENA_SYNERGY_PRIOR_GAMES = 80;
export const ARENA_MAX_TEAM_SIZE = 3;
export const ARENA_AUGMENT_MIN_QUALIFY_GAMES = 15;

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
    winrate: number;
    delta: number; // winrate - championBaseWinrate
    slots: [number, number, number, number];
    matchesName: boolean;
};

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
        if (!key || key === params.candidateKey || uniqueMates.includes(key)) {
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
        if (!k || cleanKeys.includes(k)) continue;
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

export function resolveArenaBuild(
    builds: ArenaItemBuildsDataset["builds"] | undefined,
    championId: string | number,
    options?: {
        use30DayStabilize?: boolean;
        minPatchGames?: number;
    },
): ResolvedArenaBuild | null {
    if (!builds) return null;
    const entry = builds[String(championId)];
    if (!entry) return null;

    const use30DayStabilize = options?.use30DayStabilize ?? true;
    const minPatchGames = options?.minPatchGames ?? ARENA_MIN_PATCH_GAMES;

    const wrap = (
        snapshot: ArenaBuildSnapshot,
        used30DayData: boolean,
        source: "current-patch" | "30-days",
    ): ResolvedArenaBuild => ({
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
        (current.augments.length > 0 || current.coreBuilds.length > 0)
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

/**
 * Filters & sorts Arena augments for the in-game Augment Blitz-Search.
 * - Strictly excludes `id <= 0` (even if ever leaked into a cached dataset).
 * - Filters by rarity chip (`all | prismatic | gold | silver`).
 * - Matches normalized query against augment name (prioritized) and description.
 */
export function filterAndSortArenaAugments(params: {
    augments: readonly ArenaAugmentStat[];
    augmentMeta: ArenaStaticData["augments"] | undefined;
    baseWinrate: number;
    query?: string;
    rarity?: ArenaAugmentFilterRarity;
    sortBy?: "winrate" | "delta" | "pickrate";
}): EvaluatedArenaAugmentEntry[] {
    const query = (params.query ?? "").trim().toLowerCase();
    const rarityFilter = params.rarity ?? "all";
    const sortBy = params.sortBy ?? "winrate";
    const metaMap = params.augmentMeta ?? {};

    const results: EvaluatedArenaAugmentEntry[] = [];
    for (const aug of params.augments) {
        if (!Number.isFinite(aug.id) || aug.id <= 0 || aug.games <= 0) continue;
        const meta = metaMap[String(aug.id)];
        const rarity = meta?.rarity ?? "silver";
        if (rarityFilter !== "all" && rarity !== rarityFilter) continue;

        const name = meta?.name ?? `Augment ${aug.id}`;
        const description = meta?.description;
        const matchesName = query.length === 0 || name.toLowerCase().includes(query);
        const matchesDesc =
            !matchesName &&
            Boolean(description && description.toLowerCase().includes(query));
        if (query.length > 0 && !matchesName && !matchesDesc) continue;

        results.push({
            id: aug.id,
            name,
            ...(description ? { description } : {}),
            rarity,
            iconUrl: meta?.iconUrl ?? "",
            games: aug.games,
            pickrate: aug.pickrate,
            winrate: aug.winrate,
            delta: aug.winrate - params.baseWinrate,
            slots: aug.slots,
            matchesName,
        });
    }

    results.sort((a, b) => {
        if (query.length > 0 && a.matchesName !== b.matchesName) {
            return a.matchesName ? -1 : 1;
        }
        if (sortBy === "pickrate") {
            return b.pickrate - a.pickrate || b.games - a.games;
        }
        // Keep >=15-game augments ahead of tiny-sample flukes when sorting by WR/delta.
        const aQual = a.games >= ARENA_AUGMENT_MIN_QUALIFY_GAMES;
        const bQual = b.games >= ARENA_AUGMENT_MIN_QUALIFY_GAMES;
        if (aQual !== bQual) return aQual ? -1 : 1;
        if (sortBy === "delta") {
            return b.delta - a.delta || b.games - a.games;
        }
        return b.winrate - a.winrate || b.games - a.games;
    });

    return results;
}

export function filterArenaPrismatics(params: {
    prismatics: readonly ItemStatEntry[];
    itemMeta: Record<string, ArenaStaticItemMeta> | undefined;
    query?: string;
    sortBy?: "winrate" | "pickrate";
}): ItemStatEntry[] {
    const query = (params.query ?? "").trim().toLowerCase();
    const sortBy = params.sortBy ?? "winrate";
    const metaMap = params.itemMeta ?? {};

    const filtered = params.prismatics.filter((entry) => {
        if (!entry.itemId || entry.games <= 0) return false;
        if (!query) return true;
        const name = metaMap[entry.itemId]?.name ?? entry.itemId;
        return name.toLowerCase().includes(query);
    });

    filtered.sort((a, b) => {
        if (sortBy === "pickrate") {
            return b.pickrate - a.pickrate || b.games - a.games;
        }
        const aQual = a.games >= ARENA_AUGMENT_MIN_QUALIFY_GAMES;
        const bQual = b.games >= ARENA_AUGMENT_MIN_QUALIFY_GAMES;
        if (aQual !== bQual) return aQual ? -1 : 1;
        return b.winrate - a.winrate || b.games - a.games;
    });

    return filtered;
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
    const snapActive = snap && snap.phase !== "not_in_game" && snap.players.length > 0;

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
    if (trio?.verified && trio.players.length > 0 && trio.players.length <= ARENA_MAX_TEAM_SIZE) {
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
                    cleanPush(result, resolveDatasetChampionKey(exact[0]!, champData));
                }
            } else if (targetName) {
                const byName = snap.players.filter(
                    (p) => stripTag(p.riotId) === targetName,
                );
                if (byName.length === 1) {
                    cleanPush(result, resolveDatasetChampionKey(byName[0]!, champData));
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

    const readPlayerPlace = (p: NonNullable<LolEndOfGameStatsBlock["localPlayer"]>) => {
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
