import { DraftResult, ScoreBreakdown } from "@shakedown/core/src/draft/analysis";
import { ratingToLogit, sigmoid } from "@shakedown/core/src/rating/ratings";
import { Component, For, Show } from "solid-js";
import {
    MASTERY_MIN_POINTS,
    formatMasteryPoints,
    formatRecencyDays,
    type MasteryComfortResult,
} from "../../utils/masteryComfort";
import { formatPercentage } from "../../utils/rating";

type ScoreBreakdownTooltipProps = {
    draftScore: number;
    observedWinrate?: number;
    breakdown: ScoreBreakdown;
    subtitle?: string;
    masteryComfort?: {
        baseDraftScore: number;
        effectiveDraftScore: number;
        result: MasteryComfortResult;
        nowMs: number;
        ownerLabel?: string;
    };
};

function formatDelta(value: number) {
    const rounded = Math.abs(value) < 0.005 ? 0 : value;
    const sign = rounded >= 0 ? "+" : "";
    return `${sign}${rounded.toFixed(2)}`;
}

function deltaClass(value: number) {
    if (value >= 0.05) return "text-emerald-400";
    if (value <= -0.05) return "text-rose-400";
    return "text-gray-400";
}

export function getSlotScoreBreakdown(
    draftResult: DraftResult,
    championKey: string,
    observedWinrate?: number,
) {
    const champResult = draftResult.allyChampionRating.championResults.find(
        (r) => r.championKey === championKey,
    );
    const baseRating = champResult?.rating ?? 0;
    const blindPickRating = champResult?.blindPickRating ?? 0;
    const matchupRating = draftResult.matchupRating.matchupResults
        .filter(
            (r) =>
                r.championKeyA === championKey ||
                r.championKeyB === championKey,
        )
        .reduce((acc, r) => acc + r.rating, 0);
    const duoRating = draftResult.allyDuoRating.duoResults
        .filter(
            (r) =>
                r.championKeyA === championKey ||
                r.championKeyB === championKey,
        )
        .reduce((acc, r) => acc + r.rating / 2, 0);

    const totalRating =
        baseRating + matchupRating + duoRating + blindPickRating;
    const totalLogit = ratingToLogit(totalRating);
    const draftScore = sigmoid(totalLogit) * 100;
    const secantScale =
        Math.abs(totalLogit) > 1e-9 ? (draftScore - 50) / totalLogit : 25;

    const breakdown: ScoreBreakdown = {
        base: ratingToLogit(baseRating) * secantScale,
        matchups: ratingToLogit(matchupRating) * secantScale,
        synergy: ratingToLogit(duoRating) * secantScale,
        blindPick: ratingToLogit(blindPickRating) * secantScale,
    };

    return {
        observedWinrate:
            observedWinrate ?? champResult?.observedWinrate ?? 0.5,
        draftScore,
        totalRating,
        baseRating,
        matchupRating,
        duoRating,
        blindPickRating,
        breakdown,
    };
}

export const ScoreBreakdownTooltip: Component<ScoreBreakdownTooltipProps> = (
    props,
) => {
    const items = () => [
        { label: "Base", value: props.breakdown.base },
        { label: "Matchups", value: props.breakdown.matchups },
        { label: "Synergy", value: props.breakdown.synergy },
        { label: "Blind Pick", value: props.breakdown.blindPick },
    ];

    const showMutedDetail = () => {
        const mc = props.masteryComfort;
        return Boolean(
            mc && mc.result.isMuted && mc.result.totalPoints > MASTERY_MIN_POINTS,
        );
    };

    const showComfortDetail = () => {
        const mc = props.masteryComfort;
        if (!mc) return false;
        return (
            mc.result.bonusPct >= 0.05 ||
            (mc.result.isInactiveOverSixMonths && !mc.result.isMuted)
        );
    };

    return (
        <div class="flex flex-col gap-1 text-xs font-body min-w-[205px]">
            <Show when={props.subtitle}>
                <div class="text-[11px] text-neutral-400">{props.subtitle}</div>
            </Show>
            <Show
                when={showComfortDetail() && props.masteryComfort}
                fallback={
                    <div class="flex items-center justify-between gap-4 border-b border-white/10 pb-1">
                        <span class="text-neutral-200 font-semibold">
                            Draft Score
                        </span>
                        <span class="font-semibold tabular-nums text-white">
                            {props.draftScore.toFixed(2)}
                        </span>
                    </div>
                }
            >
                {(mc) => (
                    <div class="flex flex-col gap-1 border-b border-white/10 pb-1.5 mb-0.5">
                        <div class="flex items-center justify-between gap-4">
                            <span class="text-neutral-400">
                                Base Draft Score
                            </span>
                            <span class="tabular-nums text-neutral-200">
                                {mc().baseDraftScore.toFixed(1)}%
                            </span>
                        </div>
                        <div class="flex items-center justify-between gap-4">
                            <span class="text-neutral-400">
                                Mastery Comfort
                            </span>
                            <Show
                                when={mc().result.bonusPct >= 0.05}
                                fallback={
                                    <span class="tabular-nums text-zinc-400">
                                        +0.0% (Inactive 6mo+)
                                    </span>
                                }
                            >
                                <span
                                    class={`tabular-nums font-medium ${
                                        mc().result.recencyFactor >= 0.5
                                            ? "text-emerald-400"
                                            : "text-amber-400/90"
                                    }`}
                                >
                                    +{mc().result.bonusPct.toFixed(1)}%
                                </span>
                            </Show>
                        </div>
                        <div class="flex items-center justify-between gap-4 pt-0.5">
                            <span class="text-neutral-200 font-semibold">
                                Effective Score
                            </span>
                            <span class="font-semibold tabular-nums text-white">
                                {mc().effectiveDraftScore.toFixed(1)}%
                            </span>
                        </div>
                    </div>
                )}
            </Show>
            <Show when={showMutedDetail()}>
                <div class="text-[11px] text-zinc-400 pb-0.5">
                    Mastery Comfort: Ignored (muted)
                </div>
            </Show>
            <Show when={props.observedWinrate !== undefined}>
                <div class="flex items-center justify-between gap-4 text-neutral-400">
                    <span>Observed WR</span>
                    <span class="tabular-nums">
                        {formatPercentage(props.observedWinrate!, 2)}%
                    </span>
                </div>
            </Show>
            <For each={items()}>
                {(item) => (
                    <div class="flex items-center justify-between gap-4">
                        <span class="text-neutral-400">{item.label}</span>
                        <span
                            class={`tabular-nums font-medium ${deltaClass(
                                item.value,
                            )}`}
                        >
                            {formatDelta(item.value)}
                        </span>
                    </div>
                )}
            </For>
            <Show when={showComfortDetail() && props.masteryComfort}>
                {(mc) => {
                    const count = () =>
                        mc().result.contributingAccounts.length;
                    const recencyPct = () =>
                        Math.round(mc().result.recencyFactor * 100);
                    return (
                        <div class="mt-1 pt-1.5 border-t border-white/10 flex flex-col gap-0.5 text-[11px] text-zinc-400">
                            <div class="tabular-nums">
                                {formatMasteryPoints(mc().result.totalPoints)}{" "}
                                Mastery
                                {mc().ownerLabel
                                    ? ` (${mc().ownerLabel})`
                                    : count() > 1
                                      ? ` (${count()} accounts)`
                                      : ""}{" "}
                                · Last played{" "}
                                {formatRecencyDays(
                                    mc().result.lastPlayTime,
                                    mc().nowMs,
                                )}{" "}
                                ({recencyPct()}%)
                            </div>
                            <Show when={!mc().ownerLabel && count() > 1}>
                                <div class="flex flex-col gap-0.5 pt-0.5">
                                    <For each={mc().result.contributingAccounts}>
                                        {(acc) => (
                                            <div class="flex items-center justify-between gap-3 tabular-nums text-zinc-500">
                                                <span class="truncate">
                                                    {acc.riotId}
                                                </span>
                                                <span class="shrink-0">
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
        </div>
    );
};
