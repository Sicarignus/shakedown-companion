import {
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    onCleanup,
    onMount,
    useContext,
} from "solid-js";
import {
    type LiveGameSnapshot,
    type LiveRunes,
    getLiveGameSnapshot,
    listenLiveGameUpdates,
} from "../api/live-api";
import { useMedia } from "../hooks/useMedia";
import {
    areLiveRunesEqual,
    areNumberArraysEqual,
    extractActivePlayerSummonerSpellIds,
    normalizeActivePlayerRunes,
} from "../utils/liveBuildMatch";
import { areLiveModeInputsEqual } from "../utils/gameMode";
import { resolveEffectiveMatchPhase } from "../utils/matchPhase";
import { useGameMode } from "./GameModeContext";
import { useLolClient } from "./LolClientContext";
import { useUser } from "./UserContext";

const EMPTY_LIVE_SNAPSHOT: LiveGameSnapshot = {
    phase: "not_in_game",
    gameTime: 0,
    gameMode: null,
    mapNumber: null,
    detectedMode: null,
    activePlayerTeam: null,
    activePlayerRiotId: null,
    activePlayerRunes: null,
    players: [],
    events: [],
};

function createLiveGameContext() {
    const { isDesktop } = useMedia();
    const { config } = useUser();
    const { gameflowPhase } = useLolClient();
    const { setLiveModeState } = useGameMode();
    const [snapshot, setSnapshot] = createSignal<LiveGameSnapshot>(
        EMPTY_LIVE_SNAPSHOT,
    );

    const applySnapshot = (next: LiveGameSnapshot) => {
        if (config.disableLeagueClientIntegration) return;
        setSnapshot(next);
        const nextModeInput = {
            phase: next.phase,
            gameMode: next.gameMode ?? null,
            mapNumber: next.mapNumber ?? null,
            detectedMode: next.detectedMode ?? null,
        };
        setLiveModeState((prev) =>
            areLiveModeInputsEqual(prev, nextModeInput) ? prev : nextModeInput,
        );
    };

    createEffect(() => {
        if (!isDesktop) return;
        if (config.disableLeagueClientIntegration) {
            setSnapshot(EMPTY_LIVE_SNAPSHOT);
            setLiveModeState(null);
            return;
        }
        void getLiveGameSnapshot()
            .then((initial) => {
                if (disposed || config.disableLeagueClientIntegration) return;
                applySnapshot(initial);
            })
            .catch(() => undefined);
    });

    const liveApiPhase = createMemo(() => snapshot().phase);

    const phase = createMemo(() =>
        resolveEffectiveMatchPhase({
            lcuGameflowPhase: gameflowPhase(),
            liveSnapshot: snapshot(),
        }),
    );

    const activePlayerRunes = createMemo<LiveRunes | null>(
        () => normalizeActivePlayerRunes(snapshot()),
        null,
        { equals: areLiveRunesEqual },
    );

    const activePlayerSummonerSpellIds = createMemo<readonly number[] | null>(
        () => extractActivePlayerSummonerSpellIds(snapshot()),
        null,
        { equals: areNumberArraysEqual },
    );

    let disposed = false;
    let unlisten: (() => void) | undefined;

    onCleanup(() => {
        disposed = true;
        unlisten?.();
    });

    onMount(() => {
        if (!isDesktop) return;

        let receivedEvent = false;

        void listenLiveGameUpdates((next) => {
            if (disposed) return;
            receivedEvent = true;
            applySnapshot(next);
        })
            .then((fn) => {
                if (disposed) {
                    fn();
                    return;
                }
                unlisten = fn;
            })
            .catch(() => undefined);

        void getLiveGameSnapshot()
            .then((initial) => {
                if (
                    disposed ||
                    receivedEvent ||
                    config.disableLeagueClientIntegration
                ) {
                    return;
                }
                applySnapshot(initial);
            })
            .catch(() => undefined);
    });

    return {
        snapshot,
        phase,
        liveApiPhase,
        activePlayerRunes,
        activePlayerSummonerSpellIds,
    };
}

const LiveGameContext =
    createContext<ReturnType<typeof createLiveGameContext>>();

export function LiveGameProvider(props: { children: JSXElement }) {
    const ctx = createLiveGameContext();

    return (
        <LiveGameContext.Provider value={ctx}>
            {props.children}
        </LiveGameContext.Provider>
    );
}

export function useLiveGame() {
    const useCtx = useContext(LiveGameContext);
    if (!useCtx) throw new Error("No LiveGameContext found");

    return useCtx;
}
