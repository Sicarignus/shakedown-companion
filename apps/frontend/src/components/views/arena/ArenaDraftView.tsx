import {
    Component,
    For,
    Show,
    createEffect,
    createMemo,
    createSignal,
    on,
    onCleanup,
    onMount,
} from "solid-js";
import { Icon } from "solid-heroicons";
import {
    arrowRight,
    lockClosed,
    magnifyingGlass,
    xMark,
} from "solid-heroicons/solid-mini";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useDraftView } from "../../../contexts/DraftViewContext";
import { useGameMode } from "../../../contexts/GameModeContext";
import { ClientState, useLolClient } from "../../../contexts/LolClientContext";
import { useUser } from "../../../contexts/UserContext";
import { tooltip } from "../../../directives/tooltip";
import {
    type ArenaTierListEntry,
    estimateArenaTrioWinrate,
    extractArenaTeammateKeysForSlot,
    filterAndOrderArenaSuggestions,
    getArenaSynergyDeltaClass,
    listSortedArenaChampions,
} from "../../../utils/arena";
import { championMatchesSearch } from "../../../utils/search";
import { cn } from "../../../utils/style";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { LoadingIcon } from "../../icons/LoadingIcon";
// eslint-disable-next-line
tooltip;

type ArenaSortMode = "best" | "winrate" | "synergy";

const SORT_TOOLTIPS: Record<ArenaSortMode, string> = {
    best: "Overall trio recommendation — combines the champion's base Top-3 win rate with its synergy bonus alongside your teammates.",
    synergy:
        "Pure duo/trio synergy bonus (+Δ) with your teammates, regardless of the champion's standalone win rate.",
    winrate:
        "Standalone Top-3 finish rate (1st–3rd out of 6 teams) across all Arena matches, ignoring teammate synergy.",
};

const SYNERGY_SORT_BUTTONS: ReadonlyArray<{
    value: ArenaSortMode;
    label: string;
    tooltip: string;
}> = [
    { value: "best", label: "Best Pick", tooltip: SORT_TOOLTIPS.best },
    { value: "synergy", label: "Synergy", tooltip: SORT_TOOLTIPS.synergy },
    { value: "winrate", label: "Top-3 WR", tooltip: SORT_TOOLTIPS.winrate },
];

type Props = {
    activeManualSlot?: number;
    onActiveManualSlotChange?: (index: number) => void;
};

function formatPct(value: number) {
    return `${(value * 100).toFixed(1)}%`;
}

function formatCompactGames(games: number) {
    if (games >= 1000) return `${(games / 1000).toFixed(1)}k`;
    return String(Math.max(0, Math.round(games)));
}

function formatSignedDeltaPct(delta: number) {
    const pct = delta * 100;
    if (Math.abs(pct) < 0.05) return "±0.0%";
    return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function getWrClass(winrate: number) {
    if (winrate >= 0.58) return "text-emerald-400";
    if (winrate >= 0.53) return "text-blue-400";
    if (winrate < 0.48) return "text-rose-400";
    return "text-zinc-200";
}

function getTierBadgeClasses(tier: string | undefined) {
    const upper = tier?.toUpperCase();
    if (upper === "S+" || upper === "OP" || upper === "S") {
        return "bg-emerald-500/15 border-emerald-400/35 text-emerald-300";
    }
    if (upper === "A+" || upper === "A" || upper === "S-") {
        return "bg-violet-500/15 border-violet-400/35 text-violet-200";
    }
    return "bg-[#171A23] border-white/[0.08] text-zinc-400";
}

const ARENA_GRID_NO_SYN =
    "grid-cols-[28px_minmax(140px,1fr)_76px_72px] sm:grid-cols-[28px_minmax(160px,1fr)_82px_66px_62px_72px] md:grid-cols-[28px_minmax(170px,1fr)_82px_66px_62px_76px_72px]";
const ARENA_GRID_WITH_SYN =
    "grid-cols-[28px_minmax(140px,1fr)_64px_76px_72px] sm:grid-cols-[28px_minmax(160px,1fr)_68px_82px_66px_62px_72px] md:grid-cols-[28px_minmax(170px,1fr)_68px_82px_66px_62px_76px_72px]";

/**
 * Full-width Arena Draft selection table mirroring SR's DraftView:
 * - Left sidebar (`ArenaTrioSidebar`) is rendered in `App.tsx`.
 * - No embedded build panel during Champ Select / manual drafting.
 * - Clicking a champion fills the active manual trio slot (outside a lobby)
 *   or opens its build in the `Builds` tab (in Champ Select).
 * - Each row also provides a quick `Build` jump button straight to the `Builds` tab.
 */
export const ArenaDraftView: Component<Props> = (props) => {
    const {
        arenaDataset,
        arenaDataset30Days,
        arenaItemBuilds,
        isArenaLoading,
        isArenaError,
        retryArenaDatasets,
    } = useDataset();
    const {
        allyTeam,
        allBans,
        ownedChampions,
        autoSelfChampionKey,
        pickChampion,
        selectBuildAlly,
        selectBuildLookup,
        clearBuildLookup,
    } = useDraft();
    const { setCurrentDraftView } = useDraftView();
    const { effectiveMode } = useGameMode();
    const { clientState, gameflowPhase, localPlayerSlotIndex } = useLolClient();
    const { config } = useUser();

    const [searchQuery, setSearchQuery] = createSignal("");
    const [sortMode, setSortMode] = createSignal<ArenaSortMode>("winrate");
    const [localManualSlot, setLocalManualSlot] = createSignal(0);
    let searchInputEl: HTMLInputElement | undefined;

    const activeManualSlot = () =>
        Math.min(2, Math.max(0, props.activeManualSlot ?? localManualSlot()));

    const setActiveManualSlot = (index: number) => {
        const clamped = Math.min(2, Math.max(0, index));
        if (props.onActiveManualSlotChange) {
            props.onActiveManualSlotChange(clamped);
        } else {
            setLocalManualSlot(clamped);
        }
    };

    onMount(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (
                (e.ctrlKey && (e.key === "f" || e.key === "k")) ||
                (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey)
            ) {
                const target = e.target as HTMLElement | null;
                if (
                    target &&
                    e.key === "/" &&
                    (target.tagName === "INPUT" ||
                        target.tagName === "TEXTAREA" ||
                        target.isContentEditable)
                ) {
                    return;
                }
                e.preventDefault();
                searchInputEl?.focus();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        onCleanup(() => window.removeEventListener("keydown", onKeyDown));
    });

    const isLobby = createMemo(
        () =>
            !config.disableLeagueClientIntegration &&
            (clientState() === ClientState.InChampSelect ||
                gameflowPhase() === "ChampSelect"),
    );

    const selfSlotIndex = createMemo(() => {
        if (isLobby()) {
            return localPlayerSlotIndex();
        }
        return activeManualSlot();
    });

    const localSlot = createMemo(() => {
        const idx = isLobby() ? localPlayerSlotIndex() : 0;
        if (idx >= 0 && idx < 3) return allyTeam[idx];
        return undefined;
    });

    const selfChampionKey = createMemo(() => {
        if (isLobby()) {
            const slot = localSlot();
            if (slot?.isBravery) return undefined;
            if (slot?.championKey) return slot.championKey;
            return autoSelfChampionKey();
        }
        return allyTeam[activeManualSlot()]?.championKey;
    });

    // Reactively derive all regular champions currently picked or hovered on OTHER trio slots (index !== active/local slot).
    const activeTeammateKeys = createMemo<string[]>(() =>
        extractArenaTeammateKeysForSlot({
            slots: allyTeam.slice(0, 3),
            activeSlotIndex: isLobby()
                ? localPlayerSlotIndex()
                : activeManualSlot(),
            fallbackSelfKey: isLobby() ? selfChampionKey() : undefined,
        }),
    );

    const hasSynergyContext = () => activeTeammateKeys().length > 0;

    // Auto-switch to Best Pick when mates appear (0 -> 1+) and back to Top-3 WR when cleared (1+ -> 0).
    createEffect(
        on(hasSynergyContext, (hasMates, prevHasMates) => {
            if (!hasMates) {
                setSortMode("winrate");
            } else if (!prevHasMates) {
                setSortMode("best");
            }
        }),
    );

    const allSorted = createMemo(() =>
        listSortedArenaChampions(
            arenaDataset(),
            arenaDataset30Days(),
            activeTeammateKeys(),
        ),
    );

    const displayedChampions = createMemo(() => {
        const query = searchQuery().trim();
        const filteredBySearch = query
            ? allSorted().filter((c) =>
                  championMatchesSearch({ name: c.name, id: c.id }, query),
              )
            : [...allSorted()];

        const mode = sortMode();
        const useSynergy = hasSynergyContext();

        filteredBySearch.sort((a, b) => {
            if (mode === "synergy" && useSynergy) {
                const aHas = a.synergyDelta !== null;
                const bHas = b.synergyDelta !== null;
                if (aHas && !bHas) return -1;
                if (!aHas && bHas) return 1;
                if (
                    aHas &&
                    bHas &&
                    Math.abs(b.synergyDelta! - a.synergyDelta!) > 1e-6
                ) {
                    return b.synergyDelta! - a.synergyDelta!;
                }
                if (Math.abs(b.synergyScore - a.synergyScore) > 1e-6) {
                    return b.synergyScore - a.synergyScore;
                }
                return a.name.localeCompare(b.name);
            }
            if (mode === "winrate") {
                if (Math.abs(b.winrate - a.winrate) > 1e-6) {
                    return b.winrate - a.winrate;
                }
                if (Math.abs(b.firstPlaceRate - a.firstPlaceRate) > 1e-6) {
                    return b.firstPlaceRate - a.firstPlaceRate;
                }
                return a.name.localeCompare(b.name);
            }
            const scoreA = useSynergy ? a.synergyScore : a.winrate;
            const scoreB = useSynergy ? b.synergyScore : b.winrate;
            if (Math.abs(scoreB - scoreA) > 1e-6) {
                return scoreB - scoreA;
            }
            if (Math.abs(b.firstPlaceRate - a.firstPlaceRate) > 1e-6) {
                return b.firstPlaceRate - a.firstPlaceRate;
            }
            return a.name.localeCompare(b.name);
        });

        const excludedTeammates = hasSynergyContext()
            ? new Set(activeTeammateKeys())
            : undefined;

        return filterAndOrderArenaSuggestions({
            entries: filteredBySearch,
            bannedKeys: isLobby() ? allBans() : undefined,
            excludedChampionKeys: excludedTeammates,
            ownedChampions: ownedChampions(),
            unownedPlacement: config.unownedPlacement,
        });
    });

    const hasAnyArenaData = () =>
        Object.keys(arenaDataset()?.championData ?? {}).length > 0 ||
        Object.keys(arenaDataset30Days()?.championData ?? {}).length > 0 ||
        Boolean(arenaItemBuilds());

    const buildSynergyTooltipContent = (
        champ: ArenaTierListEntry & { isUnowned: boolean },
    ) => {
        const mates = activeTeammateKeys();
        const showUnowned = champ.isUnowned;
        const hasPairs = champ.pairDetails.length > 0;
        if (!showUnowned && !hasPairs) {
            return undefined;
        }
        const trioEst =
            mates.length >= 2 && hasPairs
                ? estimateArenaTrioWinrate(
                      [champ.championKey, ...mates],
                      arenaDataset(),
                      arenaDataset30Days(),
                  )
                : undefined;
        return (
            <div class="space-y-1 text-xs leading-snug max-w-[260px]">
                <Show when={showUnowned}>
                    <div class="text-zinc-400 font-medium">Not owned</div>
                </Show>
                <Show when={hasPairs}>
                    <For each={champ.pairDetails}>
                        {(d) => (
                            <div class="flex items-center justify-between gap-3 tabular-nums">
                                <span class="text-zinc-200 truncate">
                                    With {d.teammateName}:{" "}
                                    {formatPct(d.pairWinrate)} Top-3
                                </span>
                                <span
                                    class={cn(
                                        "font-semibold shrink-0",
                                        getArenaSynergyDeltaClass(d.delta),
                                    )}
                                >
                                    {formatSignedDeltaPct(d.delta)}
                                </span>
                            </div>
                        )}
                    </For>
                    <div class="text-[11px] text-zinc-400 tabular-nums pt-0.5 border-t border-white/[0.08]">
                        <For each={champ.pairDetails}>
                            {(d, i) => (
                                <>
                                    <Show when={i() > 0}>{" · "}</Show>
                                    <span>
                                        {d.teammateName}:{" "}
                                        {formatCompactGames(d.games)} games
                                    </span>
                                </>
                            )}
                        </For>
                    </div>
                </Show>
                <Show when={trioEst}>
                    {(est) => (
                        <div class="text-[11px] text-violet-200 font-medium tabular-nums pt-0.5 border-t border-white/[0.08]">
                            Est. Trio Top-3 WR:{" "}
                            {formatPct(est().estimatedWinrate)}
                        </div>
                    )}
                </Show>
            </div>
        );
    };

    const openBuildsForChampion = (championKey: string) => {
        if (effectiveMode() !== "arena") return;
        const isInAllyTrio = allyTeam
            .slice(0, 3)
            .some((slot) => slot.championKey === championKey);
        if (isInAllyTrio) {
            selectBuildAlly(championKey);
            clearBuildLookup();
        } else {
            selectBuildLookup(championKey);
        }
        setCurrentDraftView({ type: "builds" });
    };

    const handleRowClick = (championKey: string) => {
        if (isLobby()) {
            openBuildsForChampion(championKey);
            return;
        }
        const slot = activeManualSlot();
        pickChampion("ally", slot, championKey, undefined, {
            updateSelection: false,
            resetFilters: false,
            updateView: false,
        });
        // Advance cleanly to the next empty trio slot (0 -> 1 -> 2), matching SR draft flow.
        const nextEmpty = [0, 1, 2].find(
            (idx) => idx !== slot && allyTeam[idx]?.championKey === undefined,
        );
        if (nextEmpty !== undefined) {
            setActiveManualSlot(nextEmpty);
        }
    };

    const manualSlotLabel = () => `Pick ${activeManualSlot() + 1}`;

    return (
        <Show
            when={hasAnyArenaData()}
            fallback={
                <div class="flex-1 min-h-full flex items-center justify-center p-6">
                    <Show
                        when={isArenaLoading()}
                        fallback={
                            <div class="bg-[#101218] border border-white/[0.06] rounded-xl px-6 py-10 text-center max-w-lg w-full space-y-3">
                                <div>
                                    <div class="text-sm font-semibold text-zinc-200">
                                        Arena Dataset Unavailable
                                    </div>
                                    <p class="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                                        {isArenaError()
                                            ? "Could not load Arena dataset files right now. Summoner's Rift and ARAM remain unaffected."
                                            : "Arena statistics have not loaded yet."}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => retryArenaDatasets()}
                                    class="px-3.5 py-1.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.11] text-xs font-medium text-zinc-100 transition-colors cursor-pointer"
                                >
                                    Retry
                                </button>
                            </div>
                        }
                    >
                        <div class="flex flex-col items-center gap-3 text-zinc-400">
                            <LoadingIcon class="animate-spin h-8 w-8 text-violet-400" />
                            <span class="text-xs font-medium">
                                Loading Arena data…
                            </span>
                        </div>
                    </Show>
                </div>
            }
        >
            <div class="py-3 lg:py-4 px-4 xl:px-6 flex-1 min-h-0 h-full overflow-hidden flex flex-col">
                <div class="max-w-[1060px] mx-auto w-full flex-1 min-h-0 flex flex-col">
                    {/* Top toolbar mirroring SR DraftView */}
                    <div class="mb-3 min-h-[40px] flex flex-wrap items-center justify-between gap-2 shrink-0">
                        <div class="flex-1 min-w-[200px] max-w-md flex items-center gap-2 h-9 rounded-lg bg-[#101218] border border-white/[0.1] focus-within:border-violet-400/50 px-3 transition-colors">
                            <Icon
                                path={magnifyingGlass}
                                class="w-4 h-4 text-zinc-400 shrink-0"
                            />
                            <input
                                ref={searchInputEl}
                                type="text"
                                value={searchQuery()}
                                placeholder="Search Arena champion…"
                                onInput={(e) =>
                                    setSearchQuery(e.currentTarget.value)
                                }
                                class="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none flex-1 min-w-0"
                            />
                            <span class="text-[11px] text-zinc-500 tabular-nums shrink-0">
                                {displayedChampions().length}
                            </span>
                            <Show when={searchQuery().length > 0}>
                                <button
                                    type="button"
                                    aria-label="Clear champion search"
                                    onClick={() => setSearchQuery("")}
                                    class="p-0.5 rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
                                >
                                    <Icon path={xMark} class="w-3.5 h-3.5" />
                                </button>
                            </Show>
                        </div>

                        <div class="flex flex-wrap items-center gap-2 shrink-0">
                            <Show when={!isLobby()}>
                                <span class="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-md bg-[#1E152B] border border-violet-400/30 text-[11px] font-medium text-violet-200 whitespace-nowrap">
                                    <span class="w-1.5 h-1.5 rounded-full bg-violet-400 shrink-0" />
                                    {manualSlotLabel()}
                                </span>
                            </Show>

                            <Show
                                when={hasSynergyContext()}
                                fallback={
                                    <span
                                        data-tooltip-delay="100"
                                        class="h-7 inline-flex items-center px-2.5 rounded-md bg-[#171A23] border border-white/[0.08] text-[11px] font-medium text-zinc-200 whitespace-nowrap cursor-default"
                                        // @ts-ignore
                                        use:tooltip={{
                                            placement: "top",
                                            content: SORT_TOOLTIPS.winrate,
                                        }}
                                    >
                                        Top-3 WR
                                    </span>
                                }
                            >
                                <div class="h-8 inline-flex items-center p-0.5 rounded-md bg-[#0C0E14] border border-white/[0.06] gap-0.5">
                                    <For each={SYNERGY_SORT_BUTTONS}>
                                        {(btn) => (
                                            <button
                                                type="button"
                                                data-tooltip-delay="100"
                                                onClick={() =>
                                                    setSortMode(btn.value)
                                                }
                                                class={cn(
                                                    "h-[26px] px-3 rounded-[4px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                                                    sortMode() === btn.value
                                                        ? "bg-[#1F2430] text-zinc-100"
                                                        : "text-zinc-500 hover:text-zinc-300",
                                                )}
                                                // @ts-ignore
                                                use:tooltip={{
                                                    placement: "top",
                                                    content: btn.tooltip,
                                                }}
                                            >
                                                {btn.label}
                                            </button>
                                        )}
                                    </For>
                                </div>
                            </Show>
                        </div>
                    </div>

                    {/* Full-width Obsidian Draft Table */}
                    <div class="flex-1 min-h-0 rounded-xl bg-[#101218] border border-white/[0.06] overflow-y-auto overflow-x-auto [overflow-anchor:none]">
                        {/* Sticky Table Header (inside scroll container for exact gutter alignment) */}
                        <div
                            role="row"
                            class={cn(
                                "sticky top-0 z-10 h-9 px-3.5 border-b border-white/[0.06] bg-[#0C0E14] grid items-center gap-3 text-xs font-medium text-zinc-400 select-none",
                                hasSynergyContext()
                                    ? ARENA_GRID_WITH_SYN
                                    : ARENA_GRID_NO_SYN,
                            )}
                        >
                            <span class="text-right">#</span>
                            <span class="text-left min-w-0">Champion</span>
                            <Show when={hasSynergyContext()}>
                                <span class="text-right whitespace-nowrap">
                                    Syn Δ
                                </span>
                            </Show>
                            <span class="text-right whitespace-nowrap">
                                Top-3 WR
                            </span>
                            <span class="hidden sm:block text-right whitespace-nowrap">
                                1st %
                            </span>
                            <span class="hidden sm:block text-right whitespace-nowrap">
                                Avg
                            </span>
                            <span class="hidden md:block text-right whitespace-nowrap">
                                Pickrate
                            </span>
                            <span class="text-center whitespace-nowrap">
                                Build
                            </span>
                        </div>

                        <div class="divide-y divide-white/[0.04]">
                            <Show
                                when={displayedChampions().length > 0}
                                fallback={
                                    <div class="py-12 px-4 text-center space-y-2">
                                        <p class="text-xs text-zinc-400">
                                            No champions match the current
                                            filters.
                                        </p>
                                        <Show
                                            when={searchQuery().trim().length > 0}
                                        >
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setSearchQuery("")
                                                }
                                                class="px-3 py-1.5 rounded-md bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs text-zinc-200 cursor-pointer"
                                            >
                                                Clear Search
                                            </button>
                                        </Show>
                                    </div>
                                }
                            >
                                <For each={displayedChampions()}>
                                    {(champ, idx) => {
                                        const isCurrentSelf = () =>
                                            selfSlotIndex() >= 0 &&
                                            allyTeam[selfSlotIndex()]
                                                ?.championKey ===
                                                champ.championKey;
                                        return (
                                            <div
                                                role="row"
                                                tabindex={0}
                                                onClick={() =>
                                                    handleRowClick(
                                                        champ.championKey,
                                                    )
                                                }
                                                onKeyDown={(e) => {
                                                    if (
                                                        e.key === "Enter" ||
                                                        e.key === " "
                                                    ) {
                                                        e.preventDefault();
                                                        handleRowClick(
                                                            champ.championKey,
                                                        );
                                                    }
                                                }}
                                                class={cn(
                                                    "px-3.5 py-2 grid items-center gap-3 transition-colors group cursor-pointer outline-none focus-visible:bg-[#171A23]",
                                                    hasSynergyContext()
                                                        ? ARENA_GRID_WITH_SYN
                                                        : ARENA_GRID_NO_SYN,
                                                    isCurrentSelf()
                                                        ? "bg-[#1E152B] shadow-[inset_3px_0_0_rgba(167,139,250,0.85)]"
                                                        : "hover:bg-[#171A23]",
                                                    champ.isUnowned &&
                                                        "opacity-50",
                                                )}
                                                // @ts-ignore
                                                use:tooltip={{
                                                    placement: "top",
                                                    content: () =>
                                                        buildSynergyTooltipContent(
                                                            champ,
                                                        ),
                                                }}
                                            >
                                                <span class="text-xs text-zinc-500 tabular-nums text-right">
                                                    {idx() + 1}
                                                </span>

                                                <div class="flex items-center gap-2.5 min-w-0">
                                                    <div class="relative shrink-0">
                                                        <ChampionIcon
                                                            championKey={
                                                                champ.championKey
                                                            }
                                                            size={32}
                                                            class={cn(
                                                                "rounded shrink-0",
                                                                champ.isUnowned &&
                                                                    "grayscale",
                                                            )}
                                                        />
                                                        <Show
                                                            when={
                                                                champ.isUnowned
                                                            }
                                                        >
                                                            <span class="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-sm bg-[#090A0E] border border-white/[0.15] flex items-center justify-center text-zinc-300">
                                                                <Icon
                                                                    path={
                                                                        lockClosed
                                                                    }
                                                                    class="w-2.5 h-2.5"
                                                                />
                                                            </span>
                                                        </Show>
                                                    </div>

                                                    <div class="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                                        <span class="text-[13px] font-medium text-zinc-100 truncate">
                                                            {champ.name}
                                                        </span>
                                                        <Show when={champ.tier}>
                                                            <span
                                                                class={cn(
                                                                    "px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none shrink-0",
                                                                    getTierBadgeClasses(
                                                                        champ.tier,
                                                                    ),
                                                                )}
                                                            >
                                                                {champ.tier}
                                                            </span>
                                                        </Show>
                                                        <Show
                                                            when={
                                                                champ.used30DayData
                                                            }
                                                        >
                                                            <span class="px-1 py-0.5 rounded bg-amber-400/10 border border-amber-400/20 text-[9px] font-medium text-amber-300/85 leading-none shrink-0">
                                                                30D
                                                            </span>
                                                        </Show>
                                                        <Show
                                                            when={
                                                                hasSynergyContext() &&
                                                                champ
                                                                    .pairDetails
                                                                    .length > 0
                                                            }
                                                        >
                                                            <div class="flex items-center gap-1 flex-wrap">
                                                                <For
                                                                    each={
                                                                        champ.pairDetails
                                                                    }
                                                                >
                                                                    {(
                                                                        detail,
                                                                    ) => (
                                                                        <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0C0E14] border border-white/[0.06] text-[10px] font-medium tabular-nums leading-none">
                                                                            <ChampionIcon
                                                                                championKey={
                                                                                    detail.mateKey
                                                                                }
                                                                                size={
                                                                                    14
                                                                                }
                                                                                class="rounded-[2px] shrink-0"
                                                                            />
                                                                            <span
                                                                                class={getArenaSynergyDeltaClass(
                                                                                    detail.delta,
                                                                                )}
                                                                            >
                                                                                {formatSignedDeltaPct(
                                                                                    detail.delta,
                                                                                )}
                                                                            </span>
                                                                        </span>
                                                                    )}
                                                                </For>
                                                            </div>
                                                        </Show>
                                                    </div>
                                                </div>

                                                <Show
                                                    when={hasSynergyContext()}
                                                >
                                                    <div class="text-right tabular-nums">
                                                        <Show
                                                            when={
                                                                champ.synergyDelta !==
                                                                null
                                                            }
                                                            fallback={
                                                                <span class="text-xs text-zinc-600">
                                                                    —
                                                                </span>
                                                            }
                                                        >
                                                            <span
                                                                class={cn(
                                                                    "text-xs font-semibold",
                                                                    getArenaSynergyDeltaClass(
                                                                        champ.synergyDelta,
                                                                    ),
                                                                )}
                                                            >
                                                                {formatSignedDeltaPct(
                                                                    champ.synergyDelta!,
                                                                )}
                                                            </span>
                                                        </Show>
                                                    </div>
                                                </Show>

                                                <span
                                                    class={cn(
                                                        "text-right text-[13px] font-semibold tabular-nums",
                                                        getWrClass(
                                                            champ.winrate,
                                                        ),
                                                    )}
                                                >
                                                    {formatPct(champ.winrate)}
                                                </span>

                                                <span class="hidden sm:block text-right text-xs text-zinc-300 tabular-nums">
                                                    {formatPct(
                                                        champ.firstPlaceRate,
                                                    )}
                                                </span>

                                                <span class="hidden sm:block text-right text-xs text-zinc-400 tabular-nums">
                                                    #
                                                    {champ.avgPlacement.toFixed(
                                                        2,
                                                    )}
                                                </span>

                                                <span class="hidden md:block text-right text-xs text-zinc-400 tabular-nums whitespace-nowrap">
                                                    {formatPct(champ.pickrate)}
                                                </span>

                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        openBuildsForChampion(
                                                            champ.championKey,
                                                        );
                                                    }}
                                                    class="w-full h-7 inline-flex items-center justify-center gap-1 rounded-md bg-[#171A23] hover:bg-[#1E152B] border border-white/[0.08] hover:border-violet-400/40 text-[11px] font-medium text-zinc-300 hover:text-violet-200 transition-colors cursor-pointer"
                                                >
                                                    <span>Build</span>
                                                    <Icon
                                                        path={arrowRight}
                                                        class="w-3 h-3"
                                                    />
                                                </button>
                                            </div>
                                        );
                                    }}
                                </For>
                            </Show>
                        </div>
                    </div>
                </div>
            </div>
        </Show>
    );
};
