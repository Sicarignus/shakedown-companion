import { describe, expect, test } from "bun:test";
import {
    doesSkillSequenceMatchMaxOrder,
    inferSkillOrderFromSequence,
    resolveActiveSkillOrderView,
} from "./skillOrder";
import type { SkillMaxOrderEntry } from "./types";

describe("skillOrder matching", () => {
    test("infers first max and second hint for standard and Udyr R-max sequences", () => {
        const kogE = inferSkillOrderFromSequence([
            "E",
            "Q",
            "W",
            "E",
            "E",
            "R",
            "E",
            "Q",
            "E",
            "Q",
            "R",
        ]);
        expect(kogE.firstMax).toBe("E");
        expect(kogE.secondHint).toBe("Q");
        expect(kogE.reached5).toBe(true);

        const udyrR = inferSkillOrderFromSequence([
            "R",
            "W",
            "R",
            "E",
            "R",
            "Q",
            "R",
            "W",
            "R",
            "W",
            "R",
        ]);
        expect(udyrR.firstMax).toBe("R");
        expect(udyrR.secondHint).toBe("W");
        expect(udyrR.reached5).toBe(true);

        expect(
            doesSkillSequenceMatchMaxOrder(
                ["E", "Q", "W", "E", "E", "R", "E", "Q", "E", "Q", "R"],
                ["W", "E", "Q"],
                "first",
            ),
        ).toBe(false);
        expect(
            doesSkillSequenceMatchMaxOrder(
                ["E", "W", "Q", "W", "W", "R", "W", "E", "W", "E", "R"],
                ["W", "Q", "E"],
                "full",
            ),
        ).toBe(false);
        expect(
            doesSkillSequenceMatchMaxOrder(
                ["E", "W", "Q", "W", "W", "R", "W", "E", "W", "E", "R"],
                ["W", "Q", "E"],
                "first",
            ),
        ).toBe(true);
    });

    test("resolveActiveSkillOrderView never pairs a mismatched sequence with primary order on legacy datasets", () => {
        const legacyOrders: SkillMaxOrderEntry[] = [
            { order: ["W", "E", "Q"], games: 5168, pickrate: 0.418, winrate: 0.54 },
            { order: ["E", "Q", "W"], games: 3682, pickrate: 0.298, winrate: 0.51 },
        ];
        const mismatchedEarly = [
            "E",
            "Q",
            "W",
            "E",
            "E",
            "R",
            "E",
            "Q",
            "E",
            "Q",
            "R",
        ] as const;

        const defaultView = resolveActiveSkillOrderView({
            earlySkillOrder: mismatchedEarly,
            skillMaxOrders: legacyOrders,
            selectedIndex: 0,
        });
        expect(defaultView.activeOrder).toEqual(["W", "E", "Q"]);
        expect(defaultView.activeSequence).toBeUndefined();
        expect(defaultView.sequenceUnavailableForOrder).toBe(true);

        const altView = resolveActiveSkillOrderView({
            earlySkillOrder: mismatchedEarly,
            skillMaxOrders: legacyOrders,
            selectedIndex: 1,
        });
        expect(altView.activeOrder).toEqual(["E", "Q", "W"]);
        expect(altView.activeSequence).toEqual(mismatchedEarly);
        expect(altView.sequenceUnavailableForOrder).toBe(false);
    });

    test("resolveActiveSkillOrderView switches directly to per-entry earlySkillOrder", () => {
        const wSeq = ["W", "Q", "E", "W", "W", "R", "W", "E", "W", "E", "R"] as const;
        const eSeq = ["E", "Q", "W", "E", "E", "R", "E", "Q", "E", "Q", "R"] as const;
        const orders: SkillMaxOrderEntry[] = [
            {
                order: ["W", "E", "Q"],
                games: 5168,
                pickrate: 0.418,
                winrate: 0.54,
                earlySkillOrder: [...wSeq],
            },
            {
                order: ["E", "Q", "W"],
                games: 3682,
                pickrate: 0.298,
                winrate: 0.51,
                earlySkillOrder: [...eSeq],
            },
        ];

        expect(
            resolveActiveSkillOrderView({
                earlySkillOrder: wSeq,
                skillMaxOrders: orders,
                selectedIndex: 0,
            }).activeSequence,
        ).toEqual(wSeq);
        expect(
            resolveActiveSkillOrderView({
                earlySkillOrder: wSeq,
                skillMaxOrders: orders,
                selectedIndex: 1,
            }).activeSequence,
        ).toEqual(eSeq);
    });
});
