import { describe, expect, it } from "bun:test";
import {
    assertValidArenaDatasetForPublish,
    assertValidArenaItemBuildsDataset,
    assertValidArenaStaticData,
    buildArenaItemBuildsDataset,
    buildArenaStaticData,
    cleanArenaAugmentDescription,
    computeArenaPlacementStats,
    extractArenaAugments,
    extractArenaChampionFromQwik,
    extractArenaCoreBuilds,
    extractArenaPrismatics,
    extractArenaSkillOrders,
    extractArenaSynergies,
    isArenaPlaceholderOrAnvilItem,
} from "./arena";
import { filterChampionsForCli, parseCliOptions } from "./index";
import type { QwikLolalyticsData } from "./lolalytics/qwik";
import type { RiotChampion, RiotItem } from "./riot";

const mockArenaItems: Record<string, RiotItem> = {
    "223006": {
        name: "Berserker's Greaves",
        gold: { total: 500 },
        tags: ["AttackSpeed", "Boots"],
        maps: { "11": false, "12": false, "30": true },
        image: { full: "223006.png" },
    },
    "223047": {
        name: "Plated Steelcaps",
        gold: { total: 500 },
        tags: ["Armor", "Boots"],
        maps: { "11": false, "12": false, "30": true },
        image: { full: "223047.png" },
    },
    "220000": {
        name: "Stat Bonus",
        gold: { total: 750 },
        tags: ["Consumable"],
        maps: { "11": false, "12": false, "30": true },
        image: { full: "220000.png" },
    },
    "220002": {
        name: "Legendary Marksman Item",
        gold: { total: 2250 },
        tags: [],
        maps: { "11": false, "12": false, "30": true },
        image: { full: "220002.png" },
    },
    "223031": {
        name: "Infinity Edge",
        gold: { total: 2500 },
        tags: ["Damage", "CriticalStrike"],
        maps: { "11": false, "12": false, "30": true },
        image: { full: "223031.png" },
    },
    "223046": {
        name: "Phantom Dancer",
        gold: { total: 2500 },
        tags: ["AttackSpeed", "CriticalStrike"],
        maps: { "11": false, "12": false, "30": true },
        image: { full: "223046.png" },
    },
    "223084": {
        name: "Heartsteel",
        gold: { total: 2500 },
        tags: ["Health"],
        maps: { "11": false, "12": false, "30": true },
        image: { full: "223084.png" },
    },
    "446671": {
        name: "Galeforce",
        gold: { total: 2750 },
        tags: ["Damage", "Active"],
        maps: { "11": false, "12": false, "30": true },
        image: { full: "446671.png" },
    },
    "443069": {
        name: "Hamstringer",
        gold: { total: 2750 },
        tags: ["Damage"],
        maps: { "11": false, "12": false, "30": true },
        image: { full: "443069.png" },
    },
    "3865": {
        name: "World Atlas",
        gold: { total: 400 },
        tags: ["GoldPer"],
        maps: { "11": true, "12": false, "30": false },
        image: { full: "3865.png" },
    },
};

function makeChampion(id: string, key: string, name = id): RiotChampion {
    return {
        id,
        key,
        name,
        i18n: { zh_CN: { name } },
    };
}

function makeArenaQwikMock(
    overrides: Partial<QwikLolalyticsData> = {},
): QwikLolalyticsData {
    return {
        analysed: 28025,
        avgWr: 53.05,
        n: 28025,
        header: {
            patch: "30",
            defaultLane: "middle",
            cid: 86,
            lane: "middle",
            queue: 1700,
            counters: { strong: [], weak: [] },
            wr: 56.01,
            avgWr: 53.05,
            avgWrDelta: 2.96,
            pr: 5.0,
            br: 5.74,
            n: 28025,
            rank: 27,
            rankTotal: 173,
            tier: "A+",
            topWin: 60,
            topElo: "Challenger",
            damage: { physical: 0, magic: 0, true: 0 },
            place1: 19.3,
            place2: 19.0,
            place3: 17.7,
            place4: 16.2,
            place5: 14.9,
            place6: 12.9,
            place7: 0,
            place8: 0,
        },
        team_h: ["id", "wr", "d1", "d2", "pr", "n"],
        team: {
            middle: [
                [86, 56.0, 0, 0, 0, 50], // self — must be skipped
                [0, 50.0, 0, 0, 0, 100], // invalid id — must be skipped
                [875, 58.2, 2.1, -0.5, 1.03, 290],
                [103, 54.5, -1.2, -2.0, 0.9, 250],
                [145, 52.0, -3.0, -4.0, 0.1, 0], // 0 games — must be skipped
            ],
        },
        augment: {
            augment0: [
                [0, 24.14, 38.9, 10901], // MUST be strictly filtered out!
                [6, 61.13, 16.16, 4530],
                [313, 57.97, 10.36, 2903],
            ],
            augment1: [
                [0, 12.0, 0.01, 2],
                [6, 58.0, 3.27, 916],
                [313, 58.7, 4.5, 1260],
            ],
            augment2: [
                [6, 60.0, 4.03, 1129],
                [313, 57.5, 2.88, 807],
            ],
            augment3: [
                [0, 10.14, 7.6, 1223],
                [6, 61.5, 4.88, 1367],
                [313, 56.0, 2.09, 587],
            ],
            augment4: [
                [0, 27.87, 31.5, 5070],
                [6, 64.0, 3.99, 1118],
                [313, 55.0, 0.89, 249],
            ],
        },
        prismatic: [
            [0, 30.0, 1.0, 10], // invalid id
            [446671, 62.51, 18.67, 5231],
            [443069, 62.18, 17.72, 4965],
        ],
        startItem: [
            [223006, 59.93, 50.23, 14077],
            [223047, 56.23, 6.79, 1903],
            [220000, 56.44, 3.05, 854],
            [3865, 40.0, 0.1, 20], // Map 30 false — filtered out
        ],
        builtItemSet3: [
            ["223006_223031_223046", 62.34, 7.37, 2066],
            ["223006_223046_223031", 65.86, 2.96, 829],
            ["223006_220002_220002", 65.03, 2.55, 715],
        ],
        item3: [
            [223046, 57.38, 13.71, 3841],
            [223084, 55.14, 8.79, 2463],
        ],
        item4: [[223084, 60.0, 9.5, 2600]],
        item5: [[220002, 63.79, 4.75, 1331]],
        item6: [[223084, 70.0, 2.0, 560]],
        skill6: [[123334, 56.3, 88.2, 24656]],
        skill12: [[123334331411, 58.8, 80.8, 21679]],
        skill15: [
            [123334331411122, 65.5, 80.2, 19260],
            [123114113433322, 62.0, 3.5, 834],
        ],
        ...overrides,
    } as unknown as QwikLolalyticsData;
}

describe("Arena dataset & build extraction", () => {
    it("computes Top-3 WR, 1st-place rate, placements, and weighted avgPlacement", () => {
        const qwik = makeArenaQwikMock();
        const stats = computeArenaPlacementStats(qwik.header);
        expect(stats.top3Winrate).toBe(0.5601);
        expect(stats.firstPlaceRate).toBe(0.193);
        expect(stats.placements).toEqual([0.193, 0.19, 0.177, 0.162, 0.149, 0.129]);
        // (1*19.3 + 2*19 + 3*17.7 + 4*16.2 + 5*14.9 + 6*12.9) / 100 = 3.271 -> 3.27
        expect(stats.avgPlacement).toBe(3.27);
    });

    it("falls back cleanly when placement percentages are absent", () => {
        const stats = computeArenaPlacementStats({
            ...makeArenaQwikMock().header,
            wr: 0,
            place1: 0,
            place2: 0,
            place3: 0,
            place4: 0,
            place5: 0,
            place6: 0,
        });
        expect(stats.avgPlacement).toBe(3.5);
        expect(stats.firstPlaceRate).toBe(0);
    });

    it("extracts team.middle synergies cleanly and filters self, invalid IDs, and 0-game rows", () => {
        const synergies = extractArenaSynergies(makeArenaQwikMock(), "86");
        expect(Object.keys(synergies).sort()).toEqual(["103", "875"]);
        expect(synergies["875"]).toEqual([0.582, 0.021, 290]);
        expect(synergies["103"]).toEqual([0.545, -0.012, 250]);
    });

    it("strictly filters augmentId === 0 and attaches round pick counts without double-counting augment0", () => {
        const augs = extractArenaAugments(makeArenaQwikMock(), 28025);
        expect(augs.some((a) => a.id === 0)).toBe(false);
        expect(augs.length).toBe(2);
        expect(augs[0]).toEqual({
            id: 6,
            games: 4530,
            pickrate: 0.1616,
            winrate: 0.6113,
            slots: [916, 1129, 1367, 1118],
        });
        expect(augs[1]).toEqual({
            id: 313,
            games: 2903,
            pickrate: 0.1036,
            winrate: 0.5797,
            slots: [1260, 807, 587, 249],
        });
    });

    it("falls back to game-weighted aggregation of augment1..4 when augment0 is absent", () => {
        const qwik = makeArenaQwikMock();
        const withoutAug0 = {
            ...qwik,
            augment: {
                augment1: [
                    [0, 10, 1, 50],
                    [6, 50, 2, 100],
                ],
                augment2: [[6, 70, 2, 100]],
            },
        } as QwikLolalyticsData;
        const augs = extractArenaAugments(withoutAug0, 1000);
        expect(augs).toEqual([
            {
                id: 6,
                games: 200,
                pickrate: 0.2,
                winrate: 0.6,
                slots: [100, 100, 0, 0],
            },
        ]);
    });

    it("extracts full Arena champion stats, prismatics, boots/starters, core builds, situational, and skill orders", () => {
        const garen = makeChampion("Garen", "86");
        const extracted = extractArenaChampionFromQwik(garen, makeArenaQwikMock(), {
            items: mockArenaItems,
        });
        expect(extracted).toBeDefined();
        expect(extracted!.stats.winrate).toBe(0.5601);
        expect(extracted!.stats.firstPlaceRate).toBe(0.193);
        expect(extracted!.stats.avgPlacement).toBe(3.27);
        expect(extracted!.stats.banrate).toBe(0.0574);
        expect(extracted!.stats.tier).toBe("A+");
        expect(extracted!.stats.synergies["875"]).toEqual([0.582, 0.021, 290]);

        const snap = extracted!.buildSnapshot!;
        expect(snap.augments.every((a) => a.id > 0)).toBe(true);
        expect(snap.prismatics.map((p) => p.itemId)).toEqual(["446671", "443069"]);
        expect(snap.boots.map((b) => b.itemId)).toEqual(["223006", "223047"]);
        // Stat Bonus (220000) is filtered out of starters as well
        expect(snap.starters.map((s) => s.itemIds)).toEqual([["223006"], ["223047"]]);
        // Boots are stripped from Core Build Paths (yielding boot-free 2-item cores)
        expect(snap.coreBuilds[0]?.itemIds).toEqual(["223031", "223046"]);
        expect(snap.coreBuilds[0]?.itemIds).not.toContain("223006");
        expect(snap.coreBuilds[0]?.itemIds).not.toContain("223047");
        expect(snap.situational.map((s) => s.itemId)).toContain("223084");
        expect(snap.situational.map((s) => s.itemId)).not.toContain("223031");
        expect(snap.situational.map((s) => s.itemId)).not.toContain("220000");
        expect(snap.situational.map((s) => s.itemId)).not.toContain("220002");
        expect(snap.skillMaxOrders?.[0]?.order).toEqual(["E", "Q", "W"]);
        expect(snap.skillMaxOrders?.[1]?.order).toEqual(["Q", "E", "W"]);
        expect(snap.earlySkillOrder?.length).toBe(11);
    });

    it("strips boots, aggregates identical cores across boot choices, rejects anvils, and keeps natural PR order", () => {
        const itemsWithPris: Record<string, RiotItem> = {
            ...mockArenaItems,
            "220007": {
                name: "Prismatic Item",
                gold: { total: 4000 },
                tags: [],
                maps: { "11": false, "12": false, "30": true },
                image: { full: "220007.png" },
            },
        };
        expect(isArenaPlaceholderOrAnvilItem("220007", itemsWithPris)).toBe(true);
        expect(isArenaPlaceholderOrAnvilItem("220002", itemsWithPris)).toBe(true);
        expect(isArenaPlaceholderOrAnvilItem("223031", itemsWithPris)).toBe(false);

        const qwik = makeArenaQwikMock({
            builtItemSet3: [
                // Anvil/Prismatic placeholders must be dropped completely
                ["223006_220002_220002", 62.0, 12.0, 1200],
                ["223006_223031_220007", 66.0, 8.0, 800],
                // Same core (223031_223046) across two different boot choices -> aggregated!
                ["223006_223031_223046", 56.0, 5.0, 500],
                ["223047_223031_223046", 60.0, 3.0, 300],
                // 2nd distinct core with higher WR -> stays at index 1 (or lower if lower PR)
                ["223006_223046_223084", 55.0, 6.0, 600],
                ["223006_223031_223084", 66.0, 2.0, 200],
            ],
        });
        const cores = extractArenaCoreBuilds(qwik, itemsWithPris);
        expect(cores.length).toBe(3);
        expect(cores[0]).toEqual({
            label: "MOST_POPULAR",
            itemIds: ["223031", "223046"],
            games: 800,
            pickrate: 0.08,
            winrate: 0.575, // (500*0.56 + 300*0.60) / 800
        });
        expect(cores[1]?.itemIds).toEqual(["223046", "223084"]);
        expect(cores[1]?.pickrate).toBe(0.06);
        expect(cores[2]?.itemIds).toEqual(["223031", "223084"]);
        expect(cores[2]?.pickrate).toBe(0.02);
        expect(cores[2]?.label).toBe("HIGHEST_WR");
    });

    it("extracts skill orders gracefully when skill15 is missing", () => {
        const qwik = makeArenaQwikMock({
            skill15: undefined,
            skill12: [[123114112422, 60.0, 70.0, 5000]],
        });
        const { skillMaxOrders } = extractArenaSkillOrders(qwik);
        expect(skillMaxOrders[0]?.order).toEqual(["Q", "W", "E"]);
    });

    it("rejects augmentId === 0 or empty prismatics in publish sanity checks", () => {
        const garen = makeChampion("Garen", "86");
        const extracted = extractArenaChampionFromQwik(garen, makeArenaQwikMock(), {
            items: mockArenaItems,
        })!;

        expect(() =>
            assertValidArenaDatasetForPublish(
                {
                    version: "30",
                    date: new Date().toISOString(),
                    mode: "arena",
                    championData: { "86": extracted.stats },
                },
                "arena-dataset",
                1,
            ),
        ).not.toThrow();

        const validBuilds = buildArenaItemBuildsDataset({
            ddragonVersion: "16.24.1",
            currentSnapshots: { "86": extracted.buildSnapshot },
            thirtyDaySnapshots: {},
        });
        expect(() => assertValidArenaItemBuildsDataset(validBuilds, 1)).not.toThrow();

        expect(() =>
            assertValidArenaItemBuildsDataset(
                {
                    ...validBuilds,
                    builds: {
                        "86": {
                            currentPatch: {
                                ...extracted.buildSnapshot!,
                                augments: [
                                    {
                                        id: 0,
                                        games: 100,
                                        pickrate: 0.1,
                                        winrate: 0.24,
                                        slots: [0, 0, 0, 100],
                                    },
                                ],
                            },
                        },
                    },
                },
                1,
            ),
        ).toThrow(/augmentId=0/);

        expect(() =>
            assertValidArenaItemBuildsDataset(
                {
                    ...validBuilds,
                    builds: {
                        "86": {
                            currentPatch: {
                                ...extracted.buildSnapshot!,
                                prismatics: [],
                            },
                        },
                    },
                },
                1,
            ),
        ).toThrow(/0 prismatic/);
    });

    it("cleans augment descriptions with dataValues interpolation and builds arena-static-data", () => {
        expect(
            cleanArenaAugmentDescription(
                "Gain @SizeIncrement*100@% size and <scaleHealth>@MaxHPIncrement*100@% Bonus Health</scaleHealth>.",
                { SizeIncrement: [0.05], MaxHPIncrement: [0.12] },
            ),
        ).toBe("Gain 5% size and 12% Bonus Health.");

        const staticData = buildArenaStaticData({
            ddragonVersion: "16.24.1",
            ddragonItems: mockArenaItems,
            cherryAugments: [
                {
                    id: 6,
                    nameTRA: "Blade Waltz",
                    rarity: "kPrismatic",
                    augmentSmallIconPath:
                        "/lol-game-data/assets/ASSETS/UX/Cherry/Augments/Icons/BladeWaltz_small.png",
                },
                {
                    id: 1325,
                    nameTRA: "Glass Cannon",
                    rarity: "kPrismatic",
                    augmentSmallIconPath:
                        "/lol-game-data/assets/ASSETS/UX/Kiwi/Augments/Icons/GlassCannon_small.png",
                },
            ],
            legacyArenaAugments: [
                {
                    id: 6,
                    name: "Blade Waltz",
                    rarity: 2,
                    desc: "Dash and strike @TotalHits@ times.",
                    dataValues: { TotalHits: [8] },
                },
            ],
            cdragonItems: [
                {
                    id: 999999,
                    name: "Fallback Arena Item",
                    priceTotal: 2500,
                    iconPath:
                        "/lol-game-data/assets/ASSETS/Items/Icons2D/Fallback.png",
                },
                {
                    id: 999998,
                    name: "Absolute CDragon Item",
                    priceTotal: 2500,
                    iconPath:
                        "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/ASSETS/Items/Icons2D/Upper.PNG",
                },
            ],
            arenaItemBuilds: {
                updatedAt: new Date().toISOString(),
                ddragonVersion: "16.24.1",
                mode: "arena",
                builds: {
                    "86": {
                        currentPatch: {
                            games: 1000,
                            augments: [],
                            prismatics: [
                                {
                                    itemId: "999999",
                                    games: 100,
                                    pickrate: 0.1,
                                    winrate: 0.55,
                                },
                                {
                                    itemId: "999998",
                                    games: 100,
                                    pickrate: 0.1,
                                    winrate: 0.55,
                                },
                            ],
                            starters: [],
                            boots: [],
                            coreBuilds: [],
                            situational: [],
                        },
                    },
                },
            },
        });

        expect(() => assertValidArenaStaticData(staticData)).not.toThrow();
        expect(staticData.augments["6"]).toEqual({
            id: 6,
            name: "Blade Waltz",
            description: "Dash and strike 8 times.",
            rarity: "prismatic",
            iconUrl:
                "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets/ux/cherry/augments/icons/bladewaltz_small.png",
        });
        expect(staticData.augments["1325"]?.rarity).toBe("prismatic");
        expect(staticData.items["446671"]?.name).toBe("Galeforce");
        expect(staticData.items["999999"]?.iconUrl).toBe(
            "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets/items/icons2d/fallback.png",
        );
        expect(staticData.items["999998"]?.iconUrl).toBe(
            "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets/items/icons2d/upper.png",
        );
        expect(staticData.items["3865"]).toBeUndefined();
    });

    it("parses --arena-only CLI flag and filters champions", () => {
        const cli = parseCliOptions([
            "--arena-only",
            "--limit=3",
            "--champions=Garen,Ahri,Sett",
        ]);
        expect(cli).toEqual({
            aramOnly: false,
            arenaOnly: true,
            dryRun: false,
            limit: 3,
            champions: ["garen", "ahri", "sett"],
        });
        expect(extractArenaPrismatics(makeArenaQwikMock()).length).toBe(2);
        const all = [
            makeChampion("Lux", "99"),
            makeChampion("Garen", "86"),
            makeChampion("Ahri", "103"),
            makeChampion("Sett", "875"),
        ];
        expect(filterChampionsForCli(all, cli).map((c) => c.id)).toEqual([
            "Garen",
            "Ahri",
            "Sett",
        ]);
    });

    it("resolves augment description cascade: desc -> tooltip -> name fallback -> stringtable", () => {
        const staticData = buildArenaStaticData({
            ddragonVersion: "16.24.1",
            ddragonItems: {},
            cherryAugments: [
                // 1. Direct ID match where desc is blank -> falls back to tooltip with dataValues
                {
                    id: 50,
                    nameTRA: "Tooltip Only",
                    rarity: "kGold",
                },
                // 2. ID offset (1205 vs legacy 205) -> matches by normalized name + dataValues!
                {
                    id: 1205,
                    nameTRA: "ADAPt",
                    rarity: "kGold",
                },
                // 3. Missing from legacy entirely (Titan's Resolve) -> resolves from stringtable
                {
                    id: 1001,
                    augmentNameId: "ARAM_ImTheJuggernaut",
                    nameTRA: "Titan's Resolve",
                    rarity: "kPrismatic",
                    summaryDescription: "",
                    augmentSmallIconPath:
                        "/lol-game-data/assets/ASSETS/UX/Kiwi/Augments/Icons/IAmTheJuggernaut_small.png",
                },
            ],
            legacyArenaAugments: [
                {
                    id: 50,
                    name: "Tooltip Only",
                    desc: "",
                    tooltip: "Gain @Bonus*100@% Attack Speed.",
                    dataValues: { Bonus: [0.25] },
                    rarity: 1,
                },
                {
                    id: 205,
                    name: "ADAPt",
                    desc: "Convert Bonus AD to AP. Gain @APMod*100@% AP.",
                    dataValues: { APMod: [0.15] },
                    rarity: 1,
                },
            ],
            stringtableEntries: {
                kiwi_augment_imthejuggernaut_summary:
                    "Gain stacks when taking or dealing damage. For every @Stacks_Max@ stacks, gain <scaleAF>Adaptive Force</scaleAF>, <scaleArmor>Armor</scaleArmor>, <scaleMR>Magic Resist</scaleMR>, <attention>Size</attention>, and <status>Tenacity</status>.",
                kiwi_augment_imthejuggernaut_name: "Titan's Resolve",
            },
        });

        expect(staticData.augments["50"]?.description).toBe(
            "Gain 25% Attack Speed.",
        );
        expect(staticData.augments["1205"]?.description).toBe(
            "Convert Bonus AD to AP. Gain 15% AP.",
        );
        expect(staticData.augments["1001"]?.description).toBe(
            "Gain stacks when taking or dealing damage. As you gain stacks, gain Adaptive Force, Armor, Magic Resist, Size, and Tenacity.",
        );
    });
});
