import type {
    CoreBuildEntry,
    ItemStatEntry,
    SkillMaxOrderEntry,
    StarterBuildEntry,
    StaticItemMeta,
} from "@shakedown/core/src/builds/types";
import type { SkillSlot } from "@shakedown/core/src/builds/skillOrder";
import type { ChampionDamageProfile } from "@shakedown/core/src/models/dataset/ChampionDamageProfile";
import { normalizeDamageProfile } from "./aram";
import {
    getLolalyticsQwikArenaChampion,
    type QwikLolalyticsData,
} from "./lolalytics/qwik";
import type { RiotChampion, RiotItem } from "./riot";
import { MIN_VALID_CHAMPIONS, storeJsonArtifact } from "./storage/storage";

export type ArenaAugmentRarity = "silver" | "gold" | "prismatic" | "event";

/** Compact tuple: [winrate(0..1), delta1(0..1), games] */
export type ArenaSynergyTuple = [number, number, number];

export type ArenaChampionStats = {
    id: string;
    key: string;
    name: string;
    i18n?: Record<string, { name?: string }>;
    games: number;
    wins: number;
    winrate: number; // Top-3 rate (0..1)
    firstPlaceRate: number; // 1st place rate (0..1)
    placements: [number, number, number, number, number, number]; // p1..p6 (0..1)
    avgPlacement: number; // weighted 1.00..6.00
    pickrate: number; // 0..1
    banrate: number; // 0..1
    rank?: number;
    rankTotal?: number;
    tier?: string;
    damageProfile: ChampionDamageProfile;
    synergies: Record<string, ArenaSynergyTuple>;
};

export type ArenaDataset = {
    version: string;
    date: string;
    mode: "arena";
    avgWinrate?: number;
    championData: Record<string, ArenaChampionStats>;
};

export type ArenaAugmentStat = {
    id: number;
    games: number;
    pickrate: number; // 0..1
    winrate: number; // Top-3 rate (0..1)
    slots: [number, number, number, number]; // pick counts in augment1..augment4
};

export type ArenaCoreBuildEntry = Omit<CoreBuildEntry, "itemIds"> & {
    itemIds: string[];
};

export type ArenaBuildSnapshot = {
    games: number;
    augments: ArenaAugmentStat[];
    prismatics: ItemStatEntry[];
    starters: StarterBuildEntry[];
    boots: ItemStatEntry[];
    coreBuilds: ArenaCoreBuildEntry[];
    situational: ItemStatEntry[];
    earlySkillOrder?: SkillSlot[];
    skillMaxOrders?: SkillMaxOrderEntry[];
};

export type ArenaChampionBuildData = {
    currentPatch?: ArenaBuildSnapshot;
    thirtyDays?: ArenaBuildSnapshot;
};

export type ArenaItemBuildsDataset = {
    updatedAt: string;
    ddragonVersion: string;
    mode: "arena";
    builds: Record<string, ArenaChampionBuildData>;
};

export type ArenaAugmentMeta = {
    id: number;
    name: string;
    description?: string;
    rarity: ArenaAugmentRarity;
    iconUrl: string;
};

export type ArenaStaticItemMeta = StaticItemMeta & {
    iconUrl?: string;
};

export type ArenaStaticData = {
    ddragonVersion: string;
    updatedAt: string;
    mode: "arena";
    augments: Record<string, ArenaAugmentMeta>;
    items: Record<string, ArenaStaticItemMeta>;
};

export type CDragonCherryAugment = {
    id?: number;
    augmentNameId?: string;
    nameTRA?: string;
    simpleNameTRA?: string;
    summaryDescription?: string;
    augmentSmallIconPath?: string;
    augmentLargeIconPath?: string;
    rarity?: string;
};

export type CDragonArenaLegacyAugment = {
    id?: number;
    name?: string;
    desc?: string;
    tooltip?: string;
    rarity?: number;
    iconSmall?: string;
    iconLarge?: string;
    dataValues?: Record<string, number[]>;
};

export type CDragonItemEntry = {
    id?: number;
    name?: string;
    description?: string;
    price?: number;
    priceTotal?: number;
    from?: number[];
    iconPath?: string;
};

const CDRAGON_GAME_DATA_BASE =
    "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default";
const CDRAGON_CHERRY_AUGMENTS_URL = `${CDRAGON_GAME_DATA_BASE}/v1/cherry-augments.json`;
const CDRAGON_ITEMS_URL = `${CDRAGON_GAME_DATA_BASE}/v1/items.json`;
const CDRAGON_LEGACY_ARENA_URL =
    "https://raw.communitydragon.org/latest/cdragon/arena/en_us.json";
const CDRAGON_STRINGTABLE_URL =
    "https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json";

const DEFAULT_BATCH_SIZE = 10;
const MIN_PATCH_SNAPSHOT_GAMES = 15;
const FALLBACK_MIN_CHAMP_GAMES = 30;
const STABILIZE_MIN_PATCH_GAMES = 2500;
const MAX_CORE_BUILDS = 15;
const MAX_STARTERS = 4;
const MAX_BOOTS = 4;
const MAX_SITUATIONAL = 18;
const MAX_SKILL_MAX_ORDERS = 3;
const BAYESIAN_PRIOR_GAMES = 60;
const BAYESIAN_PRIOR_WR = 0.5;

const KNOWN_ARENA_PLACEHOLDER_IDS = new Set([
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

export function isArenaPlaceholderOrAnvilItem(
    itemId: string,
    ddragonItems: Record<string, RiotItem>,
) {
    const clean = itemId.trim();
    if (KNOWN_ARENA_PLACEHOLDER_IDS.has(clean)) return true;
    const item = ddragonItems[clean];
    if (!item) return false;
    const name = (item.name ?? "").trim();
    return (
        /\banvil\b/i.test(name) ||
        /\bvoucher\b/i.test(name) ||
        /^legendary\s+\w+\s+item(\s+anvil)?$/i.test(name) ||
        /^prismatic\s+item(\s+anvil)?$/i.test(name) ||
        /^stat\s+bonus$/i.test(name)
    );
}

const SKILL_DIGIT_TO_SLOT: Record<string, SkillSlot> = {
    "1": "Q",
    "2": "W",
    "3": "E",
    "4": "R",
};

function clamp01(value: number) {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
}

function round2(value: number) {
    return Math.round(value * 100) / 100;
}

function round4(value: number) {
    return Math.round(value * 10_000) / 10_000;
}

function safePctToFraction(raw: unknown, fallback = 0) {
    const num = Number(raw);
    if (!Number.isFinite(num)) return fallback;
    return clamp01(num / 100);
}

function safeSignedPctToFraction(raw: unknown) {
    const num = Number(raw);
    if (!Number.isFinite(num)) return 0;
    return Math.max(-1, Math.min(1, num / 100));
}

/**
 * Computes normalized placement probabilities (`p1..p6` in `0..1`) and weighted
 * average placement (`1.00..6.00`) from Lolalytics Arena header stats.
 */
export function computeArenaPlacementStats(
    header: QwikLolalyticsData["header"],
): {
    placements: [number, number, number, number, number, number];
    firstPlaceRate: number;
    top3Winrate: number;
    avgPlacement: number;
} {
    const rawPlaces = [
        Number(header.place1 ?? 0),
        Number(header.place2 ?? 0),
        Number(header.place3 ?? 0),
        Number(header.place4 ?? 0),
        Number(header.place5 ?? 0),
        Number(header.place6 ?? 0),
    ].map((val) => (Number.isFinite(val) && val > 0 ? val : 0));

    const sumPct = rawPlaces.reduce((acc, v) => acc + v, 0);
    const placements: [number, number, number, number, number, number] =
        sumPct > 0
            ? [
                  round4(rawPlaces[0]! / sumPct),
                  round4(rawPlaces[1]! / sumPct),
                  round4(rawPlaces[2]! / sumPct),
                  round4(rawPlaces[3]! / sumPct),
                  round4(rawPlaces[4]! / sumPct),
                  round4(rawPlaces[5]! / sumPct),
              ]
            : [0, 0, 0, 0, 0, 0];

    const avgPlacement =
        sumPct > 0
            ? round2(
                  rawPlaces.reduce(
                      (acc, pct, idx) => acc + (idx + 1) * pct,
                      0,
                  ) / sumPct,
              )
            : 3.5;

    const rawWr = Number(header.wr);
    const top3Winrate =
        Number.isFinite(rawWr) && rawWr > 0
            ? round4(clamp01(rawWr / 100))
            : sumPct > 0
              ? round4(
                    clamp01((rawPlaces[0]! + rawPlaces[1]! + rawPlaces[2]!) / sumPct),
                )
              : 0.5;

    return {
        placements,
        firstPlaceRate: placements[0],
        top3Winrate,
        avgPlacement,
    };
}

/**
 * Extracts compact pairwise trio synergies from Lolalytics `team.middle`.
 * Defaults to `team_h = ["id", "wr", "d1", "d2", "pr", "n"]`.
 */
export function extractArenaSynergies(
    qwik: QwikLolalyticsData,
    selfChampionKey: string,
): Record<string, ArenaSynergyTuple> {
    const rows = qwik.team?.middle;
    if (!Array.isArray(rows) || rows.length === 0) return {};

    const headers = Array.isArray(qwik.team_h)
        ? qwik.team_h.map((h) => String(h).toLowerCase())
        : [];
    const idxOf = (name: string, fallback: number) => {
        const found = headers.indexOf(name);
        return found >= 0 ? found : fallback;
    };

    const idIdx = idxOf("id", 0);
    const wrIdx = idxOf("wr", 1);
    const d1Idx = idxOf("d1", 2);
    const nIdx = idxOf("n", 5);
    const selfId = Number(selfChampionKey);

    const synergies: Record<string, ArenaSynergyTuple> = {};
    for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const teammateId = Math.trunc(Number(row[idIdx]));
        if (
            !Number.isFinite(teammateId) ||
            teammateId <= 0 ||
            teammateId === selfId
        ) {
            continue;
        }
        const games = Math.max(0, Math.round(Number(row[nIdx] ?? 0)));
        if (games <= 0) continue;

        const wr = round4(safePctToFraction(row[wrIdx], 0.5));
        const d1 = round4(safeSignedPctToFraction(row[d1Idx]));
        const key = String(teammateId);
        const existing = synergies[key];
        if (!existing || games > existing[2]) {
            synergies[key] = [wr, d1, games];
        }
    }

    return synergies;
}

/**
 * Extracts deduplicated Arena augments from `augment0..augment4`.
 * - Strictly filters out `augmentId <= 0` (especially `0` = no augment / eliminated early).
 * - Uses `augment0` as the authoritative aggregate (verified exact sum of `augment1..4`)
 *   and attaches per-round pick counts `[s1, s2, s3, s4]`.
 * - Falls back to game-weighted aggregation of `augment1..4` if `augment0` is absent.
 */
export function extractArenaAugments(
    qwik: QwikLolalyticsData,
    totalGames: number,
): ArenaAugmentStat[] {
    const augData = qwik.augment;
    if (!augData || totalGames <= 0) return [];

    const slotCounts = new Map<number, [number, number, number, number]>();
    const slotKeys = ["augment1", "augment2", "augment3", "augment4"] as const;

    for (let slotIdx = 0; slotIdx < slotKeys.length; slotIdx++) {
        const rows = augData[slotKeys[slotIdx]];
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
            if (!Array.isArray(row)) continue;
            const id = Math.trunc(Number(row[0]));
            if (!Number.isFinite(id) || id <= 0) continue;
            const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
            if (games <= 0) continue;
            const counts = slotCounts.get(id) ?? [0, 0, 0, 0];
            counts[slotIdx] = counts[slotIdx]! + games;
            slotCounts.set(id, counts);
        }
    }

    const resultMap = new Map<number, ArenaAugmentStat>();
    const aug0 = augData.augment0;

    if (Array.isArray(aug0) && aug0.length > 0) {
        for (const row of aug0) {
            if (!Array.isArray(row)) continue;
            const id = Math.trunc(Number(row[0]));
            if (!Number.isFinite(id) || id <= 0) continue;
            const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
            if (games <= 0) continue;
            const wr = round4(safePctToFraction(row[1], 0.5));
            const rawPr = Number(row[2]);
            const pr = round4(
                Number.isFinite(rawPr) && rawPr >= 0
                    ? clamp01(rawPr / 100)
                    : clamp01(games / totalGames),
            );
            const slots = slotCounts.get(id) ?? [0, 0, 0, 0];
            const existing = resultMap.get(id);
            if (!existing || games > existing.games) {
                resultMap.set(id, {
                    id,
                    games,
                    pickrate: pr,
                    winrate: wr,
                    slots,
                });
            }
        }
    } else {
        const agg = new Map<
            number,
            { games: number; weightedWins: number }
        >();
        for (const key of slotKeys) {
            const rows = augData[key];
            if (!Array.isArray(rows)) continue;
            for (const row of rows) {
                if (!Array.isArray(row)) continue;
                const id = Math.trunc(Number(row[0]));
                if (!Number.isFinite(id) || id <= 0) continue;
                const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
                if (games <= 0) continue;
                const wr = safePctToFraction(row[1], 0.5);
                const cur = agg.get(id) ?? { games: 0, weightedWins: 0 };
                cur.games += games;
                cur.weightedWins += games * wr;
                agg.set(id, cur);
            }
        }

        for (const [id, entry] of agg.entries()) {
            if (id <= 0 || entry.games <= 0) continue;
            resultMap.set(id, {
                id,
                games: entry.games,
                pickrate: round4(clamp01(entry.games / totalGames)),
                winrate: round4(clamp01(entry.weightedWins / entry.games)),
                slots: slotCounts.get(id) ?? [0, 0, 0, 0],
            });
        }
    }

    return Array.from(resultMap.values()).sort(
        (a, b) => b.pickrate - a.pickrate || b.games - a.games || a.id - b.id,
    );
}

function isArenaBootsItem(itemId: string, ddragonItems: Record<string, RiotItem>) {
    const item = ddragonItems[itemId];
    return Boolean(item?.tags?.includes("Boots"));
}

function isValidArenaItemId(
    itemId: string,
    ddragonItems: Record<string, RiotItem>,
    extraKnownIds?: ReadonlySet<string>,
) {
    if (!/^\d+$/.test(itemId) || Number(itemId) <= 0) return false;
    const item = ddragonItems[itemId];
    if (item) {
        if (item.maps && item.maps["30"] === false) return false;
        return true;
    }
    return Boolean(extraKnownIds?.has(itemId));
}

export function extractArenaPrismatics(
    qwik: QwikLolalyticsData,
): ItemStatEntry[] {
    const rows = qwik.prismatic;
    if (!Array.isArray(rows) || rows.length === 0) return [];

    const byId = new Map<string, ItemStatEntry>();
    for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const idNum = Math.trunc(Number(row[0]));
        if (!Number.isFinite(idNum) || idNum <= 0) continue;
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0) continue;
        const itemId = String(idNum);
        const entry: ItemStatEntry = {
            itemId,
            games,
            pickrate: round4(safePctToFraction(row[2], 0)),
            winrate: round4(safePctToFraction(row[1], 0.5)),
        };
        const existing = byId.get(itemId);
        if (!existing || games > existing.games) {
            byId.set(itemId, entry);
        }
    }

    return Array.from(byId.values()).sort(
        (a, b) => b.pickrate - a.pickrate || b.games - a.games,
    );
}

function extractArenaStartersAndBoots(
    qwik: QwikLolalyticsData,
    ddragonItems: Record<string, RiotItem>,
    extraKnownIds?: ReadonlySet<string>,
) {
    const bootsMap = new Map<string, ItemStatEntry>();
    const starterCandidates: StarterBuildEntry[] = [];
    const seenStarter = new Set<string>();

    const parseRows = (rows: Array<number[]> | undefined, allowStarter: boolean) => {
        for (const row of rows ?? []) {
            if (!Array.isArray(row)) continue;
            const idNum = Math.trunc(Number(row[0]));
            if (!Number.isFinite(idNum) || idNum <= 0) continue;
            const itemId = String(idNum);
            if (!isValidArenaItemId(itemId, ddragonItems, extraKnownIds)) {
                continue;
            }
            if (isArenaPlaceholderOrAnvilItem(itemId, ddragonItems)) {
                continue;
            }
            const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
            if (games <= 0) continue;
            const pickrate = round4(safePctToFraction(row[2], 0));
            const winrate = round4(safePctToFraction(row[1], 0.5));

            if (isArenaBootsItem(itemId, ddragonItems)) {
                const existing = bootsMap.get(itemId);
                if (!existing || games > existing.games) {
                    bootsMap.set(itemId, { itemId, games, pickrate, winrate });
                }
            } else if (allowStarter && !seenStarter.has(itemId)) {
                seenStarter.add(itemId);
                starterCandidates.push({
                    itemIds: [itemId],
                    games,
                    pickrate,
                    winrate,
                });
            }
        }
    };

    parseRows(qwik.startItem, true);
    if (bootsMap.size === 0) {
        parseRows(qwik.item1, false);
    }

    const boots = Array.from(bootsMap.values())
        .sort((a, b) => b.pickrate - a.pickrate || b.games - a.games)
        .slice(0, MAX_BOOTS);

    starterCandidates.sort(
        (a, b) => b.pickrate - a.pickrate || b.games - a.games,
    );
    let starters = starterCandidates.slice(0, MAX_STARTERS);

    // Fallback when startItem only contains boots (rare edge case)
    if (starters.length === 0 && boots.length > 0) {
        starters = boots.slice(0, 2).map((b) => ({
            itemIds: [b.itemId],
            games: b.games,
            pickrate: b.pickrate,
            winrate: b.winrate,
        }));
    }

    return { starters, boots };
}

function computeBayesianScore(games: number, winrate: number) {
    const wins = games * clamp01(winrate);
    return (
        (wins + BAYESIAN_PRIOR_GAMES * BAYESIAN_PRIOR_WR) /
        (games + BAYESIAN_PRIOR_GAMES)
    );
}

/**
 * Extracts Arena Core Build Paths cleanly from Lolalytics `builtItemSet3`:
 * - Rejects any path containing Anvil/Voucher/generic Prismatic Item placeholders (`220000`–`220011`, etc.).
 * - Strips Boots items (Arena has a dedicated Boots section).
 * - Aggregates identical remaining item sequences across different boot choices
 *   (summing games & pickrate, computing game-weighted average winrate).
 * - Keeps Top 15 sorted strictly descending by pickrate; `HIGHEST_WR` stays at its natural PR position.
 */
export function extractArenaCoreBuilds(
    qwik: QwikLolalyticsData,
    ddragonItems: Record<string, RiotItem>,
    extraKnownIds?: ReadonlySet<string>,
): ArenaCoreBuildEntry[] {
    type Agg = {
        itemIds: string[];
        pathKey: string;
        games: number;
        pickrate: number;
        weightedWins: number;
    };

    const byKey = new Map<string, Agg>();
    for (const row of qwik.builtItemSet3 ?? []) {
        if (!Array.isArray(row)) continue;
        const rawParts = String(row[0] ?? "")
            .split("_")
            .map((p) => p.trim())
            .filter((p) => p.length > 0);
        if (rawParts.length === 0) continue;

        if (rawParts.some((p) => isArenaPlaceholderOrAnvilItem(p, ddragonItems))) {
            continue;
        }
        if (rawParts.some((p) => !isValidArenaItemId(p, ddragonItems, extraKnownIds))) {
            continue;
        }

        const nonBootParts = rawParts.filter((p) => !isArenaBootsItem(p, ddragonItems));
        if (nonBootParts.length < 2 || nonBootParts.length > 3) continue;

        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0) continue;

        const pathKey = nonBootParts.join("_");
        const pickrate = safePctToFraction(row[2], 0);
        const winrate = safePctToFraction(row[1], 0.5);

        const cur = byKey.get(pathKey) ?? {
            itemIds: nonBootParts,
            pathKey,
            games: 0,
            pickrate: 0,
            weightedWins: 0,
        };
        cur.games += games;
        cur.pickrate += pickrate;
        cur.weightedWins += games * winrate;
        byKey.set(pathKey, cur);
    }

    const candidates = Array.from(byKey.values())
        .map((c) => ({
            itemIds: c.itemIds,
            pathKey: c.pathKey,
            games: c.games,
            pickrate: round4(clamp01(c.pickrate)),
            winrate: round4(clamp01(c.games > 0 ? c.weightedWins / c.games : 0.5)),
        }))
        .sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);

    if (candidates.length === 0) return [];

    const top = candidates.slice(0, MAX_CORE_BUILDS);
    const popular = top[0]!;

    // Pick the single highest-WR qualified build at its NATURAL pickrate position (never hoisted).
    let bestWrIdx = 0;
    let bestWrScore = computeBayesianScore(popular.games, popular.winrate);
    for (let i = 1; i < top.length; i++) {
        const c = top[i]!;
        const qualified = c.games >= 25 || c.pickrate >= 0.0025;
        if (!qualified) continue;
        const score = computeBayesianScore(c.games, c.winrate);
        if (score > bestWrScore && c.winrate > popular.winrate) {
            bestWrScore = score;
            bestWrIdx = i;
        }
    }

    return top.map((c, idx) => ({
        label:
            idx === 0
                ? "MOST_POPULAR"
                : idx === bestWrIdx
                  ? "HIGHEST_WR"
                  : c.itemIds[0] === popular.itemIds[0]
                    ? "ALT_POPULAR"
                    : "ALT_STYLE",
        itemIds: c.itemIds,
        games: c.games,
        pickrate: c.pickrate,
        winrate: c.winrate,
    }));
}

function extractArenaSituational(
    qwik: QwikLolalyticsData,
    primaryCoreIds: ReadonlySet<string>,
    ddragonItems: Record<string, RiotItem>,
    totalGames: number,
    extraKnownIds?: ReadonlySet<string>,
): ItemStatEntry[] {
    const merged = new Map<
        string,
        { games: number; weightedWins: number; pickrate: number }
    >();

    for (const rows of [qwik.item3, qwik.item4, qwik.item5, qwik.item6]) {
        for (const row of rows ?? []) {
            if (!Array.isArray(row)) continue;
            const idNum = Math.trunc(Number(row[0]));
            if (!Number.isFinite(idNum) || idNum <= 0) continue;
            const itemId = String(idNum);
            if (primaryCoreIds.has(itemId)) continue;
            if (!isValidArenaItemId(itemId, ddragonItems, extraKnownIds)) {
                continue;
            }
            if (isArenaPlaceholderOrAnvilItem(itemId, ddragonItems)) {
                continue;
            }
            if (isArenaBootsItem(itemId, ddragonItems)) continue;
            const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
            if (games <= 0) continue;
            const wr = safePctToFraction(row[1], 0.5);
            const pr = safePctToFraction(row[2], 0);
            const agg = merged.get(itemId) ?? {
                games: 0,
                weightedWins: 0,
                pickrate: 0,
            };
            agg.games += games;
            agg.weightedWins += games * wr;
            agg.pickrate = Math.max(agg.pickrate, pr);
            merged.set(itemId, agg);
        }
    }

    const minGames = Math.min(25, Math.max(5, Math.round(totalGames * 0.005)));
    return Array.from(merged.entries())
        .filter(([, agg]) => agg.games >= minGames)
        .map(([itemId, agg]) => ({
            itemId,
            games: agg.games,
            pickrate: round4(clamp01(agg.pickrate)),
            winrate: round4(clamp01(agg.weightedWins / agg.games)),
        }))
        .sort(
            (a, b) =>
                b.pickrate - a.pickrate ||
                b.games - a.games ||
                b.winrate - a.winrate,
        )
        .slice(0, MAX_SITUATIONAL);
}

function parseSkillSequence(rawCode: string | number | undefined): SkillSlot[] {
    const str = String(rawCode ?? "").trim();
    const slots: SkillSlot[] = [];
    for (const ch of str) {
        const mapped = SKILL_DIGIT_TO_SLOT[ch];
        if (!mapped) return [];
        slots.push(mapped);
    }
    return slots;
}

function inferBasicMaxOrder(sequence: readonly SkillSlot[]): SkillSlot[] | undefined {
    const counts: Record<"Q" | "W" | "E", number> = { Q: 0, W: 0, E: 0 };
    const order: SkillSlot[] = [];
    for (const slot of sequence) {
        if (slot === "R") continue;
        counts[slot] += 1;
        if (counts[slot] === 5 && !order.includes(slot)) {
            order.push(slot);
        }
    }
    const remaining = (["Q", "W", "E"] as const)
        .filter((s) => !order.includes(s))
        .sort((a, b) => counts[b] - counts[a]);
    order.push(...remaining);
    return order.length === 3 ? order : undefined;
}

export function extractArenaSkillOrders(qwik: QwikLolalyticsData): {
    skillMaxOrders: SkillMaxOrderEntry[];
    earlySkillOrder?: SkillSlot[];
} {
    const sourceRows =
        Array.isArray(qwik.skill15) && qwik.skill15.length > 0
            ? qwik.skill15
            : Array.isArray(qwik.skill12) && qwik.skill12.length > 0
              ? qwik.skill12
              : Array.isArray(qwik.skill6) && qwik.skill6.length > 0
                ? qwik.skill6
                : [];

    if (sourceRows.length === 0) {
        return { skillMaxOrders: [] };
    }

    const byKey = new Map<
        string,
        {
            order: SkillSlot[];
            games: number;
            weightedWins: number;
            bestSeq: SkillSlot[];
            bestSeqGames: number;
        }
    >();

    for (const row of sourceRows) {
        if (!Array.isArray(row)) continue;
        const seq = parseSkillSequence(row[0]);
        if (seq.length < 6) continue;
        const order = inferBasicMaxOrder(seq);
        if (!order) continue;
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0) continue;
        const wr = safePctToFraction(row[1], 0.5);
        const key = order.join(">");
        const existing = byKey.get(key);
        const trimmedSeq = seq.slice(0, 11);
        if (existing) {
            existing.games += games;
            existing.weightedWins += games * wr;
            if (games > existing.bestSeqGames) {
                existing.bestSeq = trimmedSeq;
                existing.bestSeqGames = games;
            }
        } else {
            byKey.set(key, {
                order,
                games,
                weightedWins: games * wr,
                bestSeq: trimmedSeq,
                bestSeqGames: games,
            });
        }
    }

    const totalGames = Array.from(byKey.values()).reduce(
        (acc, e) => acc + e.games,
        0,
    );
    const skillMaxOrders: SkillMaxOrderEntry[] = Array.from(byKey.values())
        .sort((a, b) => b.games - a.games)
        .slice(0, MAX_SKILL_MAX_ORDERS)
        .map((entry) => ({
            order: entry.order,
            games: entry.games,
            pickrate: round4(totalGames > 0 ? clamp01(entry.games / totalGames) : 0),
            winrate: round4(clamp01(entry.weightedWins / entry.games)),
            earlySkillOrder: entry.bestSeq,
        }));

    return {
        skillMaxOrders,
        earlySkillOrder: skillMaxOrders[0]?.earlySkillOrder,
    };
}

export function extractArenaChampionFromQwik(
    champion: RiotChampion,
    qwik: QwikLolalyticsData | undefined,
    {
        items,
        extraKnownItemIds,
        damageProfileOverride,
    }: {
        items: Record<string, RiotItem>;
        extraKnownItemIds?: ReadonlySet<string>;
        damageProfileOverride?: ChampionDamageProfile;
    },
): {
    stats: ArenaChampionStats;
    buildSnapshot?: ArenaBuildSnapshot;
} | undefined {
    if (!qwik?.header) return undefined;

    const games = Math.max(0, Math.round(Number(qwik.header.n ?? 0)));
    if (games <= 0) return undefined;

    const { placements, firstPlaceRate, top3Winrate, avgPlacement } =
        computeArenaPlacementStats(qwik.header);
    const pickrate = round4(safePctToFraction(qwik.header.pr, 0));
    const banrate = round4(safePctToFraction(qwik.header.br, 0));
    const tier =
        typeof qwik.header.tier === "string" && qwik.header.tier.trim() !== ""
            ? qwik.header.tier.trim()
            : undefined;
    const rank = Number.isFinite(Number(qwik.header.rank))
        ? Math.trunc(Number(qwik.header.rank))
        : undefined;
    const rankTotal = Number.isFinite(Number(qwik.header.rankTotal))
        ? Math.trunc(Number(qwik.header.rankTotal))
        : undefined;

    const stats: ArenaChampionStats = {
        id: champion.id,
        key: champion.key,
        name: champion.name,
        ...(champion.i18n ? { i18n: champion.i18n } : {}),
        games,
        wins: Math.round(games * top3Winrate),
        winrate: top3Winrate,
        firstPlaceRate,
        placements,
        avgPlacement,
        pickrate,
        banrate,
        ...(rank !== undefined && rank > 0 ? { rank } : {}),
        ...(rankTotal !== undefined && rankTotal > 0 ? { rankTotal } : {}),
        ...(tier ? { tier } : {}),
        damageProfile: normalizeDamageProfile(
            damageProfileOverride ?? qwik.header.damage,
        ),
        synergies: extractArenaSynergies(qwik, champion.key),
    };

    const augments = extractArenaAugments(qwik, games);
    const prismatics = extractArenaPrismatics(qwik);
    const { starters, boots } = extractArenaStartersAndBoots(
        qwik,
        items,
        extraKnownItemIds,
    );
    const coreBuilds = extractArenaCoreBuilds(qwik, items, extraKnownItemIds);
    const primaryCoreIds = new Set(coreBuilds[0]?.itemIds ?? []);
    const situational = extractArenaSituational(
        qwik,
        primaryCoreIds,
        items,
        games,
        extraKnownItemIds,
    );
    const { skillMaxOrders, earlySkillOrder } = extractArenaSkillOrders(qwik);

    const buildSnapshot: ArenaBuildSnapshot = {
        games,
        augments,
        prismatics,
        starters,
        boots,
        coreBuilds,
        situational,
        ...(earlySkillOrder ? { earlySkillOrder } : {}),
        ...(skillMaxOrders.length > 0 ? { skillMaxOrders } : {}),
    };

    return {
        stats,
        buildSnapshot,
    };
}

export async function getArenaDataset({
    version,
    champions,
    items,
    extraKnownItemIds,
    damageProfilesByKey,
    batchSize = DEFAULT_BATCH_SIZE,
    fetcher = getLolalyticsQwikArenaChampion,
}: {
    version: string;
    champions: readonly RiotChampion[];
    items: Record<string, RiotItem>;
    extraKnownItemIds?: ReadonlySet<string>;
    damageProfilesByKey?: Record<string, ChampionDamageProfile | undefined>;
    batchSize?: number;
    fetcher?: (
        patch: string,
        championId: string,
    ) => Promise<QwikLolalyticsData | undefined>;
}) {
    console.log("Getting Arena dataset for version", version);
    const championData: Record<string, ArenaChampionStats> = {};
    const snapshots: Record<string, ArenaBuildSnapshot> = {};

    let totalGames = 0;
    let totalWeightedWins = 0;

    for (let i = 0; i < champions.length; i += batchSize) {
        console.log(
            `Processing Arena batch ${i / batchSize} of ${Math.ceil(
                champions.length / batchSize,
            )}`,
        );
        const batch = champions.slice(i, i + batchSize);
        const batchResults = await Promise.all(
            batch.map(async (champion) => {
                try {
                    const qwik = await fetcher(version, champion.id);
                    const extracted = extractArenaChampionFromQwik(
                        champion,
                        qwik,
                        {
                            items,
                            extraKnownItemIds,
                            damageProfileOverride:
                                damageProfilesByKey?.[champion.key],
                        },
                    );
                    return [champion, extracted] as const;
                } catch (err) {
                    console.warn(
                        `[arena] Skipping champion ${champion.name} (${champion.id}):`,
                        err instanceof Error ? err.message : String(err),
                    );
                    return [champion, undefined] as const;
                }
            }),
        );

        for (const [champion, result] of batchResults) {
            if (!result) {
                console.log(
                    `Skipping Arena champion ${champion.name} (no Arena data)`,
                );
                continue;
            }
            championData[result.stats.key] = result.stats;
            totalGames += result.stats.games;
            totalWeightedWins += result.stats.games * result.stats.winrate;
            if (result.buildSnapshot) {
                snapshots[result.stats.key] = result.buildSnapshot;
            }
        }
    }

    const dataset: ArenaDataset = {
        version,
        date: new Date().toISOString(),
        mode: "arena",
        ...(totalGames > 0
            ? { avgWinrate: round4(totalWeightedWins / totalGames) }
            : {}),
        championData,
    };

    return {
        dataset,
        snapshots,
    };
}

export function mergeArenaBuildEntrySnapshots(
    current: ArenaBuildSnapshot | undefined,
    thirty: ArenaBuildSnapshot | undefined,
    minPatchGames = STABILIZE_MIN_PATCH_GAMES,
): ArenaChampionBuildData | undefined {
    const hasUsableCurrent =
        current !== undefined &&
        current.games >= MIN_PATCH_SNAPSHOT_GAMES &&
        (current.augments.length > 0 || current.coreBuilds.length > 0);
    const needsThirty = !(
        current !== undefined &&
        current.games >= minPatchGames &&
        current.augments.length > 0 &&
        current.prismatics.length > 0
    );
    const hasUsableThirty =
        thirty !== undefined &&
        thirty.games >= FALLBACK_MIN_CHAMP_GAMES &&
        (thirty.augments.length > 0 || thirty.coreBuilds.length > 0);

    if (!hasUsableCurrent && !hasUsableThirty) return undefined;

    const entry: ArenaChampionBuildData = {};
    if (hasUsableCurrent) {
        entry.currentPatch = current;
    }
    if (needsThirty && hasUsableThirty) {
        entry.thirtyDays = thirty;
    }
    return entry.currentPatch || entry.thirtyDays ? entry : undefined;
}

export function buildArenaItemBuildsDataset({
    ddragonVersion,
    currentSnapshots,
    thirtyDaySnapshots,
    updatedAt = new Date().toISOString(),
}: {
    ddragonVersion: string;
    currentSnapshots: Record<string, ArenaBuildSnapshot | undefined>;
    thirtyDaySnapshots: Record<string, ArenaBuildSnapshot | undefined>;
    updatedAt?: string;
}): ArenaItemBuildsDataset {
    const builds: Record<string, ArenaChampionBuildData> = {};
    const allChampionIds = new Set([
        ...Object.keys(thirtyDaySnapshots),
        ...Object.keys(currentSnapshots),
    ]);

    for (const champId of allChampionIds) {
        const merged = mergeArenaBuildEntrySnapshots(
            currentSnapshots[champId],
            thirtyDaySnapshots[champId],
        );
        if (merged) {
            builds[champId] = merged;
        }
    }

    return {
        updatedAt,
        ddragonVersion,
        mode: "arena",
        builds,
    };
}

function toCDragonAssetUrl(rawPath: string | undefined) {
    if (!rawPath) return "";
    const trimmed = rawPath.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
        try {
            const parsed = new URL(trimmed);
            if (parsed.hostname.toLowerCase().includes("communitydragon.org")) {
                parsed.pathname = parsed.pathname.toLowerCase();
                return parsed.toString();
            }
        } catch {
            // Fall through to trimmed URL
        }
        return trimmed;
    }
    const lower = trimmed.toLowerCase();
    const assetIdx = lower.indexOf("/lol-game-data/assets/");
    if (assetIdx >= 0) {
        const rel = trimmed
            .slice(assetIdx + "/lol-game-data/assets/".length)
            .replace(/^\/+/, "")
            .toLowerCase();
        return `${CDRAGON_GAME_DATA_BASE}/${rel}`;
    }
    if (lower.startsWith("assets/")) {
        return `${CDRAGON_GAME_DATA_BASE}/${lower}`;
    }
    return `${CDRAGON_GAME_DATA_BASE}/${lower.replace(/^\/+/, "")}`;
}

function normalizeAugmentRarity(
    cherryRarity?: string,
    legacyRarity?: number,
): ArenaAugmentRarity {
    const lower = cherryRarity?.trim().toLowerCase();
    if (lower === "ksilver") return "silver";
    if (lower === "kgold") return "gold";
    if (lower === "kprismatic") return "prismatic";
    if (lower === "keventchoice") return "event";
    if (legacyRarity === 0) return "silver";
    if (legacyRarity === 1) return "gold";
    if (legacyRarity === 2) return "prismatic";
    if (legacyRarity === 4) return "event";
    return "silver";
}

function formatDataValue(num: number, multiplier: number) {
    const scaled = num * multiplier;
    if (!Number.isFinite(scaled)) return "";
    if (Math.abs(scaled - Math.round(scaled)) < 0.01) {
        return String(Math.round(scaled));
    }
    return (Math.round(scaled * 10) / 10).toString();
}

function normalizeAugmentNameKey(raw: string | undefined) {
    return (raw ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function buildStringtableLookup(entries?: Record<string, string>) {
    const byLowerKey = new Map<string, string>();
    const prefixesByName = new Map<string, string[]>();
    if (!entries) return { byLowerKey, prefixesByName };

    for (const [key, val] of Object.entries(entries)) {
        if (typeof val !== "string" || val.trim() === "") continue;
        const lk = key.toLowerCase();
        byLowerKey.set(lk, val);
        const match = lk.match(
            /^((?:kiwi_augment|cherry_augment|aram_augment|kiwi_aram|augment|kiwi|cherry)_[a-z0-9_]+)_(?:name)$/,
        );
        if (match) {
            const nk = normalizeAugmentNameKey(val);
            if (nk) {
                const list = prefixesByName.get(nk) ?? [];
                list.push(match[1]!);
                prefixesByName.set(nk, list);
            }
        }
    }

    return { byLowerKey, prefixesByName };
}

function findStringtableAugmentDescription(
    entry: CDragonCherryAugment,
    resolvedName: string,
    lookup: ReturnType<typeof buildStringtableLookup>,
): string | undefined {
    if (lookup.byLowerKey.size === 0) return undefined;

    const prefixes: string[] = [];
    const seenPrefix = new Set<string>();
    const addPrefix = (p: string) => {
        if (p && !seenPrefix.has(p)) {
            seenPrefix.add(p);
            prefixes.push(p);
        }
    };

    const rawAid = (entry.augmentNameId ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "");
    const strippedAid = rawAid.replace(/^(?:aram|cherry|kiwi)_/, "");
    const nameSlug = normalizeAugmentNameKey(resolvedName);

    for (const slug of new Set([strippedAid, rawAid, nameSlug].filter(Boolean))) {
        addPrefix(`kiwi_augment_${slug}`);
        addPrefix(`kiwi_${slug}`);
        addPrefix(`cherry_augment_${slug}`);
        addPrefix(`cherry_${slug}`);
        addPrefix(`augment_${slug}`);
        addPrefix(`aram_augment_${slug}`);
        addPrefix(`aram_${slug}`);
        addPrefix(`kiwi_aram_${slug}`);
        const noUnderscores = slug.replace(/_/g, "");
        if (noUnderscores !== slug) {
            addPrefix(`kiwi_augment_${noUnderscores}`);
            addPrefix(`kiwi_${noUnderscores}`);
            addPrefix(`cherry_${noUnderscores}`);
            addPrefix(`augment_${noUnderscores}`);
        }
    }

    for (const p of lookup.prefixesByName.get(nameSlug) ?? []) {
        addPrefix(p);
    }

    for (const prefix of prefixes) {
        for (const suffix of ["_summary", "_description", "_desc", "_tooltip"]) {
            const raw = lookup.byLowerKey.get(`${prefix}${suffix}`);
            if (raw && raw.trim()) {
                return raw.trim();
            }
        }
    }
    return undefined;
}

export function cleanArenaAugmentDescription(
    raw: string | undefined,
    dataValues?: Record<string, number[]>,
) {
    if (!raw) return undefined;
    let text = raw
        .replace(/\{\{[^}]*\}\}/g, "")
        .replace(/%i:[^%]+%/gi, "");

    let hadUnresolvedToken = false;
    text = text.replace(/@([^@]+)@/g, (_full, exprRaw: string) => {
        const expr = String(exprRaw).trim();
        const mulMatch = expr.match(
            /^([A-Za-z0-9_]+)\s*\*\s*(-?\d+(?:\.\d+)?)$/,
        );
        if (mulMatch) {
            const val = dataValues?.[mulMatch[1]!]?.[0];
            if (typeof val === "number" && Number.isFinite(val)) {
                return formatDataValue(val, Number(mulMatch[2]));
            }
            hadUnresolvedToken = true;
            return "@@UNRESOLVED@@";
        }
        const val = dataValues?.[expr]?.[0];
        if (typeof val === "number" && Number.isFinite(val)) {
            return formatDataValue(val, 1);
        }
        hadUnresolvedToken = true;
        return "@@UNRESOLVED@@";
    });

    text = text
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">");

    if (hadUnresolvedToken) {
        text = text
            .replace(/([.!?]\s+)for every\s+@@UNRESOLVED@@\s+stacks\b/gi, "$1As you gain stacks")
            .replace(/^for every\s+@@UNRESOLVED@@\s+stacks\b/gi, "As you gain stacks")
            .replace(/\bfor every\s+@@UNRESOLVED@@\s+stacks\b/gi, "as you gain stacks")
            .replace(/\bevery\s+@@UNRESOLVED@@\s+seconds?\b/gi, "periodically")
            .replace(/\bfor\s+@@UNRESOLVED@@\s+seconds?\b/gi, "briefly")
            .replace(/\bby\s+\+?\s*@@UNRESOLVED@@\s*%/gi, "")
            .replace(/\bto\s+@@UNRESOLVED@@\s*%/gi, "")
            .replace(/\+?\s*@@UNRESOLVED@@\s*%/g, "")
            .replace(/\b@@UNRESOLVED@@\s+(?=[A-Za-z])/g, "")
            .replace(/@@UNRESOLVED@@/g, "");
    }

    text = text
        .replace(/\(\s*\)/g, "")
        .replace(/\s+([.,;:!?])/g, "$1")
        .replace(/:\s*([.,;!?]|$)/g, "$1")
        .replace(/\s+/g, " ")
        .trim();

    return text || undefined;
}

function collectArenaBuildItemIds(arenaItemBuilds?: ArenaItemBuildsDataset) {
    const ids = new Set<string>();
    if (!arenaItemBuilds) return ids;
    for (const champ of Object.values(arenaItemBuilds.builds)) {
        for (const snap of [champ.currentPatch, champ.thirtyDays]) {
            if (!snap) continue;
            for (const p of snap.prismatics) ids.add(p.itemId);
            for (const st of snap.starters) {
                for (const id of st.itemIds) ids.add(id);
            }
            for (const b of snap.boots) ids.add(b.itemId);
            for (const c of snap.coreBuilds) {
                for (const id of c.itemIds) ids.add(id);
            }
            for (const s of snap.situational) ids.add(s.itemId);
        }
    }
    return ids;
}

function stripTags(raw: string | undefined) {
    if (!raw) return "";
    return raw
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function normalizeMarkup(raw: string | undefined) {
    if (!raw) return "";
    return raw
        .replace(/\{\{[^}]*\}\}/g, "")
        .replace(/&nbsp;/gi, " ")
        .replace(/<\/?mainText\b[^>]*>/gi, "")
        .replace(/<\/?lol-uikit-tooltipped-keyword\b[^>]*>/gi, "")
        .replace(/<\/?font\b[^>]*>/gi, "")
        .replace(/\s+/g, " ")
        .replace(/\s*(?:<br\s*\/?>\s*){3,}/gi, "<br><br>")
        .replace(/^(?:\s*<br\s*\/?>\s*)+/gi, "")
        .replace(/(?:\s*<br\s*\/?>\s*)+$/gi, "")
        .trim();
}

export function buildArenaStaticData({
    ddragonVersion,
    ddragonItems,
    cherryAugments = [],
    legacyArenaAugments = [],
    stringtableEntries,
    cdragonItems = [],
    arenaItemBuilds,
    updatedAt = new Date().toISOString(),
}: {
    ddragonVersion: string;
    ddragonItems: Record<string, RiotItem>;
    cherryAugments?: readonly CDragonCherryAugment[];
    legacyArenaAugments?: readonly CDragonArenaLegacyAugment[];
    stringtableEntries?: Record<string, string>;
    cdragonItems?: readonly CDragonItemEntry[];
    arenaItemBuilds?: ArenaItemBuildsDataset;
    updatedAt?: string;
}): ArenaStaticData {
    const legacyById = new Map<number, CDragonArenaLegacyAugment>();
    const legacyByName = new Map<string, CDragonArenaLegacyAugment>();
    for (const aug of legacyArenaAugments) {
        if (typeof aug.id === "number" && aug.id > 0) {
            legacyById.set(aug.id, aug);
        }
        const nk = normalizeAugmentNameKey(aug.name);
        if (nk && !legacyByName.has(nk)) {
            legacyByName.set(nk, aug);
        }
    }

    const stringtableLookup = buildStringtableLookup(stringtableEntries);

    const resolveDescription = (
        entry: CDragonCherryAugment,
        name: string,
        legacy: CDragonArenaLegacyAugment | undefined,
    ) => {
        const fromDesc = cleanArenaAugmentDescription(
            legacy?.desc,
            legacy?.dataValues,
        );
        if (fromDesc) return fromDesc;

        const fromTooltip = cleanArenaAugmentDescription(
            legacy?.tooltip,
            legacy?.dataValues,
        );
        if (fromTooltip) return fromTooltip;

        const fromSummary = cleanArenaAugmentDescription(
            entry.summaryDescription,
            legacy?.dataValues,
        );
        if (fromSummary) return fromSummary;

        const fromStringtable = findStringtableAugmentDescription(
            entry,
            name,
            stringtableLookup,
        );
        if (fromStringtable) {
            return cleanArenaAugmentDescription(
                fromStringtable,
                legacy?.dataValues,
            );
        }
        return undefined;
    };

    const augments: Record<string, ArenaAugmentMeta> = {};
    for (const entry of cherryAugments) {
        const id = typeof entry.id === "number" ? Math.trunc(entry.id) : 0;
        if (id <= 0) continue;
        const rawName =
            entry.nameTRA?.trim() ||
            entry.simpleNameTRA?.trim() ||
            "";
        const legacy =
            legacyById.get(id) ??
            (rawName ? legacyByName.get(normalizeAugmentNameKey(rawName)) : undefined);
        const name = rawName || legacy?.name?.trim() || `Augment ${id}`;
        const rarity = normalizeAugmentRarity(entry.rarity, legacy?.rarity);
        const iconUrl = toCDragonAssetUrl(
            entry.augmentSmallIconPath ||
                entry.augmentLargeIconPath ||
                legacy?.iconSmall ||
                legacy?.iconLarge,
        );
        const description = resolveDescription(entry, name, legacy);

        augments[String(id)] = {
            id,
            name,
            ...(description ? { description } : {}),
            rarity,
            iconUrl,
        };
    }

    // Add any legacy-only augments missing from cherry-augments.json
    for (const [id, legacy] of legacyById.entries()) {
        const key = String(id);
        if (augments[key]) continue;
        const description =
            cleanArenaAugmentDescription(legacy.desc, legacy.dataValues) ??
            cleanArenaAugmentDescription(legacy.tooltip, legacy.dataValues);
        augments[key] = {
            id,
            name: legacy.name?.trim() || `Augment ${id}`,
            ...(description ? { description } : {}),
            rarity: normalizeAugmentRarity(undefined, legacy.rarity),
            iconUrl: toCDragonAssetUrl(legacy.iconSmall || legacy.iconLarge),
        };
    }

    const cdItemsById = new Map<string, CDragonItemEntry>();
    for (const ci of cdragonItems) {
        if (typeof ci.id === "number" && ci.id > 0) {
            cdItemsById.set(String(Math.trunc(ci.id)), ci);
        }
    }

    const items: Record<string, ArenaStaticItemMeta> = {};
    const wantedIds = new Set<string>(collectArenaBuildItemIds(arenaItemBuilds));
    for (const [id, ddItem] of Object.entries(ddragonItems)) {
        if (ddItem.maps?.["30"] === true) {
            wantedIds.add(id);
        }
    }

    const queue = Array.from(wantedIds);
    const visited = new Set<string>();
    while (queue.length > 0) {
        const id = queue.shift()!;
        if (visited.has(id)) continue;
        visited.add(id);

        const ddItem = ddragonItems[id];
        if (ddItem) {
            const cleanPlain = stripTags(ddItem.plaintext);
            const cleanDesc = normalizeMarkup(ddItem.description);
            const meta: ArenaStaticItemMeta = {
                name: ddItem.name.trim(),
                icon: ddItem.image?.full ?? `${id}.png`,
                goldTotal: ddItem.gold?.total ?? 0,
            };
            if (ddItem.from?.length) {
                meta.from = [...ddItem.from];
                if (typeof ddItem.gold?.base === "number") {
                    meta.goldBase = ddItem.gold.base;
                }
                for (const compId of ddItem.from) {
                    if (!visited.has(compId)) queue.push(compId);
                }
            }
            if (cleanPlain) meta.plaintext = cleanPlain;
            if (cleanDesc) meta.description = cleanDesc;
            items[id] = meta;
            continue;
        }

        const cdItem = cdItemsById.get(id);
        if (cdItem) {
            const cleanDesc = normalizeMarkup(cdItem.description);
            const iconUrl = toCDragonAssetUrl(cdItem.iconPath);
            items[id] = {
                name: cdItem.name?.trim() || `Item ${id}`,
                icon: `${id}.png`,
                goldTotal: cdItem.priceTotal ?? 0,
                ...(typeof cdItem.price === "number"
                    ? { goldBase: cdItem.price }
                    : {}),
                ...(cdItem.from?.length
                    ? { from: cdItem.from.map((n) => String(n)) }
                    : {}),
                ...(cleanDesc ? { description: cleanDesc } : {}),
                ...(iconUrl ? { iconUrl } : {}),
            };
        }
    }

    return {
        ddragonVersion,
        updatedAt,
        mode: "arena",
        augments,
        items,
    };
}

export async function fetchArenaStaticSources() {
    const fetchJson = async <T>(url: string, label: string): Promise<T | undefined> => {
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
            if (!res.ok) {
                console.warn(`[arena-static] HTTP ${res.status} for ${label}`);
                return undefined;
            }
            return (await res.json()) as T;
        } catch (err) {
            console.warn(
                `[arena-static] Failed to fetch ${label}:`,
                err instanceof Error ? err.message : String(err),
            );
            return undefined;
        }
    };

    const [cherryAugments, legacyArena, stringtable, cdragonItems] =
        await Promise.all([
            fetchJson<CDragonCherryAugment[]>(
                CDRAGON_CHERRY_AUGMENTS_URL,
                "cherry-augments.json",
            ),
            fetchJson<{ augments?: CDragonArenaLegacyAugment[] }>(
                CDRAGON_LEGACY_ARENA_URL,
                "cdragon/arena/en_us.json",
            ),
            fetchJson<{ entries?: Record<string, string> }>(
                CDRAGON_STRINGTABLE_URL,
                "lol.stringtable.json",
            ),
            fetchJson<CDragonItemEntry[]>(CDRAGON_ITEMS_URL, "items.json"),
        ]);

    return {
        cherryAugments: Array.isArray(cherryAugments) ? cherryAugments : [],
        legacyArenaAugments: Array.isArray(legacyArena?.augments)
            ? legacyArena.augments
            : [],
        stringtableEntries:
            stringtable?.entries && typeof stringtable.entries === "object"
                ? stringtable.entries
                : undefined,
        cdragonItems: Array.isArray(cdragonItems) ? cdragonItems : [],
    };
}

export function assertValidArenaDatasetForPublish(
    dataset: ArenaDataset,
    name: string,
    minChampions = MIN_VALID_CHAMPIONS,
) {
    const champValues = Object.values(dataset.championData ?? {});
    if (
        typeof dataset.version !== "string" ||
        dataset.version.trim() === "" ||
        Number.isNaN(Date.parse(dataset.date)) ||
        dataset.mode !== "arena" ||
        champValues.length < minChampions ||
        !champValues.some((c) => c.games > 0)
    ) {
        throw new Error(
            `Arena dataset sanity check failed for "${name}": version="${dataset.version ?? ""}", date="${dataset.date ?? ""}", champions=${champValues.length} (expected >= ${minChampions})`,
        );
    }
}

export function assertValidArenaItemBuildsDataset(
    data: ArenaItemBuildsDataset,
    minChampions = MIN_VALID_CHAMPIONS,
) {
    const entries = Object.entries(data.builds ?? {});
    if (!data.ddragonVersion || data.mode !== "arena" || entries.length < minChampions) {
        throw new Error(
            `arena-item-builds sanity check failed: version="${data.ddragonVersion}", champions=${entries.length} (expected >= ${minChampions})`,
        );
    }

    let totalPrismatics = 0;
    for (const [champId, champBuild] of entries) {
        for (const snap of [champBuild.currentPatch, champBuild.thirtyDays]) {
            if (!snap) continue;
            for (const aug of snap.augments) {
                if (!Number.isFinite(aug.id) || aug.id <= 0) {
                    throw new Error(
                        `arena-item-builds sanity check failed: invalid augmentId=${aug.id} on champion ${champId}`,
                    );
                }
            }
            totalPrismatics += snap.prismatics.length;
        }
    }

    if (totalPrismatics === 0) {
        throw new Error(
            "arena-item-builds sanity check failed: 0 prismatic items across all champions",
        );
    }
}

export function assertValidArenaStaticData(data: ArenaStaticData) {
    const augCount = Object.keys(data.augments ?? {}).length;
    const itemCount = Object.keys(data.items ?? {}).length;
    if (!data.ddragonVersion || data.mode !== "arena" || augCount === 0 || itemCount === 0) {
        throw new Error(
            `arena-static-data sanity check failed: version="${data.ddragonVersion}", augments=${augCount}, items=${itemCount}`,
        );
    }
}

export async function storeArenaDataset(
    dataset: ArenaDataset,
    {
        filename,
        outputDir,
        minChampions = MIN_VALID_CHAMPIONS,
    }: {
        filename: "arena-dataset.json" | "arena-dataset-30-days.json";
        outputDir?: string;
        minChampions?: number;
    },
) {
    assertValidArenaDatasetForPublish(dataset, filename, minChampions);
    return storeJsonArtifact({
        filename,
        serializedBody: JSON.stringify(dataset),
        outputDir,
        label: filename.replace(".json", ""),
    });
}

export async function storeArenaItemBuilds(
    data: ArenaItemBuildsDataset,
    {
        outputDir,
        minChampions = MIN_VALID_CHAMPIONS,
    }: {
        outputDir?: string;
        minChampions?: number;
    },
) {
    assertValidArenaItemBuildsDataset(data, minChampions);
    return storeJsonArtifact({
        filename: "arena-item-builds.json",
        serializedBody: JSON.stringify(data),
        outputDir,
        label: "arena-item-builds",
    });
}

export async function storeArenaStaticData(
    data: ArenaStaticData,
    { outputDir }: { outputDir?: string },
) {
    assertValidArenaStaticData(data);
    return storeJsonArtifact({
        filename: "arena-static-data.json",
        serializedBody: JSON.stringify(data),
        outputDir,
        label: "arena-static-data",
    });
}
