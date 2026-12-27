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
    extractArenaEogPlacement,
    filterAndSortArenaAugments,
    filterArenaPrismatics,
    formatArenaPlacementOrdinal,
    isArenaAnvilItemId,
    listSortedArenaChampions,
    resolveArenaBuild,
    resolveArenaVerifiedTeammateKeys,
    selectArenaCoreBuilds,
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

    test("caps Core Build Paths to at most 1 Anvil build and shrinks against core weighted mean", () => {
        const itemMeta: ArenaStaticData["items"] = {
            "220002": { name: "Legendary Marksman Item", icon: "220002.png", goldTotal: 2000 },
            "220004": { name: "Legendary Mage Item", icon: "220004.png", goldTotal: 2000 },
            "223020": { name: "Sorcerer's Shoes", icon: "223020.png", goldTotal: 500 },
            "223089": { name: "Rabadon's Deathcap", icon: "223089.png", goldTotal: 2500 },
            "226655": { name: "Luden's Companion", icon: "226655.png", goldTotal: 2500 },
            "224645": { name: "Shadowflame", icon: "224645.png", goldTotal: 2500 },
            "223157": { name: "Zhonya's Hourglass", icon: "223157.png", goldTotal: 2500 },
        };

        expect(isArenaAnvilItemId("220002", itemMeta)).toBe(true);
        expect(isArenaAnvilItemId("220004", itemMeta)).toBe(true);
        expect(isArenaAnvilItemId("223089", itemMeta)).toBe(false);

        const coreBuilds = [
            { label: "MOST_POPULAR" as const, itemIds: ["223020", "220004", "220002"] as [string, string, string], games: 1200, pickrate: 0.25, winrate: 0.62 },
            { label: "ALT_POPULAR" as const, itemIds: ["223020", "220004", "223089"] as [string, string, string], games: 900, pickrate: 0.18, winrate: 0.64 },
            { label: "ALT_STYLE" as const, itemIds: ["223020", "226655", "223089"] as [string, string, string], games: 800, pickrate: 0.16, winrate: 0.63 },
            { label: "HIGHEST_WR" as const, itemIds: ["223020", "226655", "224645"] as [string, string, string], games: 400, pickrate: 0.08, winrate: 0.69 },
            { label: "HIGHEST_WR" as const, itemIds: ["223020", "223157", "223089"] as [string, string, string], games: 12, pickrate: 0.002, winrate: 0.92 },
        ];

        const selected = selectArenaCoreBuilds({
            coreBuilds,
            itemMeta,
            fallbackBaseWinrate: 0.5, // intentionally lower than core mean (~0.63)
            maxBuilds: 5,
            maxAnvilBuilds: 1,
        });

        const anvilCount = selected.filter((c) => c.hasAnvil).length;
        expect(anvilCount).toBe(1);
        expect(selected.length).toBe(4); // 2nd anvil path dropped!
        // Prior MUST be core weighted mean (~0.63), NOT fallbackBaseWinrate (0.50)
        expect(selected[0]!.priorWinrate).toBeGreaterThan(0.6);
        expect(selected[0]!.badge).toBe("popular");
        // High-sample 0.69 build gets Best WR (shrunk properly), NEVER the 12-game 0.92 fluke
        const bestWrBuild = selected.find((c) => c.badge === "best_wr");
        expect(bestWrBuild?.itemIds).toEqual(["223020", "226655", "224645"]);
        const expectedBestWr = computeBayesianWinrate(
            0.69,
            400,
            selected[0]!.priorWinrate,
            ARENA_CORE_PRIOR_WEIGHT,
        );
        expect(bestWrBuild?.winrate).toBeCloseTo(expectedBestWr, 4);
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
});
