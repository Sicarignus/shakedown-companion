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
import { useUser } from "./UserContext";
import {
    type LiveModeInput,
    areResolvedGameModeStatesEqual,
    isAramManualPickModeResolved,
    isSrAllRandomModeResolved,
    resolveGameModeState,
} from "../utils/gameMode";

function createGameModeContext() {
    const { config } = useUser();
    const [manualMode, setManualMode] = createSignal<ManualGameMode>("sr");
    const [lcuModeMeta, setLcuModeMeta] = createSignal<LcuModeMeta | null>(
        null,
    );
    const [liveModeState, setLiveModeState] =
        createSignal<LiveModeInput | null>(null);
    const [champSelectBenchEnabled, setChampSelectBenchEnabled] =
        createSignal(false);
    const [champSelectCustomGame, setChampSelectCustomGame] =
        createSignal(false);

    const modeDetails = createMemo(
        () =>
            resolveGameModeState({
                lcuModeMeta: lcuModeMeta(),
                liveSnapshot: liveModeState(),
                manualMode: manualMode(),
                integrationDisabled: config.disableLeagueClientIntegration,
            }),
        undefined,
        { equals: areResolvedGameModeStatesEqual },
    );

    const detectedMode = createMemo(() => modeDetails().detectedMode);
    const effectiveMode = createMemo(() => modeDetails().effectiveMode);
    const isModeLocked = createMemo(() => modeDetails().isLocked);
    const isCustomGame = createMemo(
        () => modeDetails().isCustomGame || champSelectCustomGame(),
    );
    const pickType = createMemo(() => modeDetails().pickType);
    const isSrAllRandomMode = createMemo(() =>
        isSrAllRandomModeResolved({
            effectiveMode: effectiveMode(),
            pickType: pickType(),
            isCustomGame: isCustomGame(),
            champSelectBenchEnabled: champSelectBenchEnabled(),
        }),
    );
    const isAramManualPickMode = createMemo(() =>
        isAramManualPickModeResolved({
            effectiveMode: effectiveMode(),
            detectedMode: detectedMode(),
            pickType: pickType(),
        }),
    );

    // Auto-sync manualMode whenever LCU/Live recognizes SR, ARAM, or Arena so returning
    // to idle/post-match stays consistent with the active match's mode.
    createEffect(() => {
        const detected = detectedMode();
        if (detected === "sr" || detected === "aram" || detected === "arena") {
            if (untrack(manualMode) !== detected) {
                setManualMode(detected);
            }
        }
    });

    const selectManualMode = (mode: ManualGameMode) => {
        if (untrack(detectedMode) !== null) return false;
        setManualMode(mode);
        return true;
    };

    const toggleManualMode = () => {
        if (untrack(detectedMode) !== null) return false;
        setManualMode((prev) =>
            prev === "sr" ? "aram" : prev === "aram" ? "arena" : "sr",
        );
        return true;
    };

    return {
        manualMode: manualMode as Accessor<ManualGameMode>,
        setManualMode,
        selectManualMode,
        toggleManualMode,
        detectedMode,
        effectiveMode,
        isModeLocked,
        isCustomGame,
        pickType,
        isSrAllRandomMode,
        isAramManualPickMode,
        champSelectBenchEnabled,
        setChampSelectBenchEnabled,
        setChampSelectCustomGame,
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
