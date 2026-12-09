import { Icon } from "solid-heroicons";
import {
    Component,
    createEffect,
    createSignal,
    For,
    Match,
    Show,
    Switch,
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
import { useLolClient } from "./contexts/LolClientContext";
import { FilterMenu } from "./components/draft/FilterMenu";
import { formatDistance } from "date-fns";
import { ViewTabs } from "./components/common/ViewTabs";
import { BuildsView } from "./components/views/builds/BuildsView";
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
import { useDraftHistory } from "./contexts/DraftHistoryContext";
import { ChampionDraftAnalysisDialog } from "./components/dialogs/ChampionDraftAnalysisDialog";
import { AnalyzeHoverToggle } from "./components/draft/AnalyzeHoverToggle";
import { useMedia } from "./hooks/useMedia";
import { buttonVariants } from "./components/common/Button";
import { cn } from "./utils/style";
import { formatPatch } from "./utils/strings";
import { LanguageDropdownMenu } from "./components/LanguageMenu";
import { tooltip } from "./directives/tooltip";
import { useTooltip } from "./contexts/TooltipContext";
// eslint-disable-next-line
tooltip;

const App: Component = () => {
    const { config } = useUser();
    const { currentDraftView, setCurrentDraftView } = useDraftView();
    const { dataset, isLoaded, isError } = useDataset();
    const { analysisPick, setAnalysisPick, showAnalysisPick } =
        useDraftAnalysis();
    const { startLolClientIntegration, stopLolClientIntegration } =
        useLolClient();
    const { isDesktop, isMobileLayout } = useMedia();
    const {
        selection,
        allyTeam,
        opponentTeam,
        allBans,
        resetAll,
    } = useDraft();
    const { clearLoadedEntry } = useDraftHistory();
    const { hidePopover } = useTooltip();
    const isBanning = () => selection.type === "ban";
    const hasDraftEntries = () =>
        allyTeam.some((p) => p.championKey !== undefined) ||
        opponentTeam.some((p) => p.championKey !== undefined) ||
        allBans().size > 0;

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
                        <div class="flex flex-col min-h-full flex-1">
                            <ViewTabs
                                tabs={viewTabs()}
                                selected={currentDraftView().type}
                                onChange={(type) =>
                                    setCurrentDraftView({ type })
                                }
                                class="hidden lg:block xl:px-8"
                            />
                            <Switch>
                                <Match
                                    when={currentDraftView().type == "draft"}
                                >
                                    <div class="py-3 lg:py-5 px-4 xl:px-8 h-full overflow-y-hidden flex flex-col">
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
                                        currentDraftView().type === "analysis"
                                    }
                                >
                                    <div class="py-5 px-4 xl:px-8 h-full overflow-y-auto">
                                        <AnalysisView />
                                    </div>
                                </Match>
                                <Match
                                    when={currentDraftView().type === "history"}
                                >
                                    <div class="py-5 px-4 xl:px-8 h-full overflow-y-auto">
                                        <DraftHistoryView />
                                    </div>
                                </Match>
                                <Match
                                    when={currentDraftView().type === "builds"}
                                >
                                    <BuildsView />
                                </Match>
                            </Switch>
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
            { label: "Draft History", value: "history" },
            ...(config.enableBetaFeatures
                ? ([{ label: "Builds", value: "builds" }] as const)
                : []),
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
                <div class="flex items-center gap-4">
                    <div class="text-xs text-neutral-400 hidden md:flex flex-col text-right uppercase">
                        <span>Patch {formatPatch(dataset()?.version)}</span>
                        <span>Last updated {timeAgo()}</span>
                    </div>
                    <LolClientStatusBadge />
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
                }
            >
                <main class="h-full overflow-hidden">
                    <MainView />
                </main>
                <nav class="bg-primary border-t border-neutral-700 flex">
                    <For each={viewTabs()}>
                        {(tab) => (
                            <button
                                class="flex-1 py-3 uppercase font-semibold text-neutral-500"
                                classList={{
                                    "text-neutral-50!":
                                        currentDraftView().type === tab.value,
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
        </div>
    );
};

export default App;
