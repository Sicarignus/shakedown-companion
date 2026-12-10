import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import {
    calculateEnemyCooldowns,
    inferSpellRanks,
    type LiveGameSnapshot,
    type StaticChampionData,
    type StaticGameData,
} from "./index";

const makeStaticData = (): StaticGameData => ({
    ddragonVersion: "16.24.1",
    updatedAt: "2026-12-10T18:00:00.000Z",
    champions: {
        "53": {
            id: "53",
            alias: "Blitzcrank",
            name: "Blitzcrank",
            spells: [
                {
                    slot: "Q",
                    id: "RocketGrab",
                    name: "Rocket Grab",
                    icon: "RocketGrab.png",
                    maxrank: 5,
                    cooldown: [20, 19, 18, 17, 16],
                },
                {
                    slot: "W",
                    id: "Overdrive",
                    name: "Overdrive",
                    icon: "Overdrive.png",
                    maxrank: 5,
                    cooldown: [15, 15, 15, 15, 15],
                },
                {
                    slot: "E",
                    id: "PowerFist",
                    name: "Power Fist",
                    icon: "PowerFist.png",
                    maxrank: 5,
                    cooldown: [7, 6.5, 6, 5.5, 5],
                },
                {
                    slot: "R",
                    id: "StaticField",
                    name: "Static Field",
                    icon: "StaticField.png",
                    maxrank: 3,
                    cooldown: [60, 40, 20],
                },
            ],
        },
        "56": {
            id: "56",
            alias: "Nocturne",
            name: "Nocturne",
            spells: [
                {
                    slot: "Q",
                    id: "NocturneDuskbringer",
                    name: "Duskbringer",
                    icon: "NocturneDuskbringer.png",
                    maxrank: 5,
                    cooldown: [8, 8, 8, 8, 8],
                },
                {
                    slot: "W",
                    id: "NocturneShroudofDarkness",
                    name: "Shroud of Darkness",
                    icon: "NocturneShroudofDarkness.png",
                    maxrank: 5,
                    cooldown: [20, 18, 16, 14, 12],
                },
                {
                    slot: "E",
                    id: "NocturneUnspeakableHorror",
                    name: "Unspeakable Horror",
                    icon: "NocturneUnspeakableHorror.png",
                    maxrank: 5,
                    cooldown: [15, 14, 13, 12, 11],
                },
                {
                    slot: "R",
                    id: "NocturneParanoia",
                    name: "Paranoia",
                    icon: "NocturneParanoia.png",
                    maxrank: 3,
                    cooldown: [160, 130, 100],
                },
            ],
        },
        "33": {
            id: "33",
            alias: "Rammus",
            name: "Rammus",
            spells: [
                {
                    slot: "Q",
                    id: "PowerBall",
                    name: "Powerball",
                    icon: "PowerBall.png",
                    maxrank: 5,
                    cooldown: [16, 13.5, 11, 8.5, 6],
                },
                {
                    slot: "W",
                    id: "DefensiveBallCurl",
                    name: "Defensive Ball Curl",
                    icon: "DefensiveBallCurl.png",
                    maxrank: 5,
                    cooldown: [7, 7, 7, 7, 7],
                },
                {
                    slot: "E",
                    id: "PuncturingTaunt",
                    name: "Frenzying Taunt",
                    icon: "PuncturingTaunt.png",
                    maxrank: 5,
                    cooldown: [12, 11.5, 11, 10.5, 10],
                },
                {
                    slot: "R",
                    id: "Tremors2",
                    name: "Soaring Slam",
                    icon: "Tremors2.png",
                    maxrank: 3,
                    cooldown: [90, 90, 90],
                },
            ],
        },
        "43": {
            id: "43",
            alias: "Karma",
            name: "Karma",
            spells: [
                {
                    slot: "Q",
                    id: "KarmaQ",
                    name: "Inner Flame",
                    icon: "KarmaQ.png",
                    maxrank: 5,
                    cooldown: [9, 8, 7, 6, 5],
                },
                {
                    slot: "W",
                    id: "KarmaSpiritBind",
                    name: "Focused Resolve",
                    icon: "KarmaSpiritBind.png",
                    maxrank: 5,
                    cooldown: [12, 12, 12, 12, 12],
                },
                {
                    slot: "E",
                    id: "KarmaSolKimShield",
                    name: "Inspire",
                    icon: "KarmaSolKimShield.png",
                    maxrank: 5,
                    cooldown: [10, 9.5, 9, 8.5, 8],
                },
                {
                    slot: "R",
                    id: "KarmaMantra",
                    name: "Mantra",
                    icon: "KarmaMantra.png",
                    maxrank: 4,
                    cooldown: [40, 38, 36, 34],
                },
            ],
        },
        "126": {
            id: "126",
            alias: "Jayce",
            name: "Jayce",
            spells: [
                {
                    slot: "Q",
                    id: "JayceToTheSkies",
                    name: "To the Skies!",
                    icon: "JayceToTheSkies.png",
                    maxrank: 6,
                    cooldown: [16, 14, 12, 10, 8, 6],
                },
                {
                    slot: "W",
                    id: "JayceStaticField",
                    name: "Lightning Field",
                    icon: "JayceStaticField.png",
                    maxrank: 6,
                    cooldown: [10, 10, 10, 10, 10, 10],
                },
                {
                    slot: "E",
                    id: "JayceThunderingBlow",
                    name: "Thundering Blow",
                    icon: "JayceThunderingBlow.png",
                    maxrank: 6,
                    cooldown: [20, 18, 16, 14, 12, 10],
                },
                {
                    slot: "R",
                    id: "JayceStanceHtG",
                    name: "Transform",
                    icon: "JayceStanceHtG.png",
                    maxrank: 1,
                    cooldown: [6],
                },
            ],
        },
        "77": {
            id: "77",
            alias: "Udyr",
            name: "Udyr",
            spells: [
                {
                    slot: "Q",
                    id: "UdyrQ",
                    name: "Wilding Claw",
                    icon: "UdyrQ.png",
                    maxrank: 6,
                    cooldown: [6, 6, 6, 6, 6, 6],
                },
                {
                    slot: "W",
                    id: "UdyrW",
                    name: "Iron Mantle",
                    icon: "UdyrW.png",
                    maxrank: 6,
                    cooldown: [6, 6, 6, 6, 6, 6],
                },
                {
                    slot: "E",
                    id: "UdyrE",
                    name: "Blazing Stampede",
                    icon: "UdyrE.png",
                    maxrank: 6,
                    cooldown: [6, 6, 6, 6, 6, 6],
                },
                {
                    slot: "R",
                    id: "UdyrR",
                    name: "Wingborne Storm",
                    icon: "UdyrR.png",
                    maxrank: 6,
                    cooldown: [6, 6, 6, 6, 6, 6],
                },
            ],
        },
        "51": {
            id: "51",
            alias: "Caitlyn",
            name: "Caitlyn",
            spells: [
                {
                    slot: "Q",
                    id: "CaitlynQ",
                    name: "Piltover Peacemaker",
                    icon: "CaitlynQ.png",
                    maxrank: 5,
                    cooldown: [10, 9, 8, 7, 6],
                },
                {
                    slot: "W",
                    id: "CaitlynW",
                    name: "Yordle Snap Trap",
                    icon: "CaitlynW.png",
                    maxrank: 5,
                    cooldown: [0.5, 0.5, 0.5, 0.5, 0.5],
                    rechargeTime: [26, 22, 18, 14, 10],
                    isChargeSpell: true,
                },
                {
                    slot: "E",
                    id: "CaitlynE",
                    name: "90 Caliber Net",
                    icon: "CaitlynE.png",
                    maxrank: 5,
                    cooldown: [16, 14, 12, 10, 8],
                },
                {
                    slot: "R",
                    id: "CaitlynR",
                    name: "Ace in the Hole",
                    icon: "CaitlynR.png",
                    maxrank: 3,
                    cooldown: [90, 90, 90],
                },
            ],
        },
        "17": {
            id: "17",
            alias: "Teemo",
            name: "Teemo",
            spells: [
                {
                    slot: "Q",
                    id: "TeemoQ",
                    name: "Blinding Dart",
                    icon: "TeemoQ.png",
                    maxrank: 5,
                    cooldown: [7, 7, 7, 7, 7],
                },
                {
                    slot: "W",
                    id: "TeemoW",
                    name: "Move Quick",
                    icon: "TeemoW.png",
                    maxrank: 5,
                    cooldown: [14, 14, 14, 14, 14],
                },
                {
                    slot: "E",
                    id: "TeemoE",
                    name: "Toxic Shot",
                    icon: "TeemoE.png",
                    maxrank: 5,
                    cooldown: [0, 0, 0, 0, 0],
                },
                {
                    slot: "R",
                    id: "TeemoR",
                    name: "Noxious Trap",
                    icon: "TeemoR.png",
                    maxrank: 3,
                    cooldown: [0.25, 0.25, 0.25],
                    rechargeTime: [35, 30, 25],
                    isChargeSpell: true,
                },
            ],
        },
    },
    items: {
        "3158": {
            name: "Ionian Boots of Lucidity",
            abilityHaste: 10,
            basicAbilityHaste: 0,
            ultimateHaste: 0,
        },
        "3071": {
            name: "Black Cleaver",
            abilityHaste: 20,
            basicAbilityHaste: 0,
            ultimateHaste: 0,
        },
        "3118": {
            name: "Malignance",
            abilityHaste: 15,
            basicAbilityHaste: 0,
            ultimateHaste: 20,
        },
        "3073": {
            name: "Experimental Hexplate",
            abilityHaste: 0,
            basicAbilityHaste: 0,
            ultimateHaste: 30,
        },
        "3161": {
            name: "Spear of Shojin",
            abilityHaste: 0,
            basicAbilityHaste: 25,
            ultimateHaste: 0,
        },
    },
    skillOrders: {
        "53": {
            [String(Role.Support)]: ["Q", "E", "W"],
        },
        "56": {
            [String(Role.Jungle)]: ["Q", "E", "W"],
        },
        "33": {
            [String(Role.Top)]: ["W", "Q", "E"],
            [String(Role.Jungle)]: ["Q", "E", "W"],
        },
        "43": {
            [String(Role.Support)]: ["Q", "E", "W"],
        },
        "126": {
            [String(Role.Top)]: ["Q", "W", "E"],
        },
        "77": {
            [String(Role.Jungle)]: ["Q", "E", "W"],
        },
        "51": {
            [String(Role.Bottom)]: ["Q", "W", "E"],
        },
        "17": {
            [String(Role.Top)]: ["E", "Q", "W"],
        },
    },
});

describe("inferSpellRanks", () => {
    const staticData = makeStaticData();

    it("infers standard champion ranks accurately at levels 1, 3, 6, 9, 11, 16, and 18", () => {
        const blitz = staticData.champions["53"]!;
        expect(
            inferSpellRanks(blitz, Role.Support, 1, staticData.skillOrders),
        ).toEqual({ Q: 1, W: 0, E: 0, R: 0 });
        expect(
            inferSpellRanks(blitz, Role.Support, 3, staticData.skillOrders),
        ).toEqual({ Q: 1, W: 1, E: 1, R: 0 });
        expect(
            inferSpellRanks(blitz, Role.Support, 6, staticData.skillOrders),
        ).toEqual({ Q: 3, W: 1, E: 1, R: 1 });
        expect(
            inferSpellRanks(blitz, Role.Support, 9, staticData.skillOrders),
        ).toEqual({ Q: 5, W: 1, E: 2, R: 1 });
        expect(
            inferSpellRanks(blitz, Role.Support, 11, staticData.skillOrders),
        ).toEqual({ Q: 5, W: 1, E: 3, R: 2 });
        expect(
            inferSpellRanks(blitz, Role.Support, 16, staticData.skillOrders),
        ).toEqual({ Q: 5, W: 3, E: 5, R: 3 });
        expect(
            inferSpellRanks(blitz, Role.Support, 18, staticData.skillOrders),
        ).toEqual({ Q: 5, W: 5, E: 5, R: 3 });
    });

    it("uses role-specific skill orders (e.g., Rammus Top vs Jungle at level 9)", () => {
        const rammus = staticData.champions["33"]!;
        expect(
            inferSpellRanks(rammus, Role.Top, 9, staticData.skillOrders),
        ).toEqual({ Q: 2, W: 5, E: 1, R: 1 });
        expect(
            inferSpellRanks(rammus, Role.Jungle, 9, staticData.skillOrders),
        ).toEqual({ Q: 5, W: 1, E: 2, R: 1 });
    });

    it("handles special maxrank champions (Karma, Jayce, Udyr)", () => {
        const karma = staticData.champions["43"]!;
        expect(
            inferSpellRanks(karma, Role.Support, 1, staticData.skillOrders),
        ).toEqual({ Q: 1, W: 0, E: 0, R: 1 });
        expect(
            inferSpellRanks(karma, Role.Support, 6, staticData.skillOrders),
        ).toEqual({ Q: 3, W: 1, E: 1, R: 2 });
        expect(
            inferSpellRanks(karma, Role.Support, 18, staticData.skillOrders),
        ).toEqual({ Q: 5, W: 5, E: 5, R: 4 });

        const jayce = staticData.champions["126"]!;
        expect(
            inferSpellRanks(jayce, Role.Top, 1, staticData.skillOrders),
        ).toEqual({ Q: 1, W: 0, E: 0, R: 1 });
        expect(
            inferSpellRanks(jayce, Role.Top, 11, staticData.skillOrders),
        ).toEqual({ Q: 6, W: 4, E: 1, R: 1 });
        expect(
            inferSpellRanks(jayce, Role.Top, 18, staticData.skillOrders),
        ).toEqual({ Q: 6, W: 6, E: 6, R: 1 });

        const udyr = staticData.champions["77"]!;
        expect(
            inferSpellRanks(udyr, Role.Jungle, 1, staticData.skillOrders),
        ).toEqual({ Q: 1, W: 0, E: 0, R: 0 });
        expect(
            inferSpellRanks(udyr, Role.Jungle, 11, staticData.skillOrders),
        ).toEqual({ Q: 6, W: 1, E: 4, R: 0 });
        expect(
            inferSpellRanks(udyr, Role.Jungle, 18, staticData.skillOrders),
        ).toEqual({ Q: 6, W: 6, E: 6, R: 0 });
    });

    it("applies and clamps manual rank overrides", () => {
        const blitz: StaticChampionData = staticData.champions["53"]!;
        expect(
            inferSpellRanks(blitz, Role.Support, 9, staticData.skillOrders, {
                Q: 3,
                W: 0,
                E: 10,
                R: 9,
            }),
        ).toEqual({ Q: 3, W: 0, E: 5, R: 3 });
    });
});

describe("calculateEnemyCooldowns", () => {
    const staticData = makeStaticData();

    it("computes Blitzcrank Q with global AH from items, Hextech drake, AH shard (5007), and Transcendence (8210)", () => {
        const snapshot: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 1250,
            activePlayerTeam: "ORDER",
            activePlayerRiotId: "Ally#EUW",
            players: [
                {
                    riotId: "Ally#EUW",
                    championName: "Lux",
                    rawChampionName: "game_character_displayname_Lux",
                    team: "ORDER",
                    position: "MIDDLE",
                    level: 10,
                    itemIds: [],
                    kills: 1,
                    assists: 2,
                    creepScore: 150,
                },
                {
                    riotId: "EnemySup#EUW",
                    championName: "Blitzcrank",
                    rawChampionName: "game_character_displayname_Blitzcrank",
                    team: "CHAOS",
                    position: "UTILITY",
                    level: 9,
                    itemIds: [3158, 3071], // 10 + 20 = 30 AH
                    kills: 1,
                    assists: 4,
                    creepScore: 25,
                },
            ],
            events: [
                {
                    eventName: "DragonKill",
                    eventTime: 900,
                    killerName: "EnemySup#EUW",
                    dragonType: "Hextech",
                },
            ],
            spectatorRunes: [
                {
                    championId: 53,
                    teamId: 200,
                    riotId: "EnemySup#EUW",
                    perkIds: [5007, 8210], // +8 AH shard, +10 Transcendence at lv 9
                },
            ],
        };

        const out = calculateEnemyCooldowns(snapshot, staticData);
        expect(out).toHaveLength(1);
        const blitz = out[0]!;
        expect(blitz.hasRuneData).toBe(true);
        // 30 (items) + 5 (1 Hextech) + 8 (shard) + 10 (Transcendence Lv9) = 53
        expect(blitz.haste).toEqual({
            global: 53,
            basic: 0,
            ultimate: 0,
            sources: {
                itemsGlobal: 30,
                hextechDrakes: 5,
                hextechDrakeCount: 1,
                ahShard: 8,
                transcendence: 10,
                itemsBasic: 0,
                legendHaste: 0,
                legendHasteStacks: 0,
                itemsUltimate: 0,
                ultimateHunter: 0,
                ultimateHunterStacks: 0,
            },
        });
        const q = blitz.spells.find((s) => s.slot === "Q")!;
        expect(q.rank).toBe(5);
        expect(q.baseCooldown).toBe(16);
        expect(q.effectiveCooldown).toBeCloseTo(16 * (100 / 153), 5);
    });

    it("computes Nocturne R with Malignance, Experimental Hexplate, and Ultimate Hunter (8106) deduplicating repeat kills", () => {
        const snapshot: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 1600,
            activePlayerTeam: "ORDER",
            activePlayerRiotId: "Ally#EUW",
            players: [
                {
                    riotId: "NocPlayer#EUW",
                    championName: "Nocturne",
                    rawChampionName: "game_character_displayname_Nocturne",
                    team: "CHAOS",
                    position: "JUNGLE",
                    level: 11,
                    itemIds: [3118, 3073], // 15 global + 20 ult + 30 ult = 15 global, 50 ult
                    kills: 4,
                    assists: 2,
                    creepScore: 160,
                },
            ],
            events: [
                {
                    eventName: "ChampionKill",
                    eventTime: 300,
                    killerName: "NocPlayer",
                    victimName: "VictimA#EUW",
                    assisters: [],
                },
                {
                    eventName: "ChampionKill",
                    eventTime: 450,
                    killerName: "NocPlayer#EUW",
                    victimName: "VictimA", // duplicate victim!
                    assisters: [],
                },
                {
                    eventName: "ChampionKill",
                    eventTime: 600,
                    killerName: "EnemyTop#EUW",
                    victimName: "VictimB#EUW",
                    assisters: ["NocPlayer"],
                },
                {
                    eventName: "ChampionKill",
                    eventTime: 800,
                    killerName: "NocPlayer",
                    victimName: "VictimC#EUW",
                    assisters: [],
                },
            ],
            spectatorRunes: [
                {
                    championId: 56,
                    teamId: 200,
                    perkIds: [8106], // 6 + 5*3 = 21 Ultimate Haste
                },
            ],
        };

        const out = calculateEnemyCooldowns(snapshot, staticData);
        const noc = out[0]!;
        expect(noc.haste).toEqual({
            global: 15,
            basic: 0,
            ultimate: 71,
            sources: {
                itemsGlobal: 15,
                hextechDrakes: 0,
                hextechDrakeCount: 0,
                ahShard: 0,
                transcendence: 0,
                itemsBasic: 0,
                legendHaste: 0,
                legendHasteStacks: 0,
                itemsUltimate: 50,
                ultimateHunter: 21,
                ultimateHunterStacks: 3,
            },
        });
        const r = noc.spells.find((s) => s.slot === "R")!;
        expect(r.rank).toBe(2);
        expect(r.baseCooldown).toBe(130);
        // R uses global (15) + ultimate (71) = 86 AH
        expect(r.effectiveCooldown).toBeCloseTo(130 * (100 / 186), 5);
    });

    it("applies Spear of Shojin and Legend: Haste (9105) ONLY to Q/W/E and NOT to R", () => {
        const snapshot: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 1400,
            activePlayerTeam: "CHAOS",
            activePlayerRiotId: "Ally#EUW",
            players: [
                {
                    riotId: "NocTop#EUW",
                    championName: "Nocturne",
                    rawChampionName: "game_character_displayname_Nocturne",
                    team: "ORDER",
                    position: "JUNGLE",
                    level: 11,
                    itemIds: [3161], // +25 Basic AH
                    kills: 3,
                    assists: 2,
                    creepScore: 125, // 3 + 2 + floor(125/25) = 10 stacks -> 15 Basic AH
                },
            ],
            events: [],
            spectatorRunes: [
                {
                    championId: 56,
                    teamId: 100,
                    perkIds: [9105],
                },
            ],
        };

        const out = calculateEnemyCooldowns(snapshot, staticData);
        const noc = out[0]!;
        expect(noc.haste).toEqual({
            global: 0,
            basic: 40,
            ultimate: 0,
            sources: {
                itemsGlobal: 0,
                hextechDrakes: 0,
                hextechDrakeCount: 0,
                ahShard: 0,
                transcendence: 0,
                itemsBasic: 25,
                legendHaste: 15,
                legendHasteStacks: 10,
                itemsUltimate: 0,
                ultimateHunter: 0,
                ultimateHunterStacks: 0,
            },
        });
        const q = noc.spells.find((s) => s.slot === "Q")!;
        const r = noc.spells.find((s) => s.slot === "R")!;
        expect(q.effectiveCooldown).toBeCloseTo(8 * (100 / 140), 5);
        expect(r.effectiveCooldown).toBe(130);
    });

    it("uses rechargeTime for charge spells (Caitlyn W / Teemo R) and handles level < 6 and null spectatorRunes gracefully", () => {
        const snapshot: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 400,
            activePlayerTeam: "ORDER",
            activePlayerRiotId: "Ally#EUW",
            players: [
                {
                    riotId: "Cait#EUW",
                    championName: "Caitlyn",
                    rawChampionName: "game_character_displayname_Caitlyn",
                    team: "CHAOS",
                    position: "BOTTOM",
                    level: 5, // R rank 0 -> null effectiveCooldown
                    itemIds: [3158], // +10 AH
                    kills: 0,
                    assists: 0,
                    creepScore: 40,
                },
                {
                    riotId: "Teemo#EUW",
                    championName: "Teemo",
                    rawChampionName: "game_character_displayname_Teemo",
                    team: "CHAOS",
                    position: "TOP",
                    level: 11, // R rank 2 -> rechargeTime 30s
                    itemIds: [3118], // +15 global AH, +20 ult AH
                    kills: 0,
                    assists: 0,
                    creepScore: 80,
                },
            ],
            events: [],
            spectatorRunes: null,
        };

        const out = calculateEnemyCooldowns(snapshot, staticData);
        expect(out).toHaveLength(2);
        // Sorted TOP (Teemo) before BOTTOM (Caitlyn)
        const teemo = out[0]!;
        const cait = out[1]!;

        expect(teemo.hasRuneData).toBe(false);
        const teemoR = teemo.spells.find((s) => s.slot === "R")!;
        expect(teemoR.isChargeSpell).toBe(true);
        expect(teemoR.baseCooldown).toBe(30);
        expect(teemoR.effectiveCooldown).toBeCloseTo(30 * (100 / 135), 5);

        expect(cait.hasRuneData).toBe(false);
        const caitW = cait.spells.find((s) => s.slot === "W")!;
        const caitR = cait.spells.find((s) => s.slot === "R")!;
        expect(caitW.isChargeSpell).toBe(true);
        expect(caitW.rank).toBe(1);
        expect(caitW.baseCooldown).toBe(26);
        expect(caitW.effectiveCooldown).toBeCloseTo(26 * (100 / 110), 5);
        expect(caitR.rank).toBe(0);
        expect(caitR.isUnlearned).toBe(true);
        expect(caitR.baseCooldown).toBe(90);
        expect(caitR.effectiveCooldown).toBeCloseTo(90 * (100 / 110), 5);
    });

    it("calculates Rank-1 Haste-scaled cooldowns at Level 1 for all Q/W/E/R spells with isUnlearned only on standard R", () => {
        const snapshot: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 45,
            activePlayerTeam: "ORDER",
            activePlayerRiotId: "Ally#EUW",
            players: [
                {
                    riotId: "BlitzLv1#EUW",
                    championName: "Blitzcrank",
                    rawChampionName: "game_character_displayname_Blitzcrank",
                    team: "CHAOS",
                    position: "UTILITY",
                    level: 1,
                    itemIds: [],
                    kills: 0,
                    assists: 0,
                    creepScore: 0,
                },
                {
                    riotId: "UdyrLv1#EUW",
                    championName: "Udyr",
                    rawChampionName: "game_character_displayname_Udyr",
                    team: "CHAOS",
                    position: "JUNGLE",
                    level: 1,
                    itemIds: [],
                    kills: 0,
                    assists: 0,
                    creepScore: 0,
                },
                {
                    riotId: "KarmaLv1#EUW",
                    championName: "Karma",
                    rawChampionName: "game_character_displayname_Karma",
                    team: "CHAOS",
                    position: "MIDDLE",
                    level: 1,
                    itemIds: [],
                    kills: 0,
                    assists: 0,
                    creepScore: 0,
                },
            ],
            events: [],
            spectatorRunes: [
                {
                    championId: 53,
                    teamId: 200,
                    perkIds: [5007], // +8 Ability Haste shard at Level 1
                },
            ],
        };

        const out = calculateEnemyCooldowns(snapshot, staticData);
        const udyr = out[0]!;
        const karma = out[1]!;
        const blitz = out[2]!;

        // Standard champion at Level 1: Q/W/E always visible (isUnlearned: false),
        // R shows Rank 1 scaled by Lv1 Haste while marked isUnlearned: true
        for (const slot of ["Q", "W", "E"] as const) {
            const spell = blitz.spells.find((s) => s.slot === slot)!;
            expect(spell.isUnlearned).toBe(false);
            expect(spell.baseCooldown).not.toBeNull();
            expect(spell.effectiveCooldown).toBeCloseTo(
                spell.baseCooldown! * (100 / 108),
                5,
            );
        }
        const blitzR = blitz.spells.find((s) => s.slot === "R")!;
        expect(blitzR.rank).toBe(0);
        expect(blitzR.isUnlearned).toBe(true);
        expect(blitzR.baseCooldown).toBe(60);
        expect(blitzR.effectiveCooldown).toBeCloseTo(60 * (100 / 108), 5);

        // Special Level-1 Ult champions have isUnlearned: false on R at Level 1
        const udyrR = udyr.spells.find((s) => s.slot === "R")!;
        expect(udyrR.isUnlearned).toBe(false);
        expect(udyrR.effectiveCooldown).toBe(6);

        const karmaR = karma.spells.find((s) => s.slot === "R")!;
        expect(karmaR.rank).toBe(1);
        expect(karmaR.isUnlearned).toBe(false);
        expect(karmaR.effectiveCooldown).toBe(40);
    });

    it("counts epic monster takedowns and jungle CS divisor (/16) in Legend: Haste stacks and haste.sources", () => {
        const snapshot: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 900,
            activePlayerTeam: "ORDER",
            activePlayerRiotId: "Ally#EUW",
            players: [
                {
                    riotId: "NocJung#EUW",
                    championName: "Nocturne",
                    rawChampionName: "game_character_displayname_Nocturne",
                    team: "CHAOS",
                    position: "JUNGLE",
                    level: 8,
                    itemIds: [],
                    kills: 1,
                    assists: 1,
                    creepScore: 64, // 64 / 16 = 4 stacks (jungle divisor)
                },
            ],
            events: [
                {
                    eventName: "DragonKill",
                    eventTime: 350,
                    killerName: "NocJung#EUW",
                },
                {
                    eventName: "HordeKill",
                    eventTime: 400,
                    killerName: "EnemyTop#EUW",
                    assisters: ["NocJung"],
                },
                {
                    eventName: "HeraldKill",
                    eventTime: 650,
                    killerName: "NocJung",
                },
                {
                    eventName: "BaronKill",
                    eventTime: 850,
                    killerName: "SomeoneElse#EUW",
                },
            ],
            spectatorRunes: [
                {
                    championId: 56,
                    teamId: 200,
                    perkIds: [9105], // Legend: Haste -> 1 kill + 1 assist + 3 epic monsters + floor(64/16)=4 = 9 stacks (13.5 Basic AH)
                },
            ],
        };

        const out = calculateEnemyCooldowns(snapshot, staticData);
        const noc = out[0]!;
        expect(noc.haste).toEqual({
            global: 0,
            basic: 13.5,
            ultimate: 0,
            sources: {
                itemsGlobal: 0,
                hextechDrakes: 0,
                hextechDrakeCount: 0,
                ahShard: 0,
                transcendence: 0,
                itemsBasic: 0,
                legendHaste: 13.5,
                legendHasteStacks: 9,
                itemsUltimate: 0,
                ultimateHunter: 0,
                ultimateHunterStacks: 0,
            },
        });
        const q = noc.spells.find((s) => s.slot === "Q")!;
        const r = noc.spells.find((s) => s.slot === "R")!;
        expect(q.effectiveCooldown).toBeCloseTo(8 * (100 / 113.5), 5);
        expect(r.effectiveCooldown).toBe(160);
    });
});
