import type {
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
    ArenaCoreBuildEntry,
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
import { type UnownedPlacement, applyUnownedPlacement } from "./unowned";

export const ARENA_MIN_PATCH_GAMES = 150;
export const ARENA_BLEND_MIN_PATCH_GAMES = 2500;
export const ARENA_SYNERGY_PRIOR_GAMES = 80;
export const ARENA_MAX_TEAM_SIZE = 3;
export const ARENA_MAX_BANS = 18;
export const ARENA_BRAVERY_KEY = "BRAVERY";

export const ARENA_AUGMENT_PRIOR_WEIGHT = 120;
export const ARENA_PRISMATIC_PRIOR_WEIGHT = 120;
export const ARENA_CORE_PRIOR_WEIGHT = 80;
export const ARENA_SITUATIONAL_PRIOR_WEIGHT = 80;

export const ARENA_LOW_SAMPLE_MIN_GAMES = 40;
export const ARENA_LOW_SAMPLE_MIN_PR = 0.004; // 0.4%

export const ARENA_CORE_LOW_SAMPLE_MIN_GAMES = 25;
export const ARENA_CORE_LOW_SAMPLE_MIN_PR = 0.0025; // 0.25%

export const ARENA_DEFAULT_VISIBLE_AUGMENTS = 10;
export const ARENA_DEFAULT_VISIBLE_PRISMATICS = 8;
export const ARENA_SITUATIONAL_DISPLAY_LIMIT = 9;

/**
 * Extracts up to 2 regular teammate champion keys from the 3 Arena trio slots,
 * always excluding `activeSlotIndex` (and Bravery/empty slots).
 * Works identically for live Champ Select (`localSlotIndex`) and manual draft (`activeSlotIndex`).
 */
export function extractArenaTeammateKeysForSlot(params: {
    slots: readonly { championKey?: string; isBravery?: boolean }[];
    activeSlotIndex: number;
    fallbackSelfKey?: string;
}): string[] {
    const mates: string[] = [];
    const maxSlots = Math.min(ARENA_MAX_TEAM_SIZE, params.slots.length);
    for (let i = 0; i < maxSlots; i++) {
        const slot = params.slots[i];
        if (!slot || slot.isBravery || !slot.championKey) continue;
        if (
            params.activeSlotIndex >= 0
                ? i === params.activeSlotIndex
                : params.fallbackSelfKey !== undefined &&
                  slot.championKey === params.fallbackSelfKey
        ) {
            continue;
        }
        if (!mates.includes(slot.championKey)) {
            mates.push(slot.championKey);
        }
        if (mates.length >= 2) break;
    }
    return mates;
}

const KNOWN_ARENA_BOOT_IDS = new Set([
    "1001",
    "223005", // Ghostcrawlers
    "223006", // Berserker's Greaves
    "223008", // Gluttonous Greaves
    "223009", // Boots of Swiftness
    "223020", // Sorcerer's Shoes
    "223047", // Plated Steelcaps
    "223111", // Mercury's Treads
    "223158", // Ionian Boots of Lucidity
    "3005",
    "3006",
    "3009",
    "3020",
    "3047",
    "3111",
    "3117",
    "3158",
]);

export function isArenaBootItemId(
    itemId: string,
    itemMeta?: Record<string, ArenaStaticItemMeta>,
): boolean {
    const clean = itemId.trim();
    if (KNOWN_ARENA_BOOT_IDS.has(clean)) return true;
    const name = itemMeta?.[clean]?.name;
    if (!name) return false;
    return /^(boots of |ionian boots|mercury's treads|plated steelcaps|sorcerer's shoes|berserker's greaves|gluttonous greaves|ghostcrawlers|symbiotic soles|synchronized souls)/i.test(
        name.trim(),
    );
}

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
    mateKey: string;
    teammateKey: string;
    teammateName: string;
    pairWinrate: number;
    winrate: number;
    delta: number; // Bayesian-shrunk delta vs 0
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

export type EvaluatedArenaCoreBuildEntry = ArenaCoreBuildEntry & {
    rawWinrate: number;
    priorWinrate: number;
    isLowSample: boolean;
    hasAnvil: boolean;
    badge: "popular_best_wr" | "popular" | "best_wr" | "rank";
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
        /\bvoucher\b/i.test(name) ||
        /^legendary\s+\w+\s+item(\s+anvil)?$/i.test(name) ||
        /^prismatic\s+item(\s+anvil)?$/i.test(name) ||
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

export function isArenaBraveryKey(key: string | undefined): boolean {
    if (!key) return false;
    const norm = key.trim().toUpperCase();
    return (
        norm === "" ||
        norm === "0" ||
        norm === "-2" ||
        norm === "-3" ||
        norm === ARENA_BRAVERY_KEY
    );
}

export function getArenaSynergyDeltaClass(delta: number | null): string {
    if (delta === null) return "text-zinc-500";
    if (delta >= 0.015) return "text-emerald-400";
    if (delta <= -0.015) return "text-rose-400";
    return "text-zinc-400";
}

function parseArenaSubteamId(raw: number | undefined): number | undefined {
    if (typeof raw !== "number" || !Number.isInteger(raw)) return undefined;
    return raw >= 1 && raw <= 16 ? raw : undefined;
}

/**
 * Deterministically isolates the local player's Arena squad from `myTeam`
 * (handles Queue 1750 18-player 6x3 lobbies and 16-player 8x2 lobbies safely).
 * Preserves the exact ascending LCU `cellId` draft order so the local player
 * naturally sits at index 0, 1, or 2 (matching SR & ARAM).
 * Never returns opponent players.
 */
export function selectArenaLocalSubteam<
    T extends {
        cellId: number;
        summonerId?: number;
        puuid?: string;
        subteamId?: number;
        playerSubteamId?: number;
    },
>(
    myTeam: readonly T[],
    localPlayerCellId: number,
    localIdentity?: { summonerId?: number; puuid?: string },
): T[] {
    if (myTeam.length === 0) return [];

    const sortByCellId = (group: T[]): T[] =>
        [...group].sort((a, b) => {
            const ca = Number.isInteger(a.cellId)
                ? a.cellId
                : Number.MAX_SAFE_INTEGER;
            const cb = Number.isInteger(b.cellId)
                ? b.cellId
                : Number.MAX_SAFE_INTEGER;
            return ca - cb;
        });

    const localIdx = myTeam.findIndex(
        (m) =>
            m.cellId === localPlayerCellId ||
            (localIdentity?.summonerId &&
                localIdentity.summonerId > 0 &&
                m.summonerId === localIdentity.summonerId) ||
            (localIdentity?.puuid &&
                m.puuid &&
                m.puuid.toLowerCase() === localIdentity.puuid.toLowerCase()),
    );
    if (localIdx < 0) {
        return myTeam.length <= 3 ? sortByCellId([...myTeam]) : [];
    }

    const localMember = myTeam[localIdx]!;

    // 1. Explicit subteamId shared by 1..3 players
    const localSubteam =
        parseArenaSubteamId(localMember.subteamId) ??
        parseArenaSubteamId(localMember.playerSubteamId);
    if (localSubteam !== undefined) {
        const matched = myTeam.filter(
            (m) =>
                (parseArenaSubteamId(m.subteamId) ??
                    parseArenaSubteamId(m.playerSubteamId)) === localSubteam,
        );
        if (matched.length >= 1 && matched.length <= 3) {
            return sortByCellId(matched);
        }
    }

    // 2. Small myTeam (already isolated trio/duo)
    if (myTeam.length <= 3) {
        return sortByCellId([...myTeam]);
    }

    const localCell = Number.isInteger(localMember.cellId)
        ? localMember.cellId
        : localPlayerCellId;

    // 3. Queue 1750 / 6x3 Arena: 18 players grouped into 3-cell blocks
    if (myTeam.length === 18 && Number.isInteger(localCell) && localCell >= 0) {
        const targetGroup = Math.floor(localCell / 3);
        const matched = myTeam.filter(
            (m) =>
                Number.isInteger(m.cellId) &&
                m.cellId >= 0 &&
                Math.floor(m.cellId / 3) === targetGroup,
        );
        if (matched.length >= 1 && matched.length <= 3) {
            return sortByCellId(matched);
        }
    }

    // 4. 8x2 Arena: 16 players grouped into 2-cell blocks
    if (myTeam.length === 16 && Number.isInteger(localCell) && localCell >= 0) {
        const targetGroup = Math.floor(localCell / 2);
        const matched = myTeam.filter(
            (m) =>
                Number.isInteger(m.cellId) &&
                m.cellId >= 0 &&
                Math.floor(m.cellId / 2) === targetGroup,
        );
        if (matched.length >= 1 && matched.length <= 2) {
            return sortByCellId(matched);
        }
    }

    // 5. Fail-safe: unexpected lobby size -> local player ONLY
    return [localMember];
}

/**
 * Detects Arena "Bravery" (random champion / question mark) picks and special
 * negative IDs (e.g. `-3` / `-2`), plus completed picks with missing/unknown IDs.
 * Note: `-1` represents "no ban / empty" when uncompleted and is NOT Bravery.
 */
export function isArenaBraveryChampionId(
    championId: number,
    options?: {
        completed?: boolean;
        knownChampionData?: Record<string, unknown>;
    },
): boolean {
    if (!Number.isFinite(championId)) return Boolean(options?.completed);
    if (options?.completed) {
        if (championId <= 0) return true;
        if (
            options.knownChampionData &&
            Object.keys(options.knownChampionData).length > 0 &&
            !(String(championId) in options.knownChampionData)
        ) {
            return true;
        }
        return false;
    }
    return championId < -1;
}

export type ArenaSlotResolution = {
    championKey: string | undefined;
    hovered: boolean;
    locked: boolean;
    isBravery: boolean;
};

/**
 * Resolves an Arena `myTeam` slot with strict hover/lock/Bravery priority:
 * 1. Completed pick action (including Bravery `-3` or unknown completed ID) -> locked
 * 2. Active in-progress pick action (`championId !== 0`) -> hovering
 * 3. `championPickIntent` (`> 0` or Bravery `< 0`) -> hovering
 * 4. `championId` (`> 0` or Bravery `< 0`) -> hovering if pick actions exist, else locked
 */
export function resolveArenaSlotSelection(params: {
    playerSel: {
        cellId: number;
        championId: number;
        championPickIntent: number;
    };
    flatActions: readonly {
        actorCellId: number;
        championId: number;
        completed: boolean;
        isInProgress?: boolean;
        type: string;
    }[];
    hasAnyPickActions: boolean;
    knownChampionData?: Record<string, unknown>;
}): ArenaSlotResolution {
    const { playerSel, flatActions, hasAnyPickActions, knownChampionData } =
        params;
    const playerPickActions = flatActions.filter(
        (a) => a.type === "pick" && a.actorCellId === playerSel.cellId,
    );
    const completedAction = playerPickActions.find((a) => a.completed);

    if (completedAction) {
        const champId =
            playerSel.championId !== 0
                ? playerSel.championId
                : completedAction.championId;
        if (
            isArenaBraveryChampionId(champId, {
                completed: true,
                knownChampionData,
            })
        ) {
            return {
                championKey: undefined,
                hovered: false,
                locked: true,
                isBravery: true,
            };
        }
        return {
            championKey: String(champId),
            hovered: false,
            locked: true,
            isBravery: false,
        };
    }

    const activePickActions = playerPickActions.filter(
        (a) =>
            !a.completed &&
            (a.championId > 0 || isArenaBraveryChampionId(a.championId)),
    );
    const activePickAction =
        activePickActions.find((a) => a.isInProgress) ??
        activePickActions[activePickActions.length - 1];
    if (activePickAction) {
        const cid = activePickAction.championId;
        if (isArenaBraveryChampionId(cid)) {
            return {
                championKey: undefined,
                hovered: true,
                locked: false,
                isBravery: true,
            };
        }
        if (cid > 0) {
            return {
                championKey: String(cid),
                hovered: true,
                locked: false,
                isBravery: false,
            };
        }
    }

    if (isArenaBraveryChampionId(playerSel.championPickIntent)) {
        return {
            championKey: undefined,
            hovered: true,
            locked: false,
            isBravery: true,
        };
    }
    if (playerSel.championPickIntent > 0) {
        return {
            championKey: String(playerSel.championPickIntent),
            hovered: true,
            locked: false,
            isBravery: false,
        };
    }

    if (isArenaBraveryChampionId(playerSel.championId)) {
        return {
            championKey: undefined,
            hovered: hasAnyPickActions,
            locked: !hasAnyPickActions,
            isBravery: true,
        };
    }
    if (playerSel.championId > 0) {
        return {
            championKey: String(playerSel.championId),
            hovered: hasAnyPickActions,
            locked: !hasAnyPickActions,
            isBravery: false,
        };
    }

    return {
        championKey: undefined,
        hovered: false,
        locked: false,
        isBravery: false,
    };
}

/**
 * Extracts all unique Arena bans (up to 18) across `myTeamBans`, `theirTeamBans`,
 * and completed `ban` actions without truncating to SR's 5-ban cap.
 */
export function extractArenaAllBans(session: {
    actions?: readonly (readonly {
        type?: string;
        completed?: boolean;
        championId?: number;
    }[])[];
    bans?: {
        myTeamBans?: readonly number[];
        theirTeamBans?: readonly number[];
    };
}): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    const pushId = (cid: number | undefined) => {
        if (typeof cid !== "number" || !Number.isFinite(cid) || cid <= 0) {
            return;
        }
        const key = String(Math.trunc(cid));
        if (seen.has(key) || result.length >= ARENA_MAX_BANS) return;
        seen.add(key);
        result.push(key);
    };

    for (const cid of session.bans?.myTeamBans ?? []) pushId(cid);
    for (const cid of session.bans?.theirTeamBans ?? []) pushId(cid);
    for (const group of session.actions ?? []) {
        for (const action of group) {
            if (action.type === "ban" && action.completed) {
                pushId(action.championId);
            }
        }
    }

    return result;
}

export type ArenaSuggestionEntry = ArenaTierListEntry & {
    isUnowned: boolean;
};

/**
 * Filters out all Arena bans (up to 18) and teammate-picked/hovered champions,
 * then applies the user's unowned placement setting while preserving the input
 * sort order within owned/unowned groups.
 */
export function filterAndOrderArenaSuggestions(params: {
    entries: readonly ArenaTierListEntry[];
    bannedKeys?: ReadonlySet<string>;
    excludedChampionKeys?: ReadonlySet<string>;
    ownedChampions: ReadonlySet<string>;
    unownedPlacement: UnownedPlacement;
}): ArenaSuggestionEntry[] {
    const banned = params.bannedKeys;
    const excluded = params.excludedChampionKeys;
    const available =
        (banned && banned.size > 0) || (excluded && excluded.size > 0)
            ? params.entries.filter(
                  (e) =>
                      !banned?.has(e.championKey) &&
                      !excluded?.has(e.championKey),
              )
            : params.entries;

    return applyUnownedPlacement(
        available,
        params.ownedChampions,
        params.unownedPlacement,
    );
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
            isArenaBraveryKey(key) ||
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
            mateKey,
            teammateKey: mateKey,
            teammateName: mateResolved?.stats.name ?? mateKey,
            pairWinrate: wr,
            winrate: wr,
            delta: shrunkDelta,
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
        if (!k || isArenaBraveryKey(k) || cleanKeys.includes(k)) continue;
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
    current: readonly ArenaCoreBuildEntry[],
    thirty: readonly ArenaCoreBuildEntry[],
    totalGamesCur: number,
    totalGames30: number,
): ArenaCoreBuildEntry[] {
    const map = new Map<
        string,
        {
            itemIds: string[];
            label: ArenaCoreBuildEntry["label"];
            gamesWeight: number;
            weightedWins: number;
            displayGames: number;
            pickrateWeightedSum: number;
        }
    >();
    const totalBlendGames = Math.max(1, totalGamesCur + totalGames30);

    const add = (list: readonly ArenaCoreBuildEntry[], snapGames: number) => {
        for (const core of list) {
            if (core.itemIds.length < 2 || core.itemIds.length > 3 || core.games <= 0) {
                continue;
            }
            const key = core.itemIds.join("_");
            const cur = map.get(key) ?? {
                itemIds: [...core.itemIds],
                label: core.label,
                gamesWeight: 0,
                weightedWins: 0,
                displayGames: 0,
                pickrateWeightedSum: 0,
            };
            cur.gamesWeight += core.games;
            cur.weightedWins += core.games * core.winrate;
            cur.displayGames = Math.max(cur.displayGames, core.games);
            cur.pickrateWeightedSum += core.pickrate * Math.max(1, snapGames);
            map.set(key, cur);
        }
    };

    add(current, totalGamesCur);
    add(thirty, totalGames30);

    return Array.from(map.values())
        .map((e) => ({
            label: e.label,
            itemIds: e.itemIds,
            games: e.displayGames,
            pickrate: Math.min(1, e.pickrateWeightedSum / totalBlendGames),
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
 * Ranks Arena Core Build Paths cleanly (matching OP.GG / SR / ARAM):
 * 1. Strictly excludes ANY path containing Anvil/Voucher/generic Prismatic Item placeholders.
 * 2. Strips Boots (defense-in-depth for pre-refresh cached snapshots) and aggregates identical
 *    remaining item sequences across boot choices (summing games & PR, weighting WR by games).
 * 3. Survivorship-bias-safe Bayesian shrinkage against the sample-weighted mean of
 *    this champion's own Core Builds (`m = 80`).
 * 4. Strictly sorted descending by pickrate; `Best WR` sits at its NATURAL pickrate position
 *    (or combined into `Popular · Best WR` when row 1 holds both).
 */
export function selectArenaCoreBuilds(params: {
    coreBuilds: readonly ArenaCoreBuildEntry[];
    itemMeta: Record<string, ArenaStaticItemMeta> | undefined;
    fallbackBaseWinrate?: number;
    maxBuilds?: number;
    priorWeight?: number;
}): EvaluatedArenaCoreBuildEntry[] {
    const maxBuilds = params.maxBuilds ?? 5;
    const priorWeight = params.priorWeight ?? ARENA_CORE_PRIOR_WEIGHT;

    type Agg = {
        label: ArenaCoreBuildEntry["label"];
        itemIds: string[];
        games: number;
        pickrate: number;
        weightedWins: number;
    };
    const aggregated = new Map<string, Agg>();

    for (const c of params.coreBuilds) {
        if (c.itemIds.length < 2 || c.games <= 0) continue;
        // Strictly remove Anvil / Voucher / generic Prismatic Item placeholders from Core Build Paths
        if (c.itemIds.some((id) => isArenaAnvilItemId(id, params.itemMeta))) {
            continue;
        }
        const nonBoots = c.itemIds.filter(
            (id) => !isArenaBootItemId(id, params.itemMeta),
        );
        if (nonBoots.length < 2 || nonBoots.length > 3) continue;

        const key = nonBoots.join("_");
        const cur = aggregated.get(key) ?? {
            label: c.label,
            itemIds: nonBoots,
            games: 0,
            pickrate: 0,
            weightedWins: 0,
        };
        cur.games += c.games;
        cur.pickrate += c.pickrate;
        cur.weightedWins += c.games * c.winrate;
        aggregated.set(key, cur);
    }

    const cleaned: ArenaCoreBuildEntry[] = Array.from(aggregated.values()).map(
        (agg) => ({
            label: agg.label,
            itemIds: agg.itemIds,
            games: agg.games,
            pickrate: Math.min(1, agg.pickrate),
            winrate: agg.games > 0 ? agg.weightedWins / agg.games : 0.5,
        }),
    );

    if (cleaned.length === 0) return [];

    const priorWr = computeWeightedMeanWinrate(
        cleaned,
        params.fallbackBaseWinrate ?? 0.5,
    );

    const enriched = cleaned.map((c) => {
        const adjustedWr = computeBayesianWinrate(
            c.winrate,
            c.games,
            priorWr,
            priorWeight,
        );
        const isLowSample = isLowSampleArenaEntry(
            c.games,
            c.pickrate,
            ARENA_CORE_LOW_SAMPLE_MIN_GAMES,
            ARENA_CORE_LOW_SAMPLE_MIN_PR,
        );
        return {
            ...c,
            winrate: adjustedWr,
            rawWinrate: c.winrate,
            priorWinrate: priorWr,
            isLowSample,
            hasAnvil: false,
        };
    });

    // Strict pickrate-descending ordering (solid samples first so tiny flukes don't crowd out real cores).
    const solid = enriched.filter((e) => !e.isLowSample);
    const pool = solid.length > 0 ? solid : enriched;
    pool.sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);

    const selected = pool.slice(0, maxBuilds);
    if (selected.length === 0) return [];

    let bestWrIdx = 0;
    let bestWrVal = selected[0]!.winrate;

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
        badge:
            idx === 0
                ? bestWrIdx === 0
                    ? "popular_best_wr"
                    : "popular"
                : idx === bestWrIdx
                  ? "best_wr"
                  : "rank",
        rankNumber: idx + 1,
    }));
}

/**
 * Evaluates Arena Situational items with Bayesian shrinkage (`m = 80`) against
 * the sample-weighted mean of situational items (survivorship-bias safe),
 * strictly filtering out generic Prismatic/Anvil/Stat Bonus placeholder items.
 */
export function evaluateArenaSituationalItems(params: {
    situational: readonly ItemStatEntry[];
    itemMeta?: Record<string, ArenaStaticItemMeta>;
    fallbackBaseWinrate?: number;
    priorWeight?: number;
    maxItems?: number;
}): EvaluatedArenaItemEntry[] {
    const priorWeight = params.priorWeight ?? ARENA_SITUATIONAL_PRIOR_WEIGHT;
    const maxItems = params.maxItems ?? 6;
    const candidates = params.situational.filter(
        (s) =>
            Boolean(s.itemId) &&
            s.games > 0 &&
            !isArenaAnvilItemId(s.itemId, params.itemMeta),
    );
    const priorWr = computeWeightedMeanWinrate(
        candidates,
        params.fallbackBaseWinrate ?? 0.5,
    );

    const enriched = candidates.map((s) => {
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
        return (
            b.pickrate - a.pickrate ||
            b.games - a.games ||
            b.winrate - a.winrate
        );
    });

    const solid = enriched.filter((e) => !e.isLowSample);
    return (solid.length > 0 ? solid : enriched).slice(0, maxItems);
}

/**
 * Evaluates Arena Boots with Bayesian shrinkage (`m = 80`) against sample-weighted boots mean,
 * filtering out generic Anvil/Prismatic/Stat Bonus placeholders.
 */
export function evaluateArenaBoots(params: {
    boots: readonly ItemStatEntry[];
    itemMeta?: Record<string, ArenaStaticItemMeta>;
    fallbackBaseWinrate?: number;
    priorWeight?: number;
    maxItems?: number;
}): EvaluatedArenaItemEntry[] {
    const priorWeight = params.priorWeight ?? ARENA_SITUATIONAL_PRIOR_WEIGHT;
    const maxItems = params.maxItems ?? 4;
    const candidates = params.boots.filter(
        (b) =>
            Boolean(b.itemId) &&
            b.games > 0 &&
            !isArenaAnvilItemId(b.itemId, params.itemMeta),
    );
    const priorWr = computeWeightedMeanWinrate(
        candidates,
        params.fallbackBaseWinrate ?? 0.5,
    );

    const enriched = candidates.map((b) => {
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
        return (
            b.pickrate - a.pickrate ||
            b.games - a.games ||
            b.winrate - a.winrate
        );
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
        if (
            !key ||
            isArenaBraveryKey(key) ||
            list.includes(key) ||
            list.length >= ARENA_MAX_TEAM_SIZE
        ) {
            return;
        }
        list.push(key);
    };

    const result: string[] = [];

    const champData = params.championData;
    const snap = params.snapshot;
    const snapActive =
        snap && snap.phase !== "not_in_game" && snap.players.length > 0;

    // 1. Prefer verified Riot IDs emitted by Rust's strict Arena resolver (<= 3),
    // preserving exact Champ Select cellId order.
    if (
        snapActive &&
        snap.arenaTrioVerified &&
        snap.arenaVerifiedAllyRiotIds &&
        snap.arenaVerifiedAllyRiotIds.length > 0 &&
        snap.arenaVerifiedAllyRiotIds.length <= ARENA_MAX_TEAM_SIZE &&
        champData
    ) {
        for (const riotId of snap.arenaVerifiedAllyRiotIds) {
            const normTarget = normalizeRiotId(riotId);
            if (!normTarget) continue;
            const matches = snap.players.filter(
                (p) => normalizeRiotId(p.riotId) === normTarget,
            );
            if (matches.length !== 1) continue;
            cleanPush(result, resolveDatasetChampionKey(matches[0]!, champData));
        }
        if (result.length === 0) {
            const selfPlayer = snap.players.find((p) =>
                matchesActiveRiotId(p, snap.activePlayerRiotId),
            );
            if (selfPlayer) {
                cleanPush(
                    result,
                    resolveDatasetChampionKey(selfPlayer, champData),
                );
            }
            cleanPush(result, params.localChampionKey);
        }
        return {
            championKeys: result.slice(0, ARENA_MAX_TEAM_SIZE),
            verified: result.length >= 1,
        };
    }

    // 2. Next, use verified LCU trio (preserving exact cellId draft order).
    const trio = params.arenaTrio;
    if (
        trio?.verified &&
        trio.players.length > 0 &&
        trio.players.length <= ARENA_MAX_TEAM_SIZE
    ) {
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
        if (result.length === 0) {
            if (trio.localPlayerChampionId && trio.localPlayerChampionId > 0) {
                cleanPush(result, String(trio.localPlayerChampionId));
            }
            cleanPush(result, params.localChampionKey);
        }
        return {
            championKeys: result.slice(0, ARENA_MAX_TEAM_SIZE),
            verified: result.length >= 1,
        };
    }

    // 3. In Champ Select directly, keep explicit myTeam slot order when <= 3.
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
    cleanPush(result, params.localChampionKey);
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
