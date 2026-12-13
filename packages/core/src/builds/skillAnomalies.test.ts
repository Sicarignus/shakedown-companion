import { describe, expect, it } from "bun:test";
import { analyzeSkillOrder } from "./skillAnomalies";

describe("analyzeSkillOrder", () => {
    it("returns no anomalies for standard Q > W > E max straight to Rank 5 at Lv 9", () => {
        const out = analyzeSkillOrder([
            "Q",
            "W",
            "E",
            "Q",
            "Q",
            "R",
            "Q",
            "W",
            "Q",
            "W",
            "R",
        ]);
        expect(out.anomalies).toEqual([]);
    });

    it("does not false-positive on Jayce-style Lv 6/8 cap-forced secondary filler points", () => {
        const jayce = analyzeSkillOrder([
            "Q",
            "W",
            "E",
            "Q",
            "Q",
            "W",
            "Q",
            "W",
            "Q",
            "W",
            "Q",
        ]);
        expect(jayce.anomalies).toEqual([]);
    });

    it("detects classic 3-point early split-max (3× Q → W MAX, pivot Lv 7)", () => {
        const out = analyzeSkillOrder([
            "Q",
            "W",
            "E",
            "Q",
            "Q",
            "R",
            "W",
            "W",
            "W",
            "W",
            "R",
        ]);
        expect(out.anomalies).toEqual([
            {
                kind: "early_split",
                badgeLabel: "3\u00D7 Q \u2192 W MAX",
                description:
                    "Puts 3 points into Q (through Lv 5), then pivots to max W first at Lv 7.",
                pivotLevels: [7],
            },
        ]);
    });

    it("detects 2-point early split (2× E → Q MAX, pivot Lv 5)", () => {
        const out = analyzeSkillOrder([
            "E",
            "Q",
            "W",
            "E",
            "Q",
            "R",
            "Q",
            "Q",
            "Q",
            "E",
            "R",
        ]);
        expect(out.anomalies).toEqual([
            {
                kind: "early_split",
                badgeLabel: "2\u00D7 E \u2192 Q MAX",
                description:
                    "Puts 2 points into E (through Lv 4), then pivots to max Q first at Lv 5.",
                pivotLevels: [5],
            },
        ]);
    });

    it("detects Lv 3 double-point before unlocking the 3rd basic skill when no split dominates", () => {
        const out = analyzeSkillOrder([
            "Q",
            "W",
            "Q",
            "E",
            "Q",
            "R",
            "Q",
            "W",
            "Q",
            "W",
            "R",
        ]);
        expect(out.anomalies).toEqual([
            {
                kind: "early_double",
                badgeLabel: "2\u00D7 Q @ LV3",
                description:
                    "Takes a 2nd point in Q at Lv 3 before unlocking E at Lv 4.",
                pivotLevels: [3],
            },
        ]);
    });

    it("suppresses secondary early_double badge when early_split dominates", () => {
        // Orianna #2: Q, W, W, E, Q, R, Q, Q, Q, W, R -> W gets 2 points at Lv 3, pauses for Q max at Lv 5
        const out = analyzeSkillOrder([
            "Q",
            "W",
            "W",
            "E",
            "Q",
            "R",
            "Q",
            "Q",
            "Q",
            "W",
            "R",
        ]);
        expect(out.anomalies.map((a) => a.kind)).toEqual(["early_split"]);
        expect(out.anomalies[0]?.badgeLabel).toBe("2\u00D7 W \u2192 Q MAX");
        expect(out.anomalies[0]?.pivotLevels).toEqual([5]);
    });

    it("handles legacy 6-level arrays, undefined, and short sequences gracefully with empty anomalies", () => {
        expect(analyzeSkillOrder(undefined).anomalies).toEqual([]);
        expect(analyzeSkillOrder([]).anomalies).toEqual([]);
        expect(
            analyzeSkillOrder(["Q", "W", "E", "Q", "Q", "R"]).anomalies,
        ).toEqual([]);
    });
});
