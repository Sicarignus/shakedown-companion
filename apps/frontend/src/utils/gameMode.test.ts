/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
    formatUnsupportedDebugBadge,
    formatUnsupportedModeLabel,
    isAramManualPickModeResolved,
    isArenaQueueOrMode,
    isSrAllRandomModeResolved,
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

        // LCU Arena (1700 / CHERRY) overrides manualMode and locks mode switcher
        const arenaState = resolveGameModeState({
            lcuModeMeta: {
                queueId: 1700,
                rawGameMode: "CHERRY",
                mapId: 30,
                isCustomGame: false,
                resolvedMode: "arena",
            },
            liveSnapshot: null,
            manualMode: "sr",
        });
        expect(arenaState.detectedMode).toBe("arena");
        expect(arenaState.effectiveMode).toBe("arena");
        expect(arenaState.isLocked).toBe(true);

        // Manual Arena toggle works cleanly when idle
        const manualArena = resolveGameModeState({
            lcuModeMeta: null,
            liveSnapshot: null,
            manualMode: "arena",
        });
        expect(manualArena.effectiveMode).toBe("arena");
        expect(manualArena.isLocked).toBe(false);
    });

    test("classifies Arena queues 1700/1710/1750 and future CHERRY queues while keeping Mayhem 2400 unsupported", () => {
        for (const qid of [1700, 1710, 1750, 1760]) {
            expect(isArenaQueueOrMode({ queueId: qid, rawGameMode: "CHERRY" })).toBe(true);
            const state = resolveGameModeState({
                lcuModeMeta: {
                    queueId: qid,
                    rawGameMode: "CHERRY",
                    mapId: 30,
                    isCustomGame: false,
                    resolvedMode: "unsupported",
                },
                liveSnapshot: null,
                manualMode: "sr",
            });
            expect(state.effectiveMode).toBe("arena");
            expect(state.detectedMode).toBe("arena");
            expect(state.isLocked).toBe(true);
        }

        expect(isArenaQueueOrMode({ queueId: 1750, rawGameMode: null })).toBe(true);
        expect(isArenaQueueOrMode({ queueId: 1710, rawGameMode: null })).toBe(true);
        expect(isArenaQueueOrMode({ queueId: 2400, rawGameMode: "KIWI" })).toBe(false);
        expect(isArenaQueueOrMode({ queueId: 2400, rawGameMode: "CHERRY" })).toBe(false);
        expect(isArenaQueueOrMode({ queueId: 900, rawGameMode: "CHERRY" })).toBe(false);

        const mayhem = resolveGameModeState({
            lcuModeMeta: {
                queueId: 2400,
                rawGameMode: "KIWI",
                mapId: 12,
                isCustomGame: false,
                resolvedMode: "unsupported",
            },
            liveSnapshot: null,
            manualMode: "arena",
        });
        expect(mayhem.effectiveMode).toBe("unsupported");
        expect(mayhem.isLocked).toBe(true);
    });

    test("formats human-readable labels for unsupported modes", () => {
        expect(
            formatUnsupportedModeLabel({ rawGameMode: "KIWI", queueId: 2400 }),
        ).toBe("ARAM: Mayhem · Queue 2400");
        expect(
            formatUnsupportedModeLabel({ rawGameMode: "URF", queueId: 900 }),
        ).toBe("URF · Queue 900");
        expect(
            formatUnsupportedModeLabel({ rawGameMode: null, queueId: null }),
        ).toBeUndefined();
        expect(
            formatUnsupportedDebugBadge({
                rawGameMode: "KIWI",
                queueId: 2400,
                mapId: 12,
            }),
        ).toBe("ARAM: Mayhem (KIWI) · Queue 2400 · Map 12");
        expect(
            formatUnsupportedDebugBadge({
                rawGameMode: "STRAWBERRY",
                queueId: 1800,
                mapId: 33,
            }),
        ).toBe("STRAWBERRY · Queue 1800 · Map 33");
    });

    test("resolves pickType and SR All Random mode safely for custom SR lobbies", () => {
        const customAllRandom = resolveGameModeState({
            lcuModeMeta: {
                queueId: -1,
                rawGameMode: "CLASSIC",
                mapId: 11,
                isCustomGame: true,
                pickType: "ALL_RANDOM",
                resolvedMode: "sr",
            },
            liveSnapshot: null,
            manualMode: "sr",
        });
        expect(customAllRandom.effectiveMode).toBe("sr");
        expect(customAllRandom.isCustomGame).toBe(true);
        expect(customAllRandom.pickType).toBe("ALL_RANDOM");

        expect(
            isSrAllRandomModeResolved({
                effectiveMode: "sr",
                pickType: "ALL_RANDOM",
                isCustomGame: true,
                champSelectBenchEnabled: false,
            }),
        ).toBe(true);

        expect(
            isSrAllRandomModeResolved({
                effectiveMode: "sr",
                pickType: null,
                isCustomGame: true,
                champSelectBenchEnabled: true,
            }),
        ).toBe(true);

        expect(
            isSrAllRandomModeResolved({
                effectiveMode: "sr",
                pickType: "BLIND_PICK",
                isCustomGame: true,
                champSelectBenchEnabled: false,
            }),
        ).toBe(false);

        expect(
            isSrAllRandomModeResolved({
                effectiveMode: "aram",
                pickType: "ALL_RANDOM",
                isCustomGame: true,
                champSelectBenchEnabled: true,
            }),
        ).toBe(false);
    });

    test("resolves isAramManualPickMode strictly for Custom ARAM Blind/Draft/Tournament during active sessions", () => {
        for (const pickType of [
            "BLIND_PICK",
            "DRAFT_MODE",
            "TOURNAMENT_DRAFT",
        ]) {
            expect(
                isAramManualPickModeResolved({
                    effectiveMode: "aram",
                    detectedMode: "aram",
                    pickType,
                }),
            ).toBe(true);
        }

        // Classic ARAM (450/720 -> null pickType) and Custom ARAM All Random (3220) stay benchmaxxing UI
        expect(
            isAramManualPickModeResolved({
                effectiveMode: "aram",
                detectedMode: "aram",
                pickType: null,
            }),
        ).toBe(false);
        expect(
            isAramManualPickModeResolved({
                effectiveMode: "aram",
                detectedMode: "aram",
                pickType: "ALL_RANDOM",
            }),
        ).toBe(false);

        // Outside a match (manual ARAM toggle / phase "None" -> detectedMode: null) MUST stay false
        expect(
            isAramManualPickModeResolved({
                effectiveMode: "aram",
                detectedMode: null,
                pickType: "DRAFT_MODE",
            }),
        ).toBe(false);

        // SR Draft modes stay SR even with matching pickType
        expect(
            isAramManualPickModeResolved({
                effectiveMode: "sr",
                detectedMode: "sr",
                pickType: "BLIND_PICK",
            }),
        ).toBe(false);
    });
});
