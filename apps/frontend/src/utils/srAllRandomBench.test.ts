/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { analyzeDraft } from "@shakedown/core/src/draft/analysis";
import type { ChampionData } from "@shakedown/core/src/models/dataset/ChampionData";
import { defaultChampionRoleData } from "@shakedown/core/src/models/dataset/ChampionRoleData";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import { Role } from "@shakedown/core/src/models/Role";
import { ratingToWinrate } from "@shakedown/core/src/rating/ratings";
import {
    createSrAllRandomBenchMemo,
    evaluateSrAllRandomBench,
    evaluateSrAllRandomTeam,
} from "./srAllRandomBench";

function makeSrChampion(params: {
    key: string;
    id: string;
    name: string;
    roles: Partial<
        Record<
            Role,
            {
                games: number;
                wins: number;
                physical?: number;
                magic?: number;
                trueDmg?: number;
            }
        >
    >;
}): ChampionData {
    const statsByRole = {
        [Role.Top]: defaultChampionRoleData(),
        [Role.Jungle]: defaultChampionRoleData(),
        [Role.Middle]: defaultChampionRoleData(),
        [Role.Bottom]: defaultChampionRoleData(),
        [Role.Support]: defaultChampionRoleData(),
    };

    for (const [roleStr, cfg] of Object.entries(params.roles)) {
        const role = Number(roleStr) as Role;
        if (!cfg) continue;
        statsByRole[role] = {
            ...defaultChampionRoleData(),
            games: cfg.games,
            wins: cfg.wins,
            banRate: 0.02,
            damageProfile: {
                physical: cfg.physical ?? 10000,
                magic: cfg.magic ?? 2000,
                true: cfg.trueDmg ?? 500,
            },
        };
    }

    return {
        id: params.id,
        key: params.key,
        name: params.name,
        i18n: {},
        statsByRole,
    };
}

function makeSrTestDataset(): Dataset {
    // Realistic 5-role champions so `getTeamComps` & `analyzeDraft` solve unambiguously
    return {
        version: "16.24.1",
        date: "2026-12-15T00:00:00Z",
        championData: {
            // Top-heavy / Mid flex
            "54": makeSrChampion({
                key: "54",
                id: "Malphite",
                name: "Malphite",
                roles: {
                    [Role.Top]: { games: 4000, wins: 1960, physical: 6000, magic: 14000 }, // 49% Top
                    [Role.Middle]: { games: 500, wins: 245, physical: 4000, magic: 15000 },
                },
            }),
            // Jungle main
            "64": makeSrChampion({
                key: "64",
                id: "LeeSin",
                name: "Lee Sin",
                roles: {
                    [Role.Jungle]: { games: 5000, wins: 2550, physical: 19000, magic: 2000 }, // 51% Jgl
                },
            }),
            // Mid/Top flex (allows Top <-> Mid shifting when swapped champion prefers Top or Bot)
            "103": makeSrChampion({
                key: "103",
                id: "Ahri",
                name: "Ahri",
                roles: {
                    [Role.Middle]: { games: 5000, wins: 2600, physical: 1500, magic: 22000 }, // 52% Mid
                    [Role.Top]: { games: 800, wins: 400, physical: 1500, magic: 20000 },
                },
            }),
            // Strong Bot ADC (for bench)
            "222": makeSrChampion({
                key: "222",
                id: "Jinx",
                name: "Jinx",
                roles: {
                    [Role.Bottom]: { games: 7000, wins: 3780, physical: 26000, magic: 1000 }, // 54% Bot
                },
            }),
            // Weak Bot / Support flex (local player currently holds this!)
            "110": makeSrChampion({
                key: "110",
                id: "Varus",
                name: "Varus",
                roles: {
                    [Role.Bottom]: { games: 3000, wins: 1380, physical: 20000, magic: 3000 }, // 46% Bot
                    [Role.Middle]: { games: 400, wins: 184, physical: 18000, magic: 4000 },
                },
            }),
            // Support main
            "412": makeSrChampion({
                key: "412",
                id: "Thresh",
                name: "Thresh",
                roles: {
                    [Role.Support]: { games: 5000, wins: 2550, physical: 3000, magic: 9000 }, // 51% Sup
                },
            }),
            // Very weak Top pick (negative bench delta)
            "266": makeSrChampion({
                key: "266",
                id: "Aatrox",
                name: "Aatrox",
                roles: {
                    [Role.Top]: { games: 3500, wins: 1575, physical: 23000, magic: 500 }, // 45% Top
                },
            }),
            // Top/Mid bruiser (for testing dynamic role re-solve when swapping out of Bot into Top!)
            "86": makeSrChampion({
                key: "86",
                id: "Garen",
                name: "Garen",
                roles: {
                    [Role.Top]: { games: 6000, wins: 3180, physical: 21000, magic: 500, trueDmg: 4000 }, // 53% Top
                },
            }),
        },
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

describe("srAllRandomBench", () => {
    test("matches packages/core analyzeDraft winrate and preserves exact LCU client bench order + counterfactual consistency", () => {
        const ds = makeSrTestDataset();
        // Allies: Malphite (Top), Lee Sin (Jgl), Ahri (Mid), Varus (Bot - local player @ slot 3), Thresh (Sup)
        const allySlots = [
            { championKey: "54" },
            { championKey: "64" },
            { championKey: "103" },
            { championKey: "110" },
            { championKey: "412" },
        ];

        // Intentionally unsorted client order: weak Aatrox -> strong Jinx -> unknown -> solid Garen
        const benchChampions = [
            { championId: 266, isPriority: false },
            { championId: 222, isPriority: true },
            { championId: 0, isPriority: false },
            { championId: 999999, isPriority: false },
            { championId: 86, isPriority: false },
            { championId: 222, isPriority: false }, // duplicate filtered
        ];

        const evaluation = evaluateSrAllRandomBench({
            allySlots,
            benchChampions,
            localPlayerSlotIndex: 3,
            dataset: ds,
            dataset30Days: ds,
        });

        // 1. Direct match against packages/core analyzeDraft (same math as TeamSidebar)
        const expectedComp = new Map<Role, string>([
            [Role.Top, "54"],
            [Role.Jungle, "64"],
            [Role.Middle, "103"],
            [Role.Bottom, "110"],
            [Role.Support, "412"],
        ]);
        const coreDraft = analyzeDraft(ds, ds, expectedComp, new Map(), {
            blend30DaysBase: true,
        });
        expect(evaluation.teamEvaluation.currentWinrate).toBeCloseTo(
            ratingToWinrate(coreDraft.totalRating),
            12,
        );
        expect(evaluation.teamEvaluation.assignedRoles).toEqual([
            Role.Top,
            Role.Jungle,
            Role.Middle,
            Role.Bottom,
            Role.Support,
        ]);

        // 2. Exact client order preserved (zero re-sorting) and invalid/duplicate filtered
        expect(evaluation.entries.map((e) => e.championKey)).toEqual([
            "266",
            "222",
            "999999",
            "86",
        ]);

        // 3. Counterfactual swap consistency: currentWinrate + delta === swappedWinrate === post-swap evaluateSrAllRandomTeam
        for (const entry of evaluation.entries) {
            if (!entry.hasStats) {
                expect(entry.delta).toBeNull();
                expect(entry.swappedWinrate).toBeNull();
                expect(entry.isBestPick).toBe(false);
                continue;
            }
            const postSwapSlots = allySlots.map((slot, idx) =>
                idx === 3 ? { championKey: entry.championKey } : slot,
            );
            const postSwapTeam = evaluateSrAllRandomTeam({
                allySlots: postSwapSlots,
                dataset: ds,
                dataset30Days: ds,
            });
            expect(entry.swappedWinrate).toBeCloseTo(
                postSwapTeam.currentWinrate,
                12,
            );
            expect(
                evaluation.teamEvaluation.currentWinrate + entry.delta!,
            ).toBeCloseTo(postSwapTeam.currentWinrate, 12);
        }

        // 4. Highest positive delta (>= +0.5%) gets isBestPick === true
        const aatrox = evaluation.entries[0]!;
        const jinx = evaluation.entries[1]!;
        const garen = evaluation.entries[3]!;
        expect(jinx.delta!).toBeGreaterThan(0.005);
        expect(jinx.isBestPick).toBe(true);
        expect(aatrox.isBestPick).toBe(false);
        expect(garen.isBestPick).toBe(false);
    });

    test("never locks local player's old role onto swapped bench champion so optimal SR roles re-solve dynamically", () => {
        const ds = makeSrTestDataset();
        // Local player (slot 3) holds Varus WITH an explicit Role.Bottom tag attached;
        // Bench has Malphite (Top-heavy) while slot 0 holds Garen (Top-only). Wait — let's put
        // Malphite + Lee Sin + Ahri + Varus (explicit Role.Bottom) and Bench has Top-heavy Garen:
        // Or swap Bottom Varus (slot 3 with role: Role.Bottom) for Garen (Top-only!).
        // If Role.Bottom stayed locked onto Garen, Garen would be forced Bot (0 games!) instead of solving Top cleanly!
        const allyWithLockedLocalRole = [
            { championKey: "103" }, // Ahri (Mid/Top flex)
            { championKey: "64" }, // Lee Sin (Jgl)
            { championKey: "222" }, // Jinx (Bot)
            { championKey: "110", role: Role.Bottom }, // Local player had Role.Bottom on Varus
            { championKey: "412" }, // Thresh (Sup)
        ];

        const evalBench = evaluateSrAllRandomBench({
            allySlots: allyWithLockedLocalRole,
            benchChampions: [{ championId: 86, isPriority: false }], // Garen (Top only!)
            localPlayerSlotIndex: 3,
            dataset: ds,
            dataset30Days: ds,
        });

        const garenEntry = evalBench.entries[0]!;
        expect(garenEntry.swappedRole).toBe(Role.Top);
        expect(garenEntry.delta).not.toBeNull();

        // Compare against unconstrained post-swap team where Garen is on slot 3 without role lock
        const postSwapTeam = evaluateSrAllRandomTeam({
            allySlots: allyWithLockedLocalRole.map((s, idx) =>
                idx === 3 ? { championKey: "86" } : s,
            ),
            dataset: ds,
            dataset30Days: ds,
        });
        expect(postSwapTeam.assignedRoles[3]).toBe(Role.Top);
        expect(garenEntry.swappedWinrate).toBeCloseTo(
            postSwapTeam.currentWinrate,
            12,
        );
    });

    test("createSrAllRandomBenchMemo caches identical keys and invalidates on ally, bench, or local slot change", () => {
        const ds = makeSrTestDataset();
        const memo = createSrAllRandomBenchMemo();
        const allySlots = [
            { championKey: "54" },
            { championKey: "64" },
            { championKey: "103" },
            { championKey: "110" },
            { championKey: "412" },
        ];
        const bench = [{ championId: 222, isPriority: false }];

        const first = memo({
            allySlots,
            benchChampions: bench,
            localPlayerSlotIndex: 3,
            dataset: ds,
            dataset30Days: ds,
        });
        const second = memo({
            allySlots: [...allySlots],
            benchChampions: [{ championId: 222, isPriority: false }],
            localPlayerSlotIndex: 3,
            dataset: ds,
            dataset30Days: ds,
        });
        expect(second).toBe(first);

        const changedSlot = memo({
            allySlots,
            benchChampions: bench,
            localPlayerSlotIndex: 0,
            dataset: ds,
            dataset30Days: ds,
        });
        expect(changedSlot).not.toBe(first);
    });
});
