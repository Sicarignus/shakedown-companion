import {
    Component,
    For,
    Show,
    createMemo,
    createSignal,
    onCleanup,
    onMount,
} from "solid-js";
import { Icon } from "solid-heroicons";
import { lockClosed, magnifyingGlass, xMark } from "solid-heroicons/solid-mini";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useDraftView } from "../../../contexts/DraftViewContext";
import { useGameMode } from "../../../contexts/GameModeContext";
import { useUser } from "../../../contexts/UserContext";
import { tooltip } from "../../../directives/tooltip";
import { useMedia } from "../../../hooks/useMedia";
import { applyUnownedPlacement } from "../../../utils/unowned";
import {
    type AramManualChampionStatus,
    type ChampionDamageBreakdown,
    estimateAramTeamWinrate,
    getAramManualChampionStatus,
    listSortedAramChampions,
} from "../../../utils/aramBench";
import { championMatchesSearch } from "../../../utils/search";
import { cn } from "../../../utils/style";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { LoadingIcon } from "../../icons/LoadingIcon";
// eslint-disable-next-line
tooltip;

type SortField = "winrate" | "name";
type SortDir = "asc" | "desc";

function formatPct(value: number, decimals = 1) {
    return `${(value * 100).toFixed(decimals)}%`;
}

function getWinrateColor(winrate: number) {
    if (winrate >= 0.53) return "text-emerald-400";
    if (winrate >= 0.51) return "text-blue-400";
    if (winrate < 0.48) return "text-rose-400";
    return "text-zinc-200";
}

function getTierBadgeClasses(tier: string | undefined) {
    const upper = tier?.toUpperCase();
    if (upper === "S+" || upper === "OP" || upper === "S") {
        return "bg-emerald-500/15 border-emerald-400/35 text-emerald-300";
    }
    if (upper === "A" || upper === "S-") {
        return "bg-sky-500/15 border-sky-400/35 text-sky-300";
    }
    return "bg-[#171A23] border-white/[0.08] text-zinc-400";
}

function getDamageLabel(breakdown: ChampionDamageBreakdown) {
    if (breakdown.rawTotal <= 0) return "—";
    if (breakdown.dominantType === "physical") {
        return `AD ${Math.round(breakdown.physicalShare * 100)}%`;
    }
    if (breakdown.dominantType === "magic") {
        return `AP ${Math.round(breakdown.magicShare * 100)}%`;
    }
    if (breakdown.dominantType === "true") {
        return `True ${Math.round(breakdown.trueShare * 100)}%`;
    }
    return "Mix";
}

function getDamageBadgeClass(breakdown: ChampionDamageBreakdown) {
    if (breakdown.dominantType === "physical") {
        return "text-amber-300 border-amber-400/25 bg-amber-500/10";
    }
    if (breakdown.dominantType === "magic") {
        return "text-indigo-300 border-indigo-400/25 bg-indigo-500/10";
    }
    if (breakdown.dominantType === "true") {
        return "text-zinc-200 border-white/[0.15] bg-white/[0.06]";
    }
    return "text-zinc-300 border-white/[0.1] bg-[#171A23]";
}

function formatPickTypeBadge(pickType: string | null) {
    if (pickType === "BLIND_PICK") return "Blind Pick";
    if (pickType === "DRAFT_MODE") return "Draft Pick";
    if (pickType === "TOURNAMENT_DRAFT") return "Tournament Draft";
    return "Custom ARAM";
}

function getStatusPill(status: AramManualChampionStatus) {
    if (status === "banned") {
        return {
            label: "Banned",
            classes: "bg-rose-500/15 border-rose-400/35 text-rose-300",
        };
    }
    if (status === "ally_picked") {
        return {
            label: "Ally",
            classes: "bg-sky-500/15 border-sky-400/35 text-sky-300",
        };
    }
    if (status === "enemy_picked") {
        return {
            label: "Enemy",
            classes: "bg-red-500/15 border-red-400/35 text-red-300",
        };
    }
    return undefined;
}

/**
 * Center champion-picker table for Custom ARAM Blind/Draft/Tournament lobbies.
 * Mirrors SR's DraftTable container & Obsidian aesthetics while filtering/sorting
 * purely by ARAM winrate and enforcing Blind mirror vs Draft/Tournament ban/team uniqueness.
 */
export const AramManualDraftView: Component = () => {
    const { aramDataset, aramDataset30Days, isAramLoading, isAramError } =
        useDataset();
    const {
        allyTeam,
        opponentTeam,
        bans,
        ownedChampions,
        selectBuildAlly,
        selectBuildLookup,
        clearBuildLookup,
    } = useDraft();
    const { setCurrentDraftView } = useDraftView();
    const { pickType } = useGameMode();
    const { config } = useUser();
    const { isMobileLayout } = useMedia();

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

    const baseSortedChampions = createMemo(() =>
        listSortedAramChampions(aramDataset(), aramDataset30Days()),
    );

    const hasAnyAramStats = () =>
        Object.keys(aramDataset()?.championData ?? {}).length > 0 ||
        Object.keys(aramDataset30Days()?.championData ?? {}).length > 0;

    const displayedChampions = createMemo(() => {
        const query = searchQuery().trim();
        const base = baseSortedChampions();
        const filtered = query
            ? base.filter((c) =>
                  championMatchesSearch({ name: c.name, id: c.id }, query),
              )
            : [...base];

        const field = sortField();
        const dir = sortDir();
        const mult = dir === "asc" ? 1 : -1;

        filtered.sort((a, b) => {
            if (field === "name") {
                return a.name.localeCompare(b.name) * mult;
            }
            if (a.winrate !== b.winrate) {
                return (a.winrate - b.winrate) * mult;
            }
            if (b.pickrate !== a.pickrate) {
                return b.pickrate - a.pickrate;
            }
            return a.name.localeCompare(b.name);
        });

        return applyUnownedPlacement(
            filtered,
            ownedChampions(),
            config.unownedPlacement,
        );
    });

    const toggleSort = (field: SortField) => {
        if (sortField() === field) {
            setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
            return;
        }
        setSortField(field);
        setSortDir(field === "winrate" ? "desc" : "asc");
    };

    const getSortArrow = (field: SortField) => {
        if (sortField() !== field) return null;
        return sortDir() === "asc" ? "▲" : "▼";
    };

    const mobileAllyEstimate = createMemo(() =>
        estimateAramTeamWinrate(
            allyTeam.map((p) => p.championKey),
            aramDataset(),
            aramDataset30Days(),
        ),
    );

    const mobileOpponentEstimate = createMemo(() =>
        estimateAramTeamWinrate(
            opponentTeam.map((p) => p.championKey),
            aramDataset(),
            aramDataset30Days(),
        ),
    );

    const openChampionBuild = (
        championKey: string,
        status: AramManualChampionStatus,
    ) => {
        if (status === "ally_picked") {
            selectBuildAlly(championKey);
            clearBuildLookup();
        } else {
            selectBuildLookup(championKey);
        }
        setCurrentDraftView({ type: "builds" });
    };

    return (
        <Show
            when={hasAnyAramStats()}
            fallback={
                <div class="flex-1 min-h-full flex items-center justify-center p-6">
                    <Show
                        when={isAramLoading()}
                        fallback={
                            <div class="bg-[#101218] border border-white/[0.06] rounded-xl px-8 py-8 max-w-md w-full text-center shadow-2xl">
                                <h2 class="text-base font-semibold text-zinc-100">
                                    ARAM Data Currently Unavailable
                                </h2>
                                <p class="text-xs text-zinc-400 mt-2 leading-relaxed">
                                    {isAramError()
                                        ? "Could not load Classic ARAM stats and builds right now. SR Draft and History remain fully functional."
                                        : "Classic ARAM datasets are not published yet for this patch."}
                                </p>
                            </div>
                        }
                    >
                        <div class="flex flex-col items-center gap-3">
                            <LoadingIcon class="animate-spin h-8 w-8 text-sky-400" />
                            <span class="text-xs text-zinc-400">
                                Loading Classic ARAM data…
                            </span>
                        </div>
                    </Show>
                </div>
            }
        >
            <div class="py-3 lg:py-4 px-4 xl:px-6 flex-1 min-h-0 overflow-hidden flex flex-col">
                <div class="max-w-[1060px] mx-auto w-full flex-1 min-h-0 flex flex-col">
                    {/* Narrow viewport compact Est. WR strip */}
                    <Show when={isMobileLayout()}>
                        <div class="mb-2.5 rounded-xl bg-[#101218] border border-white/[0.06] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                            <div class="flex items-center gap-2">
                                <span class="text-sky-400 font-medium">
                                    Ally
                                </span>
                                <span
                                    class={cn(
                                        "font-semibold tabular-nums",
                                        getWinrateColor(
                                            mobileAllyEstimate()
                                                .estimatedWinrate,
                                        ),
                                    )}
                                >
                                    {formatPct(
                                        mobileAllyEstimate().estimatedWinrate,
                                    )}
                                </span>
                            </div>
                            <span class="text-zinc-600">vs</span>
                            <div class="flex items-center gap-2">
                                <span
                                    class={cn(
                                        "font-semibold tabular-nums",
                                        getWinrateColor(
                                            mobileOpponentEstimate()
                                                .estimatedWinrate,
                                        ),
                                    )}
                                >
                                    {formatPct(
                                        mobileOpponentEstimate()
                                            .estimatedWinrate,
                                    )}
                                </span>
                                <span class="text-red-400 font-medium">
                                    Opponent
                                </span>
                            </div>
                        </div>
                    </Show>

                    {/* Search + ARAM Mode Pill */}
                    <div class="mb-3 min-h-[44px] flex flex-wrap items-center justify-between gap-2">
                        <div class="flex rounded-lg flex-1 min-w-[200px]">
                            <div class="relative flex grow items-center h-9 rounded-lg border border-white/[0.11] focus-within:border-white/25 bg-[#171A23] px-2.5 gap-2 transition-colors">
                                <Icon
                                    path={magnifyingGlass}
                                    class="h-4 w-4 text-zinc-400 shrink-0 pointer-events-none"
                                    aria-hidden="true"
                                />
                                <input
                                    ref={searchInputEl}
                                    type="text"
                                    value={searchQuery()}
                                    onInput={(e) =>
                                        setSearchQuery(e.currentTarget.value)
                                    }
                                    placeholder="Search ARAM champion…"
                                    class="text-sm bg-transparent placeholder:text-zinc-500 text-gray-100 focus:outline-none flex-1 min-w-0"
                                />
                                <Show when={searchQuery().length > 0}>
                                    <button
                                        type="button"
                                        aria-label="Clear champion search"
                                        onClick={() => setSearchQuery("")}
                                        class="p-0.5 rounded text-zinc-400 hover:text-zinc-100 transition shrink-0"
                                    >
                                        <Icon path={xMark} class="w-4 h-4" />
                                    </button>
                                </Show>
                            </div>
                        </div>

                        <div class="flex items-center gap-2 shrink-0">
                            <span class="px-2 py-1 rounded-md bg-[#142033] border border-sky-400/35 text-xs font-medium text-sky-200 leading-none">
                                ARAM · {formatPickTypeBadge(pickType())}
                            </span>
                            <span class="text-xs text-zinc-400 tabular-nums">
                                {displayedChampions().length} champs
                            </span>
                        </div>
                    </div>

                    {/* Pure ARAM Champion Grid */}
                    <div class="flex-1 min-h-0 rounded-xl border border-white/[0.06] bg-[#101218] overflow-auto">
                        <div class="min-w-[540px]">
                            <div
                                role="row"
                                class="sticky top-0 z-20 grid items-center bg-[#101218] border-b border-white/[0.06] h-9 text-xs font-medium select-none"
                                style={{
                                    "grid-template-columns":
                                        "52px minmax(200px, 1fr) 104px 88px 110px",
                                }}
                            >
                                <div class="pl-3 text-zinc-500">#</div>

                                <button
                                    type="button"
                                    onClick={() => toggleSort("name")}
                                    class={cn(
                                        "flex items-center gap-1.5 px-2 h-full text-left transition-colors",
                                        getSortArrow("name")
                                            ? "text-gray-100"
                                            : "text-zinc-400 hover:text-zinc-200",
                                    )}
                                >
                                    <span>Champion</span>
                                    <Show when={getSortArrow("name")}>
                                        {(arrow) => (
                                            <span class="text-[10px] leading-none">
                                                {arrow()}
                                            </span>
                                        )}
                                    </Show>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => toggleSort("winrate")}
                                    class={cn(
                                        "flex items-center justify-end gap-1 px-2 h-full text-right transition-colors",
                                        getSortArrow("winrate")
                                            ? "text-gray-100"
                                            : "text-zinc-400 hover:text-zinc-200",
                                    )}
                                >
                                    <Show when={getSortArrow("winrate")}>
                                        {(arrow) => (
                                            <span class="text-[10px] leading-none">
                                                {arrow()}
                                            </span>
                                        )}
                                    </Show>
                                    <span>ARAM WR</span>
                                </button>

                                <div class="px-2 text-right text-zinc-400">
                                    Pickrate
                                </div>

                                <div class="px-3 text-right text-zinc-400">
                                    Damage
                                </div>
                            </div>

                            <Show
                                when={displayedChampions().length > 0}
                                fallback={
                                    <div class="py-10 text-center text-sm text-zinc-500">
                                        No results
                                    </div>
                                }
                            >
                                <For each={displayedChampions()}>
                                    {(champ, idx) => {
                                        const status = () =>
                                            getAramManualChampionStatus({
                                                championKey: champ.championKey,
                                                pickType: pickType(),
                                                allyTeam,
                                                opponentTeam,
                                                allyBans: bans.ally,
                                                opponentBans: bans.opponent,
                                            });
                                        const statusPill = () =>
                                            getStatusPill(status());

                                        return (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    openChampionBuild(
                                                        champ.championKey,
                                                        status(),
                                                    )
                                                }
                                                class={cn(
                                                    "w-full h-[50px] grid items-center border-b border-white/[0.04] hover:bg-[#171A23] transition-colors text-left cursor-pointer",
                                                    (status() !== "available" ||
                                                        champ.isUnowned) &&
                                                        "opacity-50",
                                                )}
                                                style={{
                                                    "grid-template-columns":
                                                        "52px minmax(200px, 1fr) 104px 88px 110px",
                                                }}
                                                // @ts-ignore
                                                use:tooltip={{
                                                    content: () =>
                                                        champ.isUnowned
                                                            ? `${champ.name} — Not owned · Click to inspect ARAM build`
                                                            : `Click to inspect ${champ.name} ARAM build`,
                                                }}
                                            >
                                                <div class="pl-3 text-xs text-zinc-500 tabular-nums">
                                                    {idx() + 1}
                                                </div>

                                                <div class="flex items-center gap-2.5 px-2 min-w-0">
                                                    <div class="relative shrink-0">
                                                        <ChampionIcon
                                                            championKey={
                                                                champ.championKey
                                                            }
                                                            size={34}
                                                            class={cn(
                                                                "rounded-md shrink-0",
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
                                                    <span class="text-sm font-medium text-zinc-100 truncate">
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
                                                        <span class="text-[10px] font-medium px-1 py-0.5 rounded bg-amber-400/10 border border-amber-400/20 text-amber-300/85 leading-none shrink-0">
                                                            30D
                                                        </span>
                                                    </Show>
                                                    <Show when={statusPill()}>
                                                        {(pill) => (
                                                            <span
                                                                class={cn(
                                                                    "px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none shrink-0",
                                                                    pill()
                                                                        .classes,
                                                                )}
                                                            >
                                                                {pill().label}
                                                            </span>
                                                        )}
                                                    </Show>
                                                </div>

                                                <div
                                                    class={cn(
                                                        "px-2 text-right text-[13px] font-semibold tabular-nums",
                                                        getWinrateColor(
                                                            champ.winrate,
                                                        ),
                                                    )}
                                                >
                                                    {formatPct(champ.winrate)}
                                                </div>

                                                <div class="px-2 text-right text-[13px] text-zinc-400 tabular-nums">
                                                    {formatPct(champ.pickrate)}
                                                </div>

                                                <div class="px-3 flex justify-end">
                                                    <span
                                                        class={cn(
                                                            "px-1.5 py-0.5 rounded border text-[10px] font-medium leading-none",
                                                            getDamageBadgeClass(
                                                                champ.breakdown,
                                                            ),
                                                        )}
                                                    >
                                                        {getDamageLabel(
                                                            champ.breakdown,
                                                        )}
                                                    </span>
                                                </div>
                                            </button>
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
