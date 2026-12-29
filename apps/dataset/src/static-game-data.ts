import type {
    ItemBuildsDataset,
    RoleBuildSnapshot,
    StaticItemMeta,
    StaticRuneMeta,
    StaticRuneTree,
    StaticStatShard,
    StaticSummonerSpell,
} from "@shakedown/core/src/builds/types";
import type {
    StaticAbilityDetail,
    StaticChampionAbilityMeta,
} from "@shakedown/core/src/builds/types";
import { PutObjectCommand, type PutObjectCommandInput } from "@aws-sdk/client-s3";
import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "@shakedown/core/src/builds/itemBuilds";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATASET_VERSION } from "@shakedown/core/src/models/dataset/Dataset";
import type { AramItemBuildsDataset } from "./aram";
import type { QwikLolalyticsData } from "./lolalytics/qwik";
import type {
    RiotChampionFull,
    RiotItem,
    RiotRunePath,
    RiotSummonerSpell,
} from "./riot";
import { getS3Client } from "./storage/client";
import { bytesToHumanReadable } from "./utils";

export type SpellSlot = "Q" | "W" | "E" | "R";
export type BasicSpellSlot = "Q" | "W" | "E";
export type BasicSkillOrder = [BasicSpellSlot, BasicSpellSlot, BasicSpellSlot];

export type StaticSpellData = {
    slot: SpellSlot;
    id: string;
    name: string;
    icon: string;
    maxrank: number;
    cooldown: number[];
    rechargeTime?: number[];
    isChargeSpell?: boolean;
};

export type StaticChampionData = {
    id: string;
    alias: string;
    name: string;
    spells: StaticSpellData[];
};

export type StaticItemHasteData = {
    name: string;
    abilityHaste: number;
    basicAbilityHaste: number;
    ultimateHaste: number;
};

export type StaticGameData = {
    ddragonVersion: string;
    updatedAt: string;
    champions: Record<string, StaticChampionData>;
    items: Record<string, StaticItemHasteData>;
    skillOrders: Record<string, Partial<Record<string, BasicSkillOrder>>>;
    skillcapDeltas?: Record<string, Partial<Record<string, number>>>;
    itemMeta: Record<string, StaticItemMeta>;
    runeTrees: Record<string, StaticRuneTree>;
    statShards: Record<string, StaticStatShard>;
    runeMeta: Record<string, StaticRuneMeta>;
    summonerSpells: Record<string, StaticSummonerSpell>;
    abilityMeta: Record<string, StaticChampionAbilityMeta>;
};

export type CDragonSpell = {
    spellKey?: string;
    ammo?: {
        ammoRechargeTime?: number[];
        maxAmmo?: number[];
    };
};

export type CDragonChampion = {
    id?: number;
    spells?: CDragonSpell[];
};

const SPELL_SLOTS: readonly SpellSlot[] = ["Q", "W", "E", "R"];
const BASIC_SKILLS: readonly BasicSpellSlot[] = ["Q", "W", "E"];
const CDRAGON_BASE_URL =
    "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champions";
const CDRAGON_CONCURRENCY = 15;
const MIN_VALID_CHAMPIONS = 120;

function stripHtmlTags(html: string) {
    return html
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
}

export function normalizeDDragonMarkup(raw: string | undefined) {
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

function normalizeBurnStat(raw: string | undefined) {
    const trimmed = raw?.trim() ?? "";
    if (!trimmed || trimmed === "0") return undefined;
    if (/^0+(?:\.0+)?(?:\/0+(?:\.0+)?)*$/.test(trimmed)) return undefined;
    return trimmed;
}

function sumRegexNumbers(text: string, regex: RegExp) {
    let total = 0;
    for (const match of text.matchAll(regex)) {
        const val = Number(match[1]);
        if (Number.isFinite(val) && val > 0) {
            total += val;
        }
    }
    return total;
}

export function parseItemHaste(description: string) {
    const statsMatch = description.match(/<stats>([\s\S]*?)<\/stats>/i);
    const statsText = statsMatch?.[1] ? stripHtmlTags(statsMatch[1]) : "";
    const fullPlainText = stripHtmlTags(description);

    // Strip specialized haste subtypes so they are never counted as global Ability Haste
    const cleanedStats = statsText
        .replace(/\b(?:Basic|Ultimate)\s+(?:Ability\s+)?Haste\b/gi, "")
        .replace(/\bSummoner\s+(?:Spell\s+)?Haste\b/gi, "");

    const abilityHaste = sumRegexNumbers(
        cleanedStats,
        /(?<![A-Za-z])(\d+(?:\.\d+)?)\s+Ability\s+Haste\b/gi,
    );
    const basicAbilityHaste = sumRegexNumbers(
        fullPlainText,
        /(\d+(?:\.\d+)?)\s+Basic\s+(?:Ability\s+)?Haste\b/gi,
    );
    const ultimateHaste = sumRegexNumbers(
        fullPlainText,
        /(\d+(?:\.\d+)?)\s+Ultimate\s+(?:Ability\s+)?Haste\b/gi,
    );

    return {
        abilityHaste,
        basicAbilityHaste,
        ultimateHaste,
    };
}

export function buildItemHasteMap(items: Record<string, RiotItem>) {
    const result: Record<string, StaticItemHasteData> = {};

    for (const [id, item] of Object.entries(items)) {
        if (!item.description) continue;
        const parsed = parseItemHaste(item.description);
        if (
            parsed.abilityHaste > 0 ||
            parsed.basicAbilityHaste > 0 ||
            parsed.ultimateHaste > 0
        ) {
            result[id] = {
                name: item.name,
                abilityHaste: parsed.abilityHaste,
                basicAbilityHaste: parsed.basicAbilityHaste,
                ultimateHaste: parsed.ultimateHaste,
            };
        }
    }

    return result;
}

export function extractCDragonSpellRecharge(
    cdSpell: CDragonSpell | undefined,
    maxrank: number,
    baseCooldown: number[],
) {
    const maxAmmo = cdSpell?.ammo?.maxAmmo;
    const rawRecharge = cdSpell?.ammo?.ammoRechargeTime;
    if (!maxAmmo || !rawRecharge || maxrank <= 0) {
        return undefined;
    }

    const relevantMaxAmmo = maxAmmo.slice(0, maxrank);
    if (!relevantMaxAmmo.some((count) => Number.isFinite(count) && count > 1)) {
        return undefined;
    }

    // Handle 1-based arrays if a leading 0 precedes rank 1..maxrank positive values
    const hasLeadingZeroOffset =
        rawRecharge.length > maxrank &&
        (rawRecharge[0] ?? 0) <= 0 &&
        rawRecharge
            .slice(1, maxrank + 1)
            .every((val) => Number.isFinite(val) && val > 0);
    const slicedRecharge = hasLeadingZeroOffset
        ? rawRecharge.slice(1, maxrank + 1)
        : rawRecharge.slice(0, maxrank);

    if (
        slicedRecharge.length !== maxrank ||
        !slicedRecharge.some((val) => Number.isFinite(val) && val > 0)
    ) {
        return undefined;
    }

    // Exclude internal recast/buffer slots where recharge is shorter than DDragon cast cooldown (e.g., Warwick W, LeBlanc R)
    const isGenuineChargeRecharge = slicedRecharge.every(
        (val, idx) =>
            Number.isFinite(val) && val > 0 && val >= (baseCooldown[idx] ?? 0),
    );
    if (!isGenuineChargeRecharge) {
        return undefined;
    }

    return slicedRecharge;
}

export function parseBasicSkillOrder(rawOrder: string) {
    const seen: BasicSpellSlot[] = [];
    for (const ch of rawOrder.toUpperCase()) {
        if ((ch === "Q" || ch === "W" || ch === "E") && !seen.includes(ch)) {
            seen.push(ch);
        }
    }

    if (seen.length < 2) {
        return undefined;
    }

    for (const skill of BASIC_SKILLS) {
        if (!seen.includes(skill)) {
            seen.push(skill);
        }
    }

    if (seen.length !== 3) {
        return undefined;
    }

    return seen as BasicSkillOrder;
}

export function extractRoleSkillcapDelta(
    games: number,
    topWin: number,
    wr: number,
): number | undefined {
    if (!Number.isFinite(games) || games < LOW_SAMPLE_PATCH_GAMES_THRESHOLD) {
        return undefined;
    }
    if (
        !Number.isFinite(topWin) ||
        !Number.isFinite(wr) ||
        topWin <= 0 ||
        topWin > 100 ||
        wr <= 0 ||
        wr > 100
    ) {
        return undefined;
    }

    const rawDelta = Math.max(0, (topWin - wr) / 100);
    const rounded = Math.round(rawDelta * 10_000) / 10_000;
    return rounded > 0 ? rounded : undefined;
}

export function extractRoleSkillOrder(qwikData: QwikLolalyticsData) {
    if (Array.isArray(qwikData.skillOrder) && qwikData.skillOrder.length > 0) {
        const sorted = [...qwikData.skillOrder].sort((a, b) => {
            const gamesDiff = Number(b[3] ?? 0) - Number(a[3] ?? 0);
            if (gamesDiff !== 0) return gamesDiff;
            return Number(b[2] ?? 0) - Number(a[2] ?? 0);
        });

        for (const entry of sorted) {
            const raw = entry[0];
            if (typeof raw !== "string") continue;
            const parsed = parseBasicSkillOrder(raw);
            if (parsed) return parsed;
        }
    }

    const summaryId = qwikData.summary?.pick?.skillpriority?.id;
    if (typeof summaryId === "string") {
        return parseBasicSkillOrder(summaryId);
    }

    return undefined;
}

async function mapWithConcurrency<T, R>(
    items: readonly T[],
    concurrency: number,
    fn: (item: T) => Promise<R>,
) {
    const results = new Array<R>(items.length);
    let cursor = 0;

    const worker = async () => {
        while (cursor < items.length) {
            const idx = cursor++;
            const item = items[idx];
            if (item === undefined) continue;
            results[idx] = await fn(item);
        }
    };

    const workerCount = Math.min(concurrency, items.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
}

async function fetchCDragonChampion(championId: string) {
    const url = `${CDRAGON_BASE_URL}/${championId}.json`;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const res = await fetch(url, {
                signal: AbortSignal.timeout(10_000),
            });
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            return (await res.json()) as CDragonChampion;
        } catch (err) {
            if (attempt === 2) {
                console.warn(
                    `[static-game-data] CDragon fetch failed for champion ${championId}, using DDragon fallback:`,
                    err instanceof Error ? err.message : String(err),
                );
                return undefined;
            }
        }
    }
    return undefined;
}

export function mergeSkillOrders(
    primary: Record<string, Partial<Record<string, BasicSkillOrder>>>,
    fallback: Record<string, Partial<Record<string, BasicSkillOrder>>>,
) {
    const merged: Record<string, Partial<Record<string, BasicSkillOrder>>> = {};
    const allChampionIds = new Set([
        ...Object.keys(primary),
        ...Object.keys(fallback),
    ]);

    for (const champId of allChampionIds) {
        const primaryRoles = primary[champId];
        const fallbackRoles = fallback[champId];
        const combinedRoles: Partial<Record<string, BasicSkillOrder>> = {};

        if (fallbackRoles) {
            for (const [roleKey, order] of Object.entries(fallbackRoles)) {
                if (order) combinedRoles[roleKey] = order;
            }
        }
        if (primaryRoles) {
            for (const [roleKey, order] of Object.entries(primaryRoles)) {
                if (order) combinedRoles[roleKey] = order;
            }
        }

        if (Object.keys(combinedRoles).length > 0) {
            merged[champId] = combinedRoles;
        }
    }

    return merged;
}

export function isOrnnMasterworkItem(id: string, item: RiotItem | undefined) {
    if (!item) return false;
    if (item.requiredAlly === "Ornn") return true;
    // Legacy Ornn Masterwork items sit in 7000-7049 (7050 is GP placeholder)
    const numId = Number(id);
    return (
        Number.isInteger(numId) &&
        numId >= 7000 &&
        numId < 7050 &&
        Boolean(item.from?.length === 1)
    );
}

export function resolveOrnnBaseItemId(
    id: string,
    item: RiotItem,
    allItems: Record<string, RiotItem>,
) {
    if (item.from?.length === 1) {
        const candidate = item.from[0];
        if (candidate && allItems[candidate]) {
            return candidate;
        }
    }

    const targetName = item.name.trim().toLowerCase();
    for (const [candidateId, candidateItem] of Object.entries(allItems)) {
        if (candidateId === id) continue;
        if (isOrnnMasterworkItem(candidateId, candidateItem)) continue;
        if (
            candidateItem.maps &&
            candidateItem.maps["11"] !== true &&
            candidateItem.maps["12"] !== true
        ) {
            continue;
        }
        if (candidateItem.name.trim().toLowerCase() === targetName) {
            return candidateId;
        }
    }

    return undefined;
}

function collectSnapshotItemIds(
    snapshot: RoleBuildSnapshot | undefined,
    ids: Set<string>,
) {
    if (!snapshot) return;
    for (const starter of snapshot.starters) {
        for (const id of starter.itemIds) ids.add(id);
    }
    for (const boot of snapshot.boots) {
        ids.add(boot.itemId);
    }
    for (const sup of snapshot.supportUpgrades ?? []) {
        ids.add(sup.itemId);
    }
    for (const core of snapshot.coreBuilds) {
        for (const id of core.itemIds) ids.add(id);
    }
    for (const sit of snapshot.situational) {
        ids.add(sit.itemId);
    }
}

function collectReferencedBuildItemIds(
    itemBuilds?: ItemBuildsDataset,
    aramItemBuilds?: AramItemBuildsDataset,
) {
    const ids = new Set<string>();
    if (itemBuilds) {
        for (const champRoles of Object.values(itemBuilds.builds)) {
            for (const roleBuild of Object.values(champRoles ?? {})) {
                if (!roleBuild) continue;
                collectSnapshotItemIds(roleBuild.currentPatch, ids);
                collectSnapshotItemIds(roleBuild.thirtyDays, ids);
            }
        }
    }

    if (aramItemBuilds) {
        for (const champBuild of Object.values(aramItemBuilds.builds)) {
            if (!champBuild) continue;
            collectSnapshotItemIds(champBuild.currentPatch, ids);
            collectSnapshotItemIds(champBuild.thirtyDays, ids);
        }
    }

    return ids;
}

export function buildItemMetaMap(
    ddragonItems: Record<string, RiotItem>,
    itemHasteMap: Record<string, StaticItemHasteData>,
    itemBuilds?: ItemBuildsDataset,
    aramItemBuilds?: AramItemBuildsDataset,
) {
    const itemMeta: Record<string, StaticItemMeta> = {};
    const queue: string[] = [
        ...collectReferencedBuildItemIds(itemBuilds, aramItemBuilds),
        ...Object.keys(itemHasteMap),
    ];

    for (const [id, item] of Object.entries(ddragonItems)) {
        if (
            isOrnnMasterworkItem(id, item) ||
            ((item.maps?.["11"] === true || item.maps?.["12"] === true) &&
                (item.gold?.total ?? 0) > 0)
        ) {
            queue.push(id);
        }
    }

    const visited = new Set<string>();
    while (queue.length > 0) {
        const id = queue.shift()!;
        if (visited.has(id)) continue;
        visited.add(id);

        const item = ddragonItems[id];
        if (!item) continue;

        const meta: StaticItemMeta = {
            name: item.name.trim(),
            icon: item.image?.full ?? `${id}.png`,
            goldTotal: item.gold?.total ?? 0,
        };

        if (item.from && item.from.length > 0) {
            meta.from = [...item.from];
            if (
                typeof item.gold?.base === "number" &&
                Number.isFinite(item.gold.base)
            ) {
                meta.goldBase = item.gold.base;
            }
            for (const compId of item.from) {
                if (!visited.has(compId)) {
                    queue.push(compId);
                }
            }
        }

        const cleanPlaintext = item.plaintext
            ? stripHtmlTags(item.plaintext)
            : "";
        if (cleanPlaintext) {
            meta.plaintext = cleanPlaintext;
        }

        const cleanDescription = normalizeDDragonMarkup(item.description);
        if (cleanDescription) {
            meta.description = cleanDescription;
        }

        if (isOrnnMasterworkItem(id, item)) {
            const baseItemId = resolveOrnnBaseItemId(id, item, ddragonItems);
            if (baseItemId) {
                meta.baseItemId = baseItemId;
                if (!visited.has(baseItemId)) {
                    queue.push(baseItemId);
                }
            }
        }

        itemMeta[id] = meta;
    }

    return itemMeta;
}

const CDRAGON_PERKS_URL =
    "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perks.json";

export const DEFAULT_STAT_SHARDS: Record<string, StaticStatShard> = {
    "5001": {
        id: 5001,
        name: "Health Scaling",
        icon: "perk-images/StatMods/StatModsHealthPlusIcon.png",
        description: "+10-180 Health (based on level)",
    },
    "5005": {
        id: 5005,
        name: "Attack Speed",
        icon: "perk-images/StatMods/StatModsAttackSpeedIcon.png",
        description: "+10% Attack Speed",
    },
    "5007": {
        id: 5007,
        name: "Ability Haste",
        icon: "perk-images/StatMods/StatModsCDRScalingIcon.png",
        description: "+8 Ability Haste",
    },
    "5008": {
        id: 5008,
        name: "Adaptive Force",
        icon: "perk-images/StatMods/StatModsAdaptiveForceIcon.png",
        description: "+9 Adaptive Force",
    },
    "5010": {
        id: 5010,
        name: "Move Speed",
        icon: "perk-images/StatMods/StatModsMovementSpeedIcon.png",
        description: "+2.5% Move Speed",
    },
    "5011": {
        id: 5011,
        name: "Health",
        icon: "perk-images/StatMods/StatModsHealthScalingIcon.png",
        description: "+65 Health",
    },
    "5013": {
        id: 5013,
        name: "Tenacity and Slow Resist",
        icon: "perk-images/StatMods/StatModsTenacityIcon.png",
        description: "+15% Tenacity and Slow Resist",
    },
};

export type CDragonPerkEntry = {
    id?: number;
    name?: string;
    iconPath?: string;
    shortDesc?: string;
    longDesc?: string;
};

export function buildRuneTreesMap(runes: readonly RiotRunePath[]) {
    const runeTrees: Record<string, StaticRuneTree> = {};
    for (const tree of runes) {
        runeTrees[String(tree.id)] = {
            id: tree.id,
            name: tree.name,
            icon: tree.icon,
            slots: tree.slots.map((slot) =>
                slot.runes.map((rune) => ({
                    id: rune.id,
                    name: rune.name,
                    icon: rune.icon,
                })),
            ),
        };
    }
    return runeTrees;
}

export function buildStatShardsMap(cdragonPerks?: readonly CDragonPerkEntry[]) {
    const shards: Record<string, StaticStatShard> = { ...DEFAULT_STAT_SHARDS };
    if (!cdragonPerks) return shards;

    for (const perk of cdragonPerks) {
        if (typeof perk.id !== "number") continue;
        const key = String(perk.id);
        const existing = shards[key];
        if (!existing) continue;

        let icon = existing.icon;
        if (typeof perk.iconPath === "string") {
            const lower = perk.iconPath.toLowerCase();
            const markerIdx = lower.indexOf("perk-images/");
            if (markerIdx >= 0) {
                icon = perk.iconPath.slice(markerIdx);
            }
        }
        const cleanedDesc = normalizeDDragonMarkup(
            perk.longDesc || perk.shortDesc,
        );
        const description =
            cleanedDesc && !/@[a-z0-9_]+@/i.test(cleanedDesc)
                ? cleanedDesc
                : existing.description;
        shards[key] = {
            id: perk.id,
            name: perk.name?.trim() || existing.name,
            icon,
            ...(description ? { description } : {}),
        };
    }

    return shards;
}

export function buildRuneMetaMap(
    runes: readonly RiotRunePath[],
    statShards: Record<string, StaticStatShard>,
) {
    const runeMeta: Record<string, StaticRuneMeta> = {};

    for (const tree of runes) {
        for (const slot of tree.slots) {
            for (const rune of slot.runes) {
                const description =
                    normalizeDDragonMarkup(rune.longDesc || rune.shortDesc) ||
                    rune.name;
                runeMeta[String(rune.id)] = {
                    name: rune.name,
                    icon: rune.icon,
                    treeName: tree.name,
                    description,
                };
            }
        }
    }

    for (const shard of Object.values(statShards)) {
        runeMeta[String(shard.id)] = {
            name: shard.name,
            icon: shard.icon,
            treeName: "Stat Shards",
            description: shard.description ?? shard.name,
        };
    }

    return runeMeta;
}

export function buildAbilityMetaMap(
    championsFull: readonly RiotChampionFull[],
    cdragonById: Record<string, CDragonChampion | undefined> = {},
) {
    const abilityMeta: Record<string, StaticChampionAbilityMeta> = {};

    for (const champ of championsFull) {
        const cdragon = cdragonById[champ.key];
        const cdSpellBySlot = new Map<SpellSlot, CDragonSpell>();
        for (const cdSpell of cdragon?.spells ?? []) {
            const key = cdSpell.spellKey?.toUpperCase();
            if (key === "Q" || key === "W" || key === "E" || key === "R") {
                cdSpellBySlot.set(key, cdSpell);
            }
        }

        const passive: StaticAbilityDetail = {
            slot: "P",
            name: champ.passive?.name?.trim() || "Passive",
            icon: champ.passive?.image?.full ?? "",
            description: normalizeDDragonMarkup(champ.passive?.description),
        };

        const spells: StaticAbilityDetail[] = [];
        for (let i = 0; i < SPELL_SLOTS.length; i++) {
            const slot = SPELL_SLOTS[i]!;
            const ddSpell = champ.spells[i];
            if (!ddSpell) continue;

            const maxrank = ddSpell.maxrank;
            const cooldown = ddSpell.cooldown.slice(0, maxrank);
            const rechargeTime = extractCDragonSpellRecharge(
                cdSpellBySlot.get(slot),
                maxrank,
                cooldown,
            );
            const rechargeBurn = rechargeTime
                ? rechargeTime.every((n) => n === rechargeTime[0])
                    ? String(rechargeTime[0])
                    : rechargeTime.join("/")
                : undefined;

            const cooldownBurn =
                rechargeBurn ?? normalizeBurnStat(ddSpell.cooldownBurn);
            const costBurn = normalizeBurnStat(ddSpell.costBurn);
            const rangeBurn = normalizeBurnStat(ddSpell.rangeBurn);

            const detail: StaticAbilityDetail = {
                slot,
                name: ddSpell.name,
                icon: ddSpell.image.full,
                description: normalizeDDragonMarkup(ddSpell.description),
            };
            if (cooldownBurn) detail.cooldownBurn = cooldownBurn;
            if (costBurn) detail.costBurn = costBurn;
            if (rangeBurn) detail.rangeBurn = rangeBurn;
            spells.push(detail);
        }

        abilityMeta[champ.key] = {
            passive,
            spells,
        };
    }

    return abilityMeta;
}

export function buildSummonerSpellsMap(
    summonerSpells: Record<string, RiotSummonerSpell>,
) {
    const result: Record<string, StaticSummonerSpell> = {};
    for (const [rawId, spell] of Object.entries(summonerSpells)) {
        if (
            spell.modes &&
            !spell.modes.includes("CLASSIC") &&
            !spell.modes.includes("ARAM")
        ) {
            continue;
        }
        const numericKey = String(spell.key).trim();
        if (!numericKey) continue;
        const spellId = spell.id ?? rawId;
        result[numericKey] = {
            key: numericKey,
            id: spellId,
            name: spell.name,
            icon: spell.image?.full ?? `${spellId}.png`,
        };
    }
    return result;
}

async function fetchCDragonPerks() {
    try {
        const res = await fetch(CDRAGON_PERKS_URL, {
            signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) return undefined;
        return (await res.json()) as CDragonPerkEntry[];
    } catch {
        return undefined;
    }
}

export function buildStaticGameData({
    ddragonVersion,
    championsFull,
    items,
    cdragonById,
    skillOrders,
    skillcapDeltas,
    itemBuilds,
    aramItemBuilds,
    runes = [],
    summonerSpells = {},
    cdragonPerks,
    updatedAt = new Date().toISOString(),
}: {
    ddragonVersion: string;
    championsFull: readonly RiotChampionFull[];
    items: Record<string, RiotItem>;
    cdragonById: Record<string, CDragonChampion | undefined>;
    skillOrders: Record<string, Partial<Record<string, BasicSkillOrder>>>;
    skillcapDeltas?: Record<string, Partial<Record<string, number>>>;
    itemBuilds?: ItemBuildsDataset;
    aramItemBuilds?: AramItemBuildsDataset;
    runes?: readonly RiotRunePath[];
    summonerSpells?: Record<string, RiotSummonerSpell>;
    cdragonPerks?: readonly CDragonPerkEntry[];
    updatedAt?: string;
}): StaticGameData {
    const champions: Record<string, StaticChampionData> = {};

    for (const champ of championsFull) {
        const cdragon = cdragonById[champ.key];
        const cdSpellBySlot = new Map<SpellSlot, CDragonSpell>();
        for (const cdSpell of cdragon?.spells ?? []) {
            const key = cdSpell.spellKey?.toUpperCase();
            if (key === "Q" || key === "W" || key === "E" || key === "R") {
                cdSpellBySlot.set(key, cdSpell);
            }
        }

        const spells: StaticSpellData[] = [];
        for (let i = 0; i < SPELL_SLOTS.length; i++) {
            const slot = SPELL_SLOTS[i]!;
            const ddSpell = champ.spells[i];
            if (!ddSpell) continue;

            const maxrank = ddSpell.maxrank;
            const cooldown = ddSpell.cooldown.slice(0, maxrank);
            const rechargeTime = extractCDragonSpellRecharge(
                cdSpellBySlot.get(slot),
                maxrank,
                cooldown,
            );

            const entry: StaticSpellData = {
                slot,
                id: ddSpell.id,
                name: ddSpell.name,
                icon: ddSpell.image.full,
                maxrank,
                cooldown,
            };

            if (rechargeTime) {
                entry.rechargeTime = rechargeTime;
                entry.isChargeSpell = true;
            }

            spells.push(entry);
        }

        champions[champ.key] = {
            id: champ.key,
            alias: champ.id,
            name: champ.name,
            spells,
        };
    }

    const itemHasteMap = buildItemHasteMap(items);
    const itemMeta = buildItemMetaMap(
        items,
        itemHasteMap,
        itemBuilds,
        aramItemBuilds,
    );
    const runeTrees = buildRuneTreesMap(runes);
    const statShards = buildStatShardsMap(cdragonPerks);
    const runeMeta = buildRuneMetaMap(runes, statShards);
    const mappedSummonerSpells = buildSummonerSpellsMap(summonerSpells);
    const abilityMeta = buildAbilityMetaMap(championsFull, cdragonById);

    const hasSkillcapDeltas =
        skillcapDeltas !== undefined && Object.keys(skillcapDeltas).length > 0;

    return {
        ddragonVersion,
        updatedAt,
        champions,
        items: itemHasteMap,
        skillOrders,
        ...(hasSkillcapDeltas ? { skillcapDeltas } : {}),
        itemMeta,
        runeTrees,
        statShards,
        runeMeta,
        summonerSpells: mappedSummonerSpells,
        abilityMeta,
    };
}

export async function generateStaticGameData({
    version,
    championsFull,
    items,
    skillOrders,
    skillcapDeltas,
    itemBuilds,
    aramItemBuilds,
    runes = [],
    summonerSpells = {},
}: {
    version: string;
    championsFull: readonly RiotChampionFull[];
    items: Record<string, RiotItem>;
    skillOrders: Record<string, Partial<Record<string, BasicSkillOrder>>>;
    skillcapDeltas?: Record<string, Partial<Record<string, number>>>;
    itemBuilds?: ItemBuildsDataset;
    aramItemBuilds?: AramItemBuildsDataset;
    runes?: readonly RiotRunePath[];
    summonerSpells?: Record<string, RiotSummonerSpell>;
}) {
    console.log(
        `Fetching CommunityDragon spell metadata for ${championsFull.length} champions (concurrency=${CDRAGON_CONCURRENCY})...`,
    );

    const [cdragonEntries, cdragonPerks] = await Promise.all([
        mapWithConcurrency(
            championsFull,
            CDRAGON_CONCURRENCY,
            async (champ) =>
                [champ.key, await fetchCDragonChampion(champ.key)] as const,
        ),
        fetchCDragonPerks(),
    ]);
    const cdragonById = Object.fromEntries(cdragonEntries);

    return buildStaticGameData({
        ddragonVersion: version,
        championsFull,
        items,
        cdragonById,
        skillOrders,
        skillcapDeltas,
        itemBuilds,
        aramItemBuilds,
        runes,
        summonerSpells,
        cdragonPerks,
    });
}

export function assertValidStaticGameData(data: StaticGameData) {
    const championCount = Object.keys(data.champions).length;
    const itemCount = Object.keys(data.items).length;
    const skillOrderCount = Object.keys(data.skillOrders).length;

    if (!data.ddragonVersion || championCount < MIN_VALID_CHAMPIONS) {
        throw new Error(
            `Static game data sanity check failed: version="${data.ddragonVersion}", champions=${championCount} (expected >= ${MIN_VALID_CHAMPIONS})`,
        );
    }
    if (itemCount === 0) {
        throw new Error(
            "Static game data sanity check failed: parsed 0 haste items",
        );
    }
    if (skillOrderCount === 0) {
        console.warn(
            "[static-game-data] Warning: 0 skillOrders collected",
        );
    }
}

export async function storeStaticGameData(
    data: StaticGameData,
    { outputDir }: { outputDir?: string },
) {
    assertValidStaticGameData(data);

    const serializedBody = JSON.stringify(data);
    const byteLength = Buffer.byteLength(serializedBody, "utf8");

    if (outputDir) {
        const versionDir = join(outputDir, `v${DATASET_VERSION}`);
        mkdirSync(versionDir, { recursive: true });
        const filePath = join(versionDir, "static-game-data.json");
        writeFileSync(filePath, serializedBody, "utf8");
        if (!existsSync(filePath) || statSync(filePath).size === 0) {
            throw new Error(
                `Failed to write static-game-data file at ${filePath}`,
            );
        }
        console.log(
            `Wrote static-game-data ${filePath} of size ${bytesToHumanReadable(byteLength)}`,
        );
        return filePath;
    }

    const params = {
        Bucket: process.env.S3_BUCKET || "shakedown",
        Key: `datasets/v${DATASET_VERSION}/static-game-data.json`,
        Body: serializedBody,
        ContentType: "application/json",
    } satisfies PutObjectCommandInput;
    await getS3Client().send(new PutObjectCommand(params));

    console.log(
        `Stored static-game-data ${params.Bucket}/${params.Key} of size ${bytesToHumanReadable(byteLength)}`,
    );
}
