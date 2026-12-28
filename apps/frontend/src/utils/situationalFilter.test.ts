/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { StaticItemMeta } from "@shakedown/core/src/builds/types";
import {
    filterBuiltCoreSituationalItems,
    isItemBuiltInLive,
    normalizeSituationalItemId,
} from "./situationalFilter";

describe("situationalFilter utility", () => {
    const coreBuilds = [
        { itemIds: ["3031", "3036"] }, // Infinity Edge -> LDR
        { itemIds: ["6676", "3031"] }, // Collector -> Infinity Edge
    ];

    const pool = [
        { itemId: "3031", label: "IE" }, // in core
        { itemId: "3072", label: "BT" }, // situational-only
        { itemId: "3036", label: "LDR" }, // in core
        { itemId: "3026", label: "GA" }, // situational-only
        { itemId: "3153", label: "BotRK" }, // situational-only
        { itemId: "3094", label: "RFC" }, // situational-only
        { itemId: "3139", label: "Mercurial" }, // backup #7 -> slides up!
        { itemId: "6694", label: "Serylda" }, // backup #8 -> slides up!
    ];

    test("(a) hides items that are BOTH in Core Builds AND built live, refilling from backup pool", () => {
        const result = filterBuiltCoreSituationalItems({
            situational: pool,
            coreBuilds,
            inventoryIds: [3031, 3036], // both in core!
            limit: 6,
        });
        expect(result.map((i) => i.itemId)).toEqual([
            "3072",
            "3026",
            "3153",
            "3094",
            "3139",
            "6694",
        ]);
        expect(result).toHaveLength(6);
    });

    test("(b) keeps built situational-only items visible (not in Core Builds)", () => {
        const result = filterBuiltCoreSituationalItems({
            situational: pool,
            coreBuilds,
            inventoryIds: [3072, 3026], // NOT in coreBuilds
            limit: 6,
        });
        expect(result.map((i) => i.itemId)).toEqual([
            "3031",
            "3072",
            "3036",
            "3026",
            "3153",
            "3094",
        ]);
    });

    test("(c) keeps unbuilt Core Build items visible in Situational", () => {
        const result = filterBuiltCoreSituationalItems({
            situational: pool,
            coreBuilds,
            inventoryIds: [1055], // Doran's Blade only -> neither 3031 nor 3036 built
            limit: 6,
        });
        expect(result.map((i) => i.itemId)).toEqual([
            "3031",
            "3072",
            "3036",
            "3026",
            "3153",
            "3094",
        ]);
    });

    test("(d) leaves list unchanged outside live games (empty inventory)", () => {
        const result = filterBuiltCoreSituationalItems({
            situational: pool,
            coreBuilds,
            inventoryIds: [],
            limit: 6,
        });
        expect(result.map((i) => i.itemId)).toEqual([
            "3031",
            "3072",
            "3036",
            "3026",
            "3153",
            "3094",
        ]);
    });

    test("normalizes Ornn/baseItemId upgrades and Arena 22xxxx copy IDs symmetrically", () => {
        const meta: Record<string, StaticItemMeta> = {
            "7013": { name: "Upgraded IE", icon: "7013.png", goldTotal: 3400, baseItemId: "3031" },
        };
        expect(normalizeSituationalItemId("7013", meta)).toBe("3031");
        expect(normalizeSituationalItemId("223031", meta, true)).toBe("3031");
        expect(normalizeSituationalItemId("223031", meta, false)).toBe("223031");
        // Anvils (220000..220011) must NOT lose their 22 prefix
        expect(normalizeSituationalItemId("220007", meta, true)).toBe("220007");

        // SR Ornn upgrade in inventory matches base Core/Situational item 3031
        const ornnFiltered = filterBuiltCoreSituationalItems({
            situational: pool,
            coreBuilds,
            inventoryIds: [7013],
            itemMeta: meta,
            limit: 6,
        });
        expect(ornnFiltered.map((i) => i.itemId)).not.toContain("3031");
        expect(ornnFiltered.map((i) => i.itemId)).toContain("3139");

        // Arena: Core Build uses 223031, live inventory reports 3031 (and vice versa)
        const arenaCore = [{ itemIds: ["223031", "223036"] }];
        const arenaPool = [
            { itemId: "223031" },
            { itemId: "223072" },
            { itemId: "223036" },
            { itemId: "223026" },
            { itemId: "223153" },
            { itemId: "223094" },
            { itemId: "223139" },
        ];
        expect(isItemBuiltInLive("223031", [3031], meta, true)).toBe(true);
        expect(isItemBuiltInLive("3031", [223031], meta, true)).toBe(true);

        const arenaFiltered = filterBuiltCoreSituationalItems({
            situational: arenaPool,
            coreBuilds: arenaCore,
            inventoryIds: [3031, 223072], // 3031 is in core -> hidden; 223072 is situational-only -> stays!
            itemMeta: meta,
            limit: 6,
            normalizeArenaIds: true,
        });
        expect(arenaFiltered.map((i) => i.itemId)).toEqual([
            "223072",
            "223036",
            "223026",
            "223153",
            "223094",
            "223139",
        ]);
    });

    test("supports Arena limit=9 (3x3 grid) and refills all 9 slots when built Core items are hidden", () => {
        const arenaCore = [{ itemIds: ["223031", "223036"] }];
        const arenaPool = Array.from({ length: 12 }, (_, idx) => ({
            itemId: String(223031 + idx),
        }));
        // Hide 223031 and 223036 (positions 0 and 5) -> positions 9 and 10 slide up to keep 9 items!
        const result = filterBuiltCoreSituationalItems({
            situational: arenaPool,
            coreBuilds: arenaCore,
            inventoryIds: [3031, 3036],
            limit: 9,
            normalizeArenaIds: true,
        });
        expect(result).toHaveLength(9);
        expect(result.map((i) => i.itemId)).not.toContain("223031");
        expect(result.map((i) => i.itemId)).not.toContain("223036");
        expect(result[result.length - 1]?.itemId).toBe(String(223031 + 10));
    });
});
