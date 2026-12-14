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
import { ClientState, useLolClient } from "./contexts/LolClientContext";
import { FilterMenu } from "./components/draft/FilterMenu";
import { formatDistance } from "date-fns";
import { ViewTabs } from "./components/common/ViewTabs";
import { UpdateBanner } from "./components/common/UpdateBanner";
import { BuildsView } from "./components/views/builds/BuildsView";
import { useDraftView } from "./contexts/DraftViewContext";
import { useUser } from "./contexts/UserContext";
import { useDataset } from "./contexts/DatasetContext";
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
    const { dataset, dataset30Days, isLoaded, isError } = useDataset();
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
        resetAll,
        setSlotRole,
        hydrateLiveTeams,
    } = useDraft();
    const { snapshot, phase } = useLiveGame();
    const { clearLoadedEntry } = useDraftHistory();
    const { hidePopover } = useTooltip();

    const isBanning = () => selection.type === "ban";
    const isDraftTab = () => currentDraftView().type === "draft";
    const isBuildsTab = () => currentDraftView().type === "builds";
    const isHistoryTab = () => currentDraftView().type === "history";
    const isInGame = () => phase() === "in_game";
    const shouldCollapseTeams = () =>
        isBuildsTab() && isInGame() && !showTeamsInGame();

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
        const currentPhase = untrack(phase);
        const currFlow = untrack(gameflowSession);
        const sig = untrack(gameflowRoleSignature);
        const currDataset = untrack(dataset);
        const currFullDataset = untrack(dataset30Days);

        if (
            (currentPhase !== "loading" && currentPhase !== "in_game") ||
            !currFlow ||
            !sig ||
            !currDataset ||
            !currFullDataset ||
            sig === lastAppliedGameflowRoleSignature
        ) {
            return;
        }

        const plan = computeGameflowLoadingRoleSyncPlan({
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
        });

        lastAppliedGameflowRoleSignature = sig;

        if (plan.hydrateTeams) {
            clearLoadedEntry();
            hydrateLiveTeams(
                plan.hydrateTeams.ally,
                plan.hydrateTeams.opponent,
                { clearBans: true },
            );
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
        const currentPhase = phase();
        const sig = gameflowRoleSignature();
        const currDataset = dataset();
        const currFullDataset = dataset30Days();

        if (currentPhase === "not_in_game" || !sig) {
            lastAppliedGameflowRoleSignature = "";
            return;
        }

        if (!currDataset || !currFullDataset) return;
        syncGameflowRolesIfNeeded();
    });

    const livePositionSignature = createMemo(() =>
        buildLivePositionSignature(snapshot()),
    );
    let lastAppliedPositionSignature = "";

    createEffect(() => {
        const currentPhase = phase();
        const sig = livePositionSignature();
        const currDataset = dataset();
        const currFullDataset = dataset30Days();

        if (currentPhase === "not_in_game" || !sig) {
            lastAppliedPositionSignature = "";
            return;
        }

        if (
            !currDataset ||
            !currFullDataset ||
            sig === lastAppliedPositionSignature
        ) {
            return;
        }

        const currSnapshot = untrack(snapshot);
        const plan = untrack(() =>
            computeLoadingRoleSyncPlan(
                currSnapshot,
                currDataset,
                currFullDataset,
                allyTeam,
                opponentTeam,
            ),
        );

        lastAppliedPositionSignature = sig;

        if (plan.hydrateTeams) {
            clearLoadedEntry();
            hydrateLiveTeams(
                plan.hydrateTeams.ally,
                plan.hydrateTeams.opponent,
                { clearBans: true },
            );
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
    let matchEnteredInGameSeq: number | undefined;

    createEffect(() => {
        const currentPhase = phase();
        const csState = clientState();
        const flowPhase = gameflowPhase();
        const stillInChampSelect =
            csState === ClientState.InChampSelect &&
            flowPhase !== "GameStart" &&
            flowPhase !== "InProgress";

        if (currentPhase === "not_in_game") {
            if (
                autoSwitchedAnalysisMatchSeq !== undefined ||
                autoSwitchedInGameBuildsMatchSeq !== undefined ||
                matchEnteredInGameSeq !== undefined
            ) {
                matchSeq += 1;
                autoSwitchedAnalysisMatchSeq = undefined;
                autoSwitchedInGameBuildsMatchSeq = undefined;
                matchEnteredInGameSeq = undefined;
                setShowTeamsInGame(false);
            }
            return;
        }

        if (currentPhase === "in_game") {
            matchEnteredInGameSeq = matchSeq;
            autoSwitchedAnalysisMatchSeq = matchSeq;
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

    const timeAgo = () =>
        dataset()
            ? formatDistance(new Date(dataset()!.date), new Date(), {
                  addSuffix: true,
              })
            : "";

    const viewTabs = () =>
        [
            { label: "Draft", value: "draft" },
            { label: "Builds", value: "builds" },
            { label: "Analysis", value: "analysis" },
            { label: "History", value: "history" },
        ] as const;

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
                    <ViewTabs
                        tabs={viewTabs()}
                        selected={currentDraftView().type}
                        onChange={(type) => setCurrentDraftView({ type })}
                    />
                </div>

                <div class="flex items-center gap-1.5 sm:gap-2 min-w-0 justify-self-end">
                    <Show when={dataset()}>
                        <span
                            class="hidden lg:inline-flex items-center text-xs text-zinc-400 tabular-nums whitespace-nowrap px-1 cursor-default"
                            // @ts-ignore
                            use:tooltip={{
                                content: () => `Last updated ${timeAgo()}`,
                                placement: "bottom",
                            }}
                        >
                            Patch {formatPatch(dataset()?.version)}
                        </span>
                    </Show>

                    <LolClientStatusBadge />

                    <button
                        type="button"
                        disabled={!hasDraftEntries()}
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

            {/* Portrait & narrow window (< 1180px) compact horizontal team strip */}
            <Show when={isMobileLayout() && !isHistoryTab()}>
                <MobileTeamStrip collapsed={shouldCollapseTeams()} />
            </Show>

            <main class="flex-1 min-h-0 flex overflow-hidden">
                <Show when={!isMobileLayout() && !isHistoryTab()}>
                    <TeamSidebar
                        team="ally"
                        collapsed={shouldCollapseTeams()}
                    />
                </Show>

                <div
                    class="bg-[#090A0E] flex-1 min-w-0 h-full overflow-auto overflow-x-hidden flex flex-col"
                    style={{
                        "scroll-behavior": "smooth",
                    }}
                >
                    <Switch>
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
                                <ChampionDraftAnalysisDialog
                                    championKey={analysisPick()!.championKey}
                                    team={analysisPick()!.team}
                                    openChampionDraftAnalysisModal={(
                                        team,
                                        championKey,
                                    ) => setAnalysisPick({ team, championKey })}
                                />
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
                                                    fallback={<DraftTable />}
                                                >
                                                    <BanTable />
                                                </Show>
                                            </div>
                                        </div>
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

                <Show when={!isMobileLayout() && !isHistoryTab()}>
                    <TeamSidebar
                        team="opponent"
                        collapsed={shouldCollapseTeams()}
                    />
                </Show>
            </main>

            <Show when={isPhoneLayout()}>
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
