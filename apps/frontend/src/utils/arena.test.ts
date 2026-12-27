/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { LiveGameSnapshot } from "../api/live-api";
import type { ArenaDataset, ArenaStaticData } from "../types/Arena";
import {
    computeArenaTrioSynergyScore,
    estimateArenaTrioWinrate,
    extractArenaEogPlacement,
    filterAndSortArenaAugments,
    filterArenaPrismatics,
    formatArenaPlacementOrdinal,
    listSortedArenaChampions,
    resolveArenaBuild,
    resolveArenaVerifiedTeammateKeys,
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
    });

    test("filters and sorts Arena augments strictly excluding id === 0", () => {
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
            { id: 41, games: 3, pickrate: 0.001, winrate: 0.99, slots: [3, 0, 0, 0] as [number, number, number, number] },
        ];

        const all = filterAndSortArenaAugments({
            augments: augs,
            augmentMeta: meta,
            baseWinrate: 0.56,
        });
        expect(all.some((a) => a.id === 0)).toBe(false);
        expect(all[0]?.id).toBe(6); // qualified >= 15 games beats 3-game 99% fluke
        expect(all[0]?.delta).toBeCloseTo(0.06, 4);
        expect(all[all.length - 1]?.id).toBe(41);

        const prismaticOnly = filterAndSortArenaAugments({
            augments: augs,
            augmentMeta: meta,
            baseWinrate: 0.56,
            rarity: "prismatic",
        });
        expect(prismaticOnly.map((a) => a.id)).toEqual([6, 41]);

        const descMatch = filterAndSortArenaAugments({
            augments: augs,
            augmentMeta: meta,
            baseWinrate: 0.56,
            query: "crit",
        });
        // Name match ("Crit Waltz") beats description-only match ("Warmup Routine")
        expect(descMatch.map((a) => a.id)).toEqual([41, 93]);
    });

    test("filters prismatic items cleanly by query and stabilizes builds with 30D fallback", () => {
        const prismatics = [
            { itemId: "446671", games: 3000, pickrate: 0.18, winrate: 0.62 },
            { itemId: "443069", games: 2800, pickrate: 0.17, winrate: 0.64 },
        ];
        const filtered = filterArenaPrismatics({
            prismatics,
            itemMeta: {
                "446671": { name: "Galeforce", icon: "446671.png", goldTotal: 2750 },
                "443069": { name: "Hamstringer", icon: "443069.png", goldTotal: 2750 },
            },
            query: "ham",
        });
        expect(filtered.map((p) => p.itemId)).toEqual(["443069"]);

        const resolved = resolveArenaBuild(
            {
                "86": {
                    currentPatch: {
                        games: 50, // < 150
                        augments: [],
                        prismatics: [],
                        starters: [],
                        boots: [],
                        coreBuilds: [],
                        situational: [],
                    },
                    thirtyDays: {
                        games: 10000,
                        augments: [
                            { id: 6, games: 500, pickrate: 0.05, winrate: 0.6, slots: [100, 100, 150, 150] },
                        ],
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
        expect(resolved?.used30DayData).toBe(true);
        expect(resolved?.source).toBe("30-days");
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
