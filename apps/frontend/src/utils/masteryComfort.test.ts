import { describe, expect, it } from "bun:test";
import { Role } from "@shakedown/core/src/models/Role";
import {
    MS_PER_DAY,
    aggregateChampionMastery,
    computeMasteryComfort,
    computeMasterySaturation,
    computeRecencyFactor,
    formatMasteryPoints,
    formatRecencyDays,
    parseRiotIdInput,
    type StoredMasteryAccount,
} from "./masteryComfort";

const NOW_MS = Date.UTC(2026, 11, 30, 0, 0, 0);

describe("masteryComfort math", () => {
    it("enforces Michaelis-Menten saturation threshold and half-saturation point", () => {
        expect(computeMasterySaturation(-500)).toBe(0);
        expect(computeMasterySaturation(0)).toBe(0);
        expect(computeMasterySaturation(10_000)).toBe(0);
        expect(computeMasterySaturation(60_000)).toBeCloseTo(0.5, 10);
        expect(computeMasterySaturation(250_000)).toBeCloseTo(
            240_000 / 290_000,
            10,
        );
    });

    it("applies steep recency decay with 14d grace and exact 0% at 365d", () => {
        expect(computeRecencyFactor(0, NOW_MS)).toBe(0);
        expect(computeRecencyFactor(-1, NOW_MS)).toBe(0);
        expect(computeRecencyFactor(NaN, NOW_MS)).toBe(0);
        expect(computeRecencyFactor(NOW_MS, NOW_MS)).toBe(1);
        expect(computeRecencyFactor(NOW_MS - 14 * MS_PER_DAY, NOW_MS)).toBe(1);
        expect(
            computeRecencyFactor(NOW_MS - 90 * MS_PER_DAY, NOW_MS),
        ).toBeCloseTo(0.5433, 3);
        expect(
            computeRecencyFactor(NOW_MS - 180 * MS_PER_DAY, NOW_MS),
        ).toBeCloseTo(0.2017, 3);
        expect(computeRecencyFactor(NOW_MS - 365 * MS_PER_DAY, NOW_MS)).toBe(0);
        expect(computeRecencyFactor(NOW_MS - 500 * MS_PER_DAY, NOW_MS)).toBe(0);
    });

    it("matches Lee Sin and Amumu calibration examples", () => {
        const accounts: StoredMasteryAccount[] = [
            {
                puuid: "main",
                gameName: "Main",
                tagLine: "EUW",
                enabled: true,
                lastSyncedAt: NOW_MS,
                champions: {
                    "64": {
                        points: 250_000,
                        level: 20,
                        lastPlayTime: NOW_MS - 4 * MS_PER_DAY,
                    },
                    "32": {
                        points: 60_000,
                        level: 10,
                        lastPlayTime: NOW_MS - 1 * MS_PER_DAY,
                    },
                },
            },
        ];
        const aggregated = aggregateChampionMastery(accounts);
        const skillcapDeltas = {
            "64": { [String(Role.Jungle)]: 0.0682 },
            "32": { [String(Role.Jungle)]: 0.029 },
        };

        const leeSin = computeMasteryComfort({
            championKey: "64",
            role: Role.Jungle,
            preset: "balanced",
            skillcapDeltas,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        expect(leeSin.bonusPct).toBeCloseTo(2.8221, 3);
        expect(leeSin.recencyFactor).toBe(1);

        const amumu = computeMasteryComfort({
            championKey: "32",
            role: Role.Jungle,
            preset: "balanced",
            skillcapDeltas,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        expect(amumu.bonusPct).toBeCloseTo(0.725, 3);

        // Strict per-role lookup: missing role delta yields 0
        const leeSinTop = computeMasteryComfort({
            championKey: "64",
            role: Role.Top,
            preset: "balanced",
            skillcapDeltas,
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        expect(leeSinTop.bonusPct).toBe(0);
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
                        lastPlayTime: NOW_MS - 200 * MS_PER_DAY,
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
        expect(aggregated["64"]?.contributingAccounts.map((a) => a.puuid)).toEqual([
            "acc-1",
            "acc-2",
        ]);
    });

    it("returns 0 bonus for off preset, missing skillcapDeltas, or 1y+ inactive mastery", () => {
        const aggregated = aggregateChampionMastery([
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
                        lastPlayTime: NOW_MS - 400 * MS_PER_DAY,
                    },
                },
            },
        ]);

        const inactive = computeMasteryComfort({
            championKey: "64",
            role: Role.Jungle,
            preset: "strong",
            skillcapDeltas: { "64": { "1": 0.0682 } },
            aggregatedMastery: aggregated,
            nowMs: NOW_MS,
        });
        expect(inactive.bonusPct).toBe(0);
        expect(inactive.isInactiveOverYear).toBe(true);

        const activeAgg = aggregateChampionMastery([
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
                },
            },
        ]);

        expect(
            computeMasteryComfort({
                championKey: "64",
                role: Role.Jungle,
                preset: "off",
                skillcapDeltas: { "64": { "1": 0.0682 } },
                aggregatedMastery: activeAgg,
                nowMs: NOW_MS,
            }).bonusPct,
        ).toBe(0);

        expect(
            computeMasteryComfort({
                championKey: "64",
                role: Role.Jungle,
                preset: "balanced",
                skillcapDeltas: undefined,
                aggregatedMastery: activeAgg,
                nowMs: NOW_MS,
            }).bonusPct,
        ).toBe(0);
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
        expect(formatRecencyDays(NOW_MS - 400 * MS_PER_DAY, NOW_MS)).toBe(
            "1y+ ago",
        );
    });
});
