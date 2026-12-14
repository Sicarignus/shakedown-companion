/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { resolveEffectiveMatchPhase } from "./matchPhase";

describe("resolveEffectiveMatchPhase", () => {
    test("ChampSelect -> direct InProgress while Live API offline resolves as loading", () => {
        expect(
            resolveEffectiveMatchPhase({
                lcuGameflowPhase: "ChampSelect",
                liveSnapshot: { phase: "not_in_game", gameTime: 0, events: [] },
            }),
        ).toBe("not_in_game");

        expect(
            resolveEffectiveMatchPhase({
                lcuGameflowPhase: "InProgress",
                liveSnapshot: { phase: "not_in_game", gameTime: 0, events: [] },
            }),
        ).toBe("loading");

        expect(
            resolveEffectiveMatchPhase({
                lcuGameflowPhase: "GameStart",
                liveSnapshot: null,
            }),
        ).toBe("loading");
    });

    test("Live API online with gameTime <= 0.1 and no GameStart stays loading", () => {
        expect(
            resolveEffectiveMatchPhase({
                lcuGameflowPhase: "InProgress",
                liveSnapshot: { phase: "loading", gameTime: 0.05, events: [] },
            }),
        ).toBe("loading");
    });

    test("Live API online with gameTime > 0.1 or GameStart event transitions to in_game", () => {
        expect(
            resolveEffectiveMatchPhase({
                lcuGameflowPhase: "InProgress",
                liveSnapshot: { phase: "in_game", gameTime: 0.2, events: [] },
            }),
        ).toBe("in_game");

        expect(
            resolveEffectiveMatchPhase({
                lcuGameflowPhase: "InProgress",
                liveSnapshot: {
                    phase: "in_game",
                    gameTime: 0,
                    events: [{ eventName: "GameStart" }],
                },
            }),
        ).toBe("in_game");
    });

    test("Post-game phases without live API return not_in_game", () => {
        for (const flow of [
            "PreEndOfGame",
            "WaitingForStats",
            "EndOfGame",
            "Lobby",
            "None",
        ]) {
            expect(
                resolveEffectiveMatchPhase({
                    lcuGameflowPhase: flow,
                    liveSnapshot: {
                        phase: "not_in_game",
                        gameTime: 0,
                        events: [],
                    },
                }),
            ).toBe("not_in_game");
        }
    });
});
