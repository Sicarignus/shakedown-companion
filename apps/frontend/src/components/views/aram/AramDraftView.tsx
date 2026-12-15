import { Component, For, Show, createMemo, createSignal } from "solid-js";
import { Icon } from "solid-heroicons";
import { magnifyingGlass, xMark } from "solid-heroicons/solid-mini";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useDraftView } from "../../../contexts/DraftViewContext";
import { ClientState, useLolClient } from "../../../contexts/LolClientContext";
import { tooltip } from "../../../directives/tooltip";
import {
    type ChampionDamageBreakdown,
    computeAramTeamDamageBalance,
    listSortedAramChampions,
    rankAramBenchChampions,
    resolveAramChampionStats,
} from "../../../utils/aramBench";
import { championMatchesSearch } from "../../../utils/search";
import { cn } from "../../../utils/style";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { LoadingIcon } from "../../icons/LoadingIcon";
// eslint-disable-next-line
tooltip;

function formatPct(value: number, decimals = 1) {
    return `${(value * 100).toFixed(decimals)}%`;
}

function formatCompactGames(games: number) {
    if (games >= 1000) {
        return `${(games / 1000).toFixed(1)}k`;
    }
    return String(Math.max(0, Math.round(games)));
}

function getAramWinrateColor(winrate: number) {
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
    if (upper === "B") {
        return "bg-[#171A23] border-white/[0.1] text-zinc-300";
    }
    return "bg-[#171A23] border-white/[0.08] text-zinc-400";
}

function DamageProfilePill(props: { breakdown: ChampionDamageBreakdown }) {
    const label = () => {
        if (props.breakdown.rawTotal <= 0) return "—";
        if (props.breakdown.dominantType === "physical") {
            return `AD ${Math.round(props.breakdown.physicalShare * 100)}%`;
        }
        if (props.breakdown.dominantType === "magic") {
            return `AP ${Math.round(props.breakdown.magicShare * 100)}%`;
        }
        if (props.breakdown.dominantType === "true") {
            return `True ${Math.round(props.breakdown.trueShare * 100)}%`;
        }
        return "Mix";
    };

    const pillClass = () => {
        if (props.breakdown.dominantType === "physical") {
            return "text-amber-300 border-amber-400/25 bg-amber-500/10";
        }
        if (props.breakdown.dominantType === "magic") {
            return "text-indigo-300 border-indigo-400/25 bg-indigo-500/10";
        }
        return "text-zinc-300 border-white/[0.08] bg-[#171A23]";
    };

    return (
        <div class="inline-flex items-center gap-2 min-w-0">
            <Show when={props.breakdown.rawTotal > 0}>
                <div class="w-14 h-1.5 rounded-full overflow-hidden bg-[#171A23] hidden sm:flex shrink-0">
                    <div
                        class="h-full bg-amber-400"
                        style={{
                            width: `${props.breakdown.physicalShare * 100}%`,
                        }}
                    />
                    <div
                        class="h-full bg-indigo-400"
                        style={{
                            width: `${props.breakdown.magicShare * 100}%`,
                        }}
                    />
                    <div
                        class="h-full bg-zinc-200"
                        style={{
                            width: `${props.breakdown.trueShare * 100}%`,
                        }}
                    />
                </div>
            </Show>
            <span
                class={cn(
                    "px-1.5 py-0.5 rounded border text-[10px] font-medium tabular-nums leading-none whitespace-nowrap",
                    pillClass(),
                )}
            >
                {label()}
            </span>
        </div>
    );
}

export const AramDraftView: Component = () => {
    const {
        dataset,
        aramDataset,
        aramDataset30Days,
        isAramLoading,
        isAramError,
    } = useDataset();
    const {
        allyTeam,
        autoSelfChampionKey,
        selectBuildAlly,
        selectBuildLookup,
    } = useDraft();
    const { setCurrentDraftView } = useDraftView();
    const {
        clientState,
        benchEnabled,
        benchChampions,
        localPlayerSlotIndex,
    } = useLolClient();

    const [searchQuery, setSearchQuery] = createSignal("");

    const allyPicks = createMemo(() => {
        const primary = aramDataset();
        const fallback30 = aramDataset30Days();
        const srFallback = dataset();
        const localIdx = localPlayerSlotIndex();
        const selfKey = autoSelfChampionKey();

        return allyTeam
            .map((pick, index) => {
                const key = pick.championKey;
                if (!key) return undefined;
                const resolved = resolveAramChampionStats(
                    key,
                    primary,
                    fallback30,
                );
                const srChamp = srFallback?.championData[key];
                return {
                    slotIndex: index,
                    championKey: key,
                    name: resolved?.stats.name ?? srChamp?.name ?? key,
                    tier: resolved?.stats.tier,
                    winrate: resolved?.stats.winrate,
                    used30DayData: resolved?.used30DayData ?? false,
                    breakdown: resolved?.breakdown,
                    isSelf:
                        localIdx === index ||
                        (localIdx === -1 && selfKey !== undefined && selfKey === key),
                };
            })
            .filter((p): p is NonNullable<typeof p> => p !== undefined);
    });

    const hasAllyLobby = () => allyPicks().length > 0;
    const hasAnyAramStats = () =>
        Object.keys(aramDataset()?.championData ?? {}).length > 0 ||
        Object.keys(aramDataset30Days()?.championData ?? {}).length > 0;

    const teamBalance = createMemo(() =>
        computeAramTeamDamageBalance(
            allyPicks().map((p) => p.championKey),
            aramDataset(),
            aramDataset30Days(),
        ),
    );

    const rankedBench = createMemo(() =>
        rankAramBenchChampions({
            benchChampions: benchChampions(),
            allyChampKeys: allyPicks().map((p) => p.championKey),
            aramDataset: aramDataset(),
            aramDataset30Days: aramDataset30Days(),
        }),
    );

    const allSortedChampions = createMemo(() =>
        listSortedAramChampions(aramDataset(), aramDataset30Days()),
    );

    const filteredChampions = createMemo(() => {
        const query = searchQuery().trim();
        const all = allSortedChampions();
        if (!query) return all;
        return all.filter((champ) =>
            championMatchesSearch({ name: champ.name, id: champ.id }, query),
        );
    });

    const openAllyInBuilds = (championKey: string) => {
        selectBuildAlly(championKey);
        setCurrentDraftView({ type: "builds" });
    };

    const openChampionLookupInBuilds = (championKey: string) => {
        selectBuildLookup(championKey);
        setCurrentDraftView({ type: "builds" });
    };

    const physPctRounded = () => Math.round(teamBalance().physicalPct * 100);
    const magicPctRounded = () => Math.round(teamBalance().magicPct * 100);
    const truePctRounded = () =>
        teamBalance().validChampions > 0
            ? Math.max(0, 100 - physPctRounded() - magicPctRounded())
            : 0;

    return (
        <div class="max-w-[1120px] mx-auto w-full px-4 xl:px-6 py-4 space-y-4">
            <Show
                when={!(!hasAllyLobby() && !hasAnyAramStats())}
                fallback={
                    <Show
                        when={isAramLoading()}
                        fallback={
                            <div class="bg-[#101218] border border-white/[0.06] rounded-xl px-6 py-12 text-center max-w-lg mx-auto my-8">
                                <div class="text-sm font-semibold text-zinc-200">
                                    ARAM Dataset Unavailable
                                </div>
                                <p class="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                                    {isAramError()
                                        ? "Could not load Classic ARAM dataset files right now. Summoner's Rift remains unaffected."
                                        : "Classic ARAM statistics have not loaded yet."}
                                </p>
                            </div>
                        }
                    >
                        <div class="flex flex-col items-center justify-center py-20 gap-3 text-zinc-400">
                            <LoadingIcon class="animate-spin h-8 w-8" />
                            <span class="text-xs font-medium">
                                Loading Classic ARAM dataset…
                            </span>
                        </div>
                    </Show>
                }
            >
                <Show
                    when={hasAllyLobby()}
                    fallback={
                        /* Zustand B: Manueller ARAM-Modus (durchsuchbare ARAM-Champion-Liste nach WR sortiert) */
                        <>
                            <div class="bg-[#101218] border border-white/[0.06] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <div class="flex items-center gap-2">
                                        <span class="px-2 py-0.5 rounded bg-[#142033] border border-sky-400/35 text-[11px] font-medium text-sky-200 leading-none">
                                            ARAM
                                        </span>
                                        <h2 class="text-base font-semibold text-zinc-100 leading-none">
                                            Classic ARAM Tier List
                                        </h2>
                                    </div>
                                    <p class="text-xs text-zinc-400 mt-1.5">
                                        {filteredChampions().length} champions
                                        sorted by ARAM winrate · Click any
                                        champion to open builds
                                    </p>
                                </div>

                                <div class="w-full sm:w-72 shrink-0">
                                    <div class="flex items-center gap-2 h-9 rounded-lg bg-[#171A23] border border-white/[0.11] hover:border-white/[0.18] focus-within:border-sky-400/50 px-3 transition-colors">
                                        <Icon
                                            path={magnifyingGlass}
                                            class="w-4 h-4 text-zinc-400 shrink-0"
                                        />
                                        <input
                                            type="text"
                                            value={searchQuery()}
                                            placeholder="Search ARAM champion…"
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
                                                onClick={() =>
                                                    setSearchQuery("")
                                                }
                                                class="p-0.5 rounded text-zinc-400 hover:text-zinc-100 transition shrink-0"
                                            >
                                                <Icon
                                                    path={xMark}
                                                    class="w-3.5 h-3.5"
                                                />
                                            </button>
                                        </Show>
                                    </div>
                                </div>
                            </div>

                            <div class="bg-[#101218] border border-white/[0.06] rounded-xl overflow-hidden">
                                <Show
                                    when={filteredChampions().length > 0}
                                    fallback={
                                        <div class="px-6 py-12 text-center">
                                            <p class="text-xs text-zinc-400">
                                                No ARAM champions found matching
                                                &ldquo;{searchQuery().trim()}
                                                &rdquo;.
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setSearchQuery("")
                                                }
                                                class="mt-3 px-3 py-1.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors"
                                            >
                                                Clear Search
                                            </button>
                                        </div>
                                    }
                                >
                                    <div class="divide-y divide-white/[0.05]">
                                        <div class="grid grid-cols-[36px_minmax(0,1.4fr)_52px_68px_minmax(90px,0.8fr)] sm:grid-cols-[44px_minmax(0,1.4fr)_64px_86px_84px_minmax(120px,0.9fr)] gap-3 px-4 py-2 text-[11px] font-medium text-zinc-500 uppercase tracking-wider bg-[#0C0E14]/70">
                                            <span>#</span>
                                            <span>Champion</span>
                                            <span class="text-center">Tier</span>
                                            <span class="text-right">WR</span>
                                            <span class="text-right hidden sm:block">
                                                Pickrate
                                            </span>
                                            <span class="text-right">
                                                Damage
                                            </span>
                                        </div>

                                        <For each={filteredChampions()}>
                                            {(champ, idx) => (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        openChampionLookupInBuilds(
                                                            champ.championKey,
                                                        )
                                                    }
                                                    class="w-full grid grid-cols-[36px_minmax(0,1.4fr)_52px_68px_minmax(90px,0.8fr)] sm:grid-cols-[44px_minmax(0,1.4fr)_64px_86px_84px_minmax(120px,0.9fr)] gap-3 items-center px-4 py-2.5 text-left hover:bg-[#171A23] transition-colors cursor-pointer"
                                                >
                                                    <span class="text-xs text-zinc-500 tabular-nums">
                                                        {idx() + 1}
                                                    </span>

                                                    <div class="flex items-center gap-2.5 min-w-0">
                                                        <ChampionIcon
                                                            championKey={
                                                                champ.championKey
                                                            }
                                                            size={30}
                                                            class="rounded shrink-0"
                                                        />
                                                        <span class="text-[13px] font-medium text-zinc-100 truncate">
                                                            {champ.name}
                                                        </span>
                                                        <Show
                                                            when={
                                                                champ.used30DayData
                                                            }
                                                        >
                                                            <span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-400/10 border border-amber-400/20 text-amber-300/85 leading-none shrink-0">
                                                                30D
                                                            </span>
                                                        </Show>
                                                    </div>

                                                    <div class="flex justify-center">
                                                        <Show
                                                            when={champ.tier}
                                                            fallback={
                                                                <span class="text-xs text-zinc-600">
                                                                    —
                                                                </span>
                                                            }
                                                        >
                                                            <span
                                                                class={cn(
                                                                    "px-1.5 py-0.5 rounded border text-[11px] font-semibold leading-none",
                                                                    getTierBadgeClasses(
                                                                        champ.tier,
                                                                    ),
                                                                )}
                                                            >
                                                                {champ.tier}
                                                            </span>
                                                        </Show>
                                                    </div>

                                                    <div class="text-right tabular-nums">
                                                        <span
                                                            class={cn(
                                                                "text-[13px] font-semibold",
                                                                getAramWinrateColor(
                                                                    champ.winrate,
                                                                ),
                                                            )}
                                                        >
                                                            {formatPct(
                                                                champ.winrate,
                                                            )}
                                                        </span>
                                                    </div>

                                                    <div class="text-right text-xs text-zinc-400 tabular-nums hidden sm:block">
                                                        {formatPct(
                                                            champ.pickrate,
                                                        )}
                                                    </div>

                                                    <div class="flex justify-end">
                                                        <DamageProfilePill
                                                            breakdown={
                                                                champ.breakdown
                                                            }
                                                        />
                                                    </div>
                                                </button>
                                            )}
                                        </For>
                                    </div>
                                </Show>
                            </div>
                        </>
                    }
                >
                    {/* Zustand A: Aktive ARAM Lobby / Champ Select (5er-Team + Damage Balance + Live-Bank) */}
                    <Show when={!hasAnyAramStats()}>
                        <div class="rounded-xl bg-[#101218] border border-amber-400/20 px-4 py-2.5 text-xs text-amber-300/90">
                            {isAramLoading()
                                ? "Loading ARAM winrates and damage profiles…"
                                : "ARAM stats dataset unavailable — live team & bench IDs shown without winrate ranking."}
                        </div>
                    </Show>

                    {/* Eigenes 5er-Team + Damage-Balance-Balken */}
                    <section class="bg-[#101218] border border-white/[0.06] rounded-xl p-4 space-y-4">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="flex items-center gap-2">
                                <span class="px-2 py-0.5 rounded bg-[#142033] border border-sky-400/35 text-[11px] font-medium text-sky-200 leading-none">
                                    ARAM
                                </span>
                                <h2 class="text-sm font-semibold text-zinc-100">
                                    Your Team ({allyPicks().length}/5)
                                </h2>
                            </div>
                            <span class="text-xs text-zinc-400">
                                Click any champion to open ARAM builds
                            </span>
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                            <For each={allyPicks()}>
                                {(ally) => (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            openAllyInBuilds(ally.championKey)
                                        }
                                        class={cn(
                                            "flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-colors cursor-pointer min-w-0",
                                            ally.isSelf
                                                ? "bg-[#121D2E] hover:bg-[#17263D] border-sky-400/45"
                                                : "bg-[#0C0E14] hover:bg-[#171A23] border-white/[0.06] hover:border-white/[0.14]",
                                        )}
                                    >
                                        <ChampionIcon
                                            championKey={ally.championKey}
                                            size={34}
                                            class="rounded shrink-0"
                                        />
                                        <div class="min-w-0 flex-1 space-y-1">
                                            <div class="flex items-center gap-1.5 min-w-0">
                                                <span class="text-xs font-semibold text-zinc-100 truncate">
                                                    {ally.name}
                                                </span>
                                                <Show when={ally.isSelf}>
                                                    <span class="px-1 py-0.5 rounded bg-sky-400/15 text-[9px] font-semibold text-sky-300 leading-none shrink-0">
                                                        YOU
                                                    </span>
                                                </Show>
                                            </div>
                                            <div class="flex items-center gap-1.5 min-w-0">
                                                <Show
                                                    when={
                                                        ally.winrate !==
                                                        undefined
                                                    }
                                                >
                                                    <span
                                                        class={cn(
                                                            "text-xs font-semibold tabular-nums leading-none",
                                                            getAramWinrateColor(
                                                                ally.winrate!,
                                                            ),
                                                        )}
                                                    >
                                                        {formatPct(
                                                            ally.winrate!,
                                                        )}
                                                    </span>
                                                </Show>
                                                <Show when={ally.breakdown}>
                                                    {(bd) => (
                                                        <span
                                                            class={cn(
                                                                "text-[10px] font-medium leading-none",
                                                                bd().dominantType ===
                                                                    "physical"
                                                                    ? "text-amber-300"
                                                                    : bd().dominantType ===
                                                                        "magic"
                                                                      ? "text-indigo-300"
                                                                      : "text-zinc-400",
                                                            )}
                                                        >
                                                            {bd().dominantType ===
                                                            "physical"
                                                                ? "AD"
                                                                : bd().dominantType ===
                                                                    "magic"
                                                                  ? "AP"
                                                                  : "Mix"}
                                                        </span>
                                                    )}
                                                </Show>
                                                <Show when={ally.used30DayData}>
                                                    <span class="text-[9px] text-amber-300/80 leading-none">
                                                        30D
                                                    </span>
                                                </Show>
                                            </div>
                                        </div>
                                    </button>
                                )}
                            </For>
                        </div>

                        {/* Team Damage Balance Balken */}
                        <Show when={teamBalance().validChampions > 0}>
                            <div class="pt-2 border-t border-white/[0.06] space-y-2">
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                    <div class="flex items-center gap-2">
                                        <span class="text-xs font-medium text-zinc-300">
                                            Team Damage Balance
                                        </span>
                                        <Show
                                            when={teamBalance().skewLabel}
                                            fallback={
                                                <span class="px-2 py-0.5 rounded bg-[#171A23] border border-white/[0.08] text-[11px] text-zinc-400 leading-none">
                                                    Balanced
                                                </span>
                                            }
                                        >
                                            {(label) => (
                                                <span
                                                    class={cn(
                                                        "px-2 py-0.5 rounded border text-[11px] font-medium leading-none",
                                                        teamBalance()
                                                            .neededType ===
                                                            "magic"
                                                            ? "bg-indigo-500/15 border-indigo-400/35 text-indigo-300"
                                                            : "bg-amber-500/15 border-amber-400/35 text-amber-300",
                                                    )}
                                                >
                                                    {label()}
                                                </span>
                                            )}
                                        </Show>
                                    </div>

                                    <div class="flex items-center gap-3 text-xs font-medium tabular-nums">
                                        <span class="text-amber-300">
                                            Phys {physPctRounded()}%
                                        </span>
                                        <span class="text-indigo-300">
                                            Magic {magicPctRounded()}%
                                        </span>
                                        <span class="text-zinc-200">
                                            True {truePctRounded()}%
                                        </span>
                                    </div>
                                </div>

                                <div class="h-2 w-full rounded-full overflow-hidden bg-[#171A23] flex">
                                    <Show when={physPctRounded() > 0}>
                                        <div
                                            class="h-full bg-amber-400 transition-[width] duration-300"
                                            style={{
                                                width: `${teamBalance().physicalPct * 100}%`,
                                            }}
                                        />
                                    </Show>
                                    <Show when={magicPctRounded() > 0}>
                                        <div
                                            class="h-full bg-indigo-400 transition-[width] duration-300"
                                            style={{
                                                width: `${teamBalance().magicPct * 100}%`,
                                            }}
                                        />
                                    </Show>
                                    <Show when={truePctRounded() > 0}>
                                        <div
                                            class="h-full bg-zinc-200 transition-[width] duration-300"
                                            style={{
                                                width: `${teamBalance().truePct * 100}%`,
                                            }}
                                        />
                                    </Show>
                                </div>
                            </div>
                        </Show>
                    </section>

                    {/* Live Bench Section */}
                    <section class="bg-[#101218] border border-white/[0.06] rounded-xl overflow-hidden">
                        <div class="px-4 py-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h3 class="text-sm font-semibold text-zinc-100">
                                    Benchmaxxing
                                    <Show
                                        when={
                                            clientState() ===
                                            ClientState.InChampSelect
                                        }
                                    >
                                        <span class="ml-2 text-xs font-normal text-zinc-400 tabular-nums">
                                            ({rankedBench().entries.length} on
                                            bench)
                                        </span>
                                    </Show>
                                </h3>
                                <p class="text-xs text-zinc-400 mt-0.5">
                                    Ranked by true ARAM winrate + capped team
                                    damage balance bonus
                                </p>
                            </div>
                        </div>

                        <Show
                            when={clientState() === ClientState.InChampSelect}
                            fallback={
                                <div class="px-6 py-8 text-center space-y-2.5">
                                    <p class="text-xs text-zinc-400">
                                        Champ Select has ended and your ARAM
                                        match is active.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setCurrentDraftView({
                                                type: "builds",
                                            })
                                        }
                                        class="px-3.5 py-1.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors"
                                    >
                                        Open ARAM Builds
                                    </button>
                                </div>
                            }
                        >
                            <Show
                                when={
                                    benchEnabled() &&
                                    rankedBench().entries.length > 0
                                }
                                fallback={
                                    <div class="px-6 py-10 text-center">
                                        <p class="text-sm font-medium text-zinc-300">
                                            Bench is currently empty
                                        </p>
                                        <p class="text-xs text-zinc-400 mt-1">
                                            Available picks appear here as soon
                                            as allies swap or reroll.
                                        </p>
                                    </div>
                                }
                            >
                                <div class="divide-y divide-white/[0.05]">
                                    <div class="grid grid-cols-[36px_minmax(0,1.4fr)_72px_minmax(90px,0.8fr)] sm:grid-cols-[40px_minmax(0,1.4fr)_80px_84px_minmax(115px,0.9fr)] gap-3 px-4 py-2 text-[11px] font-medium text-zinc-500 uppercase tracking-wider bg-[#0C0E14]/70">
                                        <span>#</span>
                                        <span>Bench Champion</span>
                                        <span class="text-right">WR</span>
                                        <span class="text-right hidden sm:block">
                                            Pickrate
                                        </span>
                                        <span class="text-right">Damage</span>
                                    </div>

                                    <For each={rankedBench().entries}>
                                        {(entry, idx) => (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    openChampionLookupInBuilds(
                                                        entry.championKey,
                                                    )
                                                }
                                                class="w-full grid grid-cols-[36px_minmax(0,1.4fr)_72px_minmax(90px,0.8fr)] sm:grid-cols-[40px_minmax(0,1.4fr)_80px_84px_minmax(115px,0.9fr)] gap-3 items-center px-4 py-2.5 text-left hover:bg-[#171A23] transition-colors cursor-pointer"
                                            >
                                                <span class="text-xs text-zinc-500 tabular-nums">
                                                    {idx() + 1}
                                                </span>

                                                <div class="flex items-center gap-2.5 min-w-0">
                                                    <ChampionIcon
                                                        championKey={
                                                            entry.championKey
                                                        }
                                                        size={30}
                                                        class="rounded shrink-0"
                                                    />
                                                    <span class="text-[13px] font-medium text-zinc-100 truncate">
                                                        {entry.name}
                                                    </span>
                                                    <Show
                                                        when={
                                                            entry.balanceBadge
                                                        }
                                                    >
                                                        {(badge) => (
                                                            <span
                                                                class={cn(
                                                                    "px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none shrink-0",
                                                                    badge() ===
                                                                        "+AP"
                                                                        ? "bg-indigo-500/15 border-indigo-400/35 text-indigo-300"
                                                                        : "bg-amber-500/15 border-amber-400/35 text-amber-300",
                                                                )}
                                                                // @ts-ignore
                                                                use:tooltip={{
                                                                    content: () =>
                                                                        badge() ===
                                                                        "+AP"
                                                                            ? "Recommended AP pick to balance your AD-heavy team"
                                                                            : "Recommended AD pick to balance your AP-heavy team",
                                                                }}
                                                            >
                                                                {badge()}
                                                            </span>
                                                        )}
                                                    </Show>
                                                    <Show when={entry.tier}>
                                                        <span
                                                            class={cn(
                                                                "px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none shrink-0 hidden md:inline-block",
                                                                getTierBadgeClasses(
                                                                    entry.tier,
                                                                ),
                                                            )}
                                                        >
                                                            {entry.tier}
                                                        </span>
                                                    </Show>
                                                    <Show
                                                        when={
                                                            entry.used30DayData
                                                        }
                                                    >
                                                        <span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-400/10 border border-amber-400/20 text-amber-300/85 leading-none shrink-0">
                                                            30D
                                                        </span>
                                                    </Show>
                                                </div>

                                                <div class="text-right tabular-nums">
                                                    <Show
                                                        when={entry.hasStats}
                                                        fallback={
                                                            <span class="text-xs text-zinc-500">
                                                                —
                                                            </span>
                                                        }
                                                    >
                                                        <span
                                                            class={cn(
                                                                "text-[13px] font-semibold",
                                                                getAramWinrateColor(
                                                                    entry.winrate,
                                                                ),
                                                            )}
                                                        >
                                                            {formatPct(
                                                                entry.winrate,
                                                            )}
                                                        </span>
                                                    </Show>
                                                </div>

                                                <div class="text-right text-xs text-zinc-400 tabular-nums hidden sm:block">
                                                    <Show
                                                        when={entry.hasStats}
                                                        fallback="—"
                                                    >
                                                        {formatPct(
                                                            entry.pickrate,
                                                        )}{" "}
                                                        <span class="text-zinc-500">
                                                            (
                                                            {formatCompactGames(
                                                                entry.games,
                                                            )}
                                                            )
                                                        </span>
                                                    </Show>
                                                </div>

                                                <div class="flex justify-end">
                                                    <DamageProfilePill
                                                        breakdown={
                                                            entry.breakdown
                                                        }
                                                    />
                                                </div>
                                            </button>
                                        )}
                                    </For>
                                </div>
                            </Show>
                        </Show>
                    </section>
                </Show>
            </Show>
        </div>
    );
};
