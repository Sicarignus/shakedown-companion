import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import type { ChampionData } from "../models/dataset/ChampionData";
import type { ChampionRoleData } from "../models/dataset/ChampionRoleData";
import type { Dataset } from "../models/dataset/Dataset";
import { summarizeTeamDamageProfile } from "./damage-distribution";

function makeRoleStats(
    games: number,
    damageProfile: { physical: number; magic: number; true: number },
): ChampionRoleData {
    return {
        games,
        wins: Math.round(games * 0.5),
        matchup: {
            [Role.Top]: {},
            [Role.Jungle]: {},
            [Role.Middle]: {},
            [Role.Bottom]: {},
            [Role.Support]: {},
        },
        synergy: {
            [Role.Top]: {},
            [Role.Jungle]: {},
            [Role.Middle]: {},
            [Role.Bottom]: {},
            [Role.Support]: {},
        },
        damageProfile,
        statsByTime: [],
    };
}

function makeChampion(
    key: string,
    id: string,
    roles: Partial<Record<Role, ChampionRoleData>>,
): ChampionData {
    const empty = makeRoleStats(0, { physical: 0, magic: 0, true: 0 });
    return {
        id,
        key,
        name: id,
        i18n: {},
        statsByRole: {
            [Role.Top]: roles[Role.Top] ?? empty,
            [Role.Jungle]: roles[Role.Jungle] ?? empty,
            [Role.Middle]: roles[Role.Middle] ?? empty,
            [Role.Bottom]: roles[Role.Bottom] ?? empty,
            [Role.Support]: roles[Role.Support] ?? empty,
        },
    };
}

const mockDataset: Dataset = {
    version: "16.24.1",
    date: "2026-12-11T00:00:00.000Z",
    championData: {
        "238": makeChampion("238", "Zed", {
            [Role.Jungle]: makeRoleStats(500, { physical: 90, magic: 6, true: 4 }),
            [Role.Middle]: makeRoleStats(5000, { physical: 92, magic: 4, true: 4 }),
        }),
        "157": makeChampion("157", "Yasuo", {
            [Role.Top]: makeRoleStats(1000, { physical: 84, magic: 8, true: 8 }),
            [Role.Middle]: makeRoleStats(4000, { physical: 85, magic: 7, true: 8 }),
        }),
        "51": makeChampion("51", "Caitlyn", {
            [Role.Bottom]: makeRoleStats(7000, { physical: 90, magic: 5, true: 5 }),
        }),
        "103": makeChampion("103", "Ahri", {
            [Role.Middle]: makeRoleStats(6000, { physical: 15, magic: 68, true: 17 }),
        }),
        "99": makeChampion("99", "Lux", {
            [Role.Middle]: makeRoleStats(2000, { physical: 10, magic: 86, true: 4 }),
            [Role.Support]: makeRoleStats(4000, { physical: 10, magic: 86, true: 4 }),
        }),
        "54": makeChampion("54", "Malphite", {
            [Role.Top]: makeRoleStats(4500, { physical: 30, magic: 67, true: 3 }),
            [Role.Jungle]: makeRoleStats(800, { physical: 28, magic: 69, true: 3 }),
            [Role.Middle]: makeRoleStats(600, { physical: 14, magic: 83, true: 3 }),
            [Role.Support]: makeRoleStats(500, { physical: 18, magic: 79, true: 3 }),
        }),
    },
    itemData: {},
    runeData: {},
    runePathData: {},
    statShardData: {},
    summonerSpellData: {},
};

describe("summarizeTeamDamageProfile", () => {
    it("identifies FULL_AD compositions (>= 82% physical)", () => {
        const summary = summarizeTeamDamageProfile(["238", "157", "51"], mockDataset);
        expect(summary.validChampions).toBe(3);
        expect(summary.physicalShare).toBeCloseTo((0.92 + 0.85 + 0.90) / 3, 4);
        expect(summary.warning).toBe("FULL_AD");
    });

    it("identifies HEAVY_AD and HEAVY_AP compositions (>= 72% and < 82%)", () => {
        // Ahri (68% magic) + Lux (86% magic) + Malphite Top (67% magic) -> avg 73.67% magic => HEAVY_AP
        const heavyAp = summarizeTeamDamageProfile(["103", "99", "54"], mockDataset);
        expect(heavyAp.validChampions).toBe(3);
        expect(heavyAp.magicShare).toBeCloseTo((0.68 + 0.86 + 0.67) / 3, 4);
        expect(heavyAp.warning).toBe("HEAVY_AP");

        // Zed (92% phys) + Caitlyn (90% phys) + Malphite Top (30% phys) + Yasuo (85% phys) -> 74.25% phys => HEAVY_AD
        const heavyAd = summarizeTeamDamageProfile(
            ["238", "51", "54", "157"],
            mockDataset,
        );
        expect(heavyAd.physicalShare).toBeCloseTo((0.92 + 0.90 + 0.30 + 0.85) / 4, 4);
        expect(heavyAd.warning).toBe("HEAVY_AD");
    });

    it("identifies FULL_AP and respects explicit role overrides", () => {
        const fullAp = summarizeTeamDamageProfile(
            [
                { championKey: "99", role: Role.Support },
                { championKey: "54", role: Role.Middle }, // Malphite Mid has 83% magic
            ],
            mockDataset,
        );
        expect(fullAp.magicShare).toBeCloseTo((0.86 + 0.83) / 2, 4);
        expect(fullAp.warning).toBe("FULL_AP");
    });

    it("returns null warning for balanced teams and empty inputs", () => {
        const balanced = summarizeTeamDamageProfile(
            ["238", "99", "51", "103"],
            mockDataset,
        );
        expect(balanced.warning).toBeNull();
        expect(balanced.physicalShare + balanced.magicShare + balanced.trueShare).toBeCloseTo(1, 5);

        const empty = summarizeTeamDamageProfile(["99999"], mockDataset);
        expect(empty).toEqual({
            physicalShare: 0,
            magicShare: 0,
            trueShare: 0,
            warning: null,
            validChampions: 0,
        });
    });
});
