import { For, Show, createMemo } from "solid-js";
import {
    formatSignedDelta,
    type SmoothedScalingCurve,
} from "@shakedown/core/src/draft/analysis-view";
import { cn } from "../../../utils/style";
import { getDeltaClass } from "../../../utils/rating";
import { InfoTooltip } from "../../common/InfoTooltip";
import { ScalingChart } from "./ScalingChart";

type Props = {
    scalingCurve: SmoothedScalingCurve;
};

export function PowerCurveCard(props: Props) {
    const hasPoints = createMemo(
        () =>
            props.scalingCurve.points.length > 0 &&
            props.scalingCurve.points.some((p) => p.allyValidCount > 0 || p.enemyValidCount > 0),
    );

    const tempo = () => props.scalingCurve.tempoCallout;

    const phases = createMemo(() => [
        { label: "Early", delta: tempo().earlyDeltaPct },
        { label: "Mid", delta: tempo().midDeltaPct },
        { label: "Late", delta: tempo().lateDeltaPct },
    ]);

    return (
        <section class="bg-[#101218] border border-white/[0.06] rounded-xl p-5 flex flex-col gap-4">
            {/* Header */}
            <div class="flex flex-wrap items-start justify-between gap-4">
                <div class="flex flex-col gap-1 min-w-0">
                    <div class="flex items-center gap-2">
                        <h3 class="text-sm font-semibold text-zinc-100 tracking-tight">
                            Power Curve (Early → Late)
                        </h3>
                        <InfoTooltip content="Expected team winrate trajectory across game duration buckets, anchored to the current Draft Verdict and smoothed for low-sample minutes." />
                    </div>
                    <p class="text-xs text-zinc-400">
                        {tempo().headline}
                    </p>
                </div>

                {/* Borderless tabular-nums tempo summary */}
                <Show when={hasPoints()}>
                    <div class="flex items-center gap-4 text-xs tabular-nums shrink-0">
                        <For each={phases()}>
                            {(phase) => (
                                <div class="flex items-baseline gap-1.5">
                                    <span class="text-zinc-400">
                                        {phase.label}
                                    </span>
                                    <span
                                        class={cn(
                                            "text-[13px] font-semibold",
                                            getDeltaClass(phase.delta, 0.35),
                                        )}
                                    >
                                        {formatSignedDelta(phase.delta, 1)}%
                                    </span>
                                </div>
                            )}
                        </For>
                    </div>
                </Show>
            </div>

            {/* Chart */}
            <Show
                when={hasPoints()}
                fallback={
                    <div class="h-[180px] flex items-center justify-center text-xs text-zinc-500 border-t border-white/[0.05]">
                        Add champions to Ally or Opponent team to plot the game-time power curve.
                    </div>
                }
            >
                <div class="h-[210px] w-full min-w-0">
                    <ScalingChart curve={props.scalingCurve} />
                </div>
            </Show>
        </section>
    );
}
