import { describe, expect, it } from "bun:test";
import { Role } from "@shakedown/core/src/models/Role";
import {
    MS_PER_DAY,
    aggregateChampionMastery,
    areLiveAllySlotIdentitiesEqual,
    computeMasteryComfort,
    computeMasterySaturation,
    computeRecencyFactor,
    formatDifficultyTierLabel,
    formatMasteryPoints,
    formatRecencyDays,
    normalizeChampionDifficulty,
    normalizeValidLcuPuuid,
    parseRiotIdInput,
    resolveActiveDraftMasterySource,
    toSingleAccountAggregatedMastery,
    type EphemeralTeammateMastery,
    type LiveAllySlotIdentity,
    type StoredMasteryAccount,
} from "./masteryComfort";

const NOW_MS = Date.UTC(2026, 11, 30, 0, 0, 0);

describe("masteryComfort math", () => {
    it("enforces difficulty-specific Hill S-curve midpoints (p0 + K = 0.5) and natural crossover", () => {
        expect(computeMasterySaturation(-500, 1)).toBe(0);
        expect(computeMasterySaturation(0, 2)).toBe(0);
        expect(computeMasterySaturation(10_000, 3)).toBe(0);

        // Exact midpoints (p0 + K -> 0.5)
        expect(computeMasterySaturation(55_000, 1)).toBe(0.5);
        expect(computeMasterySaturation(85_000, 2)).toBe(0.5);
        expect(computeMasterySaturation(130_000, 3)).toBe(0.5);

        // Default difficulty normalization (missing/invalid -> Tier 2)
        expect(normalizeChampionDifficulty(1)).toBe(1);
        expect(normalizeChampionDifficulty(2)).toBe(2);
        expect(normalizeChampionDifficulty(3)).toBe(3);
        expect(normalizeChampionDifficulty(0)).toBe(2);
        expect(normalizeChampionDifficulty(4)).toBe(2);
        expect(normalizeChampionDifficulty(undefined)).toBe(2);
        expect(normalizeChampionDifficulty(null)).toBe(2);
        expect(normalizeChampionDifficulty(NaN)).toBe(2);
        expect(normalizeChampionDifficulty("3")).toBe(2);

        const aggAt = (points: number) => ({
            x: {
                totalPoints: points,
                lastPlayTime: NOW_MS,
                contributingAccounts: [],
            },
        });

        // At M7 (42_600): Tier 1 (+0.57) > Tier 2 (+0.45) > Tier 3 (+0.32)
        const m7t1 = computeMasteryComfort({
            championKey: "x",
            role: Role.Middle,
            enabled: true,
            difficulty: 1,
            aggregatedMastery: aggAt(42_600),
            nowMs: NOW_MS,
        });
        const m7t2 = computeMasteryComfort({
            championKey: "x",
            role: Role.Middle,
            enabled: true,
            difficulty: 2,
            aggregatedMastery: aggAt(42_600),
            nowMs: NOW_MS,
        });
        const m7t3 = computeMasteryComfort({
            championKey: "x",
            role: Role.Middle,
            enabled: true,
            difficulty: 3,
            aggregatedMastery: aggAt(42_600),
            nowMs: NOW_MS,
        });
        expect(m7t1.bonusPct).toBeCloseTo(0.572, 3);
        expect(m7t2.bonusPct).toBeCloseTo(0.445, 3);
        expect(m7t3.bonusPct).toBeCloseTo(0.322, 3);
        expect(m7t1.bonusPct).toBeGreaterThan(m7t2.bonusPct);
        expect(m7t2.bonusPct).toBeGreaterThan(m7t3.bonusPct);

        // At OTP (500_000): Tier 3 (+2.32) > Tier 2 (+1.89) > Tier 1 (+1.46)
        const otpT1 = computeMasteryComfort({
            championKey: "x",
            role: Role.Middle,
            enabled: true,
            difficulty: 1,
            aggregatedMastery: aggAt(500_000),
            nowMs: NOW_MS,
        });
        const otpT2 = computeMasteryComfort({
            championKey: "x",
            role: Role.Middle,
            enabled: true,
            difficulty: 2,
            aggregatedMastery: aggAt(500_000),
            nowMs: NOW_MS,
        });
        const otpT3 = computeMasteryComfort({
            championKey: "x",
            role: Role.Middle,
            enabled: true,
            difficulty: 3,
            aggregatedMastery: aggAt(500_000),
            nowMs: NOW_MS,
        });
        expect(otpT1.bonusPct).toBeCloseTo(1.459, 3);
        expect(otpT2.bonusPct).toBeCloseTo(1.887, 3);
        expect(otpT3.bonusPct).toBeCloseTo(2.319, 3);
        expect(otpT3.bonusPct).toBeGreaterThan(otpT2.bonusPct);
        expect(otpT2.bonusPct).toBeGreaterThan(otpT1.bonusPct);
    });

    it("applies quadratic 7d -> 180d recency rust decay", () => {
        expect(computeRecencyFactor(0, NOW_MS)).toBe(0);
        expect(computeRecencyFactor(-1, NOW_MS)).toBe(0);
        expect(computeRecencyFactor(NaN, NOW_MS)).toBe(0);
        expect(computeRecencyFactor(NOW_MS, NOW_MS)).toBe(1);
        expect(computeRecencyFactor(NOW_MS - 7 * MS_PER_DAY, NOW_MS)).toBe(1);
        expect(
            computeRecencyFactor(NOW_MS - 30 * MS_PER_DAY, NOW_MS),
        ).toBeCloseTo(0.7518, 3);
        expect(
            computeRecencyFactor(NOW_MS - 39 * MS_PER_DAY, NOW_MS),
        ).toBeCloseTo(0.6643, 3);
        expect(
            computeRecencyFactor(NOW_MS - 60 * MS_PER_DAY, NOW_MS),
        ).toBeCloseTo(0.4811, 3);
        expect(
            computeRecencyFactor(NOW_MS - 90 * MS_PER_DAY, NOW_MS),
        ).toBeCloseTo(0.2706, 3);
        expect(
            computeRecencyFactor(NOW_MS - 120 * MS_PER_DAY, NOW_MS),
        ).toBeCloseTo(0.1203, 3);
        expect(computeRecencyFactor(NOW_MS - 180 * MS_PER_DAY, NOW_MS)).toBe(0);
        expect(computeRecencyFactor(NOW_MS - 365 * MS_PER_DAY, NOW_MS)).toBe(0);
    });

    it("matches reference live champions consistently across all SR roles with no off-role cutoff", () => {
        const accounts: StoredMasteryAccount[] = [
            {
                puuid: "main",
                gameName: "Main",
                tagLine: "EUW",
                enabled: true,
                lastSyncedAt: NOW_MS,
                champions: {
                    "90": {
                        points: 1_200_000,
                        level: 50,
                        lastPlayTime: NOW_MS - 10 * MS_PER_DAY,
                    },
                    "14": {
                        points: 300_000,
                        level: 25,
                        lastPlayTime: NOW_MS - 5 * MS_PER_DAY,
                    },
                    "44": {
                        points: 2_430_000,
                        level: 100,
                        lastPlayTime: NOW_MS,
                    },
                    "122": {
                        points: 2_050_000,
                        level: 95,
                        lastPlayTime: NOW_MS - 8 * MS_PER_DAY,
                    },
                    "267": {
                        points: 184_000,
                        level: 18,
                        lastPlayTime: NOW_MS - 39 * MS_PER_DAY,
                    },
                    "238": {
                        points: 306_000,
                        level: 25,
                        lastPlayTime: NOW_MS - 23 * MS_PER_DAY,
                    },
                    "268": {
                        points: 500_000,
                        level: 40,
                        lastPlayTime: NOW_MS - 3 * MS_PER_DAY,
                    },
                },
            },
        ];
        const aggregated = aggregateChampionMastery(accounts);

        // Autofilled main (e.g. Malzahar Mid, Top, Bot) keeps exact same +1.44 pp bonus across all SR roles
        const malzaharMid = computeMasteryComfort({
            championKey: "90",
            role: Role.Middle,
            enabled: true,
            difficulty: 1,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        const malzaharTop = computeMasteryComfort({
            championKey: "90",
            role: Role.Top,
            enabled: true,
            difficulty: 1,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        const malzaharBot = computeMasteryComfort({
            championKey: "90",
            role: Role.Bottom,
            enabled: true,
            difficulty: 1,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        expect(malzaharMid.bonusPct).toBeCloseTo(1.438, 3);
        expect(malzaharTop.bonusPct).toBe(malzaharMid.bonusPct);
        expect(malzaharBot.bonusPct).toBe(malzaharMid.bonusPct);
        expect(malzaharMid.difficulty).toBe(1);

        const sionTop = computeMasteryComfort({
            championKey: "14",
            role: Role.Top,
            enabled: true,
            difficulty: 1,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        const sionJgl = computeMasteryComfort({
            championKey: "14",
            role: Role.Jungle,
            enabled: true,
            difficulty: 1,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        const sionMid = computeMasteryComfort({
            championKey: "14",
            role: Role.Middle,
            enabled: true,
            difficulty: 1,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        expect(sionTop.bonusPct).toBeCloseTo(1.414, 3);
        expect(sionJgl.bonusPct).toBe(sionTop.bonusPct);
        expect(sionMid.bonusPct).toBe(sionTop.bonusPct);

        const taric = computeMasteryComfort({
            championKey: "44",
            role: Role.Support,
            enabled: true,
            difficulty: 2,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        const darius = computeMasteryComfort({
            championKey: "122",
            role: Role.Top,
            enabled: true,
            difficulty: 2,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        const nami = computeMasteryComfort({
            championKey: "267",
            role: Role.Support,
            enabled: true,
            difficulty: 2,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        expect(taric.bonusPct).toBeCloseTo(1.989, 3);
        expect(darius.bonusPct).toBeCloseTo(1.963, 3);
        expect(nami.bonusPct).toBeCloseTo(1.036, 3);

        const zedTop = computeMasteryComfort({
            championKey: "238",
            role: Role.Top,
            enabled: true,
            difficulty: 3,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        const zedMid = computeMasteryComfort({
            championKey: "238",
            role: Role.Middle,
            enabled: true,
            difficulty: 3,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        expect(zedTop.bonusPct).toBeCloseTo(1.702, 3);
        expect(zedMid.bonusPct).toBe(zedTop.bonusPct);

        const azir = computeMasteryComfort({
            championKey: "268",
            role: Role.Middle,
            enabled: true,
            difficulty: 3,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        expect(azir.bonusPct).toBeCloseTo(2.319, 3);
    });

    it("sums enabled accounts, takes max lastPlayTime, and excludes disabled accounts", () => {
        const accounts: StoredMasteryAccount[] = [
            {
                puuid: "acc-1",
                gameName: "Main",
                tagLine: "EUW",
                enabled: true,
                lastSyncedAt: NOW_MS,
                champions: {
                    "64": {
                        points: 40_000,
                        level: 8,
                        lastPlayTime: NOW_MS - 120 * MS_PER_DAY,
                    },
                },
            },
            {
                puuid: "acc-2",
                gameName: "Smurf",
                tagLine: "EUW",
                enabled: true,
                lastSyncedAt: NOW_MS,
                champions: {
                    "64": {
                        points: 20_000,
                        level: 6,
                        lastPlayTime: NOW_MS - 5 * MS_PER_DAY,
                    },
                },
            },
            {
                puuid: "acc-3",
                gameName: "Disabled",
                tagLine: "EUW",
                enabled: false,
                lastSyncedAt: NOW_MS,
                champions: {
                    "64": {
                        points: 500_000,
                        level: 40,
                        lastPlayTime: NOW_MS,
                    },
                },
            },
        ];

        const aggregated = aggregateChampionMastery(accounts);
        expect(aggregated["64"]?.totalPoints).toBe(60_000);
        expect(aggregated["64"]?.lastPlayTime).toBe(NOW_MS - 5 * MS_PER_DAY);
        expect(
            aggregated["64"]?.contributingAccounts.map((a) => a.puuid),
        ).toEqual(["acc-1", "acc-2"]);
    });

    it("returns 0 bonus when disabled, muted, or 6mo+ inactive and defaults missing difficulty to Tier 2", () => {
        const inactiveAgg = aggregateChampionMastery([
            {
                puuid: "main",
                gameName: "Main",
                tagLine: "EUW",
                enabled: true,
                lastSyncedAt: NOW_MS,
                champions: {
                    "64": {
                        points: 200_000,
                        level: 15,
                        lastPlayTime: NOW_MS - 190 * MS_PER_DAY,
                    },
                },
            },
        ]);

        const inactive = computeMasteryComfort({
            championKey: "64",
            role: Role.Jungle,
            enabled: true,
            difficulty: 3,
            aggregatedMastery: inactiveAgg,
            nowMs: NOW_MS,
        });
        expect(inactive.bonusPct).toBe(0);
        expect(inactive.isInactiveOverSixMonths).toBe(true);

        const activeAgg = aggregateChampionMastery([
            {
                puuid: "main",
                gameName: "Main",
                tagLine: "EUW",
                enabled: true,
                lastSyncedAt: NOW_MS,
                champions: {
                    "64": {
                        points: 85_000,
                        level: 15,
                        lastPlayTime: NOW_MS,
                    },
                },
            },
        ]);

        const muted = computeMasteryComfort({
            championKey: "64",
            role: Role.Jungle,
            enabled: true,
            difficulty: 3,
            aggregatedMastery: activeAgg,
            nowMs: NOW_MS,
            isMuted: true,
        });
        expect(muted.bonusPct).toBe(0);
        expect(muted.isMuted).toBe(true);
        expect(muted.totalPoints).toBe(85_000);
        expect(muted.recencyFactor).toBe(1);

        expect(
            computeMasteryComfort({
                championKey: "64",
                role: Role.Jungle,
                enabled: false,
                difficulty: 3,
                aggregatedMastery: activeAgg,
                nowMs: NOW_MS,
            }).bonusPct,
        ).toBe(0);

        // Missing/undefined difficulty defaults smoothly to Tier 2 (85k => 0.5 * 2.0 = 1.0 pp)
        const defaulted = computeMasteryComfort({
            championKey: "64",
            role: Role.Jungle,
            enabled: true,
            difficulty: undefined,
            aggregatedMastery: activeAgg,
            nowMs: NOW_MS,
        });
        expect(defaulted.difficulty).toBe(2);
        expect(defaulted.bonusPct).toBe(1.0);
        expect(defaulted.status).toBe("active");
    });

    it("preserves full metadata and exact status for unplayed, below-threshold, inactive, muted, and disabled states", () => {
        expect(formatDifficultyTierLabel(1)).toBe("Low");
        expect(formatDifficultyTierLabel(2)).toBe("Moderate");
        expect(formatDifficultyTierLabel(3)).toBe("High");

        // 0 points -> unplayed
        const unplayed = computeMasteryComfort({
            championKey: "99",
            role: Role.Middle,
            enabled: true,
            difficulty: 1,
            aggregatedMastery: {},
            nowMs: NOW_MS,
        });
        expect(unplayed.bonusPct).toBe(0);
        expect(unplayed.totalPoints).toBe(0);
        expect(unplayed.lastPlayTime).toBe(0);
        expect(unplayed.recencyFactor).toBe(0);
        expect(unplayed.saturation).toBe(0);
        expect(unplayed.difficulty).toBe(1);
        expect(unplayed.status).toBe("unplayed");

        // 4_800 points -> below_threshold with preserved metadata
        const belowLastPlayed = NOW_MS - 3 * MS_PER_DAY;
        const belowAgg = aggregateChampionMastery([
            {
                puuid: "main",
                gameName: "Main",
                tagLine: "EUW",
                enabled: true,
                lastSyncedAt: NOW_MS,
                champions: {
                    "103": {
                        points: 4_800,
                        level: 4,
                        lastPlayTime: belowLastPlayed,
                    },
                },
            },
        ]);
        const below = computeMasteryComfort({
            championKey: "103",
            role: Role.Middle,
            enabled: true,
            difficulty: 2,
            aggregatedMastery: belowAgg,
            nowMs: NOW_MS,
        });
        expect(below.bonusPct).toBe(0);
        expect(below.totalPoints).toBe(4_800);
        expect(below.lastPlayTime).toBe(belowLastPlayed);
        expect(below.recencyFactor).toBe(1);
        expect(below.saturation).toBe(0);
        expect(below.difficulty).toBe(2);
        expect(below.status).toBe("below_threshold");

        // Inactive (6mo+), muted, disabled, active
        const highAgg = aggregateChampionMastery([
            {
                puuid: "main",
                gameName: "Main",
                tagLine: "EUW",
                enabled: true,
                lastSyncedAt: NOW_MS,
                champions: {
                    "64": {
                        points: 200_000,
                        level: 15,
                        lastPlayTime: NOW_MS,
                    },
                    "32": {
                        points: 200_000,
                        level: 15,
                        lastPlayTime: NOW_MS - 200 * MS_PER_DAY,
                    },
                },
            },
        ]);
        expect(
            computeMasteryComfort({
                championKey: "64",
                role: Role.Jungle,
                enabled: true,
                difficulty: 3,
                aggregatedMastery: highAgg,
                nowMs: NOW_MS,
            }).status,
        ).toBe("active");
        expect(
            computeMasteryComfort({
                championKey: "64",
                role: Role.Jungle,
                enabled: false,
                difficulty: 3,
                aggregatedMastery: highAgg,
                nowMs: NOW_MS,
            }).status,
        ).toBe("disabled");
        expect(
            computeMasteryComfort({
                championKey: "64",
                role: Role.Jungle,
                enabled: true,
                difficulty: 3,
                aggregatedMastery: highAgg,
                nowMs: NOW_MS,
                isMuted: true,
            }).status,
        ).toBe("muted");
        expect(
            computeMasteryComfort({
                championKey: "32",
                role: Role.Jungle,
                enabled: true,
                difficulty: 1,
                aggregatedMastery: highAgg,
                nowMs: NOW_MS,
            }).status,
        ).toBe("inactive");
    });

    it("parses Riot IDs and formats points and recency labels cleanly", () => {
        expect(parseRiotIdInput("  Faker # KR1 ")).toEqual({
            ok: true,
            gameName: "Faker",
            tagLine: "KR1",
        });
        expect(parseRiotIdInput("Hide on bush#KR1")).toEqual({
            ok: true,
            gameName: "Hide on bush",
            tagLine: "KR1",
        });
        expect(parseRiotIdInput("NoTag").ok).toBe(false);
        expect(parseRiotIdInput("#KR1").ok).toBe(false);
        expect(parseRiotIdInput("Faker#").ok).toBe(false);
        expect(parseRiotIdInput("A#B#C").ok).toBe(false);

        expect(formatMasteryPoints(0)).toBe("0");
        expect(formatMasteryPoints(850)).toBe("850");
        expect(formatMasteryPoints(60_240)).toBe("60.2k");
        expect(formatMasteryPoints(10_000)).toBe("10k");
        expect(formatMasteryPoints(250_000)).toBe("250k");
        expect(formatMasteryPoints(1_250_000)).toBe("1.25M");

        expect(formatRecencyDays(0, NOW_MS)).toBe("Unknown");
        expect(formatRecencyDays(NOW_MS - 3600_000, NOW_MS)).toBe("today");
        expect(formatRecencyDays(NOW_MS - 4 * MS_PER_DAY, NOW_MS)).toBe(
            "4d ago",
        );
        expect(formatRecencyDays(NOW_MS - 190 * MS_PER_DAY, NOW_MS)).toBe(
            "190d ago",
        );
        expect(formatRecencyDays(NOW_MS - 400 * MS_PER_DAY, NOW_MS)).toBe(
            "1y+ ago",
        );
    });
});

describe("live teammate mastery routing", () => {
    const userAgg = aggregateChampionMastery([
        {
            puuid: "self-puuid",
            gameName: "Me",
            tagLine: "EUW",
            enabled: true,
            lastSyncedAt: NOW_MS,
            champions: {
                "64": { points: 250_000, level: 20, lastPlayTime: NOW_MS },
            },
        },
    ]);
    const userMuted = new Set<string>(["64"]);
    const matePuuid = "11111111-2222-3333-4444-555555555555";
    const mateEntry: EphemeralTeammateMastery = {
        puuid: matePuuid,
        riotId: "MateName#EUW",
        champions: {
            "64": {
                points: 185_000,
                level: 16,
                lastPlayTime: NOW_MS - 3 * MS_PER_DAY,
            },
        },
    };
    const allySlots: (LiveAllySlotIdentity | null)[] = [
        {
            cellId: 0,
            puuid: "self-puuid",
            riotId: "Me#EUW",
            isLocalPlayer: true,
        },
        {
            cellId: 1,
            puuid: matePuuid,
            riotId: "MateName#EUW",
            isLocalPlayer: false,
        },
        {
            cellId: 2,
            puuid: null,
            riotId: null,
            isLocalPlayer: false,
        },
    ];

    it("normalizes valid and anonymized LCU PUUIDs strictly", () => {
        expect(normalizeValidLcuPuuid(`  ${matePuuid}  `)).toBe(matePuuid);
        expect(normalizeValidLcuPuuid("")).toBeNull();
        expect(normalizeValidLcuPuuid("   ")).toBeNull();
        expect(normalizeValidLcuPuuid("0")).toBeNull();
        expect(
            normalizeValidLcuPuuid("00000000-0000-0000-0000-000000000000"),
        ).toBeNull();
        expect(normalizeValidLcuPuuid("0000-0000")).toBeNull();
        expect(normalizeValidLcuPuuid(null)).toBeNull();
        expect(normalizeValidLcuPuuid(undefined)).toBeNull();
        expect(normalizeValidLcuPuuid(12345)).toBeNull();
    });

    it("routes self, teammate, paused, loading, anonymous, opponent, and manual selections accurately", () => {
        // Opponent slot never leaks user mastery
        expect(
            resolveActiveDraftMasterySource({
                selection: { team: "opponent", index: 0 },
                isLiveSrChampSelect: true,
                allySlotIdentities: allySlots,
                teammateMasteryByPuuid: { [matePuuid]: mateEntry },
                useTeammateMastery: true,
                userAggregatedMastery: userAgg,
                userMutedChampionKeys: userMuted,
            }),
        ).toEqual({ kind: "none", reason: "opponent" });

        // Local player slot uses self mastery and personal mutes
        const selfSource = resolveActiveDraftMasterySource({
            selection: { team: "ally", index: 0 },
            isLiveSrChampSelect: true,
            allySlotIdentities: allySlots,
            teammateMasteryByPuuid: { [matePuuid]: mateEntry },
            useTeammateMastery: true,
            userAggregatedMastery: userAgg,
            userMutedChampionKeys: userMuted,
        });
        expect(selfSource.kind).toBe("self");
        if (selfSource.kind === "self") {
            expect(selfSource.mutedChampionKeys.has("64")).toBe(true);
        }

        // Teammate slot uses teammate mastery and ignores user's personal Ex-OTP mute list
        const mateSource = resolveActiveDraftMasterySource({
            selection: { team: "ally", index: 1 },
            isLiveSrChampSelect: true,
            allySlotIdentities: allySlots,
            teammateMasteryByPuuid: { [matePuuid]: mateEntry },
            useTeammateMastery: true,
            userAggregatedMastery: userAgg,
            userMutedChampionKeys: userMuted,
        });
        expect(mateSource.kind).toBe("teammate");
        if (mateSource.kind === "teammate") {
            const comfort = computeMasteryComfort({
                championKey: "64",
                role: Role.Jungle,
                enabled: true,
                difficulty: 3,
                aggregatedMastery: toSingleAccountAggregatedMastery(
                    mateSource,
                    "64",
                ),
                nowMs: NOW_MS,
                isMuted: false,
            });
            expect(comfort.totalPoints).toBe(185_000);
            expect(comfort.bonusPct).toBeGreaterThan(1.4);
            expect(comfort.contributingAccounts[0]?.riotId).toBe(
                "MateName#EUW",
            );
        }

        // Teammate slot loading when not yet cached
        expect(
            resolveActiveDraftMasterySource({
                selection: { team: "ally", index: 1 },
                isLiveSrChampSelect: true,
                allySlotIdentities: allySlots,
                teammateMasteryByPuuid: {},
                useTeammateMastery: true,
                userAggregatedMastery: userAgg,
                userMutedChampionKeys: userMuted,
            }),
        ).toEqual({
            kind: "none",
            reason: "teammate_loading",
            teammateRiotId: "MateName#EUW",
        });

        // Teammate slot paused when toggled off
        expect(
            resolveActiveDraftMasterySource({
                selection: { team: "ally", index: 1 },
                isLiveSrChampSelect: true,
                allySlotIdentities: allySlots,
                teammateMasteryByPuuid: { [matePuuid]: mateEntry },
                useTeammateMastery: false,
                userAggregatedMastery: userAgg,
                userMutedChampionKeys: userMuted,
            }),
        ).toEqual({
            kind: "none",
            reason: "teammate_paused",
            teammateRiotId: "MateName#EUW",
        });

        // Anonymous teammate never leaks user's own mastery
        expect(
            resolveActiveDraftMasterySource({
                selection: { team: "ally", index: 2 },
                isLiveSrChampSelect: true,
                allySlotIdentities: allySlots,
                teammateMasteryByPuuid: { [matePuuid]: mateEntry },
                useTeammateMastery: true,
                userAggregatedMastery: userAgg,
                userMutedChampionKeys: userMuted,
            }),
        ).toEqual({ kind: "none", reason: "anonymous_teammate" });

        // Manual theorycraft always uses self mastery
        const manualSource = resolveActiveDraftMasterySource({
            selection: { team: "ally", index: 1 },
            isLiveSrChampSelect: false,
            allySlotIdentities: allySlots,
            teammateMasteryByPuuid: { [matePuuid]: mateEntry },
            useTeammateMastery: true,
            userAggregatedMastery: userAgg,
            userMutedChampionKeys: userMuted,
        });
        expect(manualSource.kind).toBe("self");
    });

    it("checks live ally slot identity equality accurately for polling stability", () => {
        const clone = allySlots.map((slot) => (slot ? { ...slot } : null));
        expect(areLiveAllySlotIdentitiesEqual(allySlots, clone)).toBe(true);

        const changedPuuid = allySlots.map((slot, i) =>
            i === 2 ? { ...slot!, puuid: "new-puuid" } : slot,
        );
        expect(areLiveAllySlotIdentitiesEqual(allySlots, changedPuuid)).toBe(
            false,
        );
        expect(
            areLiveAllySlotIdentitiesEqual(allySlots, allySlots.slice(0, 2)),
        ).toBe(false);
    });
});
