/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { LiveGameSnapshot } from "../api/live-api";
import type { TeamPick } from "../contexts/DraftContext";
import {
    computeAramGameflowTeamSyncPlan,
    computeAramLiveTeamSyncPlan,
    findSlotClashTargets,
} from "./aramSync";

function makeTeamPicks(keys: (string | undefined)[]): TeamPick[] {
    return Array.from({ length: 5 }, (_, i) => ({
        championKey: keys[i],
        role: undefined,
        hovered: false,
    }));
}

describe("aramSync & mirror clash protection", () => {
    test("findSlotClashTargets clears cross-team duplicates in SR, but keeps mirror picks in ARAM", () => {
        const allyTeam = makeTeamPicks(["99", "103", undefined, undefined, undefined]);
        const opponentTeam = makeTeamPicks(["99", "222", undefined, undefined, undefined]);

        // SR removes cross-team duplicate (opponent index 0 also has Lux "99")
        const srClashes = findSlotClashTargets({
            allyTeam,
            opponentTeam,
            team: "ally",
            championKey: "99",
            index: 0,
            allowCrossTeamMirrors: false,
        });
        expect(srClashes).toEqual([{ team: "opponent", index: 0 }]);

        // ARAM leaves opponent Lux untouched, and only clears duplicates inside allyTeam
        const aramMirrorClashes = findSlotClashTargets({
            allyTeam,
            opponentTeam,
            team: "ally",
            championKey: "99",
            index: 0,
            allowCrossTeamMirrors: true,
        });
        expect(aramMirrorClashes).toEqual([]);

        const aramSameTeamClashes = findSlotClashTargets({
            allyTeam,
            opponentTeam,
            team: "ally",
            championKey: "103",
            index: 2,
            allowCrossTeamMirrors: true,
        });
        expect(aramSameTeamClashes).toEqual([{ team: "ally", index: 1 }]);
    });

    test("computeAramGameflowTeamSyncPlan hydrates blind ARAM opponents and preserves mirror champions", () => {
        const allyTeam = makeTeamPicks(["99", "103", "222", "89", "24"]);
        const opponentTeam = makeTeamPicks([]);

        const plan = computeAramGameflowTeamSyncPlan({
            gameflow: {
                phase: "InProgress",
                gameData: {
                    gameId: 777,
                    teamOne: [
                        { championId: 99, summonerId: 10 },
                        { championId: 103, summonerId: 11 },
                        { championId: 222, summonerId: 12 },
                        { championId: 89, summonerId: 13 },
                        { championId: 24, summonerId: 14 },
                    ],
                    // Custom ARAM mirror: Lux (99) & Ahri (103) also on enemy team
                    teamTwo: [
                        { championId: 99, summonerId: 20 },
                        { championId: 103, summonerId: 21 },
                        { championId: 64, summonerId: 22 },
                        { championId: 81, summonerId: 23 },
                        { championId: 117, summonerId: 24 },
                    ],
                },
            },
            summonerIdentity: { summonerId: 10 },
            allyTeam,
            opponentTeam,
        });

        expect(plan.hydrateTeams).toBeDefined();
        expect(plan.hydrateTeams!.ally.map((s) => s.championKey)).toEqual([
            "99",
            "103",
            "222",
            "89",
            "24",
        ]);
        expect(plan.hydrateTeams!.opponent.map((s) => s.championKey)).toEqual([
            "99",
            "103",
            "64",
            "81",
            "117",
        ]);
        expect(
            plan.hydrateTeams!.opponent.every((s) => s.role === undefined),
        ).toBe(true);
    });

    test("computeAramLiveTeamSyncPlan preserves cross-team Custom ARAM mirror champions", () => {
        const liveSnap: LiveGameSnapshot = {
            phase: "in_game",
            gameTime: 25,
            gameMode: "ARAM",
            mapNumber: 12,
            detectedMode: "aram",
            activePlayerTeam: "ORDER",
            activePlayerRiotId: "Self#EUW",
            players: [
                {
                    riotId: "Self#EUW",
                    championName: "Lux",
                    rawChampionName: "game_character_displayname_Lux",
                    team: "ORDER",
                    position: "",
                    level: 3,
                    itemIds: [],
                    kills: 0,
                    assists: 0,
                    creepScore: 0,
                },
                {
                    riotId: "EnemyMirror#EUW",
                    championName: "Lux",
                    rawChampionName: "game_character_displayname_Lux",
                    team: "CHAOS",
                    position: "",
                    level: 3,
                    itemIds: [],
                    kills: 0,
                    assists: 0,
                    creepScore: 0,
                },
            ],
            events: [{ eventName: "GameStart", eventTime: 0.1 }],
        };

        const plan = computeAramLiveTeamSyncPlan({
            snapshot: liveSnap,
            championData: {
                "99": { id: "Lux", name: "Lux" },
            },
            allyTeam: makeTeamPicks([]),
            opponentTeam: makeTeamPicks([]),
        });

        expect(plan.hydrateTeams).toEqual({
            ally: [{ championKey: "99", role: undefined }],
            opponent: [{ championKey: "99", role: undefined }],
        });
    });
});
