import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import {
    evaluateItemRecipe,
    isItemOwned,
    normalizeOwnedItemId,
    resolveRoleBuild,
} from "./itemBuilds";
import type {
    ItemBuildsDataset,
    StaticItemMeta,
} from "./types";

const itemMeta: Record<string, StaticItemMeta> = {
    "1028": {
        name: "Ruby Crystal",
        icon: "1028.png",
        goldTotal: 400,
    },
    "1036": {
        name: "Long Sword",
        icon: "1036.png",
        goldTotal: 350,
    },
    "1037": {
        name: "Pickaxe",
        icon: "1037.png",
        goldTotal: 875,
    },
    "2022": {
        name: "Glowing Mote",
        icon: "2022.png",
        goldTotal: 250,
    },
    "3044": {
        name: "Phage",
        icon: "3044.png",
        goldTotal: 1100,
        from: ["1028", "1036"],
    },
    "3067": {
        name: "Kindlegem",
        icon: "3067.png",
        goldTotal: 800,
        from: ["1028", "2022"],
    },
    "3134": {
        name: "Serrated Dirk",
        icon: "3134.png",
        goldTotal: 1000,
        from: ["1036", "1036"],
    },
    "3071": {
        name: "Black Cleaver",
        icon: "3071.png",
        goldTotal: 3000,
        from: ["3044", "3067", "1037"],
    },
    "7005": {
        name: "Obsidian Cleaver",
        icon: "7005.png",
        goldTotal: 3000,
        baseItemId: "3071",
    },
};

describe("builds helpers", () => {
    it("normalizes Ornn Masterwork IDs back to baseItemId and checks true item ownership", () => {
        expect(normalizeOwnedItemId(7005, itemMeta)).toBe("3071");
        expect(normalizeOwnedItemId("3071", itemMeta)).toBe("3071");
        expect(normalizeOwnedItemId("1028", itemMeta)).toBe("1028");

        expect(isItemOwned("3071", [3071], itemMeta)).toBe(true);
        expect(isItemOwned("3071", [7005], itemMeta)).toBe(true);

        // Loose component Ruby Crystal / Phage NEVER counts as owning Black Cleaver
        expect(isItemOwned("3071", [1028, 3044], itemMeta)).toBe(false);
    });

    it("evaluateItemRecipe returns owned: true immediately even when inventory has a fresh Ruby Crystal for Item 2", () => {
        const result = evaluateItemRecipe("3071", [3071, 1028], itemMeta);
        expect(result).toEqual({
            owned: true,
            remainingGold: 0,
            components: [],
        });

        const ornnResult = evaluateItemRecipe("3071", [7005, 1028], itemMeta);
        expect(ornnResult).toEqual({
            owned: true,
            remainingGold: 0,
            components: [],
        });
    });

    it("evaluateItemRecipe tracks duplicate components and partial sub-component gold accurately", () => {
        // Serrated Dirk requires 2x Long Sword; inventory only has 1x Long Sword
        const dirkOneLongSword = evaluateItemRecipe("3134", [1036], itemMeta);
        expect(dirkOneLongSword.owned).toBe(false);
        expect(dirkOneLongSword.remainingGold).toBe(650);
        expect(dirkOneLongSword.components).toEqual([
            {
                itemId: "1036",
                name: "Long Sword",
                icon: "1036.png",
                goldTotal: 350,
                requiredCount: 2,
                ownedCount: 1,
            },
        ]);

        // Black Cleaver (3000g): owns Phage (1100g) + extra Ruby Crystal (400g toward Kindlegem)
        const cleaverPartial = evaluateItemRecipe("3071", [3044, 1028], itemMeta);
        expect(cleaverPartial.owned).toBe(false);
        expect(cleaverPartial.remainingGold).toBe(1500);
        expect(cleaverPartial.components).toEqual([
            {
                itemId: "3044",
                name: "Phage",
                icon: "3044.png",
                goldTotal: 1100,
                requiredCount: 1,
                ownedCount: 1,
            },
            {
                itemId: "3067",
                name: "Kindlegem",
                icon: "3067.png",
                goldTotal: 800,
                requiredCount: 1,
                ownedCount: 0,
            },
            {
                itemId: "1037",
                name: "Pickaxe",
                icon: "1037.png",
                goldTotal: 875,
                requiredCount: 1,
                ownedCount: 0,
            },
        ]);
    });

    it("resolveRoleBuild handles dual currentPatch/thirtyDays resolution and explicit use30DayStabilize toggle", () => {
        const dummyCore = [
            {
                label: "MOST_POPULAR" as const,
                itemIds: ["3068", "3075", "3110"] as [string, string, string],
                games: 200,
                pickrate: 0.4,
                winrate: 0.52,
            },
        ];

        const builds: ItemBuildsDataset["builds"] = {
            "33": {
                [String(Role.Top)]: {
                    currentPatch: {
                        games: 850,
                        starters: [],
                        boots: [],
                        coreBuilds: dummyCore,
                        situational: [],
                        runePages: [],
                        summoners: [],
                    },
                    thirtyDays: {
                        games: 2400,
                        starters: [],
                        boots: [],
                        coreBuilds: dummyCore,
                        situational: [],
                        runePages: [],
                        summoners: [],
                    },
                },
                [String(Role.Jungle)]: {
                    currentPatch: {
                        games: 3600,
                        starters: [],
                        boots: [],
                        coreBuilds: dummyCore,
                        situational: [],
                        runePages: [],
                        summoners: [],
                    },
                },
                [String(Role.Support)]: {
                    thirtyDays: {
                        games: 800,
                        starters: [],
                        boots: [],
                        coreBuilds: dummyCore,
                        situational: [],
                        runePages: [],
                        summoners: [],
                    },
                },
            },
        };

        // Top has < 1,000 games on currentPatch (850) -> 30D stabilize falls back to thirtyDays
        const topStabilized = resolveRoleBuild(builds, "33", Role.Top, {
            use30DayStabilize: true,
        });
        expect(topStabilized?.snapshot.games).toBe(2400);
        expect(topStabilized?.used30DayData).toBe(true);
        expect(topStabilized?.source).toBe("30-days");
        expect(topStabilized?.role).toBe(String(Role.Top));

        // Disabling 30D stabilize uses strict currentPatch even when thin (< 1,000 games)
        const topPatchOnly = resolveRoleBuild(builds, "33", Role.Top, {
            use30DayStabilize: false,
        });
        expect(topPatchOnly?.snapshot.games).toBe(850);
        expect(topPatchOnly?.used30DayData).toBe(false);
        expect(topPatchOnly?.source).toBe("current-patch");

        // Disabling 30D stabilize when currentPatch is absent NEVER substitutes thirtyDays
        expect(
            resolveRoleBuild(builds, "33", Role.Support, {
                use30DayStabilize: false,
            }),
        ).toBeNull();
        expect(
            resolveRoleBuild(builds, "33", Role.Support, {
                use30DayStabilize: true,
            })?.used30DayData,
        ).toBe(true);

        // Jungle meets >= 1,000 threshold -> stays on currentPatch without 30D flag
        const jglDefault = resolveRoleBuild(builds, "33", Role.Jungle);
        expect(jglDefault?.snapshot.games).toBe(3600);
        expect(jglDefault?.used30DayData).toBe(false);

        // Missing/null role falls back to highest-games role
        expect(resolveRoleBuild(builds, "33", null)?.role).toBe(
            String(Role.Jungle),
        );
        expect(resolveRoleBuild(builds, "33", Role.Middle)?.role).toBe(
            String(Role.Jungle),
        );
        expect(resolveRoleBuild(builds, "999", Role.Top)).toBeNull();
    });
});
