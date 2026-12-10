import { ROLES, type Role } from "../models/Role";
import type {
    BasicSkillOrder,
    BasicSpellSlot,
    SpellSlot,
    StaticChampionData,
    StaticGameData,
} from "./types";

const DEFAULT_SKILL_ORDER: BasicSkillOrder = ["Q", "W", "E"];
const BASIC_SLOTS: readonly BasicSpellSlot[] = ["Q", "W", "E"];
const ALL_SLOTS: readonly SpellSlot[] = ["Q", "W", "E", "R"];

const SPECIAL_4_RANK_ULT_CHAMPIONS = new Set(["43", "60", "76"]); // Karma, Elise, Nidalee
const JAYCE_CHAMPION_ID = "126";
const UDYR_CHAMPION_ID = "77";

function resolveBasicSkillOrder(
    championId: string,
    role: Role | null,
    skillOrders: StaticGameData["skillOrders"],
) {
    const champOrders = skillOrders[championId];
    if (!champOrders) return DEFAULT_SKILL_ORDER;

    if (role !== null) {
        const byRole = champOrders[String(role)];
        if (byRole) return byRole;
    }

    for (const r of ROLES) {
        const fallback = champOrders[String(r)];
        if (fallback) return fallback;
    }

    for (const fallback of Object.values(champOrders)) {
        if (fallback) return fallback;
    }

    return DEFAULT_SKILL_ORDER;
}

function getMaxRankMap(champion: StaticChampionData) {
    const maxRanks: Record<SpellSlot, number> = {
        Q: 5,
        W: 5,
        E: 5,
        R: 3,
    };

    for (const spell of champion.spells) {
        if (Number.isFinite(spell.maxrank) && spell.maxrank >= 0) {
            maxRanks[spell.slot] = spell.maxrank;
        }
    }

    return maxRanks;
}

function distributeSkillPoints(
    ranks: Record<SpellSlot, number>,
    order: readonly SpellSlot[],
    points: number,
    maxRanks: Record<SpellSlot, number>,
    levelCap: number,
) {
    let remaining = Math.max(0, points);

    // First unlock 1 rank per spell in priority order (mirrors levels 1-3)
    for (const slot of order) {
        if (remaining <= 0) break;
        const cap = Math.min(maxRanks[slot], levelCap);
        if (ranks[slot] === 0 && cap >= 1) {
            ranks[slot] = 1;
            remaining--;
        }
    }

    // Pour remaining points into priority order respecting per-level rank cap
    for (const slot of order) {
        if (remaining <= 0) break;
        const cap = Math.min(maxRanks[slot], levelCap);
        const room = Math.max(0, cap - ranks[slot]);
        const add = Math.min(remaining, room);
        ranks[slot] += add;
        remaining -= add;
    }

    // Safety fallback if any points remain beyond standard per-level caps
    if (remaining > 0) {
        for (const slot of order) {
            if (remaining <= 0) break;
            const room = Math.max(0, maxRanks[slot] - ranks[slot]);
            const add = Math.min(remaining, room);
            ranks[slot] += add;
            remaining -= add;
        }
    }

    return remaining;
}

export function inferSpellRanks(
    champion: StaticChampionData,
    role: Role | null,
    level: number,
    skillOrders: StaticGameData["skillOrders"],
    manualOverrides?: Partial<Record<SpellSlot, number>>,
) {
    const clampedLevel = Math.min(
        18,
        Math.max(1, Math.floor(Number.isFinite(level) ? level : 1)),
    );
    const maxRanks = getMaxRankMap(champion);
    const priority = resolveBasicSkillOrder(champion.id, role, skillOrders);

    const ranks: Record<SpellSlot, number> = {
        Q: 0,
        W: 0,
        E: 0,
        R: 0,
    };

    const perLevelCap = Math.ceil(clampedLevel / 2);

    if (
        champion.id === UDYR_CHAMPION_ID ||
        (maxRanks.Q === 6 &&
            maxRanks.W === 6 &&
            maxRanks.E === 6 &&
            maxRanks.R === 6)
    ) {
        // Udyr has 4 stance abilities up to rank 6 and starts with 1 point at level 1;
        // distribute across the 3 priority stances first and spill leftovers into R if needed.
        const leftover = distributeSkillPoints(
            ranks,
            priority,
            clampedLevel,
            maxRanks,
            perLevelCap,
        );
        if (leftover > 0 && maxRanks.R > ranks.R) {
            ranks.R += Math.min(leftover, maxRanks.R - ranks.R);
        }
    } else if (
        champion.id === JAYCE_CHAMPION_ID ||
        (maxRanks.R === 1 &&
            BASIC_SLOTS.some((slot) => maxRanks[slot] === 6))
    ) {
        // Jayce starts with R at rank 1 (0 points spent); all level points go to Q/W/E
        ranks.R = Math.min(1, maxRanks.R);
        distributeSkillPoints(
            ranks,
            priority,
            clampedLevel,
            maxRanks,
            perLevelCap,
        );
    } else if (
        SPECIAL_4_RANK_ULT_CHAMPIONS.has(champion.id) ||
        maxRanks.R === 4
    ) {
        // Karma / Elise / Nidalee start with R rank 1 free and increment at 6 / 11 / 16
        const rRank = Math.min(
            maxRanks.R,
            clampedLevel >= 16
                ? 4
                : clampedLevel >= 11
                  ? 3
                  : clampedLevel >= 6
                    ? 2
                    : 1,
        );
        ranks.R = rRank;
        const pointsSpentOnR = Math.max(0, rRank - 1);
        distributeSkillPoints(
            ranks,
            priority,
            clampedLevel - pointsSpentOnR,
            maxRanks,
            perLevelCap,
        );
    } else {
        const rRank = Math.min(
            maxRanks.R,
            clampedLevel >= 16
                ? 3
                : clampedLevel >= 11
                  ? 2
                  : clampedLevel >= 6
                    ? 1
                    : 0,
        );
        ranks.R = rRank;
        distributeSkillPoints(
            ranks,
            priority,
            clampedLevel - rRank,
            maxRanks,
            perLevelCap,
        );
    }

    if (manualOverrides) {
        for (const slot of ALL_SLOTS) {
            const raw = manualOverrides[slot];
            if (raw === undefined || !Number.isFinite(raw)) continue;
            const floored = Math.floor(raw);
            if (slot === "R") {
                ranks.R = Math.min(maxRanks.R, Math.max(0, floored));
            } else if (floored <= 0) {
                ranks[slot] = 0;
            } else {
                ranks[slot] = Math.min(maxRanks[slot], Math.max(1, floored));
            }
        }
    }

    return ranks;
}
