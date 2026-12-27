/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
    SCALING_TIME_LABELS,
    type ScalingCurvePoint,
} from "@shakedown/core/src/draft/analysis-view";
import {
    SCALING_BUCKET_FULL_LABELS,
    SCALING_BUCKET_SHORT_LABELS,
    analyzeScalingCurve,
    formatScalingPhaseLabels,
} from "./scalingCurve";

function makePoints(wrs: readonly number[]): ScalingCurvePoint[] {
    return wrs.map((anchoredWinratePct, idx) => ({
        label: SCALING_TIME_LABELS[idx] ?? "35+",
        bucketIndex: idx,
        tempoShiftPct: anchoredWinratePct - 50,
        anchoredWinratePct,
        allyAdvantageDeltaPct: anchoredWinratePct - 50,
        allyAdvantageScorePct: anchoredWinratePct,
        allyTempoShiftPct: 0,
        enemyTempoShiftPct: 0,
        allyValidCount: 5,
        enemyValidCount: 5,
        allyDrivers: [],
        enemyDrivers: [],
    }));
}

describe("scalingCurve utility", () => {
    test("exposes uniform human-readable bucket labels across the app", () => {
        expect(SCALING_BUCKET_SHORT_LABELS).toEqual([
            "<20m",
            "20–25m",
            "25–30m",
            "30–35m",
            "35m+",
        ]);
        expect(SCALING_BUCKET_FULL_LABELS).toEqual([
            "Early (<20 min)",
            "20–25 min",
            "25–30 min",
            "30–35 min",
            "Late (35+ min)",
        ]);
        expect(formatScalingPhaseLabels()).toEqual({
            early: "Early (<20m)",
            mid: "Mid (25–30m)",
            late: "Late (35m+)",
        });
    });

    test("detects downward 50% crossing (Outscaled ~XXm) with linear interpolation", () => {
        // Crosses between index 2 (27.5m, 51%) and index 3 (32.5m, 47%) -> t = 0.25 -> 28.75m (~29m)
        const summary = analyzeScalingCurve({
            points: makePoints([54, 52.5, 51, 47, 45]),
        });
        expect(summary.breakpoints).toHaveLength(1);
        expect(summary.breakpoints[0]?.direction).toBe("down");
        expect(summary.breakpoints[0]?.minute).toBeCloseTo(28.75, 4);
        expect(summary.breakpoints[0]?.indexPos).toBeCloseTo(2.25, 4);
        expect(summary.badgeLabel).toBe("Outscaled ~29m");
        expect(summary.badgeTone).toBe("danger");
    });

    test("detects upward 50% crossing (Outscales ~XXm) with linear interpolation", () => {
        // Crosses between index 1 (22.5m, 48%) and index 2 (27.5m, 52%) -> t = 0.5 -> 25m
        const summary = analyzeScalingCurve({
            points: makePoints([45, 48, 52, 54, 56]),
        });
        expect(summary.breakpoints).toHaveLength(1);
        expect(summary.breakpoints[0]?.direction).toBe("up");
        expect(summary.breakpoints[0]?.minute).toBeCloseTo(25, 4);
        expect(summary.badgeLabel).toBe("Outscales ~25m");
        expect(summary.badgeTone).toBe("positive");
    });

    test("classifies curves staying wholly above or below 50%", () => {
        const ahead = analyzeScalingCurve({
            points: makePoints([51, 54.5, 53, 52, 50.5]),
        });
        expect(ahead.breakpoints).toHaveLength(0);
        expect(ahead.badgeLabel).toBe("Ahead all game");
        expect(ahead.badgeTone).toBe("positive");
        expect(ahead.peakLabel).toBe("Peak 20–25m");

        const behind = analyzeScalingCurve({
            points: makePoints([44, 46, 48.5, 47, 49]),
        });
        expect(behind.breakpoints).toHaveLength(0);
        expect(behind.badgeLabel).toBe("Behind all game");
        expect(behind.badgeTone).toBe("danger");
        expect(behind.peakLabel).toBe("Best 35m+");
    });

    test("handles midgame spike (2 crossings), midgame dip, and exact 50% hits cleanly", () => {
        const midSpike = analyzeScalingCurve({
            points: makePoints([48, 52, 53, 49, 46]),
        });
        expect(midSpike.breakpoints).toHaveLength(2);
        expect(midSpike.breakpoints[0]?.direction).toBe("up");
        expect(midSpike.breakpoints[1]?.direction).toBe("down");
        expect(midSpike.badgeTone).toBe("mixed");
        expect(midSpike.badgeLabel).toContain("Strong ~20–31m");
        expect(midSpike.badgeLabel).toContain("Outscaled ~31m");

        const midDip = analyzeScalingCurve({
            points: makePoints([52, 48, 48, 52, 54]),
        });
        expect(midDip.breakpoints).toHaveLength(2);
        expect(midDip.breakpoints[0]?.direction).toBe("down");
        expect(midDip.breakpoints[1]?.direction).toBe("up");
        expect(midDip.badgeTone).toBe("positive");
        expect(midDip.badgeLabel).toContain("Dip ~");
        expect(midDip.badgeLabel).toContain("Outscales ~");

        // Exact touch at 50% without crossing should not create a fake breakpoint
        const touchOnly = analyzeScalingCurve({
            points: makePoints([52, 50, 52, 53, 54]),
        });
        expect(touchOnly.breakpoints).toHaveLength(0);
        expect(touchOnly.badgeLabel).toBe("Ahead all game");

        // Exact crossing through 50% should produce exactly 1 breakpoint at index 2 (27.5m -> ~28m)
        const exactCross = analyzeScalingCurve({
            points: makePoints([53, 51, 50, 48, 46]),
        });
        expect(exactCross.breakpoints).toHaveLength(1);
        expect(exactCross.breakpoints[0]?.indexPos).toBeCloseTo(2, 4);
        expect(exactCross.breakpoints[0]?.direction).toBe("down");
        expect(exactCross.badgeLabel).toBe("Outscaled ~28m");
    });
});
