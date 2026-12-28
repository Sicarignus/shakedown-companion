/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import type { LiveGameSnapshot } from "../api/live-api";
import type { TeamPick } from "../contexts/DraftContext";
import {
    computeAramGameflowTeamSyncPlan,
    computeAramLiveTeamSyncPlan,
    findSlotClashTargets,
    shouldClearDraftOnGameflowTransition,
    shouldClearDraftOnIdlePoll,
    shouldResetDraftOnModeChange,
} from "./aramSync";
import { computeLoadingRoleSyncPlan } from "./loadingRoleSync";
import { computeGameflowLoadingRoleSyncPlan } from "./matchPhase";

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

        // Custom SR Blind Pick / Custom SR All Random / Custom ARAM Blind Pick preserve mirrors
        const customSrBlindClashes = findSlotClashTargets({
            allyTeam,
            opponentTeam,
            team: "opponent",
            championKey: "103",
            index: 1,
            allowCrossTeamMirrors: true,
        });
        expect(customSrBlindClashes).toEqual([]);

        // Custom ARAM Draft (3210) & Tournament Draft (3230) use strict cross-team deduplication
        const customAramDraftClashes = findSlotClashTargets({
            allyTeam,
            opponentTeam,
            team: "opponent",
            championKey: "99",
            index: 2,
            allowCrossTeamMirrors: false,
        });
        expect(customAramDraftClashes).toEqual([
            { team: "ally", index: 0 },
            { team: "opponent", index: 0 },
        ]);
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

    test("shouldClearDraftOnGameflowTransition clears draft after ARAM end-of-game and champ-select dodges", () => {
        // Post-game return to Lobby or None must wipe stale ARAM picks
        expect(
            shouldClearDraftOnGameflowTransition({
                wasInChampSelect: false,
                prevGameflowPhase: "EndOfGame",
                nextGameflowPhase: "Lobby",
                hasChampSelectSession: false,
            }),
        ).toBe(true);
        expect(
            shouldClearDraftOnGameflowTransition({
                wasInChampSelect: false,
                prevGameflowPhase: "WaitingForStats",
                nextGameflowPhase: "None",
                hasChampSelectSession: false,
            }),
        ).toBe(true);
        expect(
            shouldClearDraftOnGameflowTransition({
                wasInChampSelect: false,
                prevGameflowPhase: "InProgress",
                nextGameflowPhase: "Lobby",
                hasChampSelectSession: false,
            }),
        ).toBe(true);

        // Champ Select dodge back to Lobby/Matchmaking clears picks + bench
        expect(
            shouldClearDraftOnGameflowTransition({
                wasInChampSelect: true,
                prevGameflowPhase: "ChampSelect",
                nextGameflowPhase: "Matchmaking",
                hasChampSelectSession: false,
            }),
        ).toBe(true);
        expect(
            shouldClearDraftOnGameflowTransition({
                wasInChampSelect: true,
                prevGameflowPhase: undefined,
                nextGameflowPhase: "None",
                hasChampSelectSession: false,
            }),
        ).toBe(true);

        // Transitioning into post-game stats screen does not prematurely trigger until leaving post-game
        expect(
            shouldClearDraftOnGameflowTransition({
                wasInChampSelect: false,
                prevGameflowPhase: "InProgress",
                nextGameflowPhase: "PreEndOfGame",
                hasChampSelectSession: false,
            }),
        ).toBe(false);

        // Staying idle in Lobby/None must NOT wipe manual picks
        expect(
            shouldClearDraftOnGameflowTransition({
                wasInChampSelect: false,
                prevGameflowPhase: "Lobby",
                nextGameflowPhase: "Lobby",
                hasChampSelectSession: false,
            }),
        ).toBe(false);

        // Active ChampSelect session protects draft state
        expect(
            shouldClearDraftOnGameflowTransition({
                wasInChampSelect: true,
                prevGameflowPhase: "ChampSelect",
                nextGameflowPhase: "Lobby",
                hasChampSelectSession: true,
            }),
        ).toBe(false);
    });

    test("shouldResetDraftOnModeChange prevents ARAM and SR picks from leaking across modes", () => {
        expect(shouldResetDraftOnModeChange("sr", "aram")).toBe(true);
        expect(shouldResetDraftOnModeChange("aram", "sr")).toBe(true);
        expect(shouldResetDraftOnModeChange("unsupported", "aram")).toBe(true);
        expect(shouldResetDraftOnModeChange("unsupported", "sr")).toBe(true);
        expect(shouldResetDraftOnModeChange("aram", "aram")).toBe(false);
        expect(shouldResetDraftOnModeChange("sr", "sr")).toBe(false);
        expect(shouldResetDraftOnModeChange("sr", null)).toBe(false);
    });

    test("hard guards block SR role assignment solvers whenever mode is non-SR or draft originated in ARAM", () => {
        const minimalDataset = {
            version: "16.24.1",
            date: "2026-12-15T00:00:00Z",
            championData: {
                "99": { id: "Lux", name: "Lux", statsByRole: {} },
                "222": { id: "Jinx", name: "Jinx", statsByRole: {} },
            },
        } as unknown as Dataset;

        const liveSnap: LiveGameSnapshot = {
            phase: "loading",
            gameTime: 0,
            gameMode: "CLASSIC",
            mapNumber: 11,
            detectedMode: "sr",
            activePlayerTeam: "ORDER",
            activePlayerRiotId: "Self#EUW",
            players: [
                {
                    riotId: "Self#EUW",
                    championName: "Lux",
                    rawChampionName: "game_character_displayname_Lux",
                    team: "ORDER",
                    position: "MIDDLE",
                    level: 1,
                    itemIds: [],
                    kills: 0,
                    assists: 0,
                    creepScore: 0,
                },
            ],
            events: [],
        };

        const aramOriginTeam = makeTeamPicks(["99", "222", undefined, undefined, undefined]);

        // Even with SR snapshot data, draftOriginMode === "aram" forces empty SR role plan
        expect(
            computeLoadingRoleSyncPlan(
                liveSnap,
                minimalDataset,
                minimalDataset,
                aramOriginTeam,
                makeTeamPicks([]),
                { mode: "sr", draftOriginMode: "aram" },
            ),
        ).toEqual({ corrections: [], hydrateTeams: undefined });

        expect(
            computeLoadingRoleSyncPlan(
                liveSnap,
                minimalDataset,
                minimalDataset,
                makeTeamPicks([]),
                makeTeamPicks([]),
                { mode: "aram", draftOriginMode: null },
            ),
        ).toEqual({ corrections: [], hydrateTeams: undefined });

        expect(
            computeGameflowLoadingRoleSyncPlan({
                gameflow: {
                    phase: "InProgress",
                    gameData: {
                        gameId: 123,
                        teamOne: [
                            {
                                championId: 99,
                                summonerId: 1,
                                selectedPosition: "MIDDLE",
                            },
                        ],
                        teamTwo: [],
                    },
                },
                summonerIdentity: { summonerId: 1 },
                dataset: minimalDataset,
                dataset30Days: minimalDataset,
                allyTeam: aramOriginTeam,
                opponentTeam: makeTeamPicks([]),
                mode: "sr",
                draftOriginMode: "aram",
            }),
        ).toEqual({ corrections: [], hydrateTeams: undefined });

        expect(
            computeGameflowLoadingRoleSyncPlan({
                gameflow: {
                    phase: "InProgress",
                    gameData: {
                        gameId: 123,
                        teamOne: [{ championId: 99, summonerId: 1 }],
                        teamTwo: [],
                    },
                },
                summonerIdentity: { summonerId: 1 },
                dataset: minimalDataset,
                dataset30Days: minimalDataset,
                allyTeam: makeTeamPicks([]),
                opponentTeam: makeTeamPicks([]),
                mode: "aram",
                draftOriginMode: "sr",
            }),
        ).toEqual({ corrections: [], hydrateTeams: undefined });
    });

    test("shouldClearDraftOnIdlePoll never wipes manual drafts on repeated idle polls, only on real exit transitions", () => {
        // Repeated idle / lobby / main-menu polls (League Client open, no Champ Select)
        for (const phase of ["None", "Lobby", "Matchmaking", "ReadyCheck"]) {
            expect(
                shouldClearDraftOnIdlePoll({
                    wasInChampSelect: false,
                    prevGameflowPhase: phase,
                    nextGameflowPhase: phase,
                    hasChampSelectSession: false,
                }),
            ).toBe(false);
            expect(
                shouldClearDraftOnIdlePoll({
                    wasInChampSelect: false,
                    prevGameflowPhase: undefined,
                    nextGameflowPhase: phase,
                    hasChampSelectSession: false,
                }),
            ).toBe(false);
        }

        // Real transition out of active Champ Select (dodge/cancel) -> MUST clear once
        expect(
            shouldClearDraftOnIdlePoll({
                wasInChampSelect: true,
                prevGameflowPhase: "ChampSelect",
                nextGameflowPhase: "Lobby",
                hasChampSelectSession: false,
            }),
        ).toBe(true);

        // Real transition out of finished match -> MUST clear once
        expect(
            shouldClearDraftOnIdlePoll({
                wasInChampSelect: false,
                prevGameflowPhase: "EndOfGame",
                nextGameflowPhase: "None",
                hasChampSelectSession: false,
            }),
        ).toBe(true);
    });
});
