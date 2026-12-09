import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import { logit, sigmoid } from "../rating/ratings";
import {
    getPairReliability,
    isDirectDuoPair,
    PAIR_RELIABILITY_K_CROSS,
    PAIR_RELIABILITY_K_LANE,
    PAIR_SMALL_SAMPLE_PRIOR,
} from "./scoring";

const CLAMP_PROB_MIN = 0.001;
const CLAMP_PROB_MAX = 0.999;
const BLIND_PICK_TAIL_FRACTION = 0.18;
const WELL_SAMPLED_MIN_PR_PCT = 2.0;

export type RoleTotals = Record<Role, number>;
export type RoleTierAvgWinrates = Record<Role, number>;

export type PairCalibration = {
    roleTotals: RoleTotals;
    roleTierAvgWinrates: RoleTierAvgWinrates;
    matchupOffsets: Map<string, Record<Role, number>>;
    duoOffsets: Map<string, Record<Role, number>>;
    blindPickRisk: Map<string, Record<Role, number>>;
    matchupCoverage: Map<string, Record<Role, number>>;
};

const roleTotalsCache = new WeakMap<Dataset, RoleTotals>();
const roleTierAvgCache = new WeakMap<Dataset, RoleTierAvgWinrates>();
const pairCalibrationCache = new WeakMap<
    Dataset,
    Map<string, PairCalibration>
>();

const defaultRoleRecord = (): Record<Role, number> => ({
    [Role.Top]: 0,
    [Role.Jungle]: 0,
    [Role.Middle]: 0,
    [Role.Bottom]: 0,
    [Role.Support]: 0,
});

function clampWinrate(p: number) {
    if (!Number.isFinite(p)) return 0.5;
    return Math.min(CLAMP_PROB_MAX, Math.max(CLAMP_PROB_MIN, p));
}

/**
 * Computes pooled matchup log-odds delta (`actualLogit - expectedLogit`) and
 * pooled stats while preserving exact `delta(A,B) + delta(B,A) === 0` symmetry.
 */
export function computePooledMatchupDeltaLogit(
    winsA: number,
    gamesA: number,
    winsB: number,
    gamesB: number,
    baseLogitA: number,
    baseLogitB: number,
    tierLogitA: number,
    tierLogitB: number,
    relPriorGames: number,
) {
    const safeGamesA = Math.max(0, gamesA);
    const safeGamesB = Math.max(0, gamesB);
    const games = (safeGamesA + safeGamesB) / 2;
    if (games <= 0) {
        return { delta: 0, wins: 0, games: 0, adjWinrate: 0.5 };
    }

    const wins = (winsA + (safeGamesB - winsB)) / 2;
    const tierShift =
        safeGamesA > 0 && safeGamesB > 0
            ? 0.5 * (tierLogitA - tierLogitB)
            : safeGamesA > 0
              ? tierLogitA
              : -tierLogitB;
    const expectedLogit = tierShift + (baseLogitA - baseLogitB);
    const expectedWinrate = sigmoid(expectedLogit);
    const denom = games + relPriorGames;
    const adjWinrate =
        denom > 0
            ? (wins + relPriorGames * expectedWinrate) / denom
            : expectedWinrate;

    return {
        delta: logit(adjWinrate) - expectedLogit,
        wins,
        games,
        adjWinrate,
    };
}

/**
 * Computes pooled duo synergy log-odds delta (`actualLogit - expectedLogit`)
 * relative to same-team tier baseline winrate.
 */
export function computePooledDuoDeltaLogit(
    winsA: number,
    gamesA: number,
    winsB: number,
    gamesB: number,
    baseLogitA: number,
    baseLogitB: number,
    tierLogitA: number,
    tierLogitB: number,
    relPriorGames: number,
) {
    const safeGamesA = Math.max(0, gamesA);
    const safeGamesB = Math.max(0, gamesB);
    const games = (safeGamesA + safeGamesB) / 2;
    if (games <= 0) {
        return { delta: 0, wins: 0, games: 0, adjWinrate: 0.5 };
    }

    const wins = (winsA + winsB) / 2;
    const expectedLogit =
        0.5 * (tierLogitA + tierLogitB) + baseLogitA + baseLogitB;
    const expectedWinrate = sigmoid(expectedLogit);
    const denom = games + relPriorGames;
    const adjWinrate =
        denom > 0
            ? (wins + relPriorGames * expectedWinrate) / denom
            : expectedWinrate;

    return {
        delta: logit(adjWinrate) - expectedLogit,
        wins,
        games,
        adjWinrate,
    };
}

export function getRoleTotals(dataset: Dataset): RoleTotals {
    const cached = roleTotalsCache.get(dataset);
    if (cached) return cached;

    const totals = defaultRoleRecord();
    for (const champion of Object.values(dataset.championData)) {
        for (const role of ROLES) {
            const games = champion.statsByRole[role]?.games ?? 0;
            if (games > 0) {
                totals[role] += games;
            }
        }
    }

    roleTotalsCache.set(dataset, totals);
    return totals;
}

/**
 * Computes empirical pickrate-weighted average winrate per role from `dataset`,
 * falling back to the global weighted average for any role without games.
 */
export function getRoleTierAvgWinrates(dataset: Dataset): RoleTierAvgWinrates {
    const cached = roleTierAvgCache.get(dataset);
    if (cached) return cached;

    const winsByRole = defaultRoleRecord();
    const gamesByRole = defaultRoleRecord();
    let globalWins = 0;
    let globalGames = 0;

    for (const champion of Object.values(dataset.championData)) {
        for (const role of ROLES) {
            const stats = champion.statsByRole[role];
            if (!stats || stats.games <= 0) continue;
            winsByRole[role] += stats.wins;
            gamesByRole[role] += stats.games;
            globalWins += stats.wins;
            globalGames += stats.games;
        }
    }

    const globalAvg =
        globalGames > 0 ? clampWinrate(globalWins / globalGames) : 0.5;
    const avgByRole = defaultRoleRecord();
    for (const role of ROLES) {
        avgByRole[role] =
            gamesByRole[role] > 0
                ? clampWinrate(winsByRole[role] / gamesByRole[role])
                : globalAvg;
    }

    roleTierAvgCache.set(dataset, avgByRole);
    return avgByRole;
}

function computeWeightedCvar(
    samples: { loss: number; weight: number }[],
    tailFraction: number,
) {
    let totalWeight = 0;
    for (const s of samples) {
        if (s.weight > 0) totalWeight += s.weight;
    }
    if (totalWeight <= 0) return 0;

    samples.sort((a, b) => b.loss - a.loss);
    const tailBudget = Math.max(1e-9, tailFraction * totalWeight);
    let covered = 0;
    let weightedLoss = 0;

    for (const s of samples) {
        if (s.weight <= 0) continue;
        const remaining = tailBudget - covered;
        if (remaining <= 0) break;
        const take = Math.min(s.weight, remaining);
        weightedLoss += take * s.loss;
        covered += take;
    }

    return covered > 0 ? weightedLoss / covered : 0;
}

/**
 * Computes zero-sum matchup/duo log-odds offsets and coverage-adjusted CVaR
 * blind-pick risk for every `(champion, role)` pair in `dataset`.
 */
export function getPairCalibration(
    dataset: Dataset,
    kLane = PAIR_RELIABILITY_K_LANE,
    kCross = PAIR_RELIABILITY_K_CROSS,
): PairCalibration {
    let byParams = pairCalibrationCache.get(dataset);
    if (!byParams) {
        byParams = new Map();
        pairCalibrationCache.set(dataset, byParams);
    }

    const cacheKey = `${kLane}:${kCross}`;
    const cached = byParams.get(cacheKey);
    if (cached) return cached;

    const roleTotals = getRoleTotals(dataset);
    const roleTierAvgWinrates = getRoleTierAvgWinrates(dataset);
    const tierLogits = {
        [Role.Top]: logit(roleTierAvgWinrates[Role.Top]),
        [Role.Jungle]: logit(roleTierAvgWinrates[Role.Jungle]),
        [Role.Middle]: logit(roleTierAvgWinrates[Role.Middle]),
        [Role.Bottom]: logit(roleTierAvgWinrates[Role.Bottom]),
        [Role.Support]: logit(roleTierAvgWinrates[Role.Support]),
    };

    const matchupOffsets = new Map<string, Record<Role, number>>();
    const duoOffsets = new Map<string, Record<Role, number>>();
    const blindPickRisk = new Map<string, Record<Role, number>>();
    const matchupCoverage = new Map<string, Record<Role, number>>();

    type DirectLanePair = {
        opponent: ActiveEntry;
        shrunkDelta: number;
        rel: number;
        games: number;
    };

    type ActiveEntry = {
        championKey: string;
        role: Role;
        prob: number;
        rawPrPct: number;
        effectivePrPct: number;
        tierLogit: number;
        baseLogit: number;
        rawMatchupBias: number;
        rawDuoBias: number;
        matchupWeightSum: number;
        duoWeightSum: number;
        directLanePairs: DirectLanePair[];
        coverage: number;
        rawBlindRisk: number;
    };

    const activeEntries: ActiveEntry[] = [];
    const entriesByRole: Record<Role, ActiveEntry[]> = {
        [Role.Top]: [],
        [Role.Jungle]: [],
        [Role.Middle]: [],
        [Role.Bottom]: [],
        [Role.Support]: [],
    };
    const entryLookup = new Map<string, Record<Role, ActiveEntry | undefined>>();

    for (const [championKey, champion] of Object.entries(dataset.championData)) {
        const byRole: Record<Role, ActiveEntry | undefined> = {
            [Role.Top]: undefined,
            [Role.Jungle]: undefined,
            [Role.Middle]: undefined,
            [Role.Bottom]: undefined,
            [Role.Support]: undefined,
        };
        entryLookup.set(championKey, byRole);
        matchupOffsets.set(championKey, defaultRoleRecord());
        duoOffsets.set(championKey, defaultRoleRecord());
        blindPickRisk.set(championKey, defaultRoleRecord());
        matchupCoverage.set(championKey, defaultRoleRecord());

        for (const role of ROLES) {
            const stats = champion.statsByRole[role];
            const roleTotal = roleTotals[role];
            if (!stats || stats.games <= 0 || roleTotal <= 0) continue;

            const prob = stats.games / roleTotal;
            const rawPrPct = prob * 200;
            const banRate = Math.min(1, Math.max(0, stats.banRate ?? 0));
            const effectivePrPct = rawPrPct / Math.max(0.15, 1 - banRate);
            const tierLogit = tierLogits[role];

            const entry: ActiveEntry = {
                championKey,
                role,
                prob,
                rawPrPct,
                effectivePrPct,
                tierLogit,
                baseLogit: logit(stats.wins / stats.games) - tierLogit,
                rawMatchupBias: 0,
                rawDuoBias: 0,
                matchupWeightSum: 0,
                duoWeightSum: 0,
                directLanePairs: [],
                coverage: 1,
                rawBlindRisk: 0,
            };
            byRole[role] = entry;
            entriesByRole[role].push(entry);
            activeEntries.push(entry);
        }
    }

    for (const a of activeEntries) {
        const statsA = dataset.championData[a.championKey]?.statsByRole[a.role];
        if (!statsA) continue;

        let mSum = 0;
        let mWeight = 0;
        for (const er of ROLES) {
            const isDirectLane = er === a.role;
            for (const b of entriesByRole[er]) {
                if (isDirectLane && b.championKey === a.championKey) continue;
                if (b.championKey === a.championKey) continue;

                const m1 = statsA.matchup?.[er]?.[b.championKey];
                const m2 =
                    dataset.championData[b.championKey]?.statsByRole[er]
                        ?.matchup?.[a.role]?.[a.championKey];
                const { delta, games } = computePooledMatchupDeltaLogit(
                    m1?.wins ?? 0,
                    m1?.games ?? 0,
                    m2?.wins ?? 0,
                    m2?.games ?? 0,
                    a.baseLogit,
                    b.baseLogit,
                    a.tierLogit,
                    b.tierLogit,
                    PAIR_SMALL_SAMPLE_PRIOR,
                );

                const rel = getPairReliability(
                    games,
                    isDirectLane,
                    kLane,
                    kCross,
                );
                const shrunkDelta = delta * rel;

                if (isDirectLane) {
                    a.directLanePairs.push({
                        opponent: b,
                        shrunkDelta,
                        rel,
                        games,
                    });
                }

                if (games > 0 && rel > 0) {
                    const pairWeight = b.prob * rel;
                    mSum += pairWeight * delta;
                    mWeight += pairWeight;
                }
            }
        }
        a.rawMatchupBias = mWeight > 0 ? mSum / mWeight : 0;
        a.matchupWeightSum = mWeight;

        let dSum = 0;
        let dWeight = 0;
        for (const ar of ROLES) {
            if (ar === a.role) continue;
            const allySynergies = statsA.synergy?.[ar];
            if (!allySynergies) continue;

            const isBotDuo = isDirectDuoPair(a.role, ar);
            for (const [ak, d1] of Object.entries(allySynergies)) {
                if (ak === a.championKey) continue;
                const b = entryLookup.get(ak)?.[ar];
                if (!b) continue;

                const d2 =
                    dataset.championData[ak]?.statsByRole[ar]?.synergy?.[
                        a.role
                    ]?.[a.championKey];
                const { delta, games } = computePooledDuoDeltaLogit(
                    d1?.wins ?? 0,
                    d1?.games ?? 0,
                    d2?.wins ?? 0,
                    d2?.games ?? 0,
                    a.baseLogit,
                    b.baseLogit,
                    a.tierLogit,
                    b.tierLogit,
                    PAIR_SMALL_SAMPLE_PRIOR,
                );
                if (games <= 0) continue;

                const rel = getPairReliability(games, isBotDuo, kLane, kCross);
                if (rel > 0) {
                    const pairWeight = b.prob * rel;
                    dSum += pairWeight * delta;
                    dWeight += pairWeight;
                }
            }
        }
        a.rawDuoBias = dWeight > 0 ? dSum / dWeight : 0;
        a.duoWeightSum = dWeight;
    }

    // Center matchup & duo log-odds offsets via O(activeEntries) Jacobi passes
    // so pickrate-weighted expected matchup and duo deltas converge to 0.
    const mOff = new Map<ActiveEntry, number>();
    const dOff = new Map<ActiveEntry, number>();
    for (const a of activeEntries) {
        mOff.set(a, a.rawMatchupBias);
        dOff.set(a, a.rawDuoBias * 0.5);
    }

    const roleProbSum = defaultRoleRecord();
    for (const a of activeEntries) {
        roleProbSum[a.role] += a.prob;
    }
    const totalProbSum = ROLES.reduce<number>(
        (sum, r) => sum + roleProbSum[r],
        0,
    );

    for (let iter = 0; iter < 5; iter++) {
        const mRoleWeightedSum = defaultRoleRecord();
        const dRoleWeightedSum = defaultRoleRecord();
        for (const a of activeEntries) {
            mRoleWeightedSum[a.role] += a.prob * (mOff.get(a) ?? 0);
            dRoleWeightedSum[a.role] += a.prob * (dOff.get(a) ?? 0);
        }

        const totalMWeighted = ROLES.reduce<number>(
            (sum, r) => sum + mRoleWeightedSum[r],
            0,
        );
        const totalDWeighted = ROLES.reduce<number>(
            (sum, r) => sum + dRoleWeightedSum[r],
            0,
        );

        const mGlobalMean =
            totalProbSum > 0 ? totalMWeighted / totalProbSum : 0;

        const nextM = new Map<ActiveEntry, number>();
        const nextD = new Map<ActiveEntry, number>();

        for (const a of activeEntries) {
            if (a.matchupWeightSum > 0) {
                const curM = mOff.get(a) ?? 0;
                const otherMProb = totalProbSum - a.prob;
                const avgOtherM =
                    otherMProb > 0
                        ? (totalMWeighted - a.prob * curM) / otherMProb
                        : 0;
                const mResidual = a.rawMatchupBias - curM + avgOtherM;
                nextM.set(a, curM + 0.5 * mResidual - 0.5 * mGlobalMean);
            } else {
                nextM.set(a, 0);
            }

            if (a.duoWeightSum > 0) {
                const curD = dOff.get(a) ?? 0;
                const otherDProb = totalProbSum - roleProbSum[a.role];
                const avgOtherD =
                    otherDProb > 0
                        ? (totalDWeighted - dRoleWeightedSum[a.role]) /
                          otherDProb
                        : 0;
                const dResidual = a.rawDuoBias - curD - avgOtherD;
                nextD.set(a, curD + 0.5 * dResidual);
            } else {
                nextD.set(a, 0);
            }
        }

        for (const a of activeEntries) {
            mOff.set(a, nextM.get(a) ?? 0);
            dOff.set(a, nextD.get(a) ?? 0);
        }
    }

    for (const a of activeEntries) {
        const offsetA = mOff.get(a) ?? 0;
        matchupOffsets.get(a.championKey)![a.role] = offsetA;
        duoOffsets.get(a.championKey)![a.role] = dOff.get(a) ?? 0;

        let covNum = 0;
        let covDen = 0;
        const counterSamples: { loss: number; weight: number }[] = [];

        for (const {
            opponent,
            shrunkDelta,
            rel,
            games,
        } of a.directLanePairs) {
            const oppWeight =
                opponent.effectivePrPct > 0
                    ? opponent.effectivePrPct
                    : opponent.prob * 200;
            covDen += oppWeight;
            covNum += oppWeight * rel;

            if (games > 0) {
                const offsetB = mOff.get(opponent) ?? 0;
                const calibratedDelta = shrunkDelta - rel * (offsetA - offsetB);
                counterSamples.push({
                    loss: Math.max(0, -calibratedDelta),
                    weight: oppWeight,
                });
            }
        }

        a.coverage = covDen > 0 ? covNum / covDen : 1;
        a.rawBlindRisk = computeWeightedCvar(
            counterSamples,
            BLIND_PICK_TAIL_FRACTION,
        );
    }

    for (const role of ROLES) {
        const inRole = entriesByRole[role];
        if (inRole.length === 0) continue;

        const wellSampled = inRole.filter(
            (e) => e.rawPrPct >= WELL_SAMPLED_MIN_PR_PCT,
        );
        const baselinePool = wellSampled.length > 0 ? wellSampled : inRole;
        const roleAvgBlindPickRisk =
            baselinePool.reduce((sum, e) => sum + e.rawBlindRisk, 0) /
            baselinePool.length;

        for (const a of inRole) {
            const effectiveBlindPickRisk =
                a.coverage * a.rawBlindRisk +
                (1 - a.coverage) * (1.1 * roleAvgBlindPickRisk);
            blindPickRisk.get(a.championKey)![role] = effectiveBlindPickRisk;
            matchupCoverage.get(a.championKey)![role] = a.coverage;
        }
    }

    const calibration: PairCalibration = {
        roleTotals,
        roleTierAvgWinrates,
        matchupOffsets,
        duoOffsets,
        blindPickRisk,
        matchupCoverage,
    };
    byParams.set(cacheKey, calibration);
    return calibration;
}
