/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { getClientStatusDisplay } from "./clientStatus";
import { resolveGameModeState } from "./gameMode";

describe("clientStatus & integration toggle", () => {
    test("renders Connected, Not connected, Champ Select, and Integration disabled states cleanly", () => {
        const connected = getClientStatusDisplay({
            clientState: "MainMenu",
            disabled: false,
        });
        expect(connected.label).toBe("Connected");
        expect(connected.dotClass).toContain("emerald");
        expect(connected.isDisabled).toBe(false);
        expect(connected.tooltipText).toContain("click to disable");

        const notConnected = getClientStatusDisplay({
            clientState: "NotFound",
            disabled: false,
            clientError: "process not found",
        });
        expect(notConnected.label).toBe("Not connected");
        expect(notConnected.dotClass).toContain("zinc");
        expect(notConnected.isDisabled).toBe(false);
        expect(notConnected.tooltipText).toContain("click to disable");
        expect(notConnected.tooltipText).toContain("process not found");

        const champSelect = getClientStatusDisplay({
            clientState: "InChampSelect",
            disabled: false,
        });
        expect(champSelect.label).toBe("Champ Select");
        expect(champSelect.dotClass).toContain("emerald");
        expect(champSelect.isDisabled).toBe(false);

        const disabled = getClientStatusDisplay({
            clientState: "MainMenu",
            disabled: true,
        });
        expect(disabled.label).toBe("Integration disabled");
        expect(disabled.dotClass).toContain("rose");
        expect(disabled.buttonClass).toContain("bg-rose-500/10");
        expect(disabled.buttonClass).toContain("border-rose-500/30");
        expect(disabled.buttonClass).toContain("text-rose-400");
        expect(disabled.isDisabled).toBe(true);
        expect(disabled.tooltipText).toContain("click to re-enable");
    });

    test("immediately unlocks header mode switcher when integrationDisabled is true", () => {
        const locked = resolveGameModeState({
            lcuModeMeta: {
                queueId: 1750,
                rawGameMode: "CHERRY",
                mapId: 30,
                isCustomGame: false,
                resolvedMode: "arena",
            },
            liveSnapshot: {
                phase: "in_game",
                gameMode: "CHERRY",
                mapNumber: 30,
                detectedMode: "arena",
            },
            manualMode: "sr",
            integrationDisabled: false,
        });
        expect(locked.isLocked).toBe(true);
        expect(locked.effectiveMode).toBe("arena");

        const unlocked = resolveGameModeState({
            lcuModeMeta: {
                queueId: 1750,
                rawGameMode: "CHERRY",
                mapId: 30,
                isCustomGame: false,
                resolvedMode: "arena",
            },
            liveSnapshot: {
                phase: "in_game",
                gameMode: "CHERRY",
                mapNumber: 30,
                detectedMode: "arena",
            },
            manualMode: "sr",
            integrationDisabled: true,
        });
        expect(unlocked.isLocked).toBe(false);
        expect(unlocked.detectedMode).toBeNull();
        expect(unlocked.source).toBe("manual");
        expect(unlocked.effectiveMode).toBe("sr");
    });
});
