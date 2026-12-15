import { For, Show, createMemo, createSignal } from "solid-js";
import type {
    AnalyzeDuoResult,
    AnalyzeMatchupResult,
    DraftResult,
} from "@shakedown/core/src/draft/analysis";
import {
    formatSignedDelta,
    ratingToDeltaScore,
} from "@shakedown/core/src/draft/analysis-view";
import type { Team } from "@shakedown/core/src/models/Team";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { tooltip } from "../../../directives/tooltip";
import { cn } from "../../../utils/style";
import { Dialog } from "../../common/Dialog";
import { HoverBadge } from "../../common/HoverBadge";
import { WinrateDecompositionDialog } from "../../dialogs/WinrateDecompositionDialog";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
// eslint-disable-next-line
tooltip;

type Props = {
    analysis: DraftResult | undefined;
    onClickChampion?: (team: Team, championKey: string) => void;
};

type MatchupFilter = "all" | "lane" | "cross";

const LOW_SAMPLE_GAMES = 1000;

function LowSamplePill() {
    return (
        <span
            class="px-1.5 py-0.5 rounded text-[10px] font-medium leading-none text-amber-300/80 bg-amber-400/10 border border-amber-400/20 shrink-0 cursor-default"
            // @ts-ignore
            use:tooltip={{
                content:
                    "Low pairwise sample size for this specific matchup — higher variance even with 30D stabilization.",
            }}
        >
            Low sample
        </span>
    );
}

function DivergingMatchupBar(props: { delta: number; maxAbs: number }) {
    const halfPct = () =>
        props.maxAbs > 0
            ? Math.min(50, (Math.abs(props.delta) / props.maxAbs) * 50)
            : 0;
    const isAlly = () => props.delta > 0.02;
    const isEnemy = () => props.delta < -0.02;

    return (
        <div class="relative w-20 sm:w-28 h-1.5 rounded-full bg-white/[0.06] overflow-hidden shrink-0">
            <div class="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-white/25 z-10" />
            <Show when={isAlly()}>
                <div
                    class="absolute inset-y-0 bg-blue-500 rounded-r-full transition-all duration-200"
                    style={{ left: "50%", width: `${halfPct()}%` }}
                />
            </Show>
            <Show when={isEnemy()}>
                <div
                    class="absolute inset-y-0 bg-red-500 rounded-l-full transition-all duration-200"
                    style={{ right: "50%", width: `${halfPct()}%` }}
                />
            </Show>
        </div>
    );
}

function DivergingSynergyBar(props: { delta: number; maxAbs: number }) {
    const halfPct = () =>
        props.maxAbs > 0
            ? Math.min(50, (Math.abs(props.delta) / props.maxAbs) * 50)
            : 0;
    const isPositive = () => props.delta > 0.02;
    const isNegative = () => props.delta < -0.02;

    return (
        <div class="relative w-16 sm:w-24 h-1.5 rounded-full bg-white/[0.06] overflow-hidden shrink-0">
            <div class="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-white/25 z-10" />
            <Show when={isPositive()}>
                <div
                    class="absolute inset-y-0 bg-emerald-500 rounded-r-full transition-all duration-200"
                    style={{ left: "50%", width: `${halfPct()}%` }}
                />
            </Show>
            <Show when={isNegative()}>
                <div
                    class="absolute inset-y-0 bg-rose-400 rounded-l-full transition-all duration-200"
                    style={{ right: "50%", width: `${halfPct()}%` }}
                />
            </Show>
        </div>
    );
}

function matchupTextClass(delta: number) {
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.05) {
        return "text-zinc-400";
    }
    return delta > 0 ? "text-blue-400" : "text-red-400";
}

function synergyTextClass(delta: number) {
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.05) {
        return "text-zinc-400";
    }
    return delta > 0 ? "text-emerald-400" : "text-rose-400";
}

export function FullMatrixAccordion(props: Props) {
    const { dataset } = useDataset();
    const { isAllyHovered } = useDraftAnalysis();

    const [expanded, setExpanded] = createSignal(false);
    const [matchupFilter, setMatchupFilter] =
        createSignal<MatchupFilter>("all");
    const [decompositionOpen, setDecompositionOpen] = createSignal(false);
    const [chosenResult, setChosenResult] = createSignal<{
        rating: number;
        games: number;
        wins: number;
    }>();

    const champName = (key: string) => dataset()?.championData[key]?.name ?? key;

    const openDecomposition = (result: {
        rating: number;
        games: number;
        wins: number;
    }) => {
        setChosenResult({
            rating: result.rating,
            games: result.games,
            wins: result.wins,
        });
        setDecompositionOpen(true);
    };

    const allMatchups = createMemo(() => {
        const list = props.analysis?.matchupRating.matchupResults ?? [];
        return [...list].sort(
            (a, b) =>
                Math.abs(ratingToDeltaScore(b.rating)) -
                Math.abs(ratingToDeltaScore(a.rating)),
        );
    });

    const filteredMatchups = createMemo(() => {
        const mode = matchupFilter();
        return allMatchups().filter((m) => {
            if (mode === "lane") return m.roleA === m.roleB;
            if (mode === "cross") return m.roleA !== m.roleB;
            return true;
        });
    });

    const allyDuos = createMemo(() => {
        const list = props.analysis?.allyDuoRating.duoResults ?? [];
        return [...list].sort(
            (a, b) =>
                Math.abs(ratingToDeltaScore(b.rating)) -
                Math.abs(ratingToDeltaScore(a.rating)),
        );
    });

    const enemyDuos = createMemo(() => {
        const list = props.analysis?.enemyDuoRating.duoResults ?? [];
        return [...list].sort(
            (a, b) =>
                Math.abs(ratingToDeltaScore(b.rating)) -
                Math.abs(ratingToDeltaScore(a.rating)),
        );
    });

    const totalDuoCount = createMemo(
        () => allyDuos().length + enemyDuos().length,
    );

    const maxMatchupAbs = createMemo(() =>
        Math.max(
            0.5,
            ...allMatchups().map((m) => Math.abs(ratingToDeltaScore(m.rating))),
        ),
    );

    const maxDuoAbs = createMemo(() =>
        Math.max(
            0.5,
            ...allyDuos().map((d) => Math.abs(ratingToDeltaScore(d.rating))),
            ...enemyDuos().map((d) => Math.abs(ratingToDeltaScore(d.rating))),
        ),
    );

    const renderDuoColumn = (
        title: string,
        team: Team,
        duos: AnalyzeDuoResult[],
    ) => (
        <div class="flex flex-col min-w-0">
            <div class="flex items-center justify-between pb-2.5 border-b border-white/[0.06]">
                <div class="flex items-center gap-2">
                    <span
                        class={cn(
                            "w-1.5 h-3 rounded-full shrink-0",
                            team === "ally" ? "bg-blue-500" : "bg-red-500",
                        )}
                    />
                    <h4 class="text-xs font-semibold text-zinc-200">
                        {title} ({duos.length})
                    </h4>
                </div>
            </div>

            <Show
                when={duos.length > 0}
                fallback={
                    <div class="py-4 text-xs text-zinc-500">
                        Add at least 2 {team === "ally" ? "ally" : "opponent"}{" "}
                        champions to inspect team synergies.
                    </div>
                }
            >
                <div class="flex flex-col divide-y divide-white/[0.05]">
                    <For each={duos}>
                        {(duo) => {
                            const delta = () => ratingToDeltaScore(duo.rating);
                            return (
                                <div class="py-2 flex items-center justify-between gap-2.5 min-w-0 hover:bg-white/[0.015] transition-colors">
                                    <div class="flex items-center gap-1.5 min-w-0 flex-1">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    team,
                                                    duo.championKeyA,
                                                )
                                            }
                                            class={cn(
                                                "inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-100 transition-colors",
                                                team === "ally"
                                                    ? "hover:text-blue-300"
                                                    : "hover:text-red-300",
                                            )}
                                        >
                                            <RoleIcon
                                                role={duo.roleA}
                                                class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                            />
                                            <ChampionIcon
                                                championKey={duo.championKeyA}
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(duo.championKeyA)}
                                            </span>
                                        </button>

                                        <Show
                                            when={
                                                team === "ally" &&
                                                isAllyHovered(
                                                    duo.championKeyA,
                                                    duo.roleA,
                                                )
                                            }
                                        >
                                            <HoverBadge compact />
                                        </Show>

                                        <span class="text-xs text-zinc-500 shrink-0">
                                            +
                                        </span>

                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    team,
                                                    duo.championKeyB,
                                                )
                                            }
                                            class={cn(
                                                "inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-200 transition-colors",
                                                team === "ally"
                                                    ? "hover:text-blue-300"
                                                    : "hover:text-red-300",
                                            )}
                                        >
                                            <RoleIcon
                                                role={duo.roleB}
                                                class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                            />
                                            <ChampionIcon
                                                championKey={duo.championKeyB}
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(duo.championKeyB)}
                                            </span>
                                        </button>

                                        <Show
                                            when={
                                                team === "ally" &&
                                                isAllyHovered(
                                                    duo.championKeyB,
                                                    duo.roleB,
                                                )
                                            }
                                        >
                                            <HoverBadge compact />
                                        </Show>

                                        <Show
                                            when={duo.games < LOW_SAMPLE_GAMES}
                                        >
                                            <LowSamplePill />
                                        </Show>
                                    </div>

                                    <div class="flex items-center gap-2.5 shrink-0">
                                        <DivergingSynergyBar
                                            delta={delta()}
                                            maxAbs={maxDuoAbs()}
                                        />
                                        <button
                                            type="button"
                                            onClick={() =>
                                                openDecomposition(duo)
                                            }
                                            class={cn(
                                                "w-12 text-right text-[13px] font-semibold tabular-nums hover:underline",
                                                synergyTextClass(delta()),
                                            )}
                                            title="Inspect sample & decomposition"
                                        >
                                            {formatSignedDelta(delta())}
                                        </button>
                                    </div>
                                </div>
                            );
                        }}
                    </For>
                </div>
            </Show>
        </div>
    );

    return (
        <>
            <section class="bg-[#101218] border border-white/[0.06] rounded-xl overflow-hidden">
                {/* Accordion Header */}
                <div class="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <button
                        type="button"
                        aria-expanded={expanded()}
                        onClick={() => setExpanded((prev) => !prev)}
                        class="flex items-center gap-2.5 text-left group min-w-0"
                    >
                        <svg
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            class={cn(
                                "w-4 h-4 text-zinc-400 group-hover:text-zinc-200 transition-transform duration-150 shrink-0",
                                expanded() && "rotate-90 text-zinc-200",
                            )}
                            aria-hidden="true"
                        >
                            <path
                                fill-rule="evenodd"
                                d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
                                clip-rule="evenodd"
                            />
                        </svg>
                        <span class="text-sm font-semibold text-zinc-100 tracking-tight">
                            Full Matchup & Synergy Matrix
                        </span>
                        <span class="px-2 py-0.5 rounded bg-[#171A23] border border-white/[0.06] text-[11px] font-medium text-zinc-400 tabular-nums">
                            {allMatchups().length} Matchups & {totalDuoCount()}{" "}
                            Duos
                        </span>
                    </button>

                    {/* Segmented Filter */}
                    <Show when={expanded()}>
                        <div
                            class="bg-[#090A0E] p-0.5 rounded-lg border border-white/[0.06] inline-flex items-center gap-0.5"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <For
                                each={[
                                    {
                                        id: "all" as MatchupFilter,
                                        label: `All (${allMatchups().length})`,
                                    },
                                    {
                                        id: "lane" as MatchupFilter,
                                        label: "Lane 1v1",
                                    },
                                    {
                                        id: "cross" as MatchupFilter,
                                        label: "Cross-Role",
                                    },
                                ]}
                            >
                                {(opt) => (
                                    <button
                                        type="button"
                                        onClick={() => setMatchupFilter(opt.id)}
                                        class={cn(
                                            "px-2.5 py-1 rounded-md text-xs font-medium tabular-nums transition-colors",
                                            matchupFilter() === opt.id
                                                ? "bg-[#1F2430] text-zinc-100"
                                                : "text-zinc-400 hover:text-zinc-200",
                                        )}
                                    >
                                        {opt.label}
                                    </button>
                                )}
                            </For>
                        </div>
                    </Show>
                </div>

                {/* Expanded Content */}
                <Show when={expanded()}>
                    <div class="border-t border-white/[0.06] px-5 py-4 flex flex-col gap-6">
                        {/* Matchup Rows */}
                        <div class="flex flex-col">
                            <Show
                                when={filteredMatchups().length > 0}
                                fallback={
                                    <div class="py-4 text-xs text-zinc-500">
                                        No matchup pairs match this filter yet.
                                    </div>
                                }
                            >
                                <div class="flex flex-col divide-y divide-white/[0.05]">
                                    <For each={filteredMatchups()}>
                                        {(m: AnalyzeMatchupResult) => {
                                            const delta = () =>
                                                ratingToDeltaScore(m.rating);
                                            const isDirectLane = () =>
                                                m.roleA === m.roleB;
                                            return (
                                                <div class="py-2 flex items-center justify-between gap-3 min-w-0 hover:bg-white/[0.015] transition-colors">
                                                    <div class="flex items-center gap-2 min-w-0 flex-1">
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                props.onClickChampion?.(
                                                                    "ally",
                                                                    m.championKeyA,
                                                                )
                                                            }
                                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-100 hover:text-blue-300 transition-colors"
                                                        >
                                                            <RoleIcon
                                                                role={m.roleA}
                                                                class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                                            />
                                                            <ChampionIcon
                                                                championKey={
                                                                    m.championKeyA
                                                                }
                                                                size={22}
                                                                class="rounded shrink-0"
                                                            />
                                                            <span class="truncate">
                                                                {champName(
                                                                    m.championKeyA,
                                                                )}
                                                            </span>
                                                        </button>

                                                        <Show
                                                            when={isAllyHovered(
                                                                m.championKeyA,
                                                                m.roleA,
                                                            )}
                                                        >
                                                            <HoverBadge compact />
                                                        </Show>

                                                        <span class="text-xs text-zinc-500 shrink-0">
                                                            vs
                                                        </span>

                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                props.onClickChampion?.(
                                                                    "opponent",
                                                                    m.championKeyB,
                                                                )
                                                            }
                                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-200 hover:text-red-300 transition-colors"
                                                        >
                                                            <RoleIcon
                                                                role={m.roleB}
                                                                class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                                            />
                                                            <ChampionIcon
                                                                championKey={
                                                                    m.championKeyB
                                                                }
                                                                size={22}
                                                                class="rounded shrink-0"
                                                            />
                                                            <span class="truncate">
                                                                {champName(
                                                                    m.championKeyB,
                                                                )}
                                                            </span>
                                                        </button>

                                                        <Show
                                                            when={isDirectLane()}
                                                        >
                                                            <span class="px-1.5 py-0.5 rounded text-[10px] font-medium leading-none text-zinc-300 bg-[#171A23] border border-white/[0.08] shrink-0">
                                                                1v1
                                                            </span>
                                                        </Show>

                                                        <Show
                                                            when={
                                                                m.games <
                                                                LOW_SAMPLE_GAMES
                                                            }
                                                        >
                                                            <LowSamplePill />
                                                        </Show>
                                                    </div>

                                                    <div class="flex items-center gap-3 shrink-0">
                                                        <DivergingMatchupBar
                                                            delta={delta()}
                                                            maxAbs={maxMatchupAbs()}
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                openDecomposition(
                                                                    m,
                                                                )
                                                            }
                                                            class={cn(
                                                                "w-14 text-right text-[13px] font-semibold tabular-nums hover:underline",
                                                                matchupTextClass(
                                                                    delta(),
                                                                ),
                                                            )}
                                                            title="Inspect sample & decomposition"
                                                        >
                                                            {formatSignedDelta(
                                                                delta(),
                                                            )}
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        }}
                                    </For>
                                </div>
                            </Show>
                        </div>

                        {/* Ally Duos (left) & Enemy Duos (right) */}
                        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-white/[0.06]">
                            {renderDuoColumn("Ally Duos", "ally", allyDuos())}
                            {renderDuoColumn(
                                "Enemy Duos",
                                "opponent",
                                enemyDuos(),
                            )}
                        </div>
                    </div>
                </Show>
            </section>

            <Dialog
                open={decompositionOpen()}
                onOpenChange={setDecompositionOpen}
            >
                <Show when={chosenResult()}>
                    {(data) => <WinrateDecompositionDialog data={data()} />}
                </Show>
            </Dialog>
        </>
    );
}
