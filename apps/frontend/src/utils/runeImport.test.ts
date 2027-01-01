/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type {
    RunePageEntry,
    StaticGameData,
} from "@shakedown/core/src/builds/types";
import {
    buildRuneImportPayload,
    resolveKeystoneName,
} from "./runeImport";

const VALID_RUNE_PAGE: RunePageEntry = {
    primaryStyleId: 8100,
    subStyleId: 8200,
    primaryPerks: [8112, 8143, 8138, 8106],
    secondaryPerks: [8226, 8236],
    statShards: [5008, 5008, 5001],
    games: 1200,
    pickrate: 0.65,
    winrate: 0.52,
};

describe("runeImport", () => {
    test("builds valid 9-perk payload in primary, secondary, shards order", () => {
        const payload = buildRuneImportPayload(
            VALID_RUNE_PAGE,
            "Ahri",
            "Electrocute",
        );
        expect(payload).toEqual({
            name: "Ahri - Electrocute",
            primaryStyleId: 8100,
            subStyleId: 8200,
            selectedPerkIds: [8112, 8143, 8138, 8106, 8226, 8236, 5008, 5008, 5001],
        });
    });

    test("formats name without keystone and trims whitespace", () => {
        const withoutKeystone = buildRuneImportPayload(
            VALID_RUNE_PAGE,
            "  Ahri  ",
        );
        expect(withoutKeystone?.name).toBe("Ahri");

        const blankKeystone = buildRuneImportPayload(
            VALID_RUNE_PAGE,
            "Ahri",
            "   ",
        );
        expect(blankKeystone?.name).toBe("Ahri");

        const blankBoth = buildRuneImportPayload(VALID_RUNE_PAGE, "  ", "");
        expect(blankBoth?.name).toBe("Shakedown Runes");
    });

    test("slices extra perk entries cleanly to 4 primary + 2 secondary + 3 shards", () => {
        const extraPerks: RunePageEntry = {
            ...VALID_RUNE_PAGE,
            primaryPerks: [8112, 8143, 8138, 8106, 9999],
            secondaryPerks: [8226, 8236, 9998],
            statShards: [5008, 5008, 5001, 9997],
        };
        const payload = buildRuneImportPayload(extraPerks, "Ahri", "Electrocute");
        expect(payload?.selectedPerkIds).toEqual([
            8112, 8143, 8138, 8106, 8226, 8236, 5008, 5008, 5001,
        ]);
    });

    test("rejects incomplete or invalid rune pages", () => {
        expect(buildRuneImportPayload(null, "Ahri", "Electrocute")).toBeNull();
        expect(
            buildRuneImportPayload(
                { ...VALID_RUNE_PAGE, primaryStyleId: 0 },
                "Ahri",
                "Electrocute",
            ),
        ).toBeNull();
        expect(
            buildRuneImportPayload(
                { ...VALID_RUNE_PAGE, subStyleId: 0 },
                "Ahri",
                "Electrocute",
            ),
        ).toBeNull();
        expect(
            buildRuneImportPayload(
                { ...VALID_RUNE_PAGE, primaryPerks: [8112, 8143, 8138] },
                "Ahri",
                "Electrocute",
            ),
        ).toBeNull();
        expect(
            buildRuneImportPayload(
                { ...VALID_RUNE_PAGE, secondaryPerks: [8226] },
                "Ahri",
                "Electrocute",
            ),
        ).toBeNull();
        expect(
            buildRuneImportPayload(
                { ...VALID_RUNE_PAGE, statShards: [5008, 5008] },
                "Ahri",
                "Electrocute",
            ),
        ).toBeNull();
        expect(
            buildRuneImportPayload(
                { ...VALID_RUNE_PAGE, statShards: [5008, 0, 5001] },
                "Ahri",
                "Electrocute",
            ),
        ).toBeNull();
    });

    test("resolves keystone name from runeMeta with runeTrees fallback", () => {
        const withMeta: StaticGameData = {
            ddragonVersion: "16.24.1",
            updatedAt: "",
            champions: {},
            items: {},
            skillOrders: {},
            runeMeta: {
                "8112": {
                    name: "Electrocute",
                    icon: "perk-images/Styles/Domination/Electrocute/Electrocute.png",
                    description: "",
                },
            },
        };
        expect(resolveKeystoneName(VALID_RUNE_PAGE, withMeta)).toBe(
            "Electrocute",
        );

        const withTreeOnly: StaticGameData = {
            ddragonVersion: "16.24.1",
            updatedAt: "",
            champions: {},
            items: {},
            skillOrders: {},
            runeTrees: {
                "8100": {
                    id: 8100,
                    name: "Domination",
                    icon: "perk-images/Styles/7200_Domination.png",
                    slots: [
                        [
                            {
                                id: 8112,
                                name: "Electrocute",
                                icon: "perk-images/Styles/Domination/Electrocute/Electrocute.png",
                            },
                        ],
                    ],
                },
            },
        };
        expect(resolveKeystoneName(VALID_RUNE_PAGE, withTreeOnly)).toBe(
            "Electrocute",
        );
        expect(resolveKeystoneName(VALID_RUNE_PAGE, undefined)).toBeUndefined();
    });
});
