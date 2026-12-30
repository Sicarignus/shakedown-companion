import { describe, expect, it } from "bun:test";
import type { LolChampSelectChampSelectPlayerSelection } from "../types/Lcu";
import {
    computeNextSelectionAfterPickOrderSwap,
    resolveAllyPickOrder,
} from "./lcuPickOrder";
import {
    resolveActiveDraftMasterySource,
    type EphemeralTeammateMastery,
    type LiveAllySlotIdentity,
} from "./masteryComfort";

function makePlayer(
    overrides: Partial<LolChampSelectChampSelectPlayerSelection> & {
        cellId: number;
    },
): LolChampSelectChampSelectPlayerSelection {
    return {
        assignedPosition: "",
        championId: 0,
        championPickIntent: 0,
        entitledFeatureType: "",
        selectedSkinId: 0,
        spell1Id: 4,
        spell2Id: 14,
        summonerId: 0,
        team: 1,
        wardSkinId: 0,
        ...overrides,
    } as LolChampSelectChampSelectPlayerSelection;
}

function makePickAction(id: number, actorCellId: number, completed = false) {
    return {
        actorCellId,
        championId: 0,
        completed,
        id,
        isAllyAction: true,
        isInProgress: false,
        pickTurn: 0,
        type: "pick" as const,
    };
}

describe("lcuPickOrder", () => {
    it("derives Blue Side (cellId 0..4) and Red Side (cellId 5..9) pick order from session.actions", () => {
        const blueSession = {
            localPlayerCellId: 2,
            myTeam: [
                makePlayer({ cellId: 4, gameName: "Bot", tagLine: "EUW", puuid: "p4", assignedPosition: "bottom" }),
                makePlayer({ cellId: 0, gameName: "Top", tagLine: "EUW", puuid: "p0", assignedPosition: "top" }),
                makePlayer({ cellId: 2, gameName: "Mid", tagLine: "EUW", puuid: "p2", assignedPosition: "middle" }),
                makePlayer({ cellId: 3, gameName: "Sup", tagLine: "EUW", puuid: "p3", assignedPosition: "utility" }),
                makePlayer({ cellId: 1, gameName: "Jgl", tagLine: "EUW", puuid: "p1", assignedPosition: "jungle" }),
            ],
            actions: [
                // Ban phase actions must not affect pick order
                [
                    { actorCellId: 4, championId: 1, completed: true, id: 1, isAllyAction: true, isInProgress: false, pickTurn: 0, type: "ban" as const },
                ],
                [makePickAction(10, 0)],
                [makePickAction(11, 1), makePickAction(12, 2)],
                [makePickAction(13, 3), makePickAction(14, 4)],
            ],
        };

        const blueSlots = resolveAllyPickOrder(blueSession, {
            puuid: "p2",
            gameName: "Mid",
            tagLine: "EUW",
        });
        expect(blueSlots.map((s) => s.cellId)).toEqual([0, 1, 2, 3, 4]);
        expect(blueSlots.map((s) => s.playerName)).toEqual([
            "Top",
            "Jgl",
            "Mid",
            "Sup",
            "Bot",
        ]);
        expect(blueSlots[2]?.isLocalPlayer).toBe(true);

        const redSession = {
            localPlayerCellId: 9,
            myTeam: [
                makePlayer({ cellId: 5, gameName: "RTop", tagLine: "EUW", puuid: "r5" }),
                makePlayer({ cellId: 6, gameName: "RJgl", tagLine: "EUW", puuid: "r6" }),
                makePlayer({ cellId: 7, gameName: "RMid", tagLine: "EUW", puuid: "r7" }),
                makePlayer({ cellId: 8, gameName: "RBot", tagLine: "EUW", puuid: "r8" }),
                makePlayer({ cellId: 9, gameName: "RSup", tagLine: "EUW", puuid: "r9" }),
            ],
            actions: [
                [makePickAction(20, 7), makePickAction(21, 5)],
                [makePickAction(22, 6), makePickAction(23, 8)],
                [makePickAction(24, 9)],
            ],
        };

        const redSlots = resolveAllyPickOrder(redSession, { puuid: "r9" });
        expect(redSlots.map((s) => s.cellId)).toEqual([7, 5, 6, 8, 9]);
        expect(redSlots.map((s) => s.pickSlotIndex)).toEqual([0, 1, 2, 3, 4]);
        expect(redSlots.map((s) => s.playerName)).toEqual([
            "RMid",
            "RTop",
            "RJgl",
            "RBot",
            "RSup",
        ]);
        expect(redSlots[4]?.isLocalPlayer).toBe(true);
    });

    it("reorders players, names, roles, champions, local flag, and live teammate mastery routing on Pick Order Swap (Pick 1 <-> Pick 4)", () => {
        const myTeam = [
            makePlayer({
                cellId: 0,
                puuid: "mate-alpha",
                gameName: "MateAlpha",
                tagLine: "EUW",
                assignedPosition: "top",
                championPickIntent: 86,
            }),
            makePlayer({
                cellId: 1,
                puuid: "mate-beta",
                gameName: "MateBeta",
                tagLine: "EUW",
                assignedPosition: "jungle",
            }),
            makePlayer({
                cellId: 2,
                puuid: "mate-gamma",
                gameName: "MateGamma",
                tagLine: "EUW",
                assignedPosition: "middle",
            }),
            makePlayer({
                cellId: 3,
                puuid: "local-me",
                gameName: "LocalMe",
                tagLine: "EUW",
                assignedPosition: "bottom",
                championId: 222,
            }),
            makePlayer({
                cellId: 4,
                puuid: "mate-delta",
                gameName: "MateDelta",
                tagLine: "EUW",
                assignedPosition: "utility",
            }),
        ];

        const beforeSwap = resolveAllyPickOrder(
            {
                localPlayerCellId: 3,
                myTeam,
                actions: [
                    [makePickAction(1, 0)],
                    [makePickAction(2, 1), makePickAction(3, 2)],
                    [makePickAction(4, 3), makePickAction(5, 4)],
                ],
            },
            { puuid: "local-me", gameName: "LocalMe", tagLine: "EUW" },
        );

        // Pick 1 (cellId 0) <-> Pick 4 (cellId 3)
        const afterSwap = resolveAllyPickOrder(
            {
                localPlayerCellId: 3,
                myTeam,
                actions: [
                    [makePickAction(1, 3)],
                    [makePickAction(2, 1), makePickAction(3, 2)],
                    [makePickAction(4, 0), makePickAction(5, 4)],
                ],
            },
            { puuid: "local-me", gameName: "LocalMe", tagLine: "EUW" },
        );

        expect(beforeSwap[0]?.playerName).toBe("MateAlpha");
        expect(beforeSwap[3]?.isLocalPlayer).toBe(true);

        expect(afterSwap[0]?.cellId).toBe(3);
        expect(afterSwap[0]?.playerName).toBe("LocalMe");
        expect(afterSwap[0]?.member.assignedPosition).toBe("bottom");
        expect(afterSwap[0]?.member.championId).toBe(222);
        expect(afterSwap[0]?.isLocalPlayer).toBe(true);

        expect(afterSwap[3]?.cellId).toBe(0);
        expect(afterSwap[3]?.playerName).toBe("MateAlpha");
        expect(afterSwap[3]?.member.assignedPosition).toBe("top");
        expect(afterSwap[3]?.member.championPickIntent).toBe(86);
        expect(afterSwap[3]?.isLocalPlayer).toBe(false);

        const toIdentities = (
            slots: ReturnType<typeof resolveAllyPickOrder>,
        ): (LiveAllySlotIdentity | null)[] =>
            slots.map((s) => ({
                cellId: s.cellId,
                puuid: s.puuid,
                riotId: s.fullRiotId,
                playerName: s.playerName,
                isLocalPlayer: s.isLocalPlayer,
            }));

        const teammateMasteryByPuuid: Record<string, EphemeralTeammateMastery> = {
            "mate-alpha": {
                puuid: "mate-alpha",
                riotId: "MateAlpha#EUW",
                champions: { "86": { points: 250_000, level: 7, lastPlayTime: 1000 } },
            },
        };

        // Before swap: slot 0 -> MateAlpha, slot 3 -> self
        expect(
            resolveActiveDraftMasterySource({
                selection: { team: "ally", index: 0 },
                isLiveSrChampSelect: true,
                allySlotIdentities: toIdentities(beforeSwap),
                teammateMasteryByPuuid,
                useTeammateMastery: true,
                userAggregatedMastery: {},
                userMutedChampionKeys: new Set(),
            }).kind,
        ).toBe("teammate");
        expect(
            resolveActiveDraftMasterySource({
                selection: { team: "ally", index: 3 },
                isLiveSrChampSelect: true,
                allySlotIdentities: toIdentities(beforeSwap),
                teammateMasteryByPuuid,
                useTeammateMastery: true,
                userAggregatedMastery: {},
                userMutedChampionKeys: new Set(),
            }).kind,
        ).toBe("self");

        // After swap: slot 0 -> self, slot 3 -> MateAlpha
        expect(
            resolveActiveDraftMasterySource({
                selection: { team: "ally", index: 0 },
                isLiveSrChampSelect: true,
                allySlotIdentities: toIdentities(afterSwap),
                teammateMasteryByPuuid,
                useTeammateMastery: true,
                userAggregatedMastery: {},
                userMutedChampionKeys: new Set(),
            }).kind,
        ).toBe("self");
        const swappedMateSource = resolveActiveDraftMasterySource({
            selection: { team: "ally", index: 3 },
            isLiveSrChampSelect: true,
            allySlotIdentities: toIdentities(afterSwap),
            teammateMasteryByPuuid,
            useTeammateMastery: true,
            userAggregatedMastery: {},
            userMutedChampionKeys: new Set(),
        });
        expect(swappedMateSource.kind).toBe("teammate");
        if (swappedMateSource.kind === "teammate") {
            expect(swappedMateSource.riotId).toBe("MateAlpha#EUW");
        }
    });

    it("follows local player focus on Pick Order Swap only when their own slot was selected", () => {
        expect(
            computeNextSelectionAfterPickOrderSwap({
                selection: { type: "pick", team: "ally", index: 4 },
                prevLocalSlotIndex: 4,
                nextLocalSlotIndex: 0,
            }),
        ).toBe(0);

        // Opponent slot selected -> do not hijack
        expect(
            computeNextSelectionAfterPickOrderSwap({
                selection: { type: "pick", team: "opponent", index: 4 },
                prevLocalSlotIndex: 4,
                nextLocalSlotIndex: 0,
            }),
        ).toBeNull();

        // Another teammate's slot selected -> do not hijack
        expect(
            computeNextSelectionAfterPickOrderSwap({
                selection: { type: "pick", team: "ally", index: 2 },
                prevLocalSlotIndex: 4,
                nextLocalSlotIndex: 0,
            }),
        ).toBeNull();

        // Ban phase selected -> do not hijack
        expect(
            computeNextSelectionAfterPickOrderSwap({
                selection: { type: "ban", team: "ally", index: 4 },
                prevLocalSlotIndex: 4,
                nextLocalSlotIndex: 0,
            }),
        ).toBeNull();

        // No swap occurred -> null
        expect(
            computeNextSelectionAfterPickOrderSwap({
                selection: { type: "pick", team: "ally", index: 2 },
                prevLocalSlotIndex: 2,
                nextLocalSlotIndex: 2,
            }),
        ).toBeNull();
    });

    it("respects Solo/Duo anonymity (HIDDEN / empty or zero puuid) while preserving pick order & swaps", () => {
        const myTeam = [
            makePlayer({
                cellId: 0,
                puuid: "00000000-0000-0000-0000-000000000000",
                summonerId: 0,
                nameVisibilityType: "HIDDEN",
                gameName: "ShouldBeHidden",
                tagLine: "EUW",
            }),
            makePlayer({
                cellId: 1,
                puuid: "",
                summonerId: 0,
            }),
            makePlayer({
                cellId: 2,
                puuid: "local-puuid",
                summonerId: 42,
            }),
        ];

        const slots = resolveAllyPickOrder(
            {
                localPlayerCellId: 2,
                myTeam,
                actions: [
                    [makePickAction(1, 1)],
                    [makePickAction(2, 2), makePickAction(3, 0)],
                ],
            },
            {
                puuid: "local-puuid",
                gameName: "MyRiotId",
                tagLine: "EUW",
                displayName: "LegacyName",
            },
        );

        expect(slots.map((s) => s.cellId)).toEqual([1, 2, 0]);
        expect(slots[0]?.isAnonymous).toBe(true);
        expect(slots[0]?.playerName).toBeNull();
        expect(slots[0]?.fullRiotId).toBeNull();
        expect(slots[0]?.puuid).toBeNull();

        expect(slots[1]?.isLocalPlayer).toBe(true);
        expect(slots[1]?.isAnonymous).toBe(false);
        expect(slots[1]?.playerName).toBe("MyRiotId");
        expect(slots[1]?.fullRiotId).toBe("MyRiotId#EUW");

        expect(slots[2]?.isAnonymous).toBe(true);
        expect(slots[2]?.playerName).toBeNull();
        expect(slots[2]?.fullRiotId).toBeNull();
        expect(slots[2]?.puuid).toBeNull();
    });

    it("falls back to ascending cellId order when actions have no pick phase yet", () => {
        const slots = resolveAllyPickOrder({
            localPlayerCellId: 7,
            myTeam: [
                makePlayer({ cellId: 9, gameName: "Nine", puuid: "p9" }),
                makePlayer({ cellId: 5, gameName: "Five", puuid: "p5" }),
                makePlayer({ cellId: 7, gameName: "Seven", puuid: "p7" }),
            ],
            actions: [
                [
                    {
                        actorCellId: 9,
                        championId: 0,
                        completed: false,
                        id: 1,
                        isAllyAction: true,
                        isInProgress: true,
                        pickTurn: 0,
                        type: "ban",
                    },
                ],
            ],
        });

        expect(slots.map((s) => s.cellId)).toEqual([5, 7, 9]);
        expect(slots.map((s) => s.playerName)).toEqual(["Five", "Seven", "Nine"]);
        expect(slots[1]?.isLocalPlayer).toBe(true);
    });
});
