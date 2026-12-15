/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { RoleBuildSnapshot } from "@draftgap/core/src/builds";
import type { AramChampionStats, AramDataset } from "../types/Aram";
import {
    ARAM_MAX_BALANCE_BONUS,
    computeAramTeamDamageBalance,
    listSortedAramChampions,
    rankAramBenchChampions,
    resolveAramBuild,
    resolveAramChampionStats,
} from "./aramBench";

function makeAramChamp(
    overrides: Partial<AramChampionStats> & {
        key: string;
        id: string;
        name: string;
    },
): AramChampionStats {
    return {
        games: 1000,
        wins: 500,
        winrate: 0.5,
        pickrate: 0.05,
        damageProfile: { physical: 10000, magic: 10000, true: 1000 },
        ...overrides,
    };
}

function makeSnapshot(games: number, coreCount = 2): RoleBuildSnapshot {
    return {
        games,
        starters: [{ itemIds: ["3112"], games, pickrate: 0.8, winrate: 0.52 }],
        boots: [],
        coreBuilds: Array.from({ length: coreCount }, (_, i) => ({
            label: i === 0 ? ("MOST_POPULAR" as const) : ("ALT_STYLE" as const),
            itemIds: ["3003", "3089", "3157"],
            games,
            pickrate: 0.2,
            winrate: 0.53,
        })),
        situational: [],
        runePages: [],
        summoners: [],
    };
}

describe("aramBench", () => {
    test("weights team damage balance using raw damageProfile values so carries outweigh low-damage tanks", () => {
        const dataset: AramDataset = {
            version: "16.24.1",
            date: "2026-12-15T00:00:00Z",
            mode: "aram",
            championData: {
                // High-damage AP Carry (~32k magic total)
                "99": makeAramChamp({
                    key: "99",
                    id: "Lux",
                    name: "Lux",
                    damageProfile: { physical: 1000, magic: 30000, true: 1000 },
                }),
                // Low-damage AD/Tank support (~6k physical total)
                "201": makeAramChamp({
                    key: "201",
                    id: "Braum",
                    name: "Braum",
                    damageProfile: { physical: 5000, magic: 1000, true: 0 },
                }),
            },
        };

        // Raw totals: physical=6000, magic=31000, true=1000 => sum=38000 => ~81.6% magic!
        // (Had they been unweighted unit averages, physical would be ~43% and magic ~55%!)
        const balance = computeAramTeamDamageBalance(["99", "201"], dataset);
        expect(balance.validChampions).toBe(2);
        expect(balance.totalPhysical).toBe(6000);
        expect(balance.totalMagic).toBe(31000);
        expect(balance.magicPct).toBeCloseTo(31000 / 38000, 4);
        expect(balance.neededType).toBe("physical");
        expect(balance.skewLabel).toBe("Heavy AP · Needs AD");
    });

    test("recommends +AP on AD-skewed teams, +AD on AP-skewed teams, and no badges on balanced teams", () => {
        const dataset: AramDataset = {
            version: "16.24.1",
            date: "2026-12-15T00:00:00Z",
            mode: "aram",
            championData: {
                // Heavy AD teammates
                "222": makeAramChamp({
                    key: "222",
                    id: "Jinx",
                    name: "Jinx",
                    winrate: 0.54,
                    damageProfile: { physical: 26000, magic: 2000, true: 1000 },
                }),
                "51": makeAramChamp({
                    key: "51",
                    id: "Caitlyn",
                    name: "Caitlyn",
                    winrate: 0.52,
                    damageProfile: { physical: 25000, magic: 1000, true: 500 },
                }),
                "236": makeAramChamp({
                    key: "236",
                    id: "Lucian",
                    name: "Lucian",
                    winrate: 0.51,
                    damageProfile: { physical: 22000, magic: 3000, true: 500 },
                }),
                // AP bench pick
                "103": makeAramChamp({
                    key: "103",
                    id: "Ahri",
                    name: "Ahri",
                    winrate: 0.52,
                    damageProfile: { physical: 1500, magic: 20000, true: 4000 },
                }),
                // Mixed bench pick (<55% magic)
                "81": makeAramChamp({
                    key: "81",
                    id: "Ezreal",
                    name: "Ezreal",
                    winrate: 0.5,
                    damageProfile: { physical: 14000, magic: 12000, true: 500 },
                }),
                // Low-sample or AD bench pick
                "15": makeAramChamp({
                    key: "15",
                    id: "Sivir",
                    name: "Sivir",
                    winrate: 0.53,
                    damageProfile: { physical: 24000, magic: 1000, true: 200 },
                }),
            },
        };

        const adHeavy = rankAramBenchChampions({
            benchChampions: [
                { championId: 103, isPriority: true },
                { championId: 81, isPriority: false },
                { championId: 15, isPriority: false },
            ],
            allyChampKeys: ["222", "51", "236"],
            aramDataset: dataset,
        });

        expect(adHeavy.teamBalance.neededType).toBe("magic");
        const ahri = adHeavy.entries.find((e) => e.championKey === "103")!;
        const ezreal = adHeavy.entries.find((e) => e.championKey === "81")!;
        const sivir = adHeavy.entries.find((e) => e.championKey === "15")!;
        expect(ahri.balanceBadge).toBe("+AP");
        expect(ezreal.balanceBadge).toBeNull();
        expect(sivir.balanceBadge).toBeNull();

        // Balanced team: 1 heavy AD + 1 heavy AP -> no skew, no badges
        const balanced = rankAramBenchChampions({
            benchChampions: [
                { championId: 103, isPriority: false },
                { championId: 15, isPriority: false },
            ],
            allyChampKeys: ["222", "103"],
            aramDataset: dataset,
        });
        expect(balanced.teamBalance.neededType).toBeNull();
        expect(balanced.entries.every((e) => e.balanceBadge === null)).toBe(
            true,
        );
        expect(balanced.entries.every((e) => e.balanceBonus === 0)).toBe(true);
    });

    test("caps balance bonus so a 43% WR fitting champion never outranks a 56% WR carry, while close WR picks flip appropriately", () => {
        const dataset: AramDataset = {
            version: "16.24.1",
            date: "2026-12-15T00:00:00Z",
            mode: "aram",
            championData: {
                "222": makeAramChamp({
                    key: "222",
                    id: "Jinx",
                    name: "Jinx",
                    winrate: 0.55,
                    damageProfile: { physical: 28000, magic: 1000, true: 500 },
                }),
                "51": makeAramChamp({
                    key: "51",
                    id: "Caitlyn",
                    name: "Caitlyn",
                    winrate: 0.56,
                    damageProfile: { physical: 26000, magic: 1000, true: 500 },
                }),
                // 43% WR AP champion (gets +AP bonus, still loses clearly to 56% WR Caitlyn)
                "13": makeAramChamp({
                    key: "13",
                    id: "Ryze",
                    name: "Ryze",
                    winrate: 0.43,
                    damageProfile: { physical: 500, magic: 22000, true: 200 },
                }),
                // 52.2% WR AP champion (gets capped bonus -> beats 53.0% AD pick, preserves raw winrate)
                "99": makeAramChamp({
                    key: "99",
                    id: "Lux",
                    name: "Lux",
                    winrate: 0.522,
                    damageProfile: { physical: 800, magic: 25000, true: 500 },
                }),
                // 53.0% WR AD champion (no bonus on AD-skewed team)
                "15": makeAramChamp({
                    key: "15",
                    id: "Sivir",
                    name: "Sivir",
                    winrate: 0.53,
                    damageProfile: { physical: 24000, magic: 500, true: 200 },
                }),
            },
        };

        const ranked = rankAramBenchChampions({
            benchChampions: [
                { championId: 13, isPriority: false },
                { championId: 51, isPriority: false },
                { championId: 15, isPriority: false },
                { championId: 99, isPriority: true },
            ],
            allyChampKeys: ["222"],
            aramDataset: dataset,
        });

        expect(ranked.entries.map((e) => e.championKey)).toEqual([
            "51", // 56.0% WR carry stays #1
            "99", // 52.2% + ~1.7% bonus beats 53.0% Sivir
            "15", // 53.0% AD
            "13", // 43.0% + <=2.0% bonus stays last!
        ]);

        const ryze = ranked.entries.find((e) => e.championKey === "13")!;
        expect(ryze.balanceBadge).toBe("+AP");
        expect(ryze.balanceBonus).toBeLessThanOrEqual(ARAM_MAX_BALANCE_BONUS);
        expect(ryze.winrate).toBe(0.43);

        const lux = ranked.entries.find((e) => e.championKey === "99")!;
        expect(lux.winrate).toBe(0.522);
    });

    test("falls back to 30-day ARAM dataset when champion is missing or below 150 games", () => {
        const currentPatch: AramDataset = {
            version: "16.24.1",
            date: "2026-12-15T00:00:00Z",
            mode: "aram",
            championData: {
                // Low sample (< 150 games) -> should fall back to 30D
                "136": makeAramChamp({
                    key: "136",
                    id: "AurelionSol",
                    name: "Aurelion Sol",
                    games: 90,
                    winrate: 0.44,
                    damageProfile: { physical: 500, magic: 20000, true: 500 },
                }),
                // Enough sample (>= 150 games) -> stays on current patch
                "222": makeAramChamp({
                    key: "222",
                    id: "Jinx",
                    name: "Jinx",
                    games: 400,
                    winrate: 0.54,
                }),
            },
        };

        const thirtyDays: AramDataset = {
            version: "30 days",
            date: "2026-12-15T00:00:00Z",
            mode: "aram",
            championData: {
                "136": makeAramChamp({
                    key: "136",
                    id: "AurelionSol",
                    name: "Aurelion Sol",
                    games: 1800,
                    winrate: 0.535,
                    tier: "S",
                    damageProfile: { physical: 600, magic: 26000, true: 800 },
                }),
                // Completely missing on current patch -> falls back to 30D
                "202": makeAramChamp({
                    key: "202",
                    id: "Jhin",
                    name: "Jhin",
                    games: 1500,
                    winrate: 0.525,
                }),
            },
        };

        const asol = resolveAramChampionStats("136", currentPatch, thirtyDays)!;
        expect(asol.used30DayData).toBe(true);
        expect(asol.stats.winrate).toBe(0.535);
        expect(asol.stats.games).toBe(1800);

        const jinx = resolveAramChampionStats("222", currentPatch, thirtyDays)!;
        expect(jinx.used30DayData).toBe(false);
        expect(jinx.stats.winrate).toBe(0.54);

        const jhin = resolveAramChampionStats("202", currentPatch, thirtyDays)!;
        expect(jhin.used30DayData).toBe(true);
        expect(jhin.stats.winrate).toBe(0.525);

        const list = listSortedAramChampions(currentPatch, thirtyDays);
        expect(list.map((c) => c.championKey)).toEqual(["222", "136", "202"]);
    });

    test("resolveAramBuild prefers high-sample currentPatch and stabilizes low-sample to thirtyDays", () => {
        const lowPatchHigh30 = {
            currentPatch: makeSnapshot(320, 2),
            thirtyDays: makeSnapshot(4500, 3),
        };
        const highPatch = {
            currentPatch: makeSnapshot(2400, 3),
            thirtyDays: makeSnapshot(8000, 3),
        };

        const builds = {
            "99": lowPatchHigh30,
            "222": highPatch,
        };

        const resLow = resolveAramBuild(builds, "99")!;
        expect(resLow.role).toBe("aram");
        expect(resLow.used30DayData).toBe(true);
        expect(resLow.snapshot.games).toBe(4500);

        const resHigh = resolveAramBuild(builds, "222")!;
        expect(resHigh.used30DayData).toBe(false);
        expect(resHigh.snapshot.games).toBe(2400);
    });
});
