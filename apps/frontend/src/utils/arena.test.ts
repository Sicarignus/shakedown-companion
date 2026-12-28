/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { LiveGameSnapshot } from "../api/live-api";
import type { ArenaDataset, ArenaStaticData } from "../types/Arena";
import {
    ARENA_AUGMENT_PRIOR_WEIGHT,
    ARENA_CORE_PRIOR_WEIGHT,
    computeArenaTrioSynergyScore,
    computeBayesianWinrate,
    estimateArenaTrioWinrate,
    evaluateArenaBoots,
    evaluateArenaSituationalItems,
    extractArenaAllBans,
    extractArenaEogPlacement,
    extractArenaTeammateKeysForSlot,
    filterAndOrderArenaSuggestions,
    filterAndSortArenaAugments,
    filterArenaPrismatics,
    formatArenaPlacementOrdinal,
    getArenaSynergyDeltaClass,
    isArenaAnvilItemId,
    isArenaBraveryChampionId,
    listSortedArenaChampions,
    resolveArenaBuild,
    resolveArenaSlotSelection,
    resolveArenaVerifiedTeammateKeys,
    selectArenaCoreBuilds,
    selectArenaLocalSubteam,
} from "./arena";

function makeArenaDataset(): ArenaDataset {
    return {
        version: "16.24.1",
        date: "2026-12-27T12:00:00.000Z",
        mode: "arena",
        avgWinrate: 0.53,
        championData: {
            "86": {
                id: "Garen",
                key: "86",
                name: "Garen",
                games: 16000,
                wins: 8900,
                winrate: 0.56,
                firstPlaceRate: 0.19,
                placements: [0.19, 0.19, 0.18, 0.16, 0.15, 0.13],
                avgPlacement: 3.28,
                pickrate: 0.05,
                banrate: 0.06,
                tier: "A",
                damageProfile: { physical: 0, magic: 0, true: 0 },
                synergies: {
                    "875": [0.61, 0.05, 400],
                    "103": [0.58, 0.02, 80], // exactly equal to prior -> shrunk 50%
                },
            },
            "875": {
                id: "Sett",
                key: "875",
                name: "Sett",
                games: 24000,
                wins: 13200,
                winrate: 0.55,
                firstPlaceRate: 0.23,
                placements: [0.23, 0.18, 0.14, 0.16, 0.15, 0.14],
                avgPlacement: 3.24,
                pickrate: 0.07,
                banrate: 0.39,
                tier: "A",
                damageProfile: { physical: 0, magic: 0, true: 0 },
                synergies: {
                    "86": [0.61, 0.05, 400],
                },
            },
            "103": {
                id: "Ahri",
                key: "103",
                name: "Ahri",
                games: 100, // < 150 -> triggers 30D fallback in listSortedArenaChampions
                wins: 55,
                winrate: 0.55,
                firstPlaceRate: 0.2,
                placements: [0.2, 0.18, 0.17, 0.16, 0.15, 0.14],
                avgPlacement: 3.3,
                pickrate: 0.05,
                banrate: 0.04,
                tier: "S",
                damageProfile: { physical: 0, magic: 0, true: 0 },
                synergies: {},
            },
        },
    };
}

function makeArenaDataset30(): ArenaDataset {
    const base = makeArenaDataset();
    return {
        ...base,
        version: "30",
        championData: {
            ...base.championData,
            "103": {
                ...base.championData["103"]!,
                games: 30000,
                winrate: 0.58,
                synergies: {
                    "86": [0.6, 0.02, 240],
                },
            },
        },
    };
}

describe("Arena frontend utilities", () => {
    test("computes trio synergy score with Bayesian shrinkage and reverse lookup fallback", () => {
        const ds = makeArenaDataset();
        const ds30 = makeArenaDataset30();

        const oneMate = computeArenaTrioSynergyScore({
            candidateKey: "86",
            teammateKeys: ["875"],
            arenaDataset: ds,
            arenaDataset30Days: ds30,
            priorGames: 80,
        });
        expect(oneMate.synergyDelta).toBeCloseTo(0.05 * (400 / 480), 4);
        expect(oneMate.synergyScore).toBeCloseTo(0.56 + 0.05 * (400 / 480), 4);

        const twoMates = computeArenaTrioSynergyScore({
            candidateKey: "86",
            teammateKeys: ["875", "103", "51"], // 3rd mate ignored
            arenaDataset: ds,
            arenaDataset30Days: ds30,
            priorGames: 80,
        });
        expect(twoMates.pairDetails.length).toBe(2);

        const sorted = listSortedArenaChampions(ds, ds30, ["875"]);
        expect(sorted[0]?.championKey).toBe("86");
        const ahri = sorted.find((c) => c.championKey === "103");
        expect(ahri?.used30DayData).toBe(true);
        expect(ahri?.winrate).toBe(0.58);

        const est = estimateArenaTrioWinrate(["86", "875", "103", "51"], ds, ds30);
        expect(est.validChampions).toBe(3);

        // Empty / unpicked teammate slots (undefined, "", "0") must never yield NaN
        const withEmpty = computeArenaTrioSynergyScore({
            candidateKey: "86",
            teammateKeys: [undefined, "", "0"],
            arenaDataset: ds,
            arenaDataset30Days: ds30,
        });
        expect(withEmpty.synergyDelta).toBeNull();
        expect(Number.isFinite(withEmpty.synergyScore)).toBe(true);
        const estWithEmpty = estimateArenaTrioWinrate(["86", "0", undefined], ds, ds30);
        expect(estWithEmpty.validChampions).toBe(1);
        expect(Number.isFinite(estWithEmpty.estimatedWinrate)).toBe(true);
        expect(Number.isFinite(estWithEmpty.avgPlacement)).toBe(true);
    });

    test("applies Bayesian shrinkage to suppress 0.1% PR / 90% WR outliers and hides low samples until searched", () => {
        const meta: ArenaStaticData["augments"] = {
            "6": {
                id: 6,
                name: "Blade Waltz",
                description: "Dash and strike enemies",
                rarity: "prismatic",
                iconUrl: "https://example.com/6.png",
            },
            "313": {
                id: 313,
                name: "Tank Engine",
                description: "Gain health and size",
                rarity: "gold",
                iconUrl: "https://example.com/313.png",
            },
            "93": {
                id: 93,
                name: "Warmup Routine",
                description: "Gain crit and damage stacks",
                rarity: "silver",
                iconUrl: "https://example.com/93.png",
            },
            "41": {
                id: 41,
                name: "Crit Waltz",
                description: "Low sample fluke",
                rarity: "prismatic",
                iconUrl: "https://example.com/41.png",
            },
        };
        const augs = [
            { id: 0, games: 5000, pickrate: 0.3, winrate: 0.24, slots: [0, 0, 0, 5000] as [number, number, number, number] },
            { id: 6, games: 4000, pickrate: 0.16, winrate: 0.62, slots: [1000, 1000, 1000, 1000] as [number, number, number, number] },
            { id: 313, games: 2900, pickrate: 0.1, winrate: 0.58, slots: [1200, 800, 600, 300] as [number, number, number, number] },
            { id: 93, games: 1500, pickrate: 0.05, winrate: 0.54, slots: [500, 500, 300, 200] as [number, number, number, number] },
            { id: 41, games: 16, pickrate: 0.001, winrate: 0.9, slots: [16, 0, 0, 0] as [number, number, number, number] },
        ];

        // Direct shrinkage check: 16g at 90% WR vs 56% base (m=120) -> heavily damped!
        const shrunkOutlier = computeBayesianWinrate(0.9, 16, 0.56, ARENA_AUGMENT_PRIOR_WEIGHT);
        const shrunkSolid = computeBayesianWinrate(0.62, 4000, 0.56, ARENA_AUGMENT_PRIOR_WEIGHT);
        expect(shrunkOutlier).toBeCloseTo((16 * 0.9 + 120 * 0.56) / 136, 4);
        expect(shrunkOutlier).toBeLessThan(shrunkSolid);

        // Default list excludes id === 0 and hides low-sample entry (id: 41)
        const all = filterAndSortArenaAugments({
            augments: augs,
            augmentMeta: meta,
            baseWinrate: 0.56,
        });
        expect(all.some((a) => a.id === 0)).toBe(false);
        expect(all.some((a) => a.id === 41)).toBe(false);
        expect(all[0]?.id).toBe(6);
        expect(all[0]?.winrate).toBeCloseTo(shrunkSolid, 4);
        expect(all[0]?.rawWinrate).toBeCloseTo(0.62, 4);
        expect(all[0]?.delta).toBeCloseTo(shrunkSolid - 0.56, 4);

        const prismaticOnly = filterAndSortArenaAugments({
            augments: augs,
            augmentMeta: meta,
            baseWinrate: 0.56,
            rarity: "prismatic",
        });
        expect(prismaticOnly.map((a) => a.id)).toEqual([6]);

        // Search exposes low-sample entry flagged with isLowSample: true and shrunk WR
        const descMatch = filterAndSortArenaAugments({
            augments: augs,
            augmentMeta: meta,
            baseWinrate: 0.56,
            query: "crit",
        });
        expect(descMatch.map((a) => a.id)).toEqual([41, 93]);
        expect(descMatch[0]?.isLowSample).toBe(true);
        expect(descMatch[0]?.rawWinrate).toBe(0.9);
        expect(descMatch[0]?.winrate).toBeCloseTo(shrunkOutlier, 4);
    });

    test("excludes all Anvil/Prismatic placeholders, strips boots with aggregation, and places Best WR at natural PR position", () => {
        const itemMeta: ArenaStaticData["items"] = {
            "220002": { name: "Legendary Marksman Item", icon: "220002.png", goldTotal: 2000 },
            "220004": { name: "Legendary Mage Item", icon: "220004.png", goldTotal: 2000 },
            "220007": { name: "Prismatic Item", icon: "220007.png", goldTotal: 4000 },
            "223020": { name: "Sorcerer's Shoes", icon: "223020.png", goldTotal: 500 },
            "223158": { name: "Ionian Boots of Lucidity", icon: "223158.png", goldTotal: 500 },
            "223089": { name: "Rabadon's Deathcap", icon: "223089.png", goldTotal: 2500 },
            "226655": { name: "Luden's Companion", icon: "226655.png", goldTotal: 2500 },
            "224645": { name: "Shadowflame", icon: "224645.png", goldTotal: 2500 },
            "223157": { name: "Zhonya's Hourglass", icon: "223157.png", goldTotal: 2500 },
        };

        expect(isArenaAnvilItemId("220002", itemMeta)).toBe(true);
        expect(isArenaAnvilItemId("220004", itemMeta)).toBe(true);
        expect(isArenaAnvilItemId("220007", itemMeta)).toBe(true);
        expect(isArenaAnvilItemId("223089", itemMeta)).toBe(false);

        const coreBuilds = [
            // All Anvil/Prismatic placeholder builds MUST be dropped completely (0 anvils!)
            { label: "MOST_POPULAR" as const, itemIds: ["223020", "220004", "220002"], games: 1200, pickrate: 0.25, winrate: 0.62 },
            { label: "ALT_POPULAR" as const, itemIds: ["223020", "223089", "220007"], games: 900, pickrate: 0.18, winrate: 0.66 },
            // Same boot-free core across two different boots -> aggregated! (600+300=900g, 0.10+0.05=0.15 PR)
            { label: "ALT_STYLE" as const, itemIds: ["223020", "226655", "223089"], games: 600, pickrate: 0.1, winrate: 0.6 },
            { label: "ALT_STYLE" as const, itemIds: ["223158", "226655", "223089"], games: 300, pickrate: 0.05, winrate: 0.66 },
            // Second distinct core (lower PR, slightly lower WR)
            { label: "ALT_POPULAR" as const, itemIds: ["223020", "223089", "224645"], games: 500, pickrate: 0.09, winrate: 0.59 },
            // Third distinct core (lowest qualified PR, highest WR -> Best WR at natural index 2!)
            { label: "HIGHEST_WR" as const, itemIds: ["223020", "226655", "224645"], games: 280, pickrate: 0.05, winrate: 0.72 },
            // Low-sample fluke (<25 games) excluded from default pool and Best WR
            { label: "HIGHEST_WR" as const, itemIds: ["223020", "223157", "223089"], games: 10, pickrate: 0.001, winrate: 0.95 },
        ];

        const selected = selectArenaCoreBuilds({
            coreBuilds,
            itemMeta,
            fallbackBaseWinrate: 0.5, // intentionally lower than core mean (~0.63)
            maxBuilds: 5,
        });

        expect(selected.length).toBe(3);
        expect(selected.every((c) => !c.hasAnvil)).toBe(true);
        // Aggregated boot-free core at index 0
        expect(selected[0]?.itemIds).toEqual(["226655", "223089"]);
        expect(selected[0]?.games).toBe(900);
        expect(selected[0]?.pickrate).toBeCloseTo(0.15, 4);
        expect(selected[0]?.rawWinrate).toBeCloseTo((600 * 0.6 + 300 * 0.66) / 900, 4);
        expect(selected[0]?.badge).toBe("popular");
        // Prior MUST be core weighted mean (~0.63), NOT fallbackBaseWinrate (0.50)
        expect(selected[0]!.priorWinrate).toBeGreaterThan(0.6);
        // Strictly descending by pickrate
        expect(selected[0]!.pickrate).toBeGreaterThan(selected[1]!.pickrate);
        expect(selected[1]!.pickrate).toBeGreaterThan(selected[2]!.pickrate);
        // Natural Best WR at index 2!
        expect(selected[1]?.badge).toBe("rank");
        expect(selected[2]?.badge).toBe("best_wr");
        expect(selected[2]?.itemIds).toEqual(["226655", "224645"]);
        const expectedBestWr = computeBayesianWinrate(
            0.72,
            280,
            selected[0]!.priorWinrate,
            ARENA_CORE_PRIOR_WEIGHT,
        );
        expect(selected[2]?.winrate).toBeCloseTo(expectedBestWr, 4);
    });

    test("filters generic Prismatic Item and Anvil/Voucher placeholders from Situational Items and Boots", () => {
        const meta: ArenaStaticData["items"] = {
            "220000": { name: "Stat Bonus", icon: "220000.png", goldTotal: 750 },
            "220007": { name: "Prismatic Item", icon: "220007.png", goldTotal: 4000 },
            "999001": { name: "Prismatic Item", icon: "999001.png", goldTotal: 4000 },
            "999002": { name: "Gold Stat Anvil Voucher", icon: "999002.png", goldTotal: 0 },
            "223006": { name: "Berserker's Greaves", icon: "223006.png", goldTotal: 500 },
            "223031": { name: "Infinity Edge", icon: "223031.png", goldTotal: 2500 },
        };
        const sit = evaluateArenaSituationalItems({
            situational: [
                { itemId: "220007", games: 1500, pickrate: 0.189, winrate: 0.65 },
                { itemId: "999001", games: 1200, pickrate: 0.15, winrate: 0.64 },
                { itemId: "220000", games: 900, pickrate: 0.12, winrate: 0.6 },
                { itemId: "999002", games: 500, pickrate: 0.08, winrate: 0.62 },
                { itemId: "223031", games: 800, pickrate: 0.11, winrate: 0.63 },
            ],
            itemMeta: meta,
        });
        expect(sit.map((i) => i.itemId)).toEqual(["223031"]);

        const boots = evaluateArenaBoots({
            boots: [
                { itemId: "220007", games: 500, pickrate: 0.1, winrate: 0.6 },
                { itemId: "223006", games: 2000, pickrate: 0.4, winrate: 0.57 },
            ],
            itemMeta: meta,
        });
        expect(boots.map((b) => b.itemId)).toEqual(["223006"]);
    });

    test("sorts Arena situational items strictly descending by pickrate (WR as tie-breaker)", () => {
        const meta: ArenaStaticData["items"] = {
            "223031": { name: "Infinity Edge", icon: "223031.png", goldTotal: 2500 },
            "223036": { name: "Lord Dominik's Regards", icon: "223036.png", goldTotal: 2500 },
            "223072": { name: "Bloodthirster", icon: "223072.png", goldTotal: 2500 },
            "223026": { name: "Guardian Angel", icon: "223026.png", goldTotal: 2500 },
        };
        const sorted = evaluateArenaSituationalItems({
            situational: [
                // Highest WR, lowest PR -> MUST sort last!
                { itemId: "223026", games: 300, pickrate: 0.04, winrate: 0.72 },
                // Highest PR, lower WR -> MUST sort first!
                { itemId: "223031", games: 2500, pickrate: 0.3, winrate: 0.59 },
                // Tied PR (0.15) -> higher adjusted WR wins tie-break
                { itemId: "223036", games: 1200, pickrate: 0.15, winrate: 0.61 },
                { itemId: "223072", games: 1200, pickrate: 0.15, winrate: 0.66 },
            ],
            itemMeta: meta,
            maxItems: 6,
        });
        expect(sorted.map((i) => i.itemId)).toEqual([
            "223031",
            "223072",
            "223036",
            "223026",
        ]);
    });

    test("filters prismatic items with shrinkage and blends 30D builds below 2500 patch games", () => {
        const prismatics = [
            { itemId: "446671", games: 3000, pickrate: 0.18, winrate: 0.62 },
            { itemId: "443069", games: 2800, pickrate: 0.17, winrate: 0.64 },
            { itemId: "449999", games: 10, pickrate: 0.001, winrate: 0.95 },
        ];
        const defaultPris = filterArenaPrismatics({
            prismatics,
            itemMeta: {
                "446671": { name: "Galeforce", icon: "446671.png", goldTotal: 2750 },
                "443069": { name: "Hamstringer", icon: "443069.png", goldTotal: 2750 },
                "449999": { name: "Fluke Blade", icon: "449999.png", goldTotal: 2750 },
            },
            baseWinrate: 0.56,
        });
        expect(defaultPris.map((p) => p.itemId)).toEqual(["443069", "446671"]);

        const searchedPris = filterArenaPrismatics({
            prismatics,
            itemMeta: {
                "446671": { name: "Galeforce", icon: "446671.png", goldTotal: 2750 },
                "443069": { name: "Hamstringer", icon: "443069.png", goldTotal: 2750 },
                "449999": { name: "Fluke Blade", icon: "449999.png", goldTotal: 2750 },
            },
            baseWinrate: 0.56,
            query: "fluke",
        });
        expect(searchedPris[0]?.itemId).toBe("449999");
        expect(searchedPris[0]?.isLowSample).toBe(true);
        expect(searchedPris[0]?.winrate).toBeLessThan(0.6);

        // Current patch has 1000 games (< 2500) -> sample-weighted 30D Blend!
        const blended = resolveArenaBuild(
            {
                "86": {
                    currentPatch: {
                        games: 1000,
                        augments: [
                            { id: 6, games: 100, pickrate: 0.1, winrate: 0.7, slots: [25, 25, 25, 25] },
                        ],
                        prismatics: [{ itemId: "446671", games: 200, pickrate: 0.2, winrate: 0.6 }],
                        starters: [],
                        boots: [],
                        coreBuilds: [],
                        situational: [],
                    },
                    thirtyDays: {
                        games: 9000,
                        augments: [
                            { id: 6, games: 900, pickrate: 0.1, winrate: 0.6, slots: [225, 225, 225, 225] },
                        ],
                        prismatics: [{ itemId: "446671", games: 1800, pickrate: 0.2, winrate: 0.55 }],
                        starters: [],
                        boots: [],
                        coreBuilds: [],
                        situational: [],
                    },
                },
            },
            "86",
        );
        expect(blended?.used30DayData).toBe(true);
        expect(blended?.source).toBe("blend");
        expect(blended?.currentPatchGames).toBe(1000);
        expect(blended?.thirtyDayGames).toBe(9000);
        expect(blended?.snapshot.augments[0]?.winrate).toBeCloseTo(
            (100 * 0.7 + 900 * 0.6) / 1000,
            4,
        );

        // Current patch >= 2500 games -> stays strictly current-patch
        const currentOnly = resolveArenaBuild(
            {
                "86": {
                    currentPatch: {
                        games: 3000,
                        augments: [
                            { id: 6, games: 300, pickrate: 0.1, winrate: 0.66, slots: [75, 75, 75, 75] },
                        ],
                        prismatics: [],
                        starters: [],
                        boots: [],
                        coreBuilds: [],
                        situational: [],
                    },
                    thirtyDays: {
                        games: 20000,
                        augments: [],
                        prismatics: [],
                        starters: [],
                        boots: [],
                        coreBuilds: [],
                        situational: [],
                    },
                },
            },
            "86",
        );
        expect(currentOnly?.source).toBe("current-patch");
        expect(currentOnly?.used30DayData).toBe(false);

        // No currentPatch games -> pure 30D fallback
        const fallbackOnly = resolveArenaBuild(
            {
                "86": {
                    currentPatch: {
                        games: 0,
                        augments: [],
                        prismatics: [],
                        starters: [],
                        boots: [],
                        coreBuilds: [],
                        situational: [],
                    },
                    thirtyDays: {
                        games: 10000,
                        augments: [],
                        prismatics,
                        starters: [],
                        boots: [],
                        coreBuilds: [],
                        situational: [],
                    },
                },
            },
            "86",
        );
        expect(fallbackOnly?.source).toBe("30-days");
        expect(fallbackOnly?.used30DayData).toBe(true);
    });

    test("never leaks enemies from mixed 18-player Arena ORDER/CHAOS live payloads", () => {
        const ds = makeArenaDataset();
        const players = [
            { riotId: "Self#EUW", championName: "Garen", rawChampionName: "game_character_displayname_Garen", team: "ORDER" as const, position: "", level: 10, itemIds: [], kills: 0, assists: 0, creepScore: 0 },
            { riotId: "Mate1#EUW", championName: "Sett", rawChampionName: "game_character_displayname_Sett", team: "ORDER" as const, position: "", level: 10, itemIds: [], kills: 0, assists: 0, creepScore: 0 },
            { riotId: "Enemy1#EUW", championName: "Ahri", rawChampionName: "game_character_displayname_Ahri", team: "ORDER" as const, position: "", level: 10, itemIds: [], kills: 0, assists: 0, creepScore: 0 },
            { riotId: "Mate2#EUW", championName: "Ahri", rawChampionName: "game_character_displayname_Ahri", team: "CHAOS" as const, position: "", level: 10, itemIds: [], kills: 0, assists: 0, creepScore: 0 },
        ];

        const unverifiedSnap: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 100,
            gameMode: "CHERRY",
            mapNumber: 30,
            detectedMode: "arena",
            activePlayerTeam: "ORDER", // intentionally poisoned!
            activePlayerRiotId: "Self#EUW",
            players,
            events: [],
            arenaTrioVerified: false,
            arenaVerifiedAllyRiotIds: ["Self#EUW"],
        };

        // Unverified -> MUST return local player ONLY (never Enemy1 or Mate1 from ORDER!)
        const solo = resolveArenaVerifiedTeammateKeys({
            snapshot: unverifiedSnap,
            championData: ds.championData,
        });
        expect(solo.championKeys).toEqual(["86"]);
        expect(solo.verified).toBe(false);

        // Verified -> exact 3 riot IDs matched cleanly even across ORDER & CHAOS
        const verifiedSnap: LiveGameSnapshot = {
            ...unverifiedSnap,
            activePlayerTeam: null,
            arenaTrioVerified: true,
            arenaVerifiedAllyRiotIds: ["Self#EUW", "Mate1#EUW", "Mate2#EUW"],
        };
        const trio = resolveArenaVerifiedTeammateKeys({
            snapshot: verifiedSnap,
            championData: ds.championData,
        });
        expect(trio.verified).toBe(true);
        expect(trio.championKeys).toEqual(["86", "875", "103"]);
    });

    test("extracts and formats valid Arena EOG placements (1st..6th)", () => {
        expect(formatArenaPlacementOrdinal(1)).toBe("1st");
        expect(formatArenaPlacementOrdinal(2)).toBe("2nd");
        expect(formatArenaPlacementOrdinal(3)).toBe("3rd");
        expect(formatArenaPlacementOrdinal(6)).toBe("6th");
        expect(formatArenaPlacementOrdinal(undefined)).toBe("—");

        expect(
            extractArenaEogPlacement({
                gameId: 10,
                localPlayer: { subteamPlacement: 3 },
            }),
        ).toBe(3);
        expect(
            extractArenaEogPlacement({
                gameId: 11,
                localPlayer: { subteamPlacement: 7 },
            }),
        ).toBeUndefined();
    });

    test("extracts and deduplicates up to 18 Arena bans without truncating to 5", () => {
        const myTeamBans = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        const theirTeamBans = [8, 9, 10, 11, 12, 13, 14, 15, 0, -1];
        const actions = [
            [
                { type: "ban", completed: true, championId: 15 },
                { type: "ban", completed: true, championId: 16 },
                { type: "ban", completed: true, championId: 17 },
                { type: "ban", completed: true, championId: 18 },
                { type: "ban", completed: true, championId: 19 }, // >18 cap
                { type: "ban", completed: false, championId: 99 }, // incomplete ignored
                { type: "pick", completed: true, championId: 100 }, // pick ignored
            ],
        ];
        const bans = extractArenaAllBans({
            bans: { myTeamBans, theirTeamBans },
            actions,
        });
        expect(bans).toHaveLength(18);
        expect(bans).toEqual([
            "1",
            "2",
            "3",
            "4",
            "5",
            "6",
            "7",
            "8",
            "9",
            "10",
            "11",
            "12",
            "13",
            "14",
            "15",
            "16",
            "17",
            "18",
        ]);
    });

    test("filters all 18 Arena bans and applies unownedPlacement in suggestions", () => {
        const entries = listSortedArenaChampions(makeArenaDataset());
        // Build a synthetic 20-champ list for ban testing
        const many = Array.from({ length: 20 }, (_, i) => ({
            ...entries[0]!,
            championKey: String(i + 1),
            name: `Champ${i + 1}`,
        }));
        const eighteenBans = new Set(
            Array.from({ length: 18 }, (_, i) => String(i + 1)),
        );
        const afterBans = filterAndOrderArenaSuggestions({
            entries: many,
            bannedKeys: eighteenBans,
            ownedChampions: new Set(),
            unownedPlacement: "hidden",
        });
        expect(afterBans.map((e) => e.championKey)).toEqual(["19", "20"]);

        const owned = new Set(["875"]); // Garen (86) unowned, Sett (875) owned
        const hidden = filterAndOrderArenaSuggestions({
            entries,
            ownedChampions: owned,
            unownedPlacement: "hidden",
        });
        expect(hidden.map((e) => e.championKey)).toEqual(["875"]);

        const bottom = filterAndOrderArenaSuggestions({
            entries,
            ownedChampions: owned,
            unownedPlacement: "bottom",
        });
        expect(bottom[0]?.championKey).toBe("875");
        expect(bottom[0]?.isUnowned).toBe(false);
        expect(bottom[bottom.length - 1]?.championKey).not.toBe("875");
        expect(bottom[bottom.length - 1]?.isUnowned).toBe(true);

        const inPlace = filterAndOrderArenaSuggestions({
            entries,
            ownedChampions: owned,
            unownedPlacement: "in-place",
        });
        expect(inPlace.map((e) => e.championKey)).toEqual(
            entries.map((e) => e.championKey),
        );
        expect(inPlace.find((e) => e.championKey === "86")?.isUnowned).toBe(
            true,
        );
    });

    test("resolves Arena hover, lock, and Bravery picks with strict priority", () => {
        const known = { "86": {}, "103": {}, "875": {} };

        // 1. Completed Bravery pick (-3) -> locked Bravery
        expect(
            resolveArenaSlotSelection({
                playerSel: { cellId: 1, championId: -3, championPickIntent: 0 },
                flatActions: [
                    {
                        actorCellId: 1,
                        championId: -3,
                        completed: true,
                        type: "pick",
                    },
                ],
                hasAnyPickActions: true,
                knownChampionData: known,
            }),
        ).toEqual({
            championKey: undefined,
            hovered: false,
            locked: true,
            isBravery: true,
        });

        // Completed unknown/zero championId -> locked Bravery
        expect(isArenaBraveryChampionId(0, { completed: true })).toBe(true);
        expect(
            isArenaBraveryChampionId(99999, {
                completed: true,
                knownChampionData: known,
            }),
        ).toBe(true);

        // 2. Active in-progress pick action beats championPickIntent
        expect(
            resolveArenaSlotSelection({
                playerSel: {
                    cellId: 2,
                    championId: 0,
                    championPickIntent: 86,
                },
                flatActions: [
                    {
                        actorCellId: 2,
                        championId: 103,
                        completed: false,
                        isInProgress: true,
                        type: "pick",
                    },
                ],
                hasAnyPickActions: true,
                knownChampionData: known,
            }),
        ).toEqual({
            championKey: "103",
            hovered: true,
            locked: false,
            isBravery: false,
        });

        // 3. championPickIntent hover when no pick action has championId yet
        expect(
            resolveArenaSlotSelection({
                playerSel: {
                    cellId: 3,
                    championId: 0,
                    championPickIntent: 875,
                },
                flatActions: [
                    {
                        actorCellId: 3,
                        championId: 0,
                        completed: false,
                        isInProgress: true,
                        type: "pick",
                    },
                ],
                hasAnyPickActions: true,
                knownChampionData: known,
            }),
        ).toEqual({
            championKey: "875",
            hovered: true,
            locked: false,
            isBravery: false,
        });

        // 3b. championPickIntent Bravery (-3) -> hovering Bravery
        expect(
            resolveArenaSlotSelection({
                playerSel: {
                    cellId: 4,
                    championId: 0,
                    championPickIntent: -3,
                },
                flatActions: [],
                hasAnyPickActions: false,
                knownChampionData: known,
            }),
        ).toEqual({
            championKey: undefined,
            hovered: true,
            locked: false,
            isBravery: true,
        });

        // 4. Direct championId fallback with no pick actions -> locked
        expect(
            resolveArenaSlotSelection({
                playerSel: {
                    cellId: 5,
                    championId: 86,
                    championPickIntent: 0,
                },
                flatActions: [],
                hasAnyPickActions: false,
                knownChampionData: known,
            }),
        ).toEqual({
            championKey: "86",
            hovered: false,
            locked: true,
            isBravery: false,
        });
    });

    test("neutrally ignores Bravery keys in Arena trio synergy and WR estimation", () => {
        const ds = makeArenaDataset();
        const withBravery = computeArenaTrioSynergyScore({
            candidateKey: "86",
            teammateKeys: ["875", "-3"],
            arenaDataset: ds,
        });
        const withOnlySett = computeArenaTrioSynergyScore({
            candidateKey: "86",
            teammateKeys: ["875"],
            arenaDataset: ds,
        });
        expect(Number.isFinite(withBravery.synergyScore)).toBe(true);
        expect(withBravery.synergyScore).toBeCloseTo(
            withOnlySett.synergyScore,
            6,
        );
        expect(withBravery.pairDetails).toHaveLength(1);

        const estWithBravery = estimateArenaTrioWinrate(
            ["86", "BRAVERY", "-3"],
            ds,
        );
        expect(Number.isFinite(estWithBravery.estimatedWinrate)).toBe(true);
        expect(estWithBravery.validChampions).toBe(1);
    });

    test("handles live Queue 1750 18-player myTeam dump (localCell 15 -> 15,16,17), ban-phase hover, and -1 skipped ban", () => {
        const myTeam = Array.from({ length: 18 }, (_, cellId) => ({
            cellId,
            team: 1,
            puuid: `p-${cellId}`,
            summonerId: 1000 + cellId,
            gameName: cellId >= 15 ? `Squad${cellId}` : `Enemy${cellId}`,
            tagLine: "EUW",
            championId: 0,
            championPickIntent: cellId === 16 ? 143 : 0,
        }));

        const trio = selectArenaLocalSubteam(myTeam, 15, {
            puuid: "p-15",
            summonerId: 1015,
        });
        expect(trio.map((p) => p.cellId)).toEqual([15, 16, 17]);

        // 16-player 8x2 Arena lobby preserves ascending cellId order (6 before 7)
        const duoLobby = myTeam.slice(0, 16);
        expect(selectArenaLocalSubteam(duoLobby, 7).map((p) => p.cellId)).toEqual(
            [6, 7],
        );

        // Unexpected lobby size (e.g. 6 players) -> fail-safe local only
        const weirdLobby = myTeam.slice(0, 6);
        expect(selectArenaLocalSubteam(weirdLobby, 4).map((p) => p.cellId)).toEqual(
            [4],
        );

        // Mate 16 hover during ban phase (intent 143 + inactive uncompleted pick action)
        const mate16Hover = resolveArenaSlotSelection({
            playerSel: myTeam[16]!,
            flatActions: [
                {
                    actorCellId: 16,
                    championId: 143,
                    completed: false,
                    isInProgress: false,
                    type: "pick",
                },
            ],
            hasAnyPickActions: true,
        });
        expect(mate16Hover).toEqual({
            championKey: "143",
            hovered: true,
            locked: false,
            isBravery: false,
        });

        // Uncompleted -1 pick action must NOT trigger Bravery or shadow championPickIntent
        expect(isArenaBraveryChampionId(-1, { completed: false })).toBe(false);
        expect(
            resolveArenaSlotSelection({
                playerSel: { cellId: 16, championId: 0, championPickIntent: 143 },
                flatActions: [
                    {
                        actorCellId: 16,
                        championId: -1,
                        completed: false,
                        isInProgress: false,
                        type: "pick",
                    },
                ],
                hasAnyPickActions: true,
            }),
        ).toEqual({
            championKey: "143",
            hovered: true,
            locked: false,
            isBravery: false,
        });

        // Skipped ban (-1) must never be counted
        expect(
            extractArenaAllBans({
                bans: { myTeamBans: [-1, 0, 103], theirTeamBans: [-1, 86] },
                actions: [
                    [
                        { type: "ban", completed: true, championId: -1 },
                        { type: "ban", completed: true, championId: 875 },
                    ],
                ],
            }),
        ).toEqual(["103", "86", "875"]);
    });

    test("computes per-mate synergy breakdown with Bayesian shrinkage toward delta 0", () => {
        const ds = makeArenaDataset();
        // Inject a 3-game +25% fluke pair on Garen (86) <-> Ahri (103)
        ds.championData["86"]!.synergies["103"] = [0.81, 0.25, 3];

        const oneMate = computeArenaTrioSynergyScore({
            candidateKey: "86",
            teammateKeys: ["875"],
            arenaDataset: ds,
        });
        expect(oneMate.pairDetails).toHaveLength(1);
        expect(oneMate.pairDetails[0]!.mateKey).toBe("875");
        expect(oneMate.pairDetails[0]!.pairWinrate).toBe(0.61);
        expect(oneMate.pairDetails[0]!.games).toBe(400);
        // 0.05 * (400 / 480) = 0.04167 -> strongly positive (>= 0.015)
        expect(oneMate.pairDetails[0]!.delta).toBeCloseTo(0.05 * (400 / 480), 4);
        expect(getArenaSynergyDeltaClass(oneMate.pairDetails[0]!.delta)).toBe(
            "text-emerald-400",
        );

        const twoMates = computeArenaTrioSynergyScore({
            candidateKey: "86",
            teammateKeys: ["875", "103"],
            arenaDataset: ds,
        });
        expect(twoMates.pairDetails).toHaveLength(2);
        const fluke = twoMates.pairDetails.find((d) => d.mateKey === "103")!;
        // 3 games -> 0.25 * (3 / 83) = 0.0090 -> damped into neutral (< 0.015)
        expect(fluke.delta).toBeLessThan(0.015);
        expect(getArenaSynergyDeltaClass(fluke.delta)).toBe("text-zinc-400");
        expect(getArenaSynergyDeltaClass(-0.02)).toBe("text-rose-400");
        expect(getArenaSynergyDeltaClass(null)).toBe("text-zinc-500");

        // Bravery mate neutrally ignored alongside a real mate
        const withBravery = computeArenaTrioSynergyScore({
            candidateKey: "86",
            teammateKeys: ["875", "-3"],
            arenaDataset: ds,
        });
        expect(withBravery.pairDetails).toHaveLength(1);
        expect(withBravery.pairDetails[0]!.mateKey).toBe("875");
    });

    test("preserves exact LCU cellId order for local player at index 0, 1, and 2", () => {
        const ds = makeArenaDataset();
        const make18PlayerLobby = (champByCell: Record<number, number>) =>
            Array.from({ length: 18 }, (_, cellId) => ({
                cellId,
                team: 1,
                puuid: `p-${cellId}`,
                summonerId: 1000 + cellId,
                championId: champByCell[cellId] ?? 0,
                championPickIntent: 0,
            }));

        const lobby = make18PlayerLobby({ 15: 875, 16: 86, 17: 103 });
        // Shuffled input order still sorts strictly ascending by cellId (15, 16, 17)
        const shuffled = [lobby[17]!, ...lobby.slice(0, 15), lobby[15]!, lobby[16]!];

        // Position 0 (cell 15)
        const pos0 = selectArenaLocalSubteam(shuffled, 15);
        expect(pos0.map((p) => p.cellId)).toEqual([15, 16, 17]);
        const localIdx0 = pos0.findIndex((p) => p.cellId === 15);
        expect(localIdx0).toBe(0);
        expect(
            pos0.filter((_, i) => i !== localIdx0).map((p) => String(p.championId)),
        ).toEqual(["86", "103"]);

        // Position 1 (middle, cell 16)
        const pos1 = selectArenaLocalSubteam(shuffled, 16);
        expect(pos1.map((p) => p.cellId)).toEqual([15, 16, 17]);
        const localIdx1 = pos1.findIndex((p) => p.cellId === 16);
        expect(localIdx1).toBe(1);
        const mates1 = pos1
            .filter((_, i) => i !== localIdx1)
            .map((p) => String(p.championId));
        expect(mates1).toEqual(["875", "103"]);
        const syn1 = computeArenaTrioSynergyScore({
            candidateKey: "86",
            teammateKeys: mates1,
            arenaDataset: ds,
        });
        expect(syn1.pairDetails.map((d) => d.mateKey)).toEqual(["875", "103"]);

        // Own lock-in & Bravery at index 1
        const braveryLobbyMid = make18PlayerLobby({ 15: 875, 16: -3, 17: 103 });
        const midSubteam = selectArenaLocalSubteam(braveryLobbyMid, 16);
        const midRes = resolveArenaSlotSelection({
            playerSel: midSubteam[1]!,
            flatActions: [
                {
                    actorCellId: 16,
                    championId: -3,
                    completed: true,
                    type: "pick",
                },
            ],
            hasAnyPickActions: true,
            knownChampionData: ds.championData,
        });
        expect(midRes.isBravery).toBe(true);
        expect(midRes.locked).toBe(true);

        // Position 2 (bottom, cell 17)
        const pos2 = selectArenaLocalSubteam(shuffled, 17);
        expect(pos2.map((p) => p.cellId)).toEqual([15, 16, 17]);
        const localIdx2 = pos2.findIndex((p) => p.cellId === 17);
        expect(localIdx2).toBe(2);
        const mates2 = pos2
            .filter((_, i) => i !== localIdx2)
            .map((p) => String(p.championId));
        expect(mates2).toEqual(["875", "86"]);

        // Own lock-in & Bravery at index 2
        const braveryLobbyBot = make18PlayerLobby({ 15: 875, 16: 86, 17: -3 });
        const botSubteam = selectArenaLocalSubteam(braveryLobbyBot, 17);
        const botRes = resolveArenaSlotSelection({
            playerSel: botSubteam[2]!,
            flatActions: [
                {
                    actorCellId: 17,
                    championId: -3,
                    completed: true,
                    type: "pick",
                },
            ],
            hasAnyPickActions: true,
            knownChampionData: ds.championData,
        });
        expect(botRes.isBravery).toBe(true);
        expect(botRes.locked).toBe(true);

        // In-game verified trio preserves exact cellId order when local sits at index 1 or 2
        const verifiedMid = resolveArenaVerifiedTeammateKeys({
            arenaTrio: {
                gameId: 17588,
                subteamId: null,
                localPlayerChampionId: 86,
                source: "champ_select_cell_group",
                verified: true,
                players: [
                    { puuid: "p-15", summonerId: 1015, riotId: "A#EUW", summonerName: "A", championId: 875, subteamId: null },
                    { puuid: "p-16", summonerId: 1016, riotId: "Me#EUW", summonerName: "Me", championId: 86, subteamId: null },
                    { puuid: "p-17", summonerId: 1017, riotId: "C#EUW", summonerName: "C", championId: 103, subteamId: null },
                ],
            },
            localChampionKey: "86",
        });
        expect(verifiedMid.verified).toBe(true);
        expect(verifiedMid.championKeys).toEqual(["875", "86", "103"]);
    });

    test("excludes locked and hovered teammate champions reactively while preserving own hover and re-including on clear/switch", () => {
        const base = makeArenaDataset();
        const ds: ArenaDataset = {
            ...base,
            championData: {
                ...base.championData,
                "804": {
                    id: "Yunara",
                    key: "804",
                    name: "Yunara",
                    games: 10000,
                    wins: 5700,
                    winrate: 0.57,
                    firstPlaceRate: 0.21,
                    placements: [0.21, 0.19, 0.17, 0.15, 0.15, 0.13],
                    avgPlacement: 3.15,
                    pickrate: 0.08,
                    banrate: 0.05,
                    tier: "S",
                    damageProfile: { physical: 1, magic: 0, true: 0 },
                    synergies: { "103": [0.62, 0.05, 300] },
                },
                "117": {
                    id: "Lulu",
                    key: "117",
                    name: "Lulu",
                    games: 12000,
                    wins: 6960,
                    winrate: 0.58,
                    firstPlaceRate: 0.22,
                    placements: [0.22, 0.19, 0.17, 0.15, 0.14, 0.13],
                    avgPlacement: 3.1,
                    pickrate: 0.09,
                    banrate: 0.04,
                    tier: "S",
                    damageProfile: { physical: 0, magic: 1, true: 0 },
                    synergies: { "804": [0.64, 0.06, 500] },
                },
                "99": {
                    id: "Lux",
                    key: "99",
                    name: "Lux",
                    games: 11000,
                    wins: 6160,
                    winrate: 0.56,
                    firstPlaceRate: 0.2,
                    placements: [0.2, 0.19, 0.17, 0.16, 0.15, 0.13],
                    avgPlacement: 3.2,
                    pickrate: 0.07,
                    banrate: 0.03,
                    tier: "A",
                    damageProfile: { physical: 0, magic: 1, true: 0 },
                    synergies: {},
                },
            },
        };

        const resolveMatesForSlot = (
            slots: readonly {
                cellId: number;
                championId: number;
                championPickIntent: number;
                completed?: boolean;
            }[],
            localSlotIndex: number,
        ) => {
            const flatActions = slots.map((s) => ({
                actorCellId: s.cellId,
                championId: s.completed ? s.championId : 0,
                completed: Boolean(s.completed),
                isInProgress: !s.completed,
                type: "pick",
            }));
            const resolved = slots.map((playerSel) =>
                resolveArenaSlotSelection({
                    playerSel,
                    flatActions,
                    hasAnyPickActions: true,
                    knownChampionData: ds.championData,
                }),
            );
            const excluded = new Set<string>();
            resolved.forEach((slot, idx) => {
                if (idx === localSlotIndex || slot.isBravery || !slot.championKey) {
                    return;
                }
                excluded.add(slot.championKey);
            });
            return { resolved, excluded };
        };

        const entries = listSortedArenaChampions(ds);

        // Initial state: Mate 0 locks Yunara (804), local player on slot 1 hovers Ahri (103), Mate 2 hovers Lulu (117)
        const initial = resolveMatesForSlot(
            [
                { cellId: 15, championId: 804, championPickIntent: 0, completed: true },
                { cellId: 16, championId: 0, championPickIntent: 103, completed: false },
                { cellId: 17, championId: 0, championPickIntent: 117, completed: false },
            ],
            1,
        );
        expect(initial.resolved[0]?.locked).toBe(true);
        expect(initial.resolved[1]?.championKey).toBe("103");
        expect(initial.resolved[2]?.hovered).toBe(true);

        const initialSuggestions = filterAndOrderArenaSuggestions({
            entries,
            excludedChampionKeys: initial.excluded,
            ownedChampions: new Set(),
            unownedPlacement: "in-place",
        }).map((e) => e.championKey);

        expect(initialSuggestions).not.toContain("804"); // locked mate excluded
        expect(initialSuggestions).not.toContain("117"); // hovered mate excluded
        expect(initialSuggestions).toContain("103"); // own hover stays visible
        expect(initialSuggestions).toContain("99");

        // Self-synergy guard: candidate identical to mateKey is never included in pairDetails
        const selfGuard = computeArenaTrioSynergyScore({
            candidateKey: "804",
            teammateKeys: ["804", "117"],
            arenaDataset: ds,
        });
        expect(selfGuard.pairDetails.map((d) => d.mateKey)).toEqual(["117"]);

        // Mate 2 clears hover (championPickIntent = 0, no active pick) -> Lulu (117) immediately reappears
        const cleared = resolveMatesForSlot(
            [
                { cellId: 15, championId: 804, championPickIntent: 0, completed: true },
                { cellId: 16, championId: 0, championPickIntent: 103, completed: false },
                { cellId: 17, championId: 0, championPickIntent: 0, completed: false },
            ],
            1,
        );
        expect(cleared.resolved[2]?.championKey).toBeUndefined();
        const afterClear = filterAndOrderArenaSuggestions({
            entries,
            excludedChampionKeys: cleared.excluded,
            ownedChampions: new Set(),
            unownedPlacement: "in-place",
        }).map((e) => e.championKey);
        expect(afterClear).not.toContain("804");
        expect(afterClear).toContain("117"); // re-included reactively!
        expect(afterClear).toContain("103");

        // Mate 2 switches hover from Lulu (117) to Lux (99) -> Lulu visible, Lux excluded
        const switched = resolveMatesForSlot(
            [
                { cellId: 15, championId: 804, championPickIntent: 0, completed: true },
                { cellId: 16, championId: 0, championPickIntent: 103, completed: false },
                { cellId: 17, championId: 0, championPickIntent: 99, completed: false },
            ],
            1,
        );
        const afterSwitch = filterAndOrderArenaSuggestions({
            entries,
            excludedChampionKeys: switched.excluded,
            ownedChampions: new Set(),
            unownedPlacement: "in-place",
        }).map((e) => e.championKey);
        expect(afterSwitch).not.toContain("804");
        expect(afterSwitch).not.toContain("99");
        expect(afterSwitch).toContain("117");
        expect(afterSwitch).toContain("103");
    });

    test("extracts manual Arena draft synergy mates as index !== activeSlotIndex for slots 0, 1, and 2", () => {
        const slots = [
            { championKey: "86", isBravery: false }, // Pick 1
            { championKey: "875", isBravery: false }, // Pick 2
            { championKey: "103", isBravery: false }, // Pick 3
        ];

        // Picking slot 0 -> mates are slots 1 & 2
        expect(
            extractArenaTeammateKeysForSlot({ slots, activeSlotIndex: 0 }),
        ).toEqual(["875", "103"]);
        // Picking slot 1 -> mates are slots 0 & 2
        expect(
            extractArenaTeammateKeysForSlot({ slots, activeSlotIndex: 1 }),
        ).toEqual(["86", "103"]);
        // Picking slot 2 -> mates are slots 0 & 1
        expect(
            extractArenaTeammateKeysForSlot({ slots, activeSlotIndex: 2 }),
        ).toEqual(["86", "875"]);

        // Filling slots 2 & 3 first while slot 1 (index 0) is empty
        const partialSlots = [
            { championKey: undefined, isBravery: false },
            { championKey: "875", isBravery: false },
            { championKey: "103", isBravery: false },
        ];
        expect(
            extractArenaTeammateKeysForSlot({
                slots: partialSlots,
                activeSlotIndex: 0,
            }),
        ).toEqual(["875", "103"]);
    });
});
