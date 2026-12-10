import { describe, expect, it } from "bun:test";
import {
    extractRoleItemBuild,
    mergeRoleItemBuilds,
} from "./item-builds";
import type { QwikLolalyticsData } from "./lolalytics/qwik";
import type { RiotItem } from "./riot";

const mockDdragonItems: Record<string, RiotItem> = {
    "1001": { name: "Boots", gold: { total: 300 }, tags: ["Boots"] },
    "1055": { name: "Doran's Blade", gold: { total: 450 } },
    "1056": { name: "Doran's Ring", gold: { total: 400 } },
    "2003": { name: "Health Potion", gold: { total: 50 } },
    "3865": { name: "World Atlas", gold: { total: 400 }, tags: ["GoldPer", "Lane"] },
    "3869": { name: "Celestial Opposition", gold: { total: 400 }, from: ["3867"], tags: ["GoldPer", "Lane"] },
    "3876": { name: "Solstice Sleigh", gold: { total: 400 }, from: ["3867"], tags: ["GoldPer", "Lane"] },
    "3006": { name: "Berserker's Greaves", gold: { total: 1100 }, from: ["1001"], tags: ["Boots"] },
    "3009": { name: "Boots of Swiftness", gold: { total: 1000 }, from: ["1001"], tags: ["Boots"] },
    "3020": { name: "Sorcerer's Shoes", gold: { total: 1100 }, from: ["1001"], tags: ["Boots"] },
    "3158": { name: "Ionian Boots of Lucidity", gold: { total: 900 }, from: ["1001"], tags: ["Boots"] },
    "3041": { name: "Mejai's Soulstealer", gold: { total: 1500 } },
    "3087": { name: "Statikk Shiv", gold: { total: 2700 }, tags: ["AttackSpeed"] },
    "6672": { name: "Kraken Slayer", gold: { total: 3000 }, tags: ["AttackSpeed"] },
    "3124": { name: "Guinsoo's Rageblade", gold: { total: 3000 }, tags: ["AttackSpeed"] },
    "3302": { name: "Terminus", gold: { total: 3000 }, tags: ["AttackSpeed"] },
    "3115": { name: "Nashor's Tooth", gold: { total: 3000 }, tags: ["AttackSpeed"] },
    "3046": { name: "Phantom Dancer", gold: { total: 2650 }, tags: ["AttackSpeed"] },
    "3157": { name: "Zhonya's Hourglass", gold: { total: 3250 } },
    "3026": { name: "Guardian Angel", gold: { total: 3200 } },
    "3089": { name: "Rabadon's Deathcap", gold: { total: 3500 } },
    "3036": { name: "Lord Dominik's Regards", gold: { total: 3300 } },
    "3033": { name: "Mortal Reminder", gold: { total: 3000 } },
    "3142": {
        name: "Youmuu's Ghostblade",
        gold: { total: 2800 },
        description: "<stats><attention>18</attention> Lethality</stats>",
    },
    "3004": { name: "Manamune", gold: { total: 2900 } },
    "3814": {
        name: "Edge of Night",
        gold: { total: 3000 },
        description: "<stats><attention>15</attention> Lethality</stats>",
    },
    "3190": { name: "Locket of the Iron Solari", gold: { total: 2200 } },
    "3109": { name: "Knight's Vow", gold: { total: 2300 } },
    "3050": { name: "Zeke's Convergence", gold: { total: 2200 } },
    "3075": { name: "Thornmail", gold: { total: 2450 } },
    "3110": { name: "Frozen Heart", gold: { total: 2500 } },
    "3222": { name: "Mikael's Blessing", gold: { total: 2300 } },
};

describe("item-builds extraction", () => {
    it("shifts support quest items out of Core Item 1 and keeps World Atlas in starters", () => {
        const threshQwik = {
            header: { n: 10000 },
            startSet: [["3865_2003_2003", 52.1, 95.2, 9520]],
            supportItem: [
                [3876, 53.7, 50.0, 5000],
                [3869, 50.9, 47.0, 4700],
            ],
            boots: [
                [3009, 53.5, 61.7, 6170],
                [3158, 53.1, 14.5, 1450],
                [9999, 35.0, 2.0, 200],
                [1001, 34.0, 1.5, 150],
            ],
            builtBootSet3: [
                ["3876_3009_3190", 54.6, 18.0, 1800],
                ["3869_3009_3190", 53.1, 15.0, 1500],
            ],
            item1: [
                [3876, 53.7, 50.0, 5000],
                [3869, 50.9, 47.0, 4700],
                [3190, 33.9, 0.5, 50],
            ],
            item2: [
                [3190, 52.4, 78.0, 7800],
                [3109, 54.0, 8.0, 800],
            ],
            item3: [
                [3109, 56.2, 33.0, 3300],
                [3050, 52.7, 16.0, 1600],
                [3110, 53.6, 10.0, 1000],
            ],
            item4: [
                [3050, 59.1, 10.0, 1000],
                [3075, 57.8, 8.0, 800],
                [3110, 60.5, 6.0, 600],
                [3222, 61.0, 4.0, 400],
            ],
            item5: [
                [3075, 60.2, 2.0, 200],
                [3222, 62.0, 1.5, 150],
            ],
        } as unknown as QwikLolalyticsData;

        const build = extractRoleItemBuild(threshQwik, mockDdragonItems, "current-patch")!;
        expect(build.starters[0]?.itemIds).toEqual(["3865", "2003", "2003"]);
        expect(build.boots.map((b) => b.itemId)).toEqual(["3009", "3158"]);
        expect(build.coreBuilds[0]?.label).toBe("MOST_POPULAR");
        // No 3876 or 3869 support quest item in Core Item 1-3!
        for (const path of build.coreBuilds) {
            expect(path.itemIds).not.toContain("3876");
            expect(path.itemIds).not.toContain("3869");
        }
        expect(build.coreBuilds[0]?.itemIds[0]).toBe("3190");
        expect(build.situational.length).toBeGreaterThanOrEqual(2);
    });

    it("respects sample floor for HIGHEST_WR, blocks mutually exclusive combos, and respects co-occurrence", () => {
        const adcQwik = {
            header: { n: 20000 },
            startSet: [["1055_2003", 50.1, 88.0, 17600]],
            supportItem: [[0, 50.0, 100, 20000]],
            boots: [
                [3006, 51.0, 82.0, 16400],
                [3009, 52.0, 10.0, 2000],
            ],
            builtBootSet3: [
                ["6672_3006_3124", 51.5, 50.0, 10000],
                ["3087_3006_3124", 52.0, 15.0, 3000],
                ["3142_3009_3004", 49.5, 7.0, 1400], // Note: 3142 NEVER pairs with 3124!
            ],
            item1: [
                [6672, 50.0, 65.0, 13000],
                [3087, 50.8, 20.0, 4000],
                [3142, 49.0, 10.0, 2000],
            ],
            item2: [
                [3124, 51.5, 80.0, 16000],
                [3004, 49.2, 10.0, 2000],
            ],
            item3: [
                [3302, 54.0, 40.0, 8000],
                [3115, 54.8, 25.0, 5000],
                [3046, 57.5, 10.0, 2000],
                [3814, 53.0, 7.0, 1400],
                [3041, 83.3, 0.06, 12], // 12-game tiny Mejai troll MUST NEVER win HIGHEST_WR
            ],
            item4: [
                [3157, 55.3, 24.0, 4800],
                [3026, 57.0, 8.0, 1600],
                [3089, 54.5, 5.0, 1000],
                [3036, 56.0, 4.0, 800],
                [3033, 55.2, 3.0, 600],
            ],
            item5: [[3026, 58.0, 5.0, 1000]],
        } as unknown as QwikLolalyticsData;

        const build = extractRoleItemBuild(adcQwik, mockDdragonItems, "current-patch")!;
        expect(build.coreBuilds[0]?.label).toBe("MOST_POPULAR");
        expect(build.coreBuilds[0]?.itemIds).toEqual(["6672", "3124", "3302"]);

        // 12-game Mejai's (3041) must NEVER appear in coreBuilds
        for (const path of build.coreBuilds) {
            expect(path.itemIds).not.toContain("3041");
            // Never pair Lethality 3142 with On-Hit 3124
            expect(
                !(path.itemIds.includes("3142") && path.itemIds.includes("3124")),
            ).toBe(true);
            // Never pick both Last Whisper / Armor Pen items (3302 + 3036/3033)
            const penCount = path.itemIds.filter((id) =>
                ["3302", "3036", "3033"].includes(id),
            ).length;
            expect(penCount).toBeLessThanOrEqual(1);
        }

        const highestWr = build.coreBuilds.find((b) => b.label === "HIGHEST_WR");
        expect(highestWr).toBeDefined();
        expect(highestWr!.games).toBeGreaterThanOrEqual(50);
    });

    it("falls back to 30-days when current-patch role games are below 300 and keeps boots data-driven", () => {
        const smallCurrent = {
            header: { n: 125 },
            startSet: [["1056_2003_2003", 50.0, 80.0, 100]],
            boots: [[3009, 50.0, 60.0, 75]],
            builtBootSet3: [],
            item1: [[3087, 50.0, 80.0, 100]],
            item2: [[3124, 51.0, 80.0, 100]],
            item3: [[3302, 52.0, 80.0, 100]],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        const large30Days = {
            header: { n: 2400 },
            startSet: [["1056_2003_2003", 51.0, 85.0, 2040]],
            boots: [
                [3009, 51.5, 52.0, 1248],
                [3020, 49.8, 22.0, 528],
            ],
            builtBootSet3: [],
            item1: [[3087, 51.0, 75.0, 1800]],
            item2: [[3124, 52.0, 70.0, 1680]],
            item3: [[3302, 54.0, 50.0, 1200]],
            item4: [[3157, 55.0, 20.0, 480]],
            item5: [[3089, 56.0, 10.0, 240]],
        } as unknown as QwikLolalyticsData;

        const merged = mergeRoleItemBuilds(
            {
                "69": {
                    "2": extractRoleItemBuild(
                        smallCurrent,
                        mockDdragonItems,
                        "current-patch",
                    )!,
                },
            },
            {
                "69": {
                    "2": extractRoleItemBuild(
                        large30Days,
                        mockDdragonItems,
                        "30-days",
                    )!,
                },
            },
        );

        expect(merged["69"]?.["2"]?.source).toBe("30-days");
        expect(merged["69"]?.["2"]?.games).toBe(2400);
        // Data-driven boots (never hardcoded out for Cassiopeia)
        expect(merged["69"]?.["2"]?.boots.map((b) => b.itemId)).toEqual([
            "3009",
            "3020",
        ]);
    });

    it("never labels a lower-WR build as HIGHEST_WR and preserves 2 distinct starter sets", () => {
        const qwik = {
            header: { n: 10000 },
            startSet: [
                ["1056_2003_2003", 52.0, 82.0, 8200],
                ["1056_2003", 51.0, 6.0, 600], // potion-count variant of primary
                ["1055_2003", 50.5, 3.5, 350], // distinct 2nd starter set
            ],
            supportItem: [[0, 52.0, 100, 10000]],
            boots: [[3020, 52.5, 85.0, 8500]],
            builtBootSet3: [
                ["3087_3020_3124", 54.5, 45.0, 4500],
                ["6672_3020_3124", 50.2, 15.0, 1500],
                ["3142_3020_3004", 49.0, 10.0, 1000],
            ],
            item1: [
                [3087, 56.0, 55.0, 5500], // highest WR AND highest PR
                [6672, 48.0, 25.0, 2500],
                [3142, 47.0, 15.0, 1500],
            ],
            item2: [
                [3124, 54.0, 80.0, 8000],
                [3004, 48.0, 15.0, 1500],
            ],
            item3: [
                [3302, 54.0, 60.0, 6000],
                [3115, 51.0, 20.0, 2000],
            ],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        const build = extractRoleItemBuild(qwik, mockDdragonItems, "current-patch")!;
        expect(build.starters).toHaveLength(2);
        expect(build.starters[0]?.itemIds).toEqual(["1056", "2003", "2003"]);
        expect(build.starters[1]?.itemIds).toEqual(["1055", "2003"]);

        expect(build.coreBuilds[0]?.label).toBe("MOST_POPULAR");
        // Since MOST_POPULAR already has the highest WR, no build is labeled HIGHEST_WR
        expect(build.coreBuilds.some((b) => b.label === "HIGHEST_WR")).toBe(false);
        expect(build.coreBuilds.slice(1).every((b) => b.label === "ALT_POPULAR")).toBe(
            true,
        );
        expect(build.coreBuilds.length).toBeGreaterThanOrEqual(2);
    });
});
