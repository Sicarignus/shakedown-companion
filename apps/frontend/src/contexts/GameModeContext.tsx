import {
    Accessor,
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    untrack,
    useContext,
} from "solid-js";
import type { LcuModeMeta, ManualGameMode } from "../types/Aram";
import { type LiveModeInput, resolveGameModeState } from "../utils/gameMode";

function createGameModeContext() {
    const [manualMode, setManualMode] = createSignal<ManualGameMode>("sr");
    const [lcuModeMeta, setLcuModeMeta] = createSignal<LcuModeMeta | null>(
        null,
    );
    const [liveModeState, setLiveModeState] =
        createSignal<LiveModeInput | null>(null);

    const modeDetails = createMemo(() =>
        resolveGameModeState({
            lcuModeMeta: lcuModeMeta(),
            liveSnapshot: liveModeState(),
            manualMode: manualMode(),
        }),
    );

    const detectedMode = () => modeDetails().detectedMode;
    const effectiveMode = () => modeDetails().effectiveMode;
    const isModeLocked = () => modeDetails().isLocked;

    // Auto-sync manualMode whenever LCU/Live recognizes SR or ARAM so returning
    // to idle/post-match stays consistent with the active match's mode.
    createEffect(() => {
        const detected = detectedMode();
        if (detected === "sr" || detected === "aram") {
            if (untrack(manualMode) !== detected) {
                setManualMode(detected);
            }
        }
    });

    const toggleManualMode = () => {
        if (untrack(detectedMode) !== null) return false;
        setManualMode((prev) => (prev === "sr" ? "aram" : "sr"));
        return true;
    };

    return {
        manualMode: manualMode as Accessor<ManualGameMode>,
        setManualMode,
        toggleManualMode,
        detectedMode,
        effectiveMode,
        isModeLocked,
        modeDetails,
        lcuModeMeta,
        setLcuModeMeta,
        liveModeState,
        setLiveModeState,
    };
}

const GameModeContext =
    createContext<ReturnType<typeof createGameModeContext>>();

export function GameModeProvider(props: { children: JSXElement }) {
    const ctx = createGameModeContext();

    return (
        <GameModeContext.Provider value={ctx}>
            {props.children}
        </GameModeContext.Provider>
    );
}

export function useGameMode() {
    const useCtx = useContext(GameModeContext);
    if (!useCtx) throw new Error("No GameModeContext found");

    return useCtx;
}
