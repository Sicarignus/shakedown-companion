import { describe, expect, it } from "bun:test";
import type { AramItemBuildsDataset } from "./aram";
import type { QwikLolalyticsData } from "./lolalytics/qwik";
import type { RiotChampionFull, RiotItem, RiotRunePath, RiotSummonerSpell } from "./riot";
import type { ItemBuildsDataset } from "@shakedown/core/src/builds/types";
import {
    buildAbilityMetaMap,
    buildItemHasteMap,
    buildItemMetaMap,
    buildRuneMetaMap,
    buildRuneTreesMap,
    buildStaticGameData,
    buildStatShardsMap,
    buildSummonerSpellsMap,
    extractCDragonDifficulty,
    extractCDragonSpellRecharge,
    extractRoleSkillOrder,
    mergeSkillOrders,
    parseBasicSkillOrder,
    parseItemHaste,
} from "./static-game-data";

describe("static-game-data generation", () => {
    it("parses global, basic, and ultimate haste from DDragon item HTML descriptions", () => {
        expect(
            parseItemHaste(
                "<mainText><stats><attention>45</attention> Attack Damage<br><attention>450</attention> Health</stats><br><br><passive>Dragonforce</passive> <br>Gain 25 Basic Ability Haste.</mainText>",
            ),
        ).toEqual({
            abilityHaste: 0,
            basicAbilityHaste: 25,
            ultimateHaste: 0,
        });

        expect(
            parseItemHaste(
                "<mainText><stats><attention>90</attention> Ability Power<br><attention>600</attention> Mana<br><attention>15</attention> Ability Haste</stats><br><br><passive>Scorn</passive><br>Gain 20 Ultimate Ability Haste.</mainText>",
            ),
        ).toEqual({
            abilityHaste: 15,
            basicAbilityHaste: 0,
            ultimateHaste: 20,
        });

        expect(
            parseItemHaste(
                "<mainText><stats><attention>40</attention> Attack Damage<br><attention>20%</attention> Attack Speed<br><attention>450</attention> Health</stats><br><br><passive>Hexcharged</passive><br>Gain 30 Ultimate Ability Haste.</mainText>",
            ),
        ).toEqual({
            abilityHaste: 0,
            basicAbilityHaste: 0,
            ultimateHaste: 30,
        });

        expect(
            parseItemHaste(
                "<mainText><stats><attention>10</attention> Ability Haste<br><attention>45</attention> Move Speed</stats><br><br><passive>Ionian Insight</passive><br>Gain 10 Summoner Spell Haste.</mainText>",
            ),
        ).toEqual({
            abilityHaste: 10,
            basicAbilityHaste: 0,
            ultimateHaste: 0,
        });

        expect(
            parseItemHaste(
                "<mainText><stats><attention>60</attention> Ability Power<br><attention>15</attention> Ability Haste</stats><br><br><passive>Control</passive><br>Gain 20 Ability Haste for your abilities with Immobilizing effects.</mainText>",
            ),
        ).toEqual({
            abilityHaste: 15,
            basicAbilityHaste: 0,
            ultimateHaste: 0,
        });
    });

    it("filters buildItemHasteMap to items with any haste > 0", () => {
        const items: Record<string, RiotItem> = {
            "3161": {
                name: "Spear of Shojin",
                gold: { total: 3100 },
                description:
                    "<mainText><stats><attention>45</attention> Attack Damage</stats><br><passive>Dragonforce</passive><br>Gain 25 Basic Ability Haste.</mainText>",
            },
            "3031": {
                name: "Infinity Edge",
                gold: { total: 3600 },
                description:
                    "<mainText><stats><attention>70</attention> Attack Damage</stats></mainText>",
            },
        };

        expect(buildItemHasteMap(items)).toEqual({
            "3161": {
                name: "Spear of Shojin",
                abilityHaste: 0,
                basicAbilityHaste: 25,
                ultimateHaste: 0,
            },
        });
    });

    it("extracts CDragon ammo rechargeTime sliced to maxrank and ignores non-charge spells", () => {
        expect(
            extractCDragonSpellRecharge(
                {
                    spellKey: "w",
                    ammo: {
                        maxAmmo: [3, 3, 4, 4, 5, 5],
                        ammoRechargeTime: [26, 22, 18, 14, 10, 10],
                    },
                },
                5,
                [0.5, 0.5, 0.5, 0.5, 0.5],
            ),
        ).toEqual([26, 22, 18, 14, 10]);

        expect(
            extractCDragonSpellRecharge(
                {
                    spellKey: "r",
                    ammo: {
                        maxAmmo: [3, 4, 5, 3, 3, 3],
                        ammoRechargeTime: [35, 30, 25, 0, 0, 0],
                    },
                },
                3,
                [0.25, 0.25, 0.25],
            ),
        ).toEqual([35, 30, 25]);

        // 1-based fallback safeguard
        expect(
            extractCDragonSpellRecharge(
                {
                    spellKey: "e",
                    ammo: {
                        maxAmmo: [2, 2, 2, 2, 2, 2],
                        ammoRechargeTime: [0, 12, 11, 10, 9, 8],
                    },
                },
                5,
                [1, 1, 1, 1, 1],
            ),
        ).toEqual([12, 11, 10, 9, 8]);

        // maxAmmo <= 1 (e.g. Taric Q) is excluded
        expect(
            extractCDragonSpellRecharge(
                {
                    spellKey: "q",
                    ammo: {
                        maxAmmo: [0, 0, 0, 0, 0, 0],
                        ammoRechargeTime: [15, 15, 15, 15, 15, 15],
                    },
                },
                5,
                [3, 3, 3, 3, 3],
            ),
        ).toBeUndefined();

        // Internal recast ammo shorter than cast cooldown (e.g. Warwick W) is excluded
        expect(
            extractCDragonSpellRecharge(
                {
                    spellKey: "w",
                    ammo: {
                        maxAmmo: [2, 2, 2, 2, 2, 2],
                        ammoRechargeTime: [3, 3, 3, 3, 3, 3],
                    },
                },
                5,
                [80, 70, 60, 50, 40],
            ),
        ).toBeUndefined();
    });

    it("parses role skill max orders including Udyr R-inclusive builds", () => {
        expect(parseBasicSkillOrder("QEW")).toEqual(["Q", "E", "W"]);
        expect(parseBasicSkillOrder("RWQ")).toEqual(["W", "Q", "E"]);
        expect(parseBasicSkillOrder("")).toBeUndefined();

        const mockQwik = {
            skillOrder: [
                ["WEQ", 49, 40.3, 48],
                ["WQE", 50, 41.2, 49],
            ],
            summary: {
                pick: {
                    skillpriority: { id: "QEW", n: 10, wr: 50 },
                },
            },
        } as unknown as QwikLolalyticsData;

        expect(extractRoleSkillOrder(mockQwik)).toEqual(["W", "Q", "E"]);
    });

    it("assembles StaticGameData with charge spells, maxrank slicing, and fallback skillOrders", () => {
        const championsFull: RiotChampionFull[] = [
            {
                id: "MonkeyKing",
                key: "62",
                name: "Wukong",
                spells: [
                    {
                        id: "MonkeyKingDoubleAttack",
                        name: "Crushing Blow",
                        maxrank: 5,
                        cooldown: [8, 7.5, 7, 6.5, 6],
                        image: { full: "MonkeyKingDoubleAttack.png" },
                    },
                    {
                        id: "MonkeyKingDecoy",
                        name: "Warrior Trickster",
                        maxrank: 5,
                        cooldown: [22, 21, 20, 19, 18],
                        image: { full: "MonkeyKingDecoy.png" },
                    },
                    {
                        id: "MonkeyKingNimbus",
                        name: "Nimbus Strike",
                        maxrank: 5,
                        cooldown: [10, 9.25, 8.5, 7.75, 7],
                        image: { full: "MonkeyKingNimbus.png" },
                    },
                    {
                        id: "MonkeyKingSpinToWin",
                        name: "Cyclone",
                        maxrank: 3,
                        cooldown: [130, 120, 110],
                        image: { full: "MonkeyKingSpinToWin.png" },
                    },
                ],
            },
            {
                id: "Teemo",
                key: "17",
                name: "Teemo",
                spells: [
                    {
                        id: "TeemoQ",
                        name: "Blinding Dart",
                        maxrank: 5,
                        cooldown: [7, 7, 7, 7, 7],
                        image: { full: "TeemoQ.png" },
                    },
                    {
                        id: "TeemoW",
                        name: "Move Quick",
                        maxrank: 5,
                        cooldown: [14, 14, 14, 14, 14],
                        image: { full: "TeemoW.png" },
                    },
                    {
                        id: "TeemoE",
                        name: "Toxic Shot",
                        maxrank: 5,
                        cooldown: [0, 0, 0, 0, 0],
                        image: { full: "TeemoE.png" },
                    },
                    {
                        id: "TeemoR",
                        name: "Noxious Trap",
                        maxrank: 3,
                        cooldown: [0.25, 0.25, 0.25],
                        image: { full: "TeemoR.png" },
                    },
                ],
            },
        ];

        const merged = mergeSkillOrders(
            { "62": { "1": ["Q", "E", "W"] } },
            { "62": { "0": ["Q", "W", "E"], "1": ["E", "Q", "W"] } },
        );

        const data = buildStaticGameData({
            ddragonVersion: "16.24.1",
            championsFull,
            items: {
                "3118": {
                    name: "Malignance",
                    gold: { total: 2700 },
                    description:
                        "<mainText><stats><attention>15</attention> Ability Haste</stats><passive>Scorn</passive>Gain 20 Ultimate Ability Haste.</mainText>",
                },
            },
            cdragonById: {
                "17": {
                    spells: [
                        {
                            spellKey: "r",
                            ammo: {
                                maxAmmo: [3, 4, 5, 3, 3, 3],
                                ammoRechargeTime: [35, 30, 25, 0, 0, 0],
                            },
                        },
                    ],
                },
            },
            skillOrders: merged,
            updatedAt: "2026-12-10T18:00:00.000Z",
        });

        expect(data.champions["62"]?.alias).toBe("MonkeyKing");
        expect(data.champions["62"]?.name).toBe("Wukong");
        expect(data.champions["62"]?.spells[0]?.isChargeSpell).toBeUndefined();
        expect(data.champions["17"]?.spells[3]).toEqual({
            slot: "R",
            id: "TeemoR",
            name: "Noxious Trap",
            icon: "TeemoR.png",
            maxrank: 3,
            cooldown: [0.25, 0.25, 0.25],
            rechargeTime: [35, 30, 25],
            isChargeSpell: true,
        });
        expect(data.items["3118"]).toEqual({
            name: "Malignance",
            abilityHaste: 15,
            basicAbilityHaste: 0,
            ultimateHaste: 20,
        });
        expect(data.skillOrders["62"]).toEqual({
            "0": ["Q", "W", "E"],
            "1": ["Q", "E", "W"],
        });
    });

    it("builds compact itemMeta with recursive components, duplicate preservation, and Ornn baseItemId", () => {
        const items: Record<string, RiotItem> = {
            "1036": {
                name: "Long Sword",
                gold: { total: 350 },
                image: { full: "1036.png" },
            },
            "1037": {
                name: "Pickaxe",
                gold: { total: 875 },
                image: { full: "1037.png" },
            },
            "3134": {
                name: "Serrated Dirk",
                gold: { total: 1000 },
                from: ["1036", "1036"],
                image: { full: "3134.png" },
            },
            "3071": {
                name: "Black Cleaver",
                gold: { total: 3000 },
                from: ["3134", "1037"],
                description:
                    "<mainText><stats><attention>20</attention> Ability Haste</stats></mainText>",
                image: { full: "3071.png" },
            },
            "7005": {
                name: "Obsidian Cleaver",
                gold: { total: 3000 },
                from: ["3071"],
                requiredAlly: "Ornn",
                image: { full: "7005.png" },
            },
            "3876": {
                name: "Solstice Sleigh",
                gold: { total: 400 },
                image: { full: "3876.png" },
            },
            "9999": {
                name: "Unreferenced Arena Trinket",
                gold: { total: 5000 },
                image: { full: "9999.png" },
            },
        };

        const mockItemBuilds: ItemBuildsDataset = {
            updatedAt: "2026-12-10T20:00:00.000Z",
            ddragonVersion: "16.24.1",
            builds: {
                "122": {
                    "0": {
                        currentPatch: {
                            games: 1000,
                            starters: [],
                            boots: [],
                            supportUpgrades: [
                                {
                                    itemId: "3876",
                                    games: 400,
                                    pickrate: 0.4,
                                    winrate: 0.53,
                                },
                            ],
                            coreBuilds: [
                                {
                                    label: "MOST_POPULAR",
                                    itemIds: ["3071", "3071", "3071"],
                                    games: 500,
                                    pickrate: 0.5,
                                    winrate: 0.52,
                                },
                            ],
                            situational: [],
                            runePages: [],
                            summoners: [],
                        },
                    },
                },
            },
        };

        const hasteMap = buildItemHasteMap(items);
        const itemMeta = buildItemMetaMap(items, hasteMap, mockItemBuilds);

        expect(itemMeta["3876"]).toEqual({
            name: "Solstice Sleigh",
            icon: "3876.png",
            goldTotal: 400,
        });

        expect(itemMeta["3134"]).toEqual({
            name: "Serrated Dirk",
            icon: "3134.png",
            goldTotal: 1000,
            from: ["1036", "1036"],
        });
        expect(itemMeta["1036"]).toEqual({
            name: "Long Sword",
            icon: "1036.png",
            goldTotal: 350,
        });
        expect(itemMeta["7005"]).toEqual({
            name: "Obsidian Cleaver",
            icon: "7005.png",
            goldTotal: 3000,
            from: ["3071"],
            baseItemId: "3071",
        });
        // Unreferenced unrelated items stay excluded to keep static-game-data.json compact
        expect(itemMeta["9999"]).toBeUndefined();
    });

    it("builds runeTrees, statShards, and CLASSIC-filtered summonerSpells metadata", () => {
        const mockRunes: RiotRunePath[] = [
            {
                id: 8200,
                key: "Sorcery",
                name: "Sorcery",
                icon: "perk-images/Styles/7202_Sorcery.png",
                slots: [
                    {
                        runes: [
                            {
                                id: 8229,
                                key: "ArcaneComet",
                                name: "Arcane Comet",
                                icon: "perk-images/Styles/Sorcery/ArcaneComet/ArcaneComet.png",
                                shortDesc: "",
                                longDesc: "",
                            },
                        ],
                    },
                    { runes: [] },
                    { runes: [] },
                    { runes: [] },
                ],
            },
        ];

        const mockSums: Record<string, RiotSummonerSpell> = {
            SummonerFlash: {
                id: "SummonerFlash",
                key: "4",
                name: "Flash",
                description:
                    "Teleports your champion a short distance toward your cursor's location. {{ tooltipPlaceholder }}",
                cooldownBurn: "300",
                modes: ["CLASSIC", "ARAM"],
                image: { full: "SummonerFlash.png" },
            },
            SummonerSnowball: {
                id: "SummonerSnowball",
                key: "32",
                name: "Mark",
                description:
                    "Throw a snowball in a straight line at your enemies. If it hits, it deals true damage and you can cast Dash.",
                cooldownBurn: "80",
                modes: ["KIWI", "ARAM"],
                image: { full: "SummonerSnowball.png" },
            },
            SummonerMana: {
                id: "SummonerMana",
                key: "13",
                name: "Clarity",
                description:
                    "Restores 50% of your champion's maximum Mana and 25% for nearby allies.",
                cooldownBurn: "240",
                modes: ["ARAM"],
                image: { full: "SummonerMana.png" },
            },
            SummonerBarrier_Jade: {
                id: "SummonerBarrier_Jade",
                key: "721",
                name: "Barrier",
                description: "Shields your champion.",
                cooldownBurn: "180",
                modes: ["JADE"],
                image: { full: "SummonerBarrier_Jade.png" },
            },
        };

        const trees = buildRuneTreesMap(mockRunes);
        expect(trees["8200"]?.name).toBe("Sorcery");
        expect(trees["8200"]?.slots[0]?.[0]).toEqual({
            id: 8229,
            name: "Arcane Comet",
            icon: "perk-images/Styles/Sorcery/ArcaneComet/ArcaneComet.png",
        });

        const shards = buildStatShardsMap([
            {
                id: 5007,
                name: "Ability Haste",
                iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsCDRScalingIcon.png",
            },
        ]);
        expect(shards["5007"]?.icon).toBe(
            "perk-images/StatMods/StatModsCDRScalingIcon.png",
        );
        expect(Object.keys(shards).length).toBe(7);

        const sums = buildSummonerSpellsMap(mockSums);
        expect(sums["4"]).toEqual({
            key: "4",
            id: "SummonerFlash",
            name: "Flash",
            icon: "SummonerFlash.png",
            description:
                "Teleports your champion a short distance toward your cursor's location.",
            cooldownBurn: "300",
        });
        expect(sums["4"]?.description).not.toContain("{{");
        expect(sums["32"]).toEqual({
            key: "32",
            id: "SummonerSnowball",
            name: "Mark",
            icon: "SummonerSnowball.png",
            description:
                "Throw a snowball in a straight line at your enemies. If it hits, it deals true damage and you can cast Dash.",
            cooldownBurn: "80",
        });
        expect(sums["13"]).toEqual({
            key: "13",
            id: "SummonerMana",
            name: "Clarity",
            icon: "SummonerMana.png",
            description:
                "Restores 50% of your champion's maximum Mana and 25% for nearby allies.",
            cooldownBurn: "240",
        });
        expect(sums["721"]).toBeUndefined();
    });

    it("builds item descriptions/combine costs, runeMeta (runes + shards), and placeholder-free abilityMeta", () => {
        const items: Record<string, RiotItem> = {
            "1036": {
                name: "Long Sword",
                gold: { base: 350, total: 350 },
                plaintext: "Slightly increases Attack Damage",
                description: "<mainText><stats><attention>10</attention> Attack Damage</stats><br><br></mainText>",
                maps: { "11": true },
                image: { full: "1036.png" },
            },
            "3134": {
                name: "Serrated Dirk",
                gold: { base: 300, total: 1000 },
                from: ["1036", "1036"],
                description: "<mainText><stats><attention>20</attention> Attack Damage</stats></mainText>",
                maps: { "11": true },
                image: { full: "3134.png" },
            },
        };

        const itemMeta = buildItemMetaMap(items, {}, undefined);
        expect(itemMeta["3134"]).toEqual({
            name: "Serrated Dirk",
            icon: "3134.png",
            goldTotal: 1000,
            goldBase: 300,
            from: ["1036", "1036"],
            description: "<stats><attention>20</attention> Attack Damage</stats>",
        });
        expect(itemMeta["1036"]?.goldBase).toBeUndefined();
        expect(itemMeta["1036"]?.plaintext).toBe("Slightly increases Attack Damage");
        expect(itemMeta["1036"]?.description).toBe("<stats><attention>10</attention> Attack Damage</stats>");

        const shards = buildStatShardsMap([
            {
                id: 5008,
                name: "Adaptive Force",
                longDesc: "+9 <lol-uikit-tooltipped-keyword key='k'><font color='#48C4B7'>Adaptive Force</font></lol-uikit-tooltipped-keyword>",
            },
        ]);
        const runeMeta = buildRuneMetaMap(
            [
                {
                    id: 8200,
                    key: "Sorcery",
                    name: "Sorcery",
                    icon: "perk-images/Styles/7202_Sorcery.png",
                    slots: [
                        {
                            runes: [
                                {
                                    id: 8229,
                                    key: "ArcaneComet",
                                    name: "Arcane Comet",
                                    icon: "comet.png",
                                    shortDesc: "Short",
                                    longDesc: "Long <lol-uikit-tooltipped-keyword key='k'><font color='#fff'>comet</font></lol-uikit-tooltipped-keyword> text<br><br>Cooldown: 20 - 8s",
                                },
                            ],
                        },
                        { runes: [] },
                        { runes: [] },
                        { runes: [] },
                    ],
                },
            ],
            shards,
        );
        expect(runeMeta["8229"]).toEqual({
            name: "Arcane Comet",
            icon: "comet.png",
            treeName: "Sorcery",
            description: "Long comet text<br><br>Cooldown: 20 - 8s",
        });
        expect(runeMeta["5008"]?.description).toBe("+9 Adaptive Force");
        expect(runeMeta["5013"]?.description).toBe("+15% Tenacity and Slow Resist");

        const abilityMeta = buildAbilityMetaMap(
            [
                {
                    id: "Teemo",
                    key: "17",
                    name: "Teemo",
                    passive: {
                        name: "Guerrilla Warfare",
                        description: "If Teemo stands still he becomes Invisible.",
                        image: { full: "Teemo_P.png" },
                    },
                    spells: [
                        {
                            id: "TeemoQ",
                            name: "Blinding Dart",
                            description: "Blinds an enemy unit.",
                            cooldownBurn: "7",
                            costBurn: "70/75/80/85/90",
                            rangeBurn: "680",
                            maxrank: 5,
                            cooldown: [7, 7, 7, 7, 7],
                            image: { full: "TeemoQ.png" },
                        },
                        {
                            id: "TeemoW",
                            name: "Move Quick",
                            description: "Teemo scampers around.",
                            cooldownBurn: "14",
                            costBurn: "40",
                            rangeBurn: "0",
                            maxrank: 5,
                            cooldown: [14, 14, 14, 14, 14],
                            image: { full: "TeemoW.png" },
                        },
                        {
                            id: "TeemoE",
                            name: "Toxic Shot",
                            description: "Basic attacks poison the target.",
                            cooldownBurn: "0",
                            costBurn: "0",
                            rangeBurn: "0",
                            maxrank: 5,
                            cooldown: [0, 0, 0, 0, 0],
                            image: { full: "TeemoE.png" },
                        },
                        {
                            id: "TeemoR",
                            name: "Noxious Trap",
                            description: "Places a mushroom trap.",
                            cooldownBurn: "0.25",
                            costBurn: "75/55/35",
                            rangeBurn: "600/750/900",
                            maxrank: 3,
                            cooldown: [0.25, 0.25, 0.25],
                            image: { full: "TeemoR.png" },
                        },
                    ],
                },
            ],
            {
                "17": {
                    spells: [
                        {
                            spellKey: "r",
                            ammo: {
                                maxAmmo: [3, 4, 5],
                                ammoRechargeTime: [35, 30, 25],
                            },
                        },
                    ],
                },
            },
        );
        expect(abilityMeta["17"]?.passive).toEqual({
            slot: "P",
            name: "Guerrilla Warfare",
            icon: "Teemo_P.png",
            description: "If Teemo stands still he becomes Invisible.",
        });
        expect(abilityMeta["17"]?.spells[0]).toEqual({
            slot: "Q",
            name: "Blinding Dart",
            icon: "TeemoQ.png",
            description: "Blinds an enemy unit.",
            cooldownBurn: "7",
            costBurn: "70/75/80/85/90",
            rangeBurn: "680",
        });
        expect(abilityMeta["17"]?.spells[2]?.cooldownBurn).toBeUndefined();
        expect(abilityMeta["17"]?.spells[2]?.costBurn).toBeUndefined();
        expect(abilityMeta["17"]?.spells[2]?.rangeBurn).toBeUndefined();
        expect(abilityMeta["17"]?.spells[3]?.cooldownBurn).toBe("35/30/25");
    });

    it("includes Map-12 items (Guardian's Orb 3112, ARAM Hubris 126697) and aramItemBuilds references in itemMeta without polluting skillOrders", () => {
        const items: Record<string, RiotItem> = {
            "1052": {
                name: "Amplifying Tome",
                gold: { total: 400 },
                maps: { "11": true, "12": true },
                image: { full: "1052.png" },
            },
            "3112": {
                name: "Guardian's Orb",
                gold: { total: 950 },
                maps: { "11": true, "12": true },
                image: { full: "3112.png" },
            },
            "2051": {
                name: "Guardian's Horn",
                gold: { total: 950 },
                maps: { "11": true, "12": true },
                image: { full: "2051.png" },
            },
            "126697": {
                name: "Hubris",
                gold: { total: 2950 },
                from: ["1052"],
                maps: { "11": false, "12": true },
                image: { full: "126697.png" },
            },
            "7099": {
                name: "ARAM Ornn Upgrade",
                gold: { total: 2950 },
                requiredAlly: "Ornn",
                maps: { "11": false, "12": true },
                image: { full: "7099.png" },
            },
        };

        const aramBuilds: AramItemBuildsDataset = {
            updatedAt: "2026-12-15T12:00:00.000Z",
            ddragonVersion: "16.24.1",
            mode: "aram",
            builds: {
                "99": {
                    currentPatch: {
                        games: 1500,
                        starters: [{ itemIds: ["3112"], games: 500, pickrate: 0.33, winrate: 0.54 }],
                        boots: [],
                        coreBuilds: [
                            {
                                label: "MOST_POPULAR",
                                itemIds: ["126697", "126697", "126697"],
                                games: 300,
                                pickrate: 0.2,
                                winrate: 0.55,
                            },
                        ],
                        situational: [],
                        earlySkillOrder: ["E", "Q", "W", "E", "E", "R"],
                        skillMaxOrders: [{ order: ["E", "Q", "W"], games: 1000, pickrate: 0.67, winrate: 0.54 }],
                        runePages: [],
                        summoners: [{ spellIds: ["4", "32"], games: 900, pickrate: 0.6, winrate: 0.55 }],
                    },
                },
            },
        };

        const staticData = buildStaticGameData({
            ddragonVersion: "16.24.1",
            championsFull: [],
            items,
            cdragonById: {},
            skillOrders: { "99": { "2": ["Q", "E", "W"] } },
            aramItemBuilds: aramBuilds,
        });

        expect(staticData.itemMeta["3112"]?.name).toBe("Guardian's Orb");
        expect(staticData.itemMeta["2051"]?.name).toBe("Guardian's Horn");
        expect(staticData.itemMeta["126697"]?.from).toEqual(["1052"]);
        expect(staticData.itemMeta["1052"]?.name).toBe("Amplifying Tome");
        expect(staticData.skillOrders["99"]).toEqual({ "2": ["Q", "E", "W"] });
    });

    it("extracts CommunityDragon tacticalInfo.difficulty (1|2|3) and omits invalid or missing values", () => {
        expect(extractCDragonDifficulty({ tacticalInfo: { difficulty: 1 } })).toBe(1);
        expect(extractCDragonDifficulty({ tacticalInfo: { difficulty: 2 } })).toBe(2);
        expect(extractCDragonDifficulty({ tacticalInfo: { difficulty: 3 } })).toBe(3);

        // Out-of-range, non-integer, missing, NaN, and string values omitted cleanly
        expect(extractCDragonDifficulty({ tacticalInfo: { difficulty: 0 } })).toBeUndefined();
        expect(extractCDragonDifficulty({ tacticalInfo: { difficulty: 4 } })).toBeUndefined();
        expect(extractCDragonDifficulty({ tacticalInfo: { difficulty: 1.5 } })).toBeUndefined();
        expect(extractCDragonDifficulty({ tacticalInfo: { difficulty: NaN } })).toBeUndefined();
        expect(extractCDragonDifficulty({ tacticalInfo: { difficulty: undefined } })).toBeUndefined();
        expect(
            extractCDragonDifficulty({
                tacticalInfo: { difficulty: "2" as unknown as number },
            }),
        ).toBeUndefined();
        expect(extractCDragonDifficulty({})).toBeUndefined();
        expect(extractCDragonDifficulty(undefined)).toBeUndefined();

        const makeChamp = (key: string, id: string, name: string): RiotChampionFull => ({
            id,
            key,
            name,
            spells: [],
        });

        const staticData = buildStaticGameData({
            ddragonVersion: "16.24.1",
            championsFull: [
                makeChamp("90", "Malzahar", "Malzahar"),
                makeChamp("44", "Taric", "Taric"),
                makeChamp("268", "Azir", "Azir"),
                makeChamp("999", "Unknown", "Unknown"),
            ],
            items: {},
            cdragonById: {
                "90": { tacticalInfo: { difficulty: 1 } },
                "44": { tacticalInfo: { difficulty: 2 } },
                "268": { tacticalInfo: { difficulty: 3 } },
                "999": { tacticalInfo: { difficulty: 4 } },
            },
            skillOrders: {},
        });

        expect(staticData.champions["90"]?.difficulty).toBe(1);
        expect(staticData.champions["44"]?.difficulty).toBe(2);
        expect(staticData.champions["268"]?.difficulty).toBe(3);
        expect(staticData.champions["999"]?.difficulty).toBeUndefined();
    });
});
