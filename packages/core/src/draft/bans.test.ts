import { describe, expect, test } from "bun:test";
import {
    computeOpenRoleProbabilities,
    getBanSuggestions,
    MIN_PRIMARY_DRIVER_IMPACT_PCT,
} from "./bans";
import { Dataset } from "../models/dataset/Dataset";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Role } from "../models/Role";
import { winrateToRating } from "../rating/ratings";
import { getSuggestions, Suggestion } from "./suggestions";
import { DraftResult } from "./analysis";

function createDataset(games: Record<string, Partial<Record<Role, number>>>) {
    const championData: Dataset["championData"] = {};
    for (const [key, gamesByRole] of Object.entries(games)) {
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((role) => {
                const data = defaultChampionRoleData();
                data.games = gamesByRole[role as Role] ?? 0;
                data.wins = data.games / 2;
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
        version: "test",
        date: "",
        championData,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    } satisfies Dataset;
}

function suggestion(
    championKey: string,
    role: Role,
    winrate: number,
): Suggestion {
    return {
        championKey,
        role,
        winrate,
        observedWinrate: winrate,
        draftScore: winrate * 100,
        breakdown: {
            base: winrate * 100 - 50,
            matchups: 0,
            synergy: 0,
            blindPick: 0,
        },
        draftResult: { winrate } as DraftResult,
    };
}

describe("getBanSuggestions", () => {
    const dataset = createDataset({
        popular: { [Role.Middle]: 1000 },
        pocket: { [Role.Middle]: 20 },
        counter: { [Role.Middle]: 500 },
        filler: { [Role.Middle]: 1000 },
    });

    test("weighs winrate delta by pickrate", () => {
        const dataset = createDataset({
            a: { [Role.Middle]: 750 },
            b: { [Role.Middle]: 250 },
        });
        const [a, b] = getBanSuggestions(
            dataset,
            [
                suggestion("a", Role.Middle, 0.52),
                suggestion("b", Role.Middle, 0.48),
            ],
            new Set(),
        );

        expect(a!.threats[0]!.probability).toBeCloseTo(0.75);
        expect(a!.threats[0]!.delta).toBeCloseTo(0.01);
        expect(a!.score).toBeCloseTo(0.75 * 0.01);

        expect(b!.threats[0]!.threat).toBeCloseTo(0.25 * -0.03);
        expect(b!.score).toBe(0);
    });

    test("renormalizes probabilities without unavailable champions", () => {
        const dataset = createDataset({
            a: { [Role.Top]: 500 },
            b: { [Role.Top]: 500 },
        });
        const bans = getBanSuggestions(
            dataset,
            [suggestion("a", Role.Top, 0.55), suggestion("b", Role.Top, 0.5)],
            new Set(["a"]),
        );

        expect(bans.map((b) => b.championKey)).toEqual(["b"]);
        expect(bans[0]!.threats[0]!.probability).toBeCloseTo(1);
    });

    test("only lists roles with a meaningful threat, but scores all", () => {
        const dataset = createDataset({
            flex: { [Role.Middle]: 1000, [Role.Top]: 1 },
            mid: { [Role.Middle]: 1000 },
            top: { [Role.Top]: 1000 },
        });
        const [flex] = getBanSuggestions(
            dataset,
            [
                suggestion("flex", Role.Middle, 0.55),
                suggestion("mid", Role.Middle, 0.5),
                suggestion("flex", Role.Top, 0.52),
                suggestion("top", Role.Top, 0.5),
            ],
            new Set(),
        );

        expect(flex!.threats.map((t) => t.role)).toEqual([Role.Middle]);
        expect(flex!.score).toBeGreaterThan(flex!.threats[0]!.threat);
    });

    test("ranks strong popular champions over strong rare champions", () => {
        const bans = getBanSuggestions(
            dataset,
            [
                suggestion("popular", Role.Middle, 0.53),
                suggestion("pocket", Role.Middle, 0.56),
                suggestion("filler", Role.Middle, 0.49),
            ],
            new Set(),
        );

        expect(bans[0]!.championKey).toBe("popular");
    });

    test("draft context changes the best ban", () => {
        const bans = getBanSuggestions(
            dataset,
            [
                suggestion("popular", Role.Middle, 0.5),
                suggestion("counter", Role.Middle, 0.58),
                suggestion("filler", Role.Middle, 0.49),
            ],
            new Set(),
        );

        expect(bans[0]!.championKey).toBe("counter");
    });

    test("filters by role", () => {
        const dataset = createDataset({
            top: { [Role.Top]: 1000 },
            mid: { [Role.Middle]: 1000 },
            mid2: { [Role.Middle]: 1000 },
        });
        const bans = getBanSuggestions(
            dataset,
            [
                suggestion("top", Role.Top, 0.6),
                suggestion("mid", Role.Middle, 0.52),
                suggestion("mid2", Role.Middle, 0.5),
            ],
            new Set(),
            Role.Middle,
        );

        expect(bans.map((b) => b.championKey)).toEqual(["mid", "mid2"]);
    });
});

function createFullDraftResult(params: {
    championKey: string;
    role: Role;
    baseWinrate: number;
    matchups?: { enemyKey: string; enemyRole: Role; winrate: number }[];
    duos?: { allyKey: string; allyRole: Role; winrate: number }[];
    blindPickWinrate?: number;
}): DraftResult {
    const baseRating = winrateToRating(params.baseWinrate);
    const blindPickRating = winrateToRating(params.blindPickWinrate ?? 0.5);
    const matchupResults = (params.matchups ?? []).map((m) => ({
        roleA: params.role,
        championKeyA: params.championKey,
        roleB: m.enemyRole,
        championKeyB: m.enemyKey,
        rating: winrateToRating(m.winrate),
        rawRating: winrateToRating(m.winrate),
        weight: 1,
        wins: 500,
        games: 1000,
    }));
    const duoResults = (params.duos ?? []).map((d) => ({
        roleA: params.role,
        championKeyA: params.championKey,
        roleB: d.allyRole,
        championKeyB: d.allyKey,
        rating: winrateToRating(d.winrate),
        rawRating: winrateToRating(d.winrate),
        weight: 1,
        wins: 500,
        games: 1000,
    }));
    const matchupTotal = matchupResults.reduce((s, m) => s + m.rating, 0);
    const duoTotal = duoResults.reduce((s, d) => s + d.rating, 0);
    const totalRating = baseRating + blindPickRating + matchupTotal + duoTotal;
    const winrate = 1 / (1 + Math.pow(10, -totalRating / 400));

    return {
        allyChampionRating: {
            championResults: [
                {
                    role: params.role,
                    championKey: params.championKey,
                    rating: baseRating,
                    observedWinrate: params.baseWinrate,
                    blindPickRisk: 0,
                    blindPickRating,
                    wins: 500,
                    games: 1000,
                    pickratePct: 5,
                },
            ],
            totalRating: baseRating,
        },
        enemyChampionRating: { championResults: [], totalRating: 0 },
        allyDuoRating: { duoResults, totalRating: duoTotal },
        enemyDuoRating: { duoResults: [], totalRating: 0 },
        matchupRating: { matchupResults, totalRating: matchupTotal },
        allyBlindPickRating: blindPickRating,
        enemyBlindPickRating: 0,
        totalRating,
        winrate,
        observedWinrate: params.baseWinrate,
        draftScore: winrate * 100,
        breakdown: {
            base: params.baseWinrate * 100 - 50,
            matchups: 0,
            synergy: 0,
            blindPick: 0,
        },
    };
}

describe("computeOpenRoleProbabilities", () => {
    test("returns 1 for unlocked roles and 0 for explicit locked roles on empty team", () => {
        const probs = computeOpenRoleProbabilities([], new Set([Role.Bottom]));
        expect(probs).toEqual({
            [Role.Top]: 1,
            [Role.Jungle]: 1,
            [Role.Middle]: 1,
            [Role.Bottom]: 0,
            [Role.Support]: 1,
        });
    });

    test("handles unambiguous locked picks", () => {
        const probs = computeOpenRoleProbabilities([
            [
                new Map<Role, string>([
                    [Role.Top, "garen"],
                    [Role.Jungle, "lee"],
                ]),
                1,
            ],
        ]);
        expect(probs).toEqual({
            [Role.Top]: 0,
            [Role.Jungle]: 0,
            [Role.Middle]: 1,
            [Role.Bottom]: 1,
            [Role.Support]: 1,
        });
    });

    test("splits flex pick probabilities across open roles (65/35)", () => {
        const probs = computeOpenRoleProbabilities([
            [new Map<Role, string>([[Role.Middle, "karma"]]), 0.65],
            [new Map<Role, string>([[Role.Support, "karma"]]), 0.35],
        ]);
        expect(probs[Role.Top]).toBeCloseTo(1);
        expect(probs[Role.Jungle]).toBeCloseTo(1);
        expect(probs[Role.Middle]).toBeCloseTo(0.35);
        expect(probs[Role.Bottom]).toBeCloseTo(1);
        expect(probs[Role.Support]).toBeCloseTo(0.65);
    });

    test("respects explicit locked role override", () => {
        const probs = computeOpenRoleProbabilities(
            [
                [new Map<Role, string>([[Role.Middle, "karma"]]), 0.65],
                [new Map<Role, string>([[Role.Support, "karma"]]), 0.35],
            ],
            new Set([Role.Support]),
        );
        expect(probs[Role.Support]).toBe(0);
        expect(probs[Role.Middle]).toBeCloseTo(0.35);
    });

    test("zeroes out open-role noise below 0.05", () => {
        const probs = computeOpenRoleProbabilities([
            [new Map<Role, string>([[Role.Middle, "karma"]]), 0.97],
            [new Map<Role, string>([[Role.Support, "karma"]]), 0.03],
        ]);
        expect(probs[Role.Middle]).toBe(0);
        expect(probs[Role.Support]).toBeCloseTo(0.97);
    });
});

describe("getBanSuggestions upgrades", () => {
    test("scales threats by openRoleProbabilities and aggregates across flex-open roles", () => {
        const dataset = createDataset({
            flex: { [Role.Middle]: 500, [Role.Support]: 500 },
            midFiller: { [Role.Middle]: 500 },
            supFiller: { [Role.Support]: 500 },
            closedTop: { [Role.Top]: 1000 },
        });
        const openRoleProbabilities = {
            [Role.Top]: 0,
            [Role.Jungle]: 1,
            [Role.Middle]: 0.35,
            [Role.Bottom]: 1,
            [Role.Support]: 0.65,
        };
        const bans = getBanSuggestions(
            dataset,
            [
                suggestion("flex", Role.Middle, 0.54),
                suggestion("midFiller", Role.Middle, 0.5),
                suggestion("flex", Role.Support, 0.52),
                suggestion("supFiller", Role.Support, 0.5),
                suggestion("closedTop", Role.Top, 0.65),
            ],
            new Set(),
            undefined,
            { openRoleProbabilities },
        );

        expect(bans.find((b) => b.championKey === "closedTop")).toBeUndefined();
        const flex = bans.find((b) => b.championKey === "flex")!;
        const midThreat = flex.threats.find((t) => t.role === Role.Middle)!;
        const supThreat = flex.threats.find((t) => t.role === Role.Support)!;

        expect(midThreat.openProbability).toBeCloseTo(0.35);
        expect(midThreat.rolePickProbability).toBeCloseTo(0.5);
        expect(midThreat.probability).toBeCloseTo(0.35 * 0.5);
        expect(midThreat.delta).toBeCloseTo(0.02);
        expect(midThreat.threat).toBeCloseTo(0.35 * 0.5 * 0.02);

        expect(supThreat.openProbability).toBeCloseTo(0.65);
        expect(supThreat.rolePickProbability).toBeCloseTo(0.5);
        expect(supThreat.probability).toBeCloseTo(0.65 * 0.5);
        expect(supThreat.delta).toBeCloseTo(0.01);
        expect(supThreat.threat).toBeCloseTo(0.65 * 0.5 * 0.01);

        expect(flex.score).toBeCloseTo(midThreat.threat + supThreat.threat);
    });

    test("uses 30D games fallback when patch total is below LOW_SAMPLE_PATCH_GAMES_THRESHOLD", () => {
        const patchDataset = createDataset({
            a: { [Role.Middle]: 100 },
            b: { [Role.Middle]: 100 },
        });
        const dataset30d = createDataset({
            a: { [Role.Middle]: 8000 },
            b: { [Role.Middle]: 2000 },
        });

        const [a, b] = getBanSuggestions(
            patchDataset,
            [
                suggestion("a", Role.Middle, 0.52),
                suggestion("b", Role.Middle, 0.48),
            ],
            new Set(),
            undefined,
            { dataset30Days: dataset30d },
        );

        expect(a!.threats[0]!.rolePickProbability).toBeCloseTo(0.8);
        expect(b!.threats[0]!.rolePickProbability).toBeCloseTo(0.2);
    });

    test("scales 0-game patch champions from 30D share without inflating against patch counts", () => {
        const patchDataset = createDataset({
            a: { [Role.Middle]: 600 },
            b: { [Role.Middle]: 400 },
            c: { [Role.Middle]: 0 },
        });
        const dataset30d = createDataset({
            a: { [Role.Middle]: 6000 },
            b: { [Role.Middle]: 3000 },
            c: { [Role.Middle]: 1000 },
        });

        const bans = getBanSuggestions(
            patchDataset,
            [
                suggestion("a", Role.Middle, 0.5),
                suggestion("b", Role.Middle, 0.5),
                suggestion("c", Role.Middle, 0.55),
            ],
            new Set(),
            undefined,
            { dataset30Days: dataset30d },
        );

        // c gets (1000/10000)*1000 = 100 equivalent games => 100/1100 ≈ 0.0909, NOT 1000/2000 = 0.5
        const c = bans.find((b) => b.championKey === "c")!;
        expect(c.threats[0]!.rolePickProbability).toBeCloseTo(100 / 1100);
    });

    test("extracts counter (with isHovered), synergy, and omits primaryDriver below 0.8 pp", () => {
        expect(MIN_PRIMARY_DRIVER_IMPACT_PCT).toBe(0.8);
        const dataset = createDataset({
            sylas: { [Role.Middle]: 1000 },
            combo: { [Role.Middle]: 1000 },
            meta: { [Role.Middle]: 1000 },
        });

        const sylasResult = createFullDraftResult({
            championKey: "sylas",
            role: Role.Middle,
            baseWinrate: 0.502,
            matchups: [
                { enemyKey: "malphite", enemyRole: Role.Top, winrate: 0.515 },
            ],
        });
        const comboResult = createFullDraftResult({
            championKey: "combo",
            role: Role.Middle,
            baseWinrate: 0.502,
            // Duo credit is halved per participant (d.rating / 2), so 0.525 -> ~+1.25 pp
            duos: [
                { allyKey: "yasuo", allyRole: Role.Jungle, winrate: 0.525 },
            ],
        });
        const metaResult = createFullDraftResult({
            championKey: "meta",
            role: Role.Middle,
            baseWinrate: 0.52,
            matchups: [
                { enemyKey: "malphite", enemyRole: Role.Top, winrate: 0.506 },
            ],
        });

        const makeSug = (key: string, dr: DraftResult): Suggestion => ({
            championKey: key,
            role: Role.Middle,
            winrate: 0.5,
            observedWinrate: 0.5,
            draftScore: dr.draftScore,
            breakdown: dr.breakdown,
            draftResult: dr,
        });

        const bans = getBanSuggestions(
            dataset,
            [
                makeSug("sylas", sylasResult),
                makeSug("combo", comboResult),
                makeSug("meta", metaResult),
            ],
            new Set(),
            undefined,
            { hoveredOpposingChampionKeys: new Set(["malphite"]) },
        );

        const sylasThreat = bans.find((b) => b.championKey === "sylas")!
            .threats[0]!;
        expect(sylasThreat.primaryDriver).toMatchObject({
            kind: "counter",
            targetChampionKey: "malphite",
            targetRole: Role.Top,
            isHovered: true,
        });
        expect(sylasThreat.primaryDriver!.impactPct).toBeGreaterThanOrEqual(0.8);
        expect(sylasThreat.breakdown).toBeDefined();
        expect(sylasThreat.breakdown!.matchups).toBeGreaterThanOrEqual(0.8);

        const comboThreat = bans.find((b) => b.championKey === "combo")!
            .threats[0]!;
        expect(comboThreat.topSynergy).toMatchObject({
            kind: "synergy",
            targetChampionKey: "yasuo",
            targetRole: Role.Jungle,
        });
        expect(comboThreat.primaryDriver).toMatchObject({
            kind: "synergy",
            targetChampionKey: "yasuo",
            targetRole: Role.Jungle,
        });
        expect(comboThreat.primaryDriver!.isHovered).toBeUndefined();

        const metaThreat = bans.find((b) => b.championKey === "meta")!
            .threats[0]!;
        expect(metaThreat.topCounters).toBeUndefined();
        expect(metaThreat.topCounter).toBeUndefined();
        expect(metaThreat.topSynergy).toBeUndefined();
        expect(metaThreat.primaryDriver).toBeUndefined();
    });

    test("prioritizes direct-lane counter ahead of larger cross-map counter and supports dual drivers", () => {
        const dataset = createDataset({
            xerath: { [Role.Middle]: 1000 },
            ahri: { [Role.Middle]: 1000 },
        });
        const xerathResult = createFullDraftResult({
            championKey: "xerath",
            role: Role.Middle,
            baseWinrate: 0.5,
            matchups: [
                { enemyKey: "caitlyn", enemyRole: Role.Bottom, winrate: 0.52 },
                { enemyKey: "lux", enemyRole: Role.Middle, winrate: 0.51 },
                { enemyKey: "leona", enemyRole: Role.Support, winrate: 0.503 },
            ],
            duos: [
                { allyKey: "ashe", allyRole: Role.Bottom, winrate: 0.522 },
                { allyKey: "j4", allyRole: Role.Jungle, winrate: 0.506 },
            ],
        });
        const ahriResult = createFullDraftResult({
            championKey: "ahri",
            role: Role.Middle,
            baseWinrate: 0.5,
            matchups: [
                { enemyKey: "caitlyn", enemyRole: Role.Bottom, winrate: 0.515 },
                { enemyKey: "lux", enemyRole: Role.Middle, winrate: 0.503 },
            ],
        });
        const makeSug = (key: string, dr: DraftResult): Suggestion => ({
            championKey: key,
            role: Role.Middle,
            winrate: 0.5,
            observedWinrate: 0.5,
            draftScore: dr.draftScore,
            breakdown: dr.breakdown,
            draftResult: dr,
        });

        const bans = getBanSuggestions(
            dataset,
            [makeSug("xerath", xerathResult), makeSug("ahri", ahriResult)],
            new Set(),
            undefined,
            { hoveredOpposingChampionKeys: new Set(["lux"]) },
        );

        const xerathThreat = bans.find((b) => b.championKey === "xerath")!
            .threats[0]!;
        expect(xerathThreat.topCounters?.map((c) => c.targetChampionKey)).toEqual([
            "lux",
            "caitlyn",
        ]);
        expect(xerathThreat.topCounters?.[0]).toMatchObject({
            targetChampionKey: "lux",
            isDirectLane: true,
            isHovered: true,
        });
        expect(xerathThreat.topCounter?.targetChampionKey).toBe("lux");
        expect(xerathThreat.topSynergy).toMatchObject({
            kind: "synergy",
            targetChampionKey: "ashe",
            targetRole: Role.Bottom,
        });
        expect(xerathThreat.primaryDriver?.targetChampionKey).toBe("ashe");

        // No strong direct-lane counter -> cross-map counter still surfaces
        const ahriThreat = bans.find((b) => b.championKey === "ahri")!
            .threats[0]!;
        expect(ahriThreat.topCounters?.map((c) => c.targetChampionKey)).toEqual([
            "caitlyn",
        ]);
        expect(ahriThreat.topCounters?.[0]?.isDirectLane).toBeUndefined();
    });

    test("omits drivers for 0.4–0.79 pp while keeping full matchup/synergy pairs summed to breakdown", () => {
        const dataset = createDataset({
            orianna: { [Role.Middle]: 1000 },
        });
        const oriannaResult = createFullDraftResult({
            championKey: "orianna",
            role: Role.Middle,
            baseWinrate: 0.505,
            matchups: [
                { enemyKey: "ahri", enemyRole: Role.Middle, winrate: 0.506 },
                { enemyKey: "jinx", enemyRole: Role.Bottom, winrate: 0.497 },
            ],
            duos: [
                { allyKey: "vi", allyRole: Role.Jungle, winrate: 0.512 },
                { allyKey: "braum", allyRole: Role.Support, winrate: 0.496 },
            ],
        });
        const bans = getBanSuggestions(
            dataset,
            [
                {
                    championKey: "orianna",
                    role: Role.Middle,
                    winrate: 0.505,
                    observedWinrate: 0.505,
                    draftScore: oriannaResult.draftScore,
                    breakdown: oriannaResult.breakdown,
                    draftResult: oriannaResult,
                },
            ],
            new Set(),
        );
        const threat = bans[0]!.threats[0]!;
        expect(threat.topCounters).toBeUndefined();
        expect(threat.topCounter).toBeUndefined();
        expect(threat.topSynergy).toBeUndefined();
        expect(threat.primaryDriver).toBeUndefined();

        expect(threat.matchups).toHaveLength(2);
        expect(threat.synergies).toHaveLength(2);
        const sumMatchups = threat.matchups!.reduce((s, p) => s + p.deltaPct, 0);
        const sumSynergies = threat.synergies!.reduce((s, p) => s + p.deltaPct, 0);
        expect(sumMatchups).toBeCloseTo(threat.breakdown!.matchups, 6);
        expect(sumSynergies).toBeCloseTo(threat.breakdown!.synergy, 6);
        // Sorted descending by |deltaPct|
        expect(Math.abs(threat.matchups![0]!.deltaPct)).toBeGreaterThanOrEqual(
            Math.abs(threat.matchups![1]!.deltaPct),
        );
        expect(Math.abs(threat.synergies![0]!.deltaPct)).toBeGreaterThanOrEqual(
            Math.abs(threat.synergies![1]!.deltaPct),
        );
    });

    test("ally hover boosts counter ban while staying excluded, and enemy hover stays excluded in getSuggestions", () => {
        const dataset = createDataset({
            malphite: { [Role.Top]: 1000 },
            garen: { [Role.Top]: 1000 },
            sylas: { [Role.Middle]: 1000 },
            orianna: { [Role.Middle]: 1000 },
            vex: { [Role.Middle]: 1000 },
        });
        const setMatchup = (
            champA: string,
            roleA: Role,
            champB: string,
            roleB: Role,
            winsA: number,
            games: number,
        ) => {
            dataset.championData[champA]!.statsByRole[roleA].matchup[roleB][
                champB
            ] = { championKey: champB, wins: winsA, games };
            dataset.championData[champB]!.statsByRole[roleB].matchup[roleA][
                champA
            ] = { championKey: champA, wins: games - winsA, games };
        };

        // Give each champion balanced overall matchups so pair calibration preserves Sylas's edge specifically vs Malphite.
        dataset.championData["orianna"]!.statsByRole[Role.Middle].wins = 505;
        setMatchup("sylas", Role.Middle, "malphite", Role.Top, 620, 1000);
        setMatchup("sylas", Role.Middle, "garen", Role.Top, 380, 1000);
        setMatchup("orianna", Role.Middle, "malphite", Role.Top, 495, 1000);
        setMatchup("orianna", Role.Middle, "garen", Role.Top, 505, 1000);
        setMatchup("vex", Role.Middle, "malphite", Role.Top, 500, 1000);
        setMatchup("vex", Role.Middle, "garen", Role.Top, 500, 1000);

        const allyWithHover = new Map<Role, string>([[Role.Top, "malphite"]]);
        const unavailable = new Set<string>(["malphite"]);

        // Ban evaluation includes ally hover (does NOT pass hoveredEnemyKeys)
        const enemyForBans = getSuggestions(
            dataset,
            dataset,
            new Map(),
            allyWithHover,
            { minPickratePct: 0, blend30DaysBase: false },
            { unavailableChampions: unavailable },
        );
        const bans = getBanSuggestions(dataset, enemyForBans, unavailable, undefined, {
            dataset30Days: dataset,
            hoveredOpposingChampionKeys: new Set(["malphite"]),
        });

        expect(bans.find((b) => b.championKey === "malphite")).toBeUndefined();
        expect(bans[0]!.championKey).toBe("sylas");
        expect(bans[0]!.threats[0]!.primaryDriver).toMatchObject({
            kind: "counter",
            targetChampionKey: "malphite",
            isHovered: true,
        });

        // Pick/enemy-hover path (BUG-075): hoveredEnemyKeys completely strips the hover
        const baselinePick = getSuggestions(
            dataset,
            dataset,
            new Map(),
            new Map(),
            { minPickratePct: 0, blend30DaysBase: false },
        );
        const withEnemyHoverStripped = getSuggestions(
            dataset,
            dataset,
            new Map(),
            allyWithHover,
            { minPickratePct: 0, blend30DaysBase: false },
            { hoveredEnemyKeys: new Set(["malphite"]) },
        );
        const sylasBaseline = baselinePick.find(
            (s) => s.championKey === "sylas",
        )!;
        const sylasStripped = withEnemyHoverStripped.find(
            (s) => s.championKey === "sylas",
        )!;
        expect(sylasStripped.draftResult.winrate).toBeCloseTo(
            sylasBaseline.draftResult.winrate,
            9,
        );
    });

    test("flex enemyComps & conditioned teamCompsByRole produce exact additive ban breakdowns, roleWeights, and directLaneProbability", () => {
        const dataset = createDataset({
            sion: {
                [Role.Jungle]: 5500,
                [Role.Top]: 3500,
                [Role.Middle]: 1000,
            },
            poppy: {
                [Role.Support]: 5000,
                [Role.Top]: 3000,
                [Role.Jungle]: 2000,
            },
            allyHover: { [Role.Top]: 10000 },
            fillerMid: { [Role.Middle]: 10000 },
            fillerJgl: { [Role.Jungle]: 10000 },
            fillerSup: { [Role.Support]: 10000 },
        });
        const setMatchup = (
            champA: string,
            roleA: Role,
            champB: string,
            roleB: Role,
            winsA: number,
            games: number,
        ) => {
            dataset.championData[champA]!.statsByRole[roleA].matchup[roleB][
                champB
            ] = { championKey: champB, wins: winsA, games };
            dataset.championData[champB]!.statsByRole[roleB].matchup[roleA][
                champA
            ] = { championKey: champA, wins: games - winsA, games };
        };
        const setDuo = (
            champA: string,
            roleA: Role,
            champB: string,
            roleB: Role,
            wins: number,
            games: number,
        ) => {
            dataset.championData[champA]!.statsByRole[roleA].synergy[roleB][
                champB
            ] = { championKey: champB, wins, games };
            dataset.championData[champB]!.statsByRole[roleB].synergy[roleA][
                champA
            ] = { championKey: champA, wins, games };
        };

        // Sion is strong vs allyHover (included when isAllyBanning = true) and synergizes with Poppy flex.
        setMatchup("sion", Role.Top, "allyHover", Role.Top, 620, 1000);
        setMatchup("sion", Role.Jungle, "allyHover", Role.Top, 560, 1000);
        setDuo("sion", Role.Jungle, "poppy", Role.Support, 590, 1000);
        setDuo("sion", Role.Jungle, "poppy", Role.Top, 530, 1000);
        setDuo("sion", Role.Top, "poppy", Role.Support, 550, 1000);

        const unavailable = new Set<string>(["poppy", "allyHover"]);
        const targetSuggestions = getSuggestions(
            dataset,
            dataset,
            new Map(),
            new Map(),
            { minPickratePct: 0, blend30DaysBase: false },
            {
                lockedRoles: new Set(),
                unavailableChampions: unavailable,
                teamCompsByRole: {
                    [Role.Jungle]: [
                        {
                            comp: new Map([[Role.Support, "poppy"]]),
                            weight: 0.625,
                        },
                        { comp: new Map([[Role.Top, "poppy"]]), weight: 0.375 },
                    ],
                    [Role.Top]: [
                        {
                            comp: new Map([[Role.Support, "poppy"]]),
                            weight: 0.71,
                        },
                        {
                            comp: new Map([[Role.Jungle, "poppy"]]),
                            weight: 0.29,
                        },
                    ],
                },
                enemyComps: [
                    {
                        comp: new Map([
                            [Role.Top, "allyHover"],
                            [Role.Jungle, "fillerJgl"],
                        ]),
                        weight: 0.6,
                    },
                    {
                        comp: new Map([
                            [Role.Middle, "allyHover"],
                            [Role.Jungle, "fillerJgl"],
                        ]),
                        weight: 0.4,
                    },
                ],
                // isAllyBanning = true keeps allyHover at full weight (hoveredEnemyKeys omitted)
            },
        );

        const bans = getBanSuggestions(dataset, targetSuggestions, unavailable, Role.Top, {
            dataset30Days: dataset,
            openRoleProbabilities: { [Role.Top]: 0.7 },
            hoveredOpposingChampionKeys: new Set(["allyHover"]),
        });

        expect(bans.find((b) => b.championKey === "allyHover")).toBeUndefined();
        const sionBan = bans.find((b) => b.championKey === "sion")!;
        const threat = sionBan.threats.find((t) => t.role === Role.Top)!;
        const b = threat.breakdown!;

        expect(
            threat.matchups!.reduce((sum, m) => sum + m.deltaPct, 0),
        ).toBeCloseTo(b.matchups, 12);
        expect(
            threat.synergies!.reduce((sum, s) => sum + s.deltaPct, 0),
        ).toBeCloseTo(b.synergy, 12);

        const hoverPair = threat.matchups!.find(
            (m) => m.championKey === "allyHover",
        )!;
        expect(hoverPair.isHovered).toBe(true);
        expect(hoverPair.directLaneProbability).toBeCloseTo(0.6, 12);
        expect(hoverPair.roleWeights).toEqual([
            { role: Role.Top, probability: expect.closeTo(0.6, 12) },
            { role: Role.Middle, probability: expect.closeTo(0.4, 12) },
        ]);

        const poppySyn = threat.synergies!.find(
            (s) => s.championKey === "poppy",
        )!;
        expect(poppySyn.roleWeights).toEqual([
            { role: Role.Support, probability: expect.closeTo(0.71, 12) },
            { role: Role.Jungle, probability: expect.closeTo(0.29, 12) },
        ]);
    });
});
