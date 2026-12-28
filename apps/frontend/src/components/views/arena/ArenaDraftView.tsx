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
import { questionMarkCircle } from "solid-heroicons/solid";
import {
    chevronLeft,
    lockClosed,
    magnifyingGlass,
    plus,
    xMark,
} from "solid-heroicons/solid-mini";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { ClientState, useLolClient } from "../../../contexts/LolClientContext";
import { useUser } from "../../../contexts/UserContext";
import { tooltip } from "../../../directives/tooltip";
import {
    type ArenaTierListEntry,
    estimateArenaTrioWinrate,
    filterAndOrderArenaSuggestions,
    getArenaSynergyDeltaClass,
    listSortedArenaChampions,
    resolveArenaChampionStats,
} from "../../../utils/arena";
import { championMatchesSearch } from "../../../utils/search";
import { cn } from "../../../utils/style";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { LoadingIcon } from "../../icons/LoadingIcon";
import { ArenaBuildsView } from "./ArenaBuildsView";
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

export const ArenaDraftView: Component = () => {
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
        buildTarget,
        selectBuildLookup,
        clearBuildLookup,
        arenaManualTeammates,
        toggleArenaManualTeammate,
        clearArenaManualTeammates,
    } = useDraft();
    const { phase } = useLiveGame();
    const {
        clientState,
        gameflowPhase,
        localPlayerSlotIndex,
        localPlayerLocked,
    } = useLolClient();
    const { config } = useUser();

    const [searchQuery, setSearchQuery] = createSignal("");
    const [sortMode, setSortMode] = createSignal<ArenaSortMode>("winrate");
    const [showChampsAfterLock, setShowChampsAfterLock] = createSignal(false);
    let searchInputEl: HTMLInputElement | undefined;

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

    const isMatchActive = createMemo(() => {
        const p = phase();
        const gf = gameflowPhase();
        return (
            p === "loading" ||
            p === "in_game" ||
            gf === "GameStart" ||
            gf === "InProgress" ||
            gf === "Reconnect"
        );
    });

    const hasLobby = createMemo(
        () =>
            clientState() === ClientState.InChampSelect ||
            allyTeam
                .slice(0, 3)
                .some((p) => p.championKey !== undefined || p.isBravery),
    );

    const localSlot = createMemo(() => {
        const idx = localPlayerSlotIndex();
        if (idx >= 0 && idx < 3) return allyTeam[idx];
        return undefined;
    });

    const isLocalBravery = createMemo(() => Boolean(localSlot()?.isBravery));

    const selfChampionKey = createMemo(() => {
        const slot = localSlot();
        if (slot?.isBravery) return undefined;
        if (slot?.championKey) return slot.championKey;
        return (
            autoSelfChampionKey() ??
            allyTeam.slice(0, 3).find((p) => p.championKey !== undefined)
                ?.championKey
        );
    });

    // Auto-collapse champion list whenever local player locks in (or match begins).
    createEffect(
        on(
            () => [localPlayerLocked(), isMatchActive(), hasLobby()] as const,
            ([locked, active, lobby], prev) => {
                const [prevLocked, , prevLobby] = prev ?? [false, false, false];
                if (active || !lobby || (locked && !prevLocked)) {
                    setShowChampsAfterLock(false);
                }
                if (lobby && !prevLobby) {
                    setShowChampsAfterLock(false);
                }
            },
            { defer: true },
        ),
    );

    // Clear manual preview when local player hovers/locks a different champion in Champ Select.
    createEffect(
        on(
            () =>
                hasLobby()
                    ? isLocalBravery()
                        ? "BRAVERY"
                        : selfChampionKey()
                    : undefined,
            () => {
                if (!hasLobby()) return;
                clearBuildLookup();
            },
            { defer: true },
        ),
    );

    // Strictly max 2 regular teammate keys for Trio Synergy scoring (ignore Bravery, self, enemies).
    const activeTeammateKeys = createMemo<string[]>(() => {
        if (hasLobby()) {
            const selfIdx = localPlayerSlotIndex();
            const selfKey = selfChampionKey();
            const mates: string[] = [];
            for (let i = 0; i < 3; i++) {
                const pick = allyTeam[i];
                if (!pick || pick.isBravery || !pick.championKey) continue;
                if (
                    selfIdx >= 0 ? i === selfIdx : pick.championKey === selfKey
                ) {
                    continue;
                }
                if (!mates.includes(pick.championKey)) {
                    mates.push(pick.championKey);
                }
                if (mates.length >= 2) break;
            }
            return mates;
        }
        return arenaManualTeammates().slice(0, 2);
    });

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
                if (aHas && bHas && Math.abs(b.synergyDelta! - a.synergyDelta!) > 1e-6) {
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
            // "best": combines champion strength + active trio synergy (equals winrate when 0 mates)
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

        // Filter out all up to 18 Arena bans in Champ Select + teammate picked/hovered champions + respect unownedPlacement.
        const excludedTeammates = hasSynergyContext()
            ? new Set(activeTeammateKeys())
            : undefined;
        return filterAndOrderArenaSuggestions({
            entries: filteredBySearch,
            bannedKeys: hasLobby() ? allBans() : undefined,
            excludedChampionKeys: excludedTeammates,
            ownedChampions: ownedChampions(),
            unownedPlacement: config.unownedPlacement,
        });
    });

    const previewKey = createMemo(() => buildTarget().lookupChampionKey);
    const activeChampionKey = createMemo(() => {
        if (hasLobby()) {
            if (previewKey()) return previewKey();
            if (isLocalBravery()) return undefined;
            return selfChampionKey();
        }
        return (
            previewKey() ??
            displayedChampions()[0]?.championKey ??
            allSorted()[0]?.championKey
        );
    });

    const isPreviewingOtherInLobby = createMemo(
        () =>
            hasLobby() &&
            previewKey() !== undefined &&
            previewKey() !== selfChampionKey(),
    );

    const showChampionListSidebar = createMemo(() => {
        if (isMatchActive()) return false;
        if (!hasLobby()) return true;
        if (!localPlayerLocked()) return true;
        return showChampsAfterLock();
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
            return `Preview ${champ.name} Arena build`;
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

    const renderTeammateFilterChips = () => (
        <Show when={!hasLobby() && arenaManualTeammates().length > 0}>
            <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[10px] font-medium text-violet-300">
                    Synergy with:
                </span>
                <For each={arenaManualTeammates()}>
                    {(mateKey) => {
                        const name = () =>
                            resolveArenaChampionStats(
                                mateKey,
                                arenaDataset(),
                                arenaDataset30Days(),
                            )?.stats.name ?? mateKey;
                        return (
                            <button
                                type="button"
                                onClick={() =>
                                    toggleArenaManualTeammate(mateKey)
                                }
                                class="inline-flex items-center gap-1 pl-1 pr-1.5 py-0.5 rounded bg-[#1E152B] border border-violet-400/35 text-[10px] font-medium text-violet-100 hover:border-violet-400/60 transition-colors cursor-pointer"
                            >
                                <ChampionIcon
                                    championKey={mateKey}
                                    size={16}
                                    class="rounded-sm shrink-0"
                                />
                                <span>{name()}</span>
                                <Icon
                                    path={xMark}
                                    class="w-3 h-3 text-violet-300"
                                />
                            </button>
                        );
                    }}
                </For>
                <button
                    type="button"
                    onClick={() => clearArenaManualTeammates()}
                    class="text-[10px] text-zinc-500 hover:text-zinc-300 ml-0.5 cursor-pointer"
                >
                    Clear
                </button>
            </div>
        </Show>
    );

    const renderBuildAreaContent = () => (
        <Show
            when={
                !(
                    hasLobby() &&
                    isLocalBravery() &&
                    previewKey() === undefined
                )
            }
            fallback={
                <div class="rounded-xl bg-[#101218] border border-white/[0.06] px-6 py-12 text-center max-w-xl mx-auto mt-6 space-y-3">
                    <div class="w-12 h-12 rounded-xl bg-[#1E152B] border border-violet-400/35 flex items-center justify-center mx-auto">
                        <Icon
                            path={questionMarkCircle}
                            class="w-6 h-6 text-violet-300"
                        />
                    </div>
                    <div class="space-y-1">
                        <h2 class="text-sm font-semibold text-zinc-100">
                            {localSlot()?.hovered
                                ? "Bravery hovered"
                                : "Bravery locked"}
                        </h2>
                        <p class="text-xs text-zinc-400 leading-relaxed">
                            Bravery{" "}
                            {localSlot()?.hovered ? "hovered" : "locked"} — your
                            Arena build will load automatically once your
                            champion is revealed.
                        </p>
                    </div>
                    <p class="text-[11px] text-zinc-500">
                        You can still click any champion in the list to preview
                        its Arena build while waiting.
                    </p>
                </div>
            }
        >
            <Show
                when={activeChampionKey()}
                fallback={
                    <div class="rounded-xl bg-[#101218] border border-white/[0.06] px-6 py-10 text-center max-w-lg mx-auto mt-6">
                        <p class="text-sm font-semibold text-zinc-200">
                            Select or hover a champion
                        </p>
                        <p class="mt-1 text-xs text-zinc-400">
                            Hover a champion in Champ Select or click one in the
                            Arena Tier List to preview augments, prismatics, and
                            core builds.
                        </p>
                    </div>
                }
            >
                <ArenaBuildsView
                    overrideChampionKey={activeChampionKey()}
                    embedded={true}
                    showResetToSelf={isPreviewingOtherInLobby()}
                    onResetToSelf={() => clearBuildLookup()}
                />
            </Show>
        </Show>
    );

    const renderTierListSidebar = () => (
        <aside
            class={cn(
                "w-full shrink-0 bg-[#101218] border-b lg:border-b-0 lg:border-r border-white/[0.06] flex flex-col max-h-[300px] lg:max-h-none lg:h-full overflow-hidden",
                hasSynergyContext() || hasLobby()
                    ? "lg:w-[310px] xl:w-[356px] 2xl:w-[388px]"
                    : "lg:w-[330px] xl:w-[360px]",
            )}
        >
            <div class="p-3 border-b border-white/[0.06] space-y-2.5 shrink-0">
                <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2 min-w-0">
                        <span class="px-1.5 py-0.5 rounded bg-[#1E152B] border border-violet-400/35 text-[10px] font-medium text-violet-200 leading-none shrink-0">
                            ARENA
                        </span>
                        <h2 class="text-xs font-semibold text-zinc-100 uppercase tracking-wider truncate">
                            Tier List
                        </h2>
                        <Show when={hasSynergyContext()}>
                            <span class="text-[10px] text-violet-300 whitespace-nowrap shrink-0">
                                · Trio ({activeTeammateKeys().length})
                            </span>
                        </Show>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <span class="text-[11px] text-zinc-500 tabular-nums">
                            {displayedChampions().length}
                        </span>
                        <Show when={hasLobby() && localPlayerLocked()}>
                            <button
                                type="button"
                                onClick={() => setShowChampsAfterLock(false)}
                                class="h-6 px-2 rounded-md bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-[10px] font-medium text-zinc-300 transition-colors cursor-pointer"
                            >
                                Hide
                            </button>
                        </Show>
                    </div>
                </div>

                <div class="flex items-center gap-2 h-8 rounded-lg bg-[#171A23] border border-white/[0.1] focus-within:border-violet-400/50 px-2.5 transition-colors">
                    <Icon
                        path={magnifyingGlass}
                        class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                    />
                    <input
                        ref={searchInputEl}
                        type="text"
                        value={searchQuery()}
                        placeholder="Search Arena champion…"
                        onInput={(e) => setSearchQuery(e.currentTarget.value)}
                        class="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none flex-1 min-w-0"
                    />
                    <Show when={searchQuery().length > 0}>
                        <button
                            type="button"
                            aria-label="Clear champion search"
                            onClick={() => setSearchQuery("")}
                            class="p-0.5 rounded text-zinc-400 hover:text-zinc-100"
                        >
                            <Icon path={xMark} class="w-3.5 h-3.5" />
                        </button>
                    </Show>
                </div>

                {/* Context-aware sort control: only Top-3 WR pill without mates; Best Pick / Synergy / Top-3 WR with mates */}
                <div class="flex items-center justify-between gap-2">
                    <Show
                        when={hasSynergyContext()}
                        fallback={
                            <span
                                data-tooltip-delay="100"
                                class="h-6 inline-flex items-center px-2.5 rounded-md bg-[#171A23] border border-white/[0.08] text-[11px] font-medium text-zinc-200 whitespace-nowrap cursor-default"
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
                        <div class="h-7 inline-flex items-center p-0.5 rounded-md bg-[#0C0E14] border border-white/[0.06] gap-0.5">
                            <For each={SYNERGY_SORT_BUTTONS}>
                                {(btn) => (
                                    <button
                                        type="button"
                                        data-tooltip-delay="100"
                                        onClick={() => setSortMode(btn.value)}
                                        class={cn(
                                            "h-[22px] px-2.5 rounded-[4px] text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap",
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
                    <Show when={hasSynergyContext()}>
                        <div class="flex items-center gap-2 text-[10px] text-zinc-500 pr-0.5 shrink-0">
                            <span>Syn Δ</span>
                            <span>Top-3</span>
                        </div>
                    </Show>
                </div>

                {renderTeammateFilterChips()}
                <Show when={!hasLobby() && arenaManualTeammates().length === 0}>
                    <p class="text-[10px] text-zinc-500 leading-snug">
                        Click{" "}
                        <span class="text-zinc-300 font-medium">+</span> to add
                        up to 2 teammates for Trio Synergy scoring.
                    </p>
                </Show>
            </div>

            <div class="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.04]">
                <Show
                    when={displayedChampions().length > 0}
                    fallback={
                        <div class="p-6 text-center space-y-2">
                            <p class="text-xs text-zinc-400">
                                No champions match the current filters.
                            </p>
                            <Show when={searchQuery().trim().length > 0}>
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery("")}
                                    class="px-2.5 py-1 rounded bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs text-zinc-200 cursor-pointer"
                                >
                                    Clear Search
                                </button>
                            </Show>
                        </div>
                    }
                >
                    <For each={displayedChampions()}>
                        {(champ, idx) => {
                            const isSelected = () =>
                                activeChampionKey() === champ.championKey;
                            const isMate = () =>
                                arenaManualTeammates().includes(
                                    champ.championKey,
                                );
                            return (
                                <div
                                    class={cn(
                                        "flex items-center transition-colors",
                                        isSelected()
                                            ? "bg-[#1E152B] border-l-2 border-l-violet-400"
                                            : "hover:bg-[#171A23]",
                                        champ.isUnowned && "opacity-50",
                                    )}
                                    // @ts-ignore
                                    use:tooltip={{
                                        placement: "right",
                                        content: () =>
                                            buildSynergyTooltipContent(champ),
                                    }}
                                >
                                    <button
                                        type="button"
                                        onClick={() =>
                                            selectBuildLookup(champ.championKey)
                                        }
                                        class="flex-1 min-w-0 pl-2.5 pr-2 py-2 flex items-center gap-2 text-left cursor-pointer"
                                    >
                                        <span class="w-4 text-[10px] text-zinc-500 tabular-nums shrink-0 text-right">
                                            {idx() + 1}
                                        </span>
                                        <div class="relative shrink-0">
                                            <ChampionIcon
                                                championKey={champ.championKey}
                                                size={30}
                                                class={cn(
                                                    "rounded shrink-0",
                                                    champ.isUnowned &&
                                                        "grayscale",
                                                )}
                                            />
                                            <Show when={champ.isUnowned}>
                                                <span class="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-sm bg-[#090A0E] border border-white/[0.15] flex items-center justify-center text-zinc-300">
                                                    <Icon
                                                        path={lockClosed}
                                                        class="w-2.5 h-2.5"
                                                    />
                                                </span>
                                            </Show>
                                        </div>
                                        <div class="min-w-0 flex-1">
                                            <div class="flex items-center gap-1.5 min-w-0">
                                                <span class="text-xs font-medium text-zinc-100 truncate">
                                                    {champ.name}
                                                </span>
                                                <Show when={champ.tier}>
                                                    <span
                                                        class={cn(
                                                            "px-1 py-0.5 rounded border text-[9px] font-semibold leading-none shrink-0",
                                                            getTierBadgeClasses(
                                                                champ.tier,
                                                            ),
                                                        )}
                                                    >
                                                        {champ.tier}
                                                    </span>
                                                </Show>
                                                <Show
                                                    when={champ.used30DayData}
                                                >
                                                    <span class="px-1 py-0.5 rounded bg-amber-400/10 border border-amber-400/20 text-[9px] font-medium text-amber-300/85 leading-none shrink-0">
                                                        30D
                                                    </span>
                                                </Show>
                                            </div>
                                            <Show
                                                when={
                                                    hasSynergyContext() &&
                                                    champ.pairDetails.length > 0
                                                }
                                            >
                                                <div class="flex items-center gap-1 mt-1 flex-wrap">
                                                    <For
                                                        each={champ.pairDetails}
                                                    >
                                                        {(detail) => (
                                                            <span class="inline-flex items-center gap-1 px-1 py-0.5 rounded bg-[#0C0E14] border border-white/[0.06] text-[10px] font-medium tabular-nums leading-none">
                                                                <ChampionIcon
                                                                    championKey={
                                                                        detail.mateKey
                                                                    }
                                                                    size={14}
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

                                        {/* Dedicated Synergy Delta column (only when mates active) */}
                                        <Show when={hasSynergyContext()}>
                                            <div class="w-[46px] text-right tabular-nums shrink-0">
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

                                        {/* Base Top-3 WR + compact 1st% & Avg Place subtitle */}
                                        <div class="min-w-[68px] text-right tabular-nums shrink-0">
                                            <div
                                                class={cn(
                                                    "text-[13px] font-semibold leading-tight",
                                                    getWrClass(champ.winrate),
                                                )}
                                            >
                                                {formatPct(champ.winrate)}
                                            </div>
                                            <div class="text-[10px] text-zinc-500 leading-tight mt-0.5 whitespace-nowrap">
                                                {Math.round(
                                                    champ.firstPlaceRate * 100,
                                                )}
                                                % 1st · #
                                                {champ.avgPlacement.toFixed(1)}
                                            </div>
                                        </div>
                                    </button>
                                    <Show when={!hasLobby()}>
                                        <button
                                            type="button"
                                            aria-label={
                                                isMate()
                                                    ? `Remove ${champ.name} from trio synergy`
                                                    : `Add ${champ.name} for trio synergy`
                                            }
                                            onClick={() =>
                                                toggleArenaManualTeammate(
                                                    champ.championKey,
                                                )
                                            }
                                            class={cn(
                                                "w-7 h-7 mr-1.5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer",
                                                isMate()
                                                    ? "bg-violet-500/20 border-violet-400/50 text-violet-200"
                                                    : "bg-transparent border-transparent text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]",
                                            )}
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () =>
                                                    isMate()
                                                        ? `Remove ${champ.name} from trio filter`
                                                        : `Include ${champ.name} as teammate (max 2)`,
                                            }}
                                        >
                                            <Icon
                                                path={isMate() ? xMark : plus}
                                                class="w-3.5 h-3.5"
                                            />
                                        </button>
                                    </Show>
                                </div>
                            );
                        }}
                    </For>
                </Show>
            </div>
        </aside>
    );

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
                                    class="px-3.5 py-1.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.11] text-xs font-medium text-zinc-100 transition-colors"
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
            <Show
                when={!isMatchActive()}
                fallback={
                    /* Loading Screen / In-Game: Champion tier list completely hidden, full-width Arena build */
                    <div class="h-full overflow-y-auto overflow-x-hidden">
                        <ArenaBuildsView embedded={false} />
                    </div>
                }
            >
                <Show
                    when={showChampionListSidebar()}
                    fallback={
                        /* Champ Select after local lock-in: Full-width 2-column Arena build + subtle toggle to peek Champions */
                        <div class="flex-1 min-h-0 h-full overflow-y-auto overflow-x-hidden px-4 lg:px-5 py-3.5">
                            <div class="max-w-[1320px] mx-auto w-full space-y-2.5">
                                <div class="flex items-center justify-between gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setShowChampsAfterLock(true)
                                        }
                                        class="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-[#101218] hover:bg-[#171A23] border border-white/[0.08] hover:border-white/[0.14] text-xs font-medium text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
                                    >
                                        <Icon
                                            path={chevronLeft}
                                            class="w-3.5 h-3.5"
                                        />
                                        <span>Champions</span>
                                    </button>
                                </div>
                                {renderBuildAreaContent()}
                            </div>
                        </div>
                    }
                >
                    {/* Manual Split-View & Champ Select Picking: Tier List Left + Full Arena Build Right */}
                    <div class="flex-1 min-h-0 h-full flex flex-col lg:flex-row overflow-hidden">
                        {renderTierListSidebar()}
                        <div class="flex-1 min-w-0 h-full overflow-y-auto px-4 lg:px-5 py-4">
                            <div class="max-w-[1160px] mx-auto w-full">
                                {renderBuildAreaContent()}
                            </div>
                        </div>
                    </div>
                </Show>
            </Show>
        </Show>
    );
};
