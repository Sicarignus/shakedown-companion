import { describe, expect, test } from "bun:test";
import { Role } from "../src/core-bridge";
import type { StoredMatch } from "../src/db";
import { pairedBootstrap } from "../src/evaluation/bootstrap";
import {
    computeCalibrationBuckets,
    evaluateMetrics,
    wilsonScoreInterval,
} from "../src/evaluation/metrics";
import {
    HoldoutGuardError,
    createStratifiedSplit,
} from "../src/evaluation/split";

describe("Evaluation metrics, Wilson CI, and Calibration Buckets", () => {
    test("computes exact Log-Loss, Brier, BSS, ROC-AUC, ECE, and Wilson CI", () => {
        // Coinflip baseline on balanced outcomes
        const probs = [0.5, 0.5, 0.5, 0.5];
        const y = [1, 0, 1, 0];
        const m = evaluateMetrics(probs, y);
        expect(m.logLoss).toBeCloseTo(Math.LN2, 10);
        expect(m.brier).toBeCloseTo(0.25, 10);
        expect(m.bssVsCoinflip).toBeCloseTo(0, 10);
        expect(m.rocAuc).toBeCloseTo(0.5, 10);
        expect(m.ece).toBeCloseTo(0, 10);
        expect(m.calibrationSlopeIdentifiable).toBe(false);

        // Informative calibrated predictions
        const p2 = [0.8, 0.8, 0.6, 0.4, 0.2, 0.2];
        const y2 = [1, 1, 1, 0, 0, 0];
        const m2 = evaluateMetrics(p2, y2);
        expect(m2.rocAuc).toBeCloseTo(1.0, 10);
        expect(m2.accuracy).toBeCloseTo(1.0, 10);
        expect(m2.brier).toBeLessThan(0.15);
        expect(m2.bssVsCoinflip).toBeGreaterThan(0.4);
        expect(m2.calibrationSlopeIdentifiable).toBe(true);
        expect(m2.calibrationSlope).toBeGreaterThan(1);

        // Wilson CI bounds sanity
        const ci = wilsonScoreInterval(52, 100);
        expect(ci.rate).toBeCloseTo(0.52, 10);
        expect(ci.lower).toBeGreaterThan(0.42);
        expect(ci.upper).toBeLessThan(0.62);
    });

    test("handles tied ROC-AUC scores identically to exact Mann-Whitney U", () => {
        const probs = [0.7, 0.5, 0.5, 0.3];
        const y = [1, 1, 0, 0];
        // Ranks: 0.3->1(neg), 0.5->2.5(pos) & 2.5(neg), 0.7->4(pos)
        // Rank sum pos = 6.5 => U = 6.5 - 3 = 3.5 => AUC = 3.5 / 4 = 0.875
        expect(evaluateMetrics(probs, y).rocAuc).toBeCloseTo(0.875, 10);
    });

    test("computes fixed calibration buckets summing to total N", () => {
        const probs = [0.41, 0.45, 0.47, 0.49, 0.51, 0.53, 0.55, 0.61];
        const y = [0, 0, 1, 0, 1, 1, 1, 1];
        const buckets = computeCalibrationBuckets(probs, y);
        expect(buckets).toHaveLength(8);
        expect(buckets.reduce((s, b) => s + b.n, 0)).toBe(8);
        expect(buckets[0]!.label).toBe("<44%");
        expect(buckets[0]!.n).toBe(1);
        expect(buckets[7]!.label).toBe(">56%");
        expect(buckets[7]!.n).toBe(1);
        expect(buckets[7]!.empiricalWinrate).toBe(1);
    });
});

describe("Deterministic Stratified 60/20/20 Split & Holdout Guard", () => {
    function makeMockMatches(count: number): StoredMatch[] {
        const regions = ["euw1", "kr", "na1"] as const;
        return Array.from({ length: count }, (_, i) => ({
            matchId: `M_${i.toString().padStart(5, "0")}`,
            region: regions[i % 3]!,
            seedTier: i % 5 === 0 ? "DIAMOND" : "EMERALD",
            gameVersion: "16.24.1.100",
            gameStartTs: 1_790_000_000_000 + i * 60_000,
            gameDuration: 1800,
            blueWin: (i % 2) as 0 | 1,
            blueLineup: {
                [Role.Top]: "101",
                [Role.Jungle]: "201",
                [Role.Middle]: "301",
                [Role.Bottom]: "401",
                [Role.Support]: "501",
            },
            redLineup: {
                [Role.Top]: "102",
                [Role.Jungle]: "202",
                [Role.Middle]: "302",
                [Role.Bottom]: "402",
                [Role.Support]: "502",
            },
            blueTeamJson: "[]",
            redTeamJson: "[]",
        }));
    }

    test("partitions matches into strictly disjoint 60/20/20 splits invariant to input order", () => {
        const matches = makeMockMatches(1000);
        const reversed = [...matches].reverse();

        const s1 = createStratifiedSplit(matches, {
            seed: 999,
            unlockHoldout: true,
        });
        const s2 = createStratifiedSplit(reversed, {
            seed: 999,
            unlockHoldout: true,
        });

        expect(s1.counts.total).toBe(1000);
        expect(s1.counts.train).toBe(600);
        expect(s1.counts.val).toBe(200);
        expect(s1.counts.holdout).toBe(200);

        const trainIds = new Set(s1.train.map((m) => m.matchId));
        const valIds = new Set(s1.val.map((m) => m.matchId));
        const holdIds = new Set(s1.getHoldoutMatches().map((m) => m.matchId));

        expect(trainIds.size).toBe(600);
        expect(valIds.size).toBe(200);
        expect(holdIds.size).toBe(200);

        for (const id of trainIds) {
            expect(valIds.has(id)).toBe(false);
            expect(holdIds.has(id)).toBe(false);
        }
        for (const id of valIds) {
            expect(holdIds.has(id)).toBe(false);
        }

        // Order-invariant deterministic split
        expect(s2.train.map((m) => m.matchId)).toEqual(
            s1.train.map((m) => m.matchId),
        );
        expect(s2.val.map((m) => m.matchId)).toEqual(
            s1.val.map((m) => m.matchId),
        );
        expect(s2.getHoldoutMatches().map((m) => m.matchId)).toEqual(
            s1.getHoldoutMatches().map((m) => m.matchId),
        );
    });

    test("Holdout Guard blocks access unless unlockHoldout is explicitly true", () => {
        const matches = makeMockMatches(100);
        const sealed = createStratifiedSplit(matches, {
            seed: 123,
            unlockHoldout: false,
        });

        expect(sealed.isHoldoutUnlocked).toBe(false);
        expect(() => sealed.getHoldoutMatches()).toThrow(HoldoutGuardError);
    });
});

describe("Paired Bootstrap reproducibility & statistical properties", () => {
    test("is deterministically reproducible for same seed and negates under candidate/baseline swap", () => {
        const y = [1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0];
        const base = y.map(() => 0.5);
        const better = y.map((v) => (v === 1 ? 0.68 : 0.32));

        const r1 = pairedBootstrap(y, base, better, {
            samples: 2000,
            seed: 777,
        });
        const r2 = pairedBootstrap(y, base, better, {
            samples: 2000,
            seed: 777,
        });
        const swapped = pairedBootstrap(y, better, base, {
            samples: 2000,
            seed: 777,
        });

        expect(r1.samples).toBe(2000);
        expect(r1.deltaLogLoss).toEqual(r2.deltaLogLoss);
        expect(r1.deltaBrier).toEqual(r2.deltaBrier);

        expect(r1.deltaLogLoss.observedDelta).toBeLessThan(0);
        expect(r1.deltaBrier.observedDelta).toBeLessThan(0);
        expect(swapped.deltaLogLoss.observedDelta).toBeCloseTo(
            -r1.deltaLogLoss.observedDelta,
            12,
        );
        expect(r1.deltaLogLoss.pValueTwoSided).toBeLessThan(0.01);
    });
});
