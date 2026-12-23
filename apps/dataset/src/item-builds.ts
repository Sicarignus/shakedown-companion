import { PutObjectCommand, type PutObjectCommandInput } from "@aws-sdk/client-s3";
import {
    getItemExclusionGroups,
    LOW_SAMPLE_PATCH_GAMES_THRESHOLD,
    normalizeFamilyId,
} from "@shakedown/core/src/builds/itemBuilds";
import {
    doesSkillSequenceMatchMaxOrder,
    type SkillSlot,
} from "@shakedown/core/src/builds/skillOrder";
import type {
    CoreBuildEntry,
    ItemBuildsDataset,
    ItemStatEntry,
    RoleBuildSnapshot,
    RoleItemBuildData,
    RunePageEntry,
    SkillMaxOrderEntry,
    StarterBuildEntry,
    SummonerPairEntry,
} from "@shakedown/core/src/builds/types";
import { DATASET_VERSION } from "@shakedown/core/src/models/dataset/Dataset";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LolalyticsBuildItemSetResponse } from "./lolalytics/build-itemset";
import type { QwikLolalyticsData } from "./lolalytics/qwik";
import type { RiotItem, RiotRunePath, RiotSummonerSpell } from "./riot";
import { getS3Client } from "./storage/client";
import { bytesToHumanReadable } from "./utils";

export const STABILIZE_MIN_PATCH_GAMES = LOW_SAMPLE_PATCH_GAMES_THRESHOLD;
const MIN_PATCH_SNAPSHOT_GAMES = 15;
const FALLBACK_MIN_ROLE_GAMES = 30;
const MIN_CORE_ITEM_GOLD = 1500;
const MIN_BOOTS_GOLD = 500;
const MAX_CORE_BUILDS = 5;
const MAX_RUNE_PAGES = 4;
const MAX_SUMMONER_PAIRS = 3;
const MAX_STARTERS = 3;
const MAX_BOOTS = 3;
const MAX_SUPPORT_UPGRADES = 3;
const MAX_SITUATIONAL_ITEMS = 12;
const MAX_SKILL_MAX_ORDERS = 3;
const BAYESIAN_PRIOR_GAMES = 60;
const BAYESIAN_PRIOR_WR = 0.5;
const MEJAIS_ITEM_ID = "3041";

const SHARD_ROW_OFFENSE = new Set([5008, 5005, 5007]);
const SHARD_ROW_FLEX = new Set([5008, 5010, 5001]);
const SHARD_ROW_DEFENSE = new Set([5011, 5013, 5001]);
const DEFAULT_SHARDS: [number, number, number] = [5008, 5008, 5001];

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

const SKILL_DIGIT_TO_SLOT: Record<string, SkillSlot> = {
    "1": "Q",
    "2": "W",
    "3": "E",
    "4": "R",
};

type AggregatePairStat = {
    games: number;
    wins: number;
};

type CandidateCorePath = {
    itemIds: [string, string, string];
    pathKey: string;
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

export type ItemMapId = "11" | "12";

export type BuildExtractionOptions = {
    mapId?: ItemMapId;
    includeSupportUpgrades?: boolean;
    allowSupportSlotShift?: boolean;
    allowedSpellModes?: readonly string[];
};

export const ARAM_BUILD_EXTRACTION_OPTIONS: Required<BuildExtractionOptions> = {
    mapId: "12",
    includeSupportUpgrades: false,
    allowSupportSlotShift: false,
    allowedSpellModes: ["CLASSIC", "ARAM"],
};

export function isItemAvailableOnMap(
    item: RiotItem | undefined,
    mapId: ItemMapId = "11",
) {
    if (!item) return false;
    if (!item.maps) return true;
    if (mapId === "11") {
        return item.maps["11"] !== false;
    }
    return item.maps["12"] === true;
}

export function isBootsItem(item: RiotItem | undefined) {
    return Boolean(item?.tags?.includes("Boots"));
}

export function isCompletedCoreItem(
    itemId: string,
    item: RiotItem | undefined,
    extraSupportIds?: ReadonlySet<string>,
    mapId: ItemMapId = "11",
) {
    if (!item) return false;
    if (isBootsItem(item)) return false;
    if (isSupportQuestItem(itemId, item, extraSupportIds)) return false;
    if (!isItemAvailableOnMap(item, mapId)) return false;
    return (item.gold?.total ?? 0) >= MIN_CORE_ITEM_GOLD;
}

function getExclusiveGroups(itemId: string, item: RiotItem | undefined) {
    const groups = getItemExclusionGroups(itemId);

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
    mapId: ItemMapId = "11",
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

        if (!isCompletedCoreItem(itemId, item, extraSupportIds, mapId)) continue;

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

function nonPotionStarterSig(itemIds: readonly string[]) {
    const core = itemIds.filter((id) => id !== "2003" && id !== "2055");
    return (core.length > 0 ? core : itemIds).join("_");
}

function extractStarters(
    qwik: QwikLolalyticsData,
    ddragonItems: Record<string, RiotItem>,
    totalGames: number,
    mapId: ItemMapId = "11",
) {
    const parsedBySig = new Map<string, StarterBuildEntry>();

    for (const row of qwik.startSet ?? []) {
        const rawIds = String(row[0] ?? "")
            .split("_")
            .map((part) => part.trim())
            .filter(
                (part) =>
                    part.length > 0 &&
                    isItemAvailableOnMap(ddragonItems[part], mapId),
            );
        if (rawIds.length === 0) continue;

        const wrPct = Number(row[1] ?? 0);
        const prPct = Number(row[2] ?? 0);
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0 || !Number.isFinite(prPct)) continue;

        const entry: StarterBuildEntry = {
            itemIds: rawIds,
            games,
            pickrate: round4(clamp01(prPct / 100)),
            winrate: round4(clamp01(wrPct / 100)),
        };

        const sig = nonPotionStarterSig(rawIds);
        const existing = parsedBySig.get(sig);
        if (
            !existing ||
            entry.pickrate > existing.pickrate ||
            (entry.pickrate === existing.pickrate && entry.games > existing.games)
        ) {
            parsedBySig.set(sig, entry);
        }
    }

    const parsed = Array.from(parsedBySig.values());
    if (parsed.length === 0) {
        const pickStart = qwik.summary?.pick?.items?.start;
        if (pickStart?.set?.length && pickStart.n > 0) {
            const ids = pickStart.set
                .map((id) => String(id))
                .filter((id) => isItemAvailableOnMap(ddragonItems[id], mapId));
            if (ids.length > 0) {
                parsed.push({
                    itemIds: ids,
                    games: Math.round(pickStart.n),
                    pickrate: round4(clamp01(pickStart.n / totalGames)),
                    winrate: round4(clamp01(pickStart.wr / 100)),
                });
            }
        }
    }

    parsed.sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);

    const primary = parsed[0];
    if (!primary) return [];

    const isSmallRole = totalGames < 400;
    const minExtraPr = isSmallRole ? 0.04 : 0.03;
    const minExtraGames = isSmallRole ? 10 : 20;

    const selected: StarterBuildEntry[] = [primary];
    for (let i = 1; i < parsed.length && selected.length < MAX_STARTERS; i++) {
        const candidate = parsed[i]!;
        if (candidate.pickrate >= minExtraPr && candidate.games >= minExtraGames) {
            selected.push(candidate);
        }
    }

    return selected;
}

function extractBoots(
    qwik: QwikLolalyticsData,
    ddragonItems: Record<string, RiotItem>,
    totalGames: number,
    mapId: ItemMapId = "11",
) {
    const valid: ItemStatEntry[] = [];
    const isSmallRole = totalGames < 400;
    const minExtraPr = isSmallRole ? 0.04 : 0.03;
    const minExtraGames = isSmallRole ? 10 : 20;

    for (const row of qwik.boots ?? []) {
        const idNum = Number(row[0]);
        if (!Number.isFinite(idNum) || idNum <= 0) continue;
        const itemId = String(Math.trunc(idNum));
        const item = ddragonItems[itemId];
        if (
            !item ||
            !isBootsItem(item) ||
            !isItemAvailableOnMap(item, mapId) ||
            (item.gold?.total ?? 0) < MIN_BOOTS_GOLD
        ) {
            continue;
        }

        const wrPct = Number(row[1] ?? 0);
        const prPct = Number(row[2] ?? 0);
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0) continue;

        valid.push({
            itemId,
            games,
            pickrate: round4(clamp01(prPct / 100)),
            winrate: round4(clamp01(wrPct / 100)),
        });
    }

    valid.sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);

    const selected: ItemStatEntry[] = [];
    for (const entry of valid) {
        if (selected.length === 0) {
            if (entry.games >= 5) {
                selected.push(entry);
            }
            continue;
        }
        if (selected.length >= MAX_BOOTS) break;
        if (entry.pickrate >= minExtraPr && entry.games >= minExtraGames) {
            selected.push(entry);
        }
    }

    return selected;
}

export function extractSupportUpgrades(
    qwik: QwikLolalyticsData,
    ddragonItems: Record<string, RiotItem>,
    totalGames: number,
) {
    const valid: ItemStatEntry[] = [];
    const seen = new Set<string>();

    for (const row of qwik.supportItem ?? []) {
        const idNum = Number(row[0]);
        if (!Number.isFinite(idNum) || idNum <= 0) continue;
        const itemId = String(Math.trunc(idNum));
        if (itemId === "3865" || itemId === "3866" || itemId === "3867") continue;
        if (!ddragonItems[itemId] || seen.has(itemId)) continue;

        const wrPct = Number(row[1] ?? 0);
        const prPct = Number(row[2] ?? 0);
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0 || !Number.isFinite(prPct)) continue;

        seen.add(itemId);
        valid.push({
            itemId,
            games,
            pickrate: round4(clamp01(prPct / 100)),
            winrate: round4(clamp01(wrPct / 100)),
        });
    }

    valid.sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);
    const primary = valid[0];
    const isSmallRole = totalGames < 400;
    const minPrimaryGames = isSmallRole ? 10 : 15;
    if (!primary || primary.pickrate < 0.05 || primary.games < minPrimaryGames) {
        return [] as ItemStatEntry[];
    }

    const minExtraPr = isSmallRole ? 0.05 : 0.04;
    const minExtraGames = isSmallRole ? 10 : 20;
    const selected: ItemStatEntry[] = [primary];

    for (let i = 1; i < valid.length && selected.length < MAX_SUPPORT_UPGRADES; i++) {
        const entry = valid[i]!;
        if (entry.pickrate >= minExtraPr && entry.games >= minExtraGames) {
            selected.push(entry);
        }
    }

    return selected;
}

function parseSkillSequence(
    rawCode: string | number | undefined,
    length: number,
) {
    const str = String(rawCode ?? "").trim();
    if (str.length < length) return undefined;
    const slots: SkillSlot[] = [];
    for (let i = 0; i < length; i++) {
        const mapped = SKILL_DIGIT_TO_SLOT[str[i]!];
        if (!mapped) return undefined;
        slots.push(mapped);
    }
    return slots;
}

function sortSkillRowsBySample(rows: Array<Array<number | string>>) {
    return [...rows].sort((a, b) => {
        const gamesDiff = Number(b[3] ?? 0) - Number(a[3] ?? 0);
        if (gamesDiff !== 0) return gamesDiff;
        return Number(b[2] ?? 0) - Number(a[2] ?? 0);
    });
}

function findBestSkillSequenceInRows(
    rows: Array<Array<number | string>> | undefined,
    length: number,
    preferredOrder?: readonly string[],
): SkillSlot[] | undefined {
    if (!Array.isArray(rows) || rows.length === 0) return undefined;
    const sorted = sortSkillRowsBySample(rows);

    if (!preferredOrder || preferredOrder.length === 0) {
        for (const row of sorted) {
            const parsed = parseSkillSequence(row[0], length);
            if (parsed) return parsed;
        }
        return undefined;
    }

    let firstOnlyMatch: SkillSlot[] | undefined;
    for (const row of sorted) {
        const parsed = parseSkillSequence(row[0], length);
        if (!parsed) continue;
        if (doesSkillSequenceMatchMaxOrder(parsed, preferredOrder, "full")) {
            return parsed;
        }
        if (
            !firstOnlyMatch &&
            doesSkillSequenceMatchMaxOrder(parsed, preferredOrder, "first")
        ) {
            firstOnlyMatch = parsed;
        }
    }

    return firstOnlyMatch;
}

export function extractEarlySkillOrder(
    qwik: QwikLolalyticsData,
    preferredOrder?: readonly string[],
) {
    const from15 = findBestSkillSequenceInRows(qwik.skill15, 11, preferredOrder);
    if (from15) return from15;

    const fallbackId = qwik.summary?.pick?.skillorder?.id;
    if (fallbackId !== undefined) {
        const parsed11 = parseSkillSequence(fallbackId, 11);
        if (
            parsed11 &&
            (!preferredOrder?.length ||
                doesSkillSequenceMatchMaxOrder(parsed11, preferredOrder, "first"))
        ) {
            return parsed11;
        }
    }

    const from10 = findBestSkillSequenceInRows(qwik.skill10, 10, preferredOrder);
    if (from10) return from10;

    const from6 = findBestSkillSequenceInRows(qwik.skill6, 6, preferredOrder);
    if (from6) return from6;

    if (fallbackId !== undefined) {
        const parsed6 = parseSkillSequence(fallbackId, 6);
        if (
            parsed6 &&
            (!preferredOrder?.length ||
                doesSkillSequenceMatchMaxOrder(parsed6, preferredOrder, "first"))
        ) {
            return parsed6;
        }
    }

    return undefined;
}

function parseSkillMaxOrderTokens(rawOrder: unknown) {
    const str = String(rawOrder ?? "").trim().toUpperCase();
    if (!str) return undefined;
    const order: SkillSlot[] = [];
    for (const ch of str) {
        if (
            (ch === "Q" || ch === "W" || ch === "E" || ch === "R") &&
            !order.includes(ch)
        ) {
            order.push(ch);
        }
    }
    return order.length >= 2 ? order.slice(0, 3) : undefined;
}

export function extractSkillMaxOrders(
    qwik: QwikLolalyticsData,
): SkillMaxOrderEntry[] {
    const byKey = new Map<
        string,
        { order: SkillSlot[]; games: number; wins: number; prPct: number }
    >();

    const addRow = (
        rawOrder: unknown,
        wrPctRaw: number,
        prPctRaw: number,
        gamesRaw: number,
    ) => {
        const order = parseSkillMaxOrderTokens(rawOrder);
        if (!order) return;
        const games = Math.max(0, Math.round(Number(gamesRaw ?? 0)));
        if (!Number.isFinite(games) || games <= 0) return;
        const wr = clamp01(Number(wrPctRaw ?? 0) / 100);
        const prPct = Math.max(0, Number(prPctRaw ?? 0));
        const key = order.join(">");
        const existing = byKey.get(key);
        if (existing) {
            existing.games += games;
            existing.wins += games * wr;
            existing.prPct = Math.max(existing.prPct, prPct);
        } else {
            byKey.set(key, {
                order,
                games,
                wins: games * wr,
                prPct,
            });
        }
    };

    if (Array.isArray(qwik.skillOrder)) {
        for (const row of qwik.skillOrder) {
            addRow(
                row[0],
                Number(row[1] ?? 0),
                Number(row[2] ?? 0),
                Number(row[3] ?? 0),
            );
        }
    }

    if (byKey.size === 0) {
        const summaryPick = qwik.summary?.pick?.skillpriority;
        if (summaryPick) {
            addRow(summaryPick.id, summaryPick.wr, 100, summaryPick.n);
        }
        const summaryWin = qwik.summary?.win?.skillpriority;
        if (summaryWin) {
            addRow(summaryWin.id, summaryWin.wr, 0, summaryWin.n);
        }
    }

    if (byKey.size === 0) return [];

    const totalGames = Array.from(byKey.values()).reduce(
        (sum, entry) => sum + entry.games,
        0,
    );

    const entries: SkillMaxOrderEntry[] = Array.from(byKey.values()).map(
        (entry) => ({
            order: entry.order,
            games: entry.games,
            pickrate: round4(
                totalGames > 0
                    ? clamp01(entry.games / totalGames)
                    : clamp01(entry.prPct / 100),
            ),
            winrate: round4(
                entry.games > 0 ? clamp01(entry.wins / entry.games) : 0,
            ),
        }),
    );

    entries.sort(
        (a, b) =>
            b.games - a.games ||
            b.pickrate - a.pickrate ||
            b.winrate - a.winrate,
    );

    return entries.slice(0, MAX_SKILL_MAX_ORDERS).map((entry) => {
        const matchedEarly = extractEarlySkillOrder(qwik, entry.order);
        return matchedEarly
            ? { ...entry, earlySkillOrder: matchedEarly }
            : entry;
    });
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

function computeBayesianScore(games: number, winrate: number) {
    const wins = games * clamp01(winrate);
    return (wins + BAYESIAN_PRIOR_GAMES * BAYESIAN_PRIOR_WR) / (games + BAYESIAN_PRIOR_GAMES);
}

function resolveCoreItemId(
    rawId: string,
    ddragonItems: Record<string, RiotItem>,
) {
    let candidate = rawId.trim();
    const item = ddragonItems[candidate];
    if (
        item &&
        (item.requiredAlly === "Ornn" ||
            (/^\d+$/.test(candidate) &&
                Number(candidate) >= 7000 &&
                Number(candidate) < 7050)) &&
        item.from?.length === 1
    ) {
        const baseId = item.from[0];
        if (baseId && ddragonItems[baseId]) {
            candidate = baseId;
        }
    }
    return normalizeFamilyId(candidate);
}

function extractEmpiricalCoreCandidates(
    buildItemSet: LolalyticsBuildItemSetResponse | undefined,
    ddragonItems: Record<string, RiotItem>,
    extraSupportIds: ReadonlySet<string>,
    mapId: ItemMapId = "11",
) {
    const itemSets = buildItemSet?.itemSets;
    if (!itemSets) {
        return {
            candidates: [] as CandidateCorePath[],
            totalAggregatedGames: 0,
        };
    }

    const triples = new Map<
        string,
        { itemIds: [string, string, string]; games: number; wins: number }
    >();

    for (const setKey of ["itemSet3", "itemSet4", "itemSet5"]) {
        for (const row of itemSets[setKey] ?? []) {
            const rawCombo = row[0];
            const games = Math.max(0, Math.round(Number(row[1] ?? 0)));
            const wins = Math.max(0, Number(row[2] ?? 0));
            if (games <= 0 || !Number.isFinite(games) || !Number.isFinite(wins)) {
                continue;
            }

            const rawParts = String(rawCombo ?? "")
                .split("_")
                .map((s) => s.trim())
                .filter(Boolean);
            if (rawParts.some((part) => part === MEJAIS_ITEM_ID)) {
                continue;
            }

            const cleanLegendaries: string[] = [];
            const seenInCombo = new Set<string>();
            let invalidCombo = false;

            for (const part of rawParts) {
                if (isSupportQuestItem(part, ddragonItems[part], extraSupportIds)) {
                    continue;
                }
                const normalized = resolveCoreItemId(part, ddragonItems);
                if (normalized === MEJAIS_ITEM_ID) {
                    invalidCombo = true;
                    break;
                }
                if (
                    isSupportQuestItem(
                        normalized,
                        ddragonItems[normalized],
                        extraSupportIds,
                    )
                ) {
                    continue;
                }
                if (
                    !isCompletedCoreItem(
                        normalized,
                        ddragonItems[normalized],
                        extraSupportIds,
                        mapId,
                    )
                ) {
                    continue;
                }
                if (!seenInCombo.has(normalized)) {
                    seenInCombo.add(normalized);
                    cleanLegendaries.push(normalized);
                }
            }

            if (invalidCombo || cleanLegendaries.length < 3) {
                continue;
            }
            if (!areCoreItemsCompatible(cleanLegendaries, ddragonItems)) {
                continue;
            }

            const tuple: [string, string, string] = [
                cleanLegendaries[0]!,
                cleanLegendaries[1]!,
                cleanLegendaries[2]!,
            ];
            const pathKey = tuple.join("_");
            const existing = triples.get(pathKey) ?? {
                itemIds: tuple,
                games: 0,
                wins: 0,
            };
            existing.games += games;
            existing.wins += wins;
            triples.set(pathKey, existing);
        }
    }

    let totalAggregatedGames = 0;
    for (const entry of triples.values()) {
        totalAggregatedGames += entry.games;
    }

    if (totalAggregatedGames <= 0) {
        return {
            candidates: [] as CandidateCorePath[],
            totalAggregatedGames: 0,
        };
    }

    const candidates: CandidateCorePath[] = [];
    for (const [pathKey, entry] of triples.entries()) {
        candidates.push({
            itemIds: entry.itemIds,
            pathKey,
            games: entry.games,
            rawWeight: entry.games / totalAggregatedGames,
            winrate: clamp01(entry.wins / entry.games),
        });
    }

    return { candidates, totalAggregatedGames };
}

function extractCoreBuilds(
    qwik: QwikLolalyticsData,
    slot1: readonly ItemStatEntry[],
    slot2: readonly ItemStatEntry[],
    slot3: readonly ItemStatEntry[],
    ddragonItems: Record<string, RiotItem>,
    extraSupportIds: ReadonlySet<string>,
    totalGames: number,
    buildItemSet?: LolalyticsBuildItemSetResponse,
    mapId: ItemMapId = "11",
) {
    const isSmallRole = totalGames < 500;
    const minPathGames = isSmallRole ? 15 : 25;

    const empirical = extractEmpiricalCoreCandidates(
        buildItemSet,
        ddragonItems,
        extraSupportIds,
        mapId,
    );
    const hasViableEmpirical = empirical.candidates.some(
        (c) => c.games >= minPathGames,
    );

    const candidates: CandidateCorePath[] = hasViableEmpirical
        ? [...empirical.candidates]
        : [];

    if (!hasViableEmpirical) {
        const orderedPairs = new Map<string, AggregatePairStat>();
        const unorderedPairs = new Map<string, AggregatePairStat>();
        const triples = new Map<
            string,
            { itemIds: [string, string, string]; games: number; wins: number }
        >();
        let totalOrderedPairGames = 0;
        let totalUnorderedPairGames = 0;
        let directTripleGames = 0;

        for (const row of qwik.builtBootSet3 ?? []) {
            const rawParts = String(row[0] ?? "")
                .split("_")
                .map((s) => s.trim())
                .filter(Boolean);
            if (rawParts.includes(MEJAIS_ITEM_ID)) continue;

            const coreIds: string[] = [];
            const seenInCombo = new Set<string>();

            for (const part of rawParts) {
                const normalized = resolveCoreItemId(part, ddragonItems);
                if (
                    normalized === MEJAIS_ITEM_ID ||
                    !isCompletedCoreItem(
                        normalized,
                        ddragonItems[normalized],
                        extraSupportIds,
                        mapId,
                    )
                ) {
                    continue;
                }
                if (!seenInCombo.has(normalized)) {
                    seenInCombo.add(normalized);
                    coreIds.push(normalized);
                }
            }

            const wrPct = Number(row[1] ?? 0);
            const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
            if (games <= 0 || !Number.isFinite(wrPct)) continue;
            const wins = games * clamp01(wrPct / 100);

            if (coreIds.length >= 2) {
                const orderedKey = `${coreIds[0]!}_${coreIds[1]!}`;
                const ordExisting = orderedPairs.get(orderedKey) ?? {
                    games: 0,
                    wins: 0,
                };
                ordExisting.games += games;
                ordExisting.wins += wins;
                orderedPairs.set(orderedKey, ordExisting);
                totalOrderedPairGames += games;

                const unorderedKey = [coreIds[0]!, coreIds[1]!].sort().join("_");
                const unordExisting = unorderedPairs.get(unorderedKey) ?? {
                    games: 0,
                    wins: 0,
                };
                unordExisting.games += games;
                unordExisting.wins += wins;
                unorderedPairs.set(unorderedKey, unordExisting);
                totalUnorderedPairGames += games;
            }

            if (coreIds.length === 3 && areCoreItemsCompatible(coreIds, ddragonItems)) {
                const tuple: [string, string, string] = [
                    coreIds[0]!,
                    coreIds[1]!,
                    coreIds[2]!,
                ];
                const pathKey = tuple.join("_");
                const existing = triples.get(pathKey) ?? {
                    itemIds: tuple,
                    games: 0,
                    wins: 0,
                };
                existing.games += games;
                existing.wins += wins;
                triples.set(pathKey, existing);
                directTripleGames += games;
            }
        }

        const coreSlot1 = slot1.filter((e) => e.itemId !== MEJAIS_ITEM_ID);
        const coreSlot2 = slot2.filter((e) => e.itemId !== MEJAIS_ITEM_ID);
        const coreSlot3 = slot3.filter((e) => e.itemId !== MEJAIS_ITEM_ID);
        const directCoverage = totalGames > 0 ? directTripleGames / totalGames : 0;

        if (directCoverage >= 0.2 && triples.size >= 2) {
            for (const t of triples.values()) {
                candidates.push({
                    itemIds: t.itemIds,
                    pathKey: t.itemIds.join("_"),
                    games: t.games,
                    rawWeight: t.games / totalGames,
                    winrate: t.games > 0 ? clamp01(t.wins / t.games) : 0.5,
                });
            }
        } else if (
            coreSlot1.length > 0 &&
            coreSlot2.length > 0 &&
            coreSlot3.length > 0
        ) {
            const minSlotItemGames =
                totalGames >= 1000
                    ? 50
                    : Math.min(40, Math.max(10, Math.round(totalGames * 0.03)));

            const pickTopForSlot = (
                list: readonly ItemStatEntry[],
                maxCount: number,
            ) => {
                const filtered = list.filter(
                    (entry) =>
                        entry.pickrate >= 0.015 &&
                        entry.games >= Math.min(10, minSlotItemGames),
                );
                const source = filtered.length > 0 ? filtered : list;
                return source.slice(0, maxCount);
            };

            const c1 = pickTopForSlot(coreSlot1, 6);
            const c2 = pickTopForSlot(coreSlot2, 8);
            const c3 = pickTopForSlot(coreSlot3, 12);

            const s1Stats = weightedSlotWinrate(c1);
            const s2Stats = weightedSlotWinrate(c2);
            const s3Stats = weightedSlotWinrate(c3);

            const minStrongTotal = Math.max(40, totalGames * 0.08);
            const useOrderedPairs = totalOrderedPairGames >= minStrongTotal;
            const hasStrongPairEvidence =
                useOrderedPairs || totalUnorderedPairGames >= minStrongTotal;
            const minPairGamesRequired = Math.min(
                8,
                Math.max(3, Math.round(totalGames * 0.004)),
            );

            const seenPaths = new Map<string, CandidateCorePath>();

            for (const a of c1) {
                for (const b of c2) {
                    if (!areCoreItemsCompatible([a.itemId, b.itemId], ddragonItems)) {
                        continue;
                    }

                    const orderedKey = `${a.itemId}_${b.itemId}`;
                    const unorderedKey = [a.itemId, b.itemId].sort().join("_");
                    const pair = useOrderedPairs
                        ? orderedPairs.get(orderedKey)
                        : (orderedPairs.get(orderedKey) ??
                          unorderedPairs.get(unorderedKey));

                    if (
                        hasStrongPairEvidence &&
                        (!pair || pair.games < minPairGamesRequired)
                    ) {
                        continue;
                    }

                    const pairBasePr = pair
                        ? hasStrongPairEvidence
                            ? Math.min(
                                  Math.max(a.pickrate, b.pickrate),
                                  pair.games / totalGames,
                              )
                            : Math.min(
                                  Math.max(a.pickrate, b.pickrate),
                                  Math.max(
                                      pair.games / totalGames,
                                      a.pickrate * b.pickrate,
                                  ),
                              )
                        : a.pickrate *
                          (b.pickrate / Math.max(0.1, s2Stats.totalPr));

                    const pairAvgWr =
                        pair && pair.games > 0
                            ? pair.wins / pair.games
                            : (a.winrate + b.winrate) / 2;

                    const eligibleThirds: Array<{
                        c: ItemStatEntry;
                        itemIds: [string, string, string];
                        tripleEntry:
                            | {
                                  itemIds: [string, string, string];
                                  games: number;
                                  wins: number;
                              }
                            | undefined;
                    }> = [];

                    for (const c of c3) {
                        const itemIds: [string, string, string] = [
                            a.itemId,
                            b.itemId,
                            c.itemId,
                        ];
                        if (!areCoreItemsCompatible(itemIds, ddragonItems)) {
                            continue;
                        }

                        const pathKey = itemIds.map(normalizeFamilyId).join("_");
                        const tripleEntry = triples.get(pathKey);
                        eligibleThirds.push({ c, itemIds, tripleEntry });
                    }

                    const compatibleS3Pr = eligibleThirds.reduce(
                        (sum, entry) => sum + entry.c.pickrate,
                        0,
                    );
                    const s3Denom = Math.max(
                        0.04,
                        compatibleS3Pr,
                        s3Stats.totalPr * 0.5,
                    );

                    for (const { c, itemIds, tripleEntry } of eligibleThirds) {
                        const cConditionalShare = Math.min(
                            0.65,
                            c.pickrate / s3Denom,
                        );
                        const rawWeight = Math.min(
                            pairBasePr,
                            pairBasePr * cConditionalShare,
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
                            const empiricalTripleWr =
                                tripleEntry.wins / tripleEntry.games;
                            estWr = estWr * 0.4 + empiricalTripleWr * 0.6;
                        }

                        const minConstituentGames = Math.min(
                            a.games,
                            b.games,
                            c.games,
                        );
                        const pathKey = itemIds.map(normalizeFamilyId).join("_");

                        const existing = seenPaths.get(pathKey);
                        const candidate: CandidateCorePath = {
                            itemIds,
                            pathKey,
                            games: Math.min(estGames, minConstituentGames),
                            rawWeight,
                            winrate: clamp01(estWr),
                        };

                        if (!existing || candidate.rawWeight > existing.rawWeight) {
                            seenPaths.set(pathKey, candidate);
                        }
                    }
                }
            }

            candidates.push(...seenPaths.values());
        }
    }

    if (candidates.length === 0) return [];

    const sortedByPick = [...candidates].sort(
        (a, b) => b.rawWeight - a.rawWeight || b.games - a.games,
    );
    const mostPopular = sortedByPick[0]!;
    const mostPopularWr = round4(mostPopular.winrate);

    const totalCoreGames = hasViableEmpirical
        ? empirical.totalAggregatedGames
        : totalGames;
    const minHighestWrGames =
        totalCoreGames < 500 ? 15 : totalCoreGames < 1000 ? 20 : 30;
    const minAltStyleGames =
        totalCoreGames < 500 ? 15 : totalCoreGames < 1000 ? 25 : 40;

    const clearsSameFirstFloor = (c: CandidateCorePath) =>
        c.games >= minPathGames &&
        (c.rawWeight >= 0.02 || c.games >= 0.15 * mostPopular.games);

    const clearsAltStyleFloor = (c: CandidateCorePath) =>
        c.games >= minAltStyleGames &&
        (c.rawWeight >= 0.008 || c.games >= 0.1 * mostPopular.games);

    const highestWr = candidates
        .filter(
            (c) =>
                c.pathKey !== mostPopular.pathKey &&
                c.games >= minHighestWrGames &&
                (c.rawWeight >= 0.01 || c.games >= 300) &&
                round4(c.winrate) > mostPopularWr,
        )
        .sort((a, b) => {
            const scoreDiff =
                computeBayesianScore(b.games, b.winrate) -
                computeBayesianScore(a.games, a.winrate);
            if (scoreDiff !== 0) return scoreDiff;
            return b.winrate - a.winrate || b.rawWeight - a.rawWeight;
        })[0];

    const usedKeys = new Set<string>([mostPopular.pathKey]);
    const usedFirstItems = new Set<string>([
        normalizeFamilyId(mostPopular.itemIds[0]),
    ]);
    const primaryFirstFam = normalizeFamilyId(mostPopular.itemIds[0]);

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
        usedKeys.add(highestWr.pathKey);
        usedFirstItems.add(normalizeFamilyId(highestWr.itemIds[0]));
        result.push({
            label: "HIGHEST_WR",
            itemIds: highestWr.itemIds,
            games: Math.max(1, highestWr.games),
            pickrate: round4(highestWr.rawWeight),
            winrate: round4(highestWr.winrate),
        });
    }

    // Reserve slots for genuine alternative 1st-item archetypes without capping ALT_STYLE count
    for (const candidate of sortedByPick) {
        if (result.length >= MAX_CORE_BUILDS) break;
        if (usedKeys.has(candidate.pathKey)) continue;
        const firstFam = normalizeFamilyId(candidate.itemIds[0]);
        if (usedFirstItems.has(firstFam)) continue;
        if (!clearsAltStyleFloor(candidate)) continue;

        usedKeys.add(candidate.pathKey);
        usedFirstItems.add(firstFam);
        result.push({
            label: "ALT_STYLE",
            itemIds: candidate.itemIds,
            games: Math.max(1, candidate.games),
            pickrate: round4(candidate.rawWeight),
            winrate: round4(candidate.winrate),
        });
    }

    const hasDistinctFirstItem = result.some(
        (entry) => normalizeFamilyId(entry.itemIds[0]) !== primaryFirstFam,
    );
    const maxSameFirstRows = hasDistinctFirstItem ? 3 : MAX_CORE_BUILDS;
    let sameFirstRows = result.filter(
        (entry) => normalizeFamilyId(entry.itemIds[0]) === primaryFirstFam,
    ).length;

    // Fill remaining slots up to 5 with qualifying distinct paths, capping same-1st-item variants at 3 when alternatives exist
    for (const candidate of sortedByPick) {
        if (result.length >= MAX_CORE_BUILDS) break;
        if (usedKeys.has(candidate.pathKey)) continue;

        const firstFam = normalizeFamilyId(candidate.itemIds[0]);
        const isSameFirst = firstFam === primaryFirstFam;
        if (isSameFirst) {
            if (sameFirstRows >= maxSameFirstRows) continue;
            if (!clearsSameFirstFloor(candidate)) continue;
            sameFirstRows += 1;
        } else if (!clearsAltStyleFloor(candidate)) {
            continue;
        }

        usedKeys.add(candidate.pathKey);
        result.push({
            label: isSameFirst ? "ALT_POPULAR" : "ALT_STYLE",
            itemIds: candidate.itemIds,
            games: Math.max(1, candidate.games),
            pickrate: round4(candidate.rawWeight),
            winrate: round4(candidate.winrate),
        });
    }

    // Display order: [0] MOST_POPULAR, [1] HIGHEST_WR (if any), then strict descending by games -> pickrate -> winrate
    const headCount = highestWr ? 2 : 1;
    const head = result.slice(0, headCount);
    const tail = result
        .slice(headCount)
        .sort(
            (a, b) =>
                b.games - a.games ||
                b.pickrate - a.pickrate ||
                b.winrate - a.winrate,
        );

    return [...head, ...tail];
}

function extractSituationalItems(
    qwik: QwikLolalyticsData,
    sitA: readonly ItemStatEntry[],
    sitB: readonly ItemStatEntry[],
    primaryCoreItemIds: ReadonlySet<string>,
    ddragonItems: Record<string, RiotItem>,
    extraSupportIds: ReadonlySet<string>,
    totalGames: number,
    mapId: ItemMapId = "11",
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

        return list.slice(0, MAX_SITUATIONAL_ITEMS);
    };

    let selected = toEntries(true);
    if (selected.length < MAX_SITUATIONAL_ITEMS && (qwik.popularItem?.length ?? 0) > 0) {
        const existingIds = new Set(selected.map((e) => e.itemId));
        for (const row of qwik.popularItem ?? []) {
            if (selected.length >= MAX_SITUATIONAL_ITEMS) break;
            const idNum = Number(row[0]);
            if (!Number.isFinite(idNum) || idNum <= 0) continue;
            const itemId = String(Math.trunc(idNum));
            if (
                existingIds.has(itemId) ||
                primaryCoreItemIds.has(normalizeFamilyId(itemId))
            ) {
                continue;
            }
            if (
                !isCompletedCoreItem(
                    itemId,
                    ddragonItems[itemId],
                    extraSupportIds,
                    mapId,
                )
            ) {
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

type RuneTreeIndex = {
    keystoneById: Map<number, { treeId: number }>;
    minorById: Map<number, { treeId: number; slotIndex: number }>;
    treesById: Map<number, RiotRunePath>;
};

function buildRuneTreeIndex(runes: readonly RiotRunePath[]): RuneTreeIndex {
    const keystoneById = new Map<number, { treeId: number }>();
    const minorById = new Map<number, { treeId: number; slotIndex: number }>();
    const treesById = new Map<number, RiotRunePath>();

    for (const tree of runes) {
        treesById.set(tree.id, tree);
        for (const ks of tree.slots[0]?.runes ?? []) {
            keystoneById.set(ks.id, { treeId: tree.id });
        }
        for (let slotIndex = 1; slotIndex < tree.slots.length; slotIndex++) {
            for (const rune of tree.slots[slotIndex]?.runes ?? []) {
                minorById.set(rune.id, { treeId: tree.id, slotIndex });
            }
        }
    }

    return { keystoneById, minorById, treesById };
}

function pickTopShardForKeys(
    stats: Record<string, Array<number[]>>,
    keys: readonly string[],
    fallback: number,
) {
    let bestId = fallback;
    let bestGames = -1;
    for (const rawKey of keys) {
        const entry = stats[rawKey]?.[0];
        if (!entry) continue;
        const games = Math.max(0, Number(entry[2] ?? 0));
        if (games > bestGames) {
            bestGames = games;
            bestId = Number(rawKey.replace(/f$/i, ""));
        }
    }
    return bestId;
}

function extractTopStatShards(
    stats: Record<string, Array<number[]>> | undefined,
): [number, number, number] {
    if (!stats) return [...DEFAULT_SHARDS];
    return [
        pickTopShardForKeys(stats, ["5008", "5005", "5007"], DEFAULT_SHARDS[0]),
        pickTopShardForKeys(stats, ["5008f", "5010f", "5001f"], DEFAULT_SHARDS[1]),
        pickTopShardForKeys(stats, ["5011", "5013", "5001"], DEFAULT_SHARDS[2]),
    ];
}

function validateShards(
    rawShards: readonly number[] | undefined,
    fallback: readonly [number, number, number],
) {
    if (!rawShards || rawShards.length !== 3) return [...fallback];
    const [s0, s1, s2] = rawShards.map((id) => Number(id));
    if (
        !SHARD_ROW_OFFENSE.has(s0!) ||
        !SHARD_ROW_FLEX.has(s1!) ||
        !SHARD_ROW_DEFENSE.has(s2!)
    ) {
        return [...fallback];
    }
    return [s0!, s1!, s2!];
}

type ValidatedSummaryRunePage = {
    primaryStyleId: number;
    subStyleId: number;
    primaryPerks: number[];
    secondaryPerks: number[];
    statShards: number[];
    games: number;
    winrate: number;
};

function parseSummaryRunePage(
    raw: QwikLolalyticsData["summary"]["pick"]["runes"] | undefined,
    index: RuneTreeIndex,
    fallbackShards: readonly [number, number, number],
): ValidatedSummaryRunePage | undefined {
    const pri = raw?.set?.pri;
    const sec = raw?.set?.sec;
    if (!pri || pri.length !== 4 || !sec || sec.length !== 2) return undefined;

    const keystoneId = Number(pri[0]);
    const ksInfo = index.keystoneById.get(keystoneId);
    if (!ksInfo) return undefined;

    for (let i = 1; i <= 3; i++) {
        const info = index.minorById.get(Number(pri[i]));
        if (!info || info.treeId !== ksInfo.treeId || info.slotIndex !== i) {
            return undefined;
        }
    }

    const secInfoA = index.minorById.get(Number(sec[0]));
    const secInfoB = index.minorById.get(Number(sec[1]));
    if (
        !secInfoA ||
        !secInfoB ||
        secInfoA.treeId !== secInfoB.treeId ||
        secInfoA.treeId === ksInfo.treeId ||
        secInfoA.slotIndex === secInfoB.slotIndex
    ) {
        return undefined;
    }

    const games = Math.max(0, Math.round(Number(raw?.n ?? 0)));
    const wrPct = Number(raw?.wr ?? 50);
    if (games <= 0 || !Number.isFinite(wrPct)) return undefined;

    return {
        primaryStyleId: ksInfo.treeId,
        subStyleId: secInfoA.treeId,
        primaryPerks: pri.map((id) => Number(id)),
        secondaryPerks: sec.map((id) => Number(id)),
        statShards: validateShards(raw?.set?.mod, fallbackShards),
        games,
        winrate: clamp01(wrPct / 100),
    };
}

export function extractRunePages(
    qwik: QwikLolalyticsData,
    runes: readonly RiotRunePath[] = [],
    totalGames: number,
): RunePageEntry[] {
    if (runes.length === 0 || totalGames <= 0) return [];

    const index = buildRuneTreeIndex(runes);
    const stats = qwik.runes?.stats ?? {};
    const defaultShards = extractTopStatShards(stats);
    const minRuneGames = Math.min(20, Math.max(5, Math.round(totalGames * 0.015)));

    type SecondaryTreeCandidate = {
        treeId: number;
        secondaryPerks: [number, number];
        games: number;
        winrate: number;
    };

    const secondaryTrees = new Map<number, SecondaryTreeCandidate>();
    for (const tree of runes) {
        const bestPerSlot: Array<{ id: number; games: number; wrPct: number; slotIndex: number }> = [];
        let totalSecondarySlotGames = 0;

        for (let slotIndex = 1; slotIndex <= 3; slotIndex++) {
            let slotSum = 0;
            let best: { id: number; games: number; wrPct: number; slotIndex: number } | undefined;

            for (const rune of tree.slots[slotIndex]?.runes ?? []) {
                const secEntry = stats[String(rune.id)]?.[1];
                if (!secEntry) continue;
                const games = Math.max(0, Math.round(Number(secEntry[2] ?? 0)));
                const wrPct = Number(secEntry[1] ?? 50);
                slotSum += games;
                if (games > 0 && (!best || games > best.games)) {
                    best = { id: rune.id, games, wrPct, slotIndex };
                }
            }

            totalSecondarySlotGames += slotSum;
            if (best) bestPerSlot.push(best);
        }

        if (bestPerSlot.length < 2) continue;
        bestPerSlot.sort((a, b) => b.games - a.games);
        const topA = bestPerSlot[0]!;
        const topB = bestPerSlot[1]!;
        // Secondary trees require 2 runes from different slots, so half the sum of secondary slot counts equals tree picks.
        const estimatedTreeGames = Math.max(
            topA.games,
            Math.round(totalSecondarySlotGames / 2),
        );
        if (estimatedTreeGames < minRuneGames) continue;

        const totalTopGames = topA.games + topB.games;
        const avgWrPct =
            totalTopGames > 0
                ? (topA.wrPct * topA.games + topB.wrPct * topB.games) / totalTopGames
                : 50;

        secondaryTrees.set(tree.id, {
            treeId: tree.id,
            secondaryPerks: [topA.id, topB.id],
            games: estimatedTreeGames,
            winrate: clamp01(avgWrPct / 100),
        });
    }

    type PrimaryKeystoneCandidate = {
        keystoneId: number;
        treeId: number;
        primaryPerks: [number, number, number, number];
        games: number;
        winrate: number;
    };

    const keystones: PrimaryKeystoneCandidate[] = [];
    for (const [keystoneId, ksInfo] of index.keystoneById.entries()) {
        const entry = stats[String(keystoneId)]?.[0];
        if (!entry) continue;
        const prPct = Number(entry[0] ?? 0);
        const wrPct = Number(entry[1] ?? 50);
        const games = Math.max(0, Math.round(Number(entry[2] ?? 0)));
        if (games < minRuneGames || (games / totalGames < 0.02 && prPct < 2)) {
            continue;
        }

        const tree = index.treesById.get(ksInfo.treeId);
        if (!tree) continue;

        const minorIds: number[] = [];
        for (let slotIndex = 1; slotIndex <= 3; slotIndex++) {
            const slotRunes = tree.slots[slotIndex]?.runes ?? [];
            let bestRuneId = slotRunes[0]?.id;
            let bestSlotGames = -1;
            for (const rune of slotRunes) {
                const priEntry = stats[String(rune.id)]?.[0];
                const slotGames = Math.max(0, Math.round(Number(priEntry?.[2] ?? 0)));
                if (slotGames > bestSlotGames) {
                    bestSlotGames = slotGames;
                    bestRuneId = rune.id;
                }
            }
            if (bestRuneId === undefined) break;
            minorIds.push(bestRuneId);
        }

        if (minorIds.length !== 3) continue;
        keystones.push({
            keystoneId,
            treeId: ksInfo.treeId,
            primaryPerks: [keystoneId, minorIds[0]!, minorIds[1]!, minorIds[2]!],
            games,
            winrate: clamp01(wrPct / 100),
        });
    }

    keystones.sort((a, b) => b.games - a.games);

    const remainingPrimary = new Map<number, number>(
        keystones.map((k) => [k.keystoneId, k.games]),
    );
    const remainingSecondary = new Map<number, number>(
        Array.from(secondaryTrees.values()).map((s) => [s.treeId, s.games]),
    );

    const pages: RunePageEntry[] = [];
    const seenKeys = new Set<string>();

    const summaryPick = parseSummaryRunePage(
        qwik.summary?.pick?.runes,
        index,
        defaultShards,
    );
    const summaryWin = parseSummaryRunePage(
        qwik.summary?.win?.runes,
        index,
        defaultShards,
    );

    const consumeAllocation = (
        keystoneId: number,
        subStyleId: number,
        allocatedGames: number,
    ) => {
        const remP = remainingPrimary.get(keystoneId);
        if (remP !== undefined) {
            remainingPrimary.set(keystoneId, Math.max(0, remP - allocatedGames));
        }
        const remS = remainingSecondary.get(subStyleId);
        if (remS !== undefined) {
            remainingSecondary.set(subStyleId, Math.max(0, remS - allocatedGames));
        }
    };

    if (summaryPick) {
        const keystoneId = summaryPick.primaryPerks[0]!;
        const secCandidate = secondaryTrees.get(summaryPick.subStyleId);
        const estimatedPageGames =
            secCandidate && secCandidate.games > 0
                ? Math.min(summaryPick.games, secCandidate.games)
                : summaryPick.games;
        const pageGames = Math.max(1, estimatedPageGames);
        const key = `${keystoneId}_${summaryPick.subStyleId}`;
        seenKeys.add(key);
        consumeAllocation(keystoneId, summaryPick.subStyleId, pageGames);
        pages.push({
            primaryStyleId: summaryPick.primaryStyleId,
            subStyleId: summaryPick.subStyleId,
            primaryPerks: summaryPick.primaryPerks,
            secondaryPerks: summaryPick.secondaryPerks,
            statShards: summaryPick.statShards,
            games: pageGames,
            pickrate: round4(clamp01(pageGames / totalGames)),
            winrate: round4(summaryPick.winrate),
        });
    }

    if (summaryWin) {
        const winKeystoneId = summaryWin.primaryPerks[0]!;
        const winKey = `${winKeystoneId}_${summaryWin.subStyleId}`;
        const ksCandidate = keystones.find((k) => k.keystoneId === winKeystoneId);
        const secCandidate = secondaryTrees.get(summaryWin.subStyleId);
        const sameKeystoneAsPick =
            summaryPick !== undefined &&
            winKeystoneId === summaryPick.primaryPerks[0];

        if (
            !seenKeys.has(winKey) &&
            (keystones.length === 0 || ksCandidate !== undefined)
        ) {
            const remP = remainingPrimary.get(winKeystoneId) ?? summaryWin.games;
            const remS = remainingSecondary.get(summaryWin.subStyleId) ?? summaryWin.games;
            const estGames = sameKeystoneAsPick
                ? Math.min(remP, remS)
                : Math.min(summaryWin.games, secCandidate?.games ?? summaryWin.games);
            const minWinPageGames = Math.max(minRuneGames, Math.round(totalGames * 0.02));

            if (estGames >= minWinPageGames) {
                const pageWr =
                    sameKeystoneAsPick && secCandidate
                        ? secCandidate.winrate
                        : summaryWin.winrate;
                seenKeys.add(winKey);
                consumeAllocation(winKeystoneId, summaryWin.subStyleId, estGames);
                pages.push({
                    primaryStyleId: summaryWin.primaryStyleId,
                    subStyleId: summaryWin.subStyleId,
                    primaryPerks: summaryWin.primaryPerks,
                    secondaryPerks: summaryWin.secondaryPerks,
                    statShards: summaryWin.statShards,
                    games: estGames,
                    pickrate: round4(clamp01(estGames / totalGames)),
                    winrate: round4(pageWr),
                });
            }
        }
    }

    const sortedSecondaryTrees = Array.from(secondaryTrees.values()).sort(
        (a, b) => b.games - a.games,
    );

    // Pair remaining keystones with their strongest remaining compatible secondary tree
    for (const ks of keystones) {
        if (pages.length >= MAX_RUNE_PAGES) break;
        const remP = remainingPrimary.get(ks.keystoneId) ?? 0;
        if (remP < minRuneGames || remP / totalGames < 0.02) continue;

        const matchingSub = sortedSecondaryTrees
            .filter((s) => s.treeId !== ks.treeId && !seenKeys.has(`${ks.keystoneId}_${s.treeId}`))
            .sort(
                (a, b) =>
                    (remainingSecondary.get(b.treeId) ?? 0) -
                    (remainingSecondary.get(a.treeId) ?? 0),
            )[0];
        if (!matchingSub) continue;

        const remS = remainingSecondary.get(matchingSub.treeId) ?? matchingSub.games;
        const estGames =
            remS >= minRuneGames ? Math.min(remP, remS) : remP;
        if (estGames < minRuneGames) continue;

        const key = `${ks.keystoneId}_${matchingSub.treeId}`;
        seenKeys.add(key);
        consumeAllocation(ks.keystoneId, matchingSub.treeId, estGames);
        pages.push({
            primaryStyleId: ks.treeId,
            subStyleId: matchingSub.treeId,
            primaryPerks: ks.primaryPerks,
            secondaryPerks: matchingSub.secondaryPerks,
            statShards:
                summaryPick && ks.keystoneId === summaryPick.primaryPerks[0]
                    ? summaryPick.statShards
                    : [...defaultShards],
            games: estGames,
            pickrate: round4(clamp01(estGames / totalGames)),
            winrate: round4(ks.winrate),
        });
    }

    // Add notable alternate secondary tree for top keystones when remaining share is meaningful (>= 3%)
    const minAltSecGames = Math.max(minRuneGames, Math.round(totalGames * 0.03));
    for (const ks of keystones) {
        if (pages.length >= MAX_RUNE_PAGES) break;
        const remP = remainingPrimary.get(ks.keystoneId) ?? 0;
        if (remP < minAltSecGames) continue;

        for (const sub of sortedSecondaryTrees) {
            if (pages.length >= MAX_RUNE_PAGES) break;
            if (sub.treeId === ks.treeId) continue;
            const key = `${ks.keystoneId}_${sub.treeId}`;
            if (seenKeys.has(key)) continue;

            const remS = remainingSecondary.get(sub.treeId) ?? 0;
            const estGames = Math.min(remP, remS);
            if (estGames < minAltSecGames) continue;

            seenKeys.add(key);
            consumeAllocation(ks.keystoneId, sub.treeId, estGames);
            pages.push({
                primaryStyleId: ks.treeId,
                subStyleId: sub.treeId,
                primaryPerks: ks.primaryPerks,
                secondaryPerks: sub.secondaryPerks,
                statShards:
                    summaryPick && ks.keystoneId === summaryPick.primaryPerks[0]
                        ? summaryPick.statShards
                        : [...defaultShards],
                games: estGames,
                pickrate: round4(clamp01(estGames / totalGames)),
                winrate: round4((ks.winrate + sub.winrate) / 2),
            });
        }
    }

    pages.sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);
    const firstPage = pages[0];
    if (!firstPage) return [];

    const filtered: RunePageEntry[] = [firstPage];
    for (let i = 1; i < pages.length && filtered.length < MAX_RUNE_PAGES; i++) {
        const page = pages[i]!;
        const meetsAbsolute = page.pickrate >= 0.05 && page.games >= 50;
        const meetsRelative = page.games >= 0.15 * firstPage.games && page.games >= 30;
        if (meetsAbsolute || meetsRelative) {
            filtered.push(page);
        }
    }

    return filtered;
}

export function extractSummonerPairs(
    qwik: QwikLolalyticsData,
    summonerSpells: Record<string, RiotSummonerSpell> = {},
    totalGames: number,
    allowedSpellModes: readonly string[] = ["CLASSIC"],
): SummonerPairEntry[] {
    if (totalGames <= 0) return [];

    const validSpellKeys = new Set<string>();
    for (const spell of Object.values(summonerSpells)) {
        if (
            spell.modes &&
            !spell.modes.some((mode) => allowedSpellModes.includes(mode))
        ) {
            continue;
        }
        validSpellKeys.add(String(spell.key));
    }
    const validateKey = (id: string) =>
        validSpellKeys.size === 0 || validSpellKeys.has(id);

    const parsed: SummonerPairEntry[] = [];
    const seen = new Set<string>();
    const minPairGames = Math.min(20, Math.max(5, Math.round(totalGames * 0.015)));

    for (const row of qwik.spells ?? []) {
        const parts = String(row[0] ?? "")
            .split("_")
            .map((p) => p.trim())
            .filter((p) => /^\d+$/.test(p) && validateKey(p));
        if (parts.length !== 2) continue;

        const canonicalKey = [...parts].sort().join("_");
        if (seen.has(canonicalKey)) continue;

        const wrPct = Number(row[1] ?? 50);
        const prPct = Number(row[2] ?? 0);
        const games = Math.max(0, Math.round(Number(row[3] ?? 0)));
        if (games <= 0 || !Number.isFinite(prPct)) continue;

        seen.add(canonicalKey);
        // Place Flash ("4") first when paired so UI renders Flash + Secondary consistently
        const orderedPair: [string, string] =
            parts[1] === "4" && parts[0] !== "4"
                ? [parts[1], parts[0]!]
                : [parts[0]!, parts[1]!];

        parsed.push({
            spellIds: orderedPair,
            games,
            pickrate: round4(clamp01(prPct / 100)),
            winrate: round4(clamp01(wrPct / 100)),
        });
    }

    if (parsed.length === 0 && qwik.summary?.pick?.sums?.ids?.length === 2) {
        const ids = qwik.summary.pick.sums.ids.map((id) => String(id));
        if (ids.every(validateKey)) {
            const orderedPair: [string, string] =
                ids[1] === "4" && ids[0] !== "4"
                    ? [ids[1], ids[0]!]
                    : [ids[0]!, ids[1]!];
            const games = Math.max(1, Math.round(qwik.summary.pick.sums.n));
            parsed.push({
                spellIds: orderedPair,
                games,
                pickrate: round4(clamp01(games / totalGames)),
                winrate: round4(clamp01((qwik.summary.pick.sums.wr ?? 50) / 100)),
            });
        }
    }

    parsed.sort((a, b) => b.pickrate - a.pickrate || b.games - a.games);

    const selected: SummonerPairEntry[] = [];
    for (const entry of parsed) {
        if (selected.length === 0) {
            selected.push(entry);
            continue;
        }
        if (selected.length >= MAX_SUMMONER_PAIRS) break;
        if (entry.pickrate >= 0.02 && entry.games >= minPairGames) {
            selected.push(entry);
        }
    }

    return selected;
}

export function extractRoleBuildSnapshot(
    qwik: QwikLolalyticsData,
    ddragonItems: Record<string, RiotItem>,
    runes: readonly RiotRunePath[] = [],
    summonerSpells: Record<string, RiotSummonerSpell> = {},
    buildItemSet?: LolalyticsBuildItemSetResponse,
    options?: BuildExtractionOptions,
): RoleBuildSnapshot | undefined {
    const totalGames = Math.max(0, Math.round(Number(qwik.header?.n ?? 0)));
    if (totalGames <= 0) return undefined;

    const mapId = options?.mapId ?? "11";
    const includeSupportUpgrades = options?.includeSupportUpgrades ?? true;
    const allowSupportSlotShift = options?.allowSupportSlotShift ?? true;
    const allowedSpellModes = options?.allowedSpellModes ?? ["CLASSIC"];

    const extraSupportIds = new Set<string>();
    if (includeSupportUpgrades) {
        for (const row of qwik.supportItem ?? []) {
            const idNum = Number(row[0]);
            const prPct = Number(row[2] ?? 0);
            if (Number.isFinite(idNum) && idNum > 0 && prPct >= 0.5) {
                extraSupportIds.add(String(Math.trunc(idNum)));
            }
        }
    }

    const s1 = parseSlotItemEntries(qwik.item1, ddragonItems, extraSupportIds, mapId);
    const s2 = parseSlotItemEntries(qwik.item2, ddragonItems, extraSupportIds, mapId);
    const s3 = parseSlotItemEntries(qwik.item3, ddragonItems, extraSupportIds, mapId);
    const s4 = parseSlotItemEntries(qwik.item4, ddragonItems, extraSupportIds, mapId);
    const s5 = parseSlotItemEntries(qwik.item5, ddragonItems, extraSupportIds, mapId);

    const validPr1 = s1.valid.reduce((sum, e) => sum + e.pickrate, 0);
    const validPr2 = s2.valid.reduce((sum, e) => sum + e.pickrate, 0);
    const shiftSupportSlot =
        allowSupportSlotShift &&
        (s1.questPr >= 0.25 || (validPr1 < 0.15 && validPr2 >= 0.25));

    const core1List = shiftSupportSlot ? s2.valid : s1.valid;
    const core2List = shiftSupportSlot ? s3.valid : s2.valid;
    const core3List = shiftSupportSlot ? s4.valid : s3.valid;
    const sitAList = s4.valid;
    const sitBList = s5.valid;

    const starters = extractStarters(qwik, ddragonItems, totalGames, mapId);
    const boots = extractBoots(qwik, ddragonItems, totalGames, mapId);
    const supportUpgrades = includeSupportUpgrades
        ? extractSupportUpgrades(qwik, ddragonItems, totalGames)
        : [];
    const skillMaxOrders = extractSkillMaxOrders(qwik);
    const earlySkillOrder =
        skillMaxOrders[0]?.earlySkillOrder ??
        extractEarlySkillOrder(qwik, skillMaxOrders[0]?.order);
    const coreBuilds = extractCoreBuilds(
        qwik,
        core1List,
        core2List,
        core3List,
        ddragonItems,
        extraSupportIds,
        totalGames,
        buildItemSet,
        mapId,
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
        mapId,
    );
    const runePages = extractRunePages(qwik, runes, totalGames);
    const summoners = extractSummonerPairs(
        qwik,
        summonerSpells,
        totalGames,
        allowedSpellModes,
    );

    const snapshot: RoleBuildSnapshot = {
        games: totalGames,
        starters,
        boots,
        coreBuilds,
        situational,
        runePages,
        summoners,
    };

    if (supportUpgrades.length > 0) {
        snapshot.supportUpgrades = supportUpgrades;
    }
    if (earlySkillOrder) {
        snapshot.earlySkillOrder = earlySkillOrder;
    }
    if (skillMaxOrders.length > 0) {
        snapshot.skillMaxOrders = skillMaxOrders;
    }

    return snapshot;
}

export function needsThirtyDayBuildSnapshot(
    current: RoleBuildSnapshot | undefined,
    minPatchGames = STABILIZE_MIN_PATCH_GAMES,
) {
    return !(
        current !== undefined &&
        current.games >= minPatchGames &&
        current.coreBuilds.length > 0 &&
        current.runePages.length > 0
    );
}

export function mergeBuildEntrySnapshots(
    current: RoleBuildSnapshot | undefined,
    thirty: RoleBuildSnapshot | undefined,
    minPatchGames = STABILIZE_MIN_PATCH_GAMES,
): RoleItemBuildData | undefined {
    const hasUsableCurrent =
        current !== undefined &&
        current.games >= MIN_PATCH_SNAPSHOT_GAMES &&
        current.coreBuilds.length > 0;

    const needsThirty = needsThirtyDayBuildSnapshot(current, minPatchGames);

    const hasUsableThirty =
        thirty !== undefined &&
        thirty.games >= FALLBACK_MIN_ROLE_GAMES &&
        thirty.coreBuilds.length > 0;

    if (!hasUsableCurrent && !hasUsableThirty) return undefined;

    const entry: RoleItemBuildData = {};
    if (hasUsableCurrent) {
        entry.currentPatch = current;
    }
    if (needsThirty && hasUsableThirty) {
        entry.thirtyDays = thirty;
    }

    return entry.currentPatch || entry.thirtyDays ? entry : undefined;
}

export function mergeRoleItemBuilds(
    currentSnapshots: Record<string, Partial<Record<string, RoleBuildSnapshot>>>,
    thirtyDaySnapshots: Record<string, Partial<Record<string, RoleBuildSnapshot>>>,
    minPatchGames = STABILIZE_MIN_PATCH_GAMES,
): ItemBuildsDataset["builds"] {
    const merged: ItemBuildsDataset["builds"] = {};
    const allChampionIds = new Set([
        ...Object.keys(thirtyDaySnapshots),
        ...Object.keys(currentSnapshots),
    ]);

    for (const champId of allChampionIds) {
        const currentRoles = currentSnapshots[champId];
        const thirtyRoles = thirtyDaySnapshots[champId];
        const allRoles = new Set([
            ...Object.keys(thirtyRoles ?? {}),
            ...Object.keys(currentRoles ?? {}),
        ]);

        const champMerged: Partial<Record<string, RoleItemBuildData>> = {};

        for (const roleKey of allRoles) {
            const roleEntry = mergeBuildEntrySnapshots(
                currentRoles?.[roleKey],
                thirtyRoles?.[roleKey],
                minPatchGames,
            );
            if (roleEntry) {
                champMerged[roleKey] = roleEntry;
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
    currentSnapshots,
    thirtyDaySnapshots,
    updatedAt = new Date().toISOString(),
}: {
    ddragonVersion: string;
    currentSnapshots: Record<string, Partial<Record<string, RoleBuildSnapshot>>>;
    thirtyDaySnapshots: Record<string, Partial<Record<string, RoleBuildSnapshot>>>;
    updatedAt?: string;
}): ItemBuildsDataset {
    return {
        updatedAt,
        ddragonVersion,
        builds: mergeRoleItemBuilds(currentSnapshots, thirtyDaySnapshots),
    };
}

export function assertValidItemBuildsDataset(
    data: ItemBuildsDataset,
    minChampions = 120,
) {
    const champCount = Object.keys(data.builds).length;
    if (!data.ddragonVersion || champCount < minChampions) {
        throw new Error(
            `item-builds sanity check failed: version="${data.ddragonVersion}", champions=${champCount} (expected >= ${minChampions})`,
        );
    }
}

export async function storeItemBuilds(
    data: ItemBuildsDataset,
    {
        outputDir,
        minChampions = 120,
    }: { outputDir?: string; minChampions?: number },
) {
    assertValidItemBuildsDataset(data, minChampions);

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
        Bucket: process.env.S3_BUCKET || "shakedown",
        Key: `datasets/v${DATASET_VERSION}/item-builds.json`,
        Body: serializedBody,
        ContentType: "application/json",
    } satisfies PutObjectCommandInput;
    await getS3Client().send(new PutObjectCommand(params));

    console.log(
        `Stored item-builds ${params.Bucket}/${params.Key} of size ${bytesToHumanReadable(byteLength)}`,
    );
}
