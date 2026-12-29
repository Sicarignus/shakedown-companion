import { For, Show, createMemo } from "solid-js";
import { formatSignedDelta, ratingToDeltaScore } from "@shakedown/core/src/draft/analysis-view";
import type { Suggestion } from "@shakedown/core/src/draft/suggestions";
import { Role } from "@shakedown/core/src/models/Role";
import { useDataset } from "../../contexts/DatasetContext";
import { tooltip } from "../../directives/tooltip";
import { formatPercentage, getRatingClass } from "../../utils/rating";
import {
    formatMasteryPoints,
    formatRecencyDays,
    type MasteryComfortResult,
} from "../../utils/masteryComfort";
import { cn } from "../../utils/style";
import { getSlotScoreBreakdown } from "../common/ScoreBreakdownTooltip";
import { ChampionIcon } from "../icons/ChampionIcon";
import { RoleIcon } from "../icons/roles/RoleIcon";
// eslint-disable-next-line
tooltip;

const LOW_SAMPLE_GAMES = 1000;

type Props = {
    suggestion: Suggestion;
    isOpponentView: boolean;
    masteryComfort?: {
        result: MasteryComfortResult;
        nowMs: number;
    };
};

function deltaTextClass(delta: number, neutralThreshold = 0.05) {
    if (!Number.isFinite(delta) || Math.abs(delta) < neutralThreshold) {
        return "text-zinc-300";
    }
    return delta > 0 ? "text-emerald-400" : "text-rose-400";
}

function DivergingDeltaBar(props: { delta: number; maxAbs: number }) {
    const halfPct = () =>
        props.maxAbs > 0
            ? Math.min(50, (Math.abs(props.delta) / props.maxAbs) * 50)
            : 0;
    const isPositive = () => props.delta > 0.02;
    const isNegative = () => props.delta < -0.02;

    return (
        <div class="relative w-20 sm:w-24 h-1.5 rounded-full bg-white/[0.06] overflow-hidden shrink-0">
            <div class="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-white/20 z-10" />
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

type BreakdownPairItem = {
    championKey: string;
    role: Role;
    delta: number;
    games: number;
};

export function DraftRowBreakdown(props: Props) {
    const { dataset } = useDataset();

    const champName = (key: string) =>
        dataset()?.championData[key]?.name ?? key;

    const baseWr = () =>
        props.suggestion.observedWinrate ?? props.suggestion.winrate ?? 0.5;

    const slotBreakdown = createMemo(() =>
        getSlotScoreBreakdown(
            props.suggestion.draftResult,
            props.suggestion.championKey,
            baseWr(),
        ),
    );

    const matchups = createMemo<BreakdownPairItem[]>(() => {
        const list =
            props.suggestion.draftResult.matchupRating.matchupResults.filter(
                (m) => m.championKeyA === props.suggestion.championKey,
            );
        return list
            .map((m) => ({
                championKey: m.championKeyB,
                role: m.roleB,
                delta: ratingToDeltaScore(m.rating),
                games: m.games,
            }))
            .sort((a, b) => a.role - b.role);
    });

    const synergies = createMemo<BreakdownPairItem[]>(() => {
        const list =
            props.suggestion.draftResult.allyDuoRating.duoResults.filter(
                (d) =>
                    d.championKeyA === props.suggestion.championKey ||
                    d.championKeyB === props.suggestion.championKey,
            );
        return list
            .map((d) => {
                const isA = d.championKeyA === props.suggestion.championKey;
                return {
                    championKey: isA ? d.championKeyB : d.championKeyA,
                    role: isA ? d.roleB : d.roleA,
                    delta: ratingToDeltaScore(d.rating),
                    games: d.games,
                };
            })
            .sort((a, b) => a.role - b.role);
    });

    const maxAbsPair = createMemo(() =>
        Math.max(
            0.35,
            ...matchups().map((m) => Math.abs(m.delta)),
            ...synergies().map((s) => Math.abs(s.delta)),
        ),
    );

    const kpis = createMemo(() => {
        const b = slotBreakdown().breakdown;
        return [
            {
                label: "Champion Base",
                value: formatSignedDelta(b.base),
                colorClass: deltaTextClass(b.base),
                sub: `${formatPercentage(baseWr(), 2)}% WR`,
            },
            {
                label: "Matchups",
                value: formatSignedDelta(b.matchups),
                colorClass: deltaTextClass(b.matchups),
            },
            {
                label: "Duos",
                value: formatSignedDelta(b.synergy),
                colorClass: deltaTextClass(b.synergy),
            },
            {
                label: "Blind Pick",
                value: formatSignedDelta(b.blindPick),
                colorClass: deltaTextClass(b.blindPick),
            },
            {
                label: "Draft Score",
                value: `${props.suggestion.draftScore.toFixed(2)}%`,
                colorClass: getRatingClass(
                    props.suggestion.draftResult.totalRating,
                ),
            },
        ];
    });

    const renderPairList = (
        title: string,
        items: BreakdownPairItem[],
        emptyText: string,
    ) => (
        <div class="bg-[#0C0E14] border border-white/[0.06] rounded-lg p-3.5 flex flex-col gap-2 min-w-0">
            <div class="flex items-center justify-between text-xs font-medium text-zinc-400 pb-1.5 border-b border-white/[0.06]">
                <span>{title}</span>
                <span class="text-[11px] text-zinc-500 tabular-nums">
                    {items.length}
                </span>
            </div>
            <Show
                when={items.length > 0}
                fallback={
                    <div class="py-2 text-xs text-zinc-500">{emptyText}</div>
                }
            >
                <div class="flex flex-col divide-y divide-white/[0.05]">
                    <For each={items}>
                        {(item) => (
                            <div class="flex items-center justify-between gap-3 py-1.5 min-w-0">
                                <div class="flex items-center gap-2 min-w-0">
                                    <RoleIcon
                                        role={item.role}
                                        class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                    />
                                    <ChampionIcon
                                        championKey={item.championKey}
                                        size={24}
                                        class="rounded shrink-0"
                                    />
                                    <span class="text-[13px] font-medium text-gray-200 truncate">
                                        {champName(item.championKey)}
                                    </span>
                                    <Show when={item.games < LOW_SAMPLE_GAMES}>
                                        <LowSamplePill />
                                    </Show>
                                </div>
                                <div class="flex items-center gap-2.5 shrink-0">
                                    <DivergingDeltaBar
                                        delta={item.delta}
                                        maxAbs={maxAbsPair()}
                                    />
                                    <span
                                        class={cn(
                                            "w-14 text-right text-xs font-semibold tabular-nums",
                                            deltaTextClass(item.delta),
                                        )}
                                    >
                                        {formatSignedDelta(item.delta)}
                                    </span>
                                </div>
                            </div>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );

    return (
        <div
            class="bg-[#141720] border-y border-white/[0.08] px-5 py-4 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
        >
            {/* Top 5-KPI Strip */}
            <div class="grid grid-cols-2 sm:grid-cols-5 gap-3 pb-3 border-b border-white/[0.06]">
                <For each={kpis()}>
                    {(kpi) => (
                        <div class="flex flex-col gap-0.5 min-w-0">
                            <span class="text-[11px] font-medium text-zinc-400 truncate">
                                {kpi.label}
                            </span>
                            <div class="flex items-baseline gap-1.5">
                                <span
                                    class={cn(
                                        "text-sm font-semibold tabular-nums leading-tight",
                                        kpi.colorClass,
                                    )}
                                >
                                    {kpi.value}
                                </span>
                                <Show when={kpi.sub}>
                                    <span class="text-[11px] text-zinc-500 tabular-nums">
                                        ({kpi.sub})
                                    </span>
                                </Show>
                            </div>
                        </div>
                    )}
                </For>
            </div>

            {/* Optional single-line Mastery Comfort note */}
            <Show
                when={
                    props.masteryComfort &&
                    props.masteryComfort.result.bonusPct >= 0.05
                }
            >
                <div class="text-xs text-zinc-400 tabular-nums -mt-1.5">
                    Mastery Comfort:{" "}
                    <span
                        class={cn(
                            "font-medium",
                            props.masteryComfort!.result.recencyFactor >= 0.5
                                ? "text-emerald-400"
                                : "text-amber-400/90",
                        )}
                    >
                        +{props.masteryComfort!.result.bonusPct.toFixed(1)}%
                    </span>{" "}
                    (
                    {formatMasteryPoints(
                        props.masteryComfort!.result.totalPoints,
                    )}{" "}
                    Mastery · Last played{" "}
                    {formatRecencyDays(
                        props.masteryComfort!.result.lastPlayTime,
                        props.masteryComfort!.nowMs,
                    )}{" "}
                    · {Math.round(props.masteryComfort!.result.recencyFactor * 100)}
                    %)
                </div>
            </Show>

            {/* 2-Column Matchups & Synergies Grid */}
            <div class="grid grid-cols-1 md:grid-cols-2 gap-5 min-w-0">
                {renderPairList(
                    props.isOpponentView
                        ? "Matchups vs. Ally"
                        : "Matchups vs. Opponent",
                    matchups(),
                    props.isOpponentView
                        ? "Pick ally champions to view matchup breakdown."
                        : "Pick opponent champions to view matchup breakdown.",
                )}
                {renderPairList(
                    props.isOpponentView
                        ? "Synergies with Opponent"
                        : "Synergies with Ally",
                    synergies(),
                    props.isOpponentView
                        ? "Pick other opponent champions to view duo synergies."
                        : "Pick other ally champions to view duo synergies.",
                )}
            </div>
        </div>
    );
}
