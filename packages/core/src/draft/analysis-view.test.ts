import { describe, expect, test } from "bun:test";
import {
    Role,
    alignTeamToCanonicalSlots,
    sortTeamByCanonicalRole,
} from "../models/Role";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Dataset } from "../models/dataset/Dataset";
import { getTeamDamageBreakdown } from "../damage-distribution/damage-distribution";
import { winrateToRating } from "../rating/ratings";
import type { DraftResult } from "./analysis";
import {
    buildLaneBoardRows,
    computeSmoothedScalingCurve,
    extractDraftInsights,
    formatSignedDelta,
} from "./analysis-view";

function createViewTestDataset(
    specs: Record<
        string,
        Partial<
            Record<
                Role,
                {
                    games?: number;
                    wins?: number;
                    damageProfile?: {
                        physical: number;
                        magic: number;
                        true: number;
                    };
                    statsByTime?: { wins: number; games: number }[];
                }
            >
        >
    >,
): Dataset {
    const championData: Dataset["championData"] = {};
    for (const [key, byRole] of Object.entries(specs)) {
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((role) => {
                const data = defaultChampionRoleData();
                const spec = byRole[role as Role];
                if (spec) {
                    data.games = spec.games ?? 1000;
                    data.wins = spec.wins ?? (data.games * 0.5);
                    if (spec.damageProfile) {
                        data.damageProfile = spec.damageProfile;
                    }
                    if (spec.statsByTime) {
                        data.statsByTime = spec.statsByTime;
                    }
                }
                return [role, data];
            }),
        ) as Dataset["championData"][string]["statsByRole"];

        championData[key] = {
            id: key,
            key,
            name: key,
            i18n: {},
            statsByRole,
        };
    }

    return {
        version: "16.24.1",
        date: "2026-12-09",
        championData,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

describe("Draft Analysis & History UI helpers", () => {
    test("sortTeamByCanonicalRole & alignTeamToCanonicalSlots enforce TOP -> JGL -> MID -> BOT -> SUP including incomplete drafts", () => {
        const unordered = [
            { championKey: "sup_thresh", role: Role.Support },
            { championKey: "bot_jinx", role: Role.Bottom },
            { championKey: "unknown_pick", role: undefined },
            { championKey: "top_renekton", role: Role.Top },
            { championKey: "mid_ahri", role: Role.Middle },
        ];

        const sorted = sortTeamByCanonicalRole(unordered);
        expect(sorted.map((s) => s.championKey)).toEqual([
            "top_renekton",
            "mid_ahri",
            "bot_jinx",
            "sup_thresh",
            "unknown_pick",
        ]);

        const aligned = alignTeamToCanonicalSlots(unordered);
        expect(aligned.lanes[Role.Top]?.item.championKey).toBe("top_renekton");
        expect(aligned.lanes[Role.Top]?.originalIndex).toBe(3);
        expect(aligned.lanes[Role.Jungle]).toBeUndefined();
        expect(aligned.lanes[Role.Middle]?.item.championKey).toBe("mid_ahri");
        expect(aligned.lanes[Role.Bottom]?.item.championKey).toBe("bot_jinx");
        expect(aligned.lanes[Role.Support]?.item.championKey).toBe("sup_thresh");
        expect(aligned.overflow.map((o) => o.item.championKey)).toEqual([
            "unknown_pick",
        ]);
    });

    test("getTeamDamageBreakdown aggregates percentages and falls back cleanly when Day-1 role has 0 damage data", () => {
        const day1Dataset = createViewTestDataset({
            jhin: {
                [Role.Bottom]: {
                    damageProfile: { physical: 82, magic: 14, true: 4 },
                },
            },
            riven: {
                // Zero damage profile on Day-1 Jungle role
                [Role.Jungle]: {
                    games: 15,
                    damageProfile: { physical: 0, magic: 0, true: 0 },
                },
            },
            lux: {
                [Role.Support]: {
                    damageProfile: { physical: 8, magic: 88, true: 4 },
                },
            },
        });

        const full30Days = createViewTestDataset({
            jhin: {
                [Role.Bottom]: {
                    damageProfile: { physical: 82, magic: 14, true: 4 },
                },
            },
            riven: {
                // Fallback from 30-day Top role when Day-1 Jungle is 0
                [Role.Top]: {
                    games: 12000,
                    damageProfile: { physical: 90, magic: 2, true: 8 },
                },
            },
            lux: {
                [Role.Support]: {
                    damageProfile: { physical: 8, magic: 88, true: 4 },
                },
            },
        });

        const team = new Map<Role, string>([
            [Role.Bottom, "jhin"],
            [Role.Jungle, "riven"],
            [Role.Support, "lux"],
        ]);

        const result = getTeamDamageBreakdown(day1Dataset, team, full30Days);
        expect(result.hasData).toBe(true);
        // Average of (82, 90, 8) AD = 60%, (14, 2, 88) AP = 34.67%, (4, 8, 4) True = 5.33%
        expect(result.physicalPct).toBeCloseTo(60, 5);
        expect(result.magicPct).toBeCloseTo((14 + 2 + 88) / 3, 5);
        expect(result.truePct).toBeCloseTo((4 + 8 + 4) / 3, 5);
        expect(
            result.physicalPct + result.magicPct + result.truePct,
        ).toBeCloseTo(100, 5);
    });

    test("computeSmoothedScalingCurve anchors pure scaling shape to actualDraftScore without contradicting Draft Verdict", () => {
        const sparseCurrent = createViewTestDataset({
            // Off-meta Riven Jungle with tiny Day-1 0-20m 0/10 bucket
            riven: {
                [Role.Jungle]: {
                    games: 20,
                    statsByTime: [
                        { wins: 0, games: 10 },
                        { wins: 5, games: 10 },
                        { wins: 5, games: 10 },
                        { wins: 5, games: 10 },
                        { wins: 5, games: 10 },
                    ],
                },
            },
            renekton: {
                [Role.Top]: {
                    games: 5000,
                    statsByTime: [
                        { wins: 540, games: 1000 },
                        { wins: 520, games: 1000 },
                        { wins: 500, games: 1000 },
                        { wins: 480, games: 1000 },
                        { wins: 460, games: 1000 },
                    ],
                },
            },
            kayle: {
                [Role.Top]: {
                    games: 5000,
                    statsByTime: [
                        { wins: 450, games: 1000 },
                        { wins: 480, games: 1000 },
                        { wins: 510, games: 1000 },
                        { wins: 540, games: 1000 },
                        { wins: 570, games: 1000 },
                    ],
                },
            },
        });

        const stable30Days = createViewTestDataset({
            riven: {
                [Role.Jungle]: {
                    games: 600,
                    // Intentionally lower raw 30d avg WR (~45%) to prove base offset does NOT pull curve against 54.33% Verdict
                    statsByTime: [
                        { wins: 135, games: 300 },
                        { wins: 135, games: 300 },
                        { wins: 135, games: 300 },
                        { wins: 135, games: 300 },
                        { wins: 135, games: 300 },
                    ],
                },
            },
            renekton: {
                [Role.Top]: {
                    games: 5000,
                    // Lower overall WR (46%) with strong early slope (50% @ 0-20 -> 42% @ 35+)
                    statsByTime: [
                        { wins: 500, games: 1000 },
                        { wins: 480, games: 1000 },
                        { wins: 460, games: 1000 },
                        { wins: 440, games: 1000 },
                        { wins: 420, games: 1000 },
                    ],
                },
            },
            kayle: {
                [Role.Top]: {
                    games: 5000,
                    // Higher raw WR (52%) with late scaling slope (46% @ 0-20 -> 58% @ 35+)
                    statsByTime: [
                        { wins: 460, games: 1000 },
                        { wins: 490, games: 1000 },
                        { wins: 520, games: 1000 },
                        { wins: 550, games: 1000 },
                        { wins: 580, games: 1000 },
                    ],
                },
            },
        });

        const ally = new Map<Role, string>([
            [Role.Top, "renekton"],
            [Role.Jungle, "riven"],
        ]);
        const enemy = new Map<Role, string>([[Role.Top, "kayle"]]);

        // 1. Anchored to Draft Score 54.33%: early 0-20 bucket uses gamma0=4.600 and swings cleanly above 54.33%, while late 35+ (gamma4=2.844) swings below
        const anchoredHigh = computeSmoothedScalingCurve(
            ally,
            enemy,
            stable30Days,
            sparseCurrent,
            54.33,
        );
        expect(anchoredHigh.points).toHaveLength(5);
        expect(anchoredHigh.actualDraftScorePct).toBeCloseTo(54.33, 6);
        // 25-30m bucket has gamma2 = 0.327 while 0-20m has gamma0 = 4.600
        expect(anchoredHigh.points[0]!.anchoredWinratePct).toBeGreaterThan(
            anchoredHigh.points[2]!.anchoredWinratePct,
        );
        expect(anchoredHigh.points[0]!.anchoredWinratePct).toBeGreaterThan(
            54.33,
        );
        expect(anchoredHigh.points[4]!.anchoredWinratePct).toBeLessThan(
            54.33,
        );
        expect(anchoredHigh.points.some((p) => p.anchoredWinratePct > 50)).toBe(
            true,
        );

        // 2. When centered on 50%, flip cleanly detects Early Ally -> Late Enemy with strong calibrated swing
        const anchoredEven = computeSmoothedScalingCurve(
            ally,
            enemy,
            stable30Days,
            sparseCurrent,
            50,
        );
        expect(anchoredEven.points[0]!.anchoredWinratePct).toBeGreaterThan(55);
        expect(anchoredEven.points[4]!.anchoredWinratePct).toBeLessThan(45);
        expect(anchoredEven.tempoCallout.headline).toContain("Ally favored early");
        expect(anchoredEven.tempoCallout.headline).toContain("Enemy");

        // 3. Even if forced onto ultra-sparse 0/10 bucket with no 30-day data, Bayesian shrinkage bounds shift safely within display bounds
        const sparseOnly = computeSmoothedScalingCurve(
            new Map([[Role.Jungle, "riven"]]),
            new Map(),
            sparseCurrent,
            undefined,
            52,
        );
        expect(sparseOnly.points[0]!.anchoredWinratePct).toBeGreaterThanOrEqual(
            25,
        );
        expect(sparseOnly.points[0]!.anchoredWinratePct).toBeLessThan(52);

        // 4. Zero-game / missing bucket is skipped safely while returning anchored baseline in bucket 0
        const withMissing = createViewTestDataset({
            testChamp: {
                [Role.Top]: {
                    statsByTime: [
                        { wins: 0, games: 0 },
                        { wins: 54, games: 100 },
                        { wins: 50, games: 100 },
                        { wins: 46, games: 100 },
                        { wins: 46, games: 100 },
                    ],
                },
            },
        });
        const zeroSafe = computeSmoothedScalingCurve(
            new Map([[Role.Top, "testChamp"]]),
            new Map(),
            withMissing,
            undefined,
            51.5,
        );
        expect(zeroSafe.points[0]!.allyValidCount).toBe(0);
        expect(zeroSafe.points[0]!.anchoredWinratePct).toBeCloseTo(51.5, 6);
        expect(zeroSafe.points[1]!.anchoredWinratePct).toBeGreaterThan(51.5);
    });

    test("extractDraftInsights & buildLaneBoardRows identify top matchup, cross-role threat, duo outliers, damage skew, and canonical rows", () => {
        const mockDraftResult: DraftResult = {
            allyChampionRating: {
                totalRating: winrateToRating(0.52),
                championResults: [
                    {
                        role: Role.Support,
                        championKey: "sivir_sup_test",
                        rating: winrateToRating(0.49),
                        observedWinrate: 0.49,
                        blindPickRisk: 0,
                        blindPickRating: 0,
                        wins: 500,
                        games: 1000,
                        pickratePct: 2,
                    },
                    {
                        role: Role.Top,
                        championKey: "renekton",
                        rating: winrateToRating(0.5161),
                        observedWinrate: 0.5161,
                        blindPickRisk: 0,
                        blindPickRating: 0,
                        wins: 516,
                        games: 1000,
                        pickratePct: 5,
                    },
                ],
            },
            enemyChampionRating: {
                totalRating: winrateToRating(0.5),
                championResults: [],
            },
            allyDuoRating: {
                totalRating: winrateToRating(0.5081),
                duoResults: [
                    {
                        roleA: Role.Jungle,
                        championKeyA: "skarner",
                        roleB: Role.Bottom,
                        championKeyB: "sivir",
                        rating: winrateToRating(0.5081),
                        rawRating: winrateToRating(0.5081),
                        weight: 1,
                        wins: 508,
                        games: 1000,
                    },
                ],
            },
            enemyDuoRating: {
                totalRating: winrateToRating(0.4846),
                duoResults: [
                    {
                        roleA: Role.Bottom,
                        championKeyA: "caitlyn",
                        roleB: Role.Support,
                        championKeyB: "alistar",
                        rating: winrateToRating(0.4846),
                        rawRating: winrateToRating(0.4846),
                        weight: 1,
                        wins: 484,
                        games: 1000,
                    },
                ],
            },
            matchupRating: {
                totalRating: winrateToRating(0.498),
                matchupResults: [
                    {
                        roleA: Role.Top,
                        championKeyA: "renekton",
                        roleB: Role.Top,
                        championKeyB: "camille",
                        rating: winrateToRating(0.5098),
                        rawRating: winrateToRating(0.5098),
                        weight: 1,
                        wins: 510,
                        games: 1000,
                    },
                    {
                        // Cross-role counter larger than direct lane win
                        roleA: Role.Top,
                        championKeyA: "renekton",
                        roleB: Role.Support,
                        championKeyB: "lulu",
                        rating: winrateToRating(0.488),
                        rawRating: winrateToRating(0.488),
                        weight: 1,
                        wins: 488,
                        games: 1000,
                    },
                ],
            },
            allyBlindPickRating: 0,
            enemyBlindPickRating: 0,
            totalRating: winrateToRating(0.51),
            winrate: 0.51,
            observedWinrate: 0.51,
            draftScore: 51,
            breakdown: {
                base: 1.0,
                matchups: -0.2,
                synergy: 0.2,
                blindPick: 0,
            },
        };

        const insights = extractDraftInsights({
            allyDraftAnalysis: mockDraftResult,
            allyDamage: {
                physicalPct: 50,
                magicPct: 45,
                truePct: 5,
                hasData: true,
            },
            opponentDamage: {
                physicalPct: 71.2,
                magicPct: 22.8,
                truePct: 6,
                hasData: true,
            },
        });

        expect(insights.topAllyEdge?.championKeyA).toBe("renekton");
        expect(insights.topAllyEdge?.championKeyB).toBe("camille");
        expect(insights.topAllyEdge?.allyDelta).toBeCloseTo(0.98, 2);

        expect(insights.biggestEnemyThreat?.championKeyB).toBe("lulu");
        expect(insights.biggestEnemyThreat?.isDirectLane).toBe(false);
        expect(insights.biggestEnemyThreat?.allyDelta).toBeCloseTo(-1.2, 2);

        expect(insights.bestAllyDuo?.championKeyA).toBe("skarner");
        expect(insights.bestAllyDuo?.delta).toBeCloseTo(0.81, 2);

        expect(insights.biggestEnemyDuoOutlier?.championKeyA).toBe("caitlyn");
        expect(insights.biggestEnemyDuoOutlier?.delta).toBeCloseTo(-1.54, 2);

        expect(insights.damageAlert.isSkewed).toBe(true);
        expect(insights.damageAlert.headline).toBe(
            "Enemy is 71% Physical — Armor scales very efficiently",
        );
        expect(insights.damageAlert.shortBadgeLabel).toBe(
            "Enemy 71% AD — Armor scales well",
        );

        const rows = buildLaneBoardRows(mockDraftResult, undefined);
        expect(rows.map((r) => r.role)).toEqual([
            Role.Top,
            Role.Jungle,
            Role.Middle,
            Role.Bottom,
            Role.Support,
        ]);
        expect(rows[0]!.ally?.championKey).toBe("renekton");
        expect(rows[0]!.ally?.isTopImpact).toBe(true);
        expect(rows[0]!.ally?.baseDelta).toBeCloseTo(1.61, 2);
        expect(rows[0]!.lane1v1?.allyDelta).toBeCloseTo(0.98, 2);
        expect(rows[0]!.ally?.matchups).toHaveLength(2);
        expect(formatSignedDelta(0)).toBe("0.00");
        expect(formatSignedDelta(1.61)).toBe("+1.61");
        expect(formatSignedDelta(-1.54)).toBe("-1.54");
    });
});
