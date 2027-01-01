import { describe, expect, test } from "bun:test";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import { ratingToLogit, ratingToWinrate, sigmoid } from "../rating/ratings";
import { analyzeDraft, DraftResult } from "./analysis";
import {
    FLEX_MAX_COMPS,
    analyzeWeightedDraft,
    combineWeightedTeamCompPairs,
    selectWeightedTeamComps,
    serializeCompKey,
} from "./flex-weighting";
import { getSuggestions } from "./suggestions";

type SyntheticRoleSpec = {
    games: number;
    winrate?: number;
    banRate?: number;
};

function createSyntheticDataset(
    specs: Record<string, Partial<Record<Role, SyntheticRoleSpec>>>,
): Dataset {
    const championData: Dataset["championData"] = {};
    for (const [key, byRole] of Object.entries(specs)) {
        const statsByRole = Object.fromEntries(
            ROLES.map((role) => {
                const spec = byRole[role];
                const data = defaultChampionRoleData();
                if (spec && spec.games > 0) {
                    data.games = spec.games;
                    data.wins = spec.games * (spec.winrate ?? 0.5);
                    data.banRate = spec.banRate ?? 0;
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
        version: "test",
        date: "2027-01-01T00:00:00.000Z",
        championData,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

function setMatchup(
    dataset: Dataset,
    champA: string,
    roleA: Role,
    champB: string,
    roleB: Role,
    wrA: number,
    games: number,
) {
    dataset.championData[champA]!.statsByRole[roleA].matchup[roleB][champB] = {
        championKey: champB,
        wins: games * wrA,
        games,
    };
    dataset.championData[champB]!.statsByRole[roleB].matchup[roleA][champA] = {
        championKey: champA,
        wins: games * (1 - wrA),
        games,
    };
}

function setDuo(
    dataset: Dataset,
    champA: string,
    roleA: Role,
    champB: string,
    roleB: Role,
    wr: number,
    games: number,
) {
    dataset.championData[champA]!.statsByRole[roleA].synergy[roleB][champB] = {
        championKey: champB,
        wins: games * wr,
        games,
    };
    dataset.championData[champB]!.statsByRole[roleB].synergy[roleA][champA] = {
        championKey: champA,
        wins: games * wr,
        games,
    };
}

// Mirror of apps/frontend/src/components/common/ScoreBreakdownTooltip.tsx:getSlotScoreBreakdown
function mirrorSlotScoreBreakdown(
    draftResult: DraftResult,
    championKey: string,
) {
    const champResult = draftResult.allyChampionRating.championResults.find(
        (r) => r.championKey === championKey,
    );
    const baseRating = champResult?.rating ?? 0;
    const blindPickRating = champResult?.blindPickRating ?? 0;
    const matchupEntries = draftResult.matchupRating.matchupResults.filter(
        (r) =>
            r.championKeyA === championKey || r.championKeyB === championKey,
    );
    const duoEntries = draftResult.allyDuoRating.duoResults.filter(
        (r) =>
            r.championKeyA === championKey || r.championKeyB === championKey,
    );
    const matchupRating = matchupEntries.reduce((acc, r) => acc + r.rating, 0);
    const duoRating = duoEntries.reduce((acc, r) => acc + r.rating / 2, 0);
    const totalRating =
        baseRating + matchupRating + duoRating + blindPickRating;
    const totalLogit = ratingToLogit(totalRating);
    const draftScore = sigmoid(totalLogit) * 100;
    const secantScale =
        Math.abs(totalLogit) > 1e-9 ? (draftScore - 50) / totalLogit : 25;

    return {
        draftScore,
        breakdown: {
            base: ratingToLogit(baseRating) * secantScale,
            matchups: ratingToLogit(matchupRating) * secantScale,
            synergy: ratingToLogit(duoRating) * secantScale,
            blindPick: ratingToLogit(blindPickRating) * secantScale,
        },
        matchupDeltas: matchupEntries.map(
            (m) => ratingToLogit(m.rating) * secantScale,
        ),
        synergyDeltas: duoEntries.map(
            (d) => ratingToLogit(d.rating / 2) * secantScale,
        ),
    };
}

describe("selectWeightedTeamComps", () => {
    test("normalizes weights, applies 0.05 floor, and caps at maxComps = 6", () => {
        const raw: [Map<Role, string>, number][] = [
            [new Map([[Role.Top, "c1"]]), 0.25],
            [new Map([[Role.Jungle, "c2"]]), 0.2],
            [new Map([[Role.Middle, "c3"]]), 0.16],
            [new Map([[Role.Bottom, "c4"]]), 0.12],
            [new Map([[Role.Support, "c5"]]), 0.1],
            [
                new Map([
                    [Role.Top, "c6"],
                    [Role.Jungle, "c1"],
                ]),
                0.08,
            ],
            [
                new Map([
                    [Role.Top, "c7"],
                    [Role.Jungle, "c1"],
                ]),
                0.06,
            ],
            [new Map([[Role.Top, "c8"]]), 0.03], // below 0.05 floor
        ];

        const selected = selectWeightedTeamComps(raw);
        expect(selected.length).toBe(FLEX_MAX_COMPS);
        const sum = selected.reduce((s, x) => s + x.weight, 0);
        expect(sum).toBeCloseTo(1, 12);
        expect(
            selected.some((s) => s.comp.get(Role.Top) === "c8"),
        ).toBe(false);
        expect(
            selected.some((s) => s.comp.get(Role.Top) === "c7"),
        ).toBe(false);
    });

    test("falls back to top-1 when every comp is below minProb", () => {
        const raw: [Map<Role, string>, number][] = [
            [new Map([[Role.Top, "a"]]), 0.03],
            [new Map([[Role.Jungle, "b"]]), 0.02],
            [new Map([[Role.Middle, "c"]]), 0.01],
        ];
        const selected = selectWeightedTeamComps(raw, { minProb: 0.7 });
        expect(selected.length).toBe(1);
        expect(selected[0]!.comp.get(Role.Top)).toBe("a");
        expect(selected[0]!.weight).toBe(1);
    });

    test("applies requireFreeRole BEFORE FLEX_MAX_COMPS = 6 capping", () => {
        // First 7 comps all occupy Support; valid free-Support comps sit at indices 7 and 8.
        const raw: [Map<Role, string>, number][] = Array.from(
            { length: 7 },
            (_, i) => [
                new Map([
                    [Role.Support, `s${i}`],
                    [Role.Top, `t${i}`],
                ]),
                10 - i,
            ],
        );
        raw.push([new Map([[Role.Top, "freeA"]]), 2]);
        raw.push([new Map([[Role.Jungle, "freeB"]]), 1]);

        const selected = selectWeightedTeamComps(raw, {
            requireFreeRole: Role.Support,
        });

        expect(selected.length).toBe(2);
        expect(selected[0]!.comp.get(Role.Top)).toBe("freeA");
        expect(selected[0]!.weight).toBeCloseTo(2 / 3, 12);
        expect(selected[1]!.comp.get(Role.Jungle)).toBe("freeB");
        expect(selected[1]!.weight).toBeCloseTo(1 / 3, 12);
    });
});

describe("combineWeightedTeamCompPairs", () => {
    test("uses 1x1 fast path", () => {
        const team = new Map([[Role.Top, "a"]]);
        const enemy = new Map([[Role.Jungle, "b"]]);
        const pairs = combineWeightedTeamCompPairs(
            [{ comp: team, weight: 1 }],
            [{ comp: enemy, weight: 1 }],
        );
        expect(pairs.length).toBe(1);
        expect(pairs[0]!.team).toBe(team);
        expect(pairs[0]!.enemy).toBe(enemy);
        expect(pairs[0]!.weight).toBe(1);
    });

    test("caps joint pairs at maxComps = 6 and breaks equal-weight ties symmetrically", () => {
        const teamComps = [
            { comp: new Map([[Role.Top, "t1"]]), weight: 0.25 },
            { comp: new Map([[Role.Jungle, "t2"]]), weight: 0.25 },
            { comp: new Map([[Role.Middle, "t3"]]), weight: 0.25 },
            { comp: new Map([[Role.Bottom, "t4"]]), weight: 0.25 },
        ];
        const enemyComps = [
            { comp: new Map([[Role.Top, "e1"]]), weight: 0.5 },
            { comp: new Map([[Role.Jungle, "e2"]]), weight: 0.5 },
        ];

        const forward = combineWeightedTeamCompPairs(teamComps, enemyComps);
        const reverse = combineWeightedTeamCompPairs(enemyComps, teamComps);

        expect(forward.length).toBe(FLEX_MAX_COMPS);
        expect(reverse.length).toBe(FLEX_MAX_COMPS);
        expect(forward.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(1, 12);
        expect(reverse.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(1, 12);

        const toUnorderedSet = (
            pairs: ReturnType<typeof combineWeightedTeamCompPairs>,
        ) =>
            new Set(
                pairs.map((p) => {
                    const a = serializeCompKey(p.team);
                    const b = serializeCompKey(p.enemy);
                    return a <= b ? `${a}<>${b}` : `${b}<>${a}`;
                }),
            );
        expect(toUnorderedSet(forward)).toEqual(toUnorderedSet(reverse));
    });
});

describe("analyzeWeightedDraft & flex getSuggestions", () => {
    function createFlexDataset() {
        const ds = createSyntheticDataset({
            hero: {
                [Role.Top]: { games: 10000, winrate: 0.53 },
                [Role.Jungle]: { games: 10000, winrate: 0.51 },
                [Role.Middle]: { games: 10000, winrate: 0.5 },
            },
            allyFlex: {
                [Role.Jungle]: { games: 8000, winrate: 0.51 },
                [Role.Middle]: { games: 4000, winrate: 0.49 },
            },
            enemyFlex: {
                [Role.Top]: { games: 6000, winrate: 0.48 },
                [Role.Jungle]: { games: 4000, winrate: 0.54 },
            },
            enemyLock: {
                [Role.Support]: { games: 10000, winrate: 0.5 },
            },
            enemyHover: {
                [Role.Middle]: { games: 10000, winrate: 0.52 },
            },
            fillerTop: { [Role.Top]: { games: 30000, winrate: 0.5 } },
            fillerTop2: { [Role.Top]: { games: 30000, winrate: 0.5 } },
            fillerJgl: { [Role.Jungle]: { games: 30000, winrate: 0.5 } },
            fillerMid: { [Role.Middle]: { games: 30000, winrate: 0.5 } },
            fillerSup: { [Role.Support]: { games: 30000, winrate: 0.5 } },
        });

        // High-spread matchup and duo deltas to test exact target-secant projection.
        setMatchup(ds, "hero", Role.Top, "enemyFlex", Role.Top, 0.64, 3000);
        setMatchup(ds, "hero", Role.Top, "enemyFlex", Role.Jungle, 0.39, 3000);
        setMatchup(ds, "hero", Role.Top, "enemyLock", Role.Support, 0.57, 2500);
        setMatchup(ds, "hero", Role.Top, "enemyHover", Role.Middle, 0.7, 2000);

        setMatchup(ds, "hero", Role.Jungle, "enemyFlex", Role.Top, 0.58, 3000);
        setMatchup(
            ds,
            "hero",
            Role.Jungle,
            "enemyFlex",
            Role.Jungle,
            0.41,
            3000,
        );

        // Give enemyFlex a non-zero Top blind-pick risk via fillerTop counter.
        setMatchup(
            ds,
            "enemyFlex",
            Role.Top,
            "fillerTop",
            Role.Top,
            0.35,
            4000,
        );
        setMatchup(
            ds,
            "hero",
            Role.Top,
            "fillerTop2",
            Role.Top,
            0.34,
            4000,
        );
        setMatchup(
            ds,
            "hero",
            Role.Jungle,
            "fillerJgl",
            Role.Jungle,
            0.38,
            4000,
        );

        setDuo(ds, "hero", Role.Top, "allyFlex", Role.Jungle, 0.61, 2500);
        setDuo(ds, "hero", Role.Top, "allyFlex", Role.Middle, 0.43, 2500);

        return ds;
    }

    test("1x1 fast path is bit-identical to analyzeDraft", () => {
        const ds = createFlexDataset();
        const team = new Map([[Role.Top, "hero"]]);
        const enemy = new Map([[Role.Top, "enemyFlex"]]);
        const cfg = { blend30DaysBase: false, minPickratePct: 0 };

        const direct = analyzeDraft(ds, ds, team, enemy, cfg);
        const { draftResult, flexRoleWeights } = analyzeWeightedDraft(
            ds,
            ds,
            [{ team, enemy, weight: 1 }],
            cfg,
        );

        expect(draftResult.draftScore).toBe(direct.draftScore);
        expect(draftResult.winrate).toBe(direct.winrate);
        expect(draftResult.totalRating).toBe(direct.totalRating);
        expect(draftResult.breakdown.base).toBe(direct.breakdown.base);
        expect(draftResult.breakdown.matchups).toBe(direct.breakdown.matchups);
        expect(draftResult.breakdown.synergy).toBe(direct.breakdown.synergy);
        expect(draftResult.breakdown.blindPick).toBe(
            direct.breakdown.blindPick,
        );
        expect(flexRoleWeights).toEqual({});
    });

    test("preserves exact zero-sum symmetry (even on rank-6 tie) and totalRating identity", () => {
        const ds = createFlexDataset();
        const cfg = { blend30DaysBase: false, minPickratePct: 0 };
        const pairs = combineWeightedTeamCompPairs(
            [
                { comp: new Map([[Role.Top, "hero"]]), weight: 0.25 },
                { comp: new Map([[Role.Jungle, "hero"]]), weight: 0.25 },
                { comp: new Map([[Role.Middle, "hero"]]), weight: 0.25 },
                { comp: new Map([[Role.Top, "allyFlex"]]), weight: 0.25 },
            ],
            [
                { comp: new Map([[Role.Top, "enemyFlex"]]), weight: 0.5 },
                { comp: new Map([[Role.Jungle, "enemyFlex"]]), weight: 0.5 },
            ],
        );
        const flippedPairs = pairs.map((p) => ({
            team: p.enemy,
            enemy: p.team,
            weight: p.weight,
        }));

        const ally = analyzeWeightedDraft(ds, ds, pairs, cfg).draftResult;
        const opp = analyzeWeightedDraft(ds, ds, flippedPairs, cfg).draftResult;

        expect(ally.winrate + opp.winrate).toBeCloseTo(1, 12);
        expect(ally.draftScore + opp.draftScore).toBeCloseTo(100, 12);
        expect(ratingToWinrate(ally.totalRating) * 100).toBeCloseTo(
            ally.draftScore,
            12,
        );
        expect(ratingToWinrate(opp.totalRating) * 100).toBeCloseTo(
            opp.draftScore,
            12,
        );
    });

    test("target-secant slot projection matches avgSlotScore and additive pair sums to 1e-12", () => {
        const ds = createFlexDataset();
        const cfg = { blend30DaysBase: false, minPickratePct: 0 };
        const pairs = [
            {
                team: new Map([
                    [Role.Top, "hero"],
                    [Role.Jungle, "allyFlex"],
                ]),
                enemy: new Map([
                    [Role.Top, "enemyFlex"],
                    [Role.Support, "enemyLock"],
                ]),
                weight: 0.42,
            },
            {
                team: new Map([
                    [Role.Top, "hero"],
                    [Role.Middle, "allyFlex"],
                ]),
                enemy: new Map([
                    [Role.Top, "enemyFlex"],
                    [Role.Support, "enemyLock"],
                ]),
                weight: 0.18,
            },
            {
                team: new Map([
                    [Role.Top, "hero"],
                    [Role.Jungle, "allyFlex"],
                ]),
                enemy: new Map([
                    [Role.Jungle, "enemyFlex"],
                    [Role.Support, "enemyLock"],
                ]),
                weight: 0.28,
            },
            {
                team: new Map([
                    [Role.Top, "hero"],
                    [Role.Middle, "allyFlex"],
                ]),
                enemy: new Map([
                    [Role.Jungle, "enemyFlex"],
                    [Role.Support, "enemyLock"],
                ]),
                weight: 0.12,
            },
        ];

        const expectedAvgSlotScore = pairs.reduce((sum, p) => {
            const res = analyzeDraft(ds, ds, p.team, p.enemy, cfg);
            return sum + p.weight * mirrorSlotScoreBreakdown(res, "hero").draftScore;
        }, 0);

        const { draftResult, flexRoleWeights } = analyzeWeightedDraft(
            ds,
            ds,
            pairs,
            cfg,
            { focusChampionKey: "hero", focusRole: Role.Top },
        );
        const slot = mirrorSlotScoreBreakdown(draftResult, "hero");

        expect(slot.draftScore).toBeCloseTo(expectedAvgSlotScore, 12);
        const sumBreakdown =
            slot.breakdown.base +
            slot.breakdown.matchups +
            slot.breakdown.synergy +
            slot.breakdown.blindPick;
        expect(50 + sumBreakdown).toBeCloseTo(expectedAvgSlotScore, 12);
        expect(
            slot.matchupDeltas.reduce((s, d) => s + d, 0),
        ).toBeCloseTo(slot.breakdown.matchups, 12);
        expect(
            slot.synergyDeltas.reduce((s, d) => s + d, 0),
        ).toBeCloseTo(slot.breakdown.synergy, 12);
        expect(flexRoleWeights.ally?.allyFlex).toEqual([
            { role: Role.Jungle, probability: expect.closeTo(0.7, 12) },
            { role: Role.Middle, probability: expect.closeTo(0.3, 12) },
        ]);
        expect(flexRoleWeights.enemy?.enemyFlex).toEqual([
            { role: Role.Top, probability: expect.closeTo(0.6, 12) },
            { role: Role.Jungle, probability: expect.closeTo(0.4, 12) },
        ]);
    });

    test("getSuggestions weights 60% TOP / 40% JGL enemy flex, scales blindPick proportionally, and consolidates matchup rows", () => {
        const ds = createFlexDataset();
        const cfg = { blend30DaysBase: false, minPickratePct: 0 };
        const enemyComps = [
            { comp: new Map([[Role.Top, "enemyFlex"]]), weight: 0.6 },
            { comp: new Map([[Role.Jungle, "enemyFlex"]]), weight: 0.4 },
        ];

        const weighted = getSuggestions(ds, ds, new Map(), new Map(), cfg, {
            enemyComps,
            unavailableChampions: new Set(["enemyFlex"]),
        });
        const topOnly = analyzeDraft(
            ds,
            ds,
            new Map([[Role.Top, "hero"]]),
            new Map([[Role.Top, "enemyFlex"]]),
            cfg,
        );
        const jglOnly = analyzeDraft(
            ds,
            ds,
            new Map([[Role.Top, "hero"]]),
            new Map([[Role.Jungle, "enemyFlex"]]),
            cfg,
        );
        const heroTop = weighted.find(
            (s) => s.championKey === "hero" && s.role === Role.Top,
        )!;
        expect(heroTop.draftScore).toBeCloseTo(
            0.6 * topOnly.draftScore + 0.4 * jglOnly.draftScore,
            12,
        );
        // Top blind risk is 0 when enemyFlex is Top (0.60) and active when enemyFlex is Jgl (0.40).
        expect(heroTop.breakdown.blindPick).toBeCloseTo(
            0.4 * jglOnly.breakdown.blindPick,
            12,
        );
        expect(
            heroTop.draftResult.matchupRating.matchupResults.filter(
                (m) =>
                    m.championKeyA === "hero" &&
                    m.championKeyB === "enemyFlex",
            ).length,
        ).toBe(1);
        expect(heroTop.flexRoleWeights?.enemy?.enemyFlex).toEqual([
            { role: Role.Top, probability: expect.closeTo(0.6, 12) },
            { role: Role.Jungle, probability: expect.closeTo(0.4, 12) },
        ]);

        const heroJgl = weighted.find(
            (s) => s.championKey === "hero" && s.role === Role.Jungle,
        )!;
        const heroJglVsTop = analyzeDraft(
            ds,
            ds,
            new Map([[Role.Jungle, "hero"]]),
            new Map([[Role.Top, "enemyFlex"]]),
            cfg,
        );
        const heroJglVsJgl = analyzeDraft(
            ds,
            ds,
            new Map([[Role.Jungle, "hero"]]),
            new Map([[Role.Jungle, "enemyFlex"]]),
            cfg,
        );
        expect(heroJgl.breakdown.blindPick).toBeCloseTo(
            0.6 * heroJglVsTop.breakdown.blindPick,
            12,
        );
        expect(heroJgl.draftScore).toBeCloseTo(
            0.6 * heroJglVsTop.draftScore + 0.4 * heroJglVsJgl.draftScore,
            12,
        );
    });

    test("BUG-075 & BUG-074 guards: enemy hovers stay 0-invariant with enemyComps; locked ally roles excluded while hovered ally stays open", () => {
        const ds = createFlexDataset();
        const cfg = { blend30DaysBase: false, minPickratePct: 0 };

        const baseline = getSuggestions(ds, ds, new Map(), new Map(), cfg, {
            enemyComps: [
                { comp: new Map([[Role.Top, "enemyFlex"]]), weight: 0.6 },
                { comp: new Map([[Role.Jungle, "enemyFlex"]]), weight: 0.4 },
            ],
            unavailableChampions: new Set(["enemyFlex"]),
        });
        const withEnemyHoverStripped = getSuggestions(
            ds,
            ds,
            new Map(),
            new Map(),
            cfg,
            {
                enemyComps: [
                    {
                        comp: new Map([
                            [Role.Top, "enemyFlex"],
                            [Role.Middle, "enemyHover"],
                        ]),
                        weight: 0.6,
                    },
                    {
                        comp: new Map([
                            [Role.Jungle, "enemyFlex"],
                            [Role.Middle, "enemyHover"],
                        ]),
                        weight: 0.4,
                    },
                ],
                hoveredEnemyKeys: new Set(["enemyHover"]),
                unavailableChampions: new Set(["enemyFlex"]),
            },
        );

        const baseHero = baseline.find(
            (s) => s.championKey === "hero" && s.role === Role.Top,
        )!;
        const hoverHero = withEnemyHoverStripped.find(
            (s) => s.championKey === "hero" && s.role === Role.Top,
        )!;
        expect(hoverHero.draftScore).toBeCloseTo(baseHero.draftScore, 9);
        expect(hoverHero.breakdown.matchups).toBeCloseTo(
            baseHero.breakdown.matchups,
            9,
        );
        expect(hoverHero.breakdown.blindPick).toBeCloseTo(
            baseHero.breakdown.blindPick,
            9,
        );

        // BUG-074: Support is locked, Jungle is hovered (still open).
        const allyRes = getSuggestions(
            ds,
            ds,
            new Map([[Role.Support, "fillerSup"]]),
            new Map(),
            cfg,
            {
                lockedRoles: new Set([Role.Support]),
                unavailableChampions: new Set(["fillerSup", "enemyFlex"]),
                teamCompsByRole: {
                    [Role.Jungle]: [
                        { comp: new Map([[Role.Support, "fillerSup"]]), weight: 1 },
                    ],
                },
                enemyComps: [
                    { comp: new Map([[Role.Top, "enemyFlex"]]), weight: 0.6 },
                    { comp: new Map([[Role.Jungle, "enemyFlex"]]), weight: 0.4 },
                ],
            },
        );
        expect(allyRes.some((s) => s.role === Role.Support)).toBe(false);
        expect(
            allyRes.some(
                (s) => s.championKey === "hero" && s.role === Role.Jungle,
            ),
        ).toBe(true);
    });
});
