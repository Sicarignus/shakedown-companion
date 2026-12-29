import { describe, expect, test } from "bun:test";
import { analyzeDraft, AnalyzeDraftConfig } from "./analysis";
import { getPairCalibration, getRoleTierAvgWinrates } from "./calibration";
import {
    BASE_COMPONENT_WEIGHT,
    BLEND_30_DAYS_PRIOR_GAMES,
    GLOBAL_LOGIT_TEMPERATURE,
    MATCHUP_COMPONENT_WEIGHT,
    PAIR_RELIABILITY_K_CROSS,
    PAIR_RELIABILITY_K_LANE,
    SYNERGY_COMPONENT_WEIGHT,
    computeEffectiveBaseLogit,
    getEffectiveInteractionDamping,
    getEffectivePickratePct,
    getPairReliability,
} from "./scoring";
import {
    SCALING_BUCKET_GAMMA,
    buildLaneBoardRows,
    computeSmoothedScalingCurve,
    extractDraftInsights,
    ratingToDeltaScore,
} from "./analysis-view";
import {
    filterSuggestionsByPickrate,
    getSuggestions,
    isExactHoveredMatch,
    toHoverSlotKey,
} from "./suggestions";
import { Dataset, removeRankBias } from "../models/dataset/Dataset";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Role } from "../models/Role";
import { logit, ratingToLogit, sigmoid } from "../rating/ratings";
import { CALIBRATED_DRAFT_PARAMS } from "../risk/risk-level";
import predictRoles, {
    getTeamComps,
    predictConditionalRolesForTeam,
} from "../role/role-predictor";

const BALANCED_CONFIG: AnalyzeDraftConfig = {
    blend30DaysBase: false,
    minPickratePct: 0,
};

function createSyntheticDataset(
    specs: Record<
        string,
        Partial<Record<Role, { games: number; winrate: number; banRate?: number }>>
    >,
): Dataset {
    const championData: Dataset["championData"] = {};
    for (const [key, byRole] of Object.entries(specs)) {
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((role) => {
                const data = defaultChampionRoleData();
                const spec = byRole[role as Role];
                if (spec) {
                    data.games = spec.games;
                    data.wins = spec.games * spec.winrate;
                    if (spec.banRate !== undefined) {
                        data.banRate = spec.banRate;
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
        version: "test",
        date: "",
        championData,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

describe("Shakedown statistical improvements", () => {
    test("54% winrate at 5% pickrate outranks 55% winrate ultra-low <0.25% PR outlier", () => {
        // Total role games = 200,000 => match pickrate = (games / 200000) * 200
        // ultraLowOtp has 150 games (0.15% match PR < 0.25% trust center), meta has 5,000 games (5% match PR)
        const dataset = createSyntheticDataset({
            filler: { [Role.Middle]: { games: 194850, winrate: 0.5 } },
            ultraLowOtp: { [Role.Middle]: { games: 150, winrate: 0.55 } },
            meta: { [Role.Middle]: { games: 5000, winrate: 0.54 } },
        });

        const suggestions = getSuggestions(
            dataset,
            dataset,
            new Map(),
            new Map(),
            BALANCED_CONFIG,
        );

        const metaIdx = suggestions.findIndex(
            (s) => s.championKey === "meta" && s.role === Role.Middle,
        );
        const otpIdx = suggestions.findIndex(
            (s) => s.championKey === "ultraLowOtp" && s.role === Role.Middle,
        );
        expect(metaIdx).toBeLessThan(otpIdx);
        expect(suggestions[metaIdx]!.draftResult.winrate).toBeGreaterThan(
            suggestions[otpIdx]!.draftResult.winrate,
        );
    });

    test("54.09% winrate at 1.5% pickrate outranks 51.21% at 2.8% under calibrated model", () => {
        // Total role games = 2,000,000 => match pickrate = (games / 2000000) * 200
        // 1.5% match PR = 15,000 games, 2.8% match PR = 28,000 games
        const dataset = createSyntheticDataset({
            filler: { [Role.Jungle]: { games: 1957000, winrate: 0.5 } },
            highWr: { [Role.Jungle]: { games: 15000, winrate: 0.5409 } },
            lowerWr: { [Role.Jungle]: { games: 28000, winrate: 0.5121 } },
        });

        const suggestions = getSuggestions(
            dataset,
            dataset,
            new Map(),
            new Map(),
            BALANCED_CONFIG,
        );
        const highWrIdx = suggestions.findIndex(
            (s) => s.championKey === "highWr" && s.role === Role.Jungle,
        );
        const lowerWrIdx = suggestions.findIndex(
            (s) => s.championKey === "lowerWr" && s.role === Role.Jungle,
        );
        expect(highWrIdx).toBeLessThan(lowerWrIdx);
        expect(suggestions[highWrIdx]!.winrate).toBeCloseTo(0.5409, 4);
    });

    test("high-WR 3% pick outranks lower-WR staple while negative-WR high-PR traps stay below 50%", () => {
        // Total role games = 200,000 => match pickrate = (games / 200000) * 200
        const dataset = createSyntheticDataset({
            filler: { [Role.Middle]: { games: 173060, winrate: 0.5 } },
            staple: { [Role.Middle]: { games: 11040, winrate: 0.5139 } }, // 11.04% PR
            niche: { [Role.Middle]: { games: 3050, winrate: 0.5231 } }, // 3.05% PR
            trapHighPr: { [Role.Middle]: { games: 12850, winrate: 0.4843 } }, // 12.85% PR, <50% WR
        });

        const suggestions = getSuggestions(
            dataset,
            dataset,
            new Map(),
            new Map(),
            BALANCED_CONFIG,
        );
        const stapleIdx = suggestions.findIndex(
            (s) => s.championKey === "staple",
        );
        const nicheIdx = suggestions.findIndex(
            (s) => s.championKey === "niche",
        );
        const trapIdx = suggestions.findIndex(
            (s) => s.championKey === "trapHighPr",
        );
        expect(nicheIdx).toBeLessThan(stapleIdx);
        expect(suggestions[trapIdx]!.draftResult.winrate).toBeLessThan(0.5);
    });

    test("sub-50% high-pickrate champion (Kai'Sa archetype) stays below 50% and outranks deeply negative pick", () => {
        // Total role games = 200,000 => match pickrate = (games / 200000) * 200
        const dataset = createSyntheticDataset({
            filler: { [Role.Bottom]: { games: 165290, winrate: 0.5 } },
            kaisaLike: { [Role.Bottom]: { games: 21820, winrate: 0.4979 } }, // 21.82% PR
            leeLike: { [Role.Bottom]: { games: 12890, winrate: 0.4843 } }, // 12.89% PR
        });

        const suggestions = getSuggestions(
            dataset,
            dataset,
            new Map(),
            new Map(),
            BALANCED_CONFIG,
        );
        const kaisaIdx = suggestions.findIndex(
            (s) => s.championKey === "kaisaLike",
        );
        const leeIdx = suggestions.findIndex(
            (s) => s.championKey === "leeLike",
        );
        expect(kaisaIdx).toBeLessThan(leeIdx);
        expect(suggestions[kaisaIdx]!.draftResult.winrate).toBeLessThan(0.502);
        expect(suggestions[leeIdx]!.draftResult.winrate).toBeLessThan(0.495);
    });

    test("calibrated params override in AnalyzeDraftConfig supports heavy meta-damping diagnostics", () => {
        const dataset = createSyntheticDataset({
            filler: { [Role.Middle]: { games: 185910, winrate: 0.5 } },
            staple: { [Role.Middle]: { games: 11040, winrate: 0.5139 } },
            niche: { [Role.Middle]: { games: 3050, winrate: 0.5231 } },
        });

        const heavyMeta = getSuggestions(
            dataset,
            dataset,
            new Map(),
            new Map(),
            {
                ...BALANCED_CONFIG,
                params: {
                    pickrateRefPct: 3.0,
                    pickrateExponent: 1.5,
                    lowPickratePenalty: 4.5,
                    metaPresenceBonus: 3.0,
                },
            },
        );
        const stapleIdx = heavyMeta.findIndex(
            (s) => s.championKey === "staple",
        );
        const nicheIdx = heavyMeta.findIndex(
            (s) => s.championKey === "niche",
        );
        expect(stapleIdx).toBeLessThan(nicheIdx);
    });

    test("bad low-pickrate champion is never boosted above solid meta champion", () => {
        const dataset = createSyntheticDataset({
            filler: { [Role.Middle]: { games: 190000, winrate: 0.5 } },
            meta: { [Role.Middle]: { games: 9800, winrate: 0.485 } },
            troll: { [Role.Middle]: { games: 200, winrate: 0.42 } },
        });

        const suggestions = getSuggestions(
            dataset,
            dataset,
            new Map(),
            new Map(),
            BALANCED_CONFIG,
        );

        const metaIdx = suggestions.findIndex(
            (s) => s.championKey === "meta" && s.role === Role.Middle,
        );
        const trollIdx = suggestions.findIndex(
            (s) => s.championKey === "troll" && s.role === Role.Middle,
        );
        expect(metaIdx).toBeLessThan(trollIdx);
    });

    test("blend30DaysBase defaults to true in core and explicit false uses current patch only", () => {
        const currentPatch = createSyntheticDataset({
            filler: { [Role.Middle]: { games: 190000, winrate: 0.5 } },
            buffed: { [Role.Middle]: { games: 10000, winrate: 0.53 } },
        });
        const old30Days = createSyntheticDataset({
            filler: { [Role.Middle]: { games: 190000, winrate: 0.5 } },
            buffed: { [Role.Middle]: { games: 10000, winrate: 0.46 } },
        });

        const defaultBlended = analyzeDraft(
            currentPatch,
            old30Days,
            new Map([[Role.Middle, "buffed"]]),
            new Map(),
        );
        const explicitBlended = analyzeDraft(
            currentPatch,
            old30Days,
            new Map([[Role.Middle, "buffed"]]),
            new Map(),
            { ...BALANCED_CONFIG, blend30DaysBase: true },
        );
        const pureCurrent = analyzeDraft(
            currentPatch,
            old30Days,
            new Map([[Role.Middle, "buffed"]]),
            new Map(),
            BALANCED_CONFIG,
        );

        expect(defaultBlended.winrate).toBeCloseTo(explicitBlended.winrate, 10);
        expect(pureCurrent.winrate).toBeGreaterThan(0.5);
        expect(pureCurrent.winrate).toBeGreaterThan(defaultBlended.winrate);
    });

    test("Blend Last 30 Days uses 3000 pseudo-game prior to damp Day-1 spikes in both Draft Analysis and Suggestions", () => {
        expect(BLEND_30_DAYS_PRIOR_GAMES).toBe(3000);

        const day1Dataset = createSyntheticDataset({
            filler: { [Role.Bottom]: { games: 50000, winrate: 0.5 } },
            yasuo_spike: { [Role.Bottom]: { games: 553, winrate: 0.568 } },
            stable_staple: { [Role.Bottom]: { games: 1500, winrate: 0.528 } },
        });
        const full30Days = createSyntheticDataset({
            filler: { [Role.Bottom]: { games: 500000, winrate: 0.5 } },
            yasuo_spike: { [Role.Bottom]: { games: 6000, winrate: 0.5 } },
            stable_staple: { [Role.Bottom]: { games: 30000, winrate: 0.525 } },
        });

        // With blend disabled, Day-1 553-game 56.8% spike scores noticeably higher than with 3000-game 30d blend
        const unblendedSpike = analyzeDraft(
            day1Dataset,
            full30Days,
            new Map([[Role.Bottom, "yasuo_spike"]]),
            new Map(),
            BALANCED_CONFIG,
        );
        const blendedSpike = analyzeDraft(
            day1Dataset,
            full30Days,
            new Map([[Role.Bottom, "yasuo_spike"]]),
            new Map(),
            { ...BALANCED_CONFIG, blend30DaysBase: true },
        );
        // Verify calibrated damping: blended winrate pulls strongly down toward ~50.8% from ~54% unblended
        expect(blendedSpike.draftScore).toBeLessThan(
            unblendedSpike.draftScore - 1.0,
        );
        expect(blendedSpike.draftScore).toBeLessThan(51.5);

        // And suggestions list reflects the exact same 3000 pseudo-game blending: stable_staple outranks spiked Day-1 Yasuo Bot
        const suggestionsBlended = getSuggestions(
            day1Dataset,
            full30Days,
            new Map(),
            new Map(),
            { ...BALANCED_CONFIG, blend30DaysBase: true, minPickratePct: 0 },
        );
        const stapleIdx = suggestionsBlended.findIndex(
            (s) => s.championKey === "stable_staple" && s.role === Role.Bottom,
        );
        const spikeIdx = suggestionsBlended.findIndex(
            (s) => s.championKey === "yasuo_spike" && s.role === Role.Bottom,
        );
        expect(stapleIdx).toBeGreaterThanOrEqual(0);
        expect(stapleIdx).toBeLessThan(spikeIdx);

        // Verify exact logit weight directly matches 3000 pseudo-games cap even when 30d has 50,000 games
        const params = CALIBRATED_DRAFT_PARAMS;
        const atCap = computeEffectiveBaseLogit(
            553 * 0.568,
            553,
            30000 * 0.5,
            30000,
            2.0,
            params,
            true,
            0.5,
        );
        const manual3000 = computeEffectiveBaseLogit(
            553 * 0.568 + 3000 * 0.5,
            553 + 3000,
            0,
            0,
            2.0,
            params,
            false,
            0.5,
        );
        expect(atCap).toBeCloseTo(manual3000, 10);
    });

    test("zero-sum calibration removes asymmetric m2 matchup inflation", () => {
        const dataset = createSyntheticDataset({
            singed: { [Role.Middle]: { games: 1000, winrate: 0.5 } },
            ahri: { [Role.Middle]: { games: 50000, winrate: 0.5 } },
            syndra: { [Role.Middle]: { games: 50000, winrate: 0.5 } },
        });

        // Simulate m1=50% for Singed vs Ahri/Syndra, but m2=46% (1-m2=54%!) on enemy side
        const singedMid = dataset.championData.singed!.statsByRole[Role.Middle];
        const ahriMid = dataset.championData.ahri!.statsByRole[Role.Middle];
        const syndraMid = dataset.championData.syndra!.statsByRole[Role.Middle];

        singedMid.matchup[Role.Middle].ahri = {
            championKey: "ahri",
            games: 1000,
            wins: 500,
        };
        singedMid.matchup[Role.Middle].syndra = {
            championKey: "syndra",
            games: 1000,
            wins: 500,
        };
        ahriMid.matchup[Role.Middle].singed = {
            championKey: "singed",
            games: 1000,
            wins: 460,
        };
        syndraMid.matchup[Role.Middle].singed = {
            championKey: "singed",
            games: 1000,
            wins: 460,
        };
        ahriMid.matchup[Role.Middle].syndra = {
            championKey: "syndra",
            games: 10000,
            wins: 5000,
        };
        syndraMid.matchup[Role.Middle].ahri = {
            championKey: "ahri",
            games: 10000,
            wins: 5000,
        };

        const vsAhri = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Middle, "singed"]]),
            new Map([[Role.Middle, "ahri"]]),
            BALANCED_CONFIG,
        );

        // After zero-sum centering, Singed's uniform +2% phantom bias cancels out
        expect(Math.abs(vsAhri.matchupRating.totalRating)).toBeLessThan(0.5);
    });

    test("lane matchups weigh more than cross-map support vs top matchups", () => {
        const dataset = createSyntheticDataset({
            midA: { [Role.Middle]: { games: 20000, winrate: 0.5 } },
            midB: { [Role.Middle]: { games: 20000, winrate: 0.5 } },
            topA: { [Role.Top]: { games: 20000, winrate: 0.5 } },
            supB: { [Role.Support]: { games: 20000, winrate: 0.5 } },
            fillerMid: { [Role.Middle]: { games: 100000, winrate: 0.5 } },
            fillerTop: { [Role.Top]: { games: 100000, winrate: 0.5 } },
            fillerSup: { [Role.Support]: { games: 100000, winrate: 0.5 } },
        });

        const midA = dataset.championData.midA!.statsByRole[Role.Middle];
        const midB = dataset.championData.midB!.statsByRole[Role.Middle];
        const topA = dataset.championData.topA!.statsByRole[Role.Top];
        const supB = dataset.championData.supB!.statsByRole[Role.Support];
        const fillerMid =
            dataset.championData.fillerMid!.statsByRole[Role.Middle];
        const fillerTop = dataset.championData.fillerTop!.statsByRole[Role.Top];
        const fillerSup =
            dataset.championData.fillerSup!.statsByRole[Role.Support];

        // Neutral matchups against large filler pool so each champion's baseline mean is ~0
        for (const [k, champ] of [
            ["midA", midA],
            ["midB", midB],
        ] as const) {
            champ.matchup[Role.Middle].fillerMid = {
                championKey: "fillerMid",
                games: 5000,
                wins: 2500,
            };
            fillerMid.matchup[Role.Middle][k] = {
                championKey: k,
                games: 5000,
                wins: 2500,
            };
        }
        topA.matchup[Role.Top].fillerTop = {
            championKey: "fillerTop",
            games: 5000,
            wins: 2500,
        };
        fillerTop.matchup[Role.Top].topA = {
            championKey: "topA",
            games: 5000,
            wins: 2500,
        };
        supB.matchup[Role.Support].fillerSup = {
            championKey: "fillerSup",
            games: 5000,
            wins: 2500,
        };
        fillerSup.matchup[Role.Support].supB = {
            championKey: "supB",
            games: 5000,
            wins: 2500,
        };

        // Give both MidA-vs-MidB and TopA-vs-SupB the exact same raw +5% matchup edge
        midA.matchup[Role.Middle].midB = {
            championKey: "midB",
            games: 5000,
            wins: 2750,
        };
        midB.matchup[Role.Middle].midA = {
            championKey: "midA",
            games: 5000,
            wins: 2250,
        };
        topA.matchup[Role.Support].supB = {
            championKey: "supB",
            games: 5000,
            wins: 2750,
        };
        supB.matchup[Role.Top].topA = {
            championKey: "topA",
            games: 5000,
            wins: 2250,
        };

        const laneResult = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Middle, "midA"]]),
            new Map([[Role.Middle, "midB"]]),
            BALANCED_CONFIG,
        );
        const crossResult = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Top, "topA"]]),
            new Map([[Role.Support, "supB"]]),
            BALANCED_CONFIG,
        );

        expect(laneResult.matchupRating.totalRating).toBeGreaterThan(
            crossResult.matchupRating.totalRating * 1.4,
        );
    });

    test("ally and opponent draft analysis remain strictly zero-sum symmetric", () => {
        const dataset = createSyntheticDataset({
            aTop: { [Role.Top]: { games: 40000, winrate: 0.51 } },
            aMid: { [Role.Middle]: { games: 8000, winrate: 0.53 } },
            eTop: { [Role.Top]: { games: 30000, winrate: 0.49 } },
            eSup: { [Role.Support]: { games: 60000, winrate: 0.52 } },
        });
        const ally = new Map<Role, string>([
            [Role.Top, "aTop"],
            [Role.Middle, "aMid"],
        ]);
        const enemy = new Map<Role, string>([
            [Role.Top, "eTop"],
            [Role.Support, "eSup"],
        ]);

        const allyAnalysis = analyzeDraft(
            dataset,
            dataset,
            ally,
            enemy,
            BALANCED_CONFIG,
        );
        const enemyAnalysis = analyzeDraft(
            dataset,
            dataset,
            enemy,
            ally,
            BALANCED_CONFIG,
        );

        expect(allyAnalysis.totalRating + enemyAnalysis.totalRating).toBeCloseTo(
            0,
            6,
        );
        expect(allyAnalysis.winrate + enemyAnalysis.winrate).toBeCloseTo(1, 6);
    });

    test("removeRankBias and predictRoles safely handle 0-game champions without NaN", () => {
        const dataset = createSyntheticDataset({
            a: { [Role.Middle]: { games: 1000, winrate: 0.52 } },
            empty: {},
        });
        removeRankBias(dataset);
        expect(
            Number.isNaN(dataset.championData.empty!.statsByRole[Role.Top].wins),
        ).toBe(false);

        const comps = getTeamComps([dataset.championData.empty!]);
        const roles = predictRoles(comps);
        const emptyMap = roles.get("empty");
        expect(emptyMap).toBeDefined();
        for (const p of emptyMap!.values()) {
            expect(Number.isNaN(p)).toBe(false);
        }
    });

    test("tier-average normalization centers un-normalized 51.8% Emerald+ winrates at 50.00 Draft Score", () => {
        const dataset = createSyntheticDataset({
            fillerA: { [Role.Middle]: { games: 100000, winrate: 0.518 } },
            fillerB: { [Role.Middle]: { games: 80000, winrate: 0.518 } },
            avgChampA: { [Role.Middle]: { games: 5000, winrate: 0.518 } },
            avgChampB: { [Role.Middle]: { games: 5000, winrate: 0.518 } },
            strongChamp: { [Role.Middle]: { games: 5000, winrate: 0.545 } },
            weakChamp: { [Role.Middle]: { games: 5000, winrate: 0.491 } },
        });

        const tierAvgs = getRoleTierAvgWinrates(dataset);
        expect(tierAvgs[Role.Middle]).toBeCloseTo(0.518, 6);

        // Identical tier-avg 51.8% champions matching each other give exact 50.00 Draft Score
        const avgVsAvg = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Middle, "avgChampA"]]),
            new Map([[Role.Middle, "avgChampB"]]),
            BALANCED_CONFIG,
        );
        expect(avgVsAvg.allyBlindPickRating).toBe(0);
        expect(avgVsAvg.draftScore).toBeCloseTo(50.0, 6);
        expect(avgVsAvg.breakdown.base).toBeCloseTo(0, 6);

        // Single tier-avg champion in closed direct lane vs another tier-avg has neutral ~0 base
        expect(Math.abs(avgVsAvg.allyChampionRating.totalRating)).toBeLessThan(
            4,
        );

        const strongVsAvg = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Middle, "strongChamp"]]),
            new Map([[Role.Middle, "avgChampB"]]),
            BALANCED_CONFIG,
        );
        const weakVsAvg = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Middle, "weakChamp"]]),
            new Map([[Role.Middle, "avgChampB"]]),
            BALANCED_CONFIG,
        );
        expect(strongVsAvg.draftScore).toBeGreaterThan(50.5);
        expect(weakVsAvg.draftScore).toBeLessThan(49.5);
    });

    test("smooth log-odds base curve has no discontinuity around tier average and handles logits cleanly", () => {
        const params = CALIBRATED_DRAFT_PARAMS;
        const wrValues = [0.497, 0.498, 0.499, 0.5, 0.501, 0.502, 0.503];
        const scores = wrValues.map((wr) =>
            sigmoid(
                computeEffectiveBaseLogit(
                    wr * 10000,
                    10000,
                    wr * 10000,
                    10000,
                    5,
                    params,
                    false,
                    0.5,
                    0,
                ),
            ),
        );

        const diffs: number[] = [];
        for (let i = 1; i < scores.length; i++) {
            const diff = scores[i]! - scores[i - 1]!;
            expect(diff).toBeGreaterThan(0);
            diffs.push(diff);
        }
        // Adjacent 0.1% steps across 50.0% change smoothly without a sharp slope jump
        const midLeft = diffs[2]!; // 49.9 -> 50.0
        const midRight = diffs[3]!; // 50.0 -> 50.1
        expect(Math.abs(midRight - midLeft)).toBeLessThan(0.0005);
        expect(logit(0.5)).toBe(0);
        expect(sigmoid(0)).toBe(0.5);
    });

    test("banRate boosts effective pickrate so heavily banned champions are not treated as niche OTP picks", () => {
        expect(getEffectivePickratePct(1.0, 0)).toBeCloseTo(1.0, 6);
        expect(getEffectivePickratePct(1.0, 0.5)).toBeCloseTo(2.0, 6);
        expect(getEffectivePickratePct(2.0, 0.95)).toBeCloseTo(2.0 / 0.15, 6);

        const dataset = createSyntheticDataset({
            filler: { [Role.Top]: { games: 198000, winrate: 0.5 } },
            unbanned: { [Role.Top]: { games: 1000, winrate: 0.525, banRate: 0 } },
            highBan: { [Role.Top]: { games: 1000, winrate: 0.525, banRate: 0.55 } },
        });
        // Also ensure omitted banRate behaves identically to explicit banRate: 0
        delete dataset.championData.unbanned!.statsByRole[Role.Top].banRate;

        const suggestions = getSuggestions(
            dataset,
            dataset,
            new Map(),
            new Map(),
            BALANCED_CONFIG,
        );
        const unbanned = suggestions.find((s) => s.championKey === "unbanned")!;
        const highBan = suggestions.find((s) => s.championKey === "highBan")!;

        expect(highBan.draftScore).toBeGreaterThan(unbanned.draftScore);
        expect(highBan.observedWinrate).toBeCloseTo(0.525, 4);
    });

    test("CVaR blind-pick risk penalizes counter-vulnerable picks only while direct lane opponent is unpicked", () => {
        const dataset = createSyntheticDataset({
            filler: {
                [Role.Middle]: { games: 160000, winrate: 0.5 },
                [Role.Top]: { games: 200000, winrate: 0.5 },
            },
            glassMid: { [Role.Middle]: { games: 10000, winrate: 0.525 } },
            safeMid: { [Role.Middle]: { games: 10000, winrate: 0.52 } },
            counterMid: { [Role.Middle]: { games: 20000, winrate: 0.5 } },
        });

        // CounterMid dominates glassMid in direct lane (glassMid has only 43% into 20k games of counterMid),
        // while safeMid stays steady (~51.8-52% everywhere).
        const gm = dataset.championData.glassMid!.statsByRole[Role.Middle];
        const cm = dataset.championData.counterMid!.statsByRole[Role.Middle];
        const sm = dataset.championData.safeMid!.statsByRole[Role.Middle];
        const fm = dataset.championData.filler!.statsByRole[Role.Middle];

        gm.matchup[Role.Middle].counterMid = {
            championKey: "counterMid",
            games: 5000,
            wins: 5000 * 0.43,
        };
        cm.matchup[Role.Middle].glassMid = {
            championKey: "glassMid",
            games: 5000,
            wins: 5000 * 0.57,
        };
        gm.matchup[Role.Middle].filler = {
            championKey: "filler",
            games: 20000,
            wins: 20000 * 0.545,
        };
        fm.matchup[Role.Middle].glassMid = {
            championKey: "glassMid",
            games: 20000,
            wins: 20000 * 0.455,
        };
        sm.matchup[Role.Middle].counterMid = {
            championKey: "counterMid",
            games: 5000,
            wins: 5000 * 0.518,
        };
        cm.matchup[Role.Middle].safeMid = {
            championKey: "safeMid",
            games: 5000,
            wins: 5000 * 0.482,
        };
        sm.matchup[Role.Middle].filler = {
            championKey: "filler",
            games: 20000,
            wins: 20000 * 0.52,
        };
        fm.matchup[Role.Middle].safeMid = {
            championKey: "safeMid",
            games: 20000,
            wins: 20000 * 0.48,
        };

        const cal = getPairCalibration(dataset);
        expect(cal.blindPickRisk.get("glassMid")![Role.Middle]).toBeGreaterThan(
            cal.blindPickRisk.get("safeMid")![Role.Middle] * 2,
        );

        // Blind Mid (enemy Mid not picked): blind-pick CVaR risk applies
        const blindResult = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Middle, "glassMid"]]),
            new Map([[Role.Top, "filler"]]),
            BALANCED_CONFIG,
        );
        expect(blindResult.allyBlindPickRating).toBeLessThan(0);
        expect(blindResult.breakdown.blindPick).toBeLessThan(0);

        // Direct lane opponent locked in: blind-pick penalty drops cleanly to 0
        const lockedResult = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Middle, "glassMid"]]),
            new Map([[Role.Middle, "counterMid"]]),
            BALANCED_CONFIG,
        );
        expect(lockedResult.allyBlindPickRating).toBe(0);
        expect(lockedResult.enemyBlindPickRating).toBe(0);
        expect(lockedResult.breakdown.blindPick).toBe(0);
        expect(lockedResult.matchupRating.totalRating).toBeLessThan(0);

        // Exact zero-sum symmetry + exact additive breakdown holds
        const flippedLocked = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Middle, "counterMid"]]),
            new Map([[Role.Middle, "glassMid"]]),
            BALANCED_CONFIG,
        );
        expect(lockedResult.draftScore + flippedLocked.draftScore).toBeCloseTo(
            100,
            6,
        );
        expect(
            50 +
                blindResult.breakdown.base +
                blindResult.breakdown.matchups +
                blindResult.breakdown.synergy +
                blindResult.breakdown.blindPick,
        ).toBeCloseTo(blindResult.draftScore, 6);
    });

    test("sample-size reliability distinguishes 17k-game pairs from 50-game noise", () => {
        const direct17k = getPairReliability(17254, true);
        const cross16k = getPairReliability(15997, false);
        const direct50 = getPairReliability(50, true);
        const cross50 = getPairReliability(50, false);

        expect(direct17k).toBeGreaterThan(0.95);
        expect(cross16k).toBeGreaterThan(0.9);
        expect(direct50).toBeLessThan(0.15);
        expect(cross50).toBeLessThan(0.05);
        expect(getPairReliability(0, true)).toBe(0);
    });

    test("count-aware interactionDamping is 1.0 on 1v1, decays to configured damping at 5v5, and preserves exact 100.00 symmetry", () => {
        expect(getEffectiveInteractionDamping(0.8, 1, 1)).toBeCloseTo(1.0, 6);
        expect(getEffectiveInteractionDamping(0.8, 2, 0)).toBeCloseTo(1.0, 6);
        expect(getEffectiveInteractionDamping(0.8, 5, 5)).toBeCloseTo(0.8, 6);
        expect(getEffectiveInteractionDamping(0.75, 2, 3)).toBeCloseTo(
            getEffectiveInteractionDamping(0.75, 3, 2),
            6,
        );

        const dataset = createSyntheticDataset({
            fillerTop: { [Role.Top]: { games: 100000, winrate: 0.5 } },
            fillerJg: { [Role.Jungle]: { games: 100000, winrate: 0.5 } },
            fillerMid: { [Role.Middle]: { games: 100000, winrate: 0.5 } },
            fillerBot: { [Role.Bottom]: { games: 100000, winrate: 0.5 } },
            fillerSup: { [Role.Support]: { games: 100000, winrate: 0.5 } },
            aTop: { [Role.Top]: { games: 10000, winrate: 0.51 } },
            aJg: { [Role.Jungle]: { games: 10000, winrate: 0.5 } },
            aMid: { [Role.Middle]: { games: 10000, winrate: 0.52 } },
            aBot: { [Role.Bottom]: { games: 10000, winrate: 0.49 } },
            aSup: { [Role.Support]: { games: 10000, winrate: 0.5 } },
            eTop: { [Role.Top]: { games: 10000, winrate: 0.5 } },
            eJg: { [Role.Jungle]: { games: 10000, winrate: 0.51 } },
            eMid: { [Role.Middle]: { games: 10000, winrate: 0.48 } },
            eBot: { [Role.Bottom]: { games: 10000, winrate: 0.52 } },
            eSup: { [Role.Support]: { games: 10000, winrate: 0.5 } },
        });

        // Add neutral filler matchups so Jacobi offsets stay centered near 0
        for (const [k, r, fk] of [
            ["aTop", Role.Top, "fillerTop"],
            ["eTop", Role.Top, "fillerTop"],
            ["aJg", Role.Jungle, "fillerJg"],
            ["eJg", Role.Jungle, "fillerJg"],
        ] as const) {
            dataset.championData[k]!.statsByRole[r].matchup[r][fk] = {
                championKey: fk,
                games: 10000,
                wins: 5000,
            };
            dataset.championData[fk]!.statsByRole[r].matchup[r][k] = {
                championKey: k,
                games: 10000,
                wins: 5000,
            };
        }

        // Strong real counterpick and duo synergy
        dataset.championData.aTop!.statsByRole[Role.Top].matchup[Role.Top].eTop =
            { championKey: "eTop", games: 15000, wins: 8400 };
        dataset.championData.eTop!.statsByRole[Role.Top].matchup[Role.Top].aTop =
            { championKey: "aTop", games: 15000, wins: 6600 };
        dataset.championData.aTop!.statsByRole[Role.Top].synergy[Role.Jungle].aJg =
            { championKey: "aJg", games: 8000, wins: 4400 };
        dataset.championData.aJg!.statsByRole[Role.Jungle].synergy[Role.Top].aTop =
            { championKey: "aTop", games: 8000, wins: 4400 };

        const fullDampCfg: AnalyzeDraftConfig = {
            params: { interactionDamping: 1.0 },
            blend30DaysBase: false,
            minPickratePct: 0,
        };
        const dampedCfg: AnalyzeDraftConfig = {
            params: { interactionDamping: 0.75 },
            blend30DaysBase: false,
            minPickratePct: 0,
        };

        // 1v1: single counterpick gets 100% weight regardless of 5v5 damping slider
        const oneVOneFull = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Top, "aTop"]]),
            new Map([[Role.Top, "eTop"]]),
            fullDampCfg,
        );
        const oneVOneDamped = analyzeDraft(
            dataset,
            dataset,
            new Map([[Role.Top, "aTop"]]),
            new Map([[Role.Top, "eTop"]]),
            dampedCfg,
        );
        expect(oneVOneDamped.matchupRating.totalRating).toBeCloseTo(
            oneVOneFull.matchupRating.totalRating,
            6,
        );
        expect(oneVOneDamped.matchupRating.totalRating).toBeGreaterThan(0);

        // Full 5v5: scales by exact configured interactionDamping (0.75)
        const team5 = new Map<Role, string>([
            [Role.Top, "aTop"],
            [Role.Jungle, "aJg"],
            [Role.Middle, "aMid"],
            [Role.Bottom, "aBot"],
            [Role.Support, "aSup"],
        ]);
        const enemy5 = new Map<Role, string>([
            [Role.Top, "eTop"],
            [Role.Jungle, "eJg"],
            [Role.Middle, "eMid"],
            [Role.Bottom, "eBot"],
            [Role.Support, "eSup"],
        ]);
        const full5v5 = analyzeDraft(dataset, dataset, team5, enemy5, fullDampCfg);
        const damped5v5 = analyzeDraft(dataset, dataset, team5, enemy5, dampedCfg);
        expect(damped5v5.matchupRating.totalRating).toBeCloseTo(
            full5v5.matchupRating.totalRating * 0.75,
            6,
        );
        expect(damped5v5.allyDuoRating.totalRating).toBeCloseTo(
            full5v5.allyDuoRating.totalRating * 0.75,
            6,
        );

        // Exact zero-sum symmetry across 1v0, partial (2v3), and full 5v5 drafts
        const pairs: [Map<Role, string>, Map<Role, string>][] = [
            [new Map([[Role.Top, "aTop"]]), new Map()],
            [
                new Map([
                    [Role.Top, "aTop"],
                    [Role.Jungle, "aJg"],
                ]),
                new Map([
                    [Role.Top, "eTop"],
                    [Role.Jungle, "eJg"],
                    [Role.Middle, "eMid"],
                ]),
            ],
            [team5, enemy5],
        ];
        for (const [ally, enemy] of pairs) {
            const fwd = analyzeDraft(dataset, dataset, ally, enemy, dampedCfg);
            const rev = analyzeDraft(dataset, dataset, enemy, ally, dampedCfg);
            expect(fwd.draftScore + rev.draftScore).toBeCloseTo(100.0, 6);
        }
    });

    test("multiplicative wPR trust is strictly monotonic across all pickrates and minPickratePct filters cleanly", () => {
        const params = CALIBRATED_DRAFT_PARAMS;
        for (const pr of [0.07, 0.22, 0.5, 1.0, 2.3, 10.0]) {
            let prev = -Infinity;
            for (let wr = 0.44; wr <= 0.6; wr += 0.005) {
                const val = computeEffectiveBaseLogit(
                    wr * 5000,
                    5000,
                    wr * 5000,
                    5000,
                    pr,
                    params,
                    false,
                    0.5,
                    0,
                );
                expect(val).toBeGreaterThan(prev);
                prev = val;
            }
        }

        // Negative winrate low-PR champion is never buffed above a same-WR high-PR champion
        const lowPrBad = computeEffectiveBaseLogit(
            0.47 * 5000,
            5000,
            0.47 * 5000,
            5000,
            0.2,
            params,
            false,
            0.5,
            0,
        );
        const highPrBad = computeEffectiveBaseLogit(
            0.47 * 5000,
            5000,
            0.47 * 5000,
            5000,
            8.0,
            params,
            false,
            0.5,
            0,
        );
        expect(lowPrBad).toBeLessThan(highPrBad);

        // minPickratePct filtering (defaults to 0.5% when omitted)
        const dataset = createSyntheticDataset({
            filler: { [Role.Middle]: { games: 196200, winrate: 0.5 } },
            ultraNiche: { [Role.Middle]: { games: 100, winrate: 0.54 } }, // 0.1% PR
            pocketPick: { [Role.Middle]: { games: 500, winrate: 0.53 } }, // 0.5% PR
            midPick: { [Role.Middle]: { games: 1200, winrate: 0.52 } }, // 1.2% PR
            metaPick: { [Role.Middle]: { games: 2000, winrate: 0.51 } }, // 2.0% PR
        });

        const getKeys = (minPickratePct?: number) =>
            new Set(
                getSuggestions(dataset, dataset, new Map(), new Map(), {
                    blend30DaysBase: false,
                    minPickratePct,
                })
                    .filter((s) => s.role === Role.Middle)
                    .map((s) => s.championKey),
            );

        const defaultSet = getKeys();
        expect(defaultSet.has("metaPick")).toBe(true);
        expect(defaultSet.has("midPick")).toBe(true);
        expect(defaultSet.has("pocketPick")).toBe(true);
        expect(defaultSet.has("ultraNiche")).toBe(false);

        const onePctSet = getKeys(1.0);
        expect(onePctSet.has("midPick")).toBe(true);
        expect(onePctSet.has("pocketPick")).toBe(false);

        const pointFourSet = getKeys(0.4);
        expect(pointFourSet.has("pocketPick")).toBe(true);
        expect(pointFourSet.has("ultraNiche")).toBe(false);

        const allSet = getKeys(0);
        expect(allSet.has("ultraNiche")).toBe(true);
    });

    test("sparse-data blind-pick coverage shrinks conservatively toward role baseline instead of granting a safety bonus", () => {
        const dataset = createSyntheticDataset({
            metaA: { [Role.Middle]: { games: 50000, winrate: 0.5 } },
            metaB: { [Role.Middle]: { games: 50000, winrate: 0.5 } },
            metaC: { [Role.Middle]: { games: 50000, winrate: 0.5 } },
            metaD: { [Role.Middle]: { games: 49900, winrate: 0.5 } },
            sparseOffMeta: { [Role.Middle]: { games: 100, winrate: 0.53 } }, // 0.1% PR
        });

        // Give the 4 well-sampled meta champs realistic counter matchups (~46% worst lane)
        const setPair = (a: string, b: string, games: number, wrA: number) => {
            dataset.championData[a]!.statsByRole[Role.Middle].matchup[Role.Middle][b] =
                { championKey: b, games, wins: games * wrA };
            dataset.championData[b]!.statsByRole[Role.Middle].matchup[Role.Middle][a] =
                { championKey: a, games, wins: games * (1 - wrA) };
        };

        setPair("metaA", "metaB", 8000, 0.46);
        setPair("metaB", "metaC", 8000, 0.46);
        setPair("metaC", "metaD", 8000, 0.46);
        setPair("metaD", "metaA", 8000, 0.46);
        setPair("metaA", "metaC", 8000, 0.5);
        setPair("metaB", "metaD", 8000, 0.5);

        // Give sparseOffMeta tiny 15-game samples (so raw CVaR would look artificially tiny without coverage shrinkage)
        setPair("sparseOffMeta", "metaA", 15, 0.52);
        setPair("sparseOffMeta", "metaB", 15, 0.52);
        setPair("sparseOffMeta", "metaC", 15, 0.52);
        setPair("sparseOffMeta", "metaD", 15, 0.52);

        const cal = getPairCalibration(dataset);
        const sparseCov = cal.matchupCoverage.get("sparseOffMeta")![Role.Middle];
        const metaCov = cal.matchupCoverage.get("metaA")![Role.Middle];
        const sparseRisk = cal.blindPickRisk.get("sparseOffMeta")![Role.Middle];
        const metaRisk = cal.blindPickRisk.get("metaA")![Role.Middle];

        expect(sparseCov).toBeLessThan(0.1);
        expect(metaCov).toBeGreaterThan(0.9);
        // Sparse pick shrinks conservatively toward 1.1 * roleAvg, never safer than well-sampled meta champions
        expect(sparseRisk).toBeGreaterThan(metaRisk);
    });
});

describe("Open-role suggestion filtering, hovers & conditional multi-role probabilities", () => {
    test("locked ally role is strictly excluded from default open-role suggestions and shown only on explicit role filter", () => {
        const dataset = createSyntheticDataset({
            lockedMid: { [Role.Middle]: { games: 5000, winrate: 0.51 } },
            otherMid: { [Role.Middle]: { games: 5000, winrate: 0.54 } },
            topChamp: { [Role.Top]: { games: 5000, winrate: 0.52 } },
            jglChamp: { [Role.Jungle]: { games: 5000, winrate: 0.52 } },
            botChamp: { [Role.Bottom]: { games: 5000, winrate: 0.52 } },
            supChamp: { [Role.Support]: { games: 5000, winrate: 0.52 } },
        });

        // Locked Middle is filled -> open-role suggestions must omit Role.Middle
        const openSuggestions = getSuggestions(
            dataset,
            dataset,
            new Map([[Role.Middle, "lockedMid"]]),
            new Map(),
            BALANCED_CONFIG,
            {
                lockedRoles: new Set([Role.Middle]),
                unavailableChampions: new Set(["lockedMid"]),
                teamByRole: {
                    [Role.Middle]: new Map(),
                    [Role.Top]: new Map([[Role.Middle, "lockedMid"]]),
                    [Role.Jungle]: new Map([[Role.Middle, "lockedMid"]]),
                    [Role.Bottom]: new Map([[Role.Middle, "lockedMid"]]),
                    [Role.Support]: new Map([[Role.Middle, "lockedMid"]]),
                },
            },
        );

        expect(openSuggestions.some((s) => s.role === Role.Middle)).toBe(false);
        expect(openSuggestions.some((s) => s.championKey === "lockedMid")).toBe(
            false,
        );
        expect(openSuggestions.some((s) => s.role === Role.Top)).toBe(true);
        expect(openSuggestions.some((s) => s.role === Role.Jungle)).toBe(true);

        // Explicitly inspecting the locked Middle role tab evaluates candidates in place of lockedMid
        const explicitMid = getSuggestions(
            dataset,
            dataset,
            new Map([[Role.Middle, "lockedMid"]]),
            new Map(),
            BALANCED_CONFIG,
            {
                lockedRoles: new Set([Role.Middle]),
                unavailableChampions: new Set(["lockedMid"]),
                teamByRole: {
                    [Role.Middle]: new Map(),
                },
                includeRoles: new Set([Role.Middle]),
            },
        );

        expect(explicitMid.some((s) => s.role === Role.Middle)).toBe(true);
        expect(explicitMid.some((s) => s.championKey === "otherMid")).toBe(
            true,
        );
        expect(explicitMid.some((s) => s.championKey === "lockedMid")).toBe(
            false,
        );
    });

    test("hovered ally role stays open in suggestions, evaluates Top candidates in-place, and adds synergy for other open roles", () => {
        const dataset = createSyntheticDataset({
            hoveredTop: {
                [Role.Top]: { games: 8000, winrate: 0.5 },
            },
            altTop: {
                [Role.Top]: { games: 8000, winrate: 0.5 },
            },
            lockedMid: {
                [Role.Middle]: { games: 8000, winrate: 0.5 },
            },
            synergyMid: {
                [Role.Middle]: { games: 8000, winrate: 0.5 },
            },
            synergyJgl: {
                [Role.Jungle]: { games: 8000, winrate: 0.5 },
            },
            badJgl: {
                [Role.Jungle]: { games: 8000, winrate: 0.5 },
            },
        });

        // Give hoveredTop balanced duo data (strong with synergyJgl, weak with badJgl, neutral with lockedMid)
        // so zero-sum Jacobi offsets remain balanced around 0.
        const setDuo = (
            a: string,
            ra: Role,
            b: string,
            rb: Role,
            games: number,
            wr: number,
        ) => {
            dataset.championData[a]!.statsByRole[ra].synergy[rb][b] = {
                championKey: b,
                games,
                wins: games * wr,
            };
            dataset.championData[b]!.statsByRole[rb].synergy[ra][a] = {
                championKey: a,
                games,
                wins: games * wr,
            };
        };

        setDuo("hoveredTop", Role.Top, "synergyJgl", Role.Jungle, 6000, 0.55);
        setDuo("hoveredTop", Role.Top, "badJgl", Role.Jungle, 6000, 0.45);
        setDuo("hoveredTop", Role.Top, "lockedMid", Role.Middle, 6000, 0.5);
        setDuo("altTop", Role.Top, "synergyJgl", Role.Jungle, 6000, 0.5);
        setDuo("altTop", Role.Top, "badJgl", Role.Jungle, 6000, 0.5);
        setDuo("altTop", Role.Top, "lockedMid", Role.Middle, 6000, 0.54);
        setDuo("lockedMid", Role.Middle, "synergyJgl", Role.Jungle, 6000, 0.5);
        setDuo("lockedMid", Role.Middle, "badJgl", Role.Jungle, 6000, 0.5);

        const fullTeam = new Map<Role, string>([
            [Role.Top, "hoveredTop"],
            [Role.Middle, "lockedMid"],
        ]);
        const teamWithoutTopHover = new Map<Role, string>([
            [Role.Middle, "lockedMid"],
        ]);

        const suggestions = getSuggestions(
            dataset,
            dataset,
            fullTeam,
            new Map(),
            BALANCED_CONFIG,
            {
                lockedRoles: new Set([Role.Middle]),
                unavailableChampions: new Set(["lockedMid"]),
                teamByRole: {
                    [Role.Top]: teamWithoutTopHover,
                    [Role.Jungle]: fullTeam,
                    [Role.Bottom]: fullTeam,
                    [Role.Support]: fullTeam,
                },
            },
        );

        // 1. Hovered Top role remains open and hovered champ itself stays available
        const hoveredTopSuggestion = suggestions.find(
            (s) => s.championKey === "hoveredTop" && s.role === Role.Top,
        );
        const altTopSuggestion = suggestions.find(
            (s) => s.championKey === "altTop" && s.role === Role.Top,
        );
        expect(hoveredTopSuggestion).toBeDefined();
        expect(altTopSuggestion).toBeDefined();

        // 2. Top candidates are evaluated in place of hoveredTop (against lockedMid, NOT alongside hoveredTop)
        expect(
            altTopSuggestion!.draftResult.allyChampionRating.championResults.map(
                (r) => r.championKey,
            ),
        ).not.toContain("hoveredTop");
        expect(
            altTopSuggestion!.draftResult.allyChampionRating.championResults.map(
                (r) => r.championKey,
            ),
        ).toContain("lockedMid");
        expect(altTopSuggestion!.breakdown.synergy).toBeGreaterThan(0);

        // 3. Other open roles (Jungle) include hoveredTop for synergy/comp preview
        const jglSuggestion = suggestions.find(
            (s) => s.championKey === "synergyJgl" && s.role === Role.Jungle,
        );
        expect(jglSuggestion).toBeDefined();
        expect(
            jglSuggestion!.draftResult.allyChampionRating.championResults.map(
                (r) => r.championKey,
            ),
        ).toContain("hoveredTop");
        expect(jglSuggestion!.breakdown.synergy).toBeGreaterThan(0);

        // 4. Locked Middle role stays excluded
        expect(suggestions.some((s) => s.role === Role.Middle)).toBe(false);
    });

    test("conditional multi-role probabilities stay persistent on manual overrides, filter <1% noise, and adapt to teammates", () => {
        const dataset = createSyntheticDataset({
            sion: {
                [Role.Jungle]: { games: 6000, winrate: 0.51 }, // 60%
                [Role.Top]: { games: 3000, winrate: 0.51 }, // 30%
                [Role.Middle]: { games: 960, winrate: 0.5 }, // 9.6%
                [Role.Support]: { games: 30, winrate: 0.48 }, // 0.3% (< 1% noise)
                [Role.Bottom]: { games: 10, winrate: 0.47 }, // 0.1% (< 1% noise)
            },
            leeSin: {
                [Role.Jungle]: { games: 9950, winrate: 0.5 }, // 99.5%
                [Role.Top]: { games: 50, winrate: 0.48 }, // 0.5% (< 1% noise)
            },
            thresh: {
                [Role.Support]: { games: 9900, winrate: 0.5 },
                [Role.Top]: { games: 100, winrate: 0.48 },
            },
        });

        const sionChamp = dataset.championData.sion!;
        const leeChamp = dataset.championData.leeSin!;
        const threshChamp = dataset.championData.thresh!;

        // 1. Sion alone outputs realistic flex roles and excludes <1% Support/Bottom noise
        const [soloSion] = predictConditionalRolesForTeam([{ ...sionChamp }]);
        expect(soloSion.get(Role.Jungle)!).toBeCloseTo(0.602, 2);
        expect(soloSion.get(Role.Top)!).toBeCloseTo(0.301, 2);
        expect(soloSion.get(Role.Middle)!).toBeCloseTo(0.096, 2);
        expect(soloSion.has(Role.Support)).toBe(false);
        expect(soloSion.has(Role.Bottom)).toBe(false);

        // 2. Manually overriding Sion to Top keeps multi-role probabilities intact instead of collapsing to 100%
        const [overriddenSion] = predictConditionalRolesForTeam([
            { ...sionChamp, role: Role.Top, activeRole: Role.Top },
        ]);
        expect(overriddenSion.get(Role.Jungle)!).toBeCloseTo(0.602, 2);
        expect(overriddenSion.get(Role.Top)!).toBeCloseTo(0.301, 2);
        expect(overriddenSion.get(Role.Middle)!).toBeCloseTo(0.096, 2);

        // 3. Adding dedicated Support (Thresh) + dedicated Jungler (Lee Sin) dynamically removes Jungle
        //    from Sion and re-normalizes Sion across remaining open roles (Top ~75.8%, Mid ~24.2%)
        const [recalcSion] = predictConditionalRolesForTeam([
            { ...sionChamp, role: Role.Top, activeRole: Role.Top },
            { ...threshChamp },
            { ...leeChamp },
        ]);
        expect(recalcSion.has(Role.Jungle)).toBe(false);
        expect(recalcSion.get(Role.Top)!).toBeGreaterThan(0.74);
        expect(recalcSion.get(Role.Middle)!).toBeGreaterThan(0.22);
        expect(
            recalcSion.get(Role.Top)! + recalcSion.get(Role.Middle)!,
        ).toBeCloseTo(1.0, 2);

        // 4. Forcing an off-role (<1% Support) still keeps that forced role visible for UI highlight
        const [forcedSupportSion] = predictConditionalRolesForTeam([
            { ...sionChamp, role: Role.Support, activeRole: Role.Support },
        ]);
        expect(forcedSupportSion.has(Role.Support)).toBe(true);
        expect(forcedSupportSion.get(Role.Jungle)!).toBeCloseTo(0.602, 2);
    });

    test("hovered champion (e.g. Ekko Mid) stays in suggestions with accurate in-place Draft Score while locked and banned champions are excluded", () => {
        const dataset = createSyntheticDataset({
            ekko: {
                [Role.Middle]: { games: 4000, winrate: 0.525 },
                [Role.Jungle]: { games: 12000, winrate: 0.51 },
            },
            ahri: {
                [Role.Middle]: { games: 15000, winrate: 0.52 },
            },
            lockedJgl: {
                [Role.Jungle]: { games: 10000, winrate: 0.51 },
            },
            bannedMid: {
                [Role.Middle]: { games: 10000, winrate: 0.54 },
            },
        });

        // Baseline score for Ekko Mid when ally only has lockedJgl (no self-hover on Mid)
        const baselineMid = getSuggestions(
            dataset,
            dataset,
            new Map([[Role.Jungle, "lockedJgl"]]),
            new Map(),
            BALANCED_CONFIG,
            {
                lockedRoles: new Set([Role.Jungle]),
                unavailableChampions: new Set(["lockedJgl", "bannedMid"]),
                teamByRole: {
                    [Role.Middle]: new Map([[Role.Jungle, "lockedJgl"]]),
                },
            },
        );
        const baselineEkkoMid = baselineMid.find(
            (s) => s.championKey === "ekko" && s.role === Role.Middle,
        )!;
        expect(baselineEkkoMid).toBeDefined();

        // Ally Midlaner now hovers Ekko Mid (hovered: true); lockedJgl stays locked; bannedMid stays banned.
        const fullTeamWithEkkoHover = new Map<Role, string>([
            [Role.Jungle, "lockedJgl"],
            [Role.Middle, "ekko"],
        ]);

        for (const useExplicitTeamByRole of [true, false]) {
            const suggestions = getSuggestions(
                dataset,
                dataset,
                fullTeamWithEkkoHover,
                new Map(),
                BALANCED_CONFIG,
                {
                    lockedRoles: new Set([Role.Jungle]),
                    unavailableChampions: new Set(["lockedJgl", "bannedMid"]),
                    ...(useExplicitTeamByRole
                        ? {
                              teamByRole: {
                                  [Role.Top]: fullTeamWithEkkoHover,
                                  [Role.Middle]: new Map([
                                      [Role.Jungle, "lockedJgl"],
                                  ]),
                                  [Role.Bottom]: fullTeamWithEkkoHover,
                                  [Role.Support]: fullTeamWithEkkoHover,
                              },
                          }
                        : {}),
                },
            );

            // Ekko Mid MUST still appear at exact same in-place Draft Score (no double-count / self-synergy)
            const hoveredEkkoMid = suggestions.find(
                (s) => s.championKey === "ekko" && s.role === Role.Middle,
            );
            expect(hoveredEkkoMid).toBeDefined();
            expect(hoveredEkkoMid!.draftScore).toBeCloseTo(
                baselineEkkoMid.draftScore,
                6,
            );
            expect(
                hoveredEkkoMid!.draftResult.allyChampionRating.championResults.filter(
                    (r) => r.championKey === "ekko",
                ),
            ).toHaveLength(1);

            // Ahri Mid stays open; locked Jungle & banned Mid remain strictly excluded
            expect(
                suggestions.some(
                    (s) => s.championKey === "ahri" && s.role === Role.Middle,
                ),
            ).toBe(true);
            expect(suggestions.some((s) => s.role === Role.Jungle)).toBe(false);
            expect(
                suggestions.some((s) => s.championKey === "lockedJgl"),
            ).toBe(false);
            expect(
                suggestions.some((s) => s.championKey === "bannedMid"),
            ).toBe(false);
        }
    });

    test("opponent picks with hovered: true have zero effect on Draft Score, matchups, role predictions, or suggestion exclusions while ally hovers keep working", () => {
        const dataset = createSyntheticDataset({
            allyHoverTop: {
                [Role.Top]: { games: 8000, winrate: 0.5 },
            },
            allyJgl: {
                [Role.Jungle]: { games: 8000, winrate: 0.51 },
            },
            lockedEnemyTop: {
                [Role.Top]: { games: 9000, winrate: 0.52 },
            },
            hoveredEnemyMid: {
                [Role.Middle]: { games: 9000, winrate: 0.55 },
                [Role.Top]: { games: 1000, winrate: 0.52 },
            },
            allyMidCandidate: {
                [Role.Middle]: { games: 9000, winrate: 0.515 },
            },
        });

        // Strong matchup + synergy edges involving hoveredEnemyMid so any leak would shift Draft Score
        dataset.championData.allyMidCandidate!.statsByRole[Role.Middle].matchup[
            Role.Middle
        ].hoveredEnemyMid = {
            championKey: "hoveredEnemyMid",
            games: 5000,
            wins: 5000 * 0.43,
        };
        dataset.championData.hoveredEnemyMid!.statsByRole[Role.Middle].matchup[
            Role.Middle
        ].allyMidCandidate = {
            championKey: "allyMidCandidate",
            games: 5000,
            wins: 5000 * 0.57,
        };
        dataset.championData.lockedEnemyTop!.statsByRole[Role.Top].synergy[
            Role.Middle
        ].hoveredEnemyMid = {
            championKey: "hoveredEnemyMid",
            games: 5000,
            wins: 5000 * 0.56,
        };
        dataset.championData.hoveredEnemyMid!.statsByRole[Role.Middle].synergy[
            Role.Top
        ].lockedEnemyTop = {
            championKey: "lockedEnemyTop",
            games: 5000,
            wins: 5000 * 0.56,
        };
        dataset.championData.allyHoverTop!.statsByRole[Role.Top].synergy[
            Role.Jungle
        ].allyJgl = {
            championKey: "allyJgl",
            games: 5000,
            wins: 5000 * 0.55,
        };
        dataset.championData.allyJgl!.statsByRole[Role.Jungle].synergy[
            Role.Top
        ].allyHoverTop = {
            championKey: "allyHoverTop",
            games: 5000,
            wins: 5000 * 0.55,
        };

        // 1. Enemy role prediction & team comps strictly exclude hovered opponent picks
        const enemyCompsWithoutHover = getTeamComps(
            [{ ...dataset.championData.lockedEnemyTop!, hovered: false }],
            { excludeHovered: true },
        );
        const enemyCompsWithHover = getTeamComps(
            [
                { ...dataset.championData.lockedEnemyTop!, hovered: false },
                { ...dataset.championData.hoveredEnemyMid!, hovered: true },
            ],
            { excludeHovered: true },
        );
        expect(enemyCompsWithHover).toEqual(enemyCompsWithoutHover);

        const [lockedOnlyProbs] = predictConditionalRolesForTeam(
            [{ ...dataset.championData.lockedEnemyTop!, hovered: false }],
            { excludeHovered: true },
        );
        const [withHoverLockedProbs, withHoverEnemyProbs] =
            predictConditionalRolesForTeam(
                [
                    {
                        ...dataset.championData.lockedEnemyTop!,
                        hovered: false,
                    },
                    {
                        ...dataset.championData.hoveredEnemyMid!,
                        hovered: true,
                    },
                ],
                { excludeHovered: true },
            );
        expect(withHoverLockedProbs).toEqual(lockedOnlyProbs);
        expect(withHoverEnemyProbs.size).toBe(0);

        // 2. Suggestions with hoveredEnemyMid passed via hoveredEnemyKeys produce exact identical
        //    Draft Scores & availability as having only lockedEnemyTop on enemy team
        const allyMap = new Map<Role, string>([[Role.Top, "allyHoverTop"]]);
        const lockedEnemyOnly = new Map<Role, string>([
            [Role.Top, "lockedEnemyTop"],
        ]);
        const enemyWithHover = new Map<Role, string>([
            [Role.Top, "lockedEnemyTop"],
            [Role.Middle, "hoveredEnemyMid"],
        ]);

        const optsBase = {
            lockedRoles: new Set<Role>(),
            unavailableChampions: new Set(["lockedEnemyTop"]),
            teamByRole: {
                [Role.Top]: new Map<Role, string>(),
                [Role.Jungle]: allyMap,
                [Role.Middle]: allyMap,
            },
        };

        const baselineSuggestions = getSuggestions(
            dataset,
            dataset,
            allyMap,
            lockedEnemyOnly,
            BALANCED_CONFIG,
            optsBase,
        );
        const withEnemyHoverSuggestions = getSuggestions(
            dataset,
            dataset,
            allyMap,
            enemyWithHover,
            BALANCED_CONFIG,
            {
                ...optsBase,
                hoveredEnemyKeys: new Set(["hoveredEnemyMid"]),
            },
        );

        // Exact identical score for allyMidCandidate (enemy hover had 0 matchup/enemy-base/blind impact)
        const baseMid = baselineSuggestions.find(
            (s) => s.championKey === "allyMidCandidate" && s.role === Role.Middle,
        )!;
        const hoverMid = withEnemyHoverSuggestions.find(
            (s) => s.championKey === "allyMidCandidate" && s.role === Role.Middle,
        )!;
        expect(hoverMid.draftScore).toBeCloseTo(baseMid.draftScore, 8);
        expect(hoverMid.breakdown.matchups).toBeCloseTo(
            baseMid.breakdown.matchups,
            8,
        );

        // hoveredEnemyMid itself is NOT excluded from ally suggestions
        expect(
            withEnemyHoverSuggestions.some(
                (s) =>
                    s.championKey === "hoveredEnemyMid" &&
                    s.role === Role.Middle,
            ),
        ).toBe(true);

        // Locked opponent remains excluded, while ally hover keeps Top open & gives Jungle synergy
        expect(
            withEnemyHoverSuggestions.some(
                (s) => s.championKey === "lockedEnemyTop",
            ),
        ).toBe(false);
        expect(
            withEnemyHoverSuggestions.some(
                (s) => s.championKey === "allyHoverTop" && s.role === Role.Top,
            ),
        ).toBe(true);
        const allyJglSuggestion = withEnemyHoverSuggestions.find(
            (s) => s.championKey === "allyJgl" && s.role === Role.Jungle,
        )!;
        expect(
            allyJglSuggestion.draftResult.allyChampionRating.championResults.map(
                (r) => r.championKey,
            ),
        ).toContain("allyHoverTop");
        expect(allyJglSuggestion.breakdown.synergy).not.toBe(0);
    });

    test("ally hover gives identical same-role Draft Score, prevents duplicate-champion inflation, and filters hovers by exact (championKey, role)", () => {
        // Total role games = 200,000 => match pickrate = (games / 200000) * 200
        // Taliyah: 5% Mid PR, 2% Jgl PR, 0.2% off-meta Top PR (below 1% minPickratePct)
        const dataset = createSyntheticDataset({
            fillerTop: { [Role.Top]: { games: 199600, winrate: 0.5 } },
            fillerJgl: { [Role.Jungle]: { games: 196000, winrate: 0.5 } },
            fillerMid: { [Role.Middle]: { games: 184000, winrate: 0.5 } },
            fillerBot: { [Role.Bottom]: { games: 200000, winrate: 0.5 } },
            fillerSup: { [Role.Support]: { games: 190000, winrate: 0.5 } },
            taliyah: {
                [Role.Middle]: { games: 5000, winrate: 0.54 },
                [Role.Jungle]: { games: 2000, winrate: 0.51 },
                [Role.Top]: { games: 200, winrate: 0.48 },
            },
            syndra: { [Role.Middle]: { games: 6000, winrate: 0.51 } },
            luxSup: { [Role.Support]: { games: 10000, winrate: 0.52 } },
        });

        dataset.championData.taliyah!.statsByRole[Role.Middle].synergy[
            Role.Jungle
        ].taliyah = {
            championKey: "taliyah",
            games: 1000,
            wins: 900,
        };
        dataset.championData.taliyah!.statsByRole[Role.Middle].synergy[
            Role.Support
        ].luxSup = {
            championKey: "luxSup",
            games: 5000,
            wins: 2700,
        };
        dataset.championData.luxSup!.statsByRole[Role.Support].synergy[
            Role.Middle
        ].taliyah = {
            championKey: "taliyah",
            games: 5000,
            wins: 2700,
        };

        // 1. Exact zero-influence when evaluating (taliyah, Middle) while Middle is hovered vs empty
        const lockedAllyOnly = new Map<Role, string>([
            [Role.Support, "luxSup"],
        ]);
        const withHoveredTaliyahMid = new Map<Role, string>([
            [Role.Support, "luxSup"],
            [Role.Middle, "taliyah"],
        ]);

        const emptyMiddleSuggestions = getSuggestions(
            dataset,
            dataset,
            lockedAllyOnly,
            new Map(),
            BALANCED_CONFIG,
            {
                lockedRoles: new Set([Role.Support]),
                unavailableChampions: new Set(["luxSup"]),
            },
        );
        const hoveredMiddleSuggestions = getSuggestions(
            dataset,
            dataset,
            withHoveredTaliyahMid,
            new Map(),
            BALANCED_CONFIG,
            {
                lockedRoles: new Set([Role.Support]),
                unavailableChampions: new Set(["luxSup"]),
                teamByRole: {
                    [Role.Top]: withHoveredTaliyahMid,
                    [Role.Jungle]: withHoveredTaliyahMid,
                    [Role.Middle]: lockedAllyOnly,
                    [Role.Bottom]: withHoveredTaliyahMid,
                },
            },
        );
        const hoveredDirectSuggestions = getSuggestions(
            dataset,
            dataset,
            withHoveredTaliyahMid,
            new Map(),
            BALANCED_CONFIG,
            {
                lockedRoles: new Set([Role.Support]),
                unavailableChampions: new Set(["luxSup"]),
            },
        );

        const findSug = (
            list: ReturnType<typeof getSuggestions>,
            key: string,
            role: Role,
        ) => list.find((s) => s.championKey === key && s.role === role)!;

        const baseTaliyahMid = findSug(
            emptyMiddleSuggestions,
            "taliyah",
            Role.Middle,
        );
        const hoverTaliyahMid = findSug(
            hoveredMiddleSuggestions,
            "taliyah",
            Role.Middle,
        );
        const directTaliyahMid = findSug(
            hoveredDirectSuggestions,
            "taliyah",
            Role.Middle,
        );

        expect(hoverTaliyahMid.draftScore).toBeCloseTo(
            baseTaliyahMid.draftScore,
            9,
        );
        expect(hoverTaliyahMid.draftResult.totalRating).toBeCloseTo(
            baseTaliyahMid.draftResult.totalRating,
            9,
        );
        expect(directTaliyahMid.draftScore).toBeCloseTo(
            baseTaliyahMid.draftScore,
            9,
        );

        // 2. Cross-role evaluations (taliyah, Jungle) & (taliyah, Top) strip hovered Mid copy
        //    so Taliyah is never counted twice or self-synergized
        for (const crossRole of [Role.Jungle, Role.Top]) {
            const baseCross = findSug(
                emptyMiddleSuggestions,
                "taliyah",
                crossRole,
            );
            const hoverCross = findSug(
                hoveredMiddleSuggestions,
                "taliyah",
                crossRole,
            );
            const champKeys =
                hoverCross.draftResult.allyChampionRating.championResults.map(
                    (r) => r.championKey,
                );
            expect(champKeys.filter((k) => k === "taliyah")).toHaveLength(1);
            expect(
                hoverCross.draftResult.allyChampionRating.championResults.find(
                    (r) => r.championKey === "taliyah",
                )?.role,
            ).toBe(crossRole);
            expect(hoverCross.draftScore).toBeCloseTo(baseCross.draftScore, 9);
            expect(
                hoverCross.draftResult.allyDuoRating.duoResults.some(
                    (d) =>
                        d.championKeyA === "taliyah" &&
                        d.championKeyB === "taliyah",
                ),
            ).toBe(false);
        }

        // Even if a dirty map passes duplicate champion keys across two roles,
        // getSuggestions deduplicates before analyzeDraft
        const duplicateDirtyTeam = new Map<Role, string>([
            [Role.Top, "taliyah"],
            [Role.Middle, "taliyah"],
        ]);
        const deduplicatedSuggestions = getSuggestions(
            dataset,
            dataset,
            duplicateDirtyTeam,
            new Map(),
            BALANCED_CONFIG,
            {
                lockedRoles: new Set(),
                unavailableChampions: new Set(),
            },
        );
        const syndraMid = findSug(
            deduplicatedSuggestions,
            "syndra",
            Role.Middle,
        );
        expect(
            syndraMid.draftResult.allyChampionRating.championResults.filter(
                (r) => r.championKey === "taliyah",
            ),
        ).toHaveLength(1);

        // 3. Exact (championKey, role) hover matching + minPickratePct filtering:
        //    hovering Taliyah Middle must NOT highlight or bypass PR threshold for Taliyah Top
        const hoveredSlotKeys = new Set([
            toHoverSlotKey("taliyah", Role.Middle),
        ]);
        expect(
            isExactHoveredMatch(hoveredSlotKeys, "taliyah", Role.Middle),
        ).toBe(true);
        expect(
            isExactHoveredMatch(hoveredSlotKeys, "taliyah", Role.Jungle),
        ).toBe(false);
        expect(
            isExactHoveredMatch(hoveredSlotKeys, "taliyah", Role.Top),
        ).toBe(false);
        expect(isExactHoveredMatch(hoveredSlotKeys, "taliyah", undefined)).toBe(
            false,
        );

        const offMetaHoverFiltered = filterSuggestionsByPickrate(
            [
                {
                    championKey: "taliyah",
                    role: Role.Middle,
                    pickratePct: 0.2,
                },
                {
                    championKey: "taliyah",
                    role: Role.Jungle,
                    pickratePct: 2.0,
                },
                {
                    championKey: "taliyah",
                    role: Role.Top,
                    pickratePct: 0.2,
                },
            ],
            1,
            { hoveredSlotKeys },
        );
        expect(
            offMetaHoverFiltered.map((s) => `${s.championKey}:${s.role}`),
        ).toEqual([`taliyah:${Role.Middle}`, `taliyah:${Role.Jungle}`]);
    });

    test("Stage 11 Holdout-calibrated parameters, Option A <1% fairness, zero-sum symmetry, and curve alignment", () => {
        expect(GLOBAL_LOGIT_TEMPERATURE).toBe(1.0);
        expect(BASE_COMPONENT_WEIGHT).toBe(0.85);
        expect(MATCHUP_COMPONENT_WEIGHT).toBe(1.33);
        expect(SYNERGY_COMPONENT_WEIGHT).toBe(1.13);
        expect(PAIR_RELIABILITY_K_LANE).toBe(500);
        expect(PAIR_RELIABILITY_K_CROSS).toBe(1400);
        expect(CALIBRATED_DRAFT_PARAMS.basePriorGames).toBe(180);
        expect(CALIBRATED_DRAFT_PARAMS.pickrateRefPct).toBe(0.25);
        expect(CALIBRATED_DRAFT_PARAMS.lowPickratePenalty).toBe(3.0);
        expect(CALIBRATED_DRAFT_PARAMS.metaPresenceBonus).toBe(0.25);
        expect(SCALING_BUCKET_GAMMA).toEqual([4.6, 3.319, 0.327, 2.63, 2.844]);

        const dataset = createSyntheticDataset({
            fillerTop: { [Role.Top]: { games: 160000, winrate: 0.5 } },
            fillerJgl: { [Role.Jungle]: { games: 160000, winrate: 0.5 } },
            fillerMid: { [Role.Middle]: { games: 150000, winrate: 0.5 } },
            fillerBot: { [Role.Bottom]: { games: 160000, winrate: 0.5 } },
            fillerSup: { [Role.Support]: { games: 160000, winrate: 0.5 } },
            aTop: { [Role.Top]: { games: 12000, winrate: 0.53 } },
            aJgl: { [Role.Jungle]: { games: 10000, winrate: 0.51 } },
            candMidA: { [Role.Middle]: { games: 14000, winrate: 0.535 } },
            candMidB: { [Role.Middle]: { games: 9000, winrate: 0.525 } },
            candMidC: { [Role.Middle]: { games: 6000, winrate: 0.49 } },
            candMidD: { [Role.Middle]: { games: 11000, winrate: 0.508 } },
            aBot: { [Role.Bottom]: { games: 15000, winrate: 0.515 } },
            aSup: { [Role.Support]: { games: 15000, winrate: 0.505 } },
            eTop: { [Role.Top]: { games: 12000, winrate: 0.495 } },
            eJgl: { [Role.Jungle]: { games: 12000, winrate: 0.52 } },
            eMid: { [Role.Middle]: { games: 14000, winrate: 0.51 } },
            eBot: { [Role.Bottom]: { games: 15000, winrate: 0.505 } },
            eSup: { [Role.Support]: { games: 15000, winrate: 0.495 } },
        });

        // Add realistic matchups & duos + 30-day time buckets
        const setMu = (
            a: string,
            ra: Role,
            b: string,
            rb: Role,
            games: number,
            wrA: number,
        ) => {
            dataset.championData[a]!.statsByRole[ra].matchup[rb][b] = {
                championKey: b,
                games,
                wins: games * wrA,
            };
            dataset.championData[b]!.statsByRole[rb].matchup[ra][a] = {
                championKey: a,
                games,
                wins: games * (1 - wrA),
            };
        };
        const setDuo = (
            a: string,
            ra: Role,
            b: string,
            rb: Role,
            games: number,
            wr: number,
        ) => {
            dataset.championData[a]!.statsByRole[ra].synergy[rb][b] = {
                championKey: b,
                games,
                wins: games * wr,
            };
            dataset.championData[b]!.statsByRole[rb].synergy[ra][a] = {
                championKey: a,
                games,
                wins: games * wr,
            };
        };

        setMu("candMidB", Role.Middle, "eMid", Role.Middle, 8000, 0.56);
        setMu("candMidA", Role.Middle, "eMid", Role.Middle, 8000, 0.48);
        setMu("aTop", Role.Top, "eTop", Role.Top, 8000, 0.55);
        setDuo("aTop", Role.Top, "aJgl", Role.Jungle, 7000, 0.54);
        setDuo("aBot", Role.Bottom, "aSup", Role.Support, 9000, 0.53);
        setDuo("candMidB", Role.Middle, "aJgl", Role.Jungle, 6000, 0.535);
        setDuo("eBot", Role.Bottom, "eSup", Role.Support, 8000, 0.47);

        for (const champ of Object.values(dataset.championData)) {
            for (const role of [0, 1, 2, 3, 4] as Role[]) {
                if (champ.statsByRole[role].games > 0) {
                    champ.statsByRole[role].statsByTime = [
                        { wins: 530, games: 1000 },
                        { wins: 515, games: 1000 },
                        { wins: 500, games: 1000 },
                        { wins: 485, games: 1000 },
                        { wins: 470, games: 1000 },
                    ];
                }
            }
        }

        const partialAlly = new Map<Role, string>([
            [Role.Top, "aTop"],
            [Role.Jungle, "aJgl"],
            [Role.Bottom, "aBot"],
            [Role.Support, "aSup"],
        ]);
        const enemy = new Map<Role, string>([
            [Role.Top, "eTop"],
            [Role.Jungle, "eJgl"],
            [Role.Middle, "eMid"],
            [Role.Bottom, "eBot"],
            [Role.Support, "eSup"],
        ]);

        // 1. 100% rank invariance between default T = 1.0 and T = 0.55
        const sugCal = getSuggestions(
            dataset,
            dataset,
            partialAlly,
            enemy,
            BALANCED_CONFIG,
        );
        const sugHalf = getSuggestions(
            dataset,
            dataset,
            partialAlly,
            enemy,
            { ...BALANCED_CONFIG, logitTemperature: 0.55 },
        );
        expect(sugCal.length).toBeGreaterThan(4);
        expect(
            sugCal.map((s) => `${s.championKey}:${s.role}`),
        ).toEqual(sugHalf.map((s) => `${s.championKey}:${s.role}`));

        // 2. Single-scaling (exact 0.55x ratio when logitTemperature = 0.55 across total, base, matchups, duos)
        const fullAlly = new Map(partialAlly).set(Role.Middle, "candMidB");
        const resCal = analyzeDraft(dataset, dataset, fullAlly, enemy, BALANCED_CONFIG);
        const resHalf = analyzeDraft(dataset, dataset, fullAlly, enemy, {
            ...BALANCED_CONFIG,
            logitTemperature: 0.55,
        });
        expect(resHalf.totalRating).toBeCloseTo(resCal.totalRating * 0.55, 8);
        expect(resHalf.allyChampionRating.totalRating).toBeCloseTo(
            resCal.allyChampionRating.totalRating * 0.55,
            8,
        );
        expect(resHalf.matchupRating.totalRating).toBeCloseTo(
            resCal.matchupRating.totalRating * 0.55,
            8,
        );
        expect(resHalf.allyDuoRating.totalRating).toBeCloseTo(
            resCal.allyDuoRating.totalRating * 0.55,
            8,
        );
        expect(ratingToLogit(resHalf.totalRating)).toBeCloseTo(
            ratingToLogit(resCal.totalRating) * 0.55,
            8,
        );

        // 3. Strict zero-sum symmetry + exact breakdown additivity under calibrated T = 1.00
        const revCal = analyzeDraft(dataset, dataset, enemy, fullAlly, BALANCED_CONFIG);
        expect(resCal.winrate + revCal.winrate).toBeCloseTo(1.0, 9);
        expect(resCal.draftScore + revCal.draftScore).toBeCloseTo(100.0, 8);
        expect(
            50 +
                resCal.breakdown.base +
                resCal.breakdown.matchups +
                resCal.breakdown.synergy +
                resCal.breakdown.blindPick,
        ).toBeCloseTo(resCal.draftScore, 8);

        // 4. Lane Board, Insights, and Power Curve align with calibrated DraftResult (no double scaling)
        const rows = buildLaneBoardRows(resCal, revCal);
        const topRow = rows[0]!;
        expect(topRow.lane1v1!.allyDelta).toBeCloseTo(
            ratingToDeltaScore(
                resCal.matchupRating.matchupResults.find(
                    (m) => m.roleA === Role.Top && m.roleB === Role.Top,
                )!.rating,
            ),
            8,
        );
        const insights = extractDraftInsights({
            allyDraftAnalysis: resCal,
            allyDamage: { physicalPct: 50, magicPct: 45, truePct: 5, hasData: true },
            opponentDamage: { physicalPct: 50, magicPct: 45, truePct: 5, hasData: true },
        });
        expect(insights.topAllyEdge!.allyDelta).toBeCloseTo(
            Math.max(
                ...resCal.matchupRating.matchupResults.map((m) =>
                    ratingToDeltaScore(m.rating),
                ),
            ),
            8,
        );
        const curve = computeSmoothedScalingCurve(
            fullAlly,
            enemy,
            dataset,
            dataset,
            resCal.draftScore,
        );
        expect(curve.actualDraftScorePct).toBeCloseTo(resCal.draftScore, 8);
        // Identical team time-bucket shapes produce zero tempo shift and exact anchor preservation
        expect(curve.meanAnchoredPct).toBeCloseTo(resCal.draftScore, 6);

        // Give ally early bias and enemy late bias -> calibrated gamma_t produces Early > Anchor > Late
        dataset.championData.candMidB!.statsByRole[Role.Middle].statsByTime = [
            { wins: 560, games: 1000 },
            { wins: 530, games: 1000 },
            { wins: 500, games: 1000 },
            { wins: 470, games: 1000 },
            { wins: 440, games: 1000 },
        ];
        dataset.championData.eMid!.statsByRole[Role.Middle].statsByTime = [
            { wins: 440, games: 1000 },
            { wins: 470, games: 1000 },
            { wins: 500, games: 1000 },
            { wins: 530, games: 1000 },
            { wins: 560, games: 1000 },
        ];
        const skewedCurve = computeSmoothedScalingCurve(
            fullAlly,
            enemy,
            dataset,
            dataset,
            resCal.draftScore,
        );
        expect(skewedCurve.points[0]!.anchoredWinratePct).toBeGreaterThan(
            skewedCurve.actualDraftScorePct,
        );
        expect(skewedCurve.points[4]!.anchoredWinratePct).toBeLessThan(
            skewedCurve.actualDraftScorePct,
        );

        // 5. Option A: high-WR 0.6% PR pick stays > 50.0 in empty draft while extreme <0.2% pick keeps gentle damping
        const nicheDs = createSyntheticDataset({
            filler: { [Role.Middle]: { games: 196000, winrate: 0.5 } },
            viableNiche: { [Role.Middle]: { games: 600, winrate: 0.53 } }, // 0.6% PR, > 50 in empty draft
            extremeOtb: { [Role.Middle]: { games: 150, winrate: 0.525 } }, // 0.15% PR (< 0.25% center)
        });
        nicheDs.championData.filler!.statsByRole[Role.Middle].matchup[Role.Middle].viableNiche = {
            championKey: "viableNiche",
            games: 500,
            wins: 245,
        };
        nicheDs.championData.viableNiche!.statsByRole[Role.Middle].matchup[Role.Middle].filler = {
            championKey: "filler",
            games: 500,
            wins: 255,
        };
        const emptyViable = analyzeDraft(
            nicheDs,
            nicheDs,
            new Map([[Role.Middle, "viableNiche"]]),
            new Map(),
        );
        const emptyExtreme = analyzeDraft(
            nicheDs,
            nicheDs,
            new Map([[Role.Middle, "extremeOtb"]]),
            new Map(),
        );
        expect(emptyViable.draftScore).toBeGreaterThan(50.0);
        expect(emptyViable.draftScore).toBeGreaterThan(emptyExtreme.draftScore);
    });
});
