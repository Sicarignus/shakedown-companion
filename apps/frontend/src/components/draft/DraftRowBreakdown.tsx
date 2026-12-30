import { For, Show, createMemo } from "solid-js";
import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "@shakedown/core/src/builds/itemBuilds";
import {
    formatSignedDelta,
    ratingToDeltaScore,
} from "@shakedown/core/src/draft/analysis-view";
import type { Suggestion } from "@shakedown/core/src/draft/suggestions";
import { Role } from "@shakedown/core/src/models/Role";
import { useDataset } from "../../contexts/DatasetContext";
import { tooltip } from "../../directives/tooltip";
import {
    DIFFICULTY_CURVE_PARAMS,
    MASTERY_MIN_POINTS,
    formatDifficultyTierLabel,
    formatMasteryPoints,
    formatRecencyDays,
    type MasteryComfortResult,
    type MasteryComfortStatus,
} from "../../utils/masteryComfort";
import { formatPercentage } from "../../utils/rating";
import { cn } from "../../utils/style";
import { getSlotScoreBreakdown } from "../common/ScoreBreakdownTooltip";
import { ChampionIcon } from "../icons/ChampionIcon";
import { RoleIcon } from "../icons/roles/RoleIcon";
// eslint-disable-next-line
tooltip;

type Props = {
    suggestion: Suggestion;
    isOpponentView: boolean;
    masteryComfort?: {
        result: MasteryComfortResult;
        nowMs: number;
        ownerLabel?: string;
    };
};

function getScoreTextClass(scorePct: number) {
    if (scorePct < 45) return "text-winrate-shiggo";
    if (scorePct < 48.5) return "text-winrate-meh";
    if (scorePct < 51.5) return "text-winrate-okay";
    if (scorePct < 53) return "text-winrate-good";
    if (scorePct < 55) return "text-winrate-great";
    if (Number.isNaN(scorePct)) return "text-winrate-okay";
    return "text-winrate-volxd";
}

function getMasteryStatusLabel(status: MasteryComfortStatus): string | null {
    switch (status) {
        case "below_threshold":
            return "Below 10k threshold";
        case "unplayed":
            return "No games played";
        case "inactive":
            return "Inactive 6mo+";
        case "muted":
            return "Ignored (muted)";
        case "disabled":
            return "Comfort off";
        case "active":
            return null;
    }
}

export function deltaTextClass(
    delta: number,
    neutralThreshold = 0.05,
    neutralClass = "text-zinc-300",
) {
    if (!Number.isFinite(delta) || Math.abs(delta) < neutralThreshold) {
        return neutralClass;
    }
    return delta > 0 ? "text-emerald-400" : "text-rose-400";
}

export function DivergingDeltaBar(props: { delta: number; maxAbs: number }) {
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

export function LowSamplePill() {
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

    const activeBonusPct = () => props.masteryComfort?.result.bonusPct ?? 0;
    const hasComfortBonus = () => activeBonusPct() >= 0.05;
    const effectiveDraftScore = () =>
        props.suggestion.draftScore + activeBonusPct();

    const factorItems = createMemo(() => {
        const b = slotBreakdown().breakdown;
        return [
            { label: "Base", value: b.base },
            { label: "Matchups", value: b.matchups },
            { label: "Synergy", value: b.synergy },
            { label: "Blind Pick", value: b.blindPick },
        ];
    });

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

    const renderPairList = (
        title: string,
        items: BreakdownPairItem[],
        emptyText: string,
    ) => (
        <div class="flex flex-col gap-1.5 min-w-0">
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
                                    <Show
                                        when={
                                            item.games <
                                            LOW_SAMPLE_PATCH_GAMES_THRESHOLD
                                        }
                                    >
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
            class="bg-[#141720] border-y border-white/[0.08] px-5 py-4 flex flex-col gap-3.5"
            onClick={(e) => e.stopPropagation()}
        >
            {/* Section A: Score Summary & Factor Components */}
            <div class="flex flex-col gap-3">
                <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pb-3 border-b border-white/[0.06]">
                    <div class="flex flex-col gap-0.5 min-w-0">
                        <span class="text-[11px] font-medium text-zinc-400">
                            {hasComfortBonus()
                                ? "Effective Score"
                                : "Draft Score"}
                        </span>
                        <span
                            class={cn(
                                "text-xl font-semibold tabular-nums leading-none",
                                getScoreTextClass(effectiveDraftScore()),
                            )}
                        >
                            {effectiveDraftScore().toFixed(2)}%
                        </span>
                    </div>

                    <div class="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
                        <div class="flex flex-col gap-0.5">
                            <span class="text-[11px] text-zinc-500">
                                Base Draft Score
                            </span>
                            <span class="text-sm font-medium text-zinc-200 tabular-nums leading-none">
                                {props.suggestion.draftScore.toFixed(2)}%
                            </span>
                        </div>

                        <Show when={props.masteryComfort}>
                            {(mc) => (
                                <div class="flex flex-col gap-0.5">
                                    <span class="text-[11px] text-zinc-500">
                                        Mastery Comfort
                                    </span>
                                    <span
                                        class={cn(
                                            "text-sm tabular-nums leading-none",
                                            hasComfortBonus()
                                                ? cn(
                                                      "font-semibold",
                                                      mc().result
                                                          .recencyFactor >= 0.5
                                                          ? "text-emerald-400"
                                                          : "text-amber-400/90",
                                                  )
                                                : "font-medium text-zinc-400",
                                        )}
                                    >
                                        +
                                        {hasComfortBonus()
                                            ? mc().result.bonusPct.toFixed(1)
                                            : "0.0"}
                                        %
                                    </span>
                                </div>
                            )}
                        </Show>

                        <div class="flex flex-col gap-0.5">
                            <span class="text-[11px] text-zinc-500">
                                Observed WR
                            </span>
                            <span class="text-sm font-medium text-zinc-300 tabular-nums leading-none">
                                {formatPercentage(baseWr(), 2)}%
                            </span>
                        </div>
                    </div>
                </div>

                {/* Score Factor Breakdown Strip */}
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <For each={factorItems()}>
                        {(item) => (
                            <div class="flex items-baseline justify-between gap-2 min-w-0">
                                <span class="text-xs text-zinc-400">
                                    {item.label}
                                </span>
                                <span
                                    class={cn(
                                        "text-xs font-semibold tabular-nums",
                                        deltaTextClass(item.value),
                                    )}
                                >
                                    {formatSignedDelta(item.value)}
                                </span>
                            </div>
                        )}
                    </For>
                </div>
            </div>

            {/* Section B: Champion Mastery Detail (SR Draft Only) */}
            <Show when={props.masteryComfort}>
                {(mc) => {
                    const result = () => mc().result;
                    const statusLabel = () =>
                        getMasteryStatusLabel(result().status);
                    const recencyPct = () =>
                        Math.round(result().recencyFactor * 100);
                    const curvePct = () =>
                        Math.round(result().saturation * 100);
                    const perAccount = () =>
                        result().contributingAccounts.filter(
                            (acc) => acc.points > 0,
                        );

                    return (
                        <div class="pt-3 border-t border-white/[0.06] flex flex-col gap-1.5">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div class="flex items-baseline gap-2 min-w-0">
                                    <span class="text-xs font-semibold text-zinc-200">
                                        Mastery
                                    </span>
                                    <span class="text-[11px] text-zinc-500">
                                        {formatDifficultyTierLabel(
                                            result().difficulty,
                                        )}{" "}
                                        difficulty
                                    </span>
                                </div>

                                <div class="flex items-baseline gap-2 shrink-0 tabular-nums">
                                    <span
                                        class={cn(
                                            "text-xs",
                                            result().status === "active" &&
                                                result().bonusPct >= 0.05
                                                ? cn(
                                                      "font-semibold",
                                                      result().recencyFactor >=
                                                          0.5
                                                          ? "text-emerald-400"
                                                          : "text-amber-400/90",
                                                  )
                                                : "font-medium text-zinc-400",
                                        )}
                                    >
                                        +
                                        {result().bonusPct >= 0.05
                                            ? result().bonusPct.toFixed(1)
                                            : "0.0"}
                                        %
                                    </span>
                                    <Show when={statusLabel()}>
                                        {(label) => (
                                            <span class="text-[11px] text-zinc-400">
                                                {label()}
                                            </span>
                                        )}
                                    </Show>
                                </div>
                            </div>

                            <Show
                                when={result().totalPoints > 0}
                                fallback={
                                    <div class="text-xs text-zinc-400 tabular-nums">
                                        0 pts · No games played on{" "}
                                        {mc().ownerLabel ?? "linked accounts"}
                                    </div>
                                }
                            >
                                <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400 tabular-nums">
                                    <span class="text-zinc-200 font-medium">
                                        {formatMasteryPoints(
                                            result().totalPoints,
                                        )}{" "}
                                        pts
                                    </span>
                                    <span>·</span>
                                    <span>
                                        Last played{" "}
                                        {formatRecencyDays(
                                            result().lastPlayTime,
                                            mc().nowMs,
                                        )}{" "}
                                        ({recencyPct()}%)
                                    </span>
                                    <Show
                                        when={
                                            result().totalPoints >
                                            MASTERY_MIN_POINTS
                                        }
                                    >
                                        <span>·</span>
                                        <span>
                                            {curvePct()}% of +
                                            {DIFFICULTY_CURVE_PARAMS[
                                                result().difficulty
                                            ].maxBonusPct.toFixed(1)}
                                            % max
                                        </span>
                                    </Show>
                                </div>
                            </Show>

                            <Show
                                when={!mc().ownerLabel && perAccount().length > 0}
                                fallback={
                                    <Show when={mc().ownerLabel}>
                                        {(owner) => (
                                            <div class="text-[11px] text-zinc-500 pt-0.5">
                                                {owner()} · Current account
                                            </div>
                                        )}
                                    </Show>
                                }
                            >
                                <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 pt-1">
                                    <For each={perAccount()}>
                                        {(acc) => (
                                            <div class="flex items-center justify-between gap-3 text-[11px] tabular-nums min-w-0">
                                                <span class="text-zinc-400 truncate">
                                                    {acc.riotId}
                                                </span>
                                                <span class="text-zinc-500 shrink-0">
                                                    {formatMasteryPoints(
                                                        acc.points,
                                                    )}{" "}
                                                    ·{" "}
                                                    {formatRecencyDays(
                                                        acc.lastPlayTime,
                                                        mc().nowMs,
                                                    )}
                                                </span>
                                            </div>
                                        )}
                                    </For>
                                </div>
                            </Show>
                        </div>
                    );
                }}
            </Show>

            {/* Section C: Matchups & Synergies */}
            <div class="pt-3 border-t border-white/[0.06] grid grid-cols-1 md:grid-cols-2 gap-6 min-w-0">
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
