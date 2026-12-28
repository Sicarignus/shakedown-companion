/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { CoreBuildEntry } from "@shakedown/core/src/builds/types";
import { orderSrAramCoreBuilds } from "./coreBuildSort";

function makeCore(
    itemIds: [string, string, string],
    pickrate: number,
    games: number,
    winrate: number,
    label: CoreBuildEntry["label"] = "ALT_POPULAR",
): CoreBuildEntry {
    return { itemIds, pickrate, games, winrate, label };
}

describe("orderSrAramCoreBuilds", () => {
    test("sorts strictly descending by pickrate and places Best WR at its natural position", () => {
        const builds = [
            makeCore(["1", "2", "3"], 0.25, 2500, 0.52, "MOST_POPULAR"),
            // Dataset artificially pinned HIGHEST_WR to index 1 even though its PR is lowest!
            makeCore(["4", "5", "6"], 0.04, 400, 0.59, "HIGHEST_WR"),
            makeCore(["1", "2", "7"], 0.14, 1400, 0.53),
            makeCore(["1", "8", "3"], 0.09, 900, 0.54),
        ];

        const ordered = orderSrAramCoreBuilds(builds, 5);
        expect(ordered.map((r) => r.entry.pickrate)).toEqual([
            0.25, 0.14, 0.09, 0.04,
        ]);
        expect(ordered.map((r) => r.badge)).toEqual([
            "popular",
            "rank",
            "rank",
            "best_wr",
        ]);
        expect(ordered[3]?.entry.itemIds).toEqual(["4", "5", "6"]);
    });

    test("combines Popular and Best WR when row 1 holds both", () => {
        const builds = [
            makeCore(["1", "2", "3"], 0.3, 3000, 0.56, "MOST_POPULAR"),
            makeCore(["1", "2", "4"], 0.1, 1000, 0.54),
            makeCore(["1", "2", "5"], 0.005, 50, 0.85), // unqualified low sample
        ];

        const ordered = orderSrAramCoreBuilds(builds, 5);
        expect(ordered[0]?.badge).toBe("popular_best_wr");
        expect(ordered[1]?.badge).toBe("rank");
        expect(ordered[2]?.badge).toBe("rank");
    });
});
