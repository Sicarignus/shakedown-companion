import { describe, expect, it } from "bun:test";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import { Role } from "@shakedown/core/src/models/Role";
import type { LiveGameSnapshot } from "../api/live-api";
import type { TeamPick } from "../contexts/DraftContext";
import {
    isMatchStartedOrEndedPhase,
    shouldProcessChampSelectSession,
} from "./lcuSyncGuards";
import {
    computeLoadingRoleSyncPlan,
    countLockedChampions,
    resolveCollisionFreeTeamRoles,
} from "./loadingRoleSync";
import { computeGameflowLoadingRoleSyncPlan } from "./matchPhase";

function makeStats(gamesByRole: Partial<Record<Role, number>>) {
    return {
        [Role.Top]: { games: gamesByRole[Role.Top] ?? 0, wins: 0 },
        [Role.Jungle]: { games: gamesByRole[Role.Jungle] ?? 0, wins: 0 },
        [Role.Middle]: { games: gamesByRole[Role.Middle] ?? 0, wins: 0 },
        [Role.Bottom]: { games: gamesByRole[Role.Bottom] ?? 0, wins: 0 },
        [Role.Support]: { games: gamesByRole[Role.Support] ?? 0, wins: 0 },
    };
}

function makeTestDataset(): Dataset {
    return {
        version: "16.24.1",
        date: "2026-12-30T00:00:00Z",
        championData: {
            "86": { key: "86", id: "Garen", name: "Garen", statsByRole: makeStats({ [Role.Top]: 1000 }) },
            "64": { key: "64", id: "LeeSin", name: "Lee Sin", statsByRole: makeStats({ [Role.Jungle]: 1000 }) },
            "103": { key: "103", id: "Ahri", name: "Ahri", statsByRole: makeStats({ [Role.Middle]: 1000 }) },
            "222": { key: "222", id: "Jinx", name: "Jinx", statsByRole: makeStats({ [Role.Bottom]: 1000 }) },
            "412": { key: "412", id: "Thresh", name: "Thresh", statsByRole: makeStats({ [Role.Support]: 1000 }) },
            "122": { key: "122", id: "Darius", name: "Darius", statsByRole: makeStats({ [Role.Top]: 1000 }) },
            "254": { key: "254", id: "Vi", name: "Vi", statsByRole: makeStats({ [Role.Jungle]: 1000 }) },
            "238": { key: "238", id: "Zed", name: "Zed", statsByRole: makeStats({ [Role.Middle]: 1000 }) },
            "51": { key: "51", id: "Caitlyn", name: "Caitlyn", statsByRole: makeStats({ [Role.Bottom]: 1000 }) },
            "117": { key: "117", id: "Lulu", name: "Lulu", statsByRole: makeStats({ [Role.Support]: 1000 }) },
        },
    } as unknown as Dataset;
}

function makeLivePlayer(
    team: "ORDER" | "CHAOS",
    id: string,
    name: string,
    position: string,
) {
    return {
        riotId: `${name}#EUW`,
        championName: name,
        rawChampionName: `game_character_displayname_${id}`,
        team,
        position,
        level: 1,
        itemIds: [],
        kills: 0,
        assists: 0,
        creepScore: 0,
    };
}

function makeTeam(
    entries: { championKey: string; role: Role | undefined; roleOverridden?: boolean }[],
): TeamPick[] {
    return Array.from({ length: 5 }, (_, i) => {
        const entry = entries[i];
        if (!entry) {
            return {
                championKey: undefined,
                role: undefined,
                hovered: false,
                lcuRole: undefined,
                roleOverridden: false,
            };
        }
        return {
            championKey: entry.championKey,
            role: entry.role,
            hovered: false,
            lcuRole: entry.role,
            roleOverridden: Boolean(entry.roleOverridden),
        };
    });
}

describe("InProgress phase isolation & lossless lane-order sync", () => {
    const dataset = makeTestDataset();

    it("blocks Champ Select sync once game enters GameStart, InProgress, Reconnect, or post-game", () => {
        expect(shouldProcessChampSelectSession(true, "ChampSelect")).toBe(true);
        expect(shouldProcessChampSelectSession(true, undefined)).toBe(true);
        expect(shouldProcessChampSelectSession(false, "ChampSelect")).toBe(false);

        for (const phase of [
            "GameStart",
            "InProgress",
            "Reconnect",
            "PreEndOfGame",
            "WaitingForStats",
            "EndOfGame",
        ]) {
            expect(isMatchStartedOrEndedPhase(phase)).toBe(true);
            expect(shouldProcessChampSelectSession(true, phase)).toBe(false);
        }
    });

    it("reorders Last-Pick Top (slot 4) into lane order (Top=0..Sup=4) cleanly when hydrating from empty draft and ignores partial polls afterward", () => {
        const fullSnapshot: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 25,
            gameMode: "CLASSIC",
            mapNumber: 11,
            detectedMode: "sr",
            activePlayerTeam: "ORDER",
            activePlayerRiotId: "Garen#EUW",
            players: [
                makeLivePlayer("ORDER", "Thresh", "Thresh", "UTILITY"),
                makeLivePlayer("ORDER", "Jinx", "Jinx", "BOTTOM"),
                makeLivePlayer("ORDER", "Ahri", "Ahri", "MIDDLE"),
                makeLivePlayer("ORDER", "LeeSin", "Lee Sin", "JUNGLE"),
                makeLivePlayer("ORDER", "Garen", "Garen", "TOP"),
                makeLivePlayer("CHAOS", "Darius", "Darius", "TOP"),
                makeLivePlayer("CHAOS", "Vi", "Vi", "JUNGLE"),
                makeLivePlayer("CHAOS", "Zed", "Zed", "MIDDLE"),
                makeLivePlayer("CHAOS", "Caitlyn", "Caitlyn", "BOTTOM"),
                makeLivePlayer("CHAOS", "Lulu", "Lulu", "UTILITY"),
            ],
            events: [{ eventName: "GameStart", eventTime: 0.1 }],
        };

        // Initial hydration from empty draft -> exact lane order Top=0..Sup=4
        const initialPlan = computeLoadingRoleSyncPlan(
            fullSnapshot,
            dataset,
            dataset,
            makeTeam([]),
            makeTeam([]),
            { mode: "sr", draftOriginMode: "sr" },
        );
        expect(initialPlan.hydrateTeams?.ally.map((s) => s.championKey)).toEqual([
            "86",
            "64",
            "103",
            "222",
            "412",
        ]);
        expect(initialPlan.hydrateTeams?.ally.map((s) => s.role)).toEqual([
            Role.Top,
            Role.Jungle,
            Role.Middle,
            Role.Bottom,
            Role.Support,
        ]);

        const laneOrderedAlly = makeTeam(initialPlan.hydrateTeams!.ally);
        const laneOrderedOpp = makeTeam(initialPlan.hydrateTeams!.opponent);
        expect(countLockedChampions(laneOrderedAlly)).toBe(5);

        // Repeated full poll -> complete no-op (no jumps, no clearing)
        const steadyPlan = computeLoadingRoleSyncPlan(
            fullSnapshot,
            dataset,
            dataset,
            laneOrderedAlly,
            laneOrderedOpp,
            { mode: "sr", draftOriginMode: "sr" },
        );
        expect(steadyPlan).toEqual({ corrections: [], hydrateTeams: undefined });

        // Partial InProgress payload missing Support (4 allies) -> NEVER clears slot 4!
        const missingSupSnap: LiveGameSnapshot = {
            ...fullSnapshot,
            players: fullSnapshot.players.filter((p) => p.championName !== "Thresh"),
        };
        expect(
            computeLoadingRoleSyncPlan(
                missingSupSnap,
                dataset,
                dataset,
                laneOrderedAlly,
                laneOrderedOpp,
                { mode: "sr", draftOriginMode: "sr" },
            ),
        ).toEqual({ corrections: [], hydrateTeams: undefined });

        // Partial InProgress payload missing both ADC and Support (3 allies) -> NEVER clears slots 3 & 4!
        const missingBotAndSupSnap: LiveGameSnapshot = {
            ...fullSnapshot,
            players: fullSnapshot.players.filter(
                (p) => p.championName !== "Thresh" && p.championName !== "Jinx",
            ),
        };
        expect(
            computeLoadingRoleSyncPlan(
                missingBotAndSupSnap,
                dataset,
                dataset,
                laneOrderedAlly,
                laneOrderedOpp,
                { mode: "sr", draftOriginMode: "sr" },
            ),
        ).toEqual({ corrections: [], hydrateTeams: undefined });
    });

    it("keeps a collision-free 1-to-1 role bijection with zero jumping when Bot & Support report duplicate or empty live positions", () => {
        const allyTeam = makeTeam([
            { championKey: "86", role: Role.Top },
            { championKey: "64", role: Role.Jungle },
            { championKey: "103", role: Role.Middle },
            { championKey: "222", role: Role.Bottom },
            { championKey: "412", role: Role.Support },
        ]);
        const opponentTeam = makeTeam([
            { championKey: "122", role: Role.Top },
            { championKey: "254", role: Role.Jungle },
            { championKey: "238", role: Role.Middle },
            { championKey: "51", role: Role.Bottom },
            { championKey: "117", role: Role.Support },
        ]);

        // Both Jinx & Thresh temporarily report BOTTOM -> must NOT collide or drop Support!
        const dupBotSnap: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 180,
            gameMode: "CLASSIC",
            mapNumber: 11,
            detectedMode: "sr",
            activePlayerTeam: "ORDER",
            activePlayerRiotId: "Garen#EUW",
            players: [
                makeLivePlayer("ORDER", "Garen", "Garen", "TOP"),
                makeLivePlayer("ORDER", "LeeSin", "Lee Sin", "JUNGLE"),
                makeLivePlayer("ORDER", "Ahri", "Ahri", "MIDDLE"),
                makeLivePlayer("ORDER", "Jinx", "Jinx", "BOTTOM"),
                makeLivePlayer("ORDER", "Thresh", "Thresh", "BOTTOM"),
                makeLivePlayer("CHAOS", "Darius", "Darius", "TOP"),
                makeLivePlayer("CHAOS", "Vi", "Vi", "JUNGLE"),
                makeLivePlayer("CHAOS", "Zed", "Zed", "MIDDLE"),
                makeLivePlayer("CHAOS", "Caitlyn", "Caitlyn", ""),
                makeLivePlayer("CHAOS", "Lulu", "Lulu", ""),
            ],
            events: [{ eventName: "GameStart", eventTime: 0.1 }],
        };

        const plan = computeLoadingRoleSyncPlan(
            dupBotSnap,
            dataset,
            dataset,
            allyTeam,
            opponentTeam,
            { mode: "sr", draftOriginMode: "sr" },
        );
        expect(plan).toEqual({ corrections: [], hydrateTeams: undefined });

        // Gameflow duplicate positions also resolve strictly 1-to-1 with zero clearing
        const gfPlan = computeGameflowLoadingRoleSyncPlan({
            gameflow: {
                phase: "InProgress",
                gameData: {
                    gameId: 999,
                    teamOne: [
                        { championId: 86, summonerId: 1, selectedPosition: "TOP" },
                        { championId: 64, summonerId: 2, selectedPosition: "JUNGLE" },
                        { championId: 103, summonerId: 3, selectedPosition: "MIDDLE" },
                        { championId: 222, summonerId: 4, selectedPosition: "BOTTOM" },
                        { championId: 412, summonerId: 5, selectedPosition: "BOTTOM" },
                    ],
                    teamTwo: [
                        { championId: 122, summonerId: 6, selectedPosition: "TOP" },
                        { championId: 254, summonerId: 7, selectedPosition: "JUNGLE" },
                        { championId: 238, summonerId: 8, selectedPosition: "MIDDLE" },
                        { championId: 51, summonerId: 9, selectedPosition: "BOTTOM" },
                        { championId: 117, summonerId: 10, selectedPosition: "UTILITY" },
                    ],
                },
            },
            summonerIdentity: { summonerId: 1 },
            dataset,
            dataset30Days: dataset,
            allyTeam,
            opponentTeam,
            mode: "sr",
            draftOriginMode: "sr",
        });
        expect(gfPlan).toEqual({ corrections: [], hydrateTeams: undefined });

        // When roles genuinely swap unambiguously (e.g. Top <-> Mid), returns atomic bijection
        const swapped = resolveCollisionFreeTeamRoles({
            picks: allyTeam,
            candidateRolesByKey: new Map([
                ["86", Role.Middle],
                ["64", Role.Jungle],
                ["103", Role.Top],
                ["222", Role.Bottom],
                ["412", Role.Support],
            ]),
            dataset,
            dataset30Days: dataset,
        });
        expect(swapped).toEqual([
            Role.Middle,
            Role.Jungle,
            Role.Top,
            Role.Bottom,
            Role.Support,
        ]);
        expect(new Set(swapped).size).toBe(5);
    });
});
