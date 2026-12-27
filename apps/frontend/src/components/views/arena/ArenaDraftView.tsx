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
import { magnifyingGlass, plus, xMark } from "solid-heroicons/solid-mini";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { ClientState, useLolClient } from "../../../contexts/LolClientContext";
import { tooltip } from "../../../directives/tooltip";
import {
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

type SortField = "synergy" | "winrate" | "first" | "avgPlace" | "name";
type SortDir = "asc" | "desc";

function formatPct(value: number) {
    return `${(value * 100).toFixed(1)}%`;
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
        autoSelfChampionKey,
        buildTarget,
        selectBuildLookup,
        clearBuildLookup,
        arenaManualTeammates,
        toggleArenaManualTeammate,
        clearArenaManualTeammates,
    } = useDraft();
    const { clientState, localPlayerSlotIndex } = useLolClient();

    const [searchQuery, setSearchQuery] = createSignal("");
    const [sortField, setSortField] = createSignal<SortField>("winrate");
    const [sortDir, setSortDir] = createSignal<SortDir>("desc");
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

    const hasLobby = createMemo(
        () =>
            clientState() === ClientState.InChampSelect ||
            allyTeam.slice(0, 3).some((p) => p.championKey !== undefined),
    );

    const selfChampionKey = createMemo(() => {
        const idx = localPlayerSlotIndex();
        if (idx >= 0 && idx < 3 && allyTeam[idx]?.championKey) {
            return allyTeam[idx]!.championKey;
        }
        return (
            autoSelfChampionKey() ??
            allyTeam.slice(0, 3).find((p) => p.championKey !== undefined)
                ?.championKey
        );
    });

    // Clear manual preview when local player swaps/locks a new champion in Champ Select
    createEffect(
        on(
            () => (hasLobby() ? selfChampionKey() : undefined),
            () => {
                if (!hasLobby()) return;
                clearBuildLookup();
            },
            { defer: true },
        ),
    );

    // Strictly max 2 teammate keys for Trio Synergy scoring (never self, never enemies!)
    const activeTeammateKeys = createMemo<string[]>(() => {
        if (hasLobby()) {
            const selfIdx = localPlayerSlotIndex();
            const selfKey = selfChampionKey();
            const mates: string[] = [];
            for (let i = 0; i < 3; i++) {
                const key = allyTeam[i]?.championKey;
                if (!key) continue;
                if (selfIdx >= 0 ? i === selfIdx : key === selfKey) continue;
                if (!mates.includes(key)) mates.push(key);
                if (mates.length >= 2) break;
            }
            return mates;
        }
        return arenaManualTeammates().slice(0, 2);
    });

    const hasSynergyContext = () => activeTeammateKeys().length > 0;

    // Auto-switch sort to Synergy when teammates first appear (unless user explicitly changed it).
    createEffect(
        on(
            hasSynergyContext,
            (hasMates, prev) => {
                if (hasMates && !prev) {
                    setSortField("synergy");
                    setSortDir("desc");
                } else if (!hasMates && sortField() === "synergy") {
                    setSortField("winrate");
                    setSortDir("desc");
                }
            },
            { defer: true },
        ),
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
        const filtered = query
            ? allSorted().filter((c) =>
                  championMatchesSearch({ name: c.name, id: c.id }, query),
              )
            : [...allSorted()];

        const field = sortField();
        const dir = sortDir();
        const mult = dir === "asc" ? 1 : -1;

        filtered.sort((a, b) => {
            if (field === "name") return a.name.localeCompare(b.name) * mult;
            if (field === "avgPlace") {
                return (a.avgPlacement - b.avgPlacement) * mult;
            }
            if (field === "first") {
                return (a.firstPlaceRate - b.firstPlaceRate) * mult;
            }
            if (field === "synergy") {
                return (a.synergyScore - b.synergyScore) * mult;
            }
            return (a.winrate - b.winrate) * mult;
        });

        return filtered;
    });

    const toggleSort = (field: SortField) => {
        if (sortField() === field) {
            setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
            return;
        }
        setSortField(field);
        setSortDir(field === "avgPlace" || field === "name" ? "asc" : "desc");
    };

    const getSortArrow = (field: SortField) =>
        sortField() === field ? (sortDir() === "asc" ? "▲" : "▼") : null;

    const previewKey = createMemo(() => buildTarget().lookupChampionKey);
    const activeChampionKey = createMemo(() => {
        if (hasLobby()) {
            return previewKey() ?? selfChampionKey();
        }
        return previewKey() ?? allSorted()[0]?.championKey;
    });

    const isPreviewingOtherInLobby = createMemo(
        () =>
            hasLobby() &&
            previewKey() !== undefined &&
            previewKey() !== selfChampionKey(),
    );

    const hasAnyArenaData = () =>
        Object.keys(arenaDataset()?.championData ?? {}).length > 0 ||
        Object.keys(arenaDataset30Days()?.championData ?? {}).length > 0 ||
        Boolean(arenaItemBuilds());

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
                when={hasLobby()}
                fallback={
                    /* Manual Arena Mode — Calm Obsidian Split-View (matching ARAM Zustand C!) */
                    <div class="flex-1 min-h-0 h-full flex flex-col lg:flex-row overflow-hidden">
                        {/* Left Column: Searchable Arena Tier List + Optional 1–2 Teammate Synergy Filter */}
                        <aside class="w-full lg:w-[330px] xl:w-[360px] shrink-0 bg-[#101218] border-b lg:border-b-0 lg:border-r border-white/[0.06] flex flex-col max-h-[300px] lg:max-h-none lg:h-full overflow-hidden">
                            <div class="p-3 border-b border-white/[0.06] space-y-2.5 shrink-0">
                                <div class="flex items-center justify-between gap-2">
                                    <div class="flex items-center gap-2">
                                        <span class="px-1.5 py-0.5 rounded bg-[#1E152B] border border-violet-400/35 text-[10px] font-medium text-violet-200 leading-none">
                                            ARENA
                                        </span>
                                        <h2 class="text-xs font-semibold text-zinc-100 uppercase tracking-wider">
                                            Tier List
                                        </h2>
                                    </div>
                                    <span class="text-[11px] text-zinc-500 tabular-nums">
                                        {displayedChampions().length} champs
                                    </span>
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
                                        onInput={(e) =>
                                            setSearchQuery(
                                                e.currentTarget.value,
                                            )
                                        }
                                        class="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none flex-1 min-w-0"
                                    />
                                    <Show when={searchQuery().length > 0}>
                                        <button
                                            type="button"
                                            aria-label="Clear champion search"
                                            onClick={() => setSearchQuery("")}
                                            class="p-0.5 rounded text-zinc-400 hover:text-zinc-100"
                                        >
                                            <Icon
                                                path={xMark}
                                                class="w-3.5 h-3.5"
                                            />
                                        </button>
                                    </Show>
                                </div>

                                {renderTeammateFilterChips()}
                                <Show when={arenaManualTeammates().length === 0}>
                                    <p class="text-[10px] text-zinc-500 leading-snug">
                                        Click{" "}
                                        <span class="text-zinc-300 font-medium">
                                            +
                                        </span>{" "}
                                        to add up to 2 teammates for Trio
                                        Synergy scoring.
                                    </p>
                                </Show>
                            </div>

                            <div class="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.04]">
                                <For each={displayedChampions()}>
                                    {(champ, idx) => {
                                        const isSelected = () =>
                                            activeChampionKey() ===
                                            champ.championKey;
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
                                                )}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        selectBuildLookup(
                                                            champ.championKey,
                                                        )
                                                    }
                                                    class="flex-1 min-w-0 pl-3 pr-2 py-2 flex items-center gap-2 text-left cursor-pointer"
                                                >
                                                    <span class="w-5 text-[11px] text-zinc-500 tabular-nums shrink-0">
                                                        {idx() + 1}
                                                    </span>
                                                    <ChampionIcon
                                                        championKey={
                                                            champ.championKey
                                                        }
                                                        size={28}
                                                        class="rounded shrink-0"
                                                    />
                                                    <div class="min-w-0 flex-1">
                                                        <div class="flex items-center gap-1.5 min-w-0">
                                                            <span class="text-xs font-medium text-zinc-100 truncate">
                                                                {champ.name}
                                                            </span>
                                                            <Show
                                                                when={
                                                                    champ.tier
                                                                }
                                                            >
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
                                                        </div>
                                                        <div class="flex items-center gap-1.5 mt-0.5 text-[10px] text-zinc-400 tabular-nums">
                                                            <span>
                                                                1st{" "}
                                                                {formatPct(
                                                                    champ.firstPlaceRate,
                                                                )}
                                                            </span>
                                                            <span>·</span>
                                                            <span>
                                                                #
                                                                {champ.avgPlacement.toFixed(
                                                                    2,
                                                                )}
                                                            </span>
                                                            <Show
                                                                when={
                                                                    champ.synergyDelta !==
                                                                    null
                                                                }
                                                            >
                                                                <span
                                                                    class={cn(
                                                                        "font-semibold",
                                                                        champ.synergyDelta! >=
                                                                            0
                                                                            ? "text-emerald-400"
                                                                            : "text-rose-400",
                                                                    )}
                                                                >
                                                                    {formatSignedDeltaPct(
                                                                        champ.synergyDelta!,
                                                                    )}
                                                                </span>
                                                            </Show>
                                                        </div>
                                                    </div>
                                                    <span
                                                        class={cn(
                                                            "text-xs font-semibold tabular-nums shrink-0",
                                                            getWrClass(
                                                                hasSynergyContext()
                                                                    ? champ.synergyScore
                                                                    : champ.winrate,
                                                            ),
                                                        )}
                                                    >
                                                        {formatPct(
                                                            hasSynergyContext()
                                                                ? champ.synergyScore
                                                                : champ.winrate,
                                                        )}
                                                    </span>
                                                </button>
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
                                                        "w-7 h-7 mr-2 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer",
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
                                                        path={
                                                            isMate()
                                                                ? xMark
                                                                : plus
                                                        }
                                                        class="w-3.5 h-3.5"
                                                    />
                                                </button>
                                            </div>
                                        );
                                    }}
                                </For>
                            </div>
                        </aside>

                        {/* Right Column: Full Arena Build View */}
                        <div class="flex-1 min-w-0 h-full overflow-y-auto px-4 lg:px-5 py-4">
                            <div class="max-w-[1160px] mx-auto w-full">
                                <ArenaBuildsView
                                    overrideChampionKey={activeChampionKey()}
                                    embedded={true}
                                />
                            </div>
                        </div>
                    </div>
                }
            >
                {/* Arena Champ Select: Tier List with Trio Synergy + Inline Build Preview */}
                <div class="flex-1 min-h-0 h-full overflow-y-auto px-4 xl:px-6 py-3.5">
                    <div class="max-w-[1180px] mx-auto w-full space-y-4">
                        <Show when={activeChampionKey()}>
                            <ArenaBuildsView
                                overrideChampionKey={activeChampionKey()}
                                embedded={true}
                                showResetToSelf={isPreviewingOtherInLobby()}
                                onResetToSelf={() => clearBuildLookup()}
                            />
                        </Show>

                        {/* Searchable & Sortable Trio-Synergy Arena Tier List */}
                        <section class="rounded-xl border border-white/[0.06] bg-[#101218] overflow-hidden flex flex-col">
                            <div class="p-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2.5">
                                <div class="flex items-center gap-2">
                                    <span class="px-1.5 py-0.5 rounded bg-[#1E152B] border border-violet-400/35 text-[10px] font-medium text-violet-200 leading-none">
                                        ARENA
                                    </span>
                                    <h2 class="text-xs font-semibold text-zinc-100 uppercase tracking-wider">
                                        Tier List
                                    </h2>
                                    <Show when={hasSynergyContext()}>
                                        <span class="text-[11px] text-violet-300">
                                            · Trio Synergy active (
                                            {activeTeammateKeys().length} mate
                                            {activeTeammateKeys().length === 1
                                                ? ""
                                                : "s"}
                                            )
                                        </span>
                                    </Show>
                                </div>

                                <div class="flex items-center gap-2 h-8 rounded-lg bg-[#171A23] border border-white/[0.11] focus-within:border-violet-400/50 px-2.5 transition-colors w-full sm:w-64">
                                    <Icon
                                        path={magnifyingGlass}
                                        class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                    />
                                    <input
                                        ref={searchInputEl}
                                        type="text"
                                        value={searchQuery()}
                                        placeholder="Search champion…"
                                        onInput={(e) =>
                                            setSearchQuery(
                                                e.currentTarget.value,
                                            )
                                        }
                                        class="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none flex-1 min-w-0"
                                    />
                                    <Show when={searchQuery().length > 0}>
                                        <button
                                            type="button"
                                            aria-label="Clear champion search"
                                            onClick={() => setSearchQuery("")}
                                            class="text-zinc-400 hover:text-zinc-100"
                                        >
                                            <Icon
                                                path={xMark}
                                                class="w-3.5 h-3.5"
                                            />
                                        </button>
                                    </Show>
                                </div>
                            </div>

                            <div class="overflow-x-auto max-h-[460px] overflow-y-auto">
                                <div class="min-w-[680px]">
                                    <div
                                        role="row"
                                        class="sticky top-0 z-10 grid items-center bg-[#101218] border-b border-white/[0.06] h-9 text-xs font-medium select-none"
                                        style={{
                                            "grid-template-columns":
                                                "48px minmax(190px, 1fr) 92px 92px 84px 86px 104px",
                                        }}
                                    >
                                        <div class="pl-3 text-zinc-500">#</div>
                                        <button
                                            type="button"
                                            onClick={() => toggleSort("name")}
                                            class="px-2 text-left text-zinc-400 hover:text-zinc-100"
                                        >
                                            Champion {getSortArrow("name")}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                toggleSort(
                                                    hasSynergyContext()
                                                        ? "synergy"
                                                        : "winrate",
                                                )
                                            }
                                            class="px-2 text-right text-zinc-400 hover:text-zinc-100"
                                        >
                                            {hasSynergyContext()
                                                ? "Synergy"
                                                : "Top-3 WR"}{" "}
                                            {getSortArrow(
                                                hasSynergyContext()
                                                    ? "synergy"
                                                    : "winrate",
                                            )}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                toggleSort("winrate")
                                            }
                                            class="px-2 text-right text-zinc-400 hover:text-zinc-100"
                                        >
                                            Base WR {getSortArrow("winrate")}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => toggleSort("first")}
                                            class="px-2 text-right text-zinc-400 hover:text-zinc-100"
                                        >
                                            1st % {getSortArrow("first")}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                toggleSort("avgPlace")
                                            }
                                            class="px-2 text-right text-zinc-400 hover:text-zinc-100"
                                        >
                                            Avg {getSortArrow("avgPlace")}
                                        </button>
                                        <div class="px-3 text-right text-zinc-400">
                                            PR / BR
                                        </div>
                                    </div>

                                    <For each={displayedChampions()}>
                                        {(champ, idx) => {
                                            const isSelected = () =>
                                                activeChampionKey() ===
                                                champ.championKey;
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        selectBuildLookup(
                                                            champ.championKey,
                                                        )
                                                    }
                                                    class={cn(
                                                        "w-full h-[46px] grid items-center border-b border-white/[0.04] transition-colors text-left cursor-pointer",
                                                        isSelected()
                                                            ? "bg-[#1E152B]"
                                                            : "hover:bg-[#171A23]",
                                                    )}
                                                    style={{
                                                        "grid-template-columns":
                                                            "48px minmax(190px, 1fr) 92px 92px 84px 86px 104px",
                                                    }}
                                                    // @ts-ignore
                                                    use:tooltip={{
                                                        content: () => {
                                                            if (
                                                                champ
                                                                    .pairDetails
                                                                    .length ===
                                                                0
                                                            ) {
                                                                return `Preview ${champ.name} Arena build`;
                                                            }
                                                            return champ.pairDetails
                                                                .map(
                                                                    (d) =>
                                                                        `w/ ${d.teammateName}: ${formatPct(d.winrate)} (${formatSignedDeltaPct(d.rawDelta)}, ${d.games}g)`,
                                                                )
                                                                .join(" · ");
                                                        },
                                                    }}
                                                >
                                                    <div class="pl-3 text-xs text-zinc-500 tabular-nums">
                                                        {idx() + 1}
                                                    </div>
                                                    <div class="flex items-center gap-2 px-2 min-w-0">
                                                        <ChampionIcon
                                                            championKey={
                                                                champ.championKey
                                                            }
                                                            size={30}
                                                            class="rounded-md shrink-0"
                                                        />
                                                        <span class="text-xs font-medium text-zinc-100 truncate">
                                                            {champ.name}
                                                        </span>
                                                        <Show when={champ.tier}>
                                                            <span
                                                                class={cn(
                                                                    "px-1.5 py-0.5 rounded border text-[9px] font-semibold leading-none shrink-0",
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
                                                    </div>
                                                    <div class="px-2 text-right tabular-nums">
                                                        <div
                                                            class={cn(
                                                                "text-xs font-semibold leading-tight",
                                                                getWrClass(
                                                                    hasSynergyContext()
                                                                        ? champ.synergyScore
                                                                        : champ.winrate,
                                                                ),
                                                            )}
                                                        >
                                                            {formatPct(
                                                                hasSynergyContext()
                                                                    ? champ.synergyScore
                                                                    : champ.winrate,
                                                            )}
                                                        </div>
                                                        <Show
                                                            when={
                                                                champ.synergyDelta !==
                                                                null
                                                            }
                                                        >
                                                            <div
                                                                class={cn(
                                                                    "text-[10px] leading-tight",
                                                                    champ.synergyDelta! >=
                                                                        0
                                                                        ? "text-emerald-400"
                                                                        : "text-rose-400",
                                                                )}
                                                            >
                                                                {formatSignedDeltaPct(
                                                                    champ.synergyDelta!,
                                                                )}
                                                            </div>
                                                        </Show>
                                                    </div>
                                                    <div class="px-2 text-right text-xs text-zinc-300 tabular-nums">
                                                        {formatPct(
                                                            champ.winrate,
                                                        )}
                                                    </div>
                                                    <div class="px-2 text-right text-xs text-zinc-300 tabular-nums">
                                                        {formatPct(
                                                            champ.firstPlaceRate,
                                                        )}
                                                    </div>
                                                    <div class="px-2 text-right text-xs text-zinc-300 tabular-nums">
                                                        #
                                                        {champ.avgPlacement.toFixed(
                                                            2,
                                                        )}
                                                    </div>
                                                    <div class="px-3 text-right text-[11px] text-zinc-400 tabular-nums">
                                                        {formatPct(
                                                            champ.pickrate,
                                                        )}{" "}
                                                        /{" "}
                                                        {formatPct(
                                                            champ.banrate,
                                                        )}
                                                    </div>
                                                </button>
                                            );
                                        }}
                                    </For>
                                </div>
                            </div>
                        </section>
                    </div>
                </div>
            </Show>
        </Show>
    );
};
