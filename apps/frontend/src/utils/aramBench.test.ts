/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { RoleBuildSnapshot } from "@shakedown/core/src/builds";
import type { AramChampionStats, AramDataset } from "../types/Aram";
import {
    ARAM_MAX_SKEW_PENALTY,
    computeAramTeamDamageBalance,
    computeDamageSkewPenalty,
    estimateAramTeamWinrate,
    evaluateAramBenchDeltas,
    getAramManualChampionStatus,
    listSortedAramChampions,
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
        const balance = computeAramTeamDamageBalance(["99", "201"], dataset);
        expect(balance.validChampions).toBe(2);
        expect(balance.totalPhysical).toBe(6000);
        expect(balance.totalMagic).toBe(31000);
        expect(balance.magicPct).toBeCloseTo(31000 / 38000, 4);
        expect(balance.neededType).toBe("physical");
        expect(balance.skewLabel).toBe("Heavy AP · Needs AD");
    });

    test("centers team winrate around avgWinrate in log-odds space and applies continuous damage-skew penalty", () => {
        const dataset: AramDataset = {
            version: "16.24.1",
            date: "2026-12-15T00:00:00Z",
            mode: "aram",
            avgWinrate: 0.53, // Emerald+ ARAM average
            championData: {
                "1": makeAramChamp({
                    key: "1",
                    id: "ChampOne",
                    name: "ChampOne",
                    winrate: 0.53,
                    damageProfile: { physical: 10000, magic: 10000, true: 0 },
                }),
                "2": makeAramChamp({
                    key: "2",
                    id: "ChampTwo",
                    name: "ChampTwo",
                    winrate: 0.53,
                    damageProfile: { physical: 10000, magic: 10000, true: 0 },
                }),
                "3": makeAramChamp({
                    key: "3",
                    id: "PureAd",
                    name: "PureAd",
                    winrate: 0.53,
                    damageProfile: { physical: 10000, magic: 0, true: 0 },
                }),
                "4": makeAramChamp({
                    key: "4",
                    id: "MidSkewAd",
                    name: "MidSkewAd",
                    winrate: 0.53,
                    // With PureAd, e.g. 75% physical vs 25% magic
                    damageProfile: { physical: 5000, magic: 5000, true: 0 },
                }),
            },
        };

        // 2 average-WR balanced champions (both at avgWinrate=0.53) -> 50.0% calibrated WR
        const balancedEst = estimateAramTeamWinrate(["1", "2"], dataset);
        expect(balancedEst.baseWinrate).toBeCloseTo(0.5, 6);
        expect(balancedEst.skewPenalty).toBe(0);
        expect(balancedEst.estimatedWinrate).toBeCloseTo(0.5, 6);

        // 75% physical share (15000 / 20000) -> halfway between 65% and 85% => -1.0% (-0.01) penalty
        const midSkewEst = estimateAramTeamWinrate(["3", "4"], dataset);
        expect(midSkewEst.teamBalance.physicalPct).toBeCloseTo(0.75, 6);
        expect(midSkewEst.skewPenalty).toBeCloseTo(0.01, 6);
        expect(midSkewEst.estimatedWinrate).toBeCloseTo(0.49, 6);

        // >= 85% physical share -> full -2.0% (-0.02) penalty
        const fullSkewEst = estimateAramTeamWinrate(["3"], dataset);
        expect(fullSkewEst.skewPenalty).toBe(ARAM_MAX_SKEW_PENALTY);
        expect(fullSkewEst.estimatedWinrate).toBeCloseTo(0.48, 6);

        // Direct boundary check for computeDamageSkewPenalty
        expect(
            computeDamageSkewPenalty({
                totalPhysical: 65,
                totalMagic: 35,
                totalTrue: 0,
                totalDamage: 100,
                physicalPct: 0.65,
                magicPct: 0.35,
                truePct: 0,
                neededType: "magic",
                skewLabel: "Heavy AD · Needs AP",
                validChampions: 5,
            }),
        ).toBe(0);
    });

    test("evaluateAramBenchDeltas preserves exact client order, satisfies exact counterfactual consistency, and assigns Best/+AP/+AD", () => {
        const dataset: AramDataset = {
            version: "16.24.1",
            date: "2026-12-15T00:00:00Z",
            mode: "aram",
            avgWinrate: 0.5,
            championData: {
                // Local player (slot 1): weak 45% AD champ on a heavy AD team
                "64": makeAramChamp({
                    key: "64",
                    id: "LeeSin",
                    name: "Lee Sin",
                    winrate: 0.45,
                    damageProfile: { physical: 20000, magic: 1000, true: 500 },
                }),
                "222": makeAramChamp({
                    key: "222",
                    id: "Jinx",
                    name: "Jinx",
                    winrate: 0.52,
                    damageProfile: { physical: 26000, magic: 1000, true: 500 },
                }),
                "51": makeAramChamp({
                    key: "51",
                    id: "Caitlyn",
                    name: "Caitlyn",
                    winrate: 0.51,
                    damageProfile: { physical: 24000, magic: 1000, true: 500 },
                }),
                // Bench #1: weak AD pick (negative swap delta)
                "157": makeAramChamp({
                    key: "157",
                    id: "Yasuo",
                    name: "Yasuo",
                    winrate: 0.43,
                    damageProfile: { physical: 22000, magic: 2000, true: 1000 },
                }),
                // Bench #2: strong AP pick (largest positive delta + fixes heavy AD skew -> Best & +AP)
                "99": makeAramChamp({
                    key: "99",
                    id: "Lux",
                    name: "Lux",
                    winrate: 0.54,
                    damageProfile: { physical: 800, magic: 28000, true: 500 },
                }),
                // Bench #3: solid AD pick (positive delta vs 45% Lee Sin, no +AP tag)
                "15": makeAramChamp({
                    key: "15",
                    id: "Sivir",
                    name: "Sivir",
                    winrate: 0.52,
                    damageProfile: { physical: 25000, magic: 500, true: 200 },
                }),
            },
        };

        const allyChampKeys = ["222", "64", "51", undefined, undefined];
        const benchChampions = [
            { championId: 157, isPriority: false }, // Yasuo first in client order!
            { championId: 99, isPriority: true }, // Lux second in client order!
            { championId: 9999, isPriority: false }, // Unknown champion third
            { championId: 15, isPriority: false }, // Sivir fourth in client order!
        ];

        const result = evaluateAramBenchDeltas({
            benchChampions,
            allyChampKeys,
            localPlayerSlotIndex: 1,
            aramDataset: dataset,
        });

        // Order MUST match exact client order (never re-sorted by WR or delta)
        expect(result.entries.map((e) => e.championKey)).toEqual([
            "157",
            "99",
            "9999",
            "15",
        ]);

        // Counterfactual consistency: EstWR(current) + delta === EstWR(swapped)
        for (const entry of result.entries) {
            if (entry.championKey === "9999") {
                expect(entry.hasStats).toBe(false);
                expect(entry.delta).toBeNull();
                expect(entry.swappedTeamWinrate).toBeNull();
                expect(entry.isBestPick).toBe(false);
                continue;
            }
            const swappedTeam = allyChampKeys.map((k, i) =>
                i === 1 ? entry.championKey : k,
            );
            const swappedEst = estimateAramTeamWinrate(swappedTeam, dataset);
            expect(entry.swappedTeamWinrate).toBeCloseTo(
                swappedEst.estimatedWinrate,
                10,
            );
            expect(
                result.teamEstimate.estimatedWinrate + entry.delta!,
            ).toBeCloseTo(swappedEst.estimatedWinrate, 10);
        }

        const yasuo = result.entries[0]!;
        const lux = result.entries[1]!;
        const sivir = result.entries[3]!;

        expect(yasuo.delta!).toBeLessThan(0);
        expect(yasuo.isBestPick).toBe(false);
        expect(yasuo.balanceTag).toBeNull();

        expect(lux.isBestPick).toBe(true);
        expect(lux.balanceTag).toBe("+AP");
        expect(lux.winrate).toBe(0.54);

        expect(sivir.delta!).toBeGreaterThan(0);
        expect(sivir.isBestPick).toBe(false);
        expect(sivir.balanceTag).toBeNull();

        // When no bench pick improves team WR by >= +0.5%, none gets isBestPick
        const noUpgrade = evaluateAramBenchDeltas({
            benchChampions: [{ championId: 157, isPriority: false }],
            allyChampKeys,
            localPlayerSlotIndex: 1,
            aramDataset: dataset,
        });
        expect(noUpgrade.entries[0]!.isBestPick).toBe(false);
    });

    test("marks +AD on AP-skewed teams and emits no balance tag on balanced teams", () => {
        const dataset: AramDataset = {
            version: "16.24.1",
            date: "2026-12-15T00:00:00Z",
            mode: "aram",
            avgWinrate: 0.5,
            championData: {
                "99": makeAramChamp({
                    key: "99",
                    id: "Lux",
                    name: "Lux",
                    damageProfile: { physical: 500, magic: 26000, true: 500 },
                }),
                "103": makeAramChamp({
                    key: "103",
                    id: "Ahri",
                    name: "Ahri",
                    damageProfile: { physical: 500, magic: 24000, true: 1500 },
                }),
                "222": makeAramChamp({
                    key: "222",
                    id: "Jinx",
                    name: "Jinx",
                    winrate: 0.52,
                    damageProfile: { physical: 26000, magic: 1000, true: 500 },
                }),
            },
        };

        const apSkewed = evaluateAramBenchDeltas({
            benchChampions: [{ championId: 222, isPriority: false }],
            allyChampKeys: ["99", "103"],
            localPlayerSlotIndex: 1,
            aramDataset: dataset,
        });
        expect(apSkewed.entries[0]!.balanceTag).toBe("+AD");

        const balanced = evaluateAramBenchDeltas({
            benchChampions: [{ championId: 222, isPriority: false }],
            allyChampKeys: ["99", "222"],
            localPlayerSlotIndex: 1,
            aramDataset: dataset,
        });
        expect(balanced.teamEstimate.teamBalance.neededType).toBeNull();
        expect(balanced.entries[0]!.balanceTag).toBeNull();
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

    test("getAramManualChampionStatus enforces own-team blind mirrors while marking Draft/Tournament bans and opponent picks", () => {
        const allyTeam = [
            { championKey: "99", hovered: false },
            { championKey: "103", hovered: true }, // hover must NOT lock availability
        ];
        const opponentTeam = [{ championKey: "222", hovered: false }];
        const allyBans = ["157", undefined];
        const opponentBans = ["236", undefined];

        // Blind Pick (3200): allows mirrors on opponentTeam & ignores bans; only own locked picks marked ally_picked
        expect(
            getAramManualChampionStatus({
                championKey: "99",
                pickType: "BLIND_PICK",
                allyTeam,
                opponentTeam,
                allyBans,
                opponentBans,
            }),
        ).toBe("ally_picked");
        expect(
            getAramManualChampionStatus({
                championKey: "222",
                pickType: "BLIND_PICK",
                allyTeam,
                opponentTeam,
                allyBans,
                opponentBans,
            }),
        ).toBe("available");
        expect(
            getAramManualChampionStatus({
                championKey: "157",
                pickType: "BLIND_PICK",
                allyTeam,
                opponentTeam,
                allyBans,
                opponentBans,
            }),
        ).toBe("available");
        expect(
            getAramManualChampionStatus({
                championKey: "103",
                pickType: "BLIND_PICK",
                allyTeam,
                opponentTeam,
                allyBans,
                opponentBans,
            }),
        ).toBe("available");

        // Draft Mode (3210) & Tournament Draft (3230): strict cross-team + ban enforcement
        for (const pickType of ["DRAFT_MODE", "TOURNAMENT_DRAFT"]) {
            expect(
                getAramManualChampionStatus({
                    championKey: "157",
                    pickType,
                    allyTeam,
                    opponentTeam,
                    allyBans,
                    opponentBans,
                }),
            ).toBe("banned");
            expect(
                getAramManualChampionStatus({
                    championKey: "236",
                    pickType,
                    allyTeam,
                    opponentTeam,
                    allyBans,
                    opponentBans,
                }),
            ).toBe("banned");
            expect(
                getAramManualChampionStatus({
                    championKey: "99",
                    pickType,
                    allyTeam,
                    opponentTeam,
                    allyBans,
                    opponentBans,
                }),
            ).toBe("ally_picked");
            expect(
                getAramManualChampionStatus({
                    championKey: "222",
                    pickType,
                    allyTeam,
                    opponentTeam,
                    allyBans,
                    opponentBans,
                }),
            ).toBe("enemy_picked");
            expect(
                getAramManualChampionStatus({
                    championKey: "51",
                    pickType,
                    allyTeam,
                    opponentTeam,
                    allyBans,
                    opponentBans,
                }),
            ).toBe("available");
        }
    });
});
