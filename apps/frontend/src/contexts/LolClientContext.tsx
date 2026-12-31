import {
    batch,
    createContext,
    createMemo,
    createSignal,
    JSX,
    onCleanup,
    untrack,
    useContext,
} from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import {
    getChampSelectSession,
    getCurrentSummoner,
    getEogStatsBlock,
    getGameflowSession,
    getMatchDetails,
    getMatchHistory,
    getPickableChampionIds,
} from "../api/lcu-api";
import {
    extractEogMatchOutcome,
    extractGameflowLocalChampionKey,
    extractGameflowSmiteInfo,
    extractMatchHistoryOutcomes,
    extractPostGamePlayers,
    isCompleteLocked5v5,
    mapRiotPositionToRole,
} from "@shakedown/core/src/draft/history";
import { Role } from "@shakedown/core/src/models/Role";
import { Team } from "@shakedown/core/src/models/Team";
import type { LolChampSelectBenchChampion } from "../types/Aram";
import type { ArenaTrioMeta } from "../types/Arena";
import {
    LolChampSelectChampSelectPlayerSelection,
    LolChampSelectChampSelectSession,
    LolGameflowSession,
    LolSummonerSummoner,
} from "../types/Lcu";
import {
    resolveAramGameflowTeams,
    shouldClearDraftOnIdlePoll,
} from "../utils/aramSync";
import {
    ARENA_BRAVERY_KEY,
    extractArenaAllBans,
    extractArenaEogPlacement,
    resolveArenaSlotSelection,
    resolveArenaVerifiedTeammateKeys,
    selectArenaLocalSubteam,
} from "../utils/arena";
import {
    areLcuModeMetasEqual,
    isSrAllRandomModeResolved,
    resolveGameModeState,
} from "../utils/gameMode";
import { getHistoryEntryMode } from "../utils/historyMode";
import {
    computeNextSelectionAfterPickOrderSwap,
    resolveAllyPickOrder,
    type ResolvedAllyPickSlot,
} from "../utils/lcuPickOrder";
import {
    areChampSelectSessionsEqual,
    isMatchStartedOrEndedPhase,
    shouldProcessChampSelectSession,
} from "../utils/lcuSyncGuards";
import type { LiveAllySlotIdentity } from "../utils/masteryComfort";
import { buildGameflowRoleSignature } from "../utils/matchPhase";
import { useDataset } from "./DatasetContext";
import { isSlotLocked, useDraft } from "./DraftContext";
import { useDraftFilters } from "./DraftFiltersContext";
import { useDraftHistory } from "./DraftHistoryContext";
import { useDraftView } from "./DraftViewContext";
import { useGameMode } from "./GameModeContext";
import { useMastery } from "./MasteryContext";
import { useUser } from "./UserContext";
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
    benchChampions: [],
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
    const { config } = useUser();
    const {
        refreshAllEnabledAccounts,
        syncLiveSrChampSelectTeammates,
        clearLiveSrChampSelectTeammates,
    } = useMastery();
    const { dataset, aramDataset, arenaDataset } = useDataset();
    const { currentDraftView } = useDraftView();
    const {
        effectiveMode,
        isSrAllRandomMode,
        setLcuModeMeta,
        setChampSelectBenchEnabled,
        setChampSelectCustomGame,
        liveModeState,
        manualMode,
    } = useGameMode();
    const {
        syncLcuSlot,
        getNextPick,
        getNextBan,
        select,
        resetAll,
        clearDraftState,
        draftOriginMode,
        allyTeam,
        opponentTeam,
        dismissedClientKeys,
        setDismissedClientKeys,
        setTeamBans,
        setArenaBans,
        ownedChampions,
        setOwnedChampions,
        selection,
        selectNextPick,
        autoSelfChampionKey,
        setAutoSelfChampionKey,
    } = useDraft();
    const { roleFilter, setRoleFilter, isRoleFilterAuto } = useDraftFilters();
    const {
        saveAutoDraft,
        resolveMatchResult,
        resolveArenaMatchResult,
        reconcilePostGameRoles,
        getPendingEntries,
        getEntriesNeedingPostGameRoles,
        clearLoadedEntry,
    } = useDraftHistory();

    const [clientState, setClientState] = createSignal<ClientState>(
        ClientState.NotFound,
    );
    const [clientError, setClientError] = createSignal<string | undefined>();
    const [champSelectSession, setChampSelectSession] =
        createStore<LolChampSelectChampSelectSession>(
            createChampSelectSession(),
        );
    const [localPlayerLocked, setLocalPlayerLocked] = createSignal(false);
    const [allAlliesLocked, setAllAlliesLocked] = createSignal(false);
    const [gameflowPhase, setGameflowPhase] = createSignal<string | undefined>(
        undefined,
    );
    const [gameflowSession, setGameflowSession] =
        createSignal<LolGameflowSession | null>(null);
    const [arenaTrioMeta, setArenaTrioMeta] =
        createSignal<ArenaTrioMeta | null>(null);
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

    let lastSelectedBanActionKey: string | undefined;
    let lastAutoFocusedPickActionId: number | undefined;
    let prevSrAllyCellIds: (number | undefined)[] = [];
    let lastGameflowPhase: string | undefined;
    let activeChampSelectGameId = 0;
    let awaitingMatchStartCapture = false;
    let awaitingGameIdAttach = false;
    let lastEogResolvedKey: string | undefined;
    let lastHistoryReconcileAt = 0;
    const attemptedBackfillGameIds = new Set<number>();

    const benchEnabled = () =>
        clientState() === ClientState.InChampSelect &&
        Boolean(champSelectSession.benchEnabled);

    const benchChampions = createMemo<LolChampSelectBenchChampion[]>(() =>
        clientState() === ClientState.InChampSelect
            ? (champSelectSession.benchChampions ?? [])
            : [],
    );

    const getLocalSummonerFallback = () =>
        hasCurrentSummoner()
            ? {
                  puuid: currentSummoner.puuid,
                  gameName: currentSummoner.gameName,
                  tagLine: currentSummoner.tagLine,
                  displayName: currentSummoner.displayName,
              }
            : undefined;

    const localPlayerSlotIndex = createMemo(() => {
        if (clientState() !== ClientState.InChampSelect) return -1;
        const identity = hasCurrentSummoner()
            ? {
                  summonerId: currentSummoner.summonerId,
                  puuid: currentSummoner.puuid,
              }
            : undefined;
        if (effectiveMode() === "arena") {
            const subteam = selectArenaLocalSubteam(
                champSelectSession.myTeam,
                champSelectSession.localPlayerCellId,
                identity,
            );
            return subteam.findIndex(
                (playerSel) =>
                    playerSel.cellId === champSelectSession.localPlayerCellId ||
                    (identity?.summonerId &&
                        identity.summonerId > 0 &&
                        identity.summonerId === playerSel.summonerId) ||
                    (identity?.puuid &&
                        playerSel.puuid &&
                        playerSel.puuid.toLowerCase() ===
                            identity.puuid.toLowerCase()),
            );
        }
        if (effectiveMode() === "sr" && !isSrAllRandomMode()) {
            const ordered = resolveAllyPickOrder(
                champSelectSession,
                getLocalSummonerFallback(),
            );
            return ordered.findIndex((slot) => slot.isLocalPlayer);
        }
        return champSelectSession.myTeam.findIndex(
            (playerSel) =>
                playerSel.cellId === champSelectSession.localPlayerCellId ||
                (hasCurrentSummoner() &&
                    currentSummoner.summonerId > 0 &&
                    currentSummoner.summonerId === playerSel.summonerId),
        );
    });

    const updateChampSelectSession = (
        session: LolChampSelectChampSelectSession,
        firstTime = false,
        isAramMode = false,
        isArenaMode = false,
        isSrAllRandom = false,
    ): ResolvedAllyPickSlot[] => {
        const isRolelessMode = isAramMode || isArenaMode;
        const isSrPickOrderMode = !isRolelessMode && !isSrAllRandom;
        const orderedAllySlots = isSrPickOrderMode
            ? resolveAllyPickOrder(session, getLocalSummonerFallback())
            : [];
        const allySelections = isSrPickOrderMode
            ? orderedAllySlots.map((slot) => slot.member)
            : session.myTeam;
        const nextLocalSlotIndex = isSrPickOrderMode
            ? orderedAllySlots.findIndex((slot) => slot.isLocalPlayer)
            : -1;
        const localCellIdForSwapLookup =
            nextLocalSlotIndex !== -1
                ? orderedAllySlots[nextLocalSlotIndex]!.cellId
                : session.localPlayerCellId;
        const prevLocalSlotIndex =
            isSrPickOrderMode && prevSrAllyCellIds.length > 0
                ? prevSrAllyCellIds.indexOf(localCellIdForSwapLookup)
                : -1;
        const anySrSlotSwapped =
            isSrPickOrderMode &&
            orderedAllySlots.some(
                (slot, idx) =>
                    prevSrAllyCellIds[idx] !== undefined &&
                    prevSrAllyCellIds[idx] !== slot.cellId,
            );
        const selectionBeforeUpdate = {
            type: selection.type,
            team: selection.team,
            index: selection.index,
        };
        const actionGroups = session.actions;
        const flatActions = actionGroups.flat();
        const inProgressGroupIndices = actionGroups
            .map((group, idx) =>
                group.some((a) => a.isInProgress && !a.completed) ? idx : -1,
            )
            .filter((idx) => idx !== -1);
        const fallbackGroupIndex = actionGroups.findIndex((group) =>
            group.some((a) => !a.completed),
        );
        const activeGroupIndices =
            inProgressGroupIndices.length > 0
                ? inProgressGroupIndices
                : fallbackGroupIndex !== -1
                  ? [fallbackGroupIndex]
                  : [];
        const activeGroupActions = activeGroupIndices.flatMap(
            (idx) => actionGroups[idx] ?? [],
        );
        const activeGroupHasBan = activeGroupActions.some(
            (a) => a.type === "ban" && !a.completed,
        );
        const activeGroupHasPickInProgress = activeGroupActions.some(
            (a) => a.type === "pick" && a.isInProgress && !a.completed,
        );
        const activeBansInProgress = activeGroupActions.filter(
            (a) => a.type === "ban" && a.isInProgress && !a.completed,
        );
        const activeAllyBansInProgress = activeBansInProgress.filter(
            (a) => a.isAllyAction,
        );
        const currentAllyBan =
            activeAllyBansInProgress.find(
                (a) => a.actorCellId === session.localPlayerCellId,
            ) ?? activeAllyBansInProgress[0];
        const currentBan = currentAllyBan ?? activeBansInProgress[0];
        const currentBanGroupIndex = currentBan
            ? actionGroups.findIndex((group) =>
                  group.some((a) => a.id === currentBan.id),
              )
            : -1;
        const activeBanKey = currentAllyBan
            ? `ally:${currentAllyBan.id}`
            : currentBan
              ? `group:${currentBanGroupIndex}`
              : undefined;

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
        let nextLocalPlayerLocked = false;
        let nextAutoSelfChampionKey: string | undefined;

        const processSelection = (
            playerSel: LolChampSelectChampSelectPlayerSelection,
            team: Team,
            index: number,
            { resetManualRole = false }: { resetManualRole?: boolean } = {},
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
            let isBravery = false;

            if (isArenaMode && team === "ally") {
                const resolvedSlot = resolveArenaSlotSelection({
                    playerSel,
                    flatActions,
                    hasAnyPickActions,
                    knownChampionData:
                        arenaDataset()?.championData ?? dataset()?.championData,
                });
                clientKey = resolvedSlot.championKey;
                isHovered = resolvedSlot.hovered;
                isBravery = resolvedSlot.isBravery;
            } else if (team === "opponent") {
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
                !isRolelessMode && team === "ally" && playerSel.assignedPosition
                    ? getRole(playerSel.assignedPosition)
                    : undefined;

            const dismissToken = isBravery
                ? `${ARENA_BRAVERY_KEY}:${isHovered ? "h" : "l"}`
                : clientKey
                  ? `${clientKey}:${isHovered ? "h" : "l"}`
                  : undefined;
            if (resetManualRole) {
                setDismissedClientKeys(team, index, undefined);
            } else {
                const dismissedKey = dismissedClientKeys[team][index];
                if (dismissedKey !== undefined) {
                    if (dismissedKey === dismissToken) {
                        if (prevPick?.lcuRole !== lcuRole) {
                            syncLcuSlot(team, index, {
                                championKey: undefined,
                                hovered: false,
                                isBravery: false,
                                lcuRole,
                            });
                        }
                        return false;
                    }
                    setDismissedClientKeys(team, index, undefined);
                }
            }

            const changed =
                resetManualRole ||
                prevPick?.championKey !== clientKey ||
                Boolean(prevPick?.hovered) !== isHovered ||
                Boolean(prevPick?.isBravery) !== isBravery ||
                prevPick?.lcuRole !== lcuRole;

            if (changed) {
                syncLcuSlot(team, index, {
                    championKey: clientKey,
                    hovered: isHovered,
                    isBravery,
                    lcuRole,
                    resetManualRole,
                });
            }

            const nowLocked = (clientKey !== undefined || isBravery) && !isHovered;
            if (team === "ally" && isLocalPlayerSelection(playerSel)) {
                nextAutoSelfChampionKey = clientKey;
                const completedChampId = completedPickAction
                    ? playerSel.championId !== 0
                        ? playerSel.championId
                        : completedPickAction.championId
                    : !hasAnyPickActions && playerSel.championId !== 0
                      ? playerSel.championId
                      : 0;
                nextLocalPlayerLocked =
                    nowLocked ||
                    (isArenaMode
                        ? Boolean(completedPickAction)
                        : completedChampId > 0);
            }
            if (team === "ally" && !resetManualRole && !wasLocked && nowLocked) {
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

        let arenaLocalSubteam: LolChampSelectChampSelectPlayerSelection[] = [];

        batch(() => {
            let draftChanged = firstTime;
            if (isArenaMode) {
                // CRITICAL ARENA SAFETY: isolate strictly the local player's trio/duo
                // (supports Queue 1750 18-player 6x3 & 16-player 8x2 myTeam layouts; NEVER theirTeam!).
                arenaLocalSubteam = selectArenaLocalSubteam(
                    session.myTeam,
                    session.localPlayerCellId,
                    hasCurrentSummoner()
                        ? {
                              summonerId: currentSummoner.summonerId,
                              puuid: currentSummoner.puuid,
                          }
                        : undefined,
                );
                for (let i = 0; i < 3; i++) {
                    const sel = arenaLocalSubteam[i];
                    if (sel) {
                        draftChanged =
                            processSelection(sel, "ally", i) || draftChanged;
                    } else if (
                        allyTeam[i]?.championKey !== undefined ||
                        allyTeam[i]?.isBravery
                    ) {
                        syncLcuSlot("ally", i, {
                            championKey: undefined,
                            hovered: false,
                            isBravery: false,
                            lcuRole: undefined,
                        });
                    }
                }
                for (let i = 3; i < 5; i++) {
                    if (
                        allyTeam[i]?.championKey !== undefined ||
                        allyTeam[i]?.isBravery
                    ) {
                        syncLcuSlot("ally", i, {
                            championKey: undefined,
                            hovered: false,
                            isBravery: false,
                            lcuRole: undefined,
                        });
                    }
                }
                for (let i = 0; i < 5; i++) {
                    if (opponentTeam[i]?.championKey !== undefined) {
                        syncLcuSlot("opponent", i, {
                            championKey: undefined,
                            hovered: false,
                            lcuRole: undefined,
                        });
                    }
                }
            } else {
                for (let i = 0; i < allySelections.length; i++) {
                    const slotSwapped =
                        isSrPickOrderMode &&
                        prevSrAllyCellIds[i] !== undefined &&
                        prevSrAllyCellIds[i] !== allySelections[i]!.cellId;
                    draftChanged =
                        processSelection(allySelections[i]!, "ally", i, {
                            resetManualRole: slotSwapped,
                        }) || draftChanged;
                }
                for (let i = 0; i < session.theirTeam.length; i++) {
                    draftChanged =
                        processSelection(session.theirTeam[i], "opponent", i) ||
                        draftChanged;
                }
            }

            prevSrAllyCellIds = isSrPickOrderMode
                ? orderedAllySlots.map((slot) => slot.cellId)
                : [];

            // Handle bans
            // Place each ban in the slot of the player who banned it, like the client does
            const getBannedChampions = (isAllyAction: boolean) => {
                const teamSelections = isAllyAction
                    ? allySelections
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
                if (banActions.length === 0) {
                    const fallbackIds = isAllyAction
                        ? session.bans?.myTeamBans
                        : session.bans?.theirTeamBans;
                    if (fallbackIds) {
                        fallbackIds.forEach((cid, i) => {
                            if (cid > 0) bans[i] = String(cid);
                        });
                    }
                }
                return bans;
            };
            if (isArenaMode) {
                setArenaBans(extractArenaAllBans(session));
                setTeamBans("ally", []);
                setTeamBans("opponent", []);
            } else {
                setArenaBans([]);
                setTeamBans("ally", getBannedChampions(true));
                setTeamBans("opponent", getBannedChampions(false));
            }

            // Clear stale role filters immediately when an ally locks that role
            // (or when the local player locks after an auto-focused role tab)
            if (!isRolelessMode) {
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
                    const localIndex = allySelections.findIndex(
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

                // Scope ban-phase completion strictly to the active action group(s)
                // so future Tournament Draft Ban Phase 2 actions never block Phase 1 exit.
                if (
                    !currentBan &&
                    !activeGroupHasBan &&
                    lastSelectedBanActionKey !== undefined
                ) {
                    lastSelectedBanActionKey = undefined;
                    draftChanged = true;
                }

                const shouldUpdateView =
                    untrack(() => currentDraftView().type) === "draft";

                const swapFollowSlotIndex = isSrPickOrderMode
                    ? computeNextSelectionAfterPickOrderSwap({
                          selection: selectionBeforeUpdate,
                          prevLocalSlotIndex,
                          nextLocalSlotIndex,
                      })
                    : null;

                if (
                    currentBan &&
                    activeBanKey !== undefined &&
                    !activeGroupHasPickInProgress
                ) {
                    if (activeBanKey !== lastSelectedBanActionKey) {
                        lastSelectedBanActionKey = activeBanKey;
                        if (getNextBan("ally") !== -1) {
                            select("ally", undefined, {
                                type: "ban",
                                resetFilters: false,
                                updateView: shouldUpdateView,
                            });
                        }
                    }
                } else if (selection.type === "ban" && !activeGroupHasBan) {
                    // Active ban group is finished, move from banning to picking
                    selectNextPick("ally", {
                        resetFilters: false,
                        updateView: shouldUpdateView,
                    });
                } else if (swapFollowSlotIndex !== null) {
                    // Local player swapped pick order while viewing their own slot -> follow them
                    select("ally", swapFollowSlotIndex, {
                        resetFilters: false,
                        updateView: shouldUpdateView,
                    });
                } else if (
                    activeAllyPick &&
                    draftChanged &&
                    (!anySrSlotSwapped || firstTime)
                ) {
                    const index = allySelections.findIndex(
                        (s) => s.cellId === activeAllyPick.actorCellId,
                    );
                    if (index !== -1) {
                        select("ally", index, {
                            resetFilters: false,
                            updateView: shouldUpdateView,
                        });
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
                        select("ally", nextOpenAlly, {
                            resetFilters: false,
                            updateView: shouldUpdateView,
                        });
                    }
                }
            }

            setLocalPlayerLocked(nextLocalPlayerLocked);
            const checkedAllyTeam = isArenaMode
                ? arenaLocalSubteam
                : allySelections;
            const checkedAllyCells = new Set(
                checkedAllyTeam.map((p) => p.cellId),
            );
            const allyPickActions = flatActions.filter(
                (a) =>
                    a.type === "pick" &&
                    (isArenaMode
                        ? checkedAllyCells.has(a.actorCellId)
                        : a.isAllyAction),
            );
            const hasAllAllyPickActionsCompleted =
                !hasAnyPickActions ||
                (allyPickActions.length > 0 &&
                    allyPickActions.every((a) => a.completed));
            const nextAllAlliesLocked =
                checkedAllyTeam.length > 0 &&
                hasAllAllyPickActionsCompleted &&
                checkedAllyTeam.every((playerSel) => {
                    const completedAction = flatActions.find(
                        (a) =>
                            a.type === "pick" &&
                            a.actorCellId === playerSel.cellId &&
                            a.completed,
                    );
                    if (isArenaMode && completedAction) {
                        return true;
                    }
                    const champId = hasAnyPickActions
                        ? completedAction
                            ? playerSel.championId > 0
                                ? playerSel.championId
                                : completedAction.championId
                            : 0
                        : playerSel.championId;
                    return isArenaMode ? champId !== 0 : champId > 0;
                });
            setAllAlliesLocked(nextAllAlliesLocked);
            setAutoSelfChampionKey(nextAutoSelfChampionKey);
            if (!areChampSelectSessionsEqual(champSelectSession, session)) {
                setChampSelectSession(reconcile(session));
            }
        });
        return orderedAllySlots;
    };

    const updateUnownedChampions = async () => {
        const pickable = await getPickableChampionIds();
        if (!pickable || pickable.length === 0) {
            return;
        }

        setOwnedChampions(new Set(pickable.map((c) => String(c))));
    };

    let lastPickableRetryAt = 0;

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
                const prevClientState = clientState();
                if (!hasCurrentSummoner()) {
                    const summoner = await getCurrentSummoner();
                    if (generation !== pollGeneration) return;
                    if (summoner) {
                        setCurrentSummoner(summoner);
                        setHasCurrentSummoner(true);
                    }
                }

                const [session, gameflow] = await Promise.all([
                    getChampSelectSession(),
                    getGameflowSession().catch(() => null),
                ]);
                if (generation !== pollGeneration) return;

                const nextLcuModeMeta = gameflow?.modeMeta ?? null;
                setLcuModeMeta((prev) =>
                    areLcuModeMetasEqual(prev, nextLcuModeMeta)
                        ? prev
                        : nextLcuModeMeta,
                );
                const pollMode = resolveGameModeState({
                    lcuModeMeta: nextLcuModeMeta,
                    liveSnapshot: liveModeState(),
                    manualMode: manualMode(),
                }).effectiveMode;

                const phase = gameflow?.phase;
                const flowGameId = gameflow?.gameData?.gameId ?? 0;
                const summonerIdentity = hasCurrentSummoner()
                    ? {
                          summonerId: currentSummoner.summonerId,
                          puuid: currentSummoner.puuid,
                      }
                    : undefined;

                if (pollMode === "unsupported") {
                    prevSrAllyCellIds = [];
                    clearLiveSrChampSelectTeammates();
                    setChampSelectBenchEnabled(false);
                    setChampSelectCustomGame(false);
                    if (prevClientState === ClientState.InChampSelect) {
                        setOwnedChampions(new Set<string>());
                        setChampSelectSession(
                            reconcile(createChampSelectSession()),
                        );
                    }
                    if (
                        draftOriginMode() !== null ||
                        prevClientState === ClientState.InChampSelect
                    ) {
                        clearDraftState({ preserveView: true });
                    }
                    awaitingMatchStartCapture = false;
                    awaitingGameIdAttach = false;
                    activeChampSelectGameId = 0;
                    setLocalPlayerLocked(false);
                    setAllAlliesLocked(false);
                    setClientState(ClientState.MainMenu);
                } else if (
                    session == null ||
                    !shouldProcessChampSelectSession(true, phase)
                ) {
                    prevSrAllyCellIds = [];
                    clearLiveSrChampSelectTeammates();
                    setChampSelectBenchEnabled(false);
                    setChampSelectCustomGame(false);
                    const wasInChampSelect =
                        prevClientState === ClientState.InChampSelect;
                    if (wasInChampSelect) {
                        setOwnedChampions(new Set<string>());
                        setChampSelectSession(
                            reconcile(createChampSelectSession()),
                        );
                    }

                    setLocalPlayerLocked(false);
                    setAllAlliesLocked(false);
                    setClientState(ClientState.MainMenu);

                    const isDodgeOrLobbyPhase =
                        phase === "None" ||
                        phase === "Lobby" ||
                        phase === "Matchmaking" ||
                        phase === "ReadyCheck";
                    const justConnectedOutsideChampSelect =
                        (prevClientState === ClientState.NotFound ||
                            prevClientState === ClientState.Disabled) &&
                        phase !== "ChampSelect";
                    const exitedMatchToLobby =
                        (lastGameflowPhase === "EndOfGame" ||
                            lastGameflowPhase === "PreEndOfGame" ||
                            lastGameflowPhase === "WaitingForStats") &&
                        isDodgeOrLobbyPhase;
                    if (
                        !untrack(() => config.disableLeagueClientIntegration) &&
                        (justConnectedOutsideChampSelect || exitedMatchToLobby)
                    ) {
                        void refreshAllEnabledAccounts({
                            minAgeMs: 10 * 60 * 1000,
                        });
                    }
                    const isActiveOrEndedMatchPhase =
                        phase === "InProgress" ||
                        phase === "Reconnect" ||
                        phase === "PreEndOfGame" ||
                        phase === "WaitingForStats" ||
                        phase === "EndOfGame";

                    if (isDodgeOrLobbyPhase) {
                        awaitingMatchStartCapture = false;
                        awaitingGameIdAttach = false;
                        activeChampSelectGameId = 0;

                        const transitionedFromMatchOrSelect =
                            shouldClearDraftOnIdlePoll({
                                wasInChampSelect,
                                prevGameflowPhase: lastGameflowPhase,
                                nextGameflowPhase: phase,
                                hasChampSelectSession: false,
                            });
                        // Only clear once on a real transition out of Champ Select / match;
                        // never wipe manual SR/ARAM/Arena theorycraft drafts during idle polls.
                        if (transitionedFromMatchOrSelect) {
                            clearDraftState({ preserveView: true });
                            setArenaTrioMeta(null);
                            lastEogResolvedKey = undefined;
                        }
                    } else if (isActiveOrEndedMatchPhase) {
                        const resolvedGameId =
                            flowGameId > 0
                                ? flowGameId
                                : activeChampSelectGameId > 0
                                  ? activeChampSelectGameId
                                  : undefined;

                        const allyKeys = new Set(
                            allyTeam
                                .map((p) => p.championKey)
                                .filter((k): k is string => k !== undefined),
                        );
                        const enemyKeys = new Set(
                            opponentTeam
                                .map((p) => p.championKey)
                                .filter((k): k is string => k !== undefined),
                        );

                        if (pollMode === "arena") {
                            const verifiedTrio =
                                resolveArenaVerifiedTeammateKeys({
                                    arenaTrio:
                                        gameflow?.arenaTrio ?? arenaTrioMeta(),
                                    champSelectAllyKeys: allyTeam
                                        .slice(0, 3)
                                        .filter((p) => !p.hovered)
                                        .map((p) => p.championKey),
                                    championData:
                                        arenaDataset()?.championData ??
                                        dataset()?.championData,
                                    localChampionKey: autoSelfChampionKey(),
                                });
                            const saveTrioKeys = verifiedTrio.championKeys.slice(
                                0,
                                3,
                            );
                            const trioMetaLocalId =
                                gameflow?.arenaTrio?.localPlayerChampionId ??
                                arenaTrioMeta()?.localPlayerChampionId;
                            const localChampionKey =
                                autoSelfChampionKey() ??
                                (trioMetaLocalId && trioMetaLocalId > 0
                                    ? String(trioMetaLocalId)
                                    : saveTrioKeys[0]);

                            if (saveTrioKeys.length > 0) {
                                if (awaitingMatchStartCapture) {
                                    awaitingMatchStartCapture = false;
                                    await saveAutoDraft(
                                        resolvedGameId,
                                        undefined,
                                        {
                                            mode: "arena",
                                            trioChampionKeys: saveTrioKeys,
                                            localChampionKey,
                                        },
                                    );
                                    if (generation !== pollGeneration) return;
                                    awaitingGameIdAttach =
                                        resolvedGameId === undefined;
                                } else if (
                                    awaitingGameIdAttach &&
                                    resolvedGameId !== undefined
                                ) {
                                    awaitingGameIdAttach = false;
                                    await saveAutoDraft(
                                        resolvedGameId,
                                        undefined,
                                        {
                                            mode: "arena",
                                            trioChampionKeys: saveTrioKeys,
                                            localChampionKey,
                                        },
                                    );
                                    if (generation !== pollGeneration) return;
                                }
                            }
                        } else if (pollMode === "aram") {
                            const flowAramTeams = resolveAramGameflowTeams({
                                gameflow,
                                summonerIdentity,
                                allyDraftKeys: allyKeys,
                                opponentDraftKeys: enemyKeys,
                                knownChampionData:
                                    aramDataset()?.championData ??
                                    dataset()?.championData,
                            });
                            const saveAllyKeys =
                                flowAramTeams.allyKeys.length === 5
                                    ? flowAramTeams.allyKeys
                                    : [...allyKeys];
                            const saveEnemyKeys =
                                flowAramTeams.opponentKeys.length === 5
                                    ? flowAramTeams.opponentKeys
                                    : [...enemyKeys];
                            const localChampionKey =
                                flowAramTeams.localChampionKey ??
                                autoSelfChampionKey();

                            if (
                                saveAllyKeys.length === 5 &&
                                saveEnemyKeys.length === 5
                            ) {
                                if (awaitingMatchStartCapture) {
                                    awaitingMatchStartCapture = false;
                                    await saveAutoDraft(
                                        resolvedGameId,
                                        undefined,
                                        {
                                            mode: "aram",
                                            allyChampionKeys: saveAllyKeys,
                                            opponentChampionKeys: saveEnemyKeys,
                                            localChampionKey,
                                        },
                                    );
                                    if (generation !== pollGeneration) return;
                                    awaitingGameIdAttach =
                                        resolvedGameId === undefined;
                                } else if (
                                    awaitingGameIdAttach &&
                                    resolvedGameId !== undefined
                                ) {
                                    awaitingGameIdAttach = false;
                                    await saveAutoDraft(
                                        resolvedGameId,
                                        undefined,
                                        {
                                            mode: "aram",
                                            allyChampionKeys: saveAllyKeys,
                                            opponentChampionKeys: saveEnemyKeys,
                                            localChampionKey,
                                        },
                                    );
                                    if (generation !== pollGeneration) return;
                                }
                            }
                        } else {
                            const smiteInfo = extractGameflowSmiteInfo(
                                gameflow,
                                allyKeys,
                                enemyKeys,
                                summonerIdentity,
                            );
                            const srLocalChampionKey =
                                extractGameflowLocalChampionKey(
                                    gameflow,
                                    summonerIdentity,
                                ) ?? autoSelfChampionKey();

                            if (awaitingMatchStartCapture) {
                                awaitingMatchStartCapture = false;
                                if (
                                    isCompleteLocked5v5(allyTeam, opponentTeam)
                                ) {
                                    void saveAutoDraft(
                                        resolvedGameId,
                                        smiteInfo,
                                        {
                                            mode: "sr",
                                            localChampionKey:
                                                srLocalChampionKey,
                                        },
                                    );
                                    awaitingGameIdAttach =
                                        resolvedGameId === undefined;
                                }
                            } else if (
                                awaitingGameIdAttach &&
                                resolvedGameId !== undefined
                            ) {
                                awaitingGameIdAttach = false;
                                if (
                                    isCompleteLocked5v5(allyTeam, opponentTeam)
                                ) {
                                    void saveAutoDraft(
                                        resolvedGameId,
                                        smiteInfo,
                                        {
                                            mode: "sr",
                                            localChampionKey:
                                                srLocalChampionKey,
                                        },
                                    );
                                }
                            }
                        }
                    }

                    // Resolve match outcome cleanly from EOG stats block; ARAM and Arena NEVER poll match-history details
                    const isEogPhase =
                        phase === "PreEndOfGame" ||
                        phase === "WaitingForStats" ||
                        phase === "EndOfGame";
                    if (isEogPhase) {
                        const eogKey = `${phase}:${flowGameId}`;
                        if (lastEogResolvedKey !== eogKey) {
                            const [pending, needRoles] = await Promise.all([
                                getPendingEntries(),
                                getEntriesNeedingPostGameRoles(),
                            ]);
                            if (generation !== pollGeneration) return;
                            const hasPendingForCurrentMode = pending.some(
                                (e) => getHistoryEntryMode(e) === pollMode,
                            );
                            if (
                                hasPendingForCurrentMode ||
                                (pollMode === "sr" &&
                                    draftOriginMode() !== "aram" &&
                                    draftOriginMode() !== "arena" &&
                                    needRoles.length > 0)
                            ) {
                                const eog = await getEogStatsBlock().catch(
                                    () => null,
                                );
                                if (generation !== pollGeneration) return;
                                if (pollMode === "arena") {
                                    const arenaPlace = extractArenaEogPlacement(
                                        eog,
                                        summonerIdentity,
                                    );
                                    const targetGameId =
                                        eog?.gameId && eog.gameId > 0
                                            ? eog.gameId
                                            : flowGameId > 0
                                              ? flowGameId
                                              : activeChampSelectGameId;
                                    if (arenaPlace !== undefined && targetGameId > 0) {
                                        lastEogResolvedKey = eogKey;
                                        await resolveArenaMatchResult(
                                            targetGameId,
                                            arenaPlace,
                                        );
                                    }
                                } else {
                                    const outcome = extractEogMatchOutcome(
                                        eog,
                                        summonerIdentity,
                                    );
                                    if (outcome) {
                                        lastEogResolvedKey = eogKey;
                                        const matchingAram = pending.some(
                                            (e) =>
                                                e.gameId === outcome.gameId &&
                                                getHistoryEntryMode(e) ===
                                                    "aram",
                                        );
                                        if (
                                            pollMode === "aram" ||
                                            matchingAram
                                        ) {
                                            await resolveMatchResult(
                                                outcome.gameId,
                                                outcome.result,
                                            );
                                        } else {
                                            const details =
                                                await getMatchDetails(
                                                    outcome.gameId,
                                                ).catch(() => null);
                                            if (generation !== pollGeneration)
                                                return;
                                            const postGamePlayers =
                                                extractPostGamePlayers(
                                                    eog,
                                                    details,
                                                );
                                            const explicitCount =
                                                postGamePlayers.filter(
                                                    (p) =>
                                                        mapRiotPositionToRole(
                                                            p.detectedTeamPosition ??
                                                                p.teamPosition ??
                                                                p.individualPosition,
                                                        ) !== undefined,
                                                ).length;
                                            await resolveMatchResult(
                                                outcome.gameId,
                                                outcome.result,
                                                postGamePlayers,
                                                summonerIdentity,
                                                details !== null ||
                                                    explicitCount >= 8,
                                            );
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Fallback: reconcile pending gameIds & unverified post-game roles via match history (SR ONLY)
                    const shouldReconcileHistory =
                        pollMode === "sr" &&
                        draftOriginMode() !== "aram" &&
                        draftOriginMode() !== "arena" &&
                        phase !== "GameStart" &&
                        phase !== "InProgress" &&
                        phase !== "Reconnect" &&
                        (prevClientState === ClientState.NotFound ||
                            (phase !== lastGameflowPhase &&
                                (isDodgeOrLobbyPhase ||
                                    phase === "EndOfGame" ||
                                    phase === undefined)) ||
                            Date.now() - lastHistoryReconcileAt >= 20_000);

                    if (shouldReconcileHistory) {
                        lastHistoryReconcileAt = Date.now();
                        const pending = await getPendingEntries();
                        if (generation !== pollGeneration) return;
                        const srPending = pending.filter(
                            (e) =>
                                getHistoryEntryMode(e) === "sr" &&
                                e.gameId !== undefined,
                        );

                        if (srPending.length > 0) {
                            const history = await getMatchHistory().catch(
                                () => null,
                            );
                            if (generation !== pollGeneration) return;
                            const pendingGameIds = new Set(
                                srPending
                                    .map((e) => e.gameId)
                                    .filter(
                                        (id): id is number => id !== undefined,
                                    ),
                            );
                            const outcomes = extractMatchHistoryOutcomes(
                                history,
                                summonerIdentity,
                                10,
                            );
                            for (const { gameId, result } of outcomes) {
                                if (!pendingGameIds.has(gameId)) continue;
                                const details = await getMatchDetails(
                                    gameId,
                                ).catch(() => null);
                                if (generation !== pollGeneration) return;
                                const postGamePlayers = extractPostGamePlayers(
                                    null,
                                    details,
                                );
                                await resolveMatchResult(
                                    gameId,
                                    result,
                                    postGamePlayers,
                                    summonerIdentity,
                                    details !== null,
                                );
                            }
                        }

                        // Backfill roles & localChampionKey once per session if EOG settled before /games/{gameId} indexed
                        const stillNeedRoles =
                            await getEntriesNeedingPostGameRoles();
                        if (generation !== pollGeneration) return;
                        const backfillCandidates = stillNeedRoles.filter(
                            (e) =>
                                e.gameId !== undefined &&
                                !attemptedBackfillGameIds.has(e.gameId),
                        );
                        for (const entry of backfillCandidates.slice(0, 5)) {
                            if (!entry.gameId) continue;
                            attemptedBackfillGameIds.add(entry.gameId);
                            const details = await getMatchDetails(
                                entry.gameId,
                            ).catch(() => null);
                            if (generation !== pollGeneration) return;
                            const postGamePlayers = extractPostGamePlayers(
                                null,
                                details,
                            );
                            if (postGamePlayers.length > 0) {
                                await reconcilePostGameRoles(
                                    entry.gameId,
                                    postGamePlayers,
                                    summonerIdentity,
                                    details !== null,
                                );
                            }
                        }
                    }
                } else {
                    const isNewChampSelect =
                        prevClientState !== ClientState.InChampSelect ||
                        (session.gameId > 0 &&
                            activeChampSelectGameId > 0 &&
                            session.gameId !== activeChampSelectGameId);

                    const isPollSrAllRandom = isSrAllRandomModeResolved({
                        effectiveMode: pollMode,
                        pickType: nextLcuModeMeta?.pickType ?? null,
                        isCustomGame: Boolean(
                            nextLcuModeMeta?.isCustomGame ||
                                session.isCustomGame,
                        ),
                        champSelectBenchEnabled: Boolean(session.benchEnabled),
                    });

                    let syncedSrAllySlots: ResolvedAllyPickSlot[] = [];

                    batch(() => {
                        if (isNewChampSelect) {
                            lastPickableRetryAt = Date.now();
                            void updateUnownedChampions();
                            resetAll();
                            clearLoadedEntry();
                            lastSelectedBanActionKey = undefined;
                            lastAutoFocusedPickActionId = undefined;
                            prevSrAllyCellIds = [];
                            activeChampSelectGameId = 0;
                            awaitingGameIdAttach = false;
                            lastEogResolvedKey = undefined;
                        } else if (
                            ownedChampions().size === 0 &&
                            Date.now() - lastPickableRetryAt >= 3000
                        ) {
                            lastPickableRetryAt = Date.now();
                            void updateUnownedChampions();
                        }

                        if (session.gameId > 0) {
                            activeChampSelectGameId = session.gameId;
                        } else if (flowGameId > 0) {
                            activeChampSelectGameId = flowGameId;
                        }
                        awaitingMatchStartCapture = true;

                        setChampSelectBenchEnabled(
                            Boolean(session.benchEnabled),
                        );
                        setChampSelectCustomGame(
                            Boolean(session.isCustomGame),
                        );
                        syncedSrAllySlots = updateChampSelectSession(
                            session,
                            isNewChampSelect,
                            pollMode === "aram",
                            pollMode === "arena",
                            isPollSrAllRandom,
                        );
                        setClientState(ClientState.InChampSelect);
                    });

                    if (
                        pollMode === "sr" &&
                        !isPollSrAllRandom &&
                        phase === "ChampSelect"
                    ) {
                        const allySlots: (LiveAllySlotIdentity | null)[] =
                            syncedSrAllySlots.map((slot) => ({
                                cellId: slot.cellId,
                                puuid: slot.puuid,
                                riotId: slot.fullRiotId,
                                playerName: slot.playerName,
                                isLocalPlayer: slot.isLocalPlayer,
                            }));
                        const sessionKey =
                            session.gameId > 0
                                ? String(session.gameId)
                                : `${session.localPlayerCellId}:${allySlots
                                      .map(
                                          (s) =>
                                              `${s?.cellId ?? ""}:${s?.puuid ?? ""}`,
                                      )
                                      .sort()
                                      .join("|")}`;
                        syncLiveSrChampSelectTeammates(sessionKey, allySlots);
                    } else {
                        clearLiveSrChampSelectTeammates();
                    }
                }
                lastGameflowPhase = phase;
                setGameflowPhase(phase);
                if (pollMode === "arena") {
                    const nextTrio = gameflow?.arenaTrio ?? null;
                    if (nextTrio?.verified) {
                        setArenaTrioMeta(nextTrio);
                    } else if (
                        phase === "None" ||
                        phase === "Lobby" ||
                        phase === "Matchmaking" ||
                        phase === "ReadyCheck"
                    ) {
                        setArenaTrioMeta(null);
                    }
                } else {
                    setArenaTrioMeta(null);
                }
                setGameflowSession((prev) => {
                    const next = gameflow ?? null;
                    const sameModeMeta =
                        prev?.modeMeta?.resolvedMode ===
                            next?.modeMeta?.resolvedMode &&
                        prev?.modeMeta?.queueId === next?.modeMeta?.queueId &&
                        prev?.modeMeta?.rawGameMode ===
                            next?.modeMeta?.rawGameMode &&
                        prev?.modeMeta?.mapId === next?.modeMeta?.mapId &&
                        prev?.modeMeta?.isCustomGame ===
                            next?.modeMeta?.isCustomGame &&
                        prev?.modeMeta?.pickType === next?.modeMeta?.pickType;
                    const trioSig = (t: ArenaTrioMeta | null | undefined) =>
                        t
                            ? `${t.verified}:${t.gameId ?? ""}:${t.subteamId ?? ""}:${t.players
                                  .map(
                                      (p) =>
                                          `${p.puuid ?? ""}|${p.riotId ?? ""}|${p.summonerName ?? ""}|${p.championId ?? ""}`,
                                  )
                                  .join(",")}`
                            : "";
                    const sameTrio =
                        trioSig(prev?.arenaTrio) === trioSig(next?.arenaTrio);
                    return sameModeMeta &&
                        sameTrio &&
                        buildGameflowRoleSignature(prev) ===
                            buildGameflowRoleSignature(next)
                        ? prev
                        : next;
                });
                setClientError(undefined);
            } catch (e) {
                if (generation !== pollGeneration) return;
                // Never wipe an active GameStart/InProgress/Reconnect/post-game draft on a
                // transient LCU error (otherwise Live Client re-hydrates into lane order & flickers).
                if (
                    !isMatchStartedOrEndedPhase(lastGameflowPhase) &&
                    shouldClearDraftOnIdlePoll({
                        wasInChampSelect:
                            clientState() === ClientState.InChampSelect,
                        prevGameflowPhase: lastGameflowPhase,
                        nextGameflowPhase: "None",
                        hasChampSelectSession: false,
                    })
                ) {
                    clearDraftState({ preserveView: true });
                }
                prevSrAllyCellIds = [];
                clearLiveSrChampSelectTeammates();
                setChampSelectBenchEnabled(false);
                setChampSelectCustomGame(false);
                setChampSelectSession(reconcile(createChampSelectSession()));
                setClientState(ClientState.NotFound);
                setGameflowPhase(undefined);
                setGameflowSession(null);
                setArenaTrioMeta(null);
                setLcuModeMeta(null);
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
        if (
            shouldClearDraftOnIdlePoll({
                wasInChampSelect: clientState() === ClientState.InChampSelect,
                prevGameflowPhase: lastGameflowPhase,
                nextGameflowPhase: "None",
                hasChampSelectSession: false,
            })
        ) {
            clearDraftState({ preserveView: true });
        }
        lastGameflowPhase = undefined;
        activeChampSelectGameId = 0;
        awaitingMatchStartCapture = false;
        awaitingGameIdAttach = false;
        prevSrAllyCellIds = [];
        clearLiveSrChampSelectTeammates();
        setChampSelectBenchEnabled(false);
        setChampSelectCustomGame(false);
        setChampSelectSession(reconcile(createChampSelectSession()));
        setLocalPlayerLocked(false);
        setAllAlliesLocked(false);
        setGameflowPhase(undefined);
        setGameflowSession(null);
        setArenaTrioMeta(null);
        setLcuModeMeta(null);
        setClientState(ClientState.Disabled);
    };

    onCleanup(() => {
        stopLolClientIntegration();
        setClientState(ClientState.NotFound);
    });

    return {
        clientState,
        champSelectSession,
        benchEnabled,
        benchChampions,
        localPlayerSlotIndex,
        localPlayerLocked,
        allAlliesLocked,
        gameflowPhase,
        gameflowSession,
        arenaTrioMeta,
        hasCurrentSummoner,
        currentSummoner,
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
