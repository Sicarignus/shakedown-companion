import {
    ROLES,
    defaultChampionRoleData,
    getChampionMatchPickratePct,
    getRoleTotals,
    type Dataset,
} from "../core-bridge";
import type { StoredMatch } from "../db";
import {
    ShadowEvaluator,
    shadowConfigFromMetaFocus,
} from "../shadow-evaluator";
import type { EvaluatedModelRecord } from "./baselines";
import {
    evaluateMetrics,
    wilsonScoreInterval,
    type EvaluationMetrics,
} from "./metrics";

export type SymmetrizedSideEval = {
    modelName: string;
    modelLabel: string;
    symmetrizedMetrics: EvaluationMetrics;
    blueFavored: {
        n: number;
        meanPred: number;
        empiricalWinrate: number;
        diff: number;
        logLoss: number;
        brier: number;
    };
    redFavored: {
        n: number;
        meanPred: number;
        empiricalWinrate: number;
        diff: number;
        logLoss: number;
        brier: number;
    };
};

export type BlueRedControlReport = {
    empiricalBlueWinrate: number;
    empiricalBlueWilsonLower: number;
    empiricalBlueWilsonUpper: number;
    symmetrizedModels: SymmetrizedSideEval[];
};

export type LowPickrateSegmentReport = {
    segmentName: string;
    segmentLabel: string;
    n: number;
    empiricalRate: number;
    models: {
        modelName: string;
        modelLabel: string;
        meanPred: number;
        residual: number; // meanPred - empiricalRate
        logLoss: number;
        brier: number;
        rocAuc: number;
    }[];
};

export type LowPickrateDiagnosticsReport = {
    totalAppearances: number;
    lt1PctAppearances: number;
    lt1PctAppearanceShare: number;
    matchesWithAnyLt1Pct: number;
    matchesWithNoLt1Pct: number;
    asymmetricHighWrLt1PctMatches: number;
    segments: LowPickrateSegmentReport[];
};

export type MetaBonusQuintileRow = {
    quintile: number;
    label: string;
    n: number;
    minDeltaMetaLogit: number;
    maxDeltaMetaLogit: number;
    meanDeltaMetaLogit: number;
    empiricalBlueWinrate: number;
    meanPredWithMeta: number;
    meanPredWithoutMeta: number;
    logLossWithMeta: number;
    logLossWithoutMeta: number;
    brierWithMeta: number;
    brierWithoutMeta: number;
};

export type TemporalQuartileRow = {
    quartile: number;
    label: string;
    n: number;
    minTs: number;
    maxTs: number;
    minIso: string;
    maxIso: string;
    blueWinrate: number;
    wilsonLower: number;
    wilsonUpper: number;
    prodBalancedLogLoss: number;
    prodBalancedBrier: number;
    prodBalancedRocAuc: number;
    prodBalancedEce: number;
    posthocLogLoss?: number;
    posthocBrier?: number;
};

export type SliceSummaryRow = {
    key: string;
    n: number;
    blueWinrate: number;
    wilsonLower: number;
    wilsonUpper: number;
    prodBalancedLogLoss: number;
    prodBalancedBrier: number;
    prodBalancedRocAuc: number;
};

export type SubgroupsReport = {
    blueRedControl: BlueRedControlReport;
    lowPickrateDiagnostics: LowPickrateDiagnosticsReport;
    metaBonusQuintiles: MetaBonusQuintileRow[];
    temporalQuartiles: TemporalQuartileRow[];
    byRegion: SliceSummaryRow[];
    byTier: SliceSummaryRow[];
};

function resolveChampPrAndWr(
    currentPatch: Dataset,
    thirtyDays: Dataset,
    currRoleTotals: ReturnType<typeof getRoleTotals>,
    fullRoleTotals: ReturnType<typeof getRoleTotals>,
    championKey: string,
    role: (typeof ROLES)[number],
) {
    const currStats =
        currentPatch.championData[championKey]?.statsByRole[role] ??
        defaultChampionRoleData();
    const fullStats =
        thirtyDays.championData[championKey]?.statsByRole[role] ??
        defaultChampionRoleData();

    const pickratePct =
        currRoleTotals[role] > 0 && currStats.games > 0
            ? getChampionMatchPickratePct(currStats.games, currRoleTotals[role])
            : getChampionMatchPickratePct(
                  fullStats.games,
                  fullRoleTotals[role],
              );

    const rawWr =
        currStats.games > 0
            ? currStats.wins / currStats.games
            : fullStats.games > 0
              ? fullStats.wins / fullStats.games
              : 0.5;

    return { pickratePct, rawWr };
}

function summarizeSlice(
    probs: ArrayLike<number>,
    outcomes: ArrayLike<number>,
    indices: readonly number[],
    models: readonly EvaluatedModelRecord[],
    segmentName: string,
    segmentLabel: string,
    flipForRedPerspective?: ReadonlySet<number>,
): LowPickrateSegmentReport {
    const k = indices.length;
    const orientedY = new Uint8Array(k);
    let winSum = 0;
    for (let i = 0; i < k; i++) {
        const idx = indices[i]!;
        const flipped = flipForRedPerspective?.has(idx) ?? false;
        const y = flipped ? 1 - outcomes[idx]! : outcomes[idx]!;
        orientedY[i] = y;
        winSum += y;
    }

    const empiricalRate = k > 0 ? winSum / k : 0.5;

    const targetNames = new Set([
        "raw_base_only_uncalibrated",
        "raw_base_only_calibrated",
        "shakedown_prod_balanced",
        "shakedown_prod_balanced_30d",
        "shakedown_posthoc_calibrated",
        "shadow_pure_prediction_opt",
        "shadow_full_opt",
    ]);

    const modelStats = models
        .filter((m) => targetNames.has(m.name))
        .map((m) => {
            const subP = new Float64Array(k);
            for (let i = 0; i < k; i++) {
                const idx = indices[i]!;
                const flipped = flipForRedPerspective?.has(idx) ?? false;
                subP[i] = flipped ? 1 - m.probs[idx]! : m.probs[idx]!;
            }
            const met = evaluateMetrics(subP, orientedY);
            return {
                modelName: m.name,
                modelLabel: m.label,
                meanPred: met.meanPred,
                residual: met.meanPred - empiricalRate,
                logLoss: met.logLoss,
                brier: met.brier,
                rocAuc: met.rocAuc,
            };
        });

    return {
        segmentName,
        segmentLabel,
        n: k,
        empiricalRate,
        models: modelStats,
    };
}

export function evaluateSubgroups(options: {
    matches: readonly StoredMatch[];
    outcomes: Uint8Array;
    models: readonly EvaluatedModelRecord[];
    metaBonusDeltasBalanced: Float64Array;
    shadow: ShadowEvaluator;
    currentPatch: Dataset;
    thirtyDays: Dataset;
}): SubgroupsReport {
    const {
        matches,
        outcomes,
        models,
        metaBonusDeltasBalanced,
        shadow,
        currentPatch,
        thirtyDays,
    } = options;
    const n = matches.length;

    // 1. Blue/Red-Side Control & Symmetrized Evaluation
    const blueWinsTotal = matches.reduce((s, m) => s + m.blueWin, 0);
    const blueCi = wilsonScoreInterval(blueWinsTotal, n);

    const sideControlModelNames = new Set([
        "raw_base_only_uncalibrated",
        "raw_base_only_calibrated",
        "shakedown_prod_balanced",
        "shakedown_prod_balanced_30d",
        "shakedown_posthoc_calibrated",
        "shadow_pure_prediction_opt",
        "shadow_full_opt",
    ]);

    const symmetrizedModels: SymmetrizedSideEval[] = [];
    for (const model of models) {
        if (!sideControlModelNames.has(model.name)) continue;

        const symProbs = new Float64Array(n * 2);
        const symY = new Uint8Array(n * 2);
        const blueFavIdx: number[] = [];
        const redFavIdx: number[] = [];

        for (let i = 0; i < n; i++) {
            const p = model.probs[i]!;
            const y = outcomes[i]!;
            symProbs[2 * i] = p;
            symY[2 * i] = y;
            symProbs[2 * i + 1] = 1 - p;
            symY[2 * i + 1] = 1 - y;

            if (p >= 0.5) blueFavIdx.push(i);
            else redFavIdx.push(i);
        }

        const sliceEval = (idxs: number[]) => {
            const sp = new Float64Array(idxs.length);
            const sy = new Uint8Array(idxs.length);
            for (let j = 0; j < idxs.length; j++) {
                sp[j] = model.probs[idxs[j]!]!;
                sy[j] = outcomes[idxs[j]!]!;
            }
            const m = evaluateMetrics(sp, sy);
            return {
                n: idxs.length,
                meanPred: m.meanPred,
                empiricalWinrate: m.baseRate,
                diff: m.baseRate - m.meanPred,
                logLoss: m.logLoss,
                brier: m.brier,
            };
        };

        symmetrizedModels.push({
            modelName: model.name,
            modelLabel: model.label,
            symmetrizedMetrics: evaluateMetrics(symProbs, symY),
            blueFavored: sliceEval(blueFavIdx),
            redFavored: sliceEval(redFavIdx),
        });
    }

    // 2. Targeted < 1% Pickrate Diagnostics
    const currRoleTotals = getRoleTotals(currentPatch);
    const fullRoleTotals = getRoleTotals(thirtyDays);

    let totalAppearances = 0;
    let lt1PctAppearances = 0;
    const noLt1Indices: number[] = [];
    const hasLt1Indices: number[] = [];
    const asymHighWrIndices: number[] = [];
    const asymFlipRed = new Set<number>();

    for (let i = 0; i < n; i++) {
        const m = matches[i]!;
        let blueHasLt1 = false;
        let blueHasHighWrLt1 = false;
        let redHasLt1 = false;
        let redHasHighWrLt1 = false;

        for (const role of ROLES) {
            totalAppearances += 2;
            const bStat = resolveChampPrAndWr(
                currentPatch,
                thirtyDays,
                currRoleTotals,
                fullRoleTotals,
                m.blueLineup[role],
                role,
            );
            if (bStat.pickratePct < 1.0) {
                lt1PctAppearances++;
                blueHasLt1 = true;
                if (bStat.rawWr >= 0.515) blueHasHighWrLt1 = true;
            }

            const rStat = resolveChampPrAndWr(
                currentPatch,
                thirtyDays,
                currRoleTotals,
                fullRoleTotals,
                m.redLineup[role],
                role,
            );
            if (rStat.pickratePct < 1.0) {
                lt1PctAppearances++;
                redHasLt1 = true;
                if (rStat.rawWr >= 0.515) redHasHighWrLt1 = true;
            }
        }

        if (blueHasLt1 || redHasLt1) {
            hasLt1Indices.push(i);
        } else {
            noLt1Indices.push(i);
        }

        if (blueHasHighWrLt1 && !redHasLt1) {
            asymHighWrIndices.push(i);
        } else if (redHasHighWrLt1 && !blueHasLt1) {
            asymHighWrIndices.push(i);
            asymFlipRed.add(i);
        }
    }

    const prodBalModel =
        models.find((m) => m.name === "shakedown_prod_balanced") ?? models[0]!;

    const segments: LowPickrateSegmentReport[] = [
        summarizeSlice(
            prodBalModel.probs,
            outcomes,
            noLt1Indices,
            models,
            "no_lt_1pct",
            "No <1% PR Picks (Mainstream Only)",
        ),
        summarizeSlice(
            prodBalModel.probs,
            outcomes,
            hasLt1Indices,
            models,
            "has_lt_1pct",
            "At Least One <1% PR Pick",
        ),
        summarizeSlice(
            prodBalModel.probs,
            outcomes,
            asymHighWrIndices,
            models,
            "asymmetric_high_wr_lt_1pct",
            "Asymmetric <1% PR (>=51.5% Raw WR vs None, Team-A Perspective)",
            asymFlipRed,
        ),
    ];

    // 3. Meta-Bonus Delta Quintiles (with vs without metaPresenceBonus)
    const compiled = shadow.compileMatches(matches);
    const predWithMeta = shadow.predictBatchCompiled(
        compiled,
        shadowConfigFromMetaFocus("balanced", false),
    );
    const predNoMeta = shadow.predictBatchCompiled(
        compiled,
        shadowConfigFromMetaFocus("balanced", false, undefined, {
            metaPresenceBonus: 0,
        }),
    );

    const sortedByMetaDelta = Array.from({ length: n }, (_, i) => i).sort(
        (a, b) => metaBonusDeltasBalanced[a]! - metaBonusDeltasBalanced[b]!,
    );

    const metaBonusQuintiles: MetaBonusQuintileRow[] = [];
    if (n > 0) {
        const qCount = 5;
        for (let q = 0; q < qCount; q++) {
            const start = Math.floor((q * n) / qCount);
            const end = Math.floor(((q + 1) * n) / qCount);
            if (end <= start) continue;

            const slice = sortedByMetaDelta.slice(start, end);
            const k = slice.length;
            const pWith = new Float64Array(k);
            const pNo = new Float64Array(k);
            const subY = new Uint8Array(k);

            let deltaSum = 0;
            let minD = Infinity;
            let maxD = -Infinity;

            for (let j = 0; j < k; j++) {
                const idx = slice[j]!;
                const d = metaBonusDeltasBalanced[idx]!;
                deltaSum += d;
                if (d < minD) minD = d;
                if (d > maxD) maxD = d;
                pWith[j] = predWithMeta.probs[idx]!;
                pNo[j] = predNoMeta.probs[idx]!;
                subY[j] = outcomes[idx]!;
            }

            const metWith = evaluateMetrics(pWith, subY);
            const metNo = evaluateMetrics(pNo, subY);

            metaBonusQuintiles.push({
                quintile: q + 1,
                label: `Q${q + 1}`,
                n: k,
                minDeltaMetaLogit: minD,
                maxDeltaMetaLogit: maxD,
                meanDeltaMetaLogit: deltaSum / k,
                empiricalBlueWinrate: metWith.baseRate,
                meanPredWithMeta: metWith.meanPred,
                meanPredWithoutMeta: metNo.meanPred,
                logLossWithMeta: metWith.logLoss,
                logLossWithoutMeta: metNo.logLoss,
                brierWithMeta: metWith.brier,
                brierWithoutMeta: metNo.brier,
            });
        }
    }

    // 4. Temporal Stability (4 quartiles by gameStartTs)
    const timeOrder = Array.from({ length: n }, (_, i) => i).sort((a, b) =>
        matches[a]!.gameStartTs !== matches[b]!.gameStartTs
            ? matches[a]!.gameStartTs - matches[b]!.gameStartTs
            : matches[a]!.matchId.localeCompare(matches[b]!.matchId),
    );
    const posthocModel = models.find(
        (m) => m.name === "shakedown_posthoc_calibrated",
    );

    const temporalQuartiles: TemporalQuartileRow[] = [];
    if (n > 0) {
        for (let q = 0; q < 4; q++) {
            const start = Math.floor((q * n) / 4);
            const end = Math.floor(((q + 1) * n) / 4);
            if (end <= start) continue;

            const slice = timeOrder.slice(start, end);
            const k = slice.length;
            const pBal = new Float64Array(k);
            const pPost = posthocModel ? new Float64Array(k) : undefined;
            const subY = new Uint8Array(k);

            let minTs = Infinity;
            let maxTs = -Infinity;
            let wins = 0;

            for (let j = 0; j < k; j++) {
                const idx = slice[j]!;
                const ts = matches[idx]!.gameStartTs;
                if (ts < minTs) minTs = ts;
                if (ts > maxTs) maxTs = ts;
                pBal[j] = prodBalModel.probs[idx]!;
                if (pPost && posthocModel) {
                    pPost[j] = posthocModel.probs[idx]!;
                }
                const y = outcomes[idx]!;
                subY[j] = y;
                wins += y;
            }

            const metBal = evaluateMetrics(pBal, subY);
            const metPost = pPost ? evaluateMetrics(pPost, subY) : undefined;
            const ci = wilsonScoreInterval(wins, k);

            temporalQuartiles.push({
                quartile: q + 1,
                label: `T${q + 1}`,
                n: k,
                minTs,
                maxTs,
                minIso: new Date(minTs).toISOString(),
                maxIso: new Date(maxTs).toISOString(),
                blueWinrate: ci.rate,
                wilsonLower: ci.lower,
                wilsonUpper: ci.upper,
                prodBalancedLogLoss: metBal.logLoss,
                prodBalancedBrier: metBal.brier,
                prodBalancedRocAuc: metBal.rocAuc,
                prodBalancedEce: metBal.ece,
                posthocLogLoss: metPost?.logLoss,
                posthocBrier: metPost?.brier,
            });
        }
    }

    // 5. Region & Tier Breakdowns
    const groupByKey = (keyFn: (m: StoredMatch) => string): SliceSummaryRow[] => {
        const groups = new Map<string, number[]>();
        for (let i = 0; i < n; i++) {
            const key = keyFn(matches[i]!);
            const list = groups.get(key) ?? [];
            list.push(i);
            groups.set(key, list);
        }
        return Array.from(groups.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, idxs]) => {
                const k = idxs.length;
                const p = new Float64Array(k);
                const y = new Uint8Array(k);
                let wins = 0;
                for (let j = 0; j < k; j++) {
                    const idx = idxs[j]!;
                    p[j] = prodBalModel.probs[idx]!;
                    y[j] = outcomes[idx]!;
                    wins += y[j]!;
                }
                const met = evaluateMetrics(p, y);
                const ci = wilsonScoreInterval(wins, k);
                return {
                    key,
                    n: k,
                    blueWinrate: ci.rate,
                    wilsonLower: ci.lower,
                    wilsonUpper: ci.upper,
                    prodBalancedLogLoss: met.logLoss,
                    prodBalancedBrier: met.brier,
                    prodBalancedRocAuc: met.rocAuc,
                };
            });
    };

    return {
        blueRedControl: {
            empiricalBlueWinrate: blueCi.rate,
            empiricalBlueWilsonLower: blueCi.lower,
            empiricalBlueWilsonUpper: blueCi.upper,
            symmetrizedModels,
        },
        lowPickrateDiagnostics: {
            totalAppearances,
            lt1PctAppearances,
            lt1PctAppearanceShare:
                totalAppearances > 0
                    ? lt1PctAppearances / totalAppearances
                    : 0,
            matchesWithAnyLt1Pct: hasLt1Indices.length,
            matchesWithNoLt1Pct: noLt1Indices.length,
            asymmetricHighWrLt1PctMatches: asymHighWrIndices.length,
            segments,
        },
        metaBonusQuintiles,
        temporalQuartiles,
        byRegion: groupByKey((m) => m.region),
        byTier: groupByKey((m) => m.seedTier),
    };
}
