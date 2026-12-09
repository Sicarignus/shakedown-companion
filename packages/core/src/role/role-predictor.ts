import { Role, ROLES } from "../models/Role";
import { ChampionData } from "../models/dataset/ChampionData";

export const MIN_RAW_ROLE_SHARE = 0.01;
export const MIN_CONDITIONAL_ROLE_PROB = 0.05;

export type TeamRoleSlot = ChampionData & {
    role?: Role;
    activeRole?: Role;
    hovered?: boolean;
    enforceFixedRole?: boolean;
};

export function getTeamComps(
    champions: (ChampionData & { role?: Role; hovered?: boolean })[],
    options?: { excludeHovered?: boolean },
) {
    const activeChampions = options?.excludeHovered
        ? champions.filter((c) => !c.hovered)
        : champions;

    const existingTeam = new Map(
        activeChampions
            .filter((c) => c.role !== undefined)
            .map((c) => [c.role!, c.key]),
    );

    return getTeamCompsRecursive(
        [existingTeam, 1],
        activeChampions.filter((c) => c.role === undefined),
    ).sort(([, a], [, b]) => b - a);
}

function getRawRoleShares(champion: ChampionData) {
    const totalGames = ROLES.reduce<number>(
        (sum, role) => sum + champion.statsByRole[role].games,
        0,
    );
    const shares = {} as Record<Role, number>;
    for (const role of ROLES) {
        shares[role] =
            totalGames > 0
                ? champion.statsByRole[role].games / totalGames
                : 1 / ROLES.length;
    }
    return { shares, totalGames };
}

function getTeamCompsRecursive(
    [partialTeamComp, partialProbability]: [Map<Role, string>, number],
    champions: ChampionData[],
    minRawShare = 0,
): [Map<Role, string>, number][] {
    if (champions.length === 0) {
        return [[partialTeamComp, partialProbability]];
    }

    const champion = champions[0];
    const remainingChampions = champions.slice(1);

    const { shares, totalGames } = getRawRoleShares(champion);
    const openRoles = ROLES.filter((role) => !partialTeamComp.has(role));

    const combinations: [Map<Role, string>, number][] = [];
    for (const role of ROLES) {
        if (partialTeamComp.has(role)) {
            continue;
        }

        const roleShare =
            totalGames > 0
                ? shares[role]
                : openRoles.length > 0
                  ? 1 / openRoles.length
                  : 0;

        if (minRawShare > 0 && totalGames > 0 && roleShare < minRawShare) {
            continue;
        }

        const nextProbability = partialProbability * roleShare;
        if (nextProbability <= 0) {
            continue;
        }

        const newPartialTeamComp = new Map(partialTeamComp);
        newPartialTeamComp.set(role, champion.key);
        combinations.push(
            ...getTeamCompsRecursive(
                [newPartialTeamComp, nextProbability],
                remainingChampions,
                minRawShare,
            ),
        );
    }

    return combinations;
}

export default function predictRoles(
    teamComps: [Map<Role, string>, number][],
): Map<string, Map<Role, number>> {
    const totalProbability = teamComps.reduce(
        (sum, teamComp) => sum + teamComp[1],
        0,
    );

    const probabilities = new Map<string, Map<Role, number>>();
    if (totalProbability <= 0) {
        return probabilities;
    }

    for (const [championRoles, probability] of teamComps) {
        for (const [role, championKey] of championRoles) {
            if (!probabilities.has(championKey)) {
                probabilities.set(championKey, new Map());
            }

            const championProbabilities = probabilities.get(championKey)!;
            championProbabilities.set(
                role,
                (championProbabilities.get(role) ?? 0) +
                    probability / totalProbability,
            );
        }
    }

    return probabilities;
}

function solveSlotConditionalRawProbabilities(
    slots: TeamRoleSlot[],
    targetIndex: number,
    minRawShare: number,
    respectTeammateRoles: boolean,
): Map<Role, number> {
    const target = slots[targetIndex];
    if (!target) return new Map();

    const fixedMap = new Map<Role, string>();
    const freeChampions: { champ: ChampionData; slotIndex: number }[] = [];

    for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const isTarget = i === targetIndex;
        if (!isTarget && respectTeammateRoles && slot.role !== undefined) {
            if (fixedMap.has(slot.role)) {
                return new Map();
            }
            fixedMap.set(slot.role, String(i));
            continue;
        }
        freeChampions.push({ champ: slot, slotIndex: i });
    }

    // Use slot index tokens internally so duplicate/hovered keys cannot collide.
    const solveTokens = (
        partialComp: Map<Role, string>,
        partialProb: number,
        index: number,
    ): [Map<Role, string>, number][] => {
        if (index >= freeChampions.length) {
            return [[partialComp, partialProb]];
        }

        const { champ, slotIndex } = freeChampions[index];
        const token = String(slotIndex);
        const { shares, totalGames } = getRawRoleShares(champ);
        const openRoles = ROLES.filter((role) => !partialComp.has(role));

        const results: [Map<Role, string>, number][] = [];
        for (const role of ROLES) {
            if (partialComp.has(role)) continue;

            const roleShare =
                totalGames > 0
                    ? shares[role]
                    : openRoles.length > 0
                      ? 1 / openRoles.length
                      : 0;

            if (minRawShare > 0 && totalGames > 0 && roleShare < minRawShare) {
                continue;
            }

            const nextProb = partialProb * roleShare;
            if (nextProb <= 0) continue;

            const nextComp = new Map(partialComp);
            nextComp.set(role, token);
            results.push(...solveTokens(nextComp, nextProb, index + 1));
        }
        return results;
    };

    const tokenComps = solveTokens(fixedMap, 1, 0);
    const totalProb = tokenComps.reduce((sum, [, p]) => sum + p, 0);
    if (totalProb <= 0) {
        return new Map();
    }

    const targetToken = String(targetIndex);
    const dist = new Map<Role, number>();
    for (const [comp, prob] of tokenComps) {
        for (const [role, token] of comp) {
            if (token === targetToken) {
                dist.set(role, (dist.get(role) ?? 0) + prob / totalProb);
            }
        }
    }

    return dist;
}

/**
 * Computes conditional multi-role probabilities for each slot in `slots`
 * conditioned on all other teammates' champions and fixed roles, without
 * collapsing slot `i`'s own probabilities to 100% due to a manual override
 * (unless `enforceFixedRole` is explicitly true, e.g. authoritative LCU lane).
 *
 * Excludes `< 1%` raw dataset role shares and `< 5%` conditional probabilities,
 * while always retaining the currently active/forced role.
 */
export function predictConditionalRolesForTeam(
    slots: TeamRoleSlot[],
    options?: { excludeHovered?: boolean },
): Map<Role, number>[] {
    if (options?.excludeHovered) {
        const activeIndices: number[] = [];
        const activeSlots: TeamRoleSlot[] = [];
        slots.forEach((slot, i) => {
            if (!slot.hovered) {
                activeIndices.push(i);
                activeSlots.push(slot);
            }
        });
        const solvedActive = predictConditionalRolesForTeam(activeSlots);
        const mapped: Map<Role, number>[] = slots.map(() => new Map());
        activeIndices.forEach((origIdx, activeIdx) => {
            mapped[origIdx] = solvedActive[activeIdx]!;
        });
        return mapped;
    }

    return slots.map((target, index) => {
        if (target.enforceFixedRole && target.role !== undefined) {
            return new Map([[target.role, 1]]);
        }

        const { shares, totalGames } = getRawRoleShares(target);

        let rawCond = solveSlotConditionalRawProbabilities(
            slots,
            index,
            MIN_RAW_ROLE_SHARE,
            true,
        );
        if (rawCond.size === 0) {
            rawCond = solveSlotConditionalRawProbabilities(
                slots,
                index,
                0,
                true,
            );
        }
        if (rawCond.size === 0) {
            rawCond = solveSlotConditionalRawProbabilities(
                slots,
                index,
                0,
                false,
            );
        }
        if (rawCond.size === 0) {
            rawCond = new Map(ROLES.map((r) => [r, shares[r]]));
        }

        const forcedRole = target.activeRole ?? target.role;
        const entries: [Role, number][] = [];
        for (const role of ROLES) {
            const condProb = rawCond.get(role) ?? 0;
            const passesRawFloor =
                totalGames === 0 || shares[role] >= MIN_RAW_ROLE_SHARE;
            const passesCondFloor = condProb >= MIN_CONDITIONAL_ROLE_PROB;
            const isForcedHere = forcedRole === role;

            if ((passesRawFloor && passesCondFloor) || isForcedHere) {
                entries.push([role, condProb]);
            }
        }

        if (entries.length === 0) {
            const bestRole = ROLES.reduce((best, r) =>
                (rawCond.get(r) ?? 0) > (rawCond.get(best) ?? 0) ? r : best,
            );
            entries.push([bestRole, rawCond.get(bestRole) ?? 0]);
        }

        entries.sort((a, b) => b[1] - a[1]);
        return new Map(entries);
    });
}
