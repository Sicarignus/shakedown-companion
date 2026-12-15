/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
    formatUnsupportedModeLabel,
    resolveDetectedGameMode,
    resolveGameModeState,
} from "./gameMode";

describe("gameMode resolution priority (LCU > Live > Manual)", () => {
    test("LCU resolvedMode beats conflicting Live detectedMode (Mayhem 2400 beats Live ARAM)", () => {
        const state = resolveGameModeState({
            lcuModeMeta: {
                queueId: 2400,
                rawGameMode: "KIWI",
                mapId: 12,
                isCustomGame: false,
                resolvedMode: "unsupported",
            },
            liveSnapshot: {
                phase: "in_game",
                gameMode: "ARAM",
                mapNumber: 12,
                detectedMode: "aram",
            },
            manualMode: "aram",
        });

        expect(state.detectedMode).toBe("unsupported");
        expect(state.effectiveMode).toBe("unsupported");
        expect(state.source).toBe("lcu");
        expect(state.isLocked).toBe(true);
        expect(state.queueId).toBe(2400);
    });

    test("LCU sr/aram overrides manualMode", () => {
        const srState = resolveGameModeState({
            lcuModeMeta: {
                queueId: 420,
                rawGameMode: "CLASSIC",
                mapId: 11,
                isCustomGame: false,
                resolvedMode: "sr",
            },
            liveSnapshot: null,
            manualMode: "aram",
        });
        expect(srState.detectedMode).toBe("sr");
        expect(srState.effectiveMode).toBe("sr");
        expect(srState.isLocked).toBe(true);

        const aramState = resolveGameModeState({
            lcuModeMeta: {
                queueId: 450,
                rawGameMode: "ARAM",
                mapId: 12,
                isCustomGame: false,
                resolvedMode: "aram",
            },
            liveSnapshot: null,
            manualMode: "sr",
        });
        expect(aramState.detectedMode).toBe("aram");
        expect(aramState.effectiveMode).toBe("aram");
        expect(aramState.isLocked).toBe(true);
    });

    test("Live detectedMode applies only when LCU has no resolved mode and phase !== not_in_game", () => {
        const activeLive = resolveGameModeState({
            lcuModeMeta: {
                queueId: null,
                rawGameMode: null,
                mapId: null,
                isCustomGame: false,
                resolvedMode: null,
            },
            liveSnapshot: {
                phase: "loading",
                gameMode: "ARAM",
                mapNumber: 12,
                detectedMode: "aram",
            },
            manualMode: "sr",
        });
        expect(activeLive.detectedMode).toBe("aram");
        expect(activeLive.effectiveMode).toBe("aram");
        expect(activeLive.source).toBe("live");
        expect(activeLive.isLocked).toBe(true);

        const idleLive = resolveGameModeState({
            lcuModeMeta: null,
            liveSnapshot: {
                phase: "not_in_game",
                gameMode: "ARAM",
                mapNumber: 12,
                detectedMode: "aram",
            },
            manualMode: "sr",
        });
        expect(idleLive.detectedMode).toBeNull();
        expect(idleLive.effectiveMode).toBe("sr");
        expect(idleLive.source).toBe("manual");
        expect(idleLive.isLocked).toBe(false);
    });

    test("falls back cleanly to manual toggle when both LCU and Live are idle", () => {
        expect(
            resolveDetectedGameMode({
                lcuModeMeta: null,
                liveSnapshot: { phase: "not_in_game", detectedMode: null },
            }),
        ).toBeNull();

        const manualAram = resolveGameModeState({
            lcuModeMeta: null,
            liveSnapshot: null,
            manualMode: "aram",
        });
        expect(manualAram.effectiveMode).toBe("aram");
        expect(manualAram.isLocked).toBe(false);
    });

    test("formats human-readable labels for unsupported modes", () => {
        expect(
            formatUnsupportedModeLabel({ rawGameMode: "KIWI", queueId: 2400 }),
        ).toBe("ARAM: Mayhem · Queue 2400");
        expect(
            formatUnsupportedModeLabel({ rawGameMode: "CHERRY", queueId: 1700 }),
        ).toBe("Arena · Queue 1700");
        expect(
            formatUnsupportedModeLabel({ rawGameMode: null, queueId: null }),
        ).toBeUndefined();
    });
});
