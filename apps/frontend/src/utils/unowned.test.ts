/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { applyUnownedPlacement, isChampionUnowned } from "./unowned";

describe("unowned champion placement helpers", () => {
    const sample = [
        { championKey: "1", name: "Annie" },
        { championKey: "2", name: "Olaf" },
        { championKey: "3", name: "Galio" },
    ];

    test("treats all champions as owned when ownedChampions set is empty (offline mode)", () => {
        const empty = new Set<string>();
        expect(isChampionUnowned("1", empty)).toBe(false);
        expect(applyUnownedPlacement(sample, empty, "hidden")).toEqual(
            sample.map((s) => ({ ...s, isUnowned: false })),
        );
        expect(applyUnownedPlacement(sample, empty, "bottom")).toEqual(
            sample.map((s) => ({ ...s, isUnowned: false })),
        );
    });

    test("applies hidden, bottom, and in-place consistently for ARAM and Arena", () => {
        const owned = new Set(["2"]);
        expect(isChampionUnowned("1", owned)).toBe(true);
        expect(isChampionUnowned("2", owned)).toBe(false);

        expect(
            applyUnownedPlacement(sample, owned, "hidden").map(
                (s) => s.championKey,
            ),
        ).toEqual(["2"]);

        const bottom = applyUnownedPlacement(sample, owned, "bottom");
        expect(bottom.map((s) => s.championKey)).toEqual(["2", "1", "3"]);
        expect(bottom.map((s) => s.isUnowned)).toEqual([false, true, true]);

        const inPlace = applyUnownedPlacement(sample, owned, "in-place");
        expect(inPlace.map((s) => s.championKey)).toEqual(["1", "2", "3"]);
        expect(inPlace.map((s) => s.isUnowned)).toEqual([true, false, true]);
    });
});
