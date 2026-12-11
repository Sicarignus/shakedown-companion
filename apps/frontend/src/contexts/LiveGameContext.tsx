import {
    JSXElement,
    batch,
    createContext,
    createMemo,
    createSignal,
    onCleanup,
    onMount,
    useContext,
} from "solid-js";
import type {
    LiveGamePhase,
    LiveGameSnapshot,
    SpellSlot,
} from "@draftgap/core/src/cooldowns/types";
import {
    getLiveGameSnapshot,
    listenLiveGameUpdates,
} from "../api/live-api";
import { useMedia } from "../hooks/useMedia";

export type InGameViewMode = "cooldowns" | "analysis";

export type ManualRankOverridesMap = Record<
    string,
    Partial<Record<SpellSlot, number>>
>;

const COMPACT_COOLDOWNS_STORAGE_KEY = "shakedown-compact-cooldowns";

function readCompactCooldownsPreference() {
    try {
        return localStorage.getItem(COMPACT_COOLDOWNS_STORAGE_KEY) === "true";
    } catch {
        return false;
    }
}

const EMPTY_LIVE_SNAPSHOT: LiveGameSnapshot = {
    phase: "not_in_game",
    gameTime: 0,
    activePlayerTeam: null,
    activePlayerRiotId: null,
    players: [],
    events: [],
    spectatorRunes: null,
};

function createLiveGameContext() {
    const { isDesktop } = useMedia();
    const [snapshot, setSnapshot] = createSignal<LiveGameSnapshot>(
        EMPTY_LIVE_SNAPSHOT,
    );
    const [inGameView, setInGameView] =
        createSignal<InGameViewMode>("cooldowns");
    const [manualRankOverrides, setManualRankOverrides] =
        createSignal<ManualRankOverridesMap>({});
    const [compactCooldowns, setCompactCooldowns] = createSignal(
        readCompactCooldownsPreference(),
    );

    const phase = createMemo(() => snapshot().phase);
    const hasManualRankOverrides = createMemo(
        () => Object.keys(manualRankOverrides()).length > 0,
    );

    let currentPhase: LiveGamePhase = "not_in_game";

    const applySnapshot = (next: LiveGameSnapshot) => {
        const prevPhase = currentPhase;
        currentPhase = next.phase;
        batch(() => {
            setSnapshot(next);
            if (next.phase === "in_game" && prevPhase !== "in_game") {
                setInGameView("cooldowns");
            }
            if (next.phase === "not_in_game" && prevPhase !== "not_in_game") {
                setManualRankOverrides({});
            }
        });
    };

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
                if (disposed || receivedEvent) return;
                applySnapshot(initial);
            })
            .catch(() => undefined);
    });

    const setSpellRankOverride = (
        enemyKey: string,
        slot: SpellSlot,
        nextRank: number,
        maxrank: number,
    ) => {
        const minRank = slot === "R" ? 0 : 1;
        const clamped = Math.min(maxrank, Math.max(minRank, Math.floor(nextRank)));

        setManualRankOverrides((prev) => ({
            ...prev,
            [enemyKey]: {
                ...prev[enemyKey],
                [slot]: clamped,
            },
        }));
    };

    const isSpellManuallyOverridden = (enemyKey: string, slot: SpellSlot) =>
        manualRankOverrides()[enemyKey]?.[slot] !== undefined;

    const resetManualRankOverrides = () => {
        setManualRankOverrides({});
    };

    const setAndPersistCompactCooldowns = (next: boolean) => {
        setCompactCooldowns(next);
        try {
            localStorage.setItem(
                COMPACT_COOLDOWNS_STORAGE_KEY,
                next ? "true" : "false",
            );
        } catch {
            // Ignore localStorage failures cleanly
        }
    };

    return {
        snapshot,
        phase,
        inGameView,
        setInGameView,
        manualRankOverrides,
        hasManualRankOverrides,
        isSpellManuallyOverridden,
        setSpellRankOverride,
        resetManualRankOverrides,
        compactCooldowns,
        setCompactCooldowns: setAndPersistCompactCooldowns,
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
