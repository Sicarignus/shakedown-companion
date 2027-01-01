import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { logit, logitToRating, ratingToLogit, sigmoid } from "../rating/ratings";
import {
    AnalyzeChampionResult,
    AnalyzeDraftConfig,
    AnalyzeDuoResult,
    AnalyzeMatchupResult,
    DraftResult,
    ScoreBreakdown,
    analyzeDraft,
} from "./analysis";

export const FLEX_MIN_COMP_PROB = 0.05;
export const FLEX_MAX_COMPS = 6;

export type WeightedTeamComp = {
    comp: Map<Role, string>;
    weight: number; // normalized, sum === 1
};

export type WeightedTeamCompPair = {
    team: Map<Role, string>;
    enemy: Map<Role, string>;
    weight: number; // normalized, sum === 1
};

export type RoleWeight = {
    role: Role;
    probability: number; // in (0, 1]
};

export type FlexRoleWeightsMap = {
    ally?: Record<string, RoleWeight[]>;
    enemy?: Record<string, RoleWeight[]>;
};

export type SelectWeightedTeamCompsOptions = {
    minProb?: number;
    maxComps?: number;
    requireFreeRole?: Role;
    fallbackComp?: Map<Role, string>;
};

export type CombineWeightedTeamCompPairsOptions = {
    minProb?: number;
    maxComps?: number;
};

export type AnalyzeWeightedDraftOptions = {
    focusChampionKey?: string;
    focusRole?: Role;
};

export type WeightedDraftResult = {
    draftResult: DraftResult;
    flexRoleWeights: FlexRoleWeightsMap;
};

const WEIGHT_TIE_EPS = 1e-12;

export function serializeCompKey(comp: Map<Role, string>): string {
    return [...comp.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([role, key]) => `${role}:${key}`)
        .join("|");
}

function compareStrings(a: string, b: string) {
    return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeWeights<T extends { weight: number }>(items: T[]): T[] {
    if (items.length === 0) return [];
    if (items.length === 1) {
        return [{ ...items[0]!, weight: 1 }];
    }
    const sum = items.reduce((acc, item) => acc + item.weight, 0);
    if (sum <= 0 || !Number.isFinite(sum)) {
        const uniform = 1 / items.length;
        return items.map((item) => ({ ...item, weight: uniform }));
    }
    return items.map((item) => ({ ...item, weight: item.weight / sum }));
}

export function selectWeightedTeamComps(
    comps: ReadonlyArray<readonly [Map<Role, string>, number]>,
    options?: SelectWeightedTeamCompsOptions,
): WeightedTeamComp[] {
    const minProb = options?.minProb ?? FLEX_MIN_COMP_PROB;
    const maxComps = Math.max(1, options?.maxComps ?? FLEX_MAX_COMPS);
    const requireFreeRole = options?.requireFreeRole;

    // Filter requireFreeRole FIRST on the raw un-capped comps before normalizing/thresholding/capping.
    const eligible = comps.filter(([comp, p]) => {
        if (!Number.isFinite(p) || p <= 0) return false;
        if (requireFreeRole !== undefined && comp.has(requireFreeRole)) {
            return false;
        }
        return true;
    });

    const totalProb = eligible.reduce((sum, [, p]) => sum + p, 0);
    if (eligible.length === 0 || totalProb <= 0) {
        return [{ comp: new Map(options?.fallbackComp ?? []), weight: 1 }];
    }

    const merged = new Map<
        string,
        { comp: Map<Role, string>; prob: number; key: string }
    >();
    for (const [comp, p] of eligible) {
        const normP = p / totalProb;
        const key = serializeCompKey(comp);
        const existing = merged.get(key);
        if (existing) {
            existing.prob += normP;
        } else {
            merged.set(key, { comp: new Map(comp), prob: normP, key });
        }
    }

    const sorted = [...merged.values()].sort((a, b) => {
        if (Math.abs(b.prob - a.prob) > WEIGHT_TIE_EPS) {
            return b.prob - a.prob;
        }
        return compareStrings(a.key, b.key);
    });

    let kept = sorted.filter((entry) => entry.prob >= minProb);
    if (kept.length === 0) {
        kept = [sorted[0]!];
    }
    kept = kept.slice(0, maxComps);

    return normalizeWeights(
        kept.map((entry) => ({
            comp: entry.comp,
            weight: entry.prob,
        })),
    );
}

function stripExcludedKeys(
    comp: Map<Role, string>,
    excludedKeys?: ReadonlySet<string>,
) {
    const clean = new Map<Role, string>();
    const seen = new Set<string>();

    for (const [role, key] of comp) {
        if (!key) continue;
        if (excludedKeys?.has(key)) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        clean.set(role, key);
    }

    return clean;
}

export function stripAndMergeWeightedComps(
    comps: ReadonlyArray<WeightedTeamComp>,
    excludedKeys?: ReadonlySet<string>,
    transform?: (comp: Map<Role, string>) => Map<Role, string>,
): WeightedTeamComp[] {
    if (comps.length === 0) return [];

    const merged = new Map<
        string,
        { comp: Map<Role, string>; weight: number; key: string }
    >();

    for (const entry of comps) {
        if (!Number.isFinite(entry.weight) || entry.weight <= 0) continue;
        const stripped = stripExcludedKeys(entry.comp, excludedKeys);
        const transformed = transform ? transform(stripped) : stripped;
        const key = serializeCompKey(transformed);
        const existing = merged.get(key);
        if (existing) {
            existing.weight += entry.weight;
        } else {
            merged.set(key, {
                comp: new Map(transformed),
                weight: entry.weight,
                key,
            });
        }
    }

    if (merged.size === 0) {
        return [{ comp: new Map(), weight: 1 }];
    }

    const sorted = [...merged.values()].sort((a, b) => {
        if (Math.abs(b.weight - a.weight) > WEIGHT_TIE_EPS) {
            return b.weight - a.weight;
        }
        return compareStrings(a.key, b.key);
    });

    return normalizeWeights(
        sorted.map((entry) => ({ comp: entry.comp, weight: entry.weight })),
    );
}

export function combineWeightedTeamCompPairs(
    teamComps: ReadonlyArray<WeightedTeamComp>,
    enemyComps: ReadonlyArray<WeightedTeamComp>,
    options?: CombineWeightedTeamCompPairsOptions,
): WeightedTeamCompPair[] {
    const safeTeam =
        teamComps.length > 0 ? teamComps : [{ comp: new Map(), weight: 1 }];
    const safeEnemy =
        enemyComps.length > 0 ? enemyComps : [{ comp: new Map(), weight: 1 }];

    if (safeTeam.length === 1 && safeEnemy.length === 1) {
        return [
            {
                team: safeTeam[0]!.comp,
                enemy: safeEnemy[0]!.comp,
                weight: 1,
            },
        ];
    }

    const minProb = options?.minProb ?? FLEX_MIN_COMP_PROB;
    const maxComps = Math.max(1, options?.maxComps ?? FLEX_MAX_COMPS);

    const pairs: {
        team: Map<Role, string>;
        enemy: Map<Role, string>;
        weight: number;
        teamKey: string;
        enemyKey: string;
        unorderedMin: string;
        unorderedMax: string;
    }[] = [];

    for (const t of safeTeam) {
        if (!Number.isFinite(t.weight) || t.weight <= 0) continue;
        const teamKey = serializeCompKey(t.comp);
        for (const e of safeEnemy) {
            if (!Number.isFinite(e.weight) || e.weight <= 0) continue;
            const enemyKey = serializeCompKey(e.comp);
            const [unorderedMin, unorderedMax] =
                teamKey <= enemyKey
                    ? [teamKey, enemyKey]
                    : [enemyKey, teamKey];
            pairs.push({
                team: t.comp,
                enemy: e.comp,
                weight: t.weight * e.weight,
                teamKey,
                enemyKey,
                unorderedMin,
                unorderedMax,
            });
        }
    }

    if (pairs.length === 0) {
        return [{ team: new Map(), enemy: new Map(), weight: 1 }];
    }

    // Symmetric deterministic tie-breaker so swapping team/enemy chooses identical unordered pairs on ties.
    pairs.sort((a, b) => {
        if (Math.abs(b.weight - a.weight) > WEIGHT_TIE_EPS) {
            return b.weight - a.weight;
        }
        const minCmp = compareStrings(a.unorderedMin, b.unorderedMin);
        if (minCmp !== 0) return minCmp;
        const maxCmp = compareStrings(a.unorderedMax, b.unorderedMax);
        if (maxCmp !== 0) return maxCmp;
        const teamCmp = compareStrings(a.teamKey, b.teamKey);
        if (teamCmp !== 0) return teamCmp;
        return compareStrings(a.enemyKey, b.enemyKey);
    });

    let kept = pairs.filter((pair) => pair.weight >= minProb);
    if (kept.length === 0) {
        kept = [pairs[0]!];
    }
    kept = kept.slice(0, maxComps);

    return normalizeWeights(
        kept.map((pair) => ({
            team: pair.team,
            enemy: pair.enemy,
            weight: pair.weight,
        })),
    );
}

function pickHighestWeightRole(weights: Map<Role, number>, fallback: Role): Role {
    let bestRole = fallback;
    let bestWeight = -1;
    for (const [role, weight] of weights) {
        if (
            weight > bestWeight + WEIGHT_TIE_EPS ||
            (Math.abs(weight - bestWeight) <= WEIGHT_TIE_EPS && role < bestRole)
        ) {
            bestWeight = weight;
            bestRole = role;
        }
    }
    return bestRole;
}

function accumulateRoleWeight(
    target: Map<string, Map<Role, number>>,
    championKey: string,
    role: Role,
    weight: number,
) {
    let byRole = target.get(championKey);
    if (!byRole) {
        byRole = new Map();
        target.set(championKey, byRole);
    }
    byRole.set(role, (byRole.get(role) ?? 0) + weight);
}

function extractMultiRoleRecord(
    counts: Map<string, Map<Role, number>>,
): Record<string, RoleWeight[]> | undefined {
    let record: Record<string, RoleWeight[]> | undefined;
    for (const [championKey, byRole] of counts) {
        if (byRole.size < 2) continue;
        const weights = [...byRole.entries()]
            .filter(([, prob]) => prob > 0)
            .sort((a, b) => {
                if (Math.abs(b[1] - a[1]) > WEIGHT_TIE_EPS) {
                    return b[1] - a[1];
                }
                return a[0] - b[0];
            })
            .map(([role, probability]) => ({ role, probability }));
        if (weights.length < 2) continue;
        if (!record) record = {};
        record[championKey] = weights;
    }
    return record;
}

type ChampAccum = {
    championKey: string;
    roleWeights: Map<Role, number>;
    fallbackRole: Role;
    rating: number;
    observedWinrate: number;
    blindPickRisk: number;
    blindPickRating: number;
    wins: number;
    games: number;
    pickratePct: number;
};

type MatchupAccum = {
    championKeyA: string;
    championKeyB: string;
    roleAWeights: Map<Role, number>;
    roleBWeights: Map<Role, number>;
    fallbackRoleA: Role;
    fallbackRoleB: Role;
    rating: number;
    rawRating: number;
    weight: number;
    wins: number;
    games: number;
};

type DuoAccum = {
    championKeyA: string;
    championKeyB: string;
    roleAWeights: Map<Role, number>;
    roleBWeights: Map<Role, number>;
    fallbackRoleA: Role;
    fallbackRoleB: Role;
    rating: number;
    rawRating: number;
    weight: number;
    wins: number;
    games: number;
};

function addRoleWeight(map: Map<Role, number>, role: Role, weight: number) {
    map.set(role, (map.get(role) ?? 0) + weight);
}

function consolidateChampions(
    weightedResults: ReadonlyArray<{ result: DraftResult; weight: number }>,
    side: "allyChampionRating" | "enemyChampionRating",
) {
    const byKey = new Map<string, ChampAccum>();
    for (const { result, weight } of weightedResults) {
        for (const c of result[side].championResults) {
            let acc = byKey.get(c.championKey);
            if (!acc) {
                acc = {
                    championKey: c.championKey,
                    roleWeights: new Map(),
                    fallbackRole: c.role,
                    rating: 0,
                    observedWinrate: 0,
                    blindPickRisk: 0,
                    blindPickRating: 0,
                    wins: 0,
                    games: 0,
                    pickratePct: 0,
                };
                byKey.set(c.championKey, acc);
            }
            addRoleWeight(acc.roleWeights, c.role, weight);
            acc.rating += weight * c.rating;
            acc.observedWinrate += weight * c.observedWinrate;
            acc.blindPickRisk += weight * c.blindPickRisk;
            acc.blindPickRating += weight * c.blindPickRating;
            acc.wins += weight * c.wins;
            acc.games += weight * c.games;
            acc.pickratePct += weight * c.pickratePct;
        }
    }

    const championResults: AnalyzeChampionResult[] = [...byKey.values()].map(
        (acc) => ({
            role: pickHighestWeightRole(acc.roleWeights, acc.fallbackRole),
            championKey: acc.championKey,
            rating: acc.rating,
            observedWinrate: acc.observedWinrate,
            blindPickRisk: acc.blindPickRisk,
            blindPickRating: acc.blindPickRating,
            wins: Math.round(acc.wins),
            games: Math.round(acc.games),
            pickratePct: acc.pickratePct,
        }),
    );

    const totalRating = championResults.reduce((sum, c) => sum + c.rating, 0);
    return { championResults, totalRating };
}

function consolidateMatchups(
    weightedResults: ReadonlyArray<{ result: DraftResult; weight: number }>,
) {
    const byPair = new Map<string, MatchupAccum>();
    for (const { result, weight } of weightedResults) {
        for (const m of result.matchupRating.matchupResults) {
            const pairKey = `${m.championKeyA}|${m.championKeyB}`;
            let acc = byPair.get(pairKey);
            if (!acc) {
                acc = {
                    championKeyA: m.championKeyA,
                    championKeyB: m.championKeyB,
                    roleAWeights: new Map(),
                    roleBWeights: new Map(),
                    fallbackRoleA: m.roleA,
                    fallbackRoleB: m.roleB,
                    rating: 0,
                    rawRating: 0,
                    weight: 0,
                    wins: 0,
                    games: 0,
                };
                byPair.set(pairKey, acc);
            }
            addRoleWeight(acc.roleAWeights, m.roleA, weight);
            addRoleWeight(acc.roleBWeights, m.roleB, weight);
            acc.rating += weight * m.rating;
            acc.rawRating += weight * m.rawRating;
            acc.weight += weight * m.weight;
            acc.wins += weight * m.wins;
            acc.games += weight * m.games;
        }
    }

    const matchupResults: AnalyzeMatchupResult[] = [...byPair.values()].map(
        (acc) => ({
            roleA: pickHighestWeightRole(acc.roleAWeights, acc.fallbackRoleA),
            championKeyA: acc.championKeyA,
            roleB: pickHighestWeightRole(acc.roleBWeights, acc.fallbackRoleB),
            championKeyB: acc.championKeyB,
            rating: acc.rating,
            rawRating: acc.rawRating,
            weight: acc.weight,
            wins: Math.round(acc.wins),
            games: Math.round(acc.games),
        }),
    );

    const totalRating = matchupResults.reduce((sum, m) => sum + m.rating, 0);
    return { matchupResults, totalRating };
}

function consolidateDuos(
    weightedResults: ReadonlyArray<{ result: DraftResult; weight: number }>,
    side: "allyDuoRating" | "enemyDuoRating",
) {
    const byPair = new Map<string, DuoAccum>();
    for (const { result, weight } of weightedResults) {
        for (const d of result[side].duoResults) {
            const flip = d.championKeyB < d.championKeyA;
            const keyA = flip ? d.championKeyB : d.championKeyA;
            const keyB = flip ? d.championKeyA : d.championKeyB;
            const roleA = flip ? d.roleB : d.roleA;
            const roleB = flip ? d.roleA : d.roleB;
            const pairKey = `${keyA}|${keyB}`;

            let acc = byPair.get(pairKey);
            if (!acc) {
                acc = {
                    championKeyA: keyA,
                    championKeyB: keyB,
                    roleAWeights: new Map(),
                    roleBWeights: new Map(),
                    fallbackRoleA: roleA,
                    fallbackRoleB: roleB,
                    rating: 0,
                    rawRating: 0,
                    weight: 0,
                    wins: 0,
                    games: 0,
                };
                byPair.set(pairKey, acc);
            }
            addRoleWeight(acc.roleAWeights, roleA, weight);
            addRoleWeight(acc.roleBWeights, roleB, weight);
            acc.rating += weight * d.rating;
            acc.rawRating += weight * d.rawRating;
            acc.weight += weight * d.weight;
            acc.wins += weight * d.wins;
            acc.games += weight * d.games;
        }
    }

    const duoResults: AnalyzeDuoResult[] = [...byPair.values()].map((acc) => {
        const resolvedRoleA = pickHighestWeightRole(
            acc.roleAWeights,
            acc.fallbackRoleA,
        );
        const resolvedRoleB = pickHighestWeightRole(
            acc.roleBWeights,
            acc.fallbackRoleB,
        );
        const swap = resolvedRoleB < resolvedRoleA;
        return {
            roleA: swap ? resolvedRoleB : resolvedRoleA,
            championKeyA: swap ? acc.championKeyB : acc.championKeyA,
            roleB: swap ? resolvedRoleA : resolvedRoleB,
            championKeyB: swap ? acc.championKeyA : acc.championKeyB,
            rating: acc.rating,
            rawRating: acc.rawRating,
            weight: acc.weight,
            wins: Math.round(acc.wins),
            games: Math.round(acc.games),
        };
    });

    const totalRating = duoResults.reduce((sum, d) => sum + d.rating, 0);
    return { duoResults, totalRating };
}

function applyFocusTargetSecantProjection(
    weightedResults: ReadonlyArray<{ result: DraftResult; weight: number }>,
    focusChampionKey: string,
    allyChampionRating: {
        championResults: AnalyzeChampionResult[];
        totalRating: number;
    },
    matchupRating: {
        matchupResults: AnalyzeMatchupResult[];
        totalRating: number;
    },
    allyDuoRating: {
        duoResults: AnalyzeDuoResult[];
        totalRating: number;
    },
) {
    let avgSlotScore = 0;
    let ppBase = 0;
    let ppBp = 0;
    const ppMuByEnemy = new Map<string, number>();
    const ppDuoHalfByAlly = new Map<string, number>();

    for (const { result, weight } of weightedResults) {
        const champResult = result.allyChampionRating.championResults.find(
            (r) => r.championKey === focusChampionKey,
        );
        const baseK = champResult?.rating ?? 0;
        const bpK = champResult?.blindPickRating ?? 0;
        const matchupsK = result.matchupRating.matchupResults.filter(
            (m) =>
                m.championKeyA === focusChampionKey ||
                m.championKeyB === focusChampionKey,
        );
        const duosK = result.allyDuoRating.duoResults.filter(
            (d) =>
                d.championKeyA === focusChampionKey ||
                d.championKeyB === focusChampionKey,
        );

        const muK = matchupsK.reduce((acc, m) => acc + m.rating, 0);
        const duoK = duosK.reduce((acc, d) => acc + d.rating / 2, 0);

        const slotLogitK = ratingToLogit(baseK + muK + duoK + bpK);
        const slotScoreK = sigmoid(slotLogitK) * 100;
        const secantK =
            Math.abs(slotLogitK) > 1e-9 ? (slotScoreK - 50) / slotLogitK : 25;

        avgSlotScore += weight * slotScoreK;
        ppBase += weight * (ratingToLogit(baseK) * secantK);
        ppBp += weight * (ratingToLogit(bpK) * secantK);

        for (const m of matchupsK) {
            const enemyKey =
                m.championKeyA === focusChampionKey
                    ? m.championKeyB
                    : m.championKeyA;
            ppMuByEnemy.set(
                enemyKey,
                (ppMuByEnemy.get(enemyKey) ?? 0) +
                    weight * (ratingToLogit(m.rating) * secantK),
            );
        }

        for (const d of duosK) {
            const otherKey =
                d.championKeyA === focusChampionKey
                    ? d.championKeyB
                    : d.championKeyA;
            ppDuoHalfByAlly.set(
                otherKey,
                (ppDuoHalfByAlly.get(otherKey) ?? 0) +
                    weight * (ratingToLogit(d.rating / 2) * secantK),
            );
        }
    }

    const zTarget = logit(avgSlotScore / 100);
    const sTarget =
        Math.abs(zTarget) > 1e-9 ? (avgSlotScore - 50) / zTarget : 25;

    const focusChamp = allyChampionRating.championResults.find(
        (c) => c.championKey === focusChampionKey,
    );
    if (focusChamp) {
        focusChamp.rating = logitToRating(ppBase / sTarget);
        focusChamp.blindPickRating = logitToRating(ppBp / sTarget);
        allyChampionRating.totalRating =
            allyChampionRating.championResults.reduce(
                (sum, c) => sum + c.rating,
                0,
            );
    }

    for (const m of matchupRating.matchupResults) {
        if (m.championKeyA === focusChampionKey) {
            const ppMu = ppMuByEnemy.get(m.championKeyB);
            if (ppMu !== undefined) {
                m.rating = logitToRating(ppMu / sTarget);
            }
        } else if (m.championKeyB === focusChampionKey) {
            const ppMu = ppMuByEnemy.get(m.championKeyA);
            if (ppMu !== undefined) {
                m.rating = logitToRating(ppMu / sTarget);
            }
        }
    }
    matchupRating.totalRating = matchupRating.matchupResults.reduce(
        (sum, m) => sum + m.rating,
        0,
    );

    for (const d of allyDuoRating.duoResults) {
        if (
            d.championKeyA === focusChampionKey ||
            d.championKeyB === focusChampionKey
        ) {
            const otherKey =
                d.championKeyA === focusChampionKey
                    ? d.championKeyB
                    : d.championKeyA;
            const ppDuoHalf = ppDuoHalfByAlly.get(otherKey);
            if (ppDuoHalf !== undefined) {
                // Factor 2 cancels `/ 2` in getSlotScoreBreakdown and extractRoleThreatDetails.
                d.rating = 2 * logitToRating(ppDuoHalf / sTarget);
            }
        }
    }
    allyDuoRating.totalRating = allyDuoRating.duoResults.reduce(
        (sum, d) => sum + d.rating,
        0,
    );
}

/**
 * Evaluates a draft across one or more normalized `(team, enemy)` role-assignment
 * pairs. Keeps the exact `analyzeDraft` parameter order (`dataset`, `fullDataset`).
 */
export function analyzeWeightedDraft(
    dataset: Dataset,
    fullDataset: Dataset,
    pairs: ReadonlyArray<WeightedTeamCompPair>,
    config: AnalyzeDraftConfig = {},
    options?: AnalyzeWeightedDraftOptions,
): WeightedDraftResult {
    if (pairs.length === 0) {
        return {
            draftResult: analyzeDraft(
                dataset,
                fullDataset,
                new Map(),
                new Map(),
                config,
            ),
            flexRoleWeights: {},
        };
    }

    if (pairs.length === 1) {
        return {
            draftResult: analyzeDraft(
                dataset,
                fullDataset,
                pairs[0]!.team,
                pairs[0]!.enemy,
                config,
            ),
            flexRoleWeights: {},
        };
    }

    const normalizedPairs = normalizeWeights(pairs.map((p) => ({ ...p })));
    const weightedResults = normalizedPairs.map((pair) => ({
        pair,
        weight: pair.weight,
        result: analyzeDraft(
            dataset,
            fullDataset,
            pair.team,
            pair.enemy,
            config,
        ),
    }));

    let winrate = 0;
    let observedWinrate = 0;
    let draftScore = 0;
    let allyBlindPickRating = 0;
    let enemyBlindPickRating = 0;
    const breakdown: ScoreBreakdown = {
        base: 0,
        matchups: 0,
        synergy: 0,
        blindPick: 0,
    };

    const allyRoleCounts = new Map<string, Map<Role, number>>();
    const enemyRoleCounts = new Map<string, Map<Role, number>>();

    for (const { pair, weight, result } of weightedResults) {
        winrate += weight * result.winrate;
        observedWinrate += weight * result.observedWinrate;
        draftScore += weight * result.draftScore;
        allyBlindPickRating += weight * result.allyBlindPickRating;
        enemyBlindPickRating += weight * result.enemyBlindPickRating;
        breakdown.base += weight * result.breakdown.base;
        breakdown.matchups += weight * result.breakdown.matchups;
        breakdown.synergy += weight * result.breakdown.synergy;
        breakdown.blindPick += weight * result.breakdown.blindPick;

        for (const [role, key] of pair.team) {
            accumulateRoleWeight(allyRoleCounts, key, role, weight);
        }
        for (const [role, key] of pair.enemy) {
            accumulateRoleWeight(enemyRoleCounts, key, role, weight);
        }
    }

    const totalRating = logitToRating(logit(winrate));

    const allyChampionRating = consolidateChampions(
        weightedResults,
        "allyChampionRating",
    );
    const enemyChampionRating = consolidateChampions(
        weightedResults,
        "enemyChampionRating",
    );
    const allyDuoRating = consolidateDuos(weightedResults, "allyDuoRating");
    const enemyDuoRating = consolidateDuos(weightedResults, "enemyDuoRating");
    const matchupRating = consolidateMatchups(weightedResults);

    if (options?.focusChampionKey) {
        applyFocusTargetSecantProjection(
            weightedResults,
            options.focusChampionKey,
            allyChampionRating,
            matchupRating,
            allyDuoRating,
        );
    }

    const allyFlex = extractMultiRoleRecord(allyRoleCounts);
    const enemyFlex = extractMultiRoleRecord(enemyRoleCounts);
    const flexRoleWeights: FlexRoleWeightsMap = {
        ...(allyFlex ? { ally: allyFlex } : {}),
        ...(enemyFlex ? { enemy: enemyFlex } : {}),
    };

    return {
        draftResult: {
            allyChampionRating,
            enemyChampionRating,
            allyDuoRating,
            enemyDuoRating,
            matchupRating,
            allyBlindPickRating,
            enemyBlindPickRating,
            totalRating,
            winrate,
            observedWinrate,
            draftScore,
            breakdown,
        },
        flexRoleWeights,
    };
}
