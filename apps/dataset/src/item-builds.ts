import { PutObjectCommand, type PutObjectCommandInput } from "@aws-sdk/client-s3";
import type {
    CoreBuildEntry,
    ItemBuildsDataset,
    ItemStatEntry,
    RoleItemBuildData,
    StarterBuildEntry,
} from "@draftgap/core/src/builds/types";
import { DATASET_VERSION } from "@draftgap/core/src/models/dataset/Dataset";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { QwikLolalyticsData } from "./lolalytics/qwik";
import type { RiotItem } from "./riot";
import { getS3Client } from "./storage/client";
import { bytesToHumanReadable } from "./utils";

export const CURRENT_PATCH_MIN_ROLE_GAMES = 300;
const FALLBACK_MIN_ROLE_GAMES = 30;
const MIN_CORE_ITEM_GOLD = 1500;
const MIN_BOOTS_GOLD = 500;

const KNOWN_SUPPORT_QUEST_ITEMS = new Set([
    "3865", // World Atlas
    "3866", // Runic Compass
    "3867", // Bounty of Worlds
    "3869", // Celestial Opposition
    "3870", // Dream Maker
    "3871", // Zaz'Zak's Realmspike
    "3876", // Solstice Sleigh
    "3877", // Bloodsong
]);

const TEAR_FAMILY_MAP: Record<string, string> = {
    "3040": "3003", // Seraph's Embrace -> Archangel's Staff
    "3042": "3004", // Muramana -> Manamune
    "3121": "3119", // Fimbulwinter -> Winter's Approach
};

const MUTUAL_EXCLUSION_GROUPS: ReadonlyArray<readonly [string, ReadonlySet<string>]> = [
    ["lifeline", new Set(["3156", "3053", "6673", "3003", "3040"])],
    ["armor_pen", new Set(["3033", "3036", "6694", "3302", "3071"])],
    ["blight", new Set(["3135", "3137", "8010", "3302"])],
    ["tear", new Set(["3003", "3040", "3004", "3042", "3119", "3121"])],
    ["hydra", new Set(["3074", "3748", "6698", "6631"])],
    ["immolate", new Set(["3068", "6664"])],
];

type AggregatePairStat = {
    games: number;
    wins: number;
};

type CandidateCorePath = {
    itemIds: [string, string, string];
    canonicalKey: string;
    games: number;
    rawWeight: number;
    winrate: number;
};

function clamp01(value: number) {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
}

function round4(value: number) {
    return Math.round(value * 10_000) / 10_000;
}

export function isSupportQuestItem(
    itemId: string,
    item: RiotItem | undefined,
    extraSupportIds?: ReadonlySet<string>,
) {
    if (KNOWN_SUPPORT_QUEST_ITEMS.has(itemId)) return true;
    if (extraSupportIds?.has(itemId)) return true;
    if (item?.from?.includes("3867")) return true;
    if (item?.tags?.includes("GoldPer") && item?.tags?.includes("Lane")) {
        return true;
    }
    return false;
}

export function isBootsItem(item: RiotItem | undefined) {
    return Boolean(item?.tags?.includes("Boots"));
}

export function isCompletedCoreItem(
    itemId: string,
    item: RiotItem | undefined,
    extraSupportIds?: ReadonlySet<string>,
) {
    if (!item) return false;
    if (isBootsItem(item)) return false;
    if (isSupportQuestItem(itemId, item, extraSupportIds)) return false;
    if (item.maps?.["11"] === false) return false;
    return (item.gold?.total ?? 0) >= MIN_CORE_ITEM_GOLD;
}

function normalizeFamilyId(itemId: string) {
    return TEAR_FAMILY_MAP[itemId] ?? itemId;
}

function getExclusiveGroups(itemId: string, item: RiotItem | undefined) {
    const groups = new Set<string>();
    groups.add(`id:${normalizeFamilyId(itemId)}`);

    for (const [groupName, members] of MUTUAL_EXCLUSION_GROUPS) {
        if (members.has(itemId)) {
            groups.add(groupName);
        }
    }

    if (item?.description && /<passive>\s*Lifeline\s*<\/passive>/i.test(item.description)) {
        groups.add("lifeline");
    }

    return groups;
}

export function areCoreItemsCompatible(
    itemIds: readonly string[],
    ddragonItems: Record<string, RiotItem>,
) {
    const seen = new Set<string>();
    for (const id of itemIds) {
        const groups = getExclusiveGroups(id, ddragonItems[id]);
        for (const group of groups) {
            if (seen.has(group)) return false;
            seen.add(group);
        }
    }
    return true;
}

function parseSlotItemEntries(
    rows: Array<number[]> | undefined,
    ddragonItems: Record<string, RiotItem>,
    extraSupportIds: ReadonlySet<string>,
) {
    const valid: ItemStatEntry[] = [];
    let questPr = 0;

    for (const row of rows ?? []) {
        const idNum = Number(row[0]);
        if (!Number.isFinite(idNum) || idNum <= 0) continue;
        const itemId = String(Math.trunc(idNum));
        const wrPct = Number(row[1] ?? 0);
        const prPct = Number(row[2] ?? 0);
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0 || !Number.isFinite(prPct)) continue;

        const item = ddragonItems[itemId];
        if (isSupportQuestItem(itemId, item, extraSupportIds)) {
            questPr += clamp01(prPct / 100);
            continue;
        }

        if (!isCompletedCoreItem(itemId, item, extraSupportIds)) continue;

        valid.push({
            itemId,
            games,
            pickrate: clamp01(prPct / 100),
            winrate: clamp01(wrPct / 100),
        });
    }

    valid.sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);
    return {
        valid,
        questPr,
    };
}

function extractStarters(
    qwik: QwikLolalyticsData,
    ddragonItems: Record<string, RiotItem>,
    totalGames: number,
) {
    const parsed: StarterBuildEntry[] = [];
    const seenKeys = new Set<string>();
    const minGamesFloor = Math.min(15, Math.max(5, Math.round(totalGames * 0.015)));

    for (const row of qwik.startSet ?? []) {
        const rawIds = String(row[0] ?? "")
            .split("_")
            .map((part) => part.trim())
            .filter((part) => part.length > 0 && ddragonItems[part] !== undefined);
        if (rawIds.length === 0) continue;

        const wrPct = Number(row[1] ?? 0);
        const prPct = Number(row[2] ?? 0);
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games < minGamesFloor && parsed.length > 0) continue;

        const dedupKey = rawIds.join("_");
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        parsed.push({
            itemIds: rawIds,
            games,
            pickrate: clamp01(prPct / 100),
            winrate: clamp01(wrPct / 100),
        });
    }

    if (parsed.length === 0) {
        const pickStart = qwik.summary?.pick?.items?.start;
        if (pickStart?.set?.length && pickStart.n > 0) {
            const ids = pickStart.set
                .map((id) => String(id))
                .filter((id) => ddragonItems[id] !== undefined);
            if (ids.length > 0) {
                parsed.push({
                    itemIds: ids,
                    games: Math.round(pickStart.n),
                    pickrate: clamp01(pickStart.n / totalGames),
                    winrate: clamp01(pickStart.wr / 100),
                });
            }
        }
    }

    parsed.sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);

    const primary = parsed[0];
    if (!primary) return [];

    const nonPotionSig = (itemIds: readonly string[]) => {
        const core = itemIds.filter((id) => id !== "2003" && id !== "2055");
        return (core.length > 0 ? core : itemIds).join("_");
    };

    const primarySig = nonPotionSig(primary.itemIds);
    const minSecondaryFloor = Math.min(10, minGamesFloor);

    // Prefer a genuinely distinct 2nd starter path (e.g. Doran's Ring + 2 Pots AND
    // Sapphire Crystal + Refillable) over a potion-count variant of the primary starter.
    const distinctSecondary = parsed.find(
        (entry, index) =>
            index > 0 &&
            nonPotionSig(entry.itemIds) !== primarySig &&
            entry.pickrate >= 0.02 &&
            entry.games >= minSecondaryFloor,
    );
    const fallbackSecondary =
        distinctSecondary ??
        parsed.find(
            (entry, index) =>
                index > 0 &&
                entry.pickrate >= 0.05 &&
                entry.games >= minGamesFloor,
        );

    return fallbackSecondary ? [primary, fallbackSecondary] : [primary];
}

function extractBoots(
    qwik: QwikLolalyticsData,
    ddragonItems: Record<string, RiotItem>,
    totalGames: number,
) {
    const valid: ItemStatEntry[] = [];
    const minBootsGames = Math.min(15, Math.max(5, Math.round(totalGames * 0.015)));

    for (const row of qwik.boots ?? []) {
        const idNum = Number(row[0]);
        if (!Number.isFinite(idNum) || idNum <= 0) continue;
        const itemId = String(Math.trunc(idNum));
        const item = ddragonItems[itemId];
        if (!item || !isBootsItem(item) || (item.gold?.total ?? 0) < MIN_BOOTS_GOLD) {
            continue;
        }

        const wrPct = Number(row[1] ?? 0);
        const prPct = Number(row[2] ?? 0);
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0) continue;

        valid.push({
            itemId,
            games,
            pickrate: clamp01(prPct / 100),
            winrate: clamp01(wrPct / 100),
        });
    }

    valid.sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);

    const selected: ItemStatEntry[] = [];
    for (const entry of valid) {
        if (selected.length === 0 && entry.games >= 5) {
            selected.push(entry);
            continue;
        }
        if (selected.length >= 3) break;
        if (entry.pickrate >= 0.03 && entry.games >= minBootsGames) {
            selected.push(entry);
        }
    }

    return selected;
}

function weightedSlotWinrate(entries: readonly ItemStatEntry[]) {
    let totalGames = 0;
    let totalWins = 0;
    let totalPr = 0;
    for (const e of entries) {
        totalGames += e.games;
        totalWins += e.games * e.winrate;
        totalPr += e.pickrate;
    }
    return {
        avgWr: totalGames > 0 ? totalWins / totalGames : 0.5,
        totalPr,
    };
}

function hasLethalityTag(item: RiotItem | undefined) {
    return Boolean(item?.description && /\bLethality\b/i.test(item.description));
}

function extractCoreBuilds(
    qwik: QwikLolalyticsData,
    slot1: readonly ItemStatEntry[],
    slot2: readonly ItemStatEntry[],
    slot3: readonly ItemStatEntry[],
    ddragonItems: Record<string, RiotItem>,
    extraSupportIds: ReadonlySet<string>,
    totalGames: number,
) {
    const unorderedPairs = new Map<string, AggregatePairStat>();
    const triples = new Map<string, { itemIds: [string, string, string]; games: number; wins: number }>();
    let totalPairGames = 0;
    let directTripleGames = 0;

    for (const row of qwik.builtBootSet3 ?? []) {
        const rawParts = String(row[0] ?? "").split("_").map((s) => s.trim());
        const coreIds: string[] = [];
        const seenInCombo = new Set<string>();

        for (const part of rawParts) {
            if (!part || !isCompletedCoreItem(part, ddragonItems[part], extraSupportIds)) {
                continue;
            }
            const fam = normalizeFamilyId(part);
            if (!seenInCombo.has(fam)) {
                seenInCombo.add(fam);
                coreIds.push(part);
            }
        }

        const wrPct = Number(row[1] ?? 0);
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0 || !Number.isFinite(wrPct)) continue;
        const wins = games * clamp01(wrPct / 100);

        if (coreIds.length >= 2) {
            const pairKey = [coreIds[0]!, coreIds[1]!].sort().join("_");
            const existing = unorderedPairs.get(pairKey) ?? { games: 0, wins: 0 };
            existing.games += games;
            existing.wins += wins;
            unorderedPairs.set(pairKey, existing);
            totalPairGames += games;
        }

        if (coreIds.length === 3 && areCoreItemsCompatible(coreIds, ddragonItems)) {
            const tuple: [string, string, string] = [coreIds[0]!, coreIds[1]!, coreIds[2]!];
            const key = tuple.join("_");
            const existing = triples.get(key) ?? { itemIds: tuple, games: 0, wins: 0 };
            existing.games += games;
            existing.wins += wins;
            triples.set(key, existing);
            directTripleGames += games;
        }
    }

    const candidates: CandidateCorePath[] = [];
    const directCoverage = totalGames > 0 ? directTripleGames / totalGames : 0;

    if (directCoverage >= 0.2 && triples.size >= 2) {
        for (const t of triples.values()) {
            const canonicalKey = [...t.itemIds].map(normalizeFamilyId).sort().join("_");
            candidates.push({
                itemIds: t.itemIds,
                canonicalKey,
                games: t.games,
                rawWeight: t.games / totalGames,
                winrate: t.games > 0 ? clamp01(t.wins / t.games) : 0.5,
            });
        }
    } else if (slot1.length > 0 && slot2.length > 0 && slot3.length > 0) {
        const minSlotItemGames =
            totalGames >= 1000
                ? 50
                : Math.min(40, Math.max(10, Math.round(totalGames * 0.03)));

        const pickTopForSlot = (list: readonly ItemStatEntry[], maxCount: number) => {
            const filtered = list.filter(
                (entry) => entry.pickrate >= 0.015 && entry.games >= Math.min(10, minSlotItemGames),
            );
            const source = filtered.length > 0 ? filtered : list;
            return source.slice(0, maxCount);
        };

        const c1 = pickTopForSlot(slot1, 5);
        const c2 = pickTopForSlot(slot2, 6);
        const c3 = pickTopForSlot(slot3, 8);

        const s1Stats = weightedSlotWinrate(c1);
        const s2Stats = weightedSlotWinrate(c2);
        const s3Stats = weightedSlotWinrate(c3);

        const hasStrongPairEvidence = totalPairGames >= Math.max(40, totalGames * 0.08);
        const minPairGamesRequired = Math.max(8, Math.round(totalGames * 0.005));

        const seenPaths = new Map<string, CandidateCorePath>();

        for (const a of c1) {
            for (const b of c2) {
                if (!areCoreItemsCompatible([a.itemId, b.itemId], ddragonItems)) {
                    continue;
                }

                const pairKey = [a.itemId, b.itemId].sort().join("_");
                const pair = unorderedPairs.get(pairKey);

                if (hasStrongPairEvidence && (!pair || pair.games < minPairGamesRequired)) {
                    continue;
                }

                const pairBasePr = pair
                    ? Math.min(
                          Math.max(a.pickrate, b.pickrate),
                          Math.max(pair.games / totalGames, a.pickrate * b.pickrate),
                      )
                    : a.pickrate * (b.pickrate / Math.max(0.1, s2Stats.totalPr));

                const pairAvgWr =
                    pair && pair.games > 0
                        ? pair.wins / pair.games
                        : (a.winrate + b.winrate) / 2;

                const isPureLethalityPair =
                    hasLethalityTag(ddragonItems[a.itemId]) &&
                    hasLethalityTag(ddragonItems[b.itemId]);

                for (const c of c3) {
                    const itemIds: [string, string, string] = [
                        a.itemId,
                        b.itemId,
                        c.itemId,
                    ];
                    if (!areCoreItemsCompatible(itemIds, ddragonItems)) {
                        continue;
                    }

                    // Keep Lethality 1-2 paths from picking unrelated pure On-Hit AttackSpeed 3rd items
                    // unless explicitly supported by a direct 3-item combination entry.
                    const tripleEntry = triples.get(itemIds.join("_"));
                    if (
                        isPureLethalityPair &&
                        !hasLethalityTag(ddragonItems[c.itemId]) &&
                        ddragonItems[c.itemId]?.tags?.includes("AttackSpeed") &&
                        (!tripleEntry || tripleEntry.games < 20)
                    ) {
                        continue;
                    }

                    const rawWeight = Math.min(
                        pairBasePr,
                        pairBasePr * (c.pickrate / Math.max(0.1, s3Stats.totalPr)),
                    );

                    let estGames = Math.round(
                        Math.min(
                            pair ? pair.games : a.games,
                            b.games,
                            c.games,
                            totalGames * rawWeight,
                        ),
                    );
                    if (
                        tripleEntry &&
                        tripleEntry.games > estGames &&
                        tripleEntry.games >= 20
                    ) {
                        estGames = tripleEntry.games;
                    }

                    const d1 = a.winrate - s1Stats.avgWr;
                    const d2 = b.winrate - s2Stats.avgWr;
                    const d3 = c.winrate - s3Stats.avgWr;
                    let estWr = s3Stats.avgWr + d1 * 0.7 + d2 * 0.8 + d3;

                    if (pair && pair.games >= 50) {
                        estWr = estWr * 0.7 + (pairAvgWr + d3) * 0.3;
                    }
                    if (tripleEntry && tripleEntry.games >= 50) {
                        const empiricalTripleWr = tripleEntry.wins / tripleEntry.games;
                        estWr = estWr * 0.4 + empiricalTripleWr * 0.6;
                    }

                    const minConstituentGames = Math.min(a.games, b.games, c.games);
                    const canonicalKey = itemIds.map(normalizeFamilyId).sort().join("_");

                    const existing = seenPaths.get(canonicalKey);
                    const candidate: CandidateCorePath = {
                        itemIds,
                        canonicalKey,
                        games: Math.min(estGames, minConstituentGames),
                        rawWeight,
                        winrate: clamp01(estWr),
                    };

                    if (!existing || candidate.rawWeight > existing.rawWeight) {
                        seenPaths.set(canonicalKey, candidate);
                    }
                }
            }
        }

        candidates.push(...seenPaths.values());
    }

    if (candidates.length === 0) return [];

    const totalWeight = candidates.reduce((sum, c) => sum + c.rawWeight, 0);
    const minSampleFloor =
        totalGames >= 1000
            ? 50
            : Math.min(50, Math.max(15, Math.round(totalGames * 0.05)));

    const sortedByPick = [...candidates].sort(
        (a, b) => b.rawWeight - a.rawWeight || b.games - a.games,
    );
    const mostPopular = sortedByPick[0]!;
    const mostPopularWr = round4(mostPopular.winrate);

    const qualified = candidates.filter((c) => {
        const relPr = totalWeight > 0 ? c.rawWeight / totalWeight : 0;
        return relPr >= 0.05 && c.games >= minSampleFloor;
    });

    const highestWr = [...qualified]
        .filter(
            (c) =>
                c.canonicalKey !== mostPopular.canonicalKey &&
                round4(c.winrate) > mostPopularWr,
        )
        .sort((a, b) => b.winrate - a.winrate || b.rawWeight - a.rawWeight)[0];

    const altQualifying = sortedByPick.filter((c) => {
        if (c.canonicalKey === mostPopular.canonicalKey) return false;
        if (highestWr && c.canonicalKey === highestWr.canonicalKey) return false;
        const relPr = totalWeight > 0 ? c.rawWeight / totalWeight : 0;
        return relPr >= 0.04 || (c.games >= minSampleFloor && relPr >= 0.025);
    });

    const result: CoreBuildEntry[] = [
        {
            label: "MOST_POPULAR",
            itemIds: mostPopular.itemIds,
            games: Math.max(1, mostPopular.games),
            pickrate: round4(mostPopular.rawWeight),
            winrate: mostPopularWr,
        },
    ];

    if (highestWr) {
        result.push({
            label: "HIGHEST_WR",
            itemIds: highestWr.itemIds,
            games: Math.max(1, highestWr.games),
            pickrate: round4(highestWr.rawWeight),
            winrate: round4(highestWr.winrate),
        });
    }

    for (const alt of altQualifying) {
        if (result.length >= 3) break;
        result.push({
            label: "ALT_POPULAR",
            itemIds: alt.itemIds,
            games: Math.max(1, alt.games),
            pickrate: round4(alt.rawWeight),
            winrate: round4(alt.winrate),
        });
    }

    return result;
}

function extractSituationalItems(
    qwik: QwikLolalyticsData,
    sitA: readonly ItemStatEntry[],
    sitB: readonly ItemStatEntry[],
    primaryCoreItemIds: ReadonlySet<string>,
    ddragonItems: Record<string, RiotItem>,
    extraSupportIds: ReadonlySet<string>,
    totalGames: number,
) {
    const merged = new Map<
        string,
        { games: number; wins: number; pickrate: number }
    >();

    for (const list of [sitA, sitB]) {
        for (const entry of list) {
            const agg = merged.get(entry.itemId) ?? {
                games: 0,
                wins: 0,
                pickrate: 0,
            };
            agg.games += entry.games;
            agg.wins += entry.games * entry.winrate;
            agg.pickrate += entry.pickrate;
            merged.set(entry.itemId, agg);
        }
    }

    const minGames = Math.min(25, Math.max(8, Math.round(totalGames * 0.006)));

    const toEntries = (excludePrimary: boolean) => {
        const list: ItemStatEntry[] = [];
        for (const [itemId, agg] of merged.entries()) {
            if (excludePrimary && primaryCoreItemIds.has(normalizeFamilyId(itemId))) {
                continue;
            }
            if (agg.games < minGames) continue;
            list.push({
                itemId,
                games: agg.games,
                pickrate: round4(clamp01(agg.pickrate)),
                winrate: round4(clamp01(agg.games > 0 ? agg.wins / agg.games : 0.5)),
            });
        }

        list.sort((a, b) => {
            const scoreA = a.pickrate * (0.55 + Math.max(0, a.winrate - 0.45));
            const scoreB = b.pickrate * (0.55 + Math.max(0, b.winrate - 0.45));
            return scoreB - scoreA || b.games - a.games;
        });

        return list.slice(0, 6);
    };

    let selected = toEntries(true);
    if (selected.length < 4 && (qwik.popularItem?.length ?? 0) > 0) {
        const existingIds = new Set(selected.map((e) => e.itemId));
        for (const row of qwik.popularItem ?? []) {
            if (selected.length >= 6) break;
            const idNum = Number(row[0]);
            if (!Number.isFinite(idNum) || idNum <= 0) continue;
            const itemId = String(Math.trunc(idNum));
            if (
                existingIds.has(itemId) ||
                primaryCoreItemIds.has(normalizeFamilyId(itemId))
            ) {
                continue;
            }
            if (!isCompletedCoreItem(itemId, ddragonItems[itemId], extraSupportIds)) {
                continue;
            }
            const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
            if (games < minGames) continue;
            existingIds.add(itemId);
            selected.push({
                itemId,
                games,
                pickrate: round4(clamp01(Number(row[2] ?? 0) / 100)),
                winrate: round4(clamp01(Number(row[1] ?? 50) / 100)),
            });
        }
    }

    if (selected.length === 0) {
        selected = toEntries(false);
    }

    return selected;
}

export function extractRoleItemBuild(
    qwik: QwikLolalyticsData,
    ddragonItems: Record<string, RiotItem>,
    source: "current-patch" | "30-days",
) {
    const totalGames = Math.max(0, Math.round(Number(qwik.header?.n ?? 0)));
    if (totalGames <= 0) return undefined;

    const extraSupportIds = new Set<string>();
    for (const row of qwik.supportItem ?? []) {
        const idNum = Number(row[0]);
        const prPct = Number(row[2] ?? 0);
        if (Number.isFinite(idNum) && idNum > 0 && prPct >= 0.5) {
            extraSupportIds.add(String(Math.trunc(idNum)));
        }
    }

    const s1 = parseSlotItemEntries(qwik.item1, ddragonItems, extraSupportIds);
    const s2 = parseSlotItemEntries(qwik.item2, ddragonItems, extraSupportIds);
    const s3 = parseSlotItemEntries(qwik.item3, ddragonItems, extraSupportIds);
    const s4 = parseSlotItemEntries(qwik.item4, ddragonItems, extraSupportIds);
    const s5 = parseSlotItemEntries(qwik.item5, ddragonItems, extraSupportIds);

    const validPr1 = s1.valid.reduce((sum, e) => sum + e.pickrate, 0);
    const validPr2 = s2.valid.reduce((sum, e) => sum + e.pickrate, 0);
    const shiftSupportSlot =
        s1.questPr >= 0.25 || (validPr1 < 0.15 && validPr2 >= 0.25);

    const core1List = shiftSupportSlot ? s2.valid : s1.valid;
    const core2List = shiftSupportSlot ? s3.valid : s2.valid;
    const core3List = shiftSupportSlot ? s4.valid : s3.valid;
    const sitAList = s4.valid;
    const sitBList = s5.valid;

    const starters = extractStarters(qwik, ddragonItems, totalGames);
    const boots = extractBoots(qwik, ddragonItems, totalGames);
    const coreBuilds = extractCoreBuilds(
        qwik,
        core1List,
        core2List,
        core3List,
        ddragonItems,
        extraSupportIds,
        totalGames,
    );

    const primaryIds = new Set(
        (coreBuilds[0]?.itemIds ?? []).map(normalizeFamilyId),
    );
    const situational = extractSituationalItems(
        qwik,
        sitAList,
        sitBList,
        primaryIds,
        ddragonItems,
        extraSupportIds,
        totalGames,
    );

    return {
        games: totalGames,
        source,
        starters,
        boots,
        coreBuilds,
        situational,
    };
}

export function mergeRoleItemBuilds(
    currentBuilds: Record<string, Partial<Record<string, RoleItemBuildData>>>,
    thirtyDayBuilds: Record<string, Partial<Record<string, RoleItemBuildData>>>,
): ItemBuildsDataset["builds"] {
    const merged: ItemBuildsDataset["builds"] = {};
    const allChampionIds = new Set([
        ...Object.keys(thirtyDayBuilds),
        ...Object.keys(currentBuilds),
    ]);

    for (const champId of allChampionIds) {
        const currentRoles = currentBuilds[champId];
        const thirtyRoles = thirtyDayBuilds[champId];
        const allRoles = new Set([
            ...Object.keys(thirtyRoles ?? {}),
            ...Object.keys(currentRoles ?? {}),
        ]);

        const champMerged: Partial<Record<string, RoleItemBuildData>> = {};

        for (const roleKey of allRoles) {
            const current = currentRoles?.[roleKey];
            const thirty = thirtyRoles?.[roleKey];

            if (
                current &&
                current.games >= CURRENT_PATCH_MIN_ROLE_GAMES &&
                current.coreBuilds.length > 0
            ) {
                champMerged[roleKey] = current;
            } else if (
                thirty &&
                thirty.games >= FALLBACK_MIN_ROLE_GAMES &&
                thirty.coreBuilds.length > 0
            ) {
                champMerged[roleKey] = thirty;
            } else if (
                current &&
                current.games >= FALLBACK_MIN_ROLE_GAMES &&
                current.coreBuilds.length > 0
            ) {
                champMerged[roleKey] = current;
            }
        }

        if (Object.keys(champMerged).length > 0) {
            merged[champId] = champMerged;
        }
    }

    return merged;
}

export function buildItemBuildsDataset({
    ddragonVersion,
    currentBuilds,
    thirtyDayBuilds,
    updatedAt = new Date().toISOString(),
}: {
    ddragonVersion: string;
    currentBuilds: Record<string, Partial<Record<string, RoleItemBuildData>>>;
    thirtyDayBuilds: Record<string, Partial<Record<string, RoleItemBuildData>>>;
    updatedAt?: string;
}): ItemBuildsDataset {
    return {
        updatedAt,
        ddragonVersion,
        builds: mergeRoleItemBuilds(currentBuilds, thirtyDayBuilds),
    };
}

export function assertValidItemBuildsDataset(data: ItemBuildsDataset) {
    const champCount = Object.keys(data.builds).length;
    if (!data.ddragonVersion || champCount < 120) {
        throw new Error(
            `item-builds sanity check failed: version="${data.ddragonVersion}", champions=${champCount} (expected >= 120)`,
        );
    }
}

export async function storeItemBuilds(
    data: ItemBuildsDataset,
    { outputDir }: { outputDir?: string },
) {
    assertValidItemBuildsDataset(data);

    const serializedBody = JSON.stringify(data);
    const byteLength = Buffer.byteLength(serializedBody, "utf8");

    if (outputDir) {
        const versionDir = join(outputDir, `v${DATASET_VERSION}`);
        mkdirSync(versionDir, { recursive: true });
        const filePath = join(versionDir, "item-builds.json");
        writeFileSync(filePath, serializedBody, "utf8");
        if (!existsSync(filePath) || statSync(filePath).size === 0) {
            throw new Error(
                `Failed to write item-builds file at ${filePath}`,
            );
        }
        console.log(
            `Wrote item-builds ${filePath} of size ${bytesToHumanReadable(byteLength)}`,
        );
        return filePath;
    }

    const params = {
        Bucket: process.env.S3_BUCKET || "draftgap",
        Key: `datasets/v${DATASET_VERSION}/item-builds.json`,
        Body: serializedBody,
        ContentType: "application/json",
    } satisfies PutObjectCommandInput;
    await getS3Client().send(new PutObjectCommand(params));

    console.log(
        `Stored item-builds ${params.Bucket}/${params.Key} of size ${bytesToHumanReadable(byteLength)}`,
    );
}
