import { Database } from "bun:sqlite";
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAuditPipeline, runEvaluatePipeline } from "../src/cli";
import {
    ROLES,
    Role,
    defaultChampionRoleData,
    sigmoid,
    type Dataset,
    type RoleLineup,
} from "../src/core-bridge";
import { ValidationDatabase, type StoredMatch } from "../src/db";
import { createMulberry32 } from "../src/evaluation/bootstrap";
import { HoldoutGuardError } from "../src/evaluation/split";
import { runCollector } from "../src/riot/collector";
import { createSnapshot, loadVerifiedSnapshot } from "../src/snapshot";

function buildMiniFixtures(): {
    currentPatch: Dataset;
    thirtyDays: Dataset;
    pools: Record<Role, { key: string; latentEdge: number; sampleWeight: number }[]>;
} {
    // 5 champions per role = 25 champions total (includes <1% PR strong niche picks)
    const pools: Record<
        Role,
        {
            key: string;
            games: number;
            wr: number;
            latentEdge: number;
            banRate: number;
            sampleWeight: number;
        }[]
    > = {
        [Role.Top]: [
            { key: "1001", games: 30000, wr: 0.565, latentEdge: 0.42, banRate: 0.14, sampleWeight: 0.28 },
            { key: "1002", games: 28000, wr: 0.53, latentEdge: 0.18, banRate: 0.08, sampleWeight: 0.28 },
            { key: "1003", games: 25000, wr: 0.495, latentEdge: -0.05, banRate: 0.03, sampleWeight: 0.22 },
            { key: "1004", games: 16500, wr: 0.445, latentEdge: -0.38, banRate: 0.01, sampleWeight: 0.17 },
            { key: "1005", games: 350, wr: 0.542, latentEdge: 0.22, banRate: 0.005, sampleWeight: 0.05 }, // <1% PR niche
        ],
        [Role.Jungle]: [
            { key: "2001", games: 31000, wr: 0.56, latentEdge: 0.4, banRate: 0.18, sampleWeight: 0.28 },
            { key: "2002", games: 26000, wr: 0.525, latentEdge: 0.16, banRate: 0.07, sampleWeight: 0.27 },
            { key: "2003", games: 24000, wr: 0.492, latentEdge: -0.06, banRate: 0.02, sampleWeight: 0.22 },
            { key: "2004", games: 18600, wr: 0.442, latentEdge: -0.4, banRate: 0.01, sampleWeight: 0.18 },
            { key: "2005", games: 400, wr: 0.536, latentEdge: 0.18, banRate: 0.004, sampleWeight: 0.05 }, // <1% PR niche
        ],
        [Role.Middle]: [
            { key: "3001", games: 32000, wr: 0.558, latentEdge: 0.38, banRate: 0.2, sampleWeight: 0.29 },
            { key: "3002", games: 27000, wr: 0.526, latentEdge: 0.17, banRate: 0.09, sampleWeight: 0.27 },
            { key: "3003", games: 23000, wr: 0.496, latentEdge: -0.04, banRate: 0.03, sampleWeight: 0.22 },
            { key: "3004", games: 17650, wr: 0.446, latentEdge: -0.37, banRate: 0.02, sampleWeight: 0.17 },
            { key: "3005", games: 350, wr: 0.545, latentEdge: 0.21, banRate: 0.002, sampleWeight: 0.05 }, // <1% PR niche
        ],
        [Role.Bottom]: [
            { key: "4001", games: 33000, wr: 0.555, latentEdge: 0.36, banRate: 0.12, sampleWeight: 0.3 },
            { key: "4002", games: 26000, wr: 0.522, latentEdge: 0.15, banRate: 0.05, sampleWeight: 0.26 },
            { key: "4003", games: 22000, wr: 0.493, latentEdge: -0.05, banRate: 0.02, sampleWeight: 0.21 },
            { key: "4004", games: 18700, wr: 0.45, latentEdge: -0.35, banRate: 0.01, sampleWeight: 0.18 },
            { key: "4005", games: 300, wr: 0.538, latentEdge: 0.19, banRate: 0.003, sampleWeight: 0.05 }, // <1% PR niche
        ],
        [Role.Support]: [
            { key: "5001", games: 30000, wr: 0.562, latentEdge: 0.41, banRate: 0.15, sampleWeight: 0.28 },
            { key: "5002", games: 25000, wr: 0.525, latentEdge: 0.16, banRate: 0.06, sampleWeight: 0.26 },
            { key: "5003", games: 24000, wr: 0.495, latentEdge: -0.04, banRate: 0.02, sampleWeight: 0.23 },
            { key: "5004", games: 20600, wr: 0.444, latentEdge: -0.39, banRate: 0.01, sampleWeight: 0.18 },
            { key: "5005", games: 400, wr: 0.54, latentEdge: 0.2, banRate: 0.004, sampleWeight: 0.05 }, // <1% PR niche
        ],
    };

    const makeDataset = (isFull: boolean): Dataset => {
        const championData: Dataset["championData"] = {};
        const scale = isFull ? 4 : 1;

        for (const role of ROLES) {
            for (const c of pools[role]) {
                const statsByRole = Object.fromEntries(
                    ROLES.map((r) => {
                        const d = defaultChampionRoleData();
                        if (r === role) {
                            d.games = c.games * scale;
                            d.wins = c.games * scale * c.wr;
                            d.banRate = c.banRate;
                        }
                        return [r, d];
                    }),
                ) as Dataset["championData"][string]["statsByRole"];

                championData[c.key] = {
                    id: `Champ${c.key}`,
                    key: c.key,
                    name: `Champ ${c.key}`,
                    i18n: {},
                    statsByRole,
                };
            }
        }

        return {
            version: isFull ? "30" : "16.24.1",
            date: "2026-12-10T10:00:00.000Z",
            championData,
            itemData: {},
            runeData: {},
            runePathData: {},
            statShardData: {},
            summonerSpellData: {},
        };
    };

    const currentPatch = makeDataset(false);
    const thirtyDays = makeDataset(true);

    // Add real counter matchups & bot synergies
    thirtyDays.championData["1001"]!.statsByRole[Role.Top].matchup[Role.Top]["1004"] = {
        championKey: "1004",
        games: 3000,
        wins: 1740,
    };
    thirtyDays.championData["1004"]!.statsByRole[Role.Top].matchup[Role.Top]["1001"] = {
        championKey: "1001",
        games: 3000,
        wins: 1260,
    };
    thirtyDays.championData["4001"]!.statsByRole[Role.Bottom].synergy[Role.Support]["5001"] = {
        championKey: "5001",
        games: 4000,
        wins: 2240,
    };
    thirtyDays.championData["5001"]!.statsByRole[Role.Support].synergy[Role.Bottom]["4001"] = {
        championKey: "4001",
        games: 4000,
        wins: 2240,
    };

    const simplifiedPools = Object.fromEntries(
        ROLES.map((r) => [
            r,
            pools[r].map((c) => ({
                key: c.key,
                latentEdge: c.latentEdge,
                sampleWeight: c.sampleWeight,
            })),
        ]),
    ) as Record<
        Role,
        { key: string; latentEdge: number; sampleWeight: number }[]
    >;

    return { currentPatch, thirtyDays, pools: simplifiedPools };
}

describe("End-to-End Validation Pipeline Smoke Test (1,000 synthetic matches)", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "shakedown-val-e2e-"));
    const dataRoot = join(tempRoot, "data");
    const reportsRoot = join(tempRoot, "reports");
    const runId = "e2e-smoke";

    afterAll(() => {
        rmSync(tempRoot, { recursive: true, force: true });
    });

    test("runs snapshot -> tamper check -> 1000-match SQLite -> audit -> evaluate (Holdout sealed) -> calibrate (unlock holdout) -> reports", async () => {
        const { currentPatch, thirtyDays, pools } = buildMiniFixtures();
        const currPath = join(tempRoot, "src-current.json");
        const fullPath = join(tempRoot, "src-30d.json");
        await Bun.write(currPath, JSON.stringify(currentPatch));
        await Bun.write(fullPath, JSON.stringify(thirtyDays));

        const fixedSnapTs = 1_790_000_000_000;
        const snap = await createSnapshot({
            runId,
            dataRoot,
            localCurrentPath: currPath,
            local30dPath: fullPath,
            minChampions: 20,
            nowMs: () => fixedSnapTs,
        });
        expect(snap.manifest.patchMajorMinor).toBe("16.24");
        expect(snap.manifest.championCount).toBe(25);

        // Verify tamper detection on snapshot SHA-256
        const snapshotCurrentFile = join(
            dataRoot,
            runId,
            "snapshot",
            "current-patch.json",
        );
        const origText = await Bun.file(snapshotCurrentFile).text();
        await Bun.write(snapshotCurrentFile, origText + " ");
        await expect(loadVerifiedSnapshot(runId, dataRoot)).rejects.toThrow(
            /integrity check failed/i,
        );
        // Restore valid snapshot
        await Bun.write(snapshotCurrentFile, origText);

        // Populate 1,000 synthetic post-snapshot 5v5 matches across 3 regions, 3 tiers, and 2 B-patches
        const dbPath = join(dataRoot, runId, "matches.sqlite");
        const db = new ValidationDatabase(dbPath);
        db.initializeRunMeta(runId, snap.manifest, 1000, fixedSnapTs);

        const rng = createMulberry32(2026);
        const regions = ["euw1", "kr", "na1"] as const;
        const tiers = ["EMERALD", "DIAMOND", "MASTER"] as const;

        const acceptedBatch: {
            match: StoredMatch;
            fetchedAt: number;
        }[] = [];

        const pickWeightedIdx = (
            pool: { sampleWeight: number }[],
            excludeIdx?: number,
        ) => {
            let total = 0;
            for (let k = 0; k < pool.length; k++) {
                if (k !== excludeIdx) total += pool[k]!.sampleWeight;
            }
            let r = rng() * total;
            for (let k = 0; k < pool.length; k++) {
                if (k === excludeIdx) continue;
                r -= pool[k]!.sampleWeight;
                if (r <= 0) return k;
            }
            return excludeIdx === 0 ? 1 : 0;
        };

        for (let i = 0; i < 1000; i++) {
            const blueLineupPartial: Partial<RoleLineup> = {};
            const redLineupPartial: Partial<RoleLineup> = {};
            let latentLogit = 0.04; // Slight realistic Blue-side advantage

            for (const role of ROLES) {
                const pool = pools[role];
                const bIdx = pickWeightedIdx(pool);
                const rIdx = pickWeightedIdx(pool, bIdx);

                const bPick = pool[bIdx]!;
                const rPick = pool[rIdx]!;
                blueLineupPartial[role] = bPick.key;
                redLineupPartial[role] = rPick.key;
                latentLogit += bPick.latentEdge - rPick.latentEdge;
            }

            const trueProb = sigmoid(latentLogit);
            const blueWin: 0 | 1 = rng() < trueProb ? 1 : 0;
            const region = regions[i % regions.length]!;
            const seedTier =
                i % 15 === 0
                    ? tiers[2]
                    : i % 4 === 0
                      ? tiers[1]
                      : tiers[0];
            const gameVersion =
                i < 500 ? "16.24.701.1000" : "16.24.715.2000";

            acceptedBatch.push({
                match: {
                    matchId: `${region.toUpperCase()}_${100000 + i}`,
                    region,
                    seedTier,
                    gameVersion,
                    gameStartTs: fixedSnapTs + 10_000 + i * 30_000,
                    gameDuration: 1500 + (i % 600),
                    blueWin,
                    blueLineup: blueLineupPartial as RoleLineup,
                    redLineup: redLineupPartial as RoleLineup,
                    blueTeamJson: "[]",
                    redTeamJson: "[]",
                },
                fetchedAt: fixedSnapTs + 10_000,
            });
        }

        // Insert 250 synthetic seeds for seed-ratio audit
        db.insertSeedsBatch(
            Array.from({ length: 250 }, (_, s) => ({
                puuid: `seed-${s}`,
                region: regions[s % 3]!,
                tier: "EMERALD",
                division: "II",
            })),
        );
        for (let s = 0; s < 250; s++) {
            db.updateSeedStatus(`seed-${s}`, "done", 4, fixedSnapTs + 20_000);
        }

        db.recordMatchOutcomeBatch({
            accepted: acceptedBatch,
            rejected: [],
        });
        db.close();

        // 1. Audit
        const auditRes = await runAuditPipeline({ runId, dataRoot });
        expect(auditRes.passed).toBe(true);
        expect(auditRes.summary.totalMatches).toBe(1000);
        expect(auditRes.summary.leakageViolations).toBe(0);
        expect(auditRes.summary.patchMismatches).toBe(0);
        expect(auditRes.summary.distinctGameVersions).toHaveLength(2);
        expect(auditRes.summary.lt1PctMatchShare).toBeGreaterThan(0.1);

        // 2. Evaluate (Holdout MUST stay sealed!)
        const evalSealed = await runEvaluatePipeline({
            runId,
            dataRoot,
            reportsRoot,
            bootstrapSamples: 200,
            runCalibrate: false,
        });
        expect(evalSealed.split.counts.train).toBe(600);
        expect(evalSealed.split.counts.val).toBe(200);
        expect(evalSealed.split.counts.holdout).toBe(200);
        expect(evalSealed.split.isHoldoutUnlocked).toBe(false);
        expect(() => evalSealed.split.getHoldoutMatches()).toThrow(
            HoldoutGuardError,
        );
        expect(evalSealed.holdoutEval).toBeUndefined();
        expect(existsSync(evalSealed.written.reportMdPath)).toBe(true);
        expect(existsSync(evalSealed.written.metricsJsonPath)).toBe(true);
        expect(existsSync(evalSealed.written.calibrationBucketsCsvPath)).toBe(
            true,
        );
        expect(existsSync(evalSealed.written.predictionsValCsvPath)).toBe(true);
        expect(
            existsSync(join(evalSealed.written.reportsDir, "predictions_holdout.csv")),
        ).toBe(false);

        // 3. Calibrate + explicit --unlock-holdout
        const calUnlocked = await runEvaluatePipeline({
            runId,
            dataRoot,
            reportsRoot,
            bootstrapSamples: 200,
            runCalibrate: true,
            calibrateMethod: "hybrid",
            calibrateMaxIter: 50,
            unlockHoldout: true,
        });
        expect(calUnlocked.split.isHoldoutUnlocked).toBe(true);
        expect(calUnlocked.holdoutEval).toBeDefined();
        expect(calUnlocked.holdoutEval!.matches).toHaveLength(200);
        expect(calUnlocked.pureOpt).toBeDefined();
        expect(calUnlocked.fullOpt).toBeDefined();
        expect(calUnlocked.pureOpt!.trainLossAfter).toBeLessThanOrEqual(
            calUnlocked.pureOpt!.trainLossBefore + 1e-6,
        );

        const prodVal = calUnlocked.valEval.suite.models.find(
            (m) => m.name === "shakedown_prod_balanced",
        )!;
        const coinVal = calUnlocked.valEval.suite.models.find(
            (m) => m.name === "coinflip",
        )!;
        expect(prodVal.metrics.rocAuc).toBeGreaterThan(0.6);
        expect(prodVal.metrics.logLoss).toBeLessThan(coinVal.metrics.logLoss);

        // Verify all output report files exist and holdout CSV is now written
        expect(calUnlocked.written.predictionsHoldoutCsvPath).toBeDefined();
        expect(
            existsSync(calUnlocked.written.predictionsHoldoutCsvPath!),
        ).toBe(true);

        const mdText = await Bun.file(calUnlocked.written.reportMdPath).text();
        expect(mdText).toContain("SEALED HOLDOUT EVALUATION");
        expect(mdText).toContain("Systematic Ablation Study");
        expect(mdText).toContain("shadow_pure_prediction_opt");
        expect(mdText).not.toContain("RGAPI-");
    });

    test("runCollector supports League-V4 puuid + Summoner-V4 fallback, anti-grinder cap, and resumability", async () => {
        const { currentPatch, thirtyDays } = buildMiniFixtures();
        const currPath = join(tempRoot, "col-curr.json");
        const fullPath = join(tempRoot, "col-30d.json");
        await Bun.write(currPath, JSON.stringify(currentPatch));
        await Bun.write(fullPath, JSON.stringify(thirtyDays));

        const colRunId = "collector-mock";
        const snapTs = 1_790_000_000_000;
        await createSnapshot({
            runId: colRunId,
            dataRoot,
            localCurrentPath: currPath,
            local30dPath: fullPath,
            minChampions: 20,
            nowMs: () => snapTs,
        });

        const fetchedMatchDetailIds: string[] = [];
        let summonerFallbackHits = 0;

        const makeMatchPayload = (
            matchId: string,
            gameStartTimestamp: number,
            queueId = 420,
        ) => ({
            metadata: { matchId },
            info: {
                endOfGameResult: "GameComplete",
                queueId,
                gameVersion: "16.24.710.100",
                gameStartTimestamp,
                gameDuration: 1800,
                participants: [
                    { championId: 1001, teamId: 100, teamPosition: "TOP", win: true, gameEndedInEarlySurrender: false },
                    { championId: 2001, teamId: 100, teamPosition: "JUNGLE", win: true, gameEndedInEarlySurrender: false },
                    { championId: 3001, teamId: 100, teamPosition: "MIDDLE", win: true, gameEndedInEarlySurrender: false },
                    { championId: 4001, teamId: 100, teamPosition: "BOTTOM", win: true, gameEndedInEarlySurrender: false },
                    { championId: 5001, teamId: 100, teamPosition: "UTILITY", win: true, gameEndedInEarlySurrender: false },
                    { championId: 1002, teamId: 200, teamPosition: "TOP", win: false, gameEndedInEarlySurrender: false },
                    { championId: 2002, teamId: 200, teamPosition: "JUNGLE", win: false, gameEndedInEarlySurrender: false },
                    { championId: 3002, teamId: 200, teamPosition: "MIDDLE", win: false, gameEndedInEarlySurrender: false },
                    { championId: 4002, teamId: 200, teamPosition: "BOTTOM", win: false, gameEndedInEarlySurrender: false },
                    { championId: 5002, teamId: 200, teamPosition: "UTILITY", win: false, gameEndedInEarlySurrender: false },
                ],
            },
        });

        const mockFetch = (async (input: string | URL | Request) => {
            const urlStr = typeof input === "string" ? input : input.toString();
            const u = new URL(urlStr);

            if (u.pathname.includes("/lol/league/v4/entries/")) {
                if (u.searchParams.get("page") === "1") {
                    return new Response(
                        JSON.stringify([
                            { puuid: "puuid-direct-1" },
                            { summonerId: "sum-fallback-2" }, // no puuid => triggers Summoner-V4 fallback!
                            { puuid: "puuid-direct-3" },
                        ]),
                        { status: 200 },
                    );
                }
                return new Response(JSON.stringify([]), { status: 200 });
            }

            if (u.pathname.includes("/lol/league/v4/")) {
                return new Response(JSON.stringify({ entries: [] }), { status: 200 });
            }

            if (u.pathname.includes("/lol/summoner/v4/summoners/")) {
                summonerFallbackHits++;
                return new Response(
                    JSON.stringify({ puuid: "puuid-resolved-2" }),
                    { status: 200 },
                );
            }

            if (u.pathname.endsWith("/ids")) {
                expect(u.searchParams.get("queue")).toBe("420");
                expect(u.searchParams.get("type")).toBe("ranked");
                expect(u.searchParams.get("startTime")).toBe(
                    String(Math.floor(snapTs / 1000)),
                );

                if (u.pathname.includes("puuid-direct-1")) {
                    // Seed 1 has 4 candidate matches (1 invalid queue + 3 valid) while maxPerSeed=2
                    return new Response(
                        JSON.stringify([
                            "EUW1_10",
                            "EUW1_11",
                            "EUW1_12",
                            "EUW1_13",
                        ]),
                        { status: 200 },
                    );
                }
                if (u.pathname.includes("puuid-resolved-2")) {
                    return new Response(
                        JSON.stringify(["EUW1_11", "EUW1_20", "EUW1_21"]),
                        { status: 200 },
                    );
                }
                return new Response(
                    JSON.stringify(["EUW1_30", "EUW1_31"]),
                    { status: 200 },
                );
            }

            if (u.pathname.includes("/lol/match/v5/matches/")) {
                const matchId = u.pathname.split("/").pop()!;
                fetchedMatchDetailIds.push(matchId);
                if (matchId === "EUW1_10") {
                    // Wrong queue -> rejected
                    return new Response(
                        JSON.stringify(makeMatchPayload(matchId, snapTs + 1000, 440)),
                        { status: 200 },
                    );
                }
                return new Response(
                    JSON.stringify(makeMatchPayload(matchId, snapTs + 5000, 420)),
                    { status: 200 },
                );
            }

            return new Response("Not Found", { status: 404 });
        }) as unknown as typeof fetch;

        // First run: target=3, maxPerSeed=2 (pure depth=0 with oneHopEnabled=false)
        const sum1 = await runCollector({
            runId: colRunId,
            dataRoot,
            targetMatches: 3,
            regions: ["euw1"],
            maxPerSeed: 2,
            oneHopEnabled: false,
            statusIntervalMs: 60_000,
            apiKey: "RGAPI-MOCK-TEST-KEY",
            fetchImpl: mockFetch,
            onLog: () => {},
        });

        expect(sum1.totalAccepted).toBe(3);
        expect(summonerFallbackHits).toBe(1);
        expect(sum1.summonerFallbackCalls).toBe(1);

        // Resume run: target=5 (must NOT re-fetch already seen EUW1_10/11/12/20!)
        const beforeResumeDetailCount = fetchedMatchDetailIds.length;
        const sum2 = await runCollector({
            runId: colRunId,
            dataRoot,
            targetMatches: 5,
            regions: ["euw1"],
            maxPerSeed: 2,
            oneHopEnabled: false,
            statusIntervalMs: 60_000,
            apiKey: "RGAPI-MOCK-TEST-KEY",
            fetchImpl: mockFetch,
            onLog: () => {},
        });

        expect(sum2.totalAccepted).toBe(5);
        const resumedIds = fetchedMatchDetailIds.slice(beforeResumeDetailCount);
        expect(resumedIds).not.toContain("EUW1_10");
        expect(resumedIds).not.toContain("EUW1_11");
        expect(resumedIds).not.toContain("EUW1_12");
    });

    test("non-destructive SQLite schema migration preserves pre-existing seeds and matches at depth=0", () => {
        const legacyDbPath = join(tempRoot, "legacy-matches.sqlite");
        const rawDb = new Database(legacyDbPath);
        rawDb.exec(`
            CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE seed_cursors (
                region TEXT NOT NULL,
                tier TEXT NOT NULL,
                division TEXT NOT NULL,
                next_page INTEGER NOT NULL DEFAULT 1,
                exhausted INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (region, tier, division)
            );
            CREATE TABLE seeds (
                puuid TEXT PRIMARY KEY,
                region TEXT NOT NULL,
                tier TEXT NOT NULL,
                division TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                accepted_matches INTEGER NOT NULL DEFAULT 0,
                last_fetched_at INTEGER
            );
            CREATE TABLE seen_matches (
                match_id TEXT PRIMARY KEY,
                region TEXT NOT NULL,
                status TEXT NOT NULL,
                reject_reason TEXT,
                fetched_at INTEGER NOT NULL
            );
            CREATE TABLE matches (
                match_id TEXT PRIMARY KEY,
                region TEXT NOT NULL,
                seed_tier TEXT NOT NULL,
                game_version TEXT NOT NULL,
                game_start_ts INTEGER NOT NULL,
                game_duration INTEGER NOT NULL,
                blue_win INTEGER NOT NULL,
                blue_top TEXT NOT NULL,
                blue_jg TEXT NOT NULL,
                blue_mid TEXT NOT NULL,
                blue_bot TEXT NOT NULL,
                blue_sup TEXT NOT NULL,
                red_top TEXT NOT NULL,
                red_jg TEXT NOT NULL,
                red_mid TEXT NOT NULL,
                red_bot TEXT NOT NULL,
                red_sup TEXT NOT NULL,
                blue_team_json TEXT NOT NULL,
                red_team_json TEXT NOT NULL
            );

            INSERT INTO seeds (puuid, region, tier, division, status, accepted_matches, last_fetched_at)
            VALUES ('legacy-seed-1', 'euw1', 'EMERALD', 'II', 'done', 3, 1790000010000);

            INSERT INTO matches (
                match_id, region, seed_tier, game_version, game_start_ts, game_duration,
                blue_win, blue_top, blue_jg, blue_mid, blue_bot, blue_sup,
                red_top, red_jg, red_mid, red_bot, red_sup,
                blue_team_json, red_team_json
            ) VALUES (
                'EUW1_LEGACY_1', 'euw1', 'EMERALD', '16.24.700.1', 1790000005000, 1800,
                1, '1001', '2001', '3001', '4001', '5001',
                '1002', '2002', '3002', '4002', '5002',
                '[]', '[]'
            );
        `);
        rawDb.close();

        const migrated = new ValidationDatabase(legacyDbPath);
        const seedCols = migrated.db
            .query<{ name: string }, []>("PRAGMA table_info(seeds)")
            .all()
            .map((c) => c.name);
        const matchCols = migrated.db
            .query<{ name: string }, []>("PRAGMA table_info(matches)")
            .all()
            .map((c) => c.name);
        const seedIdxs = migrated.db
            .query<{ name: string }, []>("PRAGMA index_list(seeds)")
            .all()
            .map((i) => i.name);

        expect(seedCols).toContain("depth");
        expect(matchCols).toContain("seed_depth");
        expect(seedIdxs).toContain("idx_seeds_region_status_depth");

        const legacySeedRow = migrated.db
            .query<{ depth: number; accepted_matches: number }, []>(
                "SELECT depth, accepted_matches FROM seeds WHERE puuid = 'legacy-seed-1'",
            )
            .get();
        expect(legacySeedRow?.depth).toBe(0);
        expect(legacySeedRow?.accepted_matches).toBe(3);

        const loadedMatches = migrated.loadAllMatches();
        expect(loadedMatches).toHaveLength(1);
        expect(loadedMatches[0]!.matchId).toBe("EUW1_LEGACY_1");
        expect(loadedMatches[0]!.seedDepth).toBe(0);
        migrated.close();
    });

    test("1-Hop active seeding triggers 9 depth=1 seeds on EMERALD III, never recurses to depth=2, enforces maxPerHopSeed, and populates audit breakdown", async () => {
        const { currentPatch, thirtyDays } = buildMiniFixtures();
        const currPath = join(tempRoot, "hop-curr.json");
        const fullPath = join(tempRoot, "hop-30d.json");
        await Bun.write(currPath, JSON.stringify(currentPatch));
        await Bun.write(fullPath, JSON.stringify(thirtyDays));

        const hopRunId = "one-hop-e3";
        const snapTs = 1_790_000_000_000;
        const snap = await createSnapshot({
            runId: hopRunId,
            dataRoot,
            localCurrentPath: currPath,
            local30dPath: fullPath,
            minChampions: 20,
            nowMs: () => snapTs,
        });

        // Pre-seed two depth=0 EMERALD III seeds:
        // - seed-d0-main (plays EUW1_100 with existing-d0-buddy + 8 new hop-2..hop-9 players)
        // - existing-d0-buddy (already depth=0; INSERT OR IGNORE must preserve its depth=0!)
        const dbPath = join(dataRoot, hopRunId, "matches.sqlite");
        const prepDb = new ValidationDatabase(dbPath);
        prepDb.initializeRunMeta(hopRunId, snap.manifest, 6, snapTs);
        prepDb.insertSeedsBatch([
            {
                puuid: "seed-d0-main",
                region: "euw1",
                tier: "EMERALD",
                division: "III",
                depth: 0,
            },
            {
                puuid: "existing-d0-buddy",
                region: "euw1",
                tier: "EMERALD",
                division: "III",
                depth: 0,
            },
        ]);
        prepDb.close();

        const makeMatchWithPuuids = (
            matchId: string,
            puuids: readonly string[],
            tsOffset = 5000,
        ) => ({
            metadata: { matchId, participants: puuids },
            info: {
                endOfGameResult: "GameComplete",
                queueId: 420,
                gameVersion: "16.24.710.100",
                gameStartTimestamp: snapTs + tsOffset,
                gameDuration: 1800,
                participants: [
                    { puuid: puuids[0]!, championId: 1001, teamId: 100, teamPosition: "TOP", win: true, gameEndedInEarlySurrender: false },
                    { puuid: puuids[1]!, championId: 2001, teamId: 100, teamPosition: "JUNGLE", win: true, gameEndedInEarlySurrender: false },
                    { puuid: puuids[2]!, championId: 3001, teamId: 100, teamPosition: "MIDDLE", win: true, gameEndedInEarlySurrender: false },
                    { puuid: puuids[3]!, championId: 4001, teamId: 100, teamPosition: "BOTTOM", win: true, gameEndedInEarlySurrender: false },
                    { puuid: puuids[4]!, championId: 5001, teamId: 100, teamPosition: "UTILITY", win: true, gameEndedInEarlySurrender: false },
                    { puuid: puuids[5]!, championId: 1002, teamId: 200, teamPosition: "TOP", win: false, gameEndedInEarlySurrender: false },
                    { puuid: puuids[6]!, championId: 2002, teamId: 200, teamPosition: "JUNGLE", win: false, gameEndedInEarlySurrender: false },
                    { puuid: puuids[7]!, championId: 3002, teamId: 200, teamPosition: "MIDDLE", win: false, gameEndedInEarlySurrender: false },
                    { puuid: puuids[8]!, championId: 4002, teamId: 200, teamPosition: "BOTTOM", win: false, gameEndedInEarlySurrender: false },
                    { puuid: puuids[9]!, championId: 5002, teamId: 200, teamPosition: "UTILITY", win: false, gameEndedInEarlySurrender: false },
                ],
            },
        });

        const lobby100 = [
            "seed-d0-main",
            "existing-d0-buddy",
            "hop-2",
            "hop-3",
            "hop-4",
            "hop-5",
            "hop-6",
            "hop-7",
            "hop-8",
            "hop-9",
        ];

        const mockFetch = (async (input: string | URL | Request) => {
            const u = new URL(
                typeof input === "string" ? input : input.toString(),
            );
            if (u.pathname.includes("/lol/league/v4/")) {
                return new Response(
                    JSON.stringify(
                        u.pathname.includes("/entries/") ? [] : { entries: [] },
                    ),
                    { status: 200 },
                );
            }
            if (u.pathname.endsWith("/ids")) {
                if (u.pathname.includes("seed-d0-main")) {
                    return new Response(JSON.stringify(["EUW1_100"]), {
                        status: 200,
                    });
                }
                if (u.pathname.includes("hop-2")) {
                    // Has 4 candidate matches, but maxPerHopSeed=2 must cap at 2!
                    return new Response(
                        JSON.stringify([
                            "EUW1_100", // already seen -> skipped
                            "EUW1_201",
                            "EUW1_202",
                            "EUW1_203",
                            "EUW1_204",
                        ]),
                        { status: 200 },
                    );
                }
                if (u.pathname.includes("hop-3")) {
                    return new Response(
                        JSON.stringify([
                            "EUW1_301",
                            "EUW1_302",
                            "EUW1_303",
                        ]),
                        { status: 200 },
                    );
                }
                if (u.pathname.includes("hop-4")) {
                    return new Response(JSON.stringify(["EUW1_401"]), {
                        status: 200,
                    });
                }
                return new Response(JSON.stringify([]), { status: 200 });
            }
            if (u.pathname.includes("/lol/match/v5/matches/")) {
                const matchId = u.pathname.split("/").pop()!;
                if (matchId === "EUW1_100") {
                    return new Response(
                        JSON.stringify(makeMatchWithPuuids(matchId, lobby100)),
                        { status: 200 },
                    );
                }
                const d2Lobby = [
                    "hop-2",
                    ...Array.from(
                        { length: 9 },
                        (_, k) => `never-depth2-${matchId}-${k}`,
                    ),
                ];
                return new Response(
                    JSON.stringify(makeMatchWithPuuids(matchId, d2Lobby, 9000)),
                    { status: 200 },
                );
            }
            return new Response("Not Found", { status: 404 });
        }) as unknown as typeof fetch;

        const logs: string[] = [];
        const summary = await runCollector({
            runId: hopRunId,
            dataRoot,
            targetMatches: 6,
            regions: ["euw1"],
            maxPerSeed: 4,
            maxPerHopSeed: 2,
            oneHopEnabled: true,
            statusIntervalMs: 60_000,
            apiKey: "RGAPI-MOCK-HOP-KEY",
            fetchImpl: mockFetch,
            onLog: (m) => logs.push(m),
        });

        expect(summary.totalAccepted).toBe(6);
        expect(summary.acceptedByDepth[0]).toBe(1);
        expect(summary.acceptedByDepth[1]).toBe(5);
        expect(logs.some((l) => l.includes("d0=1 d1=5"))).toBe(true);

        const verifyDb = new ValidationDatabase(dbPath);
        // existing-d0-buddy must stay depth=0
        const buddyRow = verifyDb.db
            .query<{ depth: number }, []>(
                "SELECT depth FROM seeds WHERE puuid = 'existing-d0-buddy'",
            )
            .get();
        expect(buddyRow?.depth).toBe(0);

        // Exactly 8 new depth=1 seeds (hop-2..hop-9) enqueued from EUW1_100, inheriting EMERALD III
        const d1Seeds = verifyDb.db
            .query<
                { puuid: string; tier: string; division: string; depth: number; accepted_matches: number },
                []
            >(
                "SELECT puuid, tier, division, depth, accepted_matches FROM seeds WHERE depth = 1",
            )
            .all();
        expect(d1Seeds).toHaveLength(8);
        for (const s of d1Seeds) {
            expect(s.tier).toBe("EMERALD");
            expect(s.division).toBe("III");
            expect(s.accepted_matches).toBeLessThanOrEqual(2);
        }

        // Strict no-recursion guarantee: zero depth>=2 seeds or never-depth2-* PUUIDs
        const d2Count = verifyDb.db
            .query<{ cnt: number }, []>(
                "SELECT COUNT(*) AS cnt FROM seeds WHERE depth >= 2 OR puuid LIKE 'never-depth2-%'",
            )
            .get();
        expect(d2Count?.cnt).toBe(0);

        // hop-2 was strictly capped at maxPerHopSeed = 2
        const hop2Row = verifyDb.db
            .query<{ accepted_matches: number; status: string }, []>(
                "SELECT accepted_matches, status FROM seeds WHERE puuid = 'hop-2'",
            )
            .get();
        expect(hop2Row?.accepted_matches).toBe(2);
        expect(hop2Row?.status).toBe("done");
        verifyDb.close();

        // Audit report verifies Seed Depth Breakdown & EMERALD IV = 0 guard
        const auditRes = await runAuditPipeline({ runId: hopRunId, dataRoot });
        expect(auditRes.passed).toBe(true);
        const sdb = auditRes.summary.seedDepthBreakdown;
        expect(sdb.depth0Matches).toBe(1);
        expect(sdb.depth1Matches).toBe(5);
        expect(sdb.depth0Share).toBeCloseTo(1 / 6, 8);
        expect(sdb.depth1Share).toBeCloseTo(5 / 6, 8);
        expect(sdb.emeraldIvOneHopSeeds).toBe(0);
        expect(sdb.platinumDriftGuardPassed).toBe(true);
        expect(sdb.depth0SeedStats.avgMatchesPerActiveSeed).toBeCloseTo(1.0, 6);
        expect(sdb.depth1SeedStats.avgMatchesPerActiveSeed).toBeCloseTo(
            5 / 3,
            6,
        );
    });

    test("Platinum Drift Guard: EMERALD IV depth=0 seed triggers 0 depth=1 seeds, and audit flags EMERALD IV depth=1 violations", async () => {
        const { currentPatch, thirtyDays } = buildMiniFixtures();
        const currPath = join(tempRoot, "plat-curr.json");
        const fullPath = join(tempRoot, "plat-30d.json");
        await Bun.write(currPath, JSON.stringify(currentPatch));
        await Bun.write(fullPath, JSON.stringify(thirtyDays));

        const platRunId = "platinum-guard";
        const snapTs = 1_790_000_000_000;
        const snap = await createSnapshot({
            runId: platRunId,
            dataRoot,
            localCurrentPath: currPath,
            local30dPath: fullPath,
            minChampions: 20,
            nowMs: () => snapTs,
        });

        const dbPath = join(dataRoot, platRunId, "matches.sqlite");
        const prepDb = new ValidationDatabase(dbPath);
        prepDb.initializeRunMeta(platRunId, snap.manifest, 1, snapTs);
        prepDb.insertSeedsBatch([
            {
                puuid: "seed-d0-emerald-iv",
                region: "euw1",
                tier: "EMERALD",
                division: "IV",
                depth: 0,
            },
        ]);
        prepDb.close();

        const lobbyE4 = [
            "seed-d0-emerald-iv",
            ...Array.from({ length: 9 }, (_, k) => `plat-risk-${k + 1}`),
        ];

        const mockFetch = (async (input: string | URL | Request) => {
            const u = new URL(
                typeof input === "string" ? input : input.toString(),
            );
            if (u.pathname.includes("/lol/league/v4/")) {
                return new Response(
                    JSON.stringify(
                        u.pathname.includes("/entries/") ? [] : { entries: [] },
                    ),
                    { status: 200 },
                );
            }
            if (u.pathname.endsWith("/ids")) {
                return new Response(JSON.stringify(["EUW1_E4_1"]), {
                    status: 200,
                });
            }
            if (u.pathname.includes("/lol/match/v5/matches/")) {
                return new Response(
                    JSON.stringify({
                        metadata: {
                            matchId: "EUW1_E4_1",
                            participants: lobbyE4,
                        },
                        info: {
                            endOfGameResult: "GameComplete",
                            queueId: 420,
                            gameVersion: "16.24.710.100",
                            gameStartTimestamp: snapTs + 5000,
                            gameDuration: 1800,
                            participants: [
                                { puuid: lobbyE4[0]!, championId: 1001, teamId: 100, teamPosition: "TOP", win: true, gameEndedInEarlySurrender: false },
                                { puuid: lobbyE4[1]!, championId: 2001, teamId: 100, teamPosition: "JUNGLE", win: true, gameEndedInEarlySurrender: false },
                                { puuid: lobbyE4[2]!, championId: 3001, teamId: 100, teamPosition: "MIDDLE", win: true, gameEndedInEarlySurrender: false },
                                { puuid: lobbyE4[3]!, championId: 4001, teamId: 100, teamPosition: "BOTTOM", win: true, gameEndedInEarlySurrender: false },
                                { puuid: lobbyE4[4]!, championId: 5001, teamId: 100, teamPosition: "UTILITY", win: true, gameEndedInEarlySurrender: false },
                                { puuid: lobbyE4[5]!, championId: 1002, teamId: 200, teamPosition: "TOP", win: false, gameEndedInEarlySurrender: false },
                                { puuid: lobbyE4[6]!, championId: 2002, teamId: 200, teamPosition: "JUNGLE", win: false, gameEndedInEarlySurrender: false },
                                { puuid: lobbyE4[7]!, championId: 3002, teamId: 200, teamPosition: "MIDDLE", win: false, gameEndedInEarlySurrender: false },
                                { puuid: lobbyE4[8]!, championId: 4002, teamId: 200, teamPosition: "BOTTOM", win: false, gameEndedInEarlySurrender: false },
                                { puuid: lobbyE4[9]!, championId: 5002, teamId: 200, teamPosition: "UTILITY", win: false, gameEndedInEarlySurrender: false },
                            ],
                        },
                    }),
                    { status: 200 },
                );
            }
            return new Response("Not Found", { status: 404 });
        }) as unknown as typeof fetch;

        const sum = await runCollector({
            runId: platRunId,
            dataRoot,
            targetMatches: 1,
            regions: ["euw1"],
            maxPerSeed: 4,
            maxPerHopSeed: 2,
            oneHopEnabled: true,
            statusIntervalMs: 60_000,
            apiKey: "RGAPI-MOCK-PLAT-KEY",
            fetchImpl: mockFetch,
            onLog: () => {},
        });

        expect(sum.totalAccepted).toBe(1);
        expect(sum.acceptedByDepth[0]).toBe(1);
        expect(sum.acceptedByDepth[1] ?? 0).toBe(0);

        const checkDb = new ValidationDatabase(dbPath);
        const hopCount = checkDb.db
            .query<{ cnt: number }, []>(
                "SELECT COUNT(*) AS cnt FROM seeds WHERE depth = 1",
            )
            .get();
        expect(hopCount?.cnt).toBe(0);

        const auditOk = await runAuditPipeline({ runId: platRunId, dataRoot });
        expect(auditOk.passed).toBe(true);
        expect(auditOk.summary.seedDepthBreakdown.emeraldIvOneHopSeeds).toBe(0);

        // Verify audit catches an injected EMERALD IV depth=1 violation
        checkDb.insertSeedsBatch([
            {
                puuid: "illegal-e4-hop",
                region: "euw1",
                tier: "EMERALD",
                division: "IV",
                depth: 1,
            },
        ]);
        checkDb.close();

        const auditFail = await runAuditPipeline({ runId: platRunId, dataRoot });
        expect(auditFail.passed).toBe(false);
        expect(auditFail.summary.seedDepthBreakdown.emeraldIvOneHopSeeds).toBe(
            1,
        );
        expect(
            auditFail.summary.seedDepthBreakdown.platinumDriftGuardPassed,
        ).toBe(false);
    });
});
