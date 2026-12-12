import { describe, expect, test } from "bun:test";
import {
    ROLES,
    Role,
    analyzeDraft,
    defaultChampionRoleData,
    ratingToLogit,
    type Dataset,
    type MetaFocus,
    type RoleLineup,
} from "../src/core-bridge";
import type { StoredMatch } from "../src/db";
import { createMulberry32 } from "../src/evaluation/bootstrap";
import {
    ShadowEvaluator,
    lineupsToMaps,
    shadowConfigFromMetaFocus,
} from "../src/shadow-evaluator";

function buildRichSyntheticDatasets(): {
    currentPatch: Dataset;
    thirtyDays: Dataset;
    champKeys: string[];
} {
    const specs: {
        key: string;
        roles: Partial<
            Record<Role, { currGames: number; currWr: number; fullGames: number; fullWr: number; banRate: number }>
        >;
    }[] = [
        // Mainstream champions across all 5 roles
        { key: "101", roles: { [Role.Top]: { currGames: 18000, currWr: 0.528, fullGames: 80000, fullWr: 0.515, banRate: 0.12 } } },
        { key: "102", roles: { [Role.Top]: { currGames: 24000, currWr: 0.505, fullGames: 95000, fullWr: 0.508, banRate: 0.25 } } },
        { key: "103", roles: { [Role.Top]: { currGames: 12000, currWr: 0.489, fullGames: 50000, fullWr: 0.495, banRate: 0.04 } } },
        // <1% PR high-WR niche Top pick
        { key: "104", roles: { [Role.Top]: { currGames: 320, currWr: 0.548, fullGames: 1800, fullWr: 0.542, banRate: 0.005 } } },
        // Heavily banned low-PR Top pick
        { key: "105", roles: { [Role.Top]: { currGames: 650, currWr: 0.531, fullGames: 3100, fullWr: 0.525, banRate: 0.58 } } },

        { key: "201", roles: { [Role.Jungle]: { currGames: 22000, currWr: 0.521, fullGames: 90000, fullWr: 0.518, banRate: 0.19 } } },
        { key: "202", roles: { [Role.Jungle]: { currGames: 15000, currWr: 0.502, fullGames: 65000, fullWr: 0.504, banRate: 0.07 } } },
        { key: "203", roles: { [Role.Jungle]: { currGames: 19000, currWr: 0.486, fullGames: 70000, fullWr: 0.491, banRate: 0.03 } } },
        // <1% PR Jungle
        { key: "204", roles: { [Role.Jungle]: { currGames: 250, currWr: 0.556, fullGames: 1200, fullWr: 0.539, banRate: 0.002 } } },

        { key: "301", roles: { [Role.Middle]: { currGames: 26000, currWr: 0.529, fullGames: 105000, fullWr: 0.522, banRate: 0.28 } } },
        { key: "302", roles: { [Role.Middle]: { currGames: 17000, currWr: 0.512, fullGames: 75000, fullWr: 0.51, banRate: 0.08 } } },
        { key: "303", roles: { [Role.Middle]: { currGames: 14000, currWr: 0.482, fullGames: 62000, fullWr: 0.489, banRate: 0.02 } } },
        // <1% PR Mid
        { key: "304", roles: { [Role.Middle]: { currGames: 180, currWr: 0.541, fullGames: 900, fullWr: 0.535, banRate: 0.001 } } },

        { key: "401", roles: { [Role.Bottom]: { currGames: 32000, currWr: 0.518, fullGames: 130000, fullWr: 0.516, banRate: 0.15 } } },
        { key: "402", roles: { [Role.Bottom]: { currGames: 21000, currWr: 0.506, fullGames: 85000, fullWr: 0.503, banRate: 0.05 } } },
        { key: "403", roles: { [Role.Bottom]: { currGames: 16000, currWr: 0.491, fullGames: 70000, fullWr: 0.494, banRate: 0.02 } } },
        // <1% PR Bot (0 games on current patch -> falls back to 30d)
        { key: "404", roles: { [Role.Bottom]: { currGames: 0, currWr: 0.5, fullGames: 1100, fullWr: 0.538, banRate: 0.003 } } },

        { key: "501", roles: { [Role.Support]: { currGames: 25000, currWr: 0.524, fullGames: 100000, fullWr: 0.52, banRate: 0.18 } } },
        { key: "502", roles: { [Role.Support]: { currGames: 18000, currWr: 0.509, fullGames: 72000, fullWr: 0.507, banRate: 0.09 } } },
        { key: "503", roles: { [Role.Support]: { currGames: 13000, currWr: 0.485, fullGames: 56000, fullWr: 0.488, banRate: 0.01 } } },
        // <1% PR Sup
        { key: "504", roles: { [Role.Support]: { currGames: 290, currWr: 0.551, fullGames: 1400, fullWr: 0.543, banRate: 0.004 } } },

        // Edge case: champion with 0 games across all roles
        { key: "999", roles: {} },
    ];

    const buildDataset = (isFull: boolean): Dataset => {
        const championData: Dataset["championData"] = {};
        for (const s of specs) {
            const statsByRole = Object.fromEntries(
                ROLES.map((r) => {
                    const data = defaultChampionRoleData();
                    const spec = s.roles[r];
                    if (spec) {
                        const games = isFull ? spec.fullGames : spec.currGames;
                        const wr = isFull ? spec.fullWr : spec.currWr;
                        data.games = games;
                        data.wins = games * wr;
                        data.banRate = spec.banRate;
                    }
                    return [r, data];
                }),
            ) as Dataset["championData"][string]["statsByRole"];

            championData[s.key] = {
                id: `Champ${s.key}`,
                key: s.key,
                name: `Champ ${s.key}`,
                i18n: {},
                statsByRole,
            };
        }

        return {
            version: isFull ? "30" : "16.24.1",
            date: "2026-12-10T12:00:00.000Z",
            championData,
            itemData: {},
            runeData: {},
            runePathData: {},
            statShardData: {},
            summonerSpellData: {},
        };
    };

    const currentPatch = buildDataset(false);
    const thirtyDays = buildDataset(true);

    // Populate realistic asymmetric/pooled matchups and synergies on thirtyDays
    const setMatchup = (
        kA: string,
        rA: Role,
        kB: string,
        rB: Role,
        games: number,
        wrA: number,
    ) => {
        thirtyDays.championData[kA]!.statsByRole[rA].matchup[rB][kB] = {
            championKey: kB,
            games,
            wins: games * wrA,
        };
        thirtyDays.championData[kB]!.statsByRole[rB].matchup[rA][kA] = {
            championKey: kA,
            games: Math.round(games * 0.96),
            wins: Math.round(games * 0.96) * (1 - wrA + 0.01),
        };
    };

    const setDuo = (
        kA: string,
        rA: Role,
        kB: string,
        rB: Role,
        games: number,
        wr: number,
    ) => {
        thirtyDays.championData[kA]!.statsByRole[rA].synergy[rB][kB] = {
            championKey: kB,
            games,
            wins: games * wr,
        };
        thirtyDays.championData[kB]!.statsByRole[rB].synergy[rA][kA] = {
            championKey: kA,
            games: Math.round(games * 0.98),
            wins: Math.round(games * 0.98) * wr,
        };
    };

    setMatchup("101", Role.Top, "102", Role.Top, 4200, 0.545);
    setMatchup("104", Role.Top, "102", Role.Top, 280, 0.56);
    setMatchup("301", Role.Middle, "303", Role.Middle, 5100, 0.555);
    setMatchup("301", Role.Middle, "202", Role.Jungle, 6000, 0.525);
    setMatchup("401", Role.Bottom, "502", Role.Support, 4800, 0.482);
    setMatchup("105", Role.Top, "504", Role.Support, 120, 0.53);

    setDuo("401", Role.Bottom, "501", Role.Support, 7500, 0.542);
    setDuo("404", Role.Bottom, "504", Role.Support, 95, 0.57);
    setDuo("201", Role.Jungle, "301", Role.Middle, 6400, 0.538);
    setDuo("101", Role.Top, "201", Role.Jungle, 4100, 0.529);
    setDuo("104", Role.Top, "204", Role.Jungle, 45, 0.55);

    return {
        currentPatch,
        thirtyDays,
        champKeys: specs.map((s) => s.key),
    };
}

describe("ShadowEvaluator Parity vs Real packages/core analyzeDraft (< 1e-12)", () => {
    const { currentPatch, thirtyDays } = buildRichSyntheticDatasets();
    const shadow = new ShadowEvaluator(currentPatch, thirtyDays);

    const drafts: { name: string; blue: RoleLineup; red: RoleLineup }[] = [
        {
            name: "Mainstream 5v5",
            blue: {
                [Role.Top]: "101",
                [Role.Jungle]: "201",
                [Role.Middle]: "301",
                [Role.Bottom]: "401",
                [Role.Support]: "501",
            },
            red: {
                [Role.Top]: "102",
                [Role.Jungle]: "202",
                [Role.Middle]: "303",
                [Role.Bottom]: "402",
                [Role.Support]: "502",
            },
        },
        {
            name: "<1% PR niche vs mainstream + banned",
            blue: {
                [Role.Top]: "104",
                [Role.Jungle]: "204",
                [Role.Middle]: "304",
                [Role.Bottom]: "404",
                [Role.Support]: "504",
            },
            red: {
                [Role.Top]: "105",
                [Role.Jungle]: "203",
                [Role.Middle]: "302",
                [Role.Bottom]: "403",
                [Role.Support]: "503",
            },
        },
        {
            name: "Edge case 0-game champion & dataset-missing champion",
            blue: {
                [Role.Top]: "999",
                [Role.Jungle]: "201",
                [Role.Middle]: "302",
                [Role.Bottom]: "401",
                [Role.Support]: "502",
            },
            red: {
                [Role.Top]: "103",
                [Role.Jungle]: "202",
                [Role.Middle]: "missing_champ",
                [Role.Bottom]: "404",
                [Role.Support]: "501",
            },
        },
    ];

    const presets: MetaFocus[] = ["meta", "balanced", "pocket"];

    for (const metaFocus of presets) {
        for (const blend30DaysBase of [false, true]) {
            test(`exact parity (< 1e-12) for metaFocus="${metaFocus}", blend30DaysBase=${blend30DaysBase}`, () => {
                const shadowCfg = shadowConfigFromMetaFocus(
                    metaFocus,
                    blend30DaysBase,
                );
                let maxAbsDiff = 0;

                // Build StoredMatch array to also test compiled batch path
                const storedMatches: StoredMatch[] = [];

                for (let idx = 0; idx < drafts.length; idx++) {
                    const d = drafts[idx]!;
                    const { blue, red } = lineupsToMaps(d.blue, d.red);

                    const coreRes = analyzeDraft(
                        currentPatch,
                        thirtyDays,
                        blue,
                        red,
                        { metaFocus, blend30DaysBase },
                    );
                    const shadowRes = shadow.evaluateDraft(
                        blue,
                        red,
                        shadowCfg,
                    );

                    const coreTotalLogit = ratingToLogit(coreRes.totalRating);
                    const diffs = [
                        Math.abs(shadowRes.totalLogit - coreTotalLogit),
                        Math.abs(shadowRes.winrate - coreRes.winrate),
                        Math.abs(shadowRes.draftScore - coreRes.draftScore),
                        Math.abs(shadowRes.breakdown.base - coreRes.breakdown.base),
                        Math.abs(
                            shadowRes.breakdown.matchups -
                                coreRes.breakdown.matchups,
                        ),
                        Math.abs(
                            shadowRes.breakdown.synergy -
                                coreRes.breakdown.synergy,
                        ),
                        Math.abs(
                            shadowRes.breakdown.blindPick -
                                coreRes.breakdown.blindPick,
                        ),
                    ];
                    for (const diff of diffs) {
                        expect(diff).toBeLessThan(1e-12);
                        if (diff > maxAbsDiff) maxAbsDiff = diff;
                    }
                    expect(shadowRes.breakdown.blindPick).toBe(0);
                    expect(coreRes.breakdown.blindPick).toBe(0);

                    // Verify zero-sum swap symmetry
                    const swappedCore = analyzeDraft(
                        currentPatch,
                        thirtyDays,
                        red,
                        blue,
                        { metaFocus, blend30DaysBase },
                    );
                    const swappedShadow = shadow.evaluateDraft(
                        red,
                        blue,
                        shadowCfg,
                    );
                    expect(
                        Math.abs(
                            coreRes.winrate + swappedCore.winrate - 1.0,
                        ),
                    ).toBeLessThan(1e-12);
                    expect(
                        Math.abs(
                            shadowRes.winrate + swappedShadow.winrate - 1.0,
                        ),
                    ).toBeLessThan(1e-12);

                    storedMatches.push({
                        matchId: `PARITY_${idx}`,
                        region: "euw1",
                        seedTier: "EMERALD",
                        gameVersion: "16.24.1.100",
                        gameStartTs: 1790000000000 + idx * 1000,
                        gameDuration: 1800,
                        blueWin: 1,
                        blueLineup: d.blue,
                        redLineup: d.red,
                        blueTeamJson: "[]",
                        redTeamJson: "[]",
                    });
                }

                // Verify compiled batch evaluator ALSO matches real analyzeDraft < 1e-12
                const compiled = shadow.compileMatches(storedMatches);
                const batch = shadow.predictBatchCompiled(compiled, shadowCfg);
                for (let idx = 0; idx < drafts.length; idx++) {
                    const { blue, red } = lineupsToMaps(
                        drafts[idx]!.blue,
                        drafts[idx]!.red,
                    );
                    const coreRes = analyzeDraft(
                        currentPatch,
                        thirtyDays,
                        blue,
                        red,
                        { metaFocus, blend30DaysBase },
                    );
                    expect(
                        Math.abs(batch.probs[idx]! - coreRes.winrate),
                    ).toBeLessThan(1e-12);
                    expect(
                        Math.abs(
                            batch.logits[idx]! -
                                ratingToLogit(coreRes.totalRating),
                        ),
                    ).toBeLessThan(1e-12);
                }

                expect(maxAbsDiff).toBeLessThan(1e-12);
            });
        }
    }

    test("partial draft blindPick parity (< 1e-12)", () => {
        const shadowCfg = shadowConfigFromMetaFocus("balanced", false);
        const blue = new Map<Role, string>([
            [Role.Top, "101"],
            [Role.Middle, "301"],
        ]);
        const red = new Map<Role, string>([[Role.Jungle, "202"]]);

        const coreRes = analyzeDraft(currentPatch, thirtyDays, blue, red, {
            metaFocus: "balanced",
            blend30DaysBase: false,
        });
        const shadowRes = shadow.evaluateDraft(blue, red, shadowCfg);

        expect(Math.abs(shadowRes.winrate - coreRes.winrate)).toBeLessThan(
            1e-12,
        );
        expect(
            Math.abs(
                shadowRes.breakdown.blindPick - coreRes.breakdown.blindPick,
            ),
        ).toBeLessThan(1e-12);
        expect(Math.abs(coreRes.breakdown.blindPick)).toBeGreaterThan(0);
    });

    test("compiled batch evaluation scores 50,000 matches in < 150 ms", () => {
        const rng = createMulberry32(42);
        const tops = ["101", "102", "103", "104", "105"];
        const jgs = ["201", "202", "203", "204"];
        const mids = ["301", "302", "303", "304"];
        const bots = ["401", "402", "403", "404"];
        const sups = ["501", "502", "503", "504"];

        const pickTwo = (pool: string[]) => {
            const i = Math.floor(rng() * pool.length);
            let j = Math.floor(rng() * pool.length);
            if (j === i) j = (i + 1) % pool.length;
            return [pool[i]!, pool[j]!] as const;
        };

        const matches: StoredMatch[] = new Array(50_000);
        for (let m = 0; m < 50_000; m++) {
            const [bt, rt] = pickTwo(tops);
            const [bj, rj] = pickTwo(jgs);
            const [bm, rm] = pickTwo(mids);
            const [bb, rb] = pickTwo(bots);
            const [bs, rs] = pickTwo(sups);
            matches[m] = {
                matchId: `PERF_${m}`,
                region: "euw1",
                seedTier: "EMERALD",
                gameVersion: "16.24.1.100",
                gameStartTs: 1790000000000 + m,
                gameDuration: 1800,
                blueWin: (m % 2) as 0 | 1,
                blueLineup: {
                    [Role.Top]: bt,
                    [Role.Jungle]: bj,
                    [Role.Middle]: bm,
                    [Role.Bottom]: bb,
                    [Role.Support]: bs,
                },
                redLineup: {
                    [Role.Top]: rt,
                    [Role.Jungle]: rj,
                    [Role.Middle]: rm,
                    [Role.Bottom]: rb,
                    [Role.Support]: rs,
                },
                blueTeamJson: "[]",
                redTeamJson: "[]",
            };
        }

        const cfg = shadowConfigFromMetaFocus("balanced", false);
        const compiled = shadow.compileMatches(matches);
        // Warm cache once (pair matrices + base tables)
        shadow.predictBatchCompiled(compiled, cfg);

        // Measure pure 50,000-match scoring speed with new basePriorGames (recomputes base logits)
        const tunedCfg = { ...cfg, basePriorGames: 1200, temperature: 0.72 };
        const t0 = performance.now();
        const res = shadow.predictBatchCompiled(compiled, tunedCfg);
        const elapsedMs = performance.now() - t0;

        expect(res.probs.length).toBe(50_000);
        expect(elapsedMs).toBeLessThan(150);
    });
});
