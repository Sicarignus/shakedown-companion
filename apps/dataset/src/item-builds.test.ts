import { describe, expect, it } from "bun:test";
import {
    ARAM_BUILD_EXTRACTION_OPTIONS,
    extractEarlySkillOrder,
    extractRoleBuildSnapshot,
    extractSkillMaxOrders,
    mergeRoleItemBuilds,
} from "./item-builds";
import type { LolalyticsBuildItemSetResponse } from "./lolalytics/build-itemset";
import type { QwikLolalyticsData } from "./lolalytics/qwik";
import type { RiotItem, RiotRunePath, RiotSummonerSpell } from "./riot";

const mockDdragonItems: Record<string, RiotItem> = {
    "1001": { name: "Boots", gold: { total: 300 }, tags: ["Boots"] },
    "1055": { name: "Doran's Blade", gold: { total: 450 } },
    "1056": { name: "Doran's Ring", gold: { total: 400 } },
    "3070": { name: "Tear of the Goddess", gold: { total: 400 } },
    "1027": { name: "Sapphire Crystal", gold: { total: 300 } },
    "2003": { name: "Health Potion", gold: { total: 50 } },
    "2031": { name: "Refillable Potion", gold: { total: 150 } },
    "3865": { name: "World Atlas", gold: { total: 400 }, tags: ["GoldPer", "Lane"] },
    "3869": { name: "Celestial Opposition", gold: { total: 400 }, from: ["3867"], tags: ["GoldPer", "Lane"] },
    "3876": { name: "Solstice Sleigh", gold: { total: 400 }, from: ["3867"], tags: ["GoldPer", "Lane"] },
    "3877": { name: "Bloodsong", gold: { total: 400 }, from: ["3867"], tags: ["GoldPer", "Lane"] },
    "3006": { name: "Berserker's Greaves", gold: { total: 1100 }, from: ["1001"], tags: ["Boots"] },
    "3009": { name: "Boots of Swiftness", gold: { total: 1000 }, from: ["1001"], tags: ["Boots"] },
    "3020": { name: "Sorcerer's Shoes", gold: { total: 1100 }, from: ["1001"], tags: ["Boots"] },
    "3047": { name: "Plated Steelcaps", gold: { total: 1200 }, from: ["1001"], tags: ["Boots"] },
    "3158": { name: "Ionian Boots of Lucidity", gold: { total: 900 }, from: ["1001"], tags: ["Boots"] },
    "3041": { name: "Mejai's Soulstealer", gold: { total: 1500 } },
    "3087": { name: "Statikk Shiv", gold: { total: 2700 }, tags: ["AttackSpeed"] },
    "6672": { name: "Kraken Slayer", gold: { total: 3000 }, tags: ["AttackSpeed"] },
    "3124": { name: "Guinsoo's Rageblade", gold: { total: 3000 }, tags: ["AttackSpeed"] },
    "3302": { name: "Terminus", gold: { total: 3000 }, tags: ["AttackSpeed"] },
    "3115": { name: "Nashor's Tooth", gold: { total: 3000 }, tags: ["AttackSpeed"] },
    "3031": { name: "Infinity Edge", gold: { total: 3600 } },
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
    "3068": { name: "Sunfire Aegis", gold: { total: 2700 } },
    "3075": { name: "Thornmail", gold: { total: 2450 } },
    "3110": { name: "Frozen Heart", gold: { total: 2500 } },
    "2504": { name: "Kaenic Rookern", gold: { total: 2900 } },
    "6665": { name: "Jak'Sho, The Protean", gold: { total: 3200 } },
    "3118": { name: "Malignance", gold: { total: 2700 } },
    "2503": { name: "Blackfire Torch", gold: { total: 2800 } },
    "6655": { name: "Luden's Companion", gold: { total: 2750 } },
    "4645": { name: "Shadowflame", gold: { total: 3200 } },
    "4646": { name: "Stormsurge", gold: { total: 2800 } },
    "3100": { name: "Lich Bane", gold: { total: 2900 } },
    "3222": { name: "Mikael's Blessing", gold: { total: 2300 } },
    "6653": { name: "Liandry's Torment", gold: { total: 3000 }, tags: ["SpellDamage", "Health"] },
    "3116": { name: "Rylai's Crystal Scepter", gold: { total: 2600 }, tags: ["SpellDamage", "Health"] },
    "3135": { name: "Void Staff", gold: { total: 3000 }, tags: ["SpellDamage"] },
    "3137": { name: "Cryptbloom", gold: { total: 2850 }, tags: ["SpellDamage"] },
    "3165": { name: "Morellonomicon", gold: { total: 2950 }, tags: ["SpellDamage", "Health"] },
    "3102": { name: "Banshee's Veil", gold: { total: 3000 }, tags: ["SpellDamage", "SpellBlock"] },
    "8010": { name: "Bloodletter's Curse", gold: { total: 2900 }, tags: ["SpellDamage", "Health"] },
    "6694": { name: "Serylda's Grudge", gold: { total: 3000 } },
    "6631": { name: "Stridebreaker", gold: { total: 3300 } },
    "3078": { name: "Trinity Force", gold: { total: 3333 } },
    "3003": { name: "Archangel's Staff", gold: { total: 2900 } },
    "3040": { name: "Seraph's Embrace", gold: { total: 2900 } },
    "3071": { name: "Black Cleaver", gold: { total: 3000 } },
    "7005": {
        name: "Obsidian Cleaver",
        gold: { total: 3000 },
        from: ["3071"],
        requiredAlly: "Ornn",
    },
    "6664": { name: "Hollow Radiance", gold: { total: 2800 }, tags: ["Health", "SpellBlock"] },
};

const mockRunes: RiotRunePath[] = [
    {
        id: 8200,
        key: "Sorcery",
        name: "Sorcery",
        icon: "perk-images/Styles/7202_Sorcery.png",
        slots: [
            {
                runes: [
                    { id: 8229, key: "ArcaneComet", name: "Arcane Comet", icon: "comet.png", shortDesc: "", longDesc: "" },
                    { id: 8992, key: "DeathfireTouch", name: "Deathfire Touch", icon: "dft.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8226, key: "ManaflowBand", name: "Manaflow Band", icon: "manaflow.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8210, key: "Transcendence", name: "Transcendence", icon: "transcendence.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8237, key: "Scorch", name: "Scorch", icon: "scorch.png", shortDesc: "", longDesc: "" },
                ],
            },
        ],
    },
    {
        id: 8400,
        key: "Resolve",
        name: "Resolve",
        icon: "perk-images/Styles/7204_Resolve.png",
        slots: [
            {
                runes: [
                    { id: 8437, key: "Grasp", name: "Grasp", icon: "grasp.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8401, key: "ShieldBash", name: "Shield Bash", icon: "sb.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8429, key: "Conditioning", name: "Conditioning", icon: "cond.png", shortDesc: "", longDesc: "" },
                    { id: 8444, key: "SecondWind", name: "Second Wind", icon: "sw.png", shortDesc: "", longDesc: "" },
                    { id: 8473, key: "BonePlating", name: "Bone Plating", icon: "bp.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8451, key: "Overgrowth", name: "Overgrowth", icon: "og.png", shortDesc: "", longDesc: "" },
                ],
            },
        ],
    },
    {
        id: 8100,
        key: "Domination",
        name: "Domination",
        icon: "perk-images/Styles/7200_Domination.png",
        slots: [
            {
                runes: [
                    { id: 8112, key: "Electrocute", name: "Electrocute", icon: "elec.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8139, key: "TasteOfBlood", name: "Taste of Blood", icon: "tob.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8140, key: "GrislyMementos", name: "Grisly Mementos", icon: "gm.png", shortDesc: "", longDesc: "" },
                    { id: 8137, key: "SixthSense", name: "Sixth Sense", icon: "ss.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8106, key: "UltimateHunter", name: "Ultimate Hunter", icon: "uh.png", shortDesc: "", longDesc: "" },
                ],
            },
        ],
    },
    {
        id: 8300,
        key: "Inspiration",
        name: "Inspiration",
        icon: "perk-images/Styles/7203_Whimsy.png",
        slots: [
            {
                runes: [
                    { id: 8369, key: "FirstStrike", name: "First Strike", icon: "fs.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8304, key: "MagicalFootwear", name: "Magical Footwear", icon: "boots.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8345, key: "BiscuitDelivery", name: "Biscuit Delivery", icon: "biscuit.png", shortDesc: "", longDesc: "" },
                ],
            },
            {
                runes: [
                    { id: 8347, key: "CosmicInsight", name: "Cosmic Insight", icon: "ci.png", shortDesc: "", longDesc: "" },
                ],
            },
        ],
    },
];

const mockSums: Record<string, RiotSummonerSpell> = {
    SummonerFlash: { id: "SummonerFlash", key: "4", name: "Flash", modes: ["CLASSIC"] },
    SummonerTeleport: { id: "SummonerTeleport", key: "12", name: "Teleport", modes: ["CLASSIC"] },
    SummonerDot: { id: "SummonerDot", key: "14", name: "Ignite", modes: ["CLASSIC"] },
    SummonerExhaust: { id: "SummonerExhaust", key: "3", name: "Exhaust", modes: ["CLASSIC"] },
    SummonerBarrier: { id: "SummonerBarrier", key: "21", name: "Barrier", modes: ["CLASSIC"] },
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

        const build = extractRoleBuildSnapshot(threshQwik, mockDdragonItems)!;
        expect(build.starters[0]?.itemIds).toEqual(["3865", "2003", "2003"]);
        expect(build.boots.map((b) => b.itemId)).toEqual(["3009", "3158"]);
        expect(build.coreBuilds[0]?.label).toBe("MOST_POPULAR");
        for (const path of build.coreBuilds) {
            expect(path.itemIds).not.toContain("3876");
            expect(path.itemIds).not.toContain("3869");
        }
        expect(build.coreBuilds[0]?.itemIds[0]).toBe("3190");
        expect(build.supportUpgrades?.map((u) => u.itemId)).toEqual(["3876", "3869"]);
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
                ["3142_3009_3004", 49.5, 7.0, 1400],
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
                [3041, 83.3, 0.06, 12],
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

        const build = extractRoleBuildSnapshot(adcQwik, mockDdragonItems)!;
        expect(build.coreBuilds[0]?.label).toBe("MOST_POPULAR");
        expect(build.coreBuilds[0]?.itemIds).toEqual(["6672", "3124", "3302"]);

        for (const path of build.coreBuilds) {
            expect(path.itemIds).not.toContain("3041");
            expect(
                !(path.itemIds.includes("3142") && path.itemIds.includes("3124")),
            ).toBe(true);
            const penCount = path.itemIds.filter((id) =>
                ["3302", "3036", "3033"].includes(id),
            ).length;
            expect(penCount).toBeLessThanOrEqual(1);
        }

        const highestWr = build.coreBuilds.find((b) => b.label === "HIGHEST_WR");
        expect(highestWr).toBeDefined();
        expect(highestWr!.games).toBeGreaterThanOrEqual(50);
    });

    it("surfaces diverse 1st-item archetypes (Malphite AP & Ahri Blackfire) up to 5 without junk padding", () => {
        const malphiteLikeQwik = {
            header: { n: 20000 },
            startSet: [
                ["1056_2003_2003", 53.0, 70.0, 14000],
                ["1055_2003", 52.0, 20.0, 4000],
            ],
            boots: [
                [3047, 54.5, 55.0, 11000],
                [3020, 51.0, 25.0, 5000],
            ],
            builtBootSet3: [
                ["3047_3068_3075", 54.6, 20.0, 4000],
                ["3047_3068_3110", 56.2, 16.0, 3200],
                ["3118_3020_4646", 51.2, 10.0, 2000],
                ["3068_3047_2504", 53.8, 9.0, 1800],
            ],
            item1: [
                [3068, 54.0, 50.0, 10000], // Sunfire Tank
                [3118, 51.2, 26.0, 5200],  // Malignance AP
                [3041, 78.0, 0.04, 8],     // 8-game tiny Mejai junk -> must NEVER pad
            ],
            item2: [
                [3075, 54.5, 35.0, 7000],
                [3110, 56.0, 25.0, 5000],
                [2504, 53.5, 15.0, 3000],
                [4646, 51.5, 14.0, 2800],
            ],
            item3: [
                [3110, 56.5, 30.0, 6000],
                [2504, 54.0, 25.0, 5000],
                [3075, 55.0, 20.0, 4000],
                [4645, 51.8, 8.0, 1600],
                [3157, 52.2, 7.0, 1400],
            ],
            item4: [[6665, 57.0, 15.0, 3000]],
            item5: [],
        } as unknown as QwikLolalyticsData;

        const snap = extractRoleBuildSnapshot(malphiteLikeQwik, mockDdragonItems)!;
        expect(snap.coreBuilds.length).toBeLessThanOrEqual(5);
        expect(snap.coreBuilds[0]?.itemIds[0]).toBe("3068");
        expect(snap.coreBuilds.some((b) => b.itemIds[0] === "3118")).toBe(true);
        const malignanceBuild = snap.coreBuilds.find((b) => b.itemIds[0] === "3118")!;
        expect(["ALT_STYLE", "HIGHEST_WR"]).toContain(malignanceBuild.label);
        for (const build of snap.coreBuilds) {
            expect(build.itemIds).not.toContain("3041");
        }
    });

    it("never labels a lower-WR build as HIGHEST_WR, marks distinct 1st items ALT_STYLE, and preserves 2 starters", () => {
        const qwik = {
            header: { n: 10000 },
            startSet: [
                ["1056_2003_2003", 52.0, 82.0, 8200],
                ["1056_2003", 51.0, 6.0, 600],
                ["1055_2003", 50.5, 3.5, 350],
            ],
            supportItem: [[0, 52.0, 100, 10000]],
            boots: [[3020, 52.5, 85.0, 8500]],
            builtBootSet3: [
                ["3087_3020_3124", 54.5, 45.0, 4500],
                ["6672_3020_3124", 50.2, 15.0, 1500],
                ["3142_3020_3004", 49.0, 10.0, 1000],
            ],
            item1: [
                [3087, 56.0, 55.0, 5500],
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

        const build = extractRoleBuildSnapshot(qwik, mockDdragonItems)!;
        expect(build.starters).toHaveLength(2);
        expect(build.starters[0]?.itemIds).toEqual(["1056", "2003", "2003"]);
        expect(build.starters[1]?.itemIds).toEqual(["1055", "2003"]);

        expect(build.coreBuilds[0]?.label).toBe("MOST_POPULAR");
        expect(build.coreBuilds.some((b) => b.label === "HIGHEST_WR")).toBe(false);
        const primaryItem1 = build.coreBuilds[0]?.itemIds[0];
        for (const alt of build.coreBuilds.slice(1)) {
            if (alt.itemIds[0] !== primaryItem1) {
                expect(alt.label).toBe("ALT_STYLE");
            } else {
                expect(alt.label).toBe("ALT_POPULAR");
            }
        }
    });

    it("extracts DeepLoL rune pages (primary + secondary reconstruction) and summoner spell pairs", () => {
        const malphiteRunesQwik = {
            header: { n: 20000 },
            summary: {
                pick: {
                    runes: {
                        wr: 53.0,
                        n: 14400,
                        set: {
                            pri: [8229, 8226, 8210, 8237],
                            sec: [8451, 8444],
                            mod: [5005, 5001, 5001],
                        },
                    },
                },
                win: {
                    runes: {
                        wr: 53.0,
                        n: 14400,
                        set: {
                            pri: [8229, 8226, 8210, 8237],
                            sec: [8451, 8444],
                            mod: [5005, 5001, 5011],
                        },
                    },
                },
            },
            runes: {
                stats: {
                    "8229": [[72.0, 53.0, 14400]],
                    "8437": [[25.0, 52.8, 5000]],
                    "8226": [[72.0, 53.0, 14400], [24.0, 53.1, 4800]],
                    "8210": [[71.5, 53.0, 14300], [23.0, 52.9, 4600]],
                    "8237": [[71.8, 53.1, 14360], [1.0, 48.0, 200]],
                    "8401": [[24.0, 52.9, 4800], [1.0, 50.0, 200]],
                    "8429": [[23.0, 52.9, 4600], [1.5, 54.0, 300]],
                    "8444": [[1.5, 54.0, 300], [49.0, 53.4, 9800]],
                    "8451": [[24.5, 52.8, 4900], [52.0, 53.5, 10400]],
                    "8304": [[0.1, 50.0, 20], [15.0, 52.1, 3000]],
                    "8345": [[0.1, 50.0, 20], [15.0, 52.3, 3000]],
                    "8347": [[0.1, 50.0, 20], [2.0, 52.0, 400]],
                    "5005": [[73.0, 53.1, 14600]],
                    "5008": [[25.0, 52.7, 5000]],
                    "5001f": [[71.0, 53.2, 14200]],
                    "5008f": [[28.0, 52.2, 5600]],
                    "5001": [[90.0, 53.0, 18000]],
                    "5011": [[8.0, 53.2, 1600]],
                },
            },
            spells: [
                ["12_4", 52.7, 75.0, 15000],
                ["14_4", 53.9, 23.0, 4600],
                ["3_4", 48.0, 0.9, 180], // < 2% excluded
            ],
            startSet: [["1056_2003_2003", 53.0, 80.0, 16000]],
            boots: [[3047, 54.0, 70.0, 14000]],
            builtBootSet3: [],
            item1: [[3068, 54.0, 70.0, 14000]],
            item2: [[3075, 54.5, 60.0, 12000]],
            item3: [[3110, 55.0, 50.0, 10000]],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        const snap = extractRoleBuildSnapshot(
            malphiteRunesQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
        )!;

        expect(snap.summoners).toEqual([
            { spellIds: ["4", "12"], games: 15000, pickrate: 0.75, winrate: 0.527 },
            { spellIds: ["4", "14"], games: 4600, pickrate: 0.23, winrate: 0.539 },
        ]);

        expect(snap.runePages.length).toBeGreaterThanOrEqual(3);
        expect(snap.runePages[0]?.primaryPerks).toEqual([8229, 8226, 8210, 8237]);
        expect(snap.runePages[0]?.subStyleId).toBe(8400);
        // Grasp page reconstructed alongside Comet
        const graspPage = snap.runePages.find((p) => p.primaryPerks[0] === 8437);
        expect(graspPage).toBeDefined();
        expect(graspPage!.primaryPerks).toEqual([8437, 8401, 8429, 8451]);
        expect(graspPage!.subStyleId).toBe(8200);
        expect(graspPage!.secondaryPerks).toEqual([8226, 8210]);
        expect(graspPage!.statShards).toEqual([5005, 5001, 5001]);
    });

    it("stores currentPatch & thirtyDays transparently based on >= 1,000 games and valid data", () => {
        const strongQwik = {
            header: { n: 2400 },
            startSet: [["1056_2003_2003", 51.0, 85.0, 2040]],
            boots: [[3009, 51.5, 52.0, 1248]],
            builtBootSet3: [],
            item1: [[3087, 51.0, 75.0, 1800]],
            item2: [[3124, 52.0, 70.0, 1680]],
            item3: [[3302, 54.0, 50.0, 1200]],
            item4: [[3157, 55.0, 20.0, 480]],
            item5: [[3089, 56.0, 10.0, 240]],
            summary: {
                pick: {
                    runes: {
                        wr: 51.0,
                        n: 2000,
                        set: { pri: [8229, 8226, 8210, 8237], sec: [8451, 8444], mod: [5008, 5008, 5001] },
                    },
                },
            },
            runes: { stats: { "8229": [[83.3, 51.0, 2000]] } },
            spells: [["4_12", 51.0, 90.0, 2160]],
        } as unknown as QwikLolalyticsData;

        const thinQwik = {
            ...strongQwik,
            header: { n: 850 },
            item1: [[3087, 50.0, 80.0, 680]],
            item2: [[3124, 51.0, 80.0, 680]],
            item3: [[3302, 52.0, 80.0, 680]],
        } as unknown as QwikLolalyticsData;

        const merged = mergeRoleItemBuilds(
            {
                "69": {
                    "0": extractRoleBuildSnapshot(strongQwik, mockDdragonItems, mockRunes, mockSums)!,
                    "2": extractRoleBuildSnapshot(thinQwik, mockDdragonItems, mockRunes, mockSums)!,
                },
            },
            {
                "69": {
                    "0": extractRoleBuildSnapshot(strongQwik, mockDdragonItems, mockRunes, mockSums)!,
                    "2": extractRoleBuildSnapshot(strongQwik, mockDdragonItems, mockRunes, mockSums)!,
                    "4": extractRoleBuildSnapshot(strongQwik, mockDdragonItems, mockRunes, mockSums)!,
                },
            },
        );

        // >= 1,000 currentPatch with runePages & coreBuilds omits thirtyDays
        expect(merged["69"]?.["0"]?.currentPatch?.games).toBe(2400);
        expect(merged["69"]?.["0"]?.thirtyDays).toBeUndefined();

        // < 1,000 currentPatch (850) retains BOTH currentPatch and thirtyDays
        expect(merged["69"]?.["2"]?.currentPatch?.games).toBe(850);
        expect(merged["69"]?.["2"]?.thirtyDays?.games).toBe(2400);

        // Missing currentPatch keeps thirtyDays only
        expect(merged["69"]?.["4"]?.currentPatch).toBeUndefined();
        expect(merged["69"]?.["4"]?.thirtyDays?.games).toBe(2400);
    });

    it("preserves exact purchase order (Malzahar Liandry vs Rylai 2nd), removes AP/Tank censorship, extracts earlySkillOrder & up to 12 situational", () => {
        const malzLikeQwik = {
            header: { n: 15000 },
            skill6: [
                [321334, 51.5, 68.8, 10243],
                [312334, 53.1, 19.0, 2826],
            ],
            startSet: [
                ["1056_2003_2003", 51.6, 88.6, 13290],
                ["3070_2003_2003", 51.2, 4.6, 690],
                ["1027_2031", 51.4, 3.8, 570],
                ["1055_2003", 48.0, 1.0, 150], // < 3% omitted
            ],
            supportItem: [[0, 51.7, 100, 15000]],
            boots: [
                [3020, 52.2, 74.0, 11100],
                [3158, 52.6, 15.0, 2250],
                [3009, 49.7, 3.1, 465],
            ],
            builtBootSet3: [
                ["2503_3020_6653", 53.2, 30.0, 4500],
                ["2503_3020_3116", 54.7, 20.0, 3000],
                ["3118_3020_6653", 52.5, 8.0, 1200],
            ],
            item1: [
                [2503, 51.7, 77.0, 11550],
                [3118, 51.5, 17.0, 2550],
                [6653, 53.2, 3.2, 480],
            ],
            item2: [
                [6653, 52.9, 50.0, 7500],
                [3116, 54.5, 31.0, 4650],
                [3110, 51.0, 4.0, 600],
            ],
            item3: [
                [3116, 55.0, 31.0, 4650],
                [6653, 56.7, 20.0, 3000],
                [3075, 58.2, 3.0, 450], // Pure AP 1 + Tank 3 -> no longer censored!
            ],
            item4: [
                [3157, 57.0, 9.0, 1350],
                [4645, 55.4, 7.0, 1050],
                [3089, 56.3, 6.0, 900],
                [3135, 53.9, 4.0, 600],
                [3165, 53.4, 3.0, 450],
                [8010, 55.8, 2.5, 375],
                [3102, 54.2, 2.0, 300],
                [3137, 56.0, 1.8, 270],
                [4646, 54.8, 1.5, 225],
                [3100, 53.0, 1.2, 180],
                [6655, 52.5, 1.0, 150],
                [6665, 56.5, 0.9, 135],
            ],
            item5: [],
        } as unknown as QwikLolalyticsData;

        const snap = extractRoleBuildSnapshot(malzLikeQwik, mockDdragonItems)!;
        expect(snap.earlySkillOrder).toEqual(["E", "W", "Q", "E", "E", "R"]);
        expect(snap.supportUpgrades).toBeUndefined();
        expect(snap.starters.map((s) => s.itemIds)).toEqual([
            ["1056", "2003", "2003"],
            ["3070", "2003", "2003"],
            ["1027", "2031"],
        ]);
        expect(snap.boots.map((b) => b.itemId)).toEqual(["3020", "3158", "3009"]);

        // Ordered deduplication keeps BOTH [2503, 6653, 3116] AND [2503, 3116, 6653]
        expect(snap.coreBuilds.some((b) => b.itemIds.join("-") === "2503-6653-3116")).toBe(true);
        expect(snap.coreBuilds.some((b) => b.itemIds.join("-") === "2503-3116-6653")).toBe(true);
        // Malignance ALT_STYLE stays reserved despite two 2503 order variants
        expect(snap.coreBuilds.some((b) => b.itemIds[0] === "3118" && b.label === "ALT_STYLE")).toBe(true);
        // Up to 12 situational candidates preserved
        expect(snap.situational.length).toBeGreaterThanOrEqual(8);
        expect(snap.situational.length).toBeLessThanOrEqual(12);
    });

    it("uses Bayesian shrinkage for ~1% HIGHEST_WR builds, allows >2 ALT_STYLE builds, and filters rune pages by smart relevance", () => {
        const qwik = {
            header: { n: 20000 },
            startSet: [["1056_2003_2003", 52.0, 96.0, 19200]],
            boots: [[3020, 52.5, 95.0, 19000]],
            builtBootSet3: [
                ["3118_3020_4645", 52.0, 40.0, 8000],
                ["2503_3020_4645", 52.5, 12.0, 2400],
                ["6655_3020_4645", 53.0, 8.0, 1600],
                ["3100_3020_4645", 52.2, 5.0, 1000],
                ["3068_3020_4645", 60.5, 1.7, 340], // ~1.1% 3-item pickrate high-WR build -> qualifies for HIGHEST_WR
            ],
            item1: [
                [3118, 52.0, 50.0, 10000],
                [2503, 52.5, 20.0, 4000],
                [6655, 53.0, 12.0, 2400],
                [3100, 52.2, 8.0, 1600],
                [3068, 59.5, 3.0, 600],
            ],
            item2: [
                [4645, 53.0, 85.0, 17000],
                [3157, 51.0, 10.0, 2000],
            ],
            item3: [
                [3089, 53.5, 80.0, 16000],
                [3102, 54.0, 5.0, 1000],
            ],
            item4: [],
            item5: [],
            summary: {
                pick: {
                    runes: {
                        wr: 52.5,
                        n: 16000,
                        set: { pri: [8112, 8139, 8140, 8106], sec: [8226, 8210], mod: [5005, 5008, 5001] },
                    },
                },
            },
            runes: {
                stats: {
                    "8112": [[80.0, 52.5, 16000]],
                    "8229": [[8.0, 52.0, 1600]],
                    "8226": [[20.0, 52.0, 4000], [80.0, 52.5, 16000]],
                    "8210": [[20.0, 52.0, 4000], [80.0, 52.5, 16000]],
                    "8237": [[20.0, 52.0, 4000], [2.0, 50.0, 400]],
                    "8473": [[0.1, 50.0, 20], [10.0, 53.0, 2000]],
                    "8444": [[0.1, 50.0, 20], [10.0, 53.0, 2000]],
                    "8304": [[0.1, 50.0, 20], [0.2, 51.0, 45]], // 45 games -> filtered out by rune relevance gate!
                    "8345": [[0.1, 50.0, 20], [0.2, 51.0, 45]],
                    "999999": [[15.0, 55.0, 3000]], // unknown ghost ID not in runesReforged -> ignored!
                },
            },
        } as unknown as QwikLolalyticsData;

        const snap = extractRoleBuildSnapshot(qwik, mockDdragonItems, mockRunes, mockSums)!;
        // Single starter & single boots when #2+ are absent/below floor
        expect(snap.starters).toHaveLength(1);
        expect(snap.boots).toHaveLength(1);

        // Multiple ALT_STYLE entries allowed without arbitrary cap (all 5 slots can use distinct 1st items)
        const distinctFirstItems = new Set(snap.coreBuilds.map((b) => b.itemIds[0]));
        expect(distinctFirstItems.size).toBe(5);
        expect(snap.coreBuilds.filter((b) => b.label === "ALT_STYLE").length).toBeGreaterThanOrEqual(3);
        expect(snap.coreBuilds.some((b) => b.label === "HIGHEST_WR")).toBe(true);

        // Rune pages: 8112+8200 (16k), 8229+8400 (1.6k, 8%), 8112+8400 (etc.) kept; 45-game Inspiration filler dropped
        expect(snap.runePages.every((p) => p.primaryPerks[0] !== 999999)).toBe(true);
        expect(snap.runePages.some((p) => p.subStyleId === 8300)).toBe(false);
    });

    it("aggregates empirical itemSet3..5 preserving order, excluding Mejai's 3041, stripping support items, and falling back cleanly when null", () => {
        const malzQwik = {
            header: { n: 15000 },
            startSet: [["1056_2003_2003", 51.6, 88.6, 13290]],
            boots: [[3020, 52.2, 74.0, 11100]],
            item1: [[2503, 51.7, 77.0, 11550]],
            item2: [[6653, 52.9, 50.0, 7500]],
            item3: [[3116, 55.0, 31.0, 4650]],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        const empiricalBuildItemSet: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [
                    ["2503_6653_3116", 2000, 1080], // Blackfire -> Liandry's -> Rylai's
                    ["2503_3116_6653", 1500, 840],  // Blackfire -> Rylai's -> Liandry's
                    ["3118_4646_4645", 450, 243],   // Malignance -> Stormsurge -> Shadowflame (ALT_STYLE)
                    ["2503_3041_3089", 600, 490],   // Contains Mejai's (3041) -> MUST be skipped
                    ["3040_6653_3165", 250, 135],   // Seraph's (3040) -> normalized to Archangel's (3003)
                ],
                itemSet4: [
                    ["2503_6653_3116_3157", 1000, 570], // Adds to [2503, 6653, 3116]
                    ["2503_3116_6653_3089", 800, 470],  // Adds to [2503, 3116, 6653]
                    ["2503_3116_6653_3041", 150, 130],  // Contains Mejai's (3041) -> MUST be skipped
                ],
                itemSet5: [
                    ["2503_6653_3116_3157_3089", 300, 150], // Total 2503->6653->3116: 3300 games, 1800 wins
                    ["3003_6653_3165_3157_3089", 50, 27],   // Total 3003->6653->3165: 300 games, 162 wins
                ],
            },
        };

        const empSnap = extractRoleBuildSnapshot(
            malzQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            empiricalBuildItemSet,
        )!;

        // Mejai's never in coreBuilds
        expect(empSnap.coreBuilds.some((b) => b.itemIds.includes("3041"))).toBe(false);

        const liandryFirst = empSnap.coreBuilds.find(
            (b) => b.itemIds.join("_") === "2503_6653_3116",
        )!;
        const rylaiFirst = empSnap.coreBuilds.find(
            (b) => b.itemIds.join("_") === "2503_3116_6653",
        )!;
        const malignanceStyle = empSnap.coreBuilds.find(
            (b) => b.itemIds.join("_") === "3118_4646_4645",
        )!;
        const tearStyle = empSnap.coreBuilds.find(
            (b) => b.itemIds.join("_") === "3003_6653_3165",
        )!;

        expect(liandryFirst.label).toBe("MOST_POPULAR");
        expect(liandryFirst.games).toBe(3300);
        expect(liandryFirst.winrate).toBeCloseTo(1800 / 3300, 3);
        expect(liandryFirst.pickrate).toBeCloseTo(3300 / 6350, 3);

        expect(rylaiFirst.games).toBe(2300);
        expect(rylaiFirst.winrate).toBeCloseTo(1310 / 2300, 3);
        expect(rylaiFirst.label).toBe("HIGHEST_WR");

        expect(malignanceStyle.label).toBe("ALT_STYLE");
        expect(tearStyle.label).toBe("ALT_STYLE");
        expect(tearStyle.games).toBe(300);

        // Support champion stripping in itemSet3..5: itemSet3 (support+2 items) skipped; itemSet4/5 stripped cleanly
        const supportQwik = {
            header: { n: 10000 },
            startSet: [["3865_2003_2003", 52.0, 95.0, 9500]],
            supportItem: [
                [3876, 53.7, 50.0, 5000],
                [3869, 51.0, 47.0, 4700],
            ],
            boots: [[3009, 53.5, 60.0, 6000]],
            item1: [],
            item2: [],
            item3: [],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        const supBuilds: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [["3869_3190_3109", 3000, 1500]], // only 2 legendaries after stripping 3869 -> skipped
                itemSet4: [["3876_3190_3109_3050", 900, 531]], // strips 3876 -> Locket, Vow, Zeke
                itemSet5: [["3869_3190_3109_3050_3222", 100, 64]], // adds to [3190, 3109, 3050]
            },
        };

        const supSnap = extractRoleBuildSnapshot(
            supportQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            supBuilds,
        )!;
        expect(supSnap.coreBuilds).toHaveLength(1);
        expect(supSnap.coreBuilds[0]?.itemIds).toEqual(["3190", "3109", "3050"]);
        expect(supSnap.coreBuilds[0]?.games).toBe(1000);
        expect(supSnap.coreBuilds[0]?.winrate).toBeCloseTo(0.595, 3);

        // Graceful fallback when buildItemSet is undefined/unavailable (also rejects Mejai's 3041 in slot fallback)
        const fallbackQwik = {
            ...malzQwik,
            item3: [
                [3041, 82.0, 5.0, 750],
                [3116, 55.0, 31.0, 4650],
            ],
        } as unknown as QwikLolalyticsData;
        const fallbackSnap = extractRoleBuildSnapshot(
            fallbackQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            undefined,
        )!;
        expect(fallbackSnap.coreBuilds.length).toBeGreaterThanOrEqual(1);
        expect(fallbackSnap.coreBuilds.some((b) => b.itemIds.includes("3041"))).toBe(false);
    });

    it("excludes 0.4% / 40-game flukes from HIGHEST_WR, respects tiered game floors, and applies 60-game Bayesian prior", () => {
        const baseQwik = {
            header: { n: 20000 },
            startSet: [["1056_2003_2003", 52.0, 90.0, 18000]],
            boots: [[3020, 52.0, 90.0, 18000]],
            builtBootSet3: [],
            item1: [],
            item2: [],
            item3: [],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        // Case 1: 10,000 empirical 3-item games: 0.4% / 40g cheese at 72.5% WR must be excluded,
        // while a genuine >= 1% high-WR build qualifies and wins HIGHEST_WR cleanly.
        const largeEmp: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [
                    ["2503_3020_3116_6653", 5000, 2600], // 50% PR, 52.0% WR (MOST_POPULAR)
                    ["2503_3020_6653_3116", 120, 72],    // 1.2% PR, 60.0% WR -> qualifies & wins HIGHEST_WR
                    ["3118_3020_4645_3089", 40, 29],     // 0.4% PR, 72.5% WR -> fluke excluded (< 1% PR)
                    ["6655_3020_4645_3089", 4840, 2500], // filler to total 10,000 empirical games
                ],
                itemSet4: [],
                itemSet5: [],
            },
        };
        const largeSnap = extractRoleBuildSnapshot(
            baseQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            largeEmp,
        )!;
        const largeHighest = largeSnap.coreBuilds.find((b) => b.label === "HIGHEST_WR");
        expect(largeHighest).toBeDefined();
        expect(largeHighest!.itemIds).toEqual(["2503", "6653", "3116"]);
        expect(largeSnap.coreBuilds.some((b) => b.itemIds.join("_") === "3118_4645_3089")).toBe(false);

        // Case 2: 60-game Bayesian prior prefers 140g @ 57.5% WR ((80.5+30)/200 = 0.5525)
        // over 32g @ 63.5% WR ((20.32+30)/92 = 0.5470), whereas prior=35 would flip them.
        const priorEmp: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [
                    ["2503_3020_3116_6653", 1828, 950],       // MOST_POPULAR (~52.0% WR)
                    ["2503_3020_6653_3116", 140, 80.5],      // 7.0% PR, 57.5% WR
                    ["3118_3020_4645_3089", 32, 20.32],      // 1.6% PR, 63.5% WR
                ],
                itemSet4: [],
                itemSet5: [],
            },
        };
        const priorSnap = extractRoleBuildSnapshot(
            baseQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            priorEmp,
        )!;
        const priorHighest = priorSnap.coreBuilds.find((b) => b.label === "HIGHEST_WR");
        expect(priorHighest).toBeDefined();
        expect(priorHighest!.itemIds).toEqual(["2503", "6653", "3116"]);

        // Case 3: Tiered games floor: < 1000 empirical games uses >= 20g; < 500 uses >= 15g.
        const midEmp: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [
                    ["2503_3020_3116_6653", 782, 400], // total = 800 (< 1000), ~51.15% WR
                    ["3118_3020_4645_3089", 18, 13],  // 2.25% PR (> 1%), 72.2% WR, but 18g < 20g -> excluded
                ],
                itemSet4: [],
                itemSet5: [],
            },
        };
        const midSnap = extractRoleBuildSnapshot(
            baseQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            midEmp,
        )!;
        expect(midSnap.coreBuilds.some((b) => b.label === "HIGHEST_WR")).toBe(false);

        const smallEmp: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [
                    ["2503_3020_3116_6653", 384, 196], // total = 400 (< 500), ~51.04% WR
                    ["3118_3020_4645_3089", 16, 11],  // 4.0% PR (>= 1%), 68.75% WR, 16g >= 15g -> wins!
                ],
                itemSet4: [],
                itemSet5: [],
            },
        };
        const smallSnap = extractRoleBuildSnapshot(
            baseQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            smallEmp,
        )!;
        const smallHighest = smallSnap.coreBuilds.find((b) => b.label === "HIGHEST_WR");
        expect(smallHighest).toBeDefined();
        expect(smallHighest!.itemIds).toEqual(["3118", "4645", "3089"]);
    });

    it("applies softer 0.8%/40g ALT_STYLE floor, caps same-1st-item builds at 3 when alternatives exist, and strictly orders rows 3-5 descending", () => {
        const baseQwik = {
            header: { n: 20000 },
            startSet: [["1055_2003", 52.0, 90.0, 18000]],
            boots: [[3009, 52.0, 90.0, 18000]],
            builtBootSet3: [],
            item1: [],
            item2: [],
            item3: [],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        // Scenario A: Darius-like split with Youmuu's (3142) variants + Stridebreaker (6631) + Trinity (3078)
        // Total = 10,000 games -> minAltStyleGames = 40
        // Stridebreaker at 180g (1.8% PR) & Trinity at 90g (0.9% PR, >= 0.8% & >= 40g) qualify;
        // Statikk (3087) at 20g (0.2% PR) does NOT qualify.
        // Same-1st-item (3142) MUST be capped at 3 rows total (MOST_POPULAR + HIGHEST_WR + 1 ALT_POPULAR),
        // leaving room for both Stridebreaker and Trinity, AND rows after HIGHEST_WR must be sorted strictly by games descending!
        const dariusEmp: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [
                    ["3142_3009_3071_3814", 4000, 2080], // 40% PR, 52.0% WR -> MOST_POPULAR (3142)
                    ["3142_3009_3814_3071", 2500, 1275], // 25% PR, 51.0% WR -> ALT_POPULAR (3142) (2500g > 180g!)
                    ["3142_3009_6694_3814", 1800, 900],  // 18% PR, 50.0% WR -> dropped (same-1st-item cap = 3!)
                    ["3142_3009_3026_3071", 1010, 586],  // 10.1% PR, 58.02% WR -> HIGHEST_WR (3142)
                    ["6631_3009_3071_3814", 580, 290],   // 5.8% PR, 50.0% WR -> ALT_STYLE (6631)
                    ["3078_3009_3071_3814", 90, 45],     // 0.9% PR, >= 40g -> ALT_STYLE (3078)
                    ["3087_3009_3071_3814", 20, 14],     // 0.2% PR, 70% WR -> rejected (< 0.8% & < 40g & < 1% HIGHEST_WR)
                ],
                itemSet4: [],
                itemSet5: [],
            },
        };

        const dariusSnap = extractRoleBuildSnapshot(
            baseQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            dariusEmp,
        )!;
        expect(dariusSnap.coreBuilds).toHaveLength(5);
        expect(dariusSnap.coreBuilds.map((b) => b.label)).toEqual([
            "MOST_POPULAR",
            "HIGHEST_WR",
            "ALT_POPULAR", // 2500g strictly before 580g & 90g!
            "ALT_STYLE",
            "ALT_STYLE",
        ]);
        expect(dariusSnap.coreBuilds.map((b) => b.games)).toEqual([
            4000,
            1010,
            2500,
            580,
            90,
        ]);
        expect(
            dariusSnap.coreBuilds.filter((b) => b.itemIds[0] === "3142"),
        ).toHaveLength(3);
        expect(
            dariusSnap.coreBuilds.some((b) => b.itemIds[0] === "3087"),
        ).toBe(false);

        // Scenario B: HIGHEST_WR has a DIFFERENT 1st item -> MOST_POPULAR + at most 2 same-1st-item ALT_POPULAR (cap 3 total)
        const altHighestEmp: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [
                    ["3142_3009_3071_3814", 4000, 2080], // MOST_POPULAR (3142)
                    ["3142_3009_3814_3071", 2500, 1275], // ALT_POPULAR #1 (3142)
                    ["3142_3009_6694_3814", 1800, 900],  // ALT_POPULAR #2 (3142) -> 3rd 3142 build
                    ["3142_3009_3026_3071", 1000, 505],  // 4th 3142 build -> excluded by cap = 3!
                    ["6631_3009_3071_3814", 700, 420],   // HIGHEST_WR (6631, distinct 1st item)
                ],
                itemSet4: [],
                itemSet5: [],
            },
        };
        const altHighestSnap = extractRoleBuildSnapshot(
            baseQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            altHighestEmp,
        )!;
        expect(altHighestSnap.coreBuilds).toHaveLength(4);
        expect(altHighestSnap.coreBuilds.map((b) => b.label)).toEqual([
            "MOST_POPULAR",
            "HIGHEST_WR",
            "ALT_POPULAR",
            "ALT_POPULAR",
        ]);
        expect(
            altHighestSnap.coreBuilds.filter((b) => b.itemIds[0] === "3142"),
        ).toHaveLength(3);

        // Scenario C: Single-rush champion (0 distinct-1st-item builds clear floor):
        // Cap of 3 does NOT apply, 0.2% junk is NOT forced in, and rows 1..4 are sorted descending when no HIGHEST_WR exists.
        const singleRushEmp: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [
                    ["3124_3006_3302_6672", 4000, 2240], // 56.0% WR (MOST_POPULAR, highest WR too)
                    ["3124_3006_6672_3302", 2500, 1325], // 53.0% WR
                    ["3124_3006_3046_6672", 2000, 1040], // 52.0% WR
                    ["3124_3006_3115_3302", 1480, 770],  // 52.0% WR (equal games/WR edge -> tie-break cleanly)
                    ["3087_3006_3302_6672", 20, 14],     // 0.2% / 20g -> MUST NOT be forced in!
                ],
                itemSet4: [],
                itemSet5: [],
            },
        };
        const singleRushSnap = extractRoleBuildSnapshot(
            baseQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            singleRushEmp,
        )!;
        expect(singleRushSnap.coreBuilds).toHaveLength(4);
        expect(singleRushSnap.coreBuilds.map((b) => b.label)).toEqual([
            "MOST_POPULAR",
            "ALT_POPULAR",
            "ALT_POPULAR",
            "ALT_POPULAR",
        ]);
        expect(singleRushSnap.coreBuilds.map((b) => b.games)).toEqual([
            4000,
            2500,
            2000,
            1480,
        ]);
        expect(
            singleRushSnap.coreBuilds.some((b) => b.itemIds[0] === "3087"),
        ).toBe(false);
    });

    it("allows >= 300-game builds on mega-popular champions (Kai'Sa ~0.99%) to win HIGHEST_WR while keeping 40-150g flukes excluded", () => {
        const kaisaLikeQwik = {
            header: { n: 80000 },
            startSet: [["1055_2003", 51.0, 90.0, 72000]],
            boots: [[3006, 51.2, 85.0, 68000]],
            builtBootSet3: [],
            item1: [],
            item2: [],
            item3: [],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        // Total empirical 3-item games = 55,800:
        // - 0.99% / 555g @ 58.9% WR MUST qualify via games >= 300 and beat 2.5% / 1400g @ 56.3% WR
        // - 0.07% / 40g @ 70.0% WR and 0.21% / 120g @ 65.0% WR MUST remain excluded
        const empirical: LolalyticsBuildItemSetResponse = {
            itemSets: {
                itemSet3: [
                    ["6672_3006_3124_3302", 53685, 28185], // ~96.2% PR, 52.5% WR -> MOST_POPULAR
                    ["3031_3006_3046_3302", 1400, 788],   // ~2.51% PR, 56.29% WR
                    ["3087_3006_3031_3046", 555, 327],    // ~0.995% PR (< 1%!), 58.92% WR, 555g >= 300 -> MUST WIN!
                    ["3142_3006_3814_3036", 120, 78],     // ~0.215% PR, 65.0% WR, 120g < 300 -> EXCLUDED!
                    ["6694_3006_3036_3814", 40, 28],      // ~0.07% PR, 70.0% WR, 40g < 300 -> EXCLUDED!
                ],
                itemSet4: [],
                itemSet5: [],
            },
        };

        const snap = extractRoleBuildSnapshot(
            kaisaLikeQwik,
            mockDdragonItems,
            mockRunes,
            mockSums,
            empirical,
        )!;
        const highestWr = snap.coreBuilds.find((b) => b.label === "HIGHEST_WR");
        expect(highestWr).toBeDefined();
        expect(highestWr!.itemIds).toEqual(["3087", "3031", "3046"]);
        expect(highestWr!.games).toBe(555);
        expect(
            snap.coreBuilds.some((b) => b.itemIds.join("_") === "3142_3814_3036"),
        ).toBe(false);
        expect(
            snap.coreBuilds.some((b) => b.itemIds.join("_") === "6694_3036_3814"),
        ).toBe(false);
    });

    it("extracts Lv 1-11 earlySkillOrder from skill15 with graceful fallback to skill10/skill6, plus top-3 skillMaxOrders", () => {
        const splitQwik = {
            header: { n: 40000 },
            skill15: [
                ["123114222243311", 55.1, 22.0, 2100], // 3x Q -> W max at Lv 7..10
                ["123114121242233", 54.0, 15.0, 1500],
            ],
            skill10: [["1231141212", 52.8, 40.0, 9000]],
            skill6: [["123114", 52.0, 50.0, 14000]],
            skillOrder: [
                ["WEQ", 53.1, 49.7, 18352],
                ["EWQ", 53.7, 44.7, 16522],
                ["EQW", 51.7, 2.6, 973],
                ["WQE", 52.2, 2.6, 943],
            ],
            startSet: [["3865_2003_2003", 52.5, 95.0, 38000]],
            boots: [[3158, 53.0, 80.0, 32000]],
            builtBootSet3: [],
            item1: [],
            item2: [],
            item3: [],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        const snap = extractRoleBuildSnapshot(splitQwik, mockDdragonItems)!;
        expect(snap.earlySkillOrder).toEqual([
            "Q",
            "W",
            "E",
            "Q",
            "Q",
            "R",
            "W",
            "W",
            "W",
            "W",
            "R",
        ]);
        expect(snap.skillMaxOrders).toEqual([
            {
                order: ["W", "E", "Q"],
                games: 18352,
                pickrate: 0.4988,
                winrate: 0.531,
                earlySkillOrder: [
                    "Q",
                    "W",
                    "E",
                    "Q",
                    "Q",
                    "R",
                    "W",
                    "W",
                    "W",
                    "W",
                    "R",
                ],
            },
            {
                order: ["E", "W", "Q"],
                games: 16522,
                pickrate: 0.4491,
                winrate: 0.537,
            },
            {
                order: ["E", "Q", "W"],
                games: 973,
                pickrate: 0.0264,
                winrate: 0.517,
            },
        ]);

        // Fallback when skill15 is unavailable -> skill10 (10 slots), then skill6 (6 slots)
        const tenOnly = {
            skill10: [["1321141313", 51.3, 37.6, 24129]],
            skill6: [["132114", 50.5, 58.6, 41513]],
        } as unknown as QwikLolalyticsData;
        expect(extractEarlySkillOrder(tenOnly)).toEqual([
            "Q",
            "E",
            "W",
            "Q",
            "Q",
            "R",
            "Q",
            "E",
            "Q",
            "E",
        ]);

        const sixOnly = {
            skill6: [["213224", 52.7, 38.2, 15364]],
        } as unknown as QwikLolalyticsData;
        expect(extractEarlySkillOrder(sixOnly)).toEqual(["W", "Q", "E", "W", "W", "R"]);

        // Supports R-inclusive skill max orders such as Udyr
        const udyrLike = {
            skillOrder: [
                ["QEW", 54.6, 59.6, 9115],
                ["RWQ", 49.7, 15.1, 2318],
                ["REQ", 54.3, 10.0, 1528],
            ],
        } as unknown as QwikLolalyticsData;
        expect(extractSkillMaxOrders(udyrLike)).toEqual([
            { order: ["Q", "E", "W"], games: 9115, pickrate: 0.7033, winrate: 0.546 },
            { order: ["R", "W", "Q"], games: 2318, pickrate: 0.1788, winrate: 0.497 },
            { order: ["R", "E", "Q"], games: 1528, pickrate: 0.1179, winrate: 0.543 },
        ]);
    });

    it("keeps SR support-slot shift and Classic spell filtering isolated from ARAM options", () => {
        const itemsWithMaps: Record<string, RiotItem> = {
            ...mockDdragonItems,
            "3865": { ...mockDdragonItems["3865"]!, maps: { "11": true, "12": false } },
            "3869": { ...mockDdragonItems["3869"]!, maps: { "11": true, "12": false } },
            "3112": { name: "Guardian's Orb", gold: { total: 950 }, maps: { "11": true, "12": true } },
            "126697": { name: "Hubris", gold: { total: 2950 }, maps: { "11": false, "12": true } },
        };
        const spellsWithSnowball: Record<string, RiotSummonerSpell> = {
            ...mockSums,
            SummonerSnowball: { id: "SummonerSnowball", key: "32", name: "Mark", modes: ["ARAM"] },
        };
        const qwik = {
            header: { n: 2000 },
            startSet: [["3112_2003", 54.0, 40.0, 800]],
            boots: [[3020, 52.0, 75.0, 1500]],
            supportItem: [[3869, 53.0, 35.0, 700]],
            builtBootSet3: [["126697_3020_3089", 56.0, 12.0, 240]],
            item1: [
                [3869, 53.0, 35.0, 700],
                [126697, 55.0, 30.0, 600],
                [6655, 52.0, 25.0, 500],
            ],
            item2: [
                [3089, 54.0, 40.0, 800],
                [4645, 53.0, 25.0, 500],
            ],
            item3: [
                [3157, 55.0, 35.0, 700],
                [4646, 52.0, 20.0, 400],
            ],
            item4: [[3135, 54.0, 20.0, 400]],
            item5: [[3102, 55.0, 15.0, 300]],
            spells: [
                ["4_32", 55.0, 60.0, 1200],
                ["4_14", 51.0, 30.0, 600],
            ],
        } as unknown as QwikLolalyticsData;

        const srSnap = extractRoleBuildSnapshot(qwik, itemsWithMaps, mockRunes, spellsWithSnowball)!;
        expect(srSnap.supportUpgrades?.map((u) => u.itemId)).toEqual(["3869"]);
        expect(srSnap.summoners.map((s) => s.spellIds)).toEqual([["4", "14"]]);
        expect(srSnap.coreBuilds.flatMap((c) => c.itemIds)).not.toContain("126697");

        const aramSnap = extractRoleBuildSnapshot(
            qwik,
            itemsWithMaps,
            mockRunes,
            spellsWithSnowball,
            undefined,
            ARAM_BUILD_EXTRACTION_OPTIONS,
        )!;
        expect(aramSnap.supportUpgrades).toBeUndefined();
        expect(aramSnap.summoners.map((s) => s.spellIds)).toEqual([
            ["4", "32"],
            ["4", "14"],
        ]);
        expect(aramSnap.coreBuilds.flatMap((c) => c.itemIds)).toContain("126697");
    });

    it("matches earlySkillOrder to the primary skillMaxOrder and attaches per-alt sequences (Kog'Maw Mid / Urgot case)", () => {
        const kogLikeQwik = {
            header: { n: 12486 },
            skill15: [
                ["312334313141122", 51.0, 12.0, 1400], // E>Q>W single highest row
                ["213224232343311", 54.0, 9.0, 1100], // W>E>Q matches aggregate primary
                ["231224212141133", 51.8, 4.0, 500], // W>Q>E
            ],
            skillOrder: [
                ["WEQ", 54.0, 41.8, 5168],
                ["EQW", 51.0, 29.8, 3682],
                ["WQE", 51.8, 12.4, 1539],
            ],
            startSet: [["1056_2003_2003", 52.0, 90.0, 10000]],
            boots: [[3020, 52.0, 70.0, 8000]],
            builtBootSet3: [],
            item1: [],
            item2: [],
            item3: [],
            item4: [],
            item5: [],
        } as unknown as QwikLolalyticsData;

        const snap = extractRoleBuildSnapshot(kogLikeQwik, mockDdragonItems)!;
        expect(snap.skillMaxOrders?.[0]?.order).toEqual(["W", "E", "Q"]);
        expect(snap.earlySkillOrder).toEqual([
            "W",
            "Q",
            "E",
            "W",
            "W",
            "R",
            "W",
            "E",
            "W",
            "E",
            "R",
        ]);
        expect(snap.skillMaxOrders?.[0]?.earlySkillOrder).toEqual(
            snap.earlySkillOrder,
        );
        expect(snap.skillMaxOrders?.[1]?.earlySkillOrder).toEqual([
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
        expect(snap.skillMaxOrders?.[2]?.earlySkillOrder).toEqual([
            "W",
            "E",
            "Q",
            "W",
            "W",
            "R",
            "W",
            "Q",
            "W",
            "Q",
            "R",
        ]);
    });
});
