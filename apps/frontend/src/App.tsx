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
import IngameDashboardView from "./components/views/cooldowns/IngameDashboardView";
import DraftHistoryView from "./components/views/history/DraftHistoryView";
import { LolClientStatusBadge } from "./components/draft/LolClientStatusBadge";
import { LowSampleStabilizeBanner } from "./components/draft/LowSampleStabilizeBanner";
import { ClientState, useLolClient } from "./contexts/LolClientContext";
import { FilterMenu } from "./components/draft/FilterMenu";
import { formatDistance } from "date-fns";
import { ViewTabs } from "./components/common/ViewTabs";
import { ChampSelectBuildsView } from "./components/views/cooldowns/ChampSelectBuildsView";
import { useDraftView } from "./contexts/DraftViewContext";
import { useUser } from "./contexts/UserContext";
import { useDataset } from "./contexts/DatasetContext";
import { LoadingIcon } from "./components/icons/LoadingIcon";
import { Dialog } from "./components/common/Dialog";
import SettingsDialog from "./components/dialogs/SettingsDialog";
import { FAQDialog } from "./components/dialogs/FAQDialog";
import shakedownLogo from "./assets/shakedown-logo.png";
import { useDraftAnalysis } from "./contexts/DraftAnalysisContext";
import { useDraft } from "./contexts/DraftContext";
import { useLiveGame } from "./contexts/LiveGameContext";
import { useDraftHistory } from "./contexts/DraftHistoryContext";
import { ChampionDraftAnalysisDialog } from "./components/dialogs/ChampionDraftAnalysisDialog";
import { AnalyzeHoverToggle } from "./components/draft/AnalyzeHoverToggle";
import { useMedia } from "./hooks/useMedia";
import { buttonVariants } from "./components/common/Button";
import { cn } from "./utils/style";
import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "./utils/stabilize";
import { formatPatch } from "./utils/strings";
import {
    buildLivePositionSignature,
    computeLoadingRoleSyncPlan,
} from "./utils/loadingRoleSync";
import { LanguageDropdownMenu } from "./components/LanguageMenu";
import { tooltip } from "./directives/tooltip";
import { useTooltip } from "./contexts/TooltipContext";
// eslint-disable-next-line
tooltip;

const App: Component = () => {
    const { config, setConfig } = useUser();
    const { currentDraftView, setCurrentDraftView } = useDraftView();
    const { dataset, dataset30Days, isLoaded, isError } = useDataset();
    const { analysisPick, setAnalysisPick, showAnalysisPick } =
        useDraftAnalysis();
    const {
        clientState,
        champSelectSession,
        localPlayerLocked,
        allAlliesLocked,
        startLolClientIntegration,
        stopLolClientIntegration,
    } = useLolClient();
    const { isDesktop, isMobileLayout } = useMedia();
    const {
        selection,
        allyTeam,
        opponentTeam,
        allBans,
        resetAll,
        setSlotRole,
        hydrateLiveTeams,
    } = useDraft();
    const { snapshot, phase, inGameView, setInGameView } = useLiveGame();
    const { clearLoadedEntry } = useDraftHistory();
    const { hidePopover } = useTooltip();
    const isBanning = () => selection.type === "ban";
    const isInGame = () => phase() === "in_game";
    const isDraftTab = () => !isInGame() && currentDraftView().type === "draft";
    const isFullWidthCooldowns = () =>
        isInGame() && inGameView() === "cooldowns";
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
    let matchEnteredInGameSeq: number | undefined;

    createEffect(() => {
        const currentPhase = phase();
        const csState = clientState();

        if (currentPhase === "not_in_game") {
            if (
                autoSwitchedAnalysisMatchSeq !== undefined ||
                matchEnteredInGameSeq !== undefined
            ) {
                matchSeq += 1;
                autoSwitchedAnalysisMatchSeq = undefined;
                matchEnteredInGameSeq = undefined;
            }
            return;
        }

        if (currentPhase === "in_game") {
            matchEnteredInGameSeq = matchSeq;
            autoSwitchedAnalysisMatchSeq = matchSeq;
            return;
        }

        if (
            currentPhase === "loading" &&
            csState !== ClientState.InChampSelect &&
            matchEnteredInGameSeq !== matchSeq &&
            autoSwitchedAnalysisMatchSeq !== matchSeq
        ) {
            autoSwitchedAnalysisMatchSeq = matchSeq;
            const viewType = untrack(() => currentDraftView().type);
            if (viewType === "draft" || viewType === "builds") {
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

    const timeAgo = () =>
        dataset()
            ? formatDistance(new Date(dataset()!.date), new Date(), {
                  addSuffix: true,
              })
            : "";

    const inGameTabs = [
        { label: "Ingame", value: "cooldowns" },
        { label: "Draft Analysis", value: "analysis" },
    ] as const;

    const MainView = () => {
        return (
            <div
                class="bg-[#101010] flex-1 overflow-auto overflow-x-hidden h-full flex flex-col"
                style={{
                    "scroll-behavior": "smooth",
                }}
            >
                <Switch>
                    <Match when={isError()}>
                        <div class="flex justify-center items-center h-full text-2xl text-red-500">
                            An unexpected error occurred. Please try again
                            later.
                        </div>
                    </Match>
                    <Match when={!isLoaded()}>
                        <div class="flex justify-center items-center h-full text-2xl">
                            <LoadingIcon class="animate-spin h-10 w-10" />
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
                                isFullWidthCooldowns() || isDraftTab()
                                    ? "h-full min-h-0 overflow-hidden"
                                    : "min-h-full",
                            )}
                        >
                            <Show
                                when={isInGame()}
                                fallback={
                                    <>
                                        <ViewTabs
                                            tabs={viewTabs()}
                                            selected={currentDraftView().type}
                                            onChange={(type) =>
                                                setCurrentDraftView({ type })
                                            }
                                            class="hidden lg:block xl:px-8"
                                        />
                                        <Show
                                            when={
                                                currentDraftView().type !==
                                                "history"
                                            }
                                        >
                                            <LowSampleStabilizeBanner />
                                        </Show>
                                        <Switch>
                                            <Match
                                                when={
                                                    currentDraftView().type ==
                                                    "draft"
                                                }
                                            >
                                                <div class="py-3 lg:py-5 px-4 xl:px-8 flex-1 min-h-0 overflow-y-hidden flex flex-col">
                                                    <MobileTeamStrip />
                                                    <div class="mb-4 flex gap-4">
                                                        <Search />
                                                        <div class="hidden lg:flex">
                                                            <TeamSelector />
                                                        </div>
                                                        <RoleFilter class="hidden lg:inline-flex" />
                                                        <div class="hidden lg:inline-flex gap-3">
                                                            <FilterMenu />
                                                            <Show when={isDesktop}>
                                                                <AnalyzeHoverToggle />
                                                            </Show>
                                                        </div>
                                                    </div>
                                                    <div class="flex justify-end mb-4 gap-4 lg:hidden">
                                                        <RoleFilter class="w-full" />
                                                        <FilterMenu />
                                                        <AnalyzeHoverToggle />
                                                    </div>
                                                    <Show
                                                        when={isBanning()}
                                                        fallback={<DraftTable />}
                                                    >
                                                        <BanTable />
                                                    </Show>
                                                </div>
                                            </Match>
                                            <Match
                                                when={
                                                    currentDraftView().type ===
                                                    "analysis"
                                                }
                                            >
                                                <div class="py-5 px-4 xl:px-8 h-full overflow-y-auto">
                                                    <AnalysisView />
                                                </div>
                                            </Match>
                                            <Match
                                                when={
                                                    currentDraftView().type ===
                                                    "history"
                                                }
                                            >
                                                <div class="py-5 px-4 xl:px-8 h-full overflow-y-auto">
                                                    <DraftHistoryView />
                                                </div>
                                            </Match>
                                            <Match
                                                when={
                                                    currentDraftView().type ===
                                                    "builds"
                                                }
                                            >
                                                <div class="py-4 px-4 xl:px-6 h-full overflow-y-auto overflow-x-hidden">
                                                    <ChampSelectBuildsView />
                                                </div>
                                            </Match>
                                        </Switch>
                                    </>
                                }
                            >
                                <ViewTabs
                                    tabs={inGameTabs}
                                    selected={inGameView()}
                                    onChange={(view) => setInGameView(view)}
                                    class="xl:px-6 shrink-0"
                                />
                                <Switch>
                                    <Match when={inGameView() === "cooldowns"}>
                                        <div class="flex-1 min-h-0 flex flex-col overflow-hidden">
                                            <IngameDashboardView />
                                        </div>
                                    </Match>
                                    <Match when={inGameView() === "analysis"}>
                                        <LowSampleStabilizeBanner />
                                        <div class="py-5 px-4 xl:px-8 h-full overflow-y-auto">
                                            <AnalysisView />
                                        </div>
                                    </Match>
                                </Switch>
                            </Show>
                        </div>
                    </Match>
                </Switch>
            </div>
        );
    };

    const viewTabs = () =>
        [
            { label: "Draft", value: "draft" },
            { label: "Draft Analysis", value: "analysis" },
            { label: "Builds", value: "builds" },
            { label: "Draft History", value: "history" },
        ] as const;

    return (
        <div
            class="h-screen flex flex-col"
            style={{
                height: "calc(var(--vh, 1vh) * 100)",
            }}
        >
            <Dialog open={showFAQ()} onOpenChange={setShowFAQ}>
                <FAQDialog />
            </Dialog>
            <header class="bg-primary px-1 py-0 border-b border-neutral-700 flex justify-between">
                <div class="flex items-center gap-2 ml-1 my-1">
                    <img
                        src={shakedownLogo}
                        alt="Shakedown"
                        class="h-9 sm:h-11 w-auto select-none"
                    />
                    <h1 class="text-4xl sm:text-5xl mr-2 font-semibold tracking-wide leading-none">
                        SHAKEDOWN
                    </h1>
                </div>
                <div class="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
                    <div class="text-xs text-neutral-400 hidden md:flex flex-col text-right uppercase">
                        <span>Patch {formatPatch(dataset()?.version)}</span>
                        <span>Last updated {timeAgo()}</span>
                    </div>
                    <LolClientStatusBadge />
                    <button
                        type="button"
                        aria-pressed={config.blend30DaysBase}
                        onClick={() =>
                            setConfig({
                                blend30DaysBase: !config.blend30DaysBase,
                            })
                        }
                        class={cn(
                            "px-2.5 py-1 rounded-full text-xs font-semibold uppercase tracking-wide border inline-flex items-center gap-1.5 transition shrink-0",
                            config.blend30DaysBase
                                ? "bg-amber-500/15 border-amber-400/50 text-amber-200 hover:bg-amber-500/20"
                                : "bg-neutral-900 border-white/15 text-neutral-400 hover:text-neutral-200 hover:border-white/25",
                        )}
                        // @ts-ignore
                        use:tooltip={{
                            content: () => (
                                <div class="max-w-xs text-xs font-body text-neutral-200 leading-snug">
                                    <Show
                                        when={config.blend30DaysBase}
                                        fallback={
                                            <>
                                                <strong>Current Patch Only</strong>{" "}
                                                &mdash; draft stats, builds
                                                &amp; runes strictly use the
                                                current patch (no 30D
                                                fallback).
                                            </>
                                        }
                                    >
                                        Applies sample-weighted 30-day
                                        stabilization to draft winrates and
                                        falls back to 30D builds/runes when
                                        current-patch games are{" "}
                                        <strong>
                                            &lt;{" "}
                                            {LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString()}
                                        </strong>
                                        . Affected stats show a{" "}
                                        <strong>30D</strong> badge.
                                    </Show>
                                </div>
                            ),
                        }}
                    >
                        <span
                            class={cn(
                                "w-1.5 h-1.5 rounded-full shrink-0",
                                config.blend30DaysBase
                                    ? "bg-amber-400"
                                    : "bg-neutral-500",
                            )}
                        />
                        <span>30D Stabilize</span>
                    </button>
                    <button
                        type="button"
                        disabled={!hasDraftEntries()}
                        class={cn(
                            buttonVariants({ variant: "secondary" }),
                            "px-2.5 py-1.5 text-sm uppercase tracking-wide inline-flex items-center gap-1.5 my-1.5 disabled:opacity-40 disabled:pointer-events-none",
                        )}
                        onClick={() => {
                            hidePopover();
                            clearLoadedEntry();
                            resetAll();
                        }}
                        // @ts-ignore
                        use:tooltip={{
                            content: (
                                <>Reset all picks, bans, and filters</>
                            ),
                        }}
                    >
                        <Icon path={arrowPath} class="w-4 h-4" />
                        <span class="hidden sm:inline">Reset Draft</span>
                    </button>
                    <div class="flex gap-1 items-center">
                        <LanguageDropdownMenu />
                        <button
                            type="button"
                            aria-label="FAQ"
                            class={cn(
                                buttonVariants({
                                    variant: "transparent",
                                }),
                                "px-1 py-2",
                            )}
                            onClick={() => setShowFAQ(true)}
                            // @ts-ignore
                            use:tooltip={{
                                content: <>FAQ &amp; Methodology</>,
                            }}
                        >
                            <Icon path={questionMarkCircle} class="w-7" />
                        </button>
                        <Dialog
                            open={showSettings()}
                            onOpenChange={setShowSettings}
                        >
                            <SettingsDialog />
                        </Dialog>
                        <button
                            type="button"
                            aria-label="Settings"
                            class={cn(
                                buttonVariants({
                                    variant: "transparent",
                                }),
                                "px-1 py-2",
                            )}
                            onClick={() => setShowSettings(true)}
                            // @ts-ignore
                            use:tooltip={{
                                content: <>Settings</>,
                            }}
                        >
                            <Icon path={cog_6Tooth} class="w-7" />
                        </button>
                    </div>
                </div>
            </header>
            <Show
                when={isMobileLayout()}
                fallback={
                    <Show
                        when={!isFullWidthCooldowns()}
                        fallback={
                            <main class="flex-1 min-h-0 h-full overflow-hidden flex flex-col">
                                <MainView />
                            </main>
                        }
                    >
                        <main
                            class="h-full grid overflow-hidden"
                            style={{
                                "grid-template-columns": "1fr 4fr 1fr",
                                "grid-template-rows": "100%",
                            }}
                        >
                            <TeamSidebar team="ally" />

                            <MainView />

                            <TeamSidebar team="opponent" />
                        </main>
                    </Show>
                }
            >
                <main class="h-full overflow-hidden flex flex-col">
                    <MainView />
                </main>
                <Show when={!isInGame()}>
                    <nav class="bg-primary border-t border-neutral-700 flex">
                        <For each={viewTabs()}>
                            {(tab) => (
                                <button
                                    class="flex-1 py-3 uppercase font-semibold text-neutral-500"
                                    classList={{
                                        "text-neutral-50!":
                                            currentDraftView().type ===
                                            tab.value,
                                    }}
                                    onClick={() =>
                                        setCurrentDraftView({ type: tab.value })
                                    }
                                >
                                    {tab.value === "analysis"
                                        ? "Analysis"
                                        : tab.value === "history"
                                          ? "History"
                                          : tab.label}
                                </button>
                            )}
                        </For>
                    </nav>
                </Show>
            </Show>
        </div>
    );
};

export default App;
