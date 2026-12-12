import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { getRunPaths } from "../config";
import type { StoredMatch } from "../db";
import type { SnapshotManifest } from "../snapshot";
import type {
    AblationEntry,
    BaselineAblationSuiteResult,
    EvaluatedModelRecord,
} from "./baselines";
import type { PairedBootstrapResult } from "./bootstrap";
import type { ShadowOptimizationResult } from "./optimizer";
import type { SplitBundle } from "./split";
import type { SubgroupsReport } from "./subgroups";

export type SeedDepthAuditSummary = {
    depth0Matches: number;
    depth1Matches: number;
    depth0Share: number;
    depth1Share: number;
    byRegion: {
        region: string;
        depth0Matches: number;
        depth1Matches: number;
        depth0Share: number;
        depth1Share: number;
    }[];
    emeraldIvOneHopSeeds: number;
    platinumDriftGuardPassed: boolean;
    depth0SeedStats: {
        totalSeeds: number;
        activeSeeds: number;
        avgMatchesPerActiveSeed: number;
        maxMatchesPerSeed: number;
    };
    depth1SeedStats: {
        totalSeeds: number;
        activeSeeds: number;
        avgMatchesPerActiveSeed: number;
        maxMatchesPerSeed: number;
    };
};

export type AuditSummaryForReport = {
    totalMatches: number;
    minGameStartTs: number | null;
    maxGameStartTs: number | null;
    leakageViolations: number;
    patchMismatches: number;
    distinctGameVersions: {
        gameVersion: string;
        count: number;
        minTs: number;
        maxTs: number;
    }[];
    blueWinrate: number;
    blueWilsonLower: number;
    blueWilsonUpper: number;
    uniqueSeedsActive: number;
    avgMatchesPerSeed: number;
    maxMatchesPerSeed: number;
    lt1PctShare: number;
    lt1PctMatchShare: number;
    seedDepthBreakdown: SeedDepthAuditSummary;
};

export type SplitEvaluationPackage = {
    splitName: "val" | "holdout";
    matches: readonly StoredMatch[];
    suite: BaselineAblationSuiteResult;
    subgroups: SubgroupsReport;
};

export type FullReportInput = {
    runId: string;
    reportsRoot?: string;
    generatedAtIso: string;
    manifest: SnapshotManifest;
    audit: AuditSummaryForReport;
    split: SplitBundle;
    valEval: SplitEvaluationPackage;
    holdoutEval?: SplitEvaluationPackage;
    calibrationRuns?: {
        pureOpt?: ShadowOptimizationResult;
        fullOpt?: ShadowOptimizationResult;
    };
};

function fmtNum(v: number, digits = 5): string {
    return Number.isFinite(v) ? v.toFixed(digits) : "n/a";
}

function fmtSigned(v: number, digits = 5): string {
    if (!Number.isFinite(v)) return "n/a";
    const sign = v > 0 ? "+" : "";
    return `${sign}${v.toFixed(digits)}`;
}

function fmtPct(v: number, digits = 2): string {
    return Number.isFinite(v) ? `${(v * 100).toFixed(digits)}%` : "n/a";
}

function fmtBootstrapCell(b: PairedBootstrapResult | undefined, metric: "ll" | "br"): string {
    if (!b) return "-";
    const s = metric === "ll" ? b.deltaLogLoss : b.deltaBrier;
    return `${fmtSigned(s.observedDelta, 5)} [${fmtSigned(s.ciLower, 5)}, ${fmtSigned(s.ciUpper, 5)}] (p=${s.pValueTwoSided.toFixed(4)})`;
}

function renderSplitMarkdownSection(pkg: SplitEvaluationPackage): string[] {
    const lines: string[] = [];
    const { suite, subgroups } = pkg;
    const headerTitle =
        pkg.splitName === "holdout"
            ? "SEALED HOLDOUT EVALUATION (UNLOCKED FINAL RESULT)"
            : "Validation Split Evaluation (Out-of-Sample)";

    lines.push(`## ${headerTitle}`);
    lines.push("");
    if (pkg.splitName === "holdout") {
        lines.push(
            "> **HOLDOUT NOTICE:** This section evaluates the sealed 20% holdout set (`--unlock-holdout`). Do not use holdout metrics to iterate or retune model parameters.",
        );
        lines.push("");
    }
    lines.push(`- **Sample Size ($N$):** ${pkg.matches.length}`);
    lines.push(
        `- **Empirical Blue Winrate:** ${fmtPct(subgroups.blueRedControl.empiricalBlueWinrate)} (95% Wilson CI: [${fmtPct(subgroups.blueRedControl.empiricalBlueWilsonLower)}, ${fmtPct(subgroups.blueRedControl.empiricalBlueWilsonUpper)}])`,
    );
    lines.push("");

    // Main Model Comparison Table
    lines.push("### 1. Models & Baselines Comparison");
    lines.push("");
    lines.push(
        "| Model | Category | Log-Loss | Brier | BSS (Coinflip) | BSS (Side) | ROC-AUC | Acc (>=0.5) [95% CI] | ECE (10b) | Cal. Intercept | Cal. Slope |",
    );
    lines.push(
        "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |",
    );
    for (const m of suite.models) {
        const mt = m.metrics;
        const slopeStr = mt.calibrationSlopeIdentifiable
            ? fmtNum(mt.calibrationSlope, 4)
            : "n/a";
        lines.push(
            `| \`${m.name}\` | ${m.category} | ${fmtNum(mt.logLoss, 5)} | ${fmtNum(mt.brier, 5)} | ${fmtSigned(mt.bssVsCoinflip, 4)} | ${fmtSigned(mt.bssVsSideOnly, 4)} | ${fmtNum(mt.rocAuc, 4)} | ${fmtPct(mt.accuracy)} [${fmtPct(mt.accuracyWilsonLower)}, ${fmtPct(mt.accuracyWilsonUpper)}] | ${fmtNum(mt.ece, 5)} | ${fmtSigned(mt.calibrationIntercept, 4)} | ${slopeStr} |`,
        );
    }
    lines.push("");

    // Paired Bootstrap Significance Table
    lines.push(
        "### 2. Paired Bootstrap Significance ($B=2000$, $\\Delta = \\text{Candidate} - \\text{Reference}$, negative = better)",
    );
    lines.push("");
    lines.push(
        "| Candidate | ΔLog-Loss vs `side_only` | ΔLog-Loss vs `raw_base_only_uncalibrated` | ΔLog-Loss vs `shakedown_prod_balanced` | ΔBrier vs `shakedown_prod_balanced` |",
    );
    lines.push("| --- | --- | --- | --- | --- |");
    for (const m of suite.models) {
        if (m.name === "coinflip" || m.name === "side_only") continue;
        lines.push(
            `| \`${m.name}\` | ${fmtBootstrapCell(m.bootstrapVsSideOnly, "ll")} | ${fmtBootstrapCell(m.bootstrapVsRawBase, "ll")} | ${fmtBootstrapCell(m.bootstrapVsProdBalanced, "ll")} | ${fmtBootstrapCell(m.bootstrapVsProdBalanced, "br")} |`,
        );
    }
    lines.push("");

    // Post-hoc 4-param logistic weights
    lines.push("### 3. Train-Fitted Post-Hoc Component Weights ($z' = \\alpha_{\\text{blue}} + \\beta_{\\text{base}} z_{\\text{base}} + \\beta_{\\text{matchup}} z_{\\text{matchup}} + \\beta_{\\text{synergy}} z_{\\text{synergy}}$)");
    lines.push("");
    const wBal = suite.trainFits.posthocBalancedWeights;
    const w30d = suite.trainFits.posthocBalanced30dWeights;
    lines.push(
        `- **Balanced (current-patch):** $\\alpha_{\\text{blue}}=${fmtSigned(wBal[0]!, 4)}$, $\\beta_{\\text{base}}=${fmtNum(wBal[1]!, 4)}$, $\\beta_{\\text{matchup}}=${fmtNum(wBal[2]!, 4)}$, $\\beta_{\\text{synergy}}=${fmtNum(wBal[3]!, 4)}$`,
    );
    lines.push(
        `- **Balanced + 30d Blend:** $\\alpha_{\\text{blue}}=${fmtSigned(w30d[0]!, 4)}$, $\\beta_{\\text{base}}=${fmtNum(w30d[1]!, 4)}$, $\\beta_{\\text{matchup}}=${fmtNum(w30d[2]!, 4)}$, $\\beta_{\\text{synergy}}=${fmtNum(w30d[3]!, 4)}$`,
    );
    lines.push("");

    // Systematic Ablation Table
    const renderAblationBlock = (
        title: string,
        rows: readonly AblationEntry[],
    ) => {
        lines.push(`#### ${title}`);
        lines.push("");
        lines.push(
            "| Variant | Log-Loss | ΔLog-Loss vs Ref [95% CI] | p-Value | Brier | ΔBrier vs Ref | ROC-AUC |",
        );
        lines.push(
            "| --- | ---: | --- | ---: | ---: | ---: | ---: |",
        );
        for (const r of rows) {
            const dLL = r.bootstrapVsRef.deltaLogLoss;
            const ciStr =
                r.name === "ref_balanced"
                    ? "0.00000 (ref)"
                    : `${fmtSigned(dLL.observedDelta, 5)} [${fmtSigned(dLL.ciLower, 5)}, ${fmtSigned(dLL.ciUpper, 5)}]`;
            const pStr =
                r.name === "ref_balanced"
                    ? "-"
                    : dLL.pValueTwoSided.toFixed(4);
            lines.push(
                `| ${r.label} | ${fmtNum(r.metrics.logLoss, 5)} | ${ciStr} | ${pStr} | ${fmtNum(r.metrics.brier, 5)} | ${fmtSigned(r.deltaBrierVsRef, 5)} | ${fmtNum(r.metrics.rocAuc, 4)} |`,
            );
        }
        lines.push("");
    };

    lines.push("### 4. Systematic Ablation Study");
    lines.push("");
    renderAblationBlock(
        "4a. Without Blue-Side Offset (Zero-Sum Pure Draft Space)",
        suite.ablationsNoSideOffset,
    );
    renderAblationBlock(
        "4b. With Train-Fitted Blue-Side Offset",
        suite.ablationsWithSideOffset,
    );

    // Calibration Buckets for key models
    lines.push("### 5. Fixed Calibration Buckets (`shakedown_prod_balanced` & `shakedown_posthoc_calibrated`)");
    lines.push("");
    const bucketModelNames = [
        "shakedown_prod_balanced",
        "shakedown_posthoc_calibrated",
    ];
    for (const mName of bucketModelNames) {
        const mod = suite.models.find((m) => m.name === mName);
        if (!mod) continue;
        lines.push(`#### ${mod.label} (\`${mod.name}\`)`);
        lines.push("");
        lines.push(
            "| Bucket | $N$ | Mean Pred | Empirical WR | Diff (Emp - Pred) | 95% Wilson CI |",
        );
        lines.push("| --- | ---: | ---: | ---: | ---: | --- |");
        for (const b of mod.calibrationBuckets) {
            const ciStr =
                b.n > 0
                    ? `[${fmtPct(b.wilsonLower)}, ${fmtPct(b.wilsonUpper)}]`
                    : "-";
            lines.push(
                `| ${b.label} | ${b.n} | ${b.n > 0 ? fmtPct(b.meanPred) : "-"} | ${b.n > 0 ? fmtPct(b.empiricalWinrate) : "-"} | ${b.n > 0 ? fmtSigned(b.diff * 100, 2) + " pp" : "-"} | ${ciStr} |`,
            );
        }
        lines.push("");
    }

    // Blue/Red Side Control & Symmetrized Evaluation
    lines.push("### 6. Blue/Red-Side Control & Symmetrized Evaluation (Pure Draft Signal)");
    lines.push("");
    lines.push(
        "| Model | Symm. Log-Loss | Symm. Brier | Symm. AUC | Symm. Slope | Blue Favored ($N$ / Pred / Emp) | Red Favored ($N$ / Pred / Emp) |",
    );
    lines.push("| --- | ---: | ---: | ---: | ---: | --- | --- |");
    for (const s of subgroups.blueRedControl.symmetrizedModels) {
        const sm = s.symmetrizedMetrics;
        const bf = s.blueFavored;
        const rf = s.redFavored;
        lines.push(
            `| \`${s.modelName}\` | ${fmtNum(sm.logLoss, 5)} | ${fmtNum(sm.brier, 5)} | ${fmtNum(sm.rocAuc, 4)} | ${sm.calibrationSlopeIdentifiable ? fmtNum(sm.calibrationSlope, 4) : "n/a"} | ${bf.n} / ${bf.n > 0 ? fmtPct(bf.meanPred) : "-"} / ${bf.n > 0 ? fmtPct(bf.empiricalWinrate) : "-"} | ${rf.n} / ${rf.n > 0 ? fmtPct(rf.meanPred) : "-"} / ${rf.n > 0 ? fmtPct(rf.empiricalWinrate) : "-"} |`,
        );
    }
    lines.push("");

    // <1% Pickrate Diagnostics
    const lp = subgroups.lowPickrateDiagnostics;
    lines.push("### 7. `< 1%` Pickrate (OTP / Niche Pick) Diagnostics");
    lines.push("");
    lines.push(
        `- **<1% PR Champion Appearances:** ${lp.lt1PctAppearances} / ${lp.totalAppearances} (${fmtPct(lp.lt1PctAppearanceShare)})`,
    );
    lines.push(
        `- **Matches with ≥1 \`<1%\` PR Pick:** ${lp.matchesWithAnyLt1Pct} | **Mainstream-Only Matches:** ${lp.matchesWithNoLt1Pct} | **Asymmetric High-WR (>=51.5%) \`<1%\` PR Matches:** ${lp.asymmetricHighWrLt1PctMatches}`,
    );
    lines.push("");
    for (const seg of lp.segments) {
        lines.push(`#### ${seg.segmentLabel} ($N=${seg.n}$, Empirical Rate = ${fmtPct(seg.empiricalRate)})`);
        lines.push("");
        lines.push(
            "| Model | Mean Pred | Residual (Pred - Emp) | Log-Loss | Brier | ROC-AUC |",
        );
        lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
        for (const m of seg.models) {
            lines.push(
                `| \`${m.modelName}\` | ${seg.n > 0 ? fmtPct(m.meanPred) : "-"} | ${seg.n > 0 ? fmtSigned(m.residual * 100, 2) + " pp" : "-"} | ${seg.n > 0 ? fmtNum(m.logLoss, 5) : "-"} | ${seg.n > 0 ? fmtNum(m.brier, 5) : "-"} | ${seg.n > 0 ? fmtNum(m.rocAuc, 4) : "-"} |`,
            );
        }
        lines.push("");
    }

    // Meta-Bonus Delta Quintiles
    lines.push("### 8. Meta-Bonus Delta Quintiles (`metaPresenceBonus` On vs Off)");
    lines.push("");
    lines.push(
        "| Quintile | $N$ | Mean $\\Delta\\text{MetaLogit}$ | Emp Blue WR | Mean Pred (Meta On) | Mean Pred (Meta Off) | LogLoss (On) | LogLoss (Off) |",
    );
    lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (const q of subgroups.metaBonusQuintiles) {
        lines.push(
            `| ${q.label} | ${q.n} | ${fmtSigned(q.meanDeltaMetaLogit, 5)} | ${fmtPct(q.empiricalBlueWinrate)} | ${fmtPct(q.meanPredWithMeta)} | ${fmtPct(q.meanPredWithoutMeta)} | ${fmtNum(q.logLossWithMeta, 5)} | ${fmtNum(q.logLossWithoutMeta, 5)} |`,
        );
    }
    lines.push("");

    // Temporal Stability Quartiles
    lines.push("### 9. Temporal Stability (4 Chronological Quartiles)");
    lines.push("");
    lines.push(
        "| Quartile | $N$ | Window (UTC) | Blue WR [95% CI] | Prod Balanced LogLoss | Prod Balanced Brier | Prod Balanced AUC | ECE |",
    );
    lines.push("| --- | ---: | --- | --- | ---: | ---: | ---: | ---: |");
    for (const t of subgroups.temporalQuartiles) {
        lines.push(
            `| ${t.label} | ${t.n} | ${t.minIso.slice(0, 16)} .. ${t.maxIso.slice(0, 16)} | ${fmtPct(t.blueWinrate)} [${fmtPct(t.wilsonLower)}, ${fmtPct(t.wilsonUpper)}] | ${fmtNum(t.prodBalancedLogLoss, 5)} | ${fmtNum(t.prodBalancedBrier, 5)} | ${fmtNum(t.prodBalancedRocAuc, 4)} | ${fmtNum(t.prodBalancedEce, 5)} |`,
        );
    }
    lines.push("");

    // Region & Tier Slices
    lines.push("### 10. Region & Tier Breakdown (`shakedown_prod_balanced`)");
    lines.push("");
    lines.push("| Slice | $N$ | Blue WR [95% CI] | Log-Loss | Brier | ROC-AUC |");
    lines.push("| --- | ---: | --- | ---: | ---: | ---: |");
    for (const r of subgroups.byRegion) {
        lines.push(
            `| Region: \`${r.key}\` | ${r.n} | ${fmtPct(r.blueWinrate)} [${fmtPct(r.wilsonLower)}, ${fmtPct(r.wilsonUpper)}] | ${fmtNum(r.prodBalancedLogLoss, 5)} | ${fmtNum(r.prodBalancedBrier, 5)} | ${fmtNum(r.prodBalancedRocAuc, 4)} |`,
        );
    }
    for (const t of subgroups.byTier) {
        lines.push(
            `| Tier: \`${t.key}\` | ${t.n} | ${fmtPct(t.blueWinrate)} [${fmtPct(t.wilsonLower)}, ${fmtPct(t.wilsonUpper)}] | ${fmtNum(t.prodBalancedLogLoss, 5)} | ${fmtNum(t.prodBalancedBrier, 5)} | ${fmtNum(t.prodBalancedRocAuc, 4)} |`,
        );
    }
    lines.push("");

    return lines;
}

function buildCalibrationBucketsCsv(input: FullReportInput): string {
    const header =
        "split,model,bucket,min_pct,max_pct,n,wins,mean_pred,empirical_winrate,diff_emp_minus_pred,wilson_lower,wilson_upper";
    const rows: string[] = [header];

    const appendSplit = (pkg: SplitEvaluationPackage) => {
        for (const model of pkg.suite.models) {
            for (const b of model.calibrationBuckets) {
                rows.push(
                    [
                        pkg.splitName,
                        model.name,
                        b.label,
                        b.minPct,
                        b.maxPct,
                        b.n,
                        b.wins,
                        b.meanPred.toFixed(6),
                        b.empiricalWinrate.toFixed(6),
                        b.diff.toFixed(6),
                        b.wilsonLower.toFixed(6),
                        b.wilsonUpper.toFixed(6),
                    ].join(","),
                );
            }
        }
    };

    appendSplit(input.valEval);
    if (input.holdoutEval) {
        appendSplit(input.holdoutEval);
    }

    return rows.join("\n") + "\n";
}

function buildPredictionsCsv(pkg: SplitEvaluationPackage): string {
    const prodBal = pkg.suite.models.find(
        (m) => m.name === "shakedown_prod_balanced",
    );
    const prodBal30d = pkg.suite.models.find(
        (m) => m.name === "shakedown_prod_balanced_30d",
    );
    const rawUncal = pkg.suite.models.find(
        (m) => m.name === "raw_base_only_uncalibrated",
    );
    const posthoc = pkg.suite.models.find(
        (m) => m.name === "shakedown_posthoc_calibrated",
    );
    const pureOpt = pkg.suite.models.find(
        (m) => m.name === "shadow_pure_prediction_opt",
    );
    const fullOpt = pkg.suite.models.find((m) => m.name === "shadow_full_opt");

    const cols = [
        "match_id",
        "region",
        "seed_tier",
        "game_version",
        "game_start_ts",
        "blue_win",
        "p_raw_base_uncal",
        "p_prod_balanced",
        "p_prod_balanced_30d",
        "p_posthoc_balanced",
    ];
    if (pureOpt) cols.push("p_shadow_pure_opt");
    if (fullOpt) cols.push("p_shadow_full_opt");

    const rows: string[] = [cols.join(",")];
    for (let i = 0; i < pkg.matches.length; i++) {
        const m = pkg.matches[i]!;
        const fields: (string | number)[] = [
            m.matchId,
            m.region,
            m.seedTier,
            m.gameVersion,
            m.gameStartTs,
            m.blueWin,
            (rawUncal?.probs[i] ?? 0.5).toFixed(6),
            (prodBal?.probs[i] ?? 0.5).toFixed(6),
            (prodBal30d?.probs[i] ?? 0.5).toFixed(6),
            (posthoc?.probs[i] ?? 0.5).toFixed(6),
        ];
        if (pureOpt) fields.push(pureOpt.probs[i]!.toFixed(6));
        if (fullOpt) fields.push(fullOpt.probs[i]!.toFixed(6));
        rows.push(fields.join(","));
    }
    return rows.join("\n") + "\n";
}

function serializeModelForJson(m: EvaluatedModelRecord) {
    return {
        name: m.name,
        label: m.label,
        category: m.category,
        metrics: m.metrics,
        calibrationBuckets: m.calibrationBuckets,
        paramsSummary: m.paramsSummary,
        bootstrapVsCoinflip: m.bootstrapVsCoinflip,
        bootstrapVsSideOnly: m.bootstrapVsSideOnly,
        bootstrapVsRawBase: m.bootstrapVsRawBase,
        bootstrapVsProdBalanced: m.bootstrapVsProdBalanced,
    };
}

export async function writeEvaluationReports(input: FullReportInput): Promise<{
    reportsDir: string;
    reportMdPath: string;
    metricsJsonPath: string;
    calibrationBucketsCsvPath: string;
    predictionsValCsvPath: string;
    predictionsHoldoutCsvPath?: string;
}> {
    const paths = getRunPaths(input.runId, undefined, input.reportsRoot);
    mkdirSync(paths.reportsDir, { recursive: true });

    const mdLines: string[] = [
        `# Shakedown Out-of-Sample Validation Report (\`${input.runId}\`)`,
        "",
        `- **Generated At:** ${input.generatedAtIso}`,
        `- **Patch:** \`${input.manifest.patchVersion}\` (major.minor \`${input.manifest.patchMajorMinor}\`)`,
        `- **Snapshot Frozen At:** ${input.manifest.snapshotIso} (\`${input.manifest.snapshotTimestampMs}\`)`,
        `- **Current-Patch Dataset Date:** ${input.manifest.currentPatchDate} | **30-Days Dataset Date:** ${input.manifest.thirtyDaysDate}`,
        `- **Snapshot SHA-256 (current-patch):** \`${input.manifest.sha256CurrentPatch}\``,
        `- **Snapshot SHA-256 (30-days):** \`${input.manifest.sha256ThirtyDays}\``,
        "",
        "## Dataset Audit & Leakage Verification",
        "",
        `- **Total Valid Matches:** ${input.audit.totalMatches}`,
        `- **Zero Data Leakage Check:** ${input.audit.leakageViolations === 0 ? "PASS (0 pre-snapshot matches)" : `FAIL (${input.audit.leakageViolations} violations)`}`,
        `- **Patch Consistency Check:** ${input.audit.patchMismatches === 0 ? "PASS (0 mismatched patches)" : `FAIL (${input.audit.patchMismatches} mismatches)`}`,
        `- **Time Span:** ${input.audit.minGameStartTs ? new Date(input.audit.minGameStartTs).toISOString() : "n/a"} .. ${input.audit.maxGameStartTs ? new Date(input.audit.maxGameStartTs).toISOString() : "n/a"}`,
        `- **Seeds Active:** ${input.audit.uniqueSeedsActive} (avg ${input.audit.avgMatchesPerSeed.toFixed(2)} matches/seed, max ${input.audit.maxMatchesPerSeed})`,
        `- **Seed Depth Breakdown:** depth=0: ${input.audit.seedDepthBreakdown.depth0Matches} (${fmtPct(input.audit.seedDepthBreakdown.depth0Share)}), depth=1: ${input.audit.seedDepthBreakdown.depth1Matches} (${fmtPct(input.audit.seedDepthBreakdown.depth1Share)}) | Platinum Drift Guard (EMERALD IV depth=1 seeds = ${input.audit.seedDepthBreakdown.emeraldIvOneHopSeeds}): ${input.audit.seedDepthBreakdown.platinumDriftGuardPassed ? "OK" : "FAIL"}`,
        `- **Split (60/20/20, seed=${input.split.seed}):** Train=${input.split.counts.train}, Val=${input.split.counts.val}, Holdout=${input.split.counts.holdout} (${input.split.isHoldoutUnlocked ? "UNLOCKED" : "SEALED"})`,
        "",
    ];

    if (input.calibrationRuns?.pureOpt || input.calibrationRuns?.fullOpt) {
        mdLines.push("## Train-Calibrated Shadow Parameters");
        mdLines.push("");
        for (const opt of [
            input.calibrationRuns.pureOpt,
            input.calibrationRuns.fullOpt,
        ]) {
            if (!opt) continue;
            const cfg = opt.bestConfig;
            mdLines.push(
                `### \`shadow_${opt.mode === "pure" ? "pure_prediction" : "full"}_opt\` (${opt.method}, obj=${opt.objective}, evals=${opt.totalEvals}, ${opt.elapsedMs.toFixed(0)}ms)`,
            );
            mdLines.push("");
            mdLines.push(
                `- Train ${opt.objective}: ${fmtNum(opt.trainLossBefore, 5)} -> ${fmtNum(opt.trainLossAfter, 5)} | Val ${opt.objective}: ${fmtNum(opt.valLossBefore, 5)} -> ${fmtNum(opt.valLossAfter, 5)}`,
            );
            mdLines.push(
                `- \`blend30DaysBase=${cfg.blend30DaysBase}\`, \`temperature=${fmtNum(cfg.temperature, 4)}\`, \`baseWeight=${fmtNum(cfg.baseWeight, 4)}\`, \`matchupWeight=${fmtNum(cfg.matchupWeight, 4)}\`, \`synergyWeight=${fmtNum(cfg.synergyWeight, 4)}\``,
            );
            mdLines.push(
                `- \`basePriorGames=${cfg.basePriorGames.toFixed(1)}\`, \`pairReliabilityKLane=${cfg.pairReliabilityKLane.toFixed(1)}\`, \`pairReliabilityKCross=${cfg.pairReliabilityKCross.toFixed(1)}\`, \`blueSideOffsetLogit=${fmtSigned(cfg.blueSideOffsetLogit, 4)}\``,
            );
            if (opt.mode === "full") {
                mdLines.push(
                    `- \`usePickrateDamping=${cfg.usePickrateDamping}\`, \`pickrateRefPct=${fmtNum(cfg.pickrateRefPct, 3)}\`, \`lowPickratePenalty=${fmtNum(cfg.lowPickratePenalty, 3)}\`, \`metaPresenceBonus=${fmtNum(cfg.metaPresenceBonus, 3)}\``,
                );
            }
            mdLines.push("");
        }
    }

    mdLines.push(...renderSplitMarkdownSection(input.valEval));

    if (input.holdoutEval) {
        mdLines.push("---");
        mdLines.push("");
        mdLines.push(...renderSplitMarkdownSection(input.holdoutEval));
    }

    const reportMdPath = resolve(paths.reportsDir, "report.md");
    const metricsJsonPath = resolve(paths.reportsDir, "metrics.json");
    const calibrationBucketsCsvPath = resolve(
        paths.reportsDir,
        "calibration_buckets.csv",
    );
    const predictionsValCsvPath = resolve(
        paths.reportsDir,
        "predictions_val.csv",
    );

    const jsonPayload = {
        runId: input.runId,
        generatedAtIso: input.generatedAtIso,
        manifest: input.manifest,
        audit: input.audit,
        split: {
            seed: input.split.seed,
            counts: input.split.counts,
            isHoldoutUnlocked: input.split.isHoldoutUnlocked,
            strataSummary: input.split.strataSummary,
        },
        calibrationRuns: input.calibrationRuns ?? null,
        val: {
            n: input.valEval.matches.length,
            trainFits: input.valEval.suite.trainFits,
            models: input.valEval.suite.models.map(serializeModelForJson),
            ablationsNoSideOffset: input.valEval.suite.ablationsNoSideOffset,
            ablationsWithSideOffset:
                input.valEval.suite.ablationsWithSideOffset,
            subgroups: input.valEval.subgroups,
        },
        holdout: input.holdoutEval
            ? {
                  n: input.holdoutEval.matches.length,
                  models: input.holdoutEval.suite.models.map(
                      serializeModelForJson,
                  ),
                  ablationsNoSideOffset:
                      input.holdoutEval.suite.ablationsNoSideOffset,
                  ablationsWithSideOffset:
                      input.holdoutEval.suite.ablationsWithSideOffset,
                  subgroups: input.holdoutEval.subgroups,
              }
            : null,
    };

    const writes: Promise<unknown>[] = [
        Bun.write(reportMdPath, mdLines.join("\n")),
        Bun.write(metricsJsonPath, JSON.stringify(jsonPayload, null, 2)),
        Bun.write(calibrationBucketsCsvPath, buildCalibrationBucketsCsv(input)),
        Bun.write(predictionsValCsvPath, buildPredictionsCsv(input.valEval)),
    ];

    let predictionsHoldoutCsvPath: string | undefined;
    if (input.holdoutEval) {
        predictionsHoldoutCsvPath = resolve(
            paths.reportsDir,
            "predictions_holdout.csv",
        );
        writes.push(
            Bun.write(
                predictionsHoldoutCsvPath,
                buildPredictionsCsv(input.holdoutEval),
            ),
        );
    }

    await Promise.all(writes);

    return {
        reportsDir: paths.reportsDir,
        reportMdPath,
        metricsJsonPath,
        calibrationBucketsCsvPath,
        predictionsValCsvPath,
        predictionsHoldoutCsvPath,
    };
}
