import {
    batch,
    createContext,
    createSignal,
    JSX,
    onCleanup,
    useContext,
} from "solid-js";
import { createStore } from "solid-js/store";
import {
    getChampSelectSession,
    getCurrentSummoner,
    getPickableChampionIds,
} from "../api/lcu-api";
import { Role } from "@draftgap/core/src/models/Role";
import { Team } from "@draftgap/core/src/models/Team";
import {
    LolChampSelectChampSelectPlayerSelection,
    LolChampSelectChampSelectSession,
    LolSummonerSummoner,
} from "../types/Lcu";
import { isSlotLocked, useDraft } from "./DraftContext";
import { useDraftFilters } from "./DraftFiltersContext";
import { useMedia } from "../hooks/useMedia";

const createChampSelectSession = (): LolChampSelectChampSelectSession => ({
    actions: [],
    allowBattleBoost: false,
    allowDuplicatePicks: false,
    allowLockedEvents: false,
    allowSkinSelection: false,
    bans: {
        myTeamBans: [],
        numBans: 0,
        theirTeamBans: [],
    },
    benchChampionIds: [],
    benchEnabled: false,
    boostableSkinCount: 0,
    chatDetails: {
        chatRoomName: "",
        chatRoomPassword: "",
    },
    counter: 0,
    entitledFeatureState: {
        additionalRerolls: 0,
        unlockedSkinIds: [],
    },
    gameId: 0,
    hasSimultaneousBans: false,
    hasSimultaneousPicks: false,
    isCustomGame: false,
    isSpectating: false,
    localPlayerCellId: 0,
    lockedEventIndex: 0,
    myTeam: [],
    recoveryCounter: 0,
    rerollsRemaining: 0,
    skipChampionSelect: false,
    theirTeam: [],
    timer: {
        adjustedTimeLeftInPhase: 0,
        internalNowInEpochMs: 0,
        isInfinite: false,
        phase: "",
        totalTimeInPhase: 0,
    },
    trades: [],
});

export const ClientState = {
    NotFound: "NotFound",
    MainMenu: "MainMenu",
    InChampSelect: "InChampSelect",
    Disabled: "Disabled",
} as const;

export type ClientState = (typeof ClientState)[keyof typeof ClientState];

export const createLolClientContext = () => {
    const { isDesktop } = useMedia();
    const {
        syncLcuSlot,
        getNextPick,
        select,
        resetAll,
        allyTeam,
        opponentTeam,
        dismissedClientKeys,
        setDismissedClientKeys,
        setTeamBans,
        setOwnedChampions,
        selection,
        selectNextPick,
    } = useDraft();
    const { roleFilter, setRoleFilter, isRoleFilterAuto } = useDraftFilters();

    const [clientState, setClientState] = createSignal<ClientState>(
        ClientState.NotFound,
    );
    const [clientError, setClientError] = createSignal<string | undefined>();
    const [champSelectSession, setChampSelectSession] =
        createStore<LolChampSelectChampSelectSession>(
            createChampSelectSession(),
        );
    const [hasCurrentSummoner, setHasCurrentSummoner] = createSignal(false);
    const [currentSummoner, setCurrentSummoner] =
        createStore<LolSummonerSummoner>({
            displayName: "",
            internalName: "",
            percentCompleteForNextLevel: 0,
            profileIconId: 0,
            puuid: "",
            rerollPoints: {
                currentPoints: 0,
                maxRolls: 0,
                numberOfRolls: 0,
                pointsCostToRoll: 0,
                pointsToReroll: 0,
            },
            summonerId: 0,
            summonerLevel: 0,
            xpSinceLastLevel: 0,
            xpUntilNextLevel: 0,
            accountId: "",
            nameChangeFlag: false,
            privacy: "",
        });

    let lastSelectedBanActionId: number | undefined;
    let lastAutoFocusedPickActionId: number | undefined;

    const updateChampSelectSession = (
        session: LolChampSelectChampSelectSession,
        firstTime = false,
    ) => {
        const flatActions = session.actions.flat();
        const hasAnyPickActions = flatActions.some((a) => a.type === "pick");
        const nextPick = flatActions.find(
            (a) => a.type === "pick" && !a.completed,
        );
        const allyPicksInProgress = flatActions.filter(
            (a) =>
                a.type === "pick" &&
                a.isInProgress &&
                !a.completed &&
                a.isAllyAction,
        );
        const activeAllyPick =
            allyPicksInProgress.find(
                (a) => a.actorCellId === session.localPlayerCellId,
            ) ??
            allyPicksInProgress[0] ??
            (nextPick?.isAllyAction ? nextPick : undefined);

        const allyBansInProgress = flatActions.filter(
            (a) => a.type === "ban" && a.isInProgress && a.isAllyAction,
        );
        const currentBan =
            allyBansInProgress.find(
                (a) => a.actorCellId === session.localPlayerCellId,
            ) ?? allyBansInProgress[0];

        const getRole = (role: string) => {
            return {
                top: Role.Top,
                jungle: Role.Jungle,
                bottom: Role.Bottom,
                middle: Role.Middle,
                utility: Role.Support,
                support: Role.Support,
            }[role.toLowerCase()];
        };

        const isLocalPlayerSelection = (
            playerSel: LolChampSelectChampSelectPlayerSelection,
        ) =>
            playerSel.cellId === session.localPlayerCellId ||
            (hasCurrentSummoner() &&
                currentSummoner.summonerId > 0 &&
                currentSummoner.summonerId === playerSel.summonerId);

        const newlyLockedAllyRoles = new Set<Role>();
        let localPlayerJustLocked = false;

        const processSelection = (
            playerSel: LolChampSelectChampSelectPlayerSelection,
            team: Team,
            index: number,
        ) => {
            const teamPicks = team === "ally" ? allyTeam : opponentTeam;
            const prevPick = teamPicks[index];
            const wasLocked = isSlotLocked(prevPick);

            const playerPickActions = flatActions.filter(
                (a) => a.type === "pick" && a.actorCellId === playerSel.cellId,
            );
            const completedPickAction = playerPickActions.find(
                (a) => a.completed,
            );
            const latestPickAction =
                playerPickActions[playerPickActions.length - 1];

            let clientKey: string | undefined;
            let isHovered = false;

            if (team === "opponent") {
                // Opponent slots: strictly ignore championPickIntent and uncompleted hovers.
                if (completedPickAction) {
                    const champId =
                        playerSel.championId > 0
                            ? playerSel.championId
                            : completedPickAction.championId;
                    if (champId > 0) {
                        clientKey = String(champId);
                        isHovered = false;
                    }
                } else if (!hasAnyPickActions && playerSel.championId > 0) {
                    clientKey = String(playerSel.championId);
                    isHovered = false;
                }
            } else if (completedPickAction) {
                const champId =
                    playerSel.championId > 0
                        ? playerSel.championId
                        : completedPickAction.championId;
                if (champId > 0) {
                    clientKey = String(champId);
                    isHovered = false;
                }
            } else if (hasAnyPickActions) {
                const actionChampId = latestPickAction?.championId ?? 0;
                const champId =
                    playerSel.championId > 0
                        ? playerSel.championId
                        : actionChampId > 0
                          ? actionChampId
                          : playerSel.championPickIntent;
                if (champId > 0) {
                    clientKey = String(champId);
                    isHovered = true;
                }
            } else if (playerSel.championId > 0) {
                clientKey = String(playerSel.championId);
                isHovered = false;
            } else if (playerSel.championPickIntent > 0) {
                clientKey = String(playerSel.championPickIntent);
                isHovered = true;
            }

            const lcuRole =
                team === "ally" && playerSel.assignedPosition
                    ? getRole(playerSel.assignedPosition)
                    : undefined;

            const dismissToken = clientKey
                ? `${clientKey}:${isHovered ? "h" : "l"}`
                : undefined;
            const dismissedKey = dismissedClientKeys[team][index];
            if (dismissedKey !== undefined) {
                if (dismissedKey === dismissToken) {
                    if (prevPick?.lcuRole !== lcuRole) {
                        syncLcuSlot(team, index, {
                            championKey: undefined,
                            hovered: false,
                            lcuRole,
                        });
                    }
                    return false;
                }
                setDismissedClientKeys(team, index, undefined);
            }

            const changed =
                prevPick?.championKey !== clientKey ||
                Boolean(prevPick?.hovered) !== isHovered ||
                prevPick?.lcuRole !== lcuRole;

            if (changed) {
                syncLcuSlot(team, index, {
                    championKey: clientKey,
                    hovered: isHovered,
                    lcuRole,
                });
            }

            const nowLocked = clientKey !== undefined && !isHovered;
            if (team === "ally" && !wasLocked && nowLocked) {
                const lockedRole = prevPick?.roleOverridden
                    ? prevPick.role
                    : (lcuRole ?? prevPick?.role);
                if (lockedRole !== undefined) {
                    newlyLockedAllyRoles.add(lockedRole);
                }
                if (isLocalPlayerSelection(playerSel)) {
                    localPlayerJustLocked = true;
                }
            }

            return changed;
        };

        batch(() => {
            let draftChanged = firstTime;
            for (let i = 0; i < session.myTeam.length; i++) {
                draftChanged =
                    processSelection(session.myTeam[i], "ally", i) ||
                    draftChanged;
            }
            for (let i = 0; i < session.theirTeam.length; i++) {
                draftChanged =
                    processSelection(session.theirTeam[i], "opponent", i) ||
                    draftChanged;
            }

            // Handle bans
            // Place each ban in the slot of the player who banned it, like the client does
            const getBannedChampions = (isAllyAction: boolean) => {
                const teamSelections = isAllyAction
                    ? session.myTeam
                    : session.theirTeam;
                const banActions = flatActions.filter(
                    (a) =>
                        a.type === "ban" && a.isAllyAction === isAllyAction,
                );
                const bans: (string | undefined)[] = [];
                banActions.forEach((a, actionIndex) => {
                    if (!a.completed || a.championId <= 0) return;
                    const playerIndex = teamSelections.findIndex(
                        (s) => s.cellId === a.actorCellId,
                    );
                    const index =
                        playerIndex !== -1 ? playerIndex : actionIndex;
                    bans[index] = String(a.championId);
                });
                return bans;
            };
            setTeamBans("ally", getBannedChampions(true));
            setTeamBans("opponent", getBannedChampions(false));

            // Clear stale role filters immediately when an ally locks that role
            // (or when the local player locks after an auto-focused role tab)
            const activeRoleFilter = roleFilter();
            if (
                (activeRoleFilter !== undefined &&
                    newlyLockedAllyRoles.has(activeRoleFilter)) ||
                (localPlayerJustLocked && isRoleFilterAuto())
            ) {
                setRoleFilter(undefined);
            }

            // Auto-focus the local player's assigned role once when their active pick turn begins
            if (
                activeAllyPick &&
                activeAllyPick.actorCellId === session.localPlayerCellId &&
                activeAllyPick.id !== lastAutoFocusedPickActionId
            ) {
                lastAutoFocusedPickActionId = activeAllyPick.id;
                const localIndex = session.myTeam.findIndex(
                    (s) => s.cellId === session.localPlayerCellId,
                );
                const localSlot =
                    localIndex !== -1 ? allyTeam[localIndex] : undefined;
                if (
                    localSlot &&
                    !isSlotLocked(localSlot) &&
                    localSlot.role !== undefined &&
                    roleFilter() === undefined
                ) {
                    setRoleFilter(localSlot.role, { auto: true });
                }
            }

            // Move selection to the next pick once all ally bans are done
            const allyBansRemaining = flatActions.some(
                (a) => a.type === "ban" && a.isAllyAction && !a.completed,
            );
            if (
                !currentBan &&
                !allyBansRemaining &&
                lastSelectedBanActionId !== undefined
            ) {
                lastSelectedBanActionId = undefined;
                draftChanged = true;
            }

            if (currentBan) {
                if (currentBan.id !== lastSelectedBanActionId) {
                    lastSelectedBanActionId = currentBan.id;
                    select("ally", undefined, {
                        type: "ban",
                        resetFilters: false,
                    });
                }
            } else if (
                selection.type === "ban" &&
                !flatActions.some((a) => a.type === "ban" && !a.completed)
            ) {
                // All bans are placed, move from banning to picking
                selectNextPick("ally", { resetFilters: false });
            } else if (activeAllyPick && draftChanged) {
                const index = session.myTeam.findIndex(
                    (s) => s.cellId === activeAllyPick.actorCellId,
                );
                if (index !== -1) {
                    select("ally", index, { resetFilters: false });
                }
            } else if (
                selection.type === "pick" &&
                selection.team === "ally" &&
                isSlotLocked(allyTeam[selection.index])
            ) {
                // Never leave selection stranded on a newly locked ally slot
                // (e.g. right after locking before the opponent's turn).
                const nextOpenAlly = getNextPick("ally");
                if (nextOpenAlly !== -1) {
                    select("ally", nextOpenAlly, { resetFilters: false });
                }
            }

            setChampSelectSession(session);
        });
    };

    const updateUnownedChampions = async () => {
        const ownedChampions = await getPickableChampionIds();
        if (!ownedChampions) {
            console.error("Failed to get owned champions");
            return;
        }

        setOwnedChampions(new Set(ownedChampions.map((c) => String(c))));
    };

    let integrationTimeout: ReturnType<typeof setTimeout> | undefined;
    let pollGeneration = 0;

    const clearIntegrationTimeout = () => {
        if (integrationTimeout !== undefined) {
            clearTimeout(integrationTimeout);
            integrationTimeout = undefined;
        }
    };

    const startLolClientIntegration = () => {
        if (!isDesktop) return;

        clearIntegrationTimeout();
        const generation = ++pollGeneration;

        const update = async () => {
            if (generation !== pollGeneration) return;

            try {
                if (!hasCurrentSummoner()) {
                    const summoner = await getCurrentSummoner();
                    if (generation !== pollGeneration) return;
                    if (summoner) {
                        setCurrentSummoner(summoner);
                        setHasCurrentSummoner(true);
                    }
                }

                const session = await getChampSelectSession();
                if (generation !== pollGeneration) return;

                if (session == null) {
                    if (clientState() !== ClientState.MainMenu) {
                        setTeamBans("ally", []);
                        setTeamBans("opponent", []);
                        setOwnedChampions(new Set<string>());
                    }

                    setClientState(ClientState.MainMenu);
                } else {
                    batch(() => {
                        if (clientState() !== ClientState.InChampSelect) {
                            void updateUnownedChampions();
                            resetAll();
                            lastSelectedBanActionId = undefined;
                            lastAutoFocusedPickActionId = undefined;
                        }

                        updateChampSelectSession(
                            session,
                            clientState() !== ClientState.InChampSelect,
                        );
                        setClientState(ClientState.InChampSelect);
                    });
                }
                setClientError(undefined);
            } catch (e) {
                if (generation !== pollGeneration) return;
                setClientState(ClientState.NotFound);
                setClientError(String(e));
            }

            if (generation !== pollGeneration) return;

            const timeoutMs = {
                [ClientState.MainMenu]: 1000,
                [ClientState.InChampSelect]: 500,
                [ClientState.NotFound]: 2000,
                [ClientState.Disabled]: 2000,
            }[clientState()];
            integrationTimeout = setTimeout(() => void update(), timeoutMs);
        };
        void update();
    };

    const stopLolClientIntegration = () => {
        pollGeneration++;
        clearIntegrationTimeout();
        setClientState(ClientState.Disabled);
    };

    onCleanup(() => {
        stopLolClientIntegration();
        setClientState(ClientState.NotFound);
    });

    return {
        clientState,
        champSelectSession,
        startLolClientIntegration,
        stopLolClientIntegration,
        clientError,
    };
};

export const LolClientContext =
    createContext<ReturnType<typeof createLolClientContext>>();

export function LolClientProvider(props: { children: JSX.Element }) {
    const ctx = createLolClientContext();

    return (
        <LolClientContext.Provider value={ctx}>
            {props.children}
        </LolClientContext.Provider>
    );
}

export const useLolClient = () => {
    const useCtx = useContext(LolClientContext);
    if (!useCtx) throw new Error("No LolClientContext found");

    return useCtx;
};
