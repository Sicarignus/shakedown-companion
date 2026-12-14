import {
    JSXElement,
    createContext,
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
import { resolveEffectiveMatchPhase } from "../utils/matchPhase";
import { useLolClient } from "./LolClientContext";

const EMPTY_LIVE_SNAPSHOT: LiveGameSnapshot = {
    phase: "not_in_game",
    gameTime: 0,
    activePlayerTeam: null,
    activePlayerRiotId: null,
    activePlayerRunes: null,
    players: [],
    events: [],
};

function createLiveGameContext() {
    const { isDesktop } = useMedia();
    const { gameflowPhase } = useLolClient();
    const [snapshot, setSnapshot] = createSignal<LiveGameSnapshot>(
        EMPTY_LIVE_SNAPSHOT,
    );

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
            setSnapshot(next);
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
                if (disposed || receivedEvent) return;
                setSnapshot(initial);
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
