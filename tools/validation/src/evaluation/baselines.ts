import { DEFAULT_BOOTSTRAP_SAMPLES, DEFAULT_BOOTSTRAP_SEED } from "../config";
import {
    evaluateProductionDraft,
    logit,
    sigmoid,
    type Dataset,
    type MetaFocus,
} from "../core-bridge";
import type { StoredMatch } from "../db";
import {
    ShadowEvaluator,
    createDefaultShadowConfig,
    lineupsToMaps,
    shadowConfigFromMetaFocus,
    type CompiledMatchData,
    type ShadowConfig,
} from "../shadow-evaluator";
import { pairedBootstrap, type PairedBootstrapResult } from "./bootstrap";
import {
    computeCalibrationBuckets,
    evaluateMetrics,
    type EvaluationMetrics,
    type FixedCalibrationBucket,
} from "./metrics";
import {
    applyLinearLogitModel,
    extractProductionComponentMatrix,
    fitLogisticRegression,
} from "./optimizer";

export type ModelCategory =
    | "baseline"
    | "production"
    | "calibrated"
    | "ablation";

export type EvaluatedModelRecord = {
    name: string;
    label: string;
    category: ModelCategory;
    probs: Float64Array;
    logits: Float64Array;
    metrics: EvaluationMetrics;
    calibrationBuckets: FixedCalibrationBucket[];
    paramsSummary: Record<string, unknown>;
    bootstrapVsCoinflip?: PairedBootstrapResult;
    bootstrapVsSideOnly?: PairedBootstrapResult;
    bootstrapVsRawBase?: PairedBootstrapResult;
    bootstrapVsProdBalanced?: PairedBootstrapResult;
};

export type AblationEntry = {
    name: string;
    label: string;
    withBlueOffset: boolean;
    metrics: EvaluationMetrics;
    deltaLogLossVsRef: number;
    deltaBrierVsRef: number;
    bootstrapVsRef: PairedBootstrapResult;
};

export type SuiteTrainFits = {
    trainBlueRate: number;
    trainBlueOffsetLogit: number;
    rawBaseCalWeights: number[]; // [alphaBlue, betaRawBase]
    posthocBalancedWeights: number[]; // [alphaBlue, betaBase, betaMatchup, betaSynergy]
    posthocBalanced30dWeights: number[]; // [alphaBlue, betaBase, betaMatchup, betaSynergy]
    pureOptConfig?: ShadowConfig;
    fullOptConfig?: ShadowConfig;
};

export type BaselineAblationSuiteResult = {
    splitLabel: string;
    n: number;
    outcomes: Uint8Array;
    trainFits: SuiteTrainFits;
    models: EvaluatedModelRecord[];
    ablationsNoSideOffset: AblationEntry[];
    ablationsWithSideOffset: AblationEntry[];
    metaBonusDeltasBalanced: Float64Array;
};

export function createRawBaseShadowConfig(
    overrides: Partial<ShadowConfig> = {},
): ShadowConfig {
    return createDefaultShadowConfig({
        basePriorGames: 1500,
        blend30DaysBase: false,
        usePickrateDamping: false,
        lowPickratePenalty: 0,
        metaPresenceBonus: 0,
        matchupWeight: 0,
        synergyWeight: 0,
        blindPickWeight: 0,
        temperature: 1.0,
        blueSideOffsetLogit: 0,
        ...overrides,
    });
}

export function fitSuiteModelsOnTrain(
    shadow: ShadowEvaluator,
    currentPatch: Dataset,
    thirtyDays: Dataset,
    trainMatches: readonly StoredMatch[],
    extraConfigs: {
        pureOptConfig?: ShadowConfig;
        fullOptConfig?: ShadowConfig;
    } = {},
): SuiteTrainFits {
    const trainCompiled = shadow.compileMatches(trainMatches);
    const trainOutcomes = trainCompiled.blueWin;

    const blueWins = trainMatches.reduce((s, m) => s + m.blueWin, 0);
    const trainBlueRate =
        trainMatches.length > 0
            ? Math.min(0.999, Math.max(0.001, blueWins / trainMatches.length))
            : 0.5;
    const trainBlueOffsetLogit = logit(trainBlueRate);

    // 1. Fit raw_base_only calibration: z' = alpha + beta * rawBaseLogit
    const rawBaseCfg = createRawBaseShadowConfig();
    const rawBaseTrain = shadow.predictBatchCompiled(trainCompiled, rawBaseCfg);
    const rawFeatures = Array.from(rawBaseTrain.logits, (z) => [1, z]);
    const rawFit = fitLogisticRegression(rawFeatures, trainOutcomes, {
        l2: 1e-6,
    });

    // 2. Fit 4-param post-hoc calibration on real analyzeDraft components
    const prodBalancedTrain = extractProductionComponentMatrix(
        currentPatch,
        thirtyDays,
        trainMatches,
        false,
    );
    const posthocBalFit = fitLogisticRegression(
        prodBalancedTrain.features,
        prodBalancedTrain.outcomes,
        { l2: 1e-6 },
    );

    const prodBalanced30dTrain = extractProductionComponentMatrix(
        currentPatch,
        thirtyDays,
        trainMatches,
        true,
    );
    const posthocBal30dFit = fitLogisticRegression(
        prodBalanced30dTrain.features,
        prodBalanced30dTrain.outcomes,
        { l2: 1e-6 },
    );

    return {
        trainBlueRate,
        trainBlueOffsetLogit,
        rawBaseCalWeights: rawFit.weights,
        posthocBalancedWeights: posthocBalFit.weights,
        posthocBalanced30dWeights: posthocBal30dFit.weights,
        pureOptConfig: extraConfigs.pureOptConfig,
        fullOptConfig: extraConfigs.fullOptConfig,
    };
}

function evaluateRealProductionModel(
    currentPatch: Dataset,
    thirtyDays: Dataset,
    matches: readonly StoredMatch[],
    metaFocus: MetaFocus,
    blend30DaysBase: boolean,
): { probs: Float64Array; logits: Float64Array; features: number[][] } {
    const n = matches.length;
    const probs = new Float64Array(n);
    const logits = new Float64Array(n);
    const features: number[][] = new Array(n);

    for (let i = 0; i < n; i++) {
        const m = matches[i]!;
        const { blue, red } = lineupsToMaps(m.blueLineup, m.redLineup);
        const res = evaluateProductionDraft(currentPatch, thirtyDays, blue, red, {
            metaFocus,
            blend30DaysBase,
        });
        probs[i] = res.winrate;
        logits[i] = res.totalLogit;
        features[i] = [
            1,
            res.netBaseLogit,
            res.netMatchupsLogit,
            res.netSynergyLogit,
        ];
    }

    return { probs, logits, features };
}

export function evaluateSuiteOnSplit(options: {
    splitLabel: string;
    matches: readonly StoredMatch[];
    shadow: ShadowEvaluator;
    currentPatch: Dataset;
    thirtyDays: Dataset;
    trainFits: SuiteTrainFits;
    bootstrapSamples?: number;
    bootstrapSeed?: number;
}): BaselineAblationSuiteResult {
    const {
        splitLabel,
        matches,
        shadow,
        currentPatch,
        thirtyDays,
        trainFits,
    } = options;
    const bootstrapSamples =
        options.bootstrapSamples ?? DEFAULT_BOOTSTRAP_SAMPLES;
    const bootstrapSeed = options.bootstrapSeed ?? DEFAULT_BOOTSTRAP_SEED;

    const compiled: CompiledMatchData = shadow.compileMatches(matches);
    const outcomes = compiled.blueWin;
    const n = matches.length;

    // Reference constant predictions
    const coinflipProbs = new Float64Array(n).fill(0.5);
    const coinflipLogits = new Float64Array(n).fill(0);

    const sideOnlyProbs = new Float64Array(n).fill(trainFits.trainBlueRate);
    const sideOnlyLogits = new Float64Array(n).fill(
        trainFits.trainBlueOffsetLogit,
    );
    const sideOnlyMetricsPre = evaluateMetrics(sideOnlyProbs, outcomes);
    const sideOnlyBrierRef = sideOnlyMetricsPre.brier;

    const makeRecord = (
        name: string,
        label: string,
        category: ModelCategory,
        probs: Float64Array,
        logits: Float64Array,
        paramsSummary: Record<string, unknown>,
    ): EvaluatedModelRecord => ({
        name,
        label,
        category,
        probs,
        logits,
        metrics: evaluateMetrics(probs, outcomes, { sideOnlyBrierRef }),
        calibrationBuckets: computeCalibrationBuckets(probs, outcomes),
        paramsSummary,
    });

    const models: EvaluatedModelRecord[] = [];

    models.push(
        makeRecord(
            "coinflip",
            "Coinflip (p = 0.50)",
            "baseline",
            coinflipProbs,
            coinflipLogits,
            { p: 0.5 },
        ),
    );
    models.push(
        makeRecord(
            "side_only",
            "Blue-Side Prior (Train WR)",
            "baseline",
            sideOnlyProbs,
            sideOnlyLogits,
            {
                trainBlueRate: trainFits.trainBlueRate,
                alphaBlue: trainFits.trainBlueOffsetLogit,
            },
        ),
    );

    // Raw base only (uncalibrated & calibrated)
    const rawBaseCfg = createRawBaseShadowConfig();
    const rawUncal = shadow.predictBatchCompiled(compiled, rawBaseCfg);
    models.push(
        makeRecord(
            "raw_base_only_uncalibrated",
            "Raw Base Only (Uncalibrated, T=1.0)",
            "baseline",
            rawUncal.probs,
            rawUncal.logits,
            { basePriorGames: 1500, temperature: 1.0 },
        ),
    );

    const rawFeatures = Array.from(rawUncal.logits, (z) => [1, z]);
    const rawCal = applyLinearLogitModel(rawFeatures, trainFits.rawBaseCalWeights);
    models.push(
        makeRecord(
            "raw_base_only_calibrated",
            "Raw Base Only (Train Calibrated)",
            "baseline",
            rawCal.probs,
            rawCal.logits,
            {
                alphaBlue: trainFits.rawBaseCalWeights[0],
                betaRawBase: trainFits.rawBaseCalWeights[1],
            },
        ),
    );

    // Exact production models via packages/core analyzeDraft
    const prodBal = evaluateRealProductionModel(
        currentPatch,
        thirtyDays,
        matches,
        "balanced",
        false,
    );
    models.push(
        makeRecord(
            "shakedown_prod_balanced",
            "Shakedown Prod (Balanced)",
            "production",
            prodBal.probs,
            prodBal.logits,
            { metaFocus: "balanced", blend30DaysBase: false },
        ),
    );

    const prodBal30d = evaluateRealProductionModel(
        currentPatch,
        thirtyDays,
        matches,
        "balanced",
        true,
    );
    models.push(
        makeRecord(
            "shakedown_prod_balanced_30d",
            "Shakedown Prod (Balanced + 30d)",
            "production",
            prodBal30d.probs,
            prodBal30d.logits,
            { metaFocus: "balanced", blend30DaysBase: true },
        ),
    );

    const prodMeta = evaluateRealProductionModel(
        currentPatch,
        thirtyDays,
        matches,
        "meta",
        false,
    );
    models.push(
        makeRecord(
            "shakedown_prod_meta",
            "Shakedown Prod (Meta)",
            "production",
            prodMeta.probs,
            prodMeta.logits,
            { metaFocus: "meta", blend30DaysBase: false },
        ),
    );

    const prodPocket = evaluateRealProductionModel(
        currentPatch,
        thirtyDays,
        matches,
        "pocket",
        false,
    );
    models.push(
        makeRecord(
            "shakedown_prod_pocket",
            "Shakedown Prod (Pocket)",
            "production",
            prodPocket.probs,
            prodPocket.logits,
            { metaFocus: "pocket", blend30DaysBase: false },
        ),
    );

    // Post-hoc 4-parameter logistic recalibration on exact core components
    const posthocBal = applyLinearLogitModel(
        prodBal.features,
        trainFits.posthocBalancedWeights,
    );
    models.push(
        makeRecord(
            "shakedown_posthoc_calibrated",
            "Shakedown Post-Hoc 4-Param (Balanced)",
            "calibrated",
            posthocBal.probs,
            posthocBal.logits,
            {
                alphaBlue: trainFits.posthocBalancedWeights[0],
                betaBase: trainFits.posthocBalancedWeights[1],
                betaMatchup: trainFits.posthocBalancedWeights[2],
                betaSynergy: trainFits.posthocBalancedWeights[3],
            },
        ),
    );

    const posthocBal30d = applyLinearLogitModel(
        prodBal30d.features,
        trainFits.posthocBalanced30dWeights,
    );
    models.push(
        makeRecord(
            "shakedown_posthoc_calibrated_30d",
            "Shakedown Post-Hoc 4-Param (Balanced + 30d)",
            "calibrated",
            posthocBal30d.probs,
            posthocBal30d.logits,
            {
                alphaBlue: trainFits.posthocBalanced30dWeights[0],
                betaBase: trainFits.posthocBalanced30dWeights[1],
                betaMatchup: trainFits.posthocBalanced30dWeights[2],
                betaSynergy: trainFits.posthocBalanced30dWeights[3],
            },
        ),
    );

    // Calibrated shadow optimizers if provided
    if (trainFits.pureOptConfig) {
        const res = shadow.predictBatchCompiled(compiled, trainFits.pureOptConfig);
        models.push(
            makeRecord(
                "shadow_pure_prediction_opt",
                "Shadow Pure Prediction Opt",
                "calibrated",
                res.probs,
                res.logits,
                { ...trainFits.pureOptConfig },
            ),
        );
    }

    if (trainFits.fullOptConfig) {
        const res = shadow.predictBatchCompiled(compiled, trainFits.fullOptConfig);
        models.push(
            makeRecord(
                "shadow_full_opt",
                "Shadow Full Opt (+ Rec Heuristics)",
                "calibrated",
                res.probs,
                res.logits,
                { ...trainFits.fullOptConfig },
            ),
        );
    }

    // Paired Bootstrap significance tests for all models
    const rawBaseUncalProbs = rawUncal.probs;
    const prodBalProbs = prodBal.probs;

    for (const model of models) {
        if (model.name !== "coinflip") {
            model.bootstrapVsCoinflip = pairedBootstrap(
                outcomes,
                coinflipProbs,
                model.probs,
                {
                    baselineName: "coinflip",
                    candidateName: model.name,
                    samples: bootstrapSamples,
                    seed: bootstrapSeed,
                },
            );
        }
        if (model.name !== "side_only") {
            model.bootstrapVsSideOnly = pairedBootstrap(
                outcomes,
                sideOnlyProbs,
                model.probs,
                {
                    baselineName: "side_only",
                    candidateName: model.name,
                    samples: bootstrapSamples,
                    seed: bootstrapSeed + 1,
                },
            );
        }
        if (model.name !== "raw_base_only_uncalibrated") {
            model.bootstrapVsRawBase = pairedBootstrap(
                outcomes,
                rawBaseUncalProbs,
                model.probs,
                {
                    baselineName: "raw_base_only_uncalibrated",
                    candidateName: model.name,
                    samples: bootstrapSamples,
                    seed: bootstrapSeed + 2,
                },
            );
        }
        if (model.name !== "shakedown_prod_balanced") {
            model.bootstrapVsProdBalanced = pairedBootstrap(
                outcomes,
                prodBalProbs,
                model.probs,
                {
                    baselineName: "shakedown_prod_balanced",
                    candidateName: model.name,
                    samples: bootstrapSamples,
                    seed: bootstrapSeed + 3,
                },
            );
        }
    }

    // Meta-bonus deltas for subgroup diagnostics
    const shadowBalPred = shadow.predictBatchCompiled(
        compiled,
        shadowConfigFromMetaFocus("balanced", false),
    );

    // Systematic Ablation Suite (with and without Train-fitted blueSideOffsetLogit)
    const buildAblationTable = (withBlueOffset: boolean): AblationEntry[] => {
        const blueOffset = withBlueOffset ? trainFits.trainBlueOffsetLogit : 0;
        const refCfg = shadowConfigFromMetaFocus("balanced", false, undefined, {
            blueSideOffsetLogit: blueOffset,
        });
        const refPred = shadow.predictBatchCompiled(compiled, refCfg);
        const refMetrics = evaluateMetrics(refPred.probs, outcomes, {
            sideOnlyBrierRef,
        });

        const specs: {
            name: string;
            label: string;
            overrides: Partial<ShadowConfig>;
        }[] = [
            {
                name: "ref_balanced",
                label: withBlueOffset
                    ? "Reference: Balanced + Blue Offset"
                    : "Reference: Balanced (Zero-Sum)",
                overrides: {},
            },
            {
                name: "no_matchups",
                label: "- Matchups (matchupWeight = 0)",
                overrides: { matchupWeight: 0 },
            },
            {
                name: "no_synergy",
                label: "- Synergien (synergyWeight = 0)",
                overrides: { synergyWeight: 0 },
            },
            {
                name: "no_zerosum",
                label: "- Zero-Sum Pair Calibration",
                overrides: { useZeroSumCalibration: false },
            },
            {
                name: "no_pickrate_damping",
                label: "- Pickrate Softplus Damping",
                overrides: { usePickrateDamping: false },
            },
            {
                name: "no_otp_penalty",
                label: "- Low-Pickrate OTP Penalty",
                overrides: { lowPickratePenalty: 0 },
            },
            {
                name: "no_meta_bonus",
                label: "- Meta Presence Bonus",
                overrides: { metaPresenceBonus: 0 },
            },
            {
                name: "no_rec_heuristics",
                label: "- Alle 3 Empfehlungs-Heuristiken (wPR+OTP+Meta)",
                overrides: {
                    usePickrateDamping: false,
                    lowPickratePenalty: 0,
                    metaPresenceBonus: 0,
                },
            },
            {
                name: "plus_30d_blend",
                label: "+ 30D Stabilize (blend30DaysBase = true)",
                overrides: { blend30DaysBase: true },
            },
        ];

        return specs.map((spec, idx) => {
            const cfg = shadowConfigFromMetaFocus("balanced", false, undefined, {
                blueSideOffsetLogit: blueOffset,
                ...spec.overrides,
            });
            const pred = shadow.predictBatchCompiled(compiled, cfg);
            const metrics = evaluateMetrics(pred.probs, outcomes, {
                sideOnlyBrierRef,
            });
            const boot = pairedBootstrap(outcomes, refPred.probs, pred.probs, {
                baselineName: specs[0]!.name,
                candidateName: spec.name,
                samples: bootstrapSamples,
                seed: bootstrapSeed + 100 + idx,
            });
            return {
                name: spec.name,
                label: spec.label,
                withBlueOffset,
                metrics,
                deltaLogLossVsRef: metrics.logLoss - refMetrics.logLoss,
                deltaBrierVsRef: metrics.brier - refMetrics.brier,
                bootstrapVsRef: boot,
            };
        });
    };

    return {
        splitLabel,
        n,
        outcomes,
        trainFits,
        models,
        ablationsNoSideOffset: buildAblationTable(false),
        ablationsWithSideOffset: buildAblationTable(true),
        metaBonusDeltasBalanced: shadowBalPred.metaBonusDeltas,
    };
}
