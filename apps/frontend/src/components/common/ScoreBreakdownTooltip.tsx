import { DraftResult, ScoreBreakdown } from "@shakedown/core/src/draft/analysis";
import { ratingToLogit, sigmoid } from "@shakedown/core/src/rating/ratings";
import { Component, For, Show } from "solid-js";
import { formatPercentage } from "../../utils/rating";

type ScoreBreakdownTooltipProps = {
    draftScore: number;
    observedWinrate?: number;
    breakdown: ScoreBreakdown;
    subtitle?: string;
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

    return (
        <div class="flex flex-col gap-1 text-xs font-body min-w-[175px]">
            <Show when={props.subtitle}>
                <div class="text-[11px] text-neutral-400">{props.subtitle}</div>
            </Show>
            <div class="flex items-center justify-between gap-4 border-b border-white/10 pb-1">
                <span class="text-neutral-200 font-semibold">Draft Score</span>
                <span class="font-semibold tabular-nums text-white">
                    {props.draftScore.toFixed(2)}
                </span>
            </div>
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
        </div>
    );
};
