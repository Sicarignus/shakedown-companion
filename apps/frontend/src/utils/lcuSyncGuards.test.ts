import { describe, expect, it } from "bun:test";
import type {
    LolChampSelectChampSelectPlayerSelection,
    LolChampSelectChampSelectSession,
} from "../types/Lcu";
import {
    areChampSelectSessionsEqual,
    areOptionalStringArraysEqual,
    areStringArraysEqual,
} from "./lcuSyncGuards";

function makePlayer(
    overrides: Partial<LolChampSelectChampSelectPlayerSelection> & {
        cellId: number;
    },
): LolChampSelectChampSelectPlayerSelection {
    return {
        assignedPosition: "middle",
        championId: 0,
        championPickIntent: 0,
        entitledFeatureType: "",
        nameVisibilityType: "VISIBLE",
        obfuscatedPuuid: "",
        obfuscatedSummonerId: 0,
        puuid: "p-" + overrides.cellId,
        gameName: "Player" + overrides.cellId,
        tagLine: "EUW",
        selectedSkinId: 0,
        spell1Id: 4,
        spell2Id: 14,
        summonerId: overrides.cellId + 1,
        team: 1,
        wardSkinId: 0,
        ...overrides,
    };
}

function makeSession(
    overrides: Partial<LolChampSelectChampSelectSession> = {},
): LolChampSelectChampSelectSession {
    return {
        actions: [
            [
                {
                    actorCellId: 0,
                    championId: 103,
                    completed: false,
                    id: 1,
                    isAllyAction: true,
                    isInProgress: true,
                    pickTurn: 0,
                    type: "pick",
                },
            ],
        ],
        allowBattleBoost: false,
        allowDuplicatePicks: false,
        allowLockedEvents: false,
        allowSkinSelection: true,
        bans: {
            myTeamBans: [157],
            numBans: 1,
            theirTeamBans: [],
        },
        benchChampionIds: [],
        benchChampions: [],
        benchEnabled: false,
        boostableSkinCount: 0,
        chatDetails: {
            chatRoomName: "",
            chatRoomPassword: "",
        },
        counter: 10,
        entitledFeatureState: {
            additionalRerolls: 0,
            unlockedSkinIds: [],
        },
        gameId: 123456,
        hasSimultaneousBans: false,
        hasSimultaneousPicks: false,
        isCustomGame: false,
        isSpectating: false,
        localPlayerCellId: 0,
        lockedEventIndex: -1,
        myTeam: [makePlayer({ cellId: 0 }), makePlayer({ cellId: 1 })],
        recoveryCounter: 0,
        rerollsRemaining: 0,
        skipChampionSelect: false,
        theirTeam: [makePlayer({ cellId: 5, team: 2 })],
        timer: {
            adjustedTimeLeftInPhase: 25_000,
            internalNowInEpochMs: 1_700_000_000_000,
            isInfinite: false,
            phase: "BAN_PICK",
            totalTimeInPhase: 30_000,
        },
        trades: [],
        ...overrides,
    };
}

describe("lcuSyncGuards", () => {
    it("compares ban arrays structurally so identical empty or unchanged arrays are no-ops", () => {
        expect(areStringArraysEqual([], [])).toBe(true);
        expect(areStringArraysEqual(["157", "238"], ["157", "238"])).toBe(true);
        expect(areStringArraysEqual(["157"], ["238"])).toBe(false);
        expect(areStringArraysEqual([], ["157"])).toBe(false);

        expect(
            areOptionalStringArraysEqual(
                [undefined, "157", undefined, undefined, undefined],
                [undefined, "157", undefined, undefined, undefined],
            ),
        ).toBe(true);
        expect(
            areOptionalStringArraysEqual(
                [undefined, "157", undefined, undefined, undefined],
                [undefined, "238", undefined, undefined, undefined],
            ),
        ).toBe(false);
    });

    it("treats idle Champ Select polls with only timer, counter, or skin changes as equal", () => {
        const prev = makeSession();
        const next = makeSession({
            counter: 11,
            timer: {
                adjustedTimeLeftInPhase: 24_000,
                internalNowInEpochMs: 1_700_000_001_000,
                isInfinite: false,
                phase: "BAN_PICK",
                totalTimeInPhase: 30_000,
            },
            myTeam: [
                makePlayer({ cellId: 0, selectedSkinId: 103005 }),
                makePlayer({ cellId: 1 }),
            ],
        });

        expect(areChampSelectSessionsEqual(prev, next)).toBe(true);
    });

    it("detects hover, pick, ban, pick-order swap, and teammate name changes", () => {
        const base = makeSession();

        // Hover changed
        expect(
            areChampSelectSessionsEqual(
                base,
                makeSession({
                    myTeam: [
                        makePlayer({ cellId: 0, championPickIntent: 103 }),
                        makePlayer({ cellId: 1 }),
                    ],
                }),
            ),
        ).toBe(false);

        // Locked pick changed
        expect(
            areChampSelectSessionsEqual(
                base,
                makeSession({
                    myTeam: [
                        makePlayer({ cellId: 0, championId: 103 }),
                        makePlayer({ cellId: 1 }),
                    ],
                }),
            ),
        ).toBe(false);

        // Ban changed
        expect(
            areChampSelectSessionsEqual(
                base,
                makeSession({
                    bans: {
                        myTeamBans: [157, 238],
                        numBans: 2,
                        theirTeamBans: [],
                    },
                }),
            ),
        ).toBe(false);

        // Pick-order swap (action actorCellId changed)
        expect(
            areChampSelectSessionsEqual(
                base,
                makeSession({
                    actions: [
                        [
                            {
                                actorCellId: 1,
                                championId: 103,
                                completed: false,
                                id: 1,
                                isAllyAction: true,
                                isInProgress: true,
                                pickTurn: 0,
                                type: "pick",
                            },
                        ],
                    ],
                }),
            ),
        ).toBe(false);

        // Teammate name hydrated/changed
        expect(
            areChampSelectSessionsEqual(
                base,
                makeSession({
                    myTeam: [
                        makePlayer({ cellId: 0 }),
                        makePlayer({ cellId: 1, gameName: "NewMateName" }),
                    ],
                }),
            ),
        ).toBe(false);

        // Role changed
        expect(
            areChampSelectSessionsEqual(
                base,
                makeSession({
                    myTeam: [
                        makePlayer({ cellId: 0, assignedPosition: "top" }),
                        makePlayer({ cellId: 1 }),
                    ],
                }),
            ),
        ).toBe(false);
    });
});
