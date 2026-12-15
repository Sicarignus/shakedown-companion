import type { StaticGameData } from "@shakedown/core/src/builds/types";
import { getTeamDamageDistribution } from "@shakedown/core/src/damage-distribution/damage-distribution";
import { analyzeDraft } from "@shakedown/core/src/draft/analysis";
import type { ChampionData } from "@shakedown/core/src/models/dataset/ChampionData";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import { Role, ROLES } from "@shakedown/core/src/models/Role";
import { ratingToWinrate } from "@shakedown/core/src/rating/ratings";
import { getTeamComps } from "@shakedown/core/src/role/role-predictor";
import type { LolChampSelectBenchChampion } from "../types/Aram";

export const SR_ALL_RANDOM_BEST_PICK_MIN_DELTA = 0.005;

export type SrAllRandomAllyInput = {
    championKey?: string;
    role?: Role;
    hovered?: boolean;
};

export type SrAllRandomDamageBalance = {
    physical: number;
    magic: number;
    true: number;
    physicalPct: number;
    magicPct: number;
    truePct: number;
    hasData: boolean;
};

export type SrAllRandomTeamEvaluation = {
    currentWinrate: number;
    totalRating: number;
    assignedRoles: (Role | undefined)[];
    teamComp: Map<Role, string>;
    damageBalance: SrAllRandomDamageBalance;
    allyChampionWinrates: (number | undefined)[];
    validChampions: number;
};

export type EvaluatedSrBenchEntry = {
    championKey: string;
    name: string;
    alias: string;
    isPriority: boolean;
    hasStats: boolean;
    delta: number | null;
    swappedWinrate: number | null;
    swappedRole: Role | undefined;
    championWinrate: number | undefined;
    isBestPick: boolean;
};

export type SrAllRandomBenchEvaluation = {
    teamEvaluation: SrAllRandomTeamEvaluation;
    entries: EvaluatedSrBenchEntry[];
};

function getSrRoleSource(
    championKey: string,
    dataset: Dataset,
    dataset30Days: Dataset,
): ChampionData | undefined {
    const currChamp = dataset.championData[championKey];
    const fullChamp = dataset30Days.championData[championKey];
    const currGames = currChamp
        ? ROLES.reduce<number>(
              (sum, r) => sum + (currChamp.statsByRole[r]?.games ?? 0),
              0,
          )
        : 0;
    return currGames >= 200 || !fullChamp ? currChamp : fullChamp;
}

function getChampionWinrateOnRole(
    championKey: string,
    role: Role | undefined,
    dataset: Dataset,
    dataset30Days: Dataset,
): number | undefined {
    const source = getSrRoleSource(championKey, dataset, dataset30Days);
    if (!source) return undefined;

    if (role !== undefined) {
        const stats = source.statsByRole[role];
        if (stats && stats.games > 0) {
            return stats.wins / stats.games;
        }
        const fallbackRoleStats =
            dataset30Days.championData[championKey]?.statsByRole[role];
        if (fallbackRoleStats && fallbackRoleStats.games > 0) {
            return fallbackRoleStats.wins / fallbackRoleStats.games;
        }
    }

    let totalWins = 0;
    let totalGames = 0;
    for (const r of ROLES) {
        const st = source.statsByRole[r];
        if (st && st.games > 0) {
            totalWins += st.wins;
            totalGames += st.games;
        }
    }
    return totalGames > 0 ? totalWins / totalGames : undefined;
}

/**
 * Computes the calibrated SR draft team winrate, optimal role assignment, and
 * damage distribution using the exact same `packages/core` pipeline as `DraftAnalysisContext`.
 */
export function evaluateSrAllRandomTeam(params: {
    allySlots: readonly SrAllRandomAllyInput[];
    dataset?: Dataset;
    dataset30Days?: Dataset;
    minPickratePct?: number;
}): SrAllRandomTeamEvaluation {
    const slotCount = Math.max(5, params.allySlots.length);
    const emptyResult: SrAllRandomTeamEvaluation = {
        currentWinrate: 0.5,
        totalRating: 0,
        assignedRoles: Array.from({ length: slotCount }, () => undefined),
        teamComp: new Map<Role, string>(),
        damageBalance: {
            physical: 0,
            magic: 0,
            true: 0,
            physicalPct: 0,
            magicPct: 0,
            truePct: 0,
            hasData: false,
        },
        allyChampionWinrates: Array.from({ length: slotCount }, () => undefined),
        validChampions: 0,
    };

    const { dataset, dataset30Days } = params;
    if (!dataset || !dataset30Days) {
        return emptyResult;
    }

    const currData = dataset.championData;
    const fullData = dataset30Days.championData;
    const validSlots: { slotIndex: number; key: string; role?: Role }[] = [];
    const seenKeys = new Set<string>();

    for (let i = 0; i < params.allySlots.length; i++) {
        const slot = params.allySlots[i];
        const key = slot?.championKey;
        if (!key) continue;
        if (currData[key] === undefined && fullData[key] === undefined) continue;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        validSlots.push({ slotIndex: i, key, role: slot.role });
    }

    if (validSlots.length === 0) {
        return emptyResult;
    }

    const toChampInputs = (includeExplicitRoles: boolean) => {
        const inputs: (ChampionData & { role?: Role; hovered?: boolean })[] =
            [];
        for (const entry of validSlots) {
            const source = getSrRoleSource(entry.key, dataset, dataset30Days);
            if (!source) continue;
            inputs.push({
                ...source,
                role: includeExplicitRoles ? entry.role : undefined,
                hovered: false,
            });
        }
        return inputs;
    };

    let teamComps = getTeamComps(toChampInputs(true), {
        excludeHovered: false,
    });
    if (teamComps.length === 0) {
        teamComps = getTeamComps(toChampInputs(false), {
            excludeHovered: false,
        });
    }

    const teamComp = teamComps.at(0)?.[0] ?? new Map<Role, string>();
    const roleByKey = new Map<string, Role>();
    for (const [role, champKey] of teamComp.entries()) {
        roleByKey.set(champKey, role);
    }

    const draft = analyzeDraft(
        dataset,
        dataset30Days,
        teamComp,
        new Map<Role, string>(),
        {
            blend30DaysBase: true,
            minPickratePct: params.minPickratePct,
        },
    );

    const dmg = getTeamDamageDistribution(dataset, teamComp, dataset30Days);
    const totalDmg = dmg.physical + dmg.magic + dmg.true;

    const assignedRoles: (Role | undefined)[] = Array.from(
        { length: slotCount },
        () => undefined,
    );
    const allyChampionWinrates: (number | undefined)[] = Array.from(
        { length: slotCount },
        () => undefined,
    );

    for (let i = 0; i < params.allySlots.length; i++) {
        const key = params.allySlots[i]?.championKey;
        if (!key) continue;
        const solvedRole = roleByKey.get(key) ?? params.allySlots[i]?.role;
        assignedRoles[i] = solvedRole;
        allyChampionWinrates[i] = getChampionWinrateOnRole(
            key,
            solvedRole,
            dataset,
            dataset30Days,
        );
    }

    return {
        currentWinrate: ratingToWinrate(draft.totalRating),
        totalRating: draft.totalRating,
        assignedRoles,
        teamComp,
        damageBalance: {
            physical: dmg.physical,
            magic: dmg.magic,
            true: dmg.true,
            physicalPct: totalDmg > 0 ? dmg.physical / totalDmg : 0,
            magicPct: totalDmg > 0 ? dmg.magic / totalDmg : 0,
            truePct: totalDmg > 0 ? dmg.true / totalDmg : 0,
            hasData: totalDmg > 0,
        },
        allyChampionWinrates,
        validChampions: teamComp.size,
    };
}

/**
 * Evaluates counterfactual SR draft winrate deltas for each bench pick when swapped
 * into `localPlayerSlotIndex`. Roles are solved fresh on every counterfactual team so
 * old slot roles are never pinned onto incoming bench champions. Exact LCU bench order
 * is always preserved.
 */
export function evaluateSrAllRandomBench(params: {
    allySlots: readonly SrAllRandomAllyInput[];
    benchChampions: readonly LolChampSelectBenchChampion[];
    localPlayerSlotIndex: number;
    dataset?: Dataset;
    dataset30Days?: Dataset;
    staticGameData?: StaticGameData;
    minPickratePct?: number;
}): SrAllRandomBenchEvaluation {
    const teamEvaluation = evaluateSrAllRandomTeam({
        allySlots: params.allySlots,
        dataset: params.dataset,
        dataset30Days: params.dataset30Days,
        minPickratePct: params.minPickratePct,
    });

    const slotCount = Math.max(5, params.allySlots.length);
    const hasValidLocalSlot =
        params.localPlayerSlotIndex >= 0 &&
        params.localPlayerSlotIndex < slotCount;

    const seen = new Set<number>();
    const rawEntries: EvaluatedSrBenchEntry[] = [];
    let maxPositiveDelta = -Infinity;

    for (const bench of params.benchChampions) {
        if (bench.championId <= 0 || seen.has(bench.championId)) continue;
        seen.add(bench.championId);

        const key = String(bench.championId);
        const champ =
            params.dataset?.championData[key] ??
            params.dataset30Days?.championData[key];
        const staticChamp = params.staticGameData?.champions[key];

        if (!champ || !params.dataset || !params.dataset30Days) {
            rawEntries.push({
                championKey: key,
                name: champ?.name ?? staticChamp?.name ?? key,
                alias: staticChamp?.alias ?? champ?.id ?? key,
                isPriority: bench.isPriority,
                hasStats: false,
                delta: null,
                swappedWinrate: null,
                swappedRole: undefined,
                championWinrate: undefined,
                isBestPick: false,
            });
            continue;
        }

        let delta: number | null = null;
        let swappedWinrate: number | null = null;
        let swappedRole: Role | undefined = undefined;
        let championWinrate: number | undefined = undefined;

        if (hasValidLocalSlot) {
            const swappedSlots: SrAllRandomAllyInput[] = Array.from(
                { length: slotCount },
                (_, i) =>
                    i === params.localPlayerSlotIndex
                        ? { championKey: key, role: undefined, hovered: false }
                        : {
                              championKey: params.allySlots[i]?.championKey,
                              role: params.allySlots[i]?.role,
                              hovered: params.allySlots[i]?.hovered,
                          },
            );

            const swappedEval = evaluateSrAllRandomTeam({
                allySlots: swappedSlots,
                dataset: params.dataset,
                dataset30Days: params.dataset30Days,
                minPickratePct: params.minPickratePct,
            });

            swappedWinrate = swappedEval.currentWinrate;
            delta = swappedWinrate - teamEvaluation.currentWinrate;
            swappedRole = swappedEval.assignedRoles[params.localPlayerSlotIndex];
            championWinrate =
                swappedEval.allyChampionWinrates[params.localPlayerSlotIndex];

            if (delta > maxPositiveDelta) {
                maxPositiveDelta = delta;
            }
        } else {
            championWinrate = getChampionWinrateOnRole(
                key,
                undefined,
                params.dataset,
                params.dataset30Days,
            );
        }

        rawEntries.push({
            championKey: key,
            name: champ.name,
            alias: staticChamp?.alias ?? champ.id,
            isPriority: bench.isPriority,
            hasStats: true,
            delta,
            swappedWinrate,
            swappedRole,
            championWinrate,
            isBestPick: false,
        });
    }

    if (maxPositiveDelta >= SR_ALL_RANDOM_BEST_PICK_MIN_DELTA) {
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
        teamEvaluation,
        entries: rawEntries,
    };
}

/**
 * Memoizes `evaluateSrAllRandomBench` across reactive polls using the exact key tuple
 * `(allyChampionKeys, benchChampionIds, localPlayerSlotIndex)` plus dataset version/filters.
 */
export function createSrAllRandomBenchMemo() {
    let prevKey = "";
    let prevDatasetRef: Dataset | undefined;
    let prevFullDatasetRef: Dataset | undefined;
    let prevResult: SrAllRandomBenchEvaluation | undefined;

    return (params: {
        allySlots: readonly SrAllRandomAllyInput[];
        benchChampions: readonly LolChampSelectBenchChampion[];
        localPlayerSlotIndex: number;
        dataset?: Dataset;
        dataset30Days?: Dataset;
        staticGameData?: StaticGameData;
        minPickratePct?: number;
    }): SrAllRandomBenchEvaluation => {
        const allyKey = params.allySlots
            .map((s) => `${s.championKey ?? ""}:${s.role ?? ""}`)
            .join("|");
        const benchKey = params.benchChampions
            .map((b) => `${b.championId}:${b.isPriority ? 1 : 0}`)
            .join(",");
        const cacheKey = `${allyKey}#${benchKey}#${params.localPlayerSlotIndex}#${params.minPickratePct ?? ""}`;

        if (
            prevResult &&
            cacheKey === prevKey &&
            params.dataset === prevDatasetRef &&
            params.dataset30Days === prevFullDatasetRef
        ) {
            return prevResult;
        }

        prevKey = cacheKey;
        prevDatasetRef = params.dataset;
        prevFullDatasetRef = params.dataset30Days;
        prevResult = evaluateSrAllRandomBench(params);
        return prevResult;
    };
}
