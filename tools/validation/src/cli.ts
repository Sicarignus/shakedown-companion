import {
    DEFAULT_BOOTSTRAP_SAMPLES,
    DEFAULT_BOOTSTRAP_SEED,
    DEFAULT_MAX_PER_HOP_SEED,
    DEFAULT_MAX_PER_SEED,
    DEFAULT_SPLIT_SEED,
    DEFAULT_TARGET_MATCHES,
    extractMajorMinor,
    getRunPaths,
    loadLocalEnv,
    parseRegionsCsv,
    redactSecrets,
} from "./config";
import {
    ROLES,
    defaultChampionRoleData,
    getChampionMatchPickratePct,
    getRoleTotals,
    type Dataset,
} from "./core-bridge";
import { ValidationDatabase, type StoredMatch } from "./db";
import {
    evaluateSuiteOnSplit,
    fitSuiteModelsOnTrain,
} from "./evaluation/baselines";
import { wilsonScoreInterval } from "./evaluation/metrics";
import {
    optimizeShadowParameters,
    type ShadowOptimizationResult,
} from "./evaluation/optimizer";
import {
    writeEvaluationReports,
    type AuditSummaryForReport,
    type SeedDepthAuditSummary,
    type SplitEvaluationPackage,
} from "./evaluation/reporter";
import { createStratifiedSplit } from "./evaluation/split";
import { evaluateSubgroups } from "./evaluation/subgroups";
import { runCollector } from "./riot/collector";
import { ShadowEvaluator } from "./shadow-evaluator";
import { createSnapshot, loadVerifiedSnapshot, type SnapshotManifest } from "./snapshot";

export type AuditResult = {
    summary: AuditSummaryForReport;
    regionStats: {
        region: string;
        count: number;
        blueWins: number;
        blueWinrate: number;
        wilsonLower: number;
        wilsonUpper: number;
    }[];
    tierStats: {
        seedTier: string;
        count: number;
        blueWins: number;
        blueWinrate: number;
    }[];
    topRejectReasons: { rejectReason: string; count: number }[];
    passed: boolean;
    failures: string[];
};

export function runAuditOnData(
    manifest: SnapshotManifest,
    currentPatch: Dataset,
    thirtyDays: Dataset,
    matches: readonly StoredMatch[],
    db: ValidationDatabase,
): AuditResult {
    const failures: string[] = [];
    if (matches.length === 0) {
        failures.push("Zero accepted matches found in database.");
    }

    let minTs: number | null = null;
    let maxTs: number | null = null;
    let leakageViolations = 0;
    let patchMismatches = 0;
    let blueWinsTotal = 0;

    const regionMap = new Map<
        string,
        { count: number; blueWins: number; d0: number; d1: number }
    >();
    const tierMap = new Map<string, { count: number; blueWins: number }>();
    const versionMap = new Map<
        string,
        { count: number; minTs: number; maxTs: number }
    >();

    const currTotals = getRoleTotals(currentPatch);
    const fullTotals = getRoleTotals(thirtyDays);
    let totalAppearances = 0;
    let lt1PctAppearances = 0;
    let matchesWithLt1Pct = 0;
    let depth0Matches = 0;
    let depth1Matches = 0;

    for (const m of matches) {
        if (minTs === null || m.gameStartTs < minTs) minTs = m.gameStartTs;
        if (maxTs === null || m.gameStartTs > maxTs) maxTs = m.gameStartTs;

        if (m.gameStartTs < manifest.snapshotTimestampMs) {
            leakageViolations++;
        }

        const mm = extractMajorMinor(m.gameVersion);
        if (mm !== manifest.patchMajorMinor) {
            patchMismatches++;
        }

        blueWinsTotal += m.blueWin;

        const seedDepth = m.seedDepth ?? 0;
        if (seedDepth === 1) depth1Matches++;
        else depth0Matches++;

        const rEntry = regionMap.get(m.region) ?? {
            count: 0,
            blueWins: 0,
            d0: 0,
            d1: 0,
        };
        rEntry.count++;
        rEntry.blueWins += m.blueWin;
        if (seedDepth === 1) rEntry.d1++;
        else rEntry.d0++;
        regionMap.set(m.region, rEntry);

        const tEntry = tierMap.get(m.seedTier) ?? { count: 0, blueWins: 0 };
        tEntry.count++;
        tEntry.blueWins += m.blueWin;
        tierMap.set(m.seedTier, tEntry);

        const vEntry = versionMap.get(m.gameVersion) ?? {
            count: 0,
            minTs: m.gameStartTs,
            maxTs: m.gameStartTs,
        };
        vEntry.count++;
        if (m.gameStartTs < vEntry.minTs) vEntry.minTs = m.gameStartTs;
        if (m.gameStartTs > vEntry.maxTs) vEntry.maxTs = m.gameStartTs;
        versionMap.set(m.gameVersion, vEntry);

        let matchHasLt1 = false;
        for (const role of ROLES) {
            for (const champKey of [m.blueLineup[role], m.redLineup[role]]) {
                totalAppearances++;
                const currStats =
                    currentPatch.championData[champKey]?.statsByRole[role] ??
                    defaultChampionRoleData();
                const fullStats =
                    thirtyDays.championData[champKey]?.statsByRole[role] ??
                    defaultChampionRoleData();
                const pr =
                    currTotals[role] > 0 && currStats.games > 0
                        ? getChampionMatchPickratePct(
                              currStats.games,
                              currTotals[role],
                          )
                        : getChampionMatchPickratePct(
                              fullStats.games,
                              fullTotals[role],
                          );
                if (pr < 1.0) {
                    lt1PctAppearances++;
                    matchHasLt1 = true;
                }
            }
        }
        if (matchHasLt1) matchesWithLt1Pct++;
    }

    if (leakageViolations > 0) {
        failures.push(
            `Detected ${leakageViolations} pre-snapshot leakage matches (< ${manifest.snapshotTimestampMs}).`,
        );
    }
    if (patchMismatches > 0) {
        failures.push(
            `Detected ${patchMismatches} patch mismatch(es) != ${manifest.patchMajorMinor}.`,
        );
    }

    const globalBlueCi = wilsonScoreInterval(blueWinsTotal, matches.length);
    const seedStats = db.getSeedUsageStats();
    const depthStatsList = db.getSeedUsageStatsByDepth();
    const d0Seed = depthStatsList.find((d) => d.depth === 0);
    const d1Seed = depthStatsList.find((d) => d.depth === 1);
    const emeraldIvOneHopSeeds = db.getEmeraldIvOneHopSeedCount();
    const platinumDriftGuardPassed = emeraldIvOneHopSeeds === 0;

    if (!platinumDriftGuardPassed) {
        failures.push(
            `Platinum Drift Guard FAILED: found ${emeraldIvOneHopSeeds} depth=1 seed(s) originating from EMERALD IV.`,
        );
    }

    const totalMatchesCount = matches.length;
    const seedDepthBreakdown: SeedDepthAuditSummary = {
        depth0Matches,
        depth1Matches,
        depth0Share:
            totalMatchesCount > 0 ? depth0Matches / totalMatchesCount : 0,
        depth1Share:
            totalMatchesCount > 0 ? depth1Matches / totalMatchesCount : 0,
        byRegion: Array.from(regionMap.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([region, s]) => ({
                region,
                depth0Matches: s.d0,
                depth1Matches: s.d1,
                depth0Share: s.count > 0 ? s.d0 / s.count : 0,
                depth1Share: s.count > 0 ? s.d1 / s.count : 0,
            })),
        emeraldIvOneHopSeeds,
        platinumDriftGuardPassed,
        depth0SeedStats: {
            totalSeeds: d0Seed?.totalSeeds ?? 0,
            activeSeeds: d0Seed?.activeSeeds ?? 0,
            avgMatchesPerActiveSeed: d0Seed?.avgMatchesPerActiveSeed ?? 0,
            maxMatchesPerSeed: d0Seed?.maxMatchesPerSeed ?? 0,
        },
        depth1SeedStats: {
            totalSeeds: d1Seed?.totalSeeds ?? 0,
            activeSeeds: d1Seed?.activeSeeds ?? 0,
            avgMatchesPerActiveSeed: d1Seed?.avgMatchesPerActiveSeed ?? 0,
            maxMatchesPerSeed: d1Seed?.maxMatchesPerSeed ?? 0,
        },
    };

    const regionStats = Array.from(regionMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([region, s]) => {
            const ci = wilsonScoreInterval(s.blueWins, s.count);
            return {
                region,
                count: s.count,
                blueWins: s.blueWins,
                blueWinrate: ci.rate,
                wilsonLower: ci.lower,
                wilsonUpper: ci.upper,
            };
        });

    const tierStats = Array.from(tierMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([seedTier, s]) => ({
            seedTier,
            count: s.count,
            blueWins: s.blueWins,
            blueWinrate: s.count > 0 ? s.blueWins / s.count : 0,
        }));

    const distinctGameVersions = Array.from(versionMap.entries())
        .map(([gameVersion, s]) => ({
            gameVersion,
            count: s.count,
            minTs: s.minTs,
            maxTs: s.maxTs,
        }))
        .sort((a, b) => a.minTs - b.minTs);

    const summary: AuditSummaryForReport = {
        totalMatches: matches.length,
        minGameStartTs: minTs,
        maxGameStartTs: maxTs,
        leakageViolations,
        patchMismatches,
        distinctGameVersions,
        blueWinrate: globalBlueCi.rate,
        blueWilsonLower: globalBlueCi.lower,
        blueWilsonUpper: globalBlueCi.upper,
        uniqueSeedsActive: seedStats.seedsWithAcceptedMatches,
        avgMatchesPerSeed: seedStats.avgMatchesPerActiveSeed,
        maxMatchesPerSeed: seedStats.maxMatchesPerSeed,
        lt1PctShare:
            totalAppearances > 0 ? lt1PctAppearances / totalAppearances : 0,
        lt1PctMatchShare:
            matches.length > 0 ? matchesWithLt1Pct / matches.length : 0,
        seedDepthBreakdown,
    };

    return {
        summary,
        regionStats,
        tierStats,
        topRejectReasons: db.getTopRejectReasons(10),
        passed: failures.length === 0,
        failures,
    };
}

export async function runAuditPipeline(options: {
    runId: string;
    dataRoot?: string;
    gameVersionPrefix?: string;
}): Promise<AuditResult> {
    const { manifest, currentPatch, thirtyDays } = await loadVerifiedSnapshot(
        options.runId,
        options.dataRoot,
    );
    const paths = getRunPaths(options.runId, options.dataRoot);
    const db = new ValidationDatabase(paths.dbPath);
    try {
        const matches = db.loadAllMatches(options.gameVersionPrefix);
        return runAuditOnData(manifest, currentPatch, thirtyDays, matches, db);
    } finally {
        db.close();
    }
}

export async function runEvaluatePipeline(options: {
    runId: string;
    dataRoot?: string;
    reportsRoot?: string;
    gameVersionPrefix?: string;
    unlockHoldout?: boolean;
    splitSeed?: number;
    bootstrapSamples?: number;
    bootstrapSeed?: number;
    runCalibrate?: boolean;
    calibrateMethod?: "powell" | "nelder-mead" | "hybrid";
    calibrateObjective?: "logloss" | "brier";
    calibrateL2?: number;
    calibrateMaxIter?: number;
}) {
    const { manifest, currentPatch, thirtyDays } = await loadVerifiedSnapshot(
        options.runId,
        options.dataRoot,
    );
    const paths = getRunPaths(
        options.runId,
        options.dataRoot,
        options.reportsRoot,
    );
    const db = new ValidationDatabase(paths.dbPath);

    let matches: StoredMatch[];
    let audit: AuditResult;
    try {
        matches = db.loadAllMatches(options.gameVersionPrefix);
        audit = runAuditOnData(manifest, currentPatch, thirtyDays, matches, db);
        if (!audit.passed) {
            throw new Error(
                `Audit failed for run "${options.runId}": ${audit.failures.join(" | ")}`,
            );
        }
        if (options.unlockHoldout) {
            const prevCount = Number(db.getMeta("holdout_unlock_count") ?? "0");
            db.setMeta("holdout_unlock_count", String(prevCount + 1));
            db.setMeta("holdout_last_unlocked_at", new Date().toISOString());
        }
    } finally {
        db.close();
    }

    const split = createStratifiedSplit(matches, {
        seed: options.splitSeed ?? DEFAULT_SPLIT_SEED,
        unlockHoldout: options.unlockHoldout === true,
    });

    const shadow = new ShadowEvaluator(currentPatch, thirtyDays);

    let pureOpt: ShadowOptimizationResult | undefined;
    let fullOpt: ShadowOptimizationResult | undefined;

    if (options.runCalibrate) {
        pureOpt = optimizeShadowParameters(shadow, split.train, split.val, {
            mode: "pure",
            method: options.calibrateMethod ?? "hybrid",
            objective: options.calibrateObjective ?? "logloss",
            l2Reg: options.calibrateL2 ?? 1e-4,
            maxIter: options.calibrateMaxIter ?? 140,
        });
        fullOpt = optimizeShadowParameters(shadow, split.train, split.val, {
            mode: "full",
            method: options.calibrateMethod ?? "hybrid",
            objective: options.calibrateObjective ?? "logloss",
            l2Reg: options.calibrateL2 ?? 1e-4,
            maxIter: options.calibrateMaxIter ?? 140,
        });
    }

    const trainFits = fitSuiteModelsOnTrain(
        shadow,
        currentPatch,
        thirtyDays,
        split.train,
        {
            pureOptConfig: pureOpt?.bestConfig,
            fullOptConfig: fullOpt?.bestConfig,
        },
    );

    const bootstrapSamples =
        options.bootstrapSamples ?? DEFAULT_BOOTSTRAP_SAMPLES;
    const bootstrapSeed = options.bootstrapSeed ?? DEFAULT_BOOTSTRAP_SEED;

    const valSuite = evaluateSuiteOnSplit({
        splitLabel: "val",
        matches: split.val,
        shadow,
        currentPatch,
        thirtyDays,
        trainFits,
        bootstrapSamples,
        bootstrapSeed,
    });
    const valSubgroups = evaluateSubgroups({
        matches: split.val,
        outcomes: valSuite.outcomes,
        models: valSuite.models,
        metaBonusDeltasBalanced: valSuite.metaBonusDeltasBalanced,
        shadow,
        currentPatch,
        thirtyDays,
    });
    const valEval: SplitEvaluationPackage = {
        splitName: "val",
        matches: split.val,
        suite: valSuite,
        subgroups: valSubgroups,
    };

    let holdoutEval: SplitEvaluationPackage | undefined;
    if (options.unlockHoldout) {
        const holdoutMatches = split.getHoldoutMatches();
        const holdoutSuite = evaluateSuiteOnSplit({
            splitLabel: "holdout",
            matches: holdoutMatches,
            shadow,
            currentPatch,
            thirtyDays,
            trainFits,
            bootstrapSamples,
            bootstrapSeed,
        });
        const holdoutSubgroups = evaluateSubgroups({
            matches: holdoutMatches,
            outcomes: holdoutSuite.outcomes,
            models: holdoutSuite.models,
            metaBonusDeltasBalanced: holdoutSuite.metaBonusDeltasBalanced,
            shadow,
            currentPatch,
            thirtyDays,
        });
        holdoutEval = {
            splitName: "holdout",
            matches: holdoutMatches,
            suite: holdoutSuite,
            subgroups: holdoutSubgroups,
        };
    }

    const written = await writeEvaluationReports({
        runId: options.runId,
        reportsRoot: options.reportsRoot,
        generatedAtIso: new Date().toISOString(),
        manifest,
        audit: audit.summary,
        split,
        valEval,
        holdoutEval,
        calibrationRuns:
            pureOpt || fullOpt ? { pureOpt, fullOpt } : undefined,
    });

    return {
        manifest,
        audit,
        split,
        valEval,
        holdoutEval,
        pureOpt,
        fullOpt,
        written,
    };
}

type ParsedArgs = {
    command: string | undefined;
    flags: Record<string, string | boolean>;
};

const BOOLEAN_FLAGS = new Set([
    "help",
    "force",
    "unlock-holdout",
    "no-one-hop",
]);

function parseCliArgs(argv: readonly string[]): ParsedArgs {
    const args = argv[0] === "--" ? argv.slice(1) : argv;
    let command: string | undefined;
    const flags: Record<string, string | boolean> = {};

    let i = 0;
    while (i < args.length) {
        const tok = args[i]!;
        if (!tok.startsWith("-") && command === undefined) {
            command = tok;
            i++;
            continue;
        }
        if (tok === "-h" || tok === "--help") {
            flags.help = true;
            i++;
            continue;
        }
        if (tok.startsWith("--")) {
            const eqIdx = tok.indexOf("=");
            if (eqIdx !== -1) {
                const k = tok.slice(2, eqIdx);
                const v = tok.slice(eqIdx + 1);
                flags[k] = v;
                i++;
            } else {
                const k = tok.slice(2);
                const next = args[i + 1];
                if (
                    !BOOLEAN_FLAGS.has(k) &&
                    next !== undefined &&
                    !next.startsWith("-")
                ) {
                    flags[k] = next;
                    i += 2;
                } else {
                    flags[k] = true;
                    i++;
                }
            }
            continue;
        }
        i++;
    }

    return { command, flags };
}

function requireStringFlag(
    flags: Record<string, string | boolean>,
    name: string,
): string {
    const val = flags[name];
    if (typeof val !== "string" || val.trim() === "") {
        throw new Error(`Missing required flag --${name} <value>`);
    }
    return val.trim();
}

function optionalStringFlag(
    flags: Record<string, string | boolean>,
    name: string,
): string | undefined {
    const val = flags[name];
    return typeof val === "string" && val.trim() !== ""
        ? val.trim()
        : undefined;
}

function optionalIntFlag(
    flags: Record<string, string | boolean>,
    name: string,
): number | undefined {
    const raw = optionalStringFlag(flags, name);
    if (raw === undefined) return undefined;
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n)) {
        throw new Error(`Flag --${name} must be an integer (got "${raw}")`);
    }
    return n;
}

function optionalFloatFlag(
    flags: Record<string, string | boolean>,
    name: string,
): number | undefined {
    const raw = optionalStringFlag(flags, name);
    if (raw === undefined) return undefined;
    const n = Number(raw);
    if (!Number.isFinite(n)) {
        throw new Error(`Flag --${name} must be a number (got "${raw}")`);
    }
    return n;
}

function printHelp() {
    console.log(`Shakedown Out-of-Sample Validation & Calibration CLI

Usage:
  bun run src/cli.ts <command> [options]

Commands:
  snapshot   Download & freeze current-patch.json + 30-days.json with SHA-256 manifest
             --run <id> [--local-current <path>] [--local-30d <path>] [--min-champions <n>] [--force]

  collect    Resumable stratified Emerald+ Match-V5 collector (strictly post-snapshot & same patch)
             --run <id> [--target 50000] [--regions euw1,kr,na1] [--max-per-seed 4] [--max-per-hop-seed 2] [--no-one-hop]

  audit      Verify snapshot integrity, zero data leakage, patch consistency, & seed/tier stats
             --run <id> [--game-version-prefix <prefix>]

  evaluate   Evaluate packages/core analyzeDraft vs baselines & ablations on 60/20/20 split
             --run <id> [--unlock-holdout] [--game-version-prefix <prefix>] [--bootstrap 2000] [--seed <n>]

  calibrate  Run Train-only Post-Hoc + Shadow Nelder-Mead/Powell calibration & evaluate on Val
             --run <id> [--method hybrid|powell|nelder-mead] [--objective logloss|brier] [--unlock-holdout]
`);
}

async function main() {
    loadLocalEnv();
    const { command, flags } = parseCliArgs(process.argv.slice(2));

    if (!command || flags.help) {
        printHelp();
        process.exit(0);
    }

    const dataRoot = optionalStringFlag(flags, "data-dir");
    const reportsRoot = optionalStringFlag(flags, "reports-dir");

    switch (command) {
        case "snapshot": {
            const runId = requireStringFlag(flags, "run");
            const loaded = await createSnapshot({
                runId,
                dataRoot,
                localCurrentPath: optionalStringFlag(flags, "local-current"),
                local30dPath: optionalStringFlag(flags, "local-30d"),
                primaryBaseUrl: optionalStringFlag(flags, "primary-url"),
                fallbackBaseUrl: optionalStringFlag(flags, "fallback-url"),
                minChampions: optionalIntFlag(flags, "min-champions"),
                force: flags.force === true,
            });
            console.log(
                `[snapshot] Frozen run="${loaded.manifest.runId}" patch=${loaded.manifest.patchVersion} (${loaded.manifest.patchMajorMinor}) ts=${loaded.manifest.snapshotTimestampMs} (${loaded.manifest.snapshotIso}) champions=${loaded.manifest.championCount}`,
            );
            console.log(
                `[snapshot] sha256(current-patch)=${loaded.manifest.sha256CurrentPatch}`,
            );
            console.log(
                `[snapshot] sha256(30-days)=${loaded.manifest.sha256ThirtyDays}`,
            );
            break;
        }

        case "collect": {
            const runId = requireStringFlag(flags, "run");
            const targetMatches =
                optionalIntFlag(flags, "target") ??
                (process.env.COLLECT_TARGET
                    ? Number.parseInt(process.env.COLLECT_TARGET, 10)
                    : DEFAULT_TARGET_MATCHES);
            const regions = parseRegionsCsv(
                optionalStringFlag(flags, "regions") ??
                    process.env.RIOT_REGIONS,
            );
            const maxPerSeed =
                optionalIntFlag(flags, "max-per-seed") ??
                (process.env.COLLECT_MAX_PER_SEED
                    ? Number.parseInt(process.env.COLLECT_MAX_PER_SEED, 10)
                    : DEFAULT_MAX_PER_SEED);
            const maxPerHopSeed =
                optionalIntFlag(flags, "max-per-hop-seed") ??
                (process.env.COLLECT_MAX_PER_HOP_SEED
                    ? Number.parseInt(process.env.COLLECT_MAX_PER_HOP_SEED, 10)
                    : DEFAULT_MAX_PER_HOP_SEED);
            const oneHopEnabled = flags["no-one-hop"] !== true;

            const summary = await runCollector({
                runId,
                dataRoot,
                targetMatches,
                regions,
                maxPerSeed,
                maxPerHopSeed,
                oneHopEnabled,
            });

            const d0 = summary.acceptedByDepth[0] ?? 0;
            const d1 = summary.acceptedByDepth[1] ?? 0;
            console.log(
                `[collect] Finished (${summary.abortedBySignal ? "graceful interrupt" : "completed"}): accepted=${summary.totalAccepted}/${summary.targetMatches} (d0=${d0}, d1=${d1}), requests=${summary.requestsTotal}, 429s=${summary.rateLimit429s}, 5xx=${summary.serverErrors5xx}, summonerFallbacks=${summary.summonerFallbackCalls}`,
            );
            if (summary.abortedBySignal) {
                process.exit(0);
            }
            break;
        }

        case "audit": {
            const runId = requireStringFlag(flags, "run");
            const res = await runAuditPipeline({
                runId,
                dataRoot,
                gameVersionPrefix: optionalStringFlag(
                    flags,
                    "game-version-prefix",
                ),
            });
            const s = res.summary;
            console.log(`=== Audit Report: ${runId} ===`);
            console.log(`Total Valid Matches: ${s.totalMatches}`);
            console.log(
                `Leakage Violations (game_start_ts < snapshotTimestampMs): ${s.leakageViolations}`,
            );
            console.log(`Patch Mismatches: ${s.patchMismatches}`);
            console.log(
                `Time Range: ${s.minGameStartTs ? new Date(s.minGameStartTs).toISOString() : "n/a"} .. ${s.maxGameStartTs ? new Date(s.maxGameStartTs).toISOString() : "n/a"}`,
            );
            console.log(
                `Global Blue WR: ${(s.blueWinrate * 100).toFixed(2)}% [95% Wilson CI: ${(s.blueWilsonLower * 100).toFixed(2)}% .. ${(s.blueWilsonUpper * 100).toFixed(2)}%]`,
            );
            console.log(
                `Active Seeds: ${s.uniqueSeedsActive} (avg=${s.avgMatchesPerSeed.toFixed(2)}, max=${s.maxMatchesPerSeed})`,
            );
            console.log(
                `<1% PR Champion Share: ${(s.lt1PctShare * 100).toFixed(2)}% appearances (${(s.lt1PctMatchShare * 100).toFixed(2)}% of matches)`,
            );
            console.log("Regions:");
            for (const r of res.regionStats) {
                console.log(
                    `  - ${r.region}: n=${r.count}, blueWR=${(r.blueWinrate * 100).toFixed(2)}% [${(r.wilsonLower * 100).toFixed(2)}%, ${(r.wilsonUpper * 100).toFixed(2)}%]`,
                );
            }
            console.log("Seed Tiers:");
            for (const t of res.tierStats) {
                console.log(
                    `  - ${t.seedTier}: n=${t.count}, blueWR=${(t.blueWinrate * 100).toFixed(2)}%`,
                );
            }
            console.log("Seed Depth Breakdown:");
            const sdb = s.seedDepthBreakdown;
            console.log(
                `  - Global: depth=0 -> ${sdb.depth0Matches} (${(sdb.depth0Share * 100).toFixed(2)}%), depth=1 -> ${sdb.depth1Matches} (${(sdb.depth1Share * 100).toFixed(2)}%)`,
            );
            for (const rd of sdb.byRegion) {
                console.log(
                    `  - Region ${rd.region}: depth=0 -> ${rd.depth0Matches} (${(rd.depth0Share * 100).toFixed(2)}%), depth=1 -> ${rd.depth1Matches} (${(rd.depth1Share * 100).toFixed(2)}%)`,
                );
            }
            console.log(
                `  - Platinum Drift Guard (depth=1 seeds from EMERALD IV): ${sdb.emeraldIvOneHopSeeds} [${sdb.platinumDriftGuardPassed ? "OK" : "FAIL"}]`,
            );
            console.log(
                `  - Avg Accepted Matches per Active Seed: depth=0 -> ${sdb.depth0SeedStats.avgMatchesPerActiveSeed.toFixed(2)} (${sdb.depth0SeedStats.activeSeeds}/${sdb.depth0SeedStats.totalSeeds} active, max=${sdb.depth0SeedStats.maxMatchesPerSeed}), depth=1 -> ${sdb.depth1SeedStats.avgMatchesPerActiveSeed.toFixed(2)} (${sdb.depth1SeedStats.activeSeeds}/${sdb.depth1SeedStats.totalSeeds} active, max=${sdb.depth1SeedStats.maxMatchesPerSeed})`,
            );
            console.log("Distinct Game Versions:");
            for (const v of s.distinctGameVersions) {
                console.log(
                    `  - ${v.gameVersion}: n=${v.count} (${new Date(v.minTs).toISOString()} .. ${new Date(v.maxTs).toISOString()})`,
                );
            }
            if (res.topRejectReasons.length > 0) {
                console.log("Top Reject Reasons:");
                for (const rr of res.topRejectReasons) {
                    console.log(`  - ${rr.rejectReason}: ${rr.count}`);
                }
            }
            if (!res.passed) {
                console.error(`AUDIT FAILED: ${res.failures.join("; ")}`);
                process.exit(1);
            }
            console.log("AUDIT PASSED.");
            break;
        }

        case "evaluate":
        case "calibrate": {
            const runId = requireStringFlag(flags, "run");
            const methodRaw = optionalStringFlag(flags, "method") ?? "hybrid";
            if (
                methodRaw !== "hybrid" &&
                methodRaw !== "powell" &&
                methodRaw !== "nelder-mead"
            ) {
                throw new Error(
                    `Invalid --method "${methodRaw}". Expected hybrid|powell|nelder-mead`,
                );
            }
            const objRaw = optionalStringFlag(flags, "objective") ?? "logloss";
            if (objRaw !== "logloss" && objRaw !== "brier") {
                throw new Error(
                    `Invalid --objective "${objRaw}". Expected logloss|brier`,
                );
            }

            const result = await runEvaluatePipeline({
                runId,
                dataRoot,
                reportsRoot,
                gameVersionPrefix: optionalStringFlag(
                    flags,
                    "game-version-prefix",
                ),
                unlockHoldout: flags["unlock-holdout"] === true,
                splitSeed: optionalIntFlag(flags, "seed"),
                bootstrapSamples: optionalIntFlag(flags, "bootstrap"),
                runCalibrate: command === "calibrate",
                calibrateMethod: methodRaw,
                calibrateObjective: objRaw,
                calibrateL2: optionalFloatFlag(flags, "l2"),
                calibrateMaxIter: optionalIntFlag(flags, "max-iter"),
            });

            console.log(
                `[${command}] Completed for run="${runId}" (Train=${result.split.counts.train}, Val=${result.split.counts.val}, Holdout=${result.split.counts.holdout} ${result.split.isHoldoutUnlocked ? "UNLOCKED" : "SEALED"})`,
            );
            for (const m of result.valEval.suite.models) {
                console.log(
                    `  [VAL] ${m.name.padEnd(32)} LogLoss=${m.metrics.logLoss.toFixed(5)} Brier=${m.metrics.brier.toFixed(5)} AUC=${m.metrics.rocAuc.toFixed(4)} ECE=${m.metrics.ece.toFixed(5)}`,
                );
            }
            if (result.holdoutEval) {
                for (const m of result.holdoutEval.suite.models) {
                    console.log(
                        `  [HOLDOUT] ${m.name.padEnd(28)} LogLoss=${m.metrics.logLoss.toFixed(5)} Brier=${m.metrics.brier.toFixed(5)} AUC=${m.metrics.rocAuc.toFixed(4)} ECE=${m.metrics.ece.toFixed(5)}`,
                    );
                }
            }
            console.log(`[${command}] Reports written to: ${result.written.reportsDir}`);
            break;
        }

        default: {
            console.error(`Unknown command "${command}".`);
            printHelp();
            process.exit(1);
        }
    }
}

if (import.meta.main) {
    main().catch((err) => {
        const msg =
            err instanceof Error
                ? redactSecrets(err.message, process.env.RIOT_API_KEY)
                : redactSecrets(String(err), process.env.RIOT_API_KEY);
        console.error(`[error] ${msg}`);
        process.exit(1);
    });
}
