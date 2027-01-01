import { Icon } from "solid-heroicons";
import {
    Component,
    For,
    Match,
    Show,
    Switch,
    batch,
    createEffect,
    createMemo,
    createSignal,
    untrack,
} from "solid-js";
import DraftTable from "./components/draft/DraftTable";
import BanTable from "./components/draft/BanTable";
import { RoleFilter } from "./components/draft/RoleFilter";
import { Search } from "./components/draft/Search";
import { TeamSelector } from "./components/draft/TeamSelector";
import { TeamSidebar } from "./components/draft/TeamSidebar";
import { MobileTeamStrip } from "./components/draft/MobileTeamStrip";
import { arrowPath, cog_6Tooth, questionMarkCircle } from "solid-heroicons/solid";
import AnalysisView from "./components/views/analysis/AnalysisView";
import DraftHistoryView from "./components/views/history/DraftHistoryView";
import { LolClientStatusBadge } from "./components/draft/LolClientStatusBadge";
import { AramModeBadge } from "./components/draft/AramModeBadge";
import { ClientState, useLolClient } from "./contexts/LolClientContext";
import { FilterMenu } from "./components/draft/FilterMenu";
import { formatDistance } from "date-fns";
import { ViewTabs } from "./components/common/ViewTabs";
import { UpdateBanner } from "./components/common/UpdateBanner";
import { BuildsView } from "./components/views/builds/BuildsView";
import { AramDraftView } from "./components/views/aram/AramDraftView";
import { AramManualDraftView } from "./components/views/aram/AramManualDraftView";
import { AramTeamSidebar } from "./components/views/aram/AramTeamSidebar";
import { ArenaDraftView } from "./components/views/arena/ArenaDraftView";
import { ArenaBuildsView } from "./components/views/arena/ArenaBuildsView";
import { ArenaTrioSidebar } from "./components/views/arena/ArenaTrioSidebar";
import { SrAllRandomSidebar } from "./components/views/srAllRandom/SrAllRandomSidebar";
import { SrAllRandomView } from "./components/views/srAllRandom/SrAllRandomView";
import { UnsupportedModeView } from "./components/views/unsupported/UnsupportedModeView";
import { useDraftView } from "./contexts/DraftViewContext";
import { useUser } from "./contexts/UserContext";
import { useDataset } from "./contexts/DatasetContext";
import { useGameMode } from "./contexts/GameModeContext";
import { LoadingIcon } from "./components/icons/LoadingIcon";
import { Dialog } from "./components/common/Dialog";
import SettingsDialog from "./components/dialogs/SettingsDialog";
import { FAQDialog } from "./components/dialogs/FAQDialog";
import {
    WelcomeDialog,
    hasSeenWelcomeGuide,
    markWelcomeGuideSeen,
} from "./components/dialogs/WelcomeDialog";
import shakedownLogo from "./assets/shakedown-logo.png";
import { useDraftAnalysis } from "./contexts/DraftAnalysisContext";
import { useDraft } from "./contexts/DraftContext";
import { useLiveGame } from "./contexts/LiveGameContext";
import { useDraftHistory } from "./contexts/DraftHistoryContext";
import { ChampionDraftAnalysisDialog } from "./components/dialogs/ChampionDraftAnalysisDialog";
import { useMedia } from "./hooks/useMedia";
import { cn } from "./utils/style";
import { formatPatch } from "./utils/strings";
import {
    buildLivePositionSignature,
    computeLoadingRoleSyncPlan,
} from "./utils/loadingRoleSync";
import {
    buildGameflowRoleSignature,
    computeGameflowLoadingRoleSyncPlan,
} from "./utils/matchPhase";
import {
    computeAramGameflowTeamSyncPlan,
    computeAramLiveTeamSyncPlan,
} from "./utils/aramSync";
import { tooltip } from "./directives/tooltip";
import { useTooltip } from "./contexts/TooltipContext";
// eslint-disable-next-line
tooltip;

const App: Component = () => {
    const { config } = useUser();
    const {
        currentDraftView,
        setCurrentDraftView,
        showTeamsInGame,
        setShowTeamsInGame,
        toggleShowTeamsInGame,
    } = useDraftView();
    const { dataset, dataset30Days, aramDataset, arenaDataset, isLoaded, isError } =
        useDataset();
    const {
        effectiveMode,
        isSrAllRandomMode,
        isAramManualPickMode,
        pickType,
    } = useGameMode();
    const { analysisPick, setAnalysisPick, showAnalysisPick } =
        useDraftAnalysis();
    const {
        clientState,
        champSelectSession,
        localPlayerLocked,
        allAlliesLocked,
        gameflowPhase,
        gameflowSession,
        hasCurrentSummoner,
        currentSummoner,
        startLolClientIntegration,
        stopLolClientIntegration,
    } = useLolClient();
    const { isMobileLayout, isPhoneLayout } = useMedia();
    const {
        selection,
        allyTeam,
        opponentTeam,
        allBans,
        draftOriginMode,
        buildTarget,
        selectBuildAlly,
        selectBuildLookup,
        clearBuildLookup,
        resetAll,
        clearSlot,
        setSlotRole,
        applyTeamRolesAtomic,
        hydrateLiveTeams,
    } = useDraft();
    const { snapshot, phase } = useLiveGame();
    const { clearLoadedEntry } = useDraftHistory();
    const { hidePopover } = useTooltip();

    const isBanning = () => selection.type === "ban";
    const isSrMode = () => effectiveMode() === "sr";
    const isAramMode = () => effectiveMode() === "aram";
    const isArenaMode = () => effectiveMode() === "arena";
    const isUnsupportedMode = () => effectiveMode() === "unsupported";
    const isDraftTab = () => currentDraftView().type === "draft";
    const isBuildsTab = () => currentDraftView().type === "builds";
    const isHistoryTab = () => currentDraftView().type === "history";
    const isInGame = () => phase() === "in_game";
    const shouldCollapseTeams = () =>
        isBuildsTab() && isInGame() && !showTeamsInGame();

    const isArenaMatchActive = () => {
        if (!isArenaMode()) return false;
        const currentPhase = phase();
        const flowPhase = gameflowPhase();
        return (
            currentPhase === "loading" ||
            currentPhase === "in_game" ||
            flowPhase === "GameStart" ||
            flowPhase === "InProgress" ||
            flowPhase === "Reconnect"
        );
    };

    const isArenaChampSelectState = () =>
        isArenaMode() &&
        !isArenaMatchActive() &&
        (clientState() === ClientState.InChampSelect ||
            gameflowPhase() === "ChampSelect");

    const [arenaManualSlot, setArenaManualSlot] = createSignal(0);

    const showArenaSidebar = () =>
        isArenaMode() &&
        isDraftTab() &&
        !isArenaMatchActive() &&
        !isMobileLayout();

    const isAramMatchActive = () => {
        if (!isAramMode()) return false;
        const currentPhase = phase();
        const flowPhase = gameflowPhase();
        return (
            currentPhase === "loading" ||
            currentPhase === "in_game" ||
            flowPhase === "GameStart" ||
            flowPhase === "InProgress" ||
            flowPhase === "Reconnect"
        );
    };

    const isAramChampSelectState = () =>
        isAramMode() &&
        !isAramMatchActive() &&
        (clientState() === ClientState.InChampSelect ||
            gameflowPhase() === "ChampSelect");

    const showAramSidebar = () =>
        isAramChampSelectState() &&
        !isAramManualPickMode() &&
        !isHistoryTab() &&
        !isMobileLayout();

    const showAramManualSidebars = () =>
        isAramManualPickMode() &&
        !isAramMatchActive() &&
        !isHistoryTab() &&
        !isMobileLayout();

    const showAramManualBans = () =>
        pickType() !== "BLIND_PICK" &&
        (pickType() === "DRAFT_MODE" ||
            pickType() === "TOURNAMENT_DRAFT" ||
            allBans().size > 0);

    const isSrAllRandomChampSelect = () =>
        isSrAllRandomMode() &&
        phase() === "not_in_game" &&
        clientState() === ClientState.InChampSelect &&
        gameflowPhase() !== "GameStart" &&
        gameflowPhase() !== "InProgress" &&
        gameflowPhase() !== "Reconnect";

    const showSrAllRandomSidebar = () =>
        isSrAllRandomChampSelect() && !isHistoryTab() && !isMobileLayout();

    const showStandardSrSidebars = () =>
        isSrMode() && !isSrAllRandomChampSelect();

    createEffect(() => {
        const view = currentDraftView().type;
        if (isArenaMode()) {
            if (view === "analysis") {
                setCurrentDraftView({
                    type: isArenaMatchActive() ? "builds" : "draft",
                });
            }
            return;
        }
        if (!isAramMode()) return;
        if (isAramManualPickMode()) {
            if (view === "analysis") {
                setCurrentDraftView({
                    type: isAramMatchActive() ? "builds" : "draft",
                });
            }
            return;
        }
        if (view === "analysis" || view === "builds") {
            setCurrentDraftView({ type: "draft" });
        }
    });

    const hasDraftEntries = () =>
        allyTeam.some((p) => p.championKey !== undefined) ||
        opponentTeam.some((p) => p.championKey !== undefined) ||
        allBans().size > 0;

    let prevAutoBuildsClientState = clientState();
    let prevAutoBuildsGameId = 0;
    let autoBuildsLobbySeq = 0;
    let autoSwitchedBuildsSeq: number | undefined;
    let autoSwitchedAllAlliesBuildsSeq: number | undefined;

    createEffect(() => {
        const csState = clientState();
        const gameId = champSelectSession.gameId;
        const currentPhase = phase();
        const ownLocked = localPlayerLocked();
        const everyAllyLocked = allAlliesLocked();

        if (csState !== ClientState.InChampSelect) {
            prevAutoBuildsClientState = csState;
            prevAutoBuildsGameId = 0;
            autoSwitchedBuildsSeq = undefined;
            autoSwitchedAllAlliesBuildsSeq = undefined;
            return;
        }

        if (
            prevAutoBuildsClientState !== ClientState.InChampSelect ||
            (gameId > 0 &&
                prevAutoBuildsGameId > 0 &&
                gameId !== prevAutoBuildsGameId)
        ) {
            autoBuildsLobbySeq += 1;
            autoSwitchedBuildsSeq = undefined;
            autoSwitchedAllAlliesBuildsSeq = undefined;
            setShowTeamsInGame(false);
        }

        prevAutoBuildsClientState = csState;
        if (gameId > 0) {
            prevAutoBuildsGameId = gameId;
        }

        if (effectiveMode() === "arena") {
            if (currentPhase === "not_in_game" && autoSwitchedBuildsSeq !== autoBuildsLobbySeq) {
                autoSwitchedBuildsSeq = autoBuildsLobbySeq;
                clearBuildLookup();
                setCurrentDraftView({ type: "draft" });
            }
            return;
        }

        if (effectiveMode() !== "sr" || isSrAllRandomMode()) {
            return;
        }

        if (
            currentPhase === "not_in_game" &&
            ownLocked &&
            autoSwitchedBuildsSeq !== autoBuildsLobbySeq
        ) {
            autoSwitchedBuildsSeq = autoBuildsLobbySeq;
            if (everyAllyLocked) {
                autoSwitchedAllAlliesBuildsSeq = autoBuildsLobbySeq;
            }
            setCurrentDraftView({ type: "builds" });
            return;
        }

        if (
            currentPhase === "not_in_game" &&
            everyAllyLocked &&
            autoSwitchedAllAlliesBuildsSeq !== autoBuildsLobbySeq
        ) {
            autoSwitchedAllAlliesBuildsSeq = autoBuildsLobbySeq;
            setCurrentDraftView({ type: "builds" });
        }
    });

    const gameflowRoleSignature = createMemo(() =>
        buildGameflowRoleSignature(gameflowSession()),
    );
    let lastAppliedGameflowRoleSignature = "";

    const syncGameflowRolesIfNeeded = () => {
        const mode = untrack(effectiveMode);
        if (mode === "unsupported" || mode === "arena") return;

        const currentPhase = untrack(phase);
        const currFlow = untrack(gameflowSession);
        const sig = untrack(gameflowRoleSignature);
        const currDataset = untrack(dataset);
        const currFullDataset = untrack(dataset30Days);
        const currAramDataset = untrack(aramDataset);

        if (
            (currentPhase !== "loading" && currentPhase !== "in_game") ||
            !currFlow ||
            !sig ||
            sig === lastAppliedGameflowRoleSignature
        ) {
            return;
        }

        if (mode === "aram") {
            const knownChampData =
                currAramDataset?.championData ?? currDataset?.championData;
            if (!knownChampData) return;

            const aramPlan = computeAramGameflowTeamSyncPlan({
                gameflow: currFlow,
                summonerIdentity: untrack(hasCurrentSummoner)
                    ? {
                          summonerId: currentSummoner.summonerId,
                          puuid: currentSummoner.puuid,
                      }
                    : undefined,
                knownChampionData: knownChampData,
                allyTeam,
                opponentTeam,
            });

            lastAppliedGameflowRoleSignature = sig;

            if (aramPlan.hydrateTeams) {
                clearLoadedEntry();
                hydrateLiveTeams(
                    aramPlan.hydrateTeams.ally,
                    aramPlan.hydrateTeams.opponent,
                    { clearBans: true, originMode: "aram" },
                );
            }
            return;
        }

        const currOriginMode = untrack(draftOriginMode);
        if (
            mode !== "sr" ||
            currOriginMode === "aram" ||
            currOriginMode === "arena" ||
            !currDataset ||
            !currFullDataset
        ) {
            return;
        }

        // Single source of truth: once Live Client API is providing active SR positions,
        // let Live Client own role updates instead of competing with gameflow selectedPosition.
        if (untrack(livePositionSignature) !== "") {
            lastAppliedGameflowRoleSignature = sig;
            return;
        }

        const plan = untrack(() =>
            computeGameflowLoadingRoleSyncPlan({
                gameflow: currFlow,
                summonerIdentity: untrack(hasCurrentSummoner)
                    ? {
                          summonerId: currentSummoner.summonerId,
                          puuid: currentSummoner.puuid,
                      }
                    : undefined,
                dataset: currDataset,
                dataset30Days: currFullDataset,
                allyTeam,
                opponentTeam,
                mode,
                draftOriginMode: currOriginMode,
            }),
        );

        lastAppliedGameflowRoleSignature = sig;

        if (plan.hydrateTeams) {
            clearLoadedEntry();
            hydrateLiveTeams(
                plan.hydrateTeams.ally,
                plan.hydrateTeams.opponent,
                { clearBans: true, originMode: "sr" },
            );
            return;
        }

        if (plan.atomicRoles) {
            batch(() => {
                if (plan.atomicRoles!.ally) {
                    applyTeamRolesAtomic("ally", plan.atomicRoles!.ally);
                }
                if (plan.atomicRoles!.opponent) {
                    applyTeamRolesAtomic(
                        "opponent",
                        plan.atomicRoles!.opponent,
                    );
                }
            });
            return;
        }

        if (plan.corrections.length > 0) {
            batch(() => {
                for (const correction of plan.corrections) {
                    setSlotRole(
                        correction.team,
                        correction.index,
                        correction.role,
                    );
                }
            });
        }
    };

    createEffect(() => {
        const mode = effectiveMode();
        const currentPhase = phase();
        const sig = gameflowRoleSignature();
        const currDataset = dataset();
        const currFullDataset = dataset30Days();
        const currAramDataset = aramDataset();

        if (
            mode === "unsupported" ||
            mode === "arena" ||
            currentPhase === "not_in_game" ||
            !sig
        ) {
            lastAppliedGameflowRoleSignature = "";
            return;
        }

        if (mode === "aram") {
            if (!currAramDataset && !currDataset) return;
        } else if (!currDataset || !currFullDataset) {
            return;
        }
        syncGameflowRolesIfNeeded();
    });

    const livePositionSignature = createMemo(() =>
        buildLivePositionSignature(snapshot()),
    );
    let lastAppliedPositionSignature = "";

    createEffect(() => {
        const mode = effectiveMode();
        const currentPhase = phase();
        const sig = livePositionSignature();
        const currDataset = dataset();
        const currFullDataset = dataset30Days();
        const currAramDataset = aramDataset();

        if (
            mode === "unsupported" ||
            mode === "arena" ||
            currentPhase === "not_in_game" ||
            !sig
        ) {
            lastAppliedPositionSignature = "";
            return;
        }

        if (sig === lastAppliedPositionSignature) {
            return;
        }

        const currSnapshot = untrack(snapshot);

        if (mode === "aram") {
            const champLookup =
                currAramDataset?.championData ?? currDataset?.championData;
            if (!champLookup) return;

            const aramPlan = untrack(() =>
                computeAramLiveTeamSyncPlan({
                    snapshot: currSnapshot,
                    championData: champLookup,
                    allyTeam,
                    opponentTeam,
                }),
            );

            lastAppliedPositionSignature = sig;

            if (aramPlan.hydrateTeams) {
                clearLoadedEntry();
                hydrateLiveTeams(
                    aramPlan.hydrateTeams.ally,
                    aramPlan.hydrateTeams.opponent,
                    { clearBans: true, originMode: "aram" },
                );
            }
            return;
        }

        const currOriginMode = untrack(draftOriginMode);
        if (
            mode !== "sr" ||
            currOriginMode === "aram" ||
            currOriginMode === "arena" ||
            !currDataset ||
            !currFullDataset
        ) {
            return;
        }

        const plan = untrack(() =>
            computeLoadingRoleSyncPlan(
                currSnapshot,
                currDataset,
                currFullDataset,
                allyTeam,
                opponentTeam,
                { mode, draftOriginMode: currOriginMode },
            ),
        );

        lastAppliedPositionSignature = sig;

        if (plan.hydrateTeams) {
            clearLoadedEntry();
            hydrateLiveTeams(
                plan.hydrateTeams.ally,
                plan.hydrateTeams.opponent,
                { clearBans: true, originMode: "sr" },
            );
            return;
        }

        if (plan.atomicRoles) {
            batch(() => {
                if (plan.atomicRoles!.ally) {
                    applyTeamRolesAtomic("ally", plan.atomicRoles!.ally);
                }
                if (plan.atomicRoles!.opponent) {
                    applyTeamRolesAtomic(
                        "opponent",
                        plan.atomicRoles!.opponent,
                    );
                }
            });
            return;
        }

        if (plan.corrections.length > 0) {
            batch(() => {
                for (const correction of plan.corrections) {
                    setSlotRole(
                        correction.team,
                        correction.index,
                        correction.role,
                    );
                }
            });
        }
    });

    let matchSeq = 0;
    let autoSwitchedAnalysisMatchSeq: number | undefined;
    let autoSwitchedInGameBuildsMatchSeq: number | undefined;
    let autoResetAramBuildMatchSeq: number | undefined;
    let autoResetSrMatchBuildSeq: number | undefined;
    let matchEnteredInGameSeq: number | undefined;

    createEffect(() => {
        const mode = effectiveMode();
        const currentPhase = phase();
        const csState = clientState();
        const flowPhase = gameflowPhase();
        const aramFlowActive =
            flowPhase === "GameStart" ||
            flowPhase === "InProgress" ||
            flowPhase === "Reconnect";
        const stillInChampSelect =
            csState === ClientState.InChampSelect &&
            flowPhase !== "GameStart" &&
            flowPhase !== "InProgress";

        if (
            currentPhase === "not_in_game" &&
            !((mode === "aram" || mode === "arena") && aramFlowActive)
        ) {
            if (
                autoSwitchedAnalysisMatchSeq !== undefined ||
                autoSwitchedInGameBuildsMatchSeq !== undefined ||
                autoResetAramBuildMatchSeq !== undefined ||
                autoResetSrMatchBuildSeq !== undefined ||
                matchEnteredInGameSeq !== undefined
            ) {
                matchSeq += 1;
                autoSwitchedAnalysisMatchSeq = undefined;
                autoSwitchedInGameBuildsMatchSeq = undefined;
                autoResetAramBuildMatchSeq = undefined;
                autoResetSrMatchBuildSeq = undefined;
                matchEnteredInGameSeq = undefined;
                setShowTeamsInGame(false);
            }
            return;
        }

        if (mode === "unsupported") {
            return;
        }

        if (mode === "arena") {
            if (
                (currentPhase === "in_game" ||
                    currentPhase === "loading" ||
                    aramFlowActive) &&
                !stillInChampSelect
            ) {
                if (currentPhase === "in_game") {
                    matchEnteredInGameSeq = matchSeq;
                }
                if (autoResetAramBuildMatchSeq !== matchSeq) {
                    autoResetAramBuildMatchSeq = matchSeq;
                    clearBuildLookup();
                }
                if (autoSwitchedInGameBuildsMatchSeq !== matchSeq) {
                    autoSwitchedInGameBuildsMatchSeq = matchSeq;
                    setShowTeamsInGame(false);
                    const viewType = untrack(() => currentDraftView().type);
                    if (viewType !== "builds") {
                        setCurrentDraftView({ type: "builds" });
                    }
                }
            }
            return;
        }

        if (mode === "aram") {
            if (
                (currentPhase === "in_game" ||
                    currentPhase === "loading" ||
                    aramFlowActive) &&
                !stillInChampSelect
            ) {
                if (currentPhase === "in_game") {
                    matchEnteredInGameSeq = matchSeq;
                }
                if (autoResetAramBuildMatchSeq !== matchSeq) {
                    autoResetAramBuildMatchSeq = matchSeq;
                    clearBuildLookup();
                }
                if (autoSwitchedInGameBuildsMatchSeq !== matchSeq) {
                    autoSwitchedInGameBuildsMatchSeq = matchSeq;
                    syncGameflowRolesIfNeeded();
                    setShowTeamsInGame(false);
                    const targetView = isAramManualPickMode()
                        ? "builds"
                        : "draft";
                    const viewType = untrack(() => currentDraftView().type);
                    if (viewType !== targetView) {
                        setCurrentDraftView({ type: targetView });
                    }
                }
            }
            return;
        }

        if (currentPhase === "in_game") {
            matchEnteredInGameSeq = matchSeq;
            autoSwitchedAnalysisMatchSeq = matchSeq;
            if (isSrAllRandomMode() && autoResetSrMatchBuildSeq !== matchSeq) {
                autoResetSrMatchBuildSeq = matchSeq;
                clearBuildLookup();
            }
            if (autoSwitchedInGameBuildsMatchSeq !== matchSeq) {
                autoSwitchedInGameBuildsMatchSeq = matchSeq;
                setShowTeamsInGame(false);
                setCurrentDraftView({ type: "builds" });
            }
            return;
        }

        if (
            currentPhase === "loading" &&
            !stillInChampSelect &&
            matchEnteredInGameSeq !== matchSeq &&
            autoSwitchedAnalysisMatchSeq !== matchSeq
        ) {
            autoSwitchedAnalysisMatchSeq = matchSeq;
            if (isSrAllRandomMode() && autoResetSrMatchBuildSeq !== matchSeq) {
                autoResetSrMatchBuildSeq = matchSeq;
                clearBuildLookup();
            }
            syncGameflowRolesIfNeeded();
            const viewType = untrack(() => currentDraftView().type);
            if (viewType !== "analysis") {
                setCurrentDraftView({ type: "analysis" });
            }
        }
    });

    createEffect(() => {
        if (config.disableLeagueClientIntegration) {
            stopLolClientIntegration();
        } else {
            startLolClientIntegration();
        }
    });

    const [showSettings, setShowSettings] = createSignal(false);
    const [showFAQ, setShowFAQ] = createSignal(false);
    const [showWelcome, setShowWelcome] = createSignal(!hasSeenWelcomeGuide());

    const handleWelcomeOpenChange = (open: boolean) => {
        setShowWelcome(open);
        if (!open) {
            markWelcomeGuideSeen();
        }
    };

    const activePatchDataset = () =>
        isArenaMode() && arenaDataset()
            ? arenaDataset()
            : isAramMode() && aramDataset()
              ? aramDataset()
              : dataset();

    const timeAgo = () =>
        activePatchDataset()
            ? formatDistance(
                  new Date(activePatchDataset()!.date),
                  new Date(),
                  {
                      addSuffix: true,
                  },
              )
            : "";

    const viewTabs = () => {
        if (isArenaMode()) {
            return [
                { label: "Draft", value: "draft" },
                { label: "Builds", value: "builds" },
                { label: "History", value: "history" },
            ] as const;
        }
        if (isAramManualPickMode()) {
            return [
                { label: "Draft", value: "draft" },
                { label: "Builds", value: "builds" },
                { label: "History", value: "history" },
            ] as const;
        }
        if (isAramMode()) {
            return [
                { label: "ARAM", value: "draft" },
                { label: "History", value: "history" },
            ] as const;
        }
        return [
            { label: "Draft", value: "draft" },
            { label: "Builds", value: "builds" },
            { label: "Analysis", value: "analysis" },
            { label: "History", value: "history" },
        ] as const;
    };

    return (
        <div
            class="h-screen flex flex-col bg-[#090A0E]"
            style={{
                height: "calc(var(--vh, 1vh) * 100)",
            }}
        >
            <Dialog open={showWelcome()} onOpenChange={handleWelcomeOpenChange}>
                <WelcomeDialog onClose={() => handleWelcomeOpenChange(false)} />
            </Dialog>
            <Dialog open={showFAQ()} onOpenChange={setShowFAQ}>
                <FAQDialog
                    onOpenQuickGuide={() => {
                        setShowFAQ(false);
                        queueMicrotask(() => setShowWelcome(true));
                    }}
                />
            </Dialog>
            <Dialog open={showSettings()} onOpenChange={setShowSettings}>
                <SettingsDialog />
            </Dialog>

            {/* Single-line 48px Raycast Header */}
            <header class="h-12 shrink-0 bg-[#090A0E] border-b border-white/[0.06] px-3 flex items-center justify-between md:grid md:grid-cols-[1fr_auto_1fr] gap-2 select-none">
                <div class="flex items-center gap-2 min-w-0 justify-self-start">
                    <img
                        src={shakedownLogo}
                        alt="Shakedown"
                        class="h-6 w-6 rounded-sm object-contain shrink-0"
                    />
                    <h1 class="font-brand text-[22px] font-semibold tracking-wider leading-none text-gray-100 whitespace-nowrap">
                        SHAKEDOWN
                    </h1>
                </div>

                <div class="hidden md:flex justify-self-center">
                    <Show when={!isUnsupportedMode()}>
                        <ViewTabs
                            tabs={viewTabs()}
                            selected={currentDraftView().type}
                            onChange={(type) => setCurrentDraftView({ type })}
                        />
                    </Show>
                </div>

                <div class="flex items-center gap-1.5 sm:gap-2 min-w-0 justify-self-end">
                    <Show when={activePatchDataset()}>
                        <span
                            class="hidden lg:inline-flex items-center text-xs text-zinc-400 tabular-nums whitespace-nowrap px-1 cursor-default"
                            // @ts-ignore
                            use:tooltip={{
                                content: () => `Last updated ${timeAgo()}`,
                                placement: "bottom",
                            }}
                        >
                            Patch {formatPatch(activePatchDataset()?.version)}
                        </span>
                    </Show>

                    <AramModeBadge />
                    <LolClientStatusBadge />

                    <button
                        type="button"
                        disabled={!hasDraftEntries() || isUnsupportedMode()}
                        class="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] hover:border-white/[0.14] text-xs font-medium text-zinc-200 transition-colors disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap"
                        onClick={() => {
                            hidePopover();
                            clearLoadedEntry();
                            resetAll();
                        }}
                        // @ts-ignore
                        use:tooltip={{
                            content: () => (
                                <>Reset all picks, bans, and filters</>
                            ),
                            placement: "bottom",
                        }}
                    >
                        <Icon path={arrowPath} class="w-3.5 h-3.5 text-zinc-400" />
                        <span class="hidden sm:inline">Reset</span>
                    </button>

                    <div class="flex items-center gap-0.5">
                        <button
                            type="button"
                            aria-label="FAQ"
                            class="w-7 h-7 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#171A23] border border-transparent hover:border-white/[0.08] transition-colors"
                            onClick={() => setShowFAQ(true)}
                            // @ts-ignore
                            use:tooltip={{
                                content: () => <>FAQ &amp; Methodology</>,
                                placement: "bottom",
                            }}
                        >
                            <Icon
                                path={questionMarkCircle}
                                class="w-[18px] h-[18px]"
                            />
                        </button>
                        <button
                            type="button"
                            aria-label="Settings"
                            class="w-7 h-7 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#171A23] border border-transparent hover:border-white/[0.08] transition-colors"
                            onClick={() => setShowSettings(true)}
                            // @ts-ignore
                            use:tooltip={{
                                content: () => <>Settings</>,
                                placement: "bottom",
                            }}
                        >
                            <Icon path={cog_6Tooth} class="w-[18px] h-[18px]" />
                        </button>
                    </div>
                </div>
            </header>

            <UpdateBanner />

            {/* Portrait & narrow window (< 1180px) compact horizontal team strip (SR standard only) */}
            <Show
                when={
                    showStandardSrSidebars() &&
                    isMobileLayout() &&
                    !isHistoryTab()
                }
            >
                <MobileTeamStrip collapsed={shouldCollapseTeams()} />
            </Show>

            <main class="flex-1 min-h-0 flex overflow-hidden">
                <Show
                    when={
                        showStandardSrSidebars() &&
                        !isMobileLayout() &&
                        !isHistoryTab()
                    }
                >
                    <TeamSidebar
                        team="ally"
                        collapsed={shouldCollapseTeams()}
                    />
                </Show>
                <Show when={showArenaSidebar()}>
                    <ArenaTrioSidebar
                        previewChampionKey={buildTarget().lookupChampionKey}
                        manualMode={!isArenaChampSelectState()}
                        activeSlotIndex={
                            !isArenaChampSelectState()
                                ? arenaManualSlot()
                                : undefined
                        }
                        onSelectSlot={(idx) => setArenaManualSlot(idx)}
                        onClearSlot={(idx) => {
                            clearSlot("ally", idx);
                            setArenaManualSlot(idx);
                        }}
                        onSelectAlly={(championKey, isSelf) => {
                            if (isSelf) {
                                clearBuildLookup();
                                selectBuildAlly(championKey);
                            } else {
                                selectBuildLookup(championKey);
                            }
                            setCurrentDraftView({ type: "builds" });
                        }}
                    />
                </Show>
                <Show when={showAramSidebar()}>
                    <AramTeamSidebar
                        team="ally"
                        previewChampionKey={buildTarget().lookupChampionKey}
                        onSelectAlly={(championKey, isSelf) =>
                            isSelf
                                ? clearBuildLookup()
                                : selectBuildLookup(championKey)
                        }
                    />
                </Show>
                <Show when={showAramManualSidebars()}>
                    <AramTeamSidebar
                        team="ally"
                        showBans={showAramManualBans()}
                        previewChampionKey={buildTarget().lookupChampionKey}
                        onSelectAlly={(championKey) => {
                            selectBuildAlly(championKey);
                            clearBuildLookup();
                            setCurrentDraftView({ type: "builds" });
                        }}
                    />
                </Show>
                <Show when={showSrAllRandomSidebar()}>
                    <SrAllRandomSidebar
                        previewChampionKey={buildTarget().lookupChampionKey}
                        onSelectAlly={(championKey, isSelf) =>
                            isSelf
                                ? clearBuildLookup()
                                : selectBuildLookup(championKey)
                        }
                    />
                </Show>

                <div
                    class="bg-[#090A0E] flex-1 min-w-0 h-full overflow-auto overflow-x-hidden flex flex-col"
                    style={{
                        "scroll-behavior": "smooth",
                    }}
                >
                    <Switch>
                        <Match when={isUnsupportedMode()}>
                            <UnsupportedModeView />
                        </Match>
                        <Match when={isArenaMode()}>
                            <div
                                class={cn(
                                    "flex flex-col flex-1",
                                    !isArenaMatchActive() && isDraftTab()
                                        ? "h-full min-h-0 overflow-hidden"
                                        : "min-h-full",
                                )}
                            >
                                <Switch>
                                    <Match
                                        when={
                                            currentDraftView().type ===
                                            "history"
                                        }
                                    >
                                        <div class="h-full overflow-y-auto">
                                            <DraftHistoryView />
                                        </div>
                                    </Match>
                                    <Match
                                        when={
                                            currentDraftView().type === "builds"
                                        }
                                    >
                                        <div class="h-full overflow-y-auto overflow-x-hidden">
                                            <ArenaBuildsView embedded={false} />
                                        </div>
                                    </Match>
                                    <Match when={true}>
                                        <ArenaDraftView
                                            activeManualSlot={arenaManualSlot()}
                                            onActiveManualSlotChange={setArenaManualSlot}
                                        />
                                    </Match>
                                </Switch>
                            </div>
                        </Match>
                        <Match when={isAramMode()}>
                            <div
                                class={cn(
                                    "flex flex-col flex-1",
                                    !isAramMatchActive() &&
                                        !isHistoryTab() &&
                                        !(isAramManualPickMode() && isBuildsTab())
                                        ? "h-full min-h-0 overflow-hidden"
                                        : "min-h-full",
                                )}
                            >
                                <Switch>
                                    <Match
                                        when={
                                            currentDraftView().type ===
                                            "history"
                                        }
                                    >
                                        <div class="h-full overflow-y-auto">
                                            <DraftHistoryView />
                                        </div>
                                    </Match>
                                    <Match
                                        when={
                                            isAramMatchActive() ||
                                            (isAramManualPickMode() &&
                                                currentDraftView().type ===
                                                    "builds")
                                        }
                                    >
                                        <div class="h-full overflow-y-auto overflow-x-hidden">
                                            <BuildsView
                                                showTeamsInGame={
                                                    showTeamsInGame
                                                }
                                                onToggleShowTeams={
                                                    toggleShowTeamsInGame
                                                }
                                            />
                                        </div>
                                    </Match>
                                    <Match when={isAramManualPickMode()}>
                                        <AramManualDraftView />
                                    </Match>
                                    <Match when={true}>
                                        <AramDraftView />
                                    </Match>
                                </Switch>
                            </div>
                        </Match>
                        <Match when={isError()}>
                            <div class="flex justify-center items-center h-full text-base font-medium text-rose-400">
                                An unexpected error occurred. Please try again
                                later.
                            </div>
                        </Match>
                        <Match when={!isLoaded()}>
                            <div class="flex justify-center items-center h-full">
                                <LoadingIcon class="animate-spin h-9 w-9 text-zinc-400" />
                            </div>
                        </Match>
                        <Match when={isLoaded()}>
                            <Dialog
                                open={showAnalysisPick()}
                                onOpenChange={(open) => {
                                    if (!open) setAnalysisPick(undefined);
                                }}
                            >
                                <Show when={analysisPick()}>
                                    {(pick) => (
                                        <ChampionDraftAnalysisDialog
                                            championKey={pick().championKey}
                                            team={pick().team}
                                            openChampionDraftAnalysisModal={(
                                                team,
                                                championKey,
                                            ) =>
                                                setAnalysisPick({
                                                    team,
                                                    championKey,
                                                })
                                            }
                                        />
                                    )}
                                </Show>
                            </Dialog>
                            <div
                                class={cn(
                                    "flex flex-col flex-1",
                                    isDraftTab()
                                        ? "h-full min-h-0 overflow-hidden"
                                        : "min-h-full",
                                )}
                            >
                                <Switch>
                                    <Match
                                        when={
                                            currentDraftView().type === "draft"
                                        }
                                    >
                                        <Show
                                            when={!isSrAllRandomChampSelect()}
                                            fallback={<SrAllRandomView />}
                                        >
                                            <div class="py-3 lg:py-4 px-4 xl:px-6 flex-1 min-h-0 overflow-y-hidden flex flex-col">
                                                <div class="max-w-[1060px] mx-auto w-full flex-1 min-h-0 flex flex-col">
                                                    <div class="mb-3 min-h-[44px] flex flex-wrap items-center justify-between gap-2">
                                                        <div class="flex-1 min-w-[200px]">
                                                            <Search />
                                                        </div>
                                                        <RoleFilter />
                                                        <div class="flex flex-wrap items-center gap-2">
                                                            <TeamSelector />
                                                            <FilterMenu />
                                                        </div>
                                                    </div>
                                                    <Show
                                                        when={isBanning()}
                                                        fallback={
                                                            <DraftTable
                                                                isWelcomeOpen={showWelcome()}
                                                                onOpenSettings={() =>
                                                                    setShowSettings(
                                                                        true,
                                                                    )
                                                                }
                                                            />
                                                        }
                                                    >
                                                        <BanTable />
                                                    </Show>
                                                </div>
                                            </div>
                                        </Show>
                                    </Match>
                                    <Match
                                        when={
                                            currentDraftView().type ===
                                            "analysis"
                                        }
                                    >
                                        <div class="h-full overflow-y-auto">
                                            <AnalysisView />
                                        </div>
                                    </Match>
                                    <Match
                                        when={
                                            currentDraftView().type ===
                                            "history"
                                        }
                                    >
                                        <div class="h-full overflow-y-auto">
                                            <DraftHistoryView />
                                        </div>
                                    </Match>
                                    <Match
                                        when={
                                            currentDraftView().type === "builds"
                                        }
                                    >
                                        <div class="h-full overflow-y-auto overflow-x-hidden">
                                            <BuildsView
                                                showTeamsInGame={
                                                    showTeamsInGame
                                                }
                                                onToggleShowTeams={
                                                    toggleShowTeamsInGame
                                                }
                                            />
                                        </div>
                                    </Match>
                                </Switch>
                            </div>
                        </Match>
                    </Switch>
                </div>

                <Show
                    when={
                        showStandardSrSidebars() &&
                        !isMobileLayout() &&
                        !isHistoryTab()
                    }
                >
                    <TeamSidebar
                        team="opponent"
                        collapsed={shouldCollapseTeams()}
                    />
                </Show>
                <Show when={showAramManualSidebars()}>
                    <AramTeamSidebar
                        team="opponent"
                        showBans={showAramManualBans()}
                        previewChampionKey={buildTarget().lookupChampionKey}
                        onSelectAlly={(championKey) => {
                            selectBuildLookup(championKey);
                            setCurrentDraftView({ type: "builds" });
                        }}
                    />
                </Show>
            </main>

            <Show when={isPhoneLayout() && !isUnsupportedMode()}>
                <nav class="bg-[#101218] border-t border-white/[0.06] flex shrink-0">
                    <For each={viewTabs()}>
                        {(tab) => (
                            <button
                                type="button"
                                class="flex-1 py-2.5 text-xs font-medium text-zinc-500 transition-colors"
                                classList={{
                                    "text-gray-100! bg-[#1F2430]":
                                        currentDraftView().type === tab.value,
                                }}
                                onClick={() =>
                                    setCurrentDraftView({ type: tab.value })
                                }
                            >
                                {tab.label}
                            </button>
                        )}
                    </For>
                </nav>
            </Show>
        </div>
    );
};

export default App;
