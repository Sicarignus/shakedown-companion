import {
    SmoothedScalingCurve,
    formatSignedDelta,
} from "@draftgap/core/src/draft/analysis-view";
import { getDeltaClass } from "../../../utils/rating";
import { cn } from "../../../utils/style";
import { ScalingChart } from "./ScalingChart";

type Props = {
    scalingCurve: SmoothedScalingCurve;
};

export function PowerCurveCard(props: Props) {
    const tempo = () => props.scalingCurve.tempoCallout;

    return (
        <section class="rounded-xl border border-neutral-700/80 bg-primary p-4 md:p-5 flex flex-col gap-4">
            <div class="flex flex-wrap items-start justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <div class="flex flex-wrap items-center gap-2.5">
                        <h3 class="text-2xl uppercase tracking-wide text-neutral-100 leading-none">
                            Power Curve (Early → Late)
                        </h3>
                        <span class="px-2 py-0.5 rounded bg-[#141416] border border-white/10 text-[11px] font-body text-neutral-400 tabular-nums">
                            Anchored to Draft Score{" "}
                            {props.scalingCurve.actualDraftScorePct.toFixed(2)}%
                        </span>
                    </div>
                    <div class="text-sm font-body font-medium text-neutral-200 mt-0.5">
                        {tempo().headline}
                    </div>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                    <div class="rounded-md bg-[#141416] border border-white/10 px-2.5 py-1 text-center">
                        <div class="text-[10px] font-body uppercase text-neutral-500">
                            Early &lt;25m
                        </div>
                        <div
                            class={cn(
                                "text-xs font-body font-semibold tabular-nums",
                                getDeltaClass(tempo().earlyDeltaPct, 0.35),
                            )}
                        >
                            {tempo().earlyAnchoredPct.toFixed(1)}% (
                            {formatSignedDelta(tempo().earlyDeltaPct, 1)}%)
                        </div>
                    </div>
                    <div class="rounded-md bg-[#141416] border border-white/10 px-2.5 py-1 text-center">
                        <div class="text-[10px] font-body uppercase text-neutral-500">
                            Mid 25–30m
                        </div>
                        <div
                            class={cn(
                                "text-xs font-body font-semibold tabular-nums",
                                getDeltaClass(tempo().midDeltaPct, 0.35),
                            )}
                        >
                            {tempo().midAnchoredPct.toFixed(1)}% (
                            {formatSignedDelta(tempo().midDeltaPct, 1)}%)
                        </div>
                    </div>
                    <div class="rounded-md bg-[#141416] border border-white/10 px-2.5 py-1 text-center">
                        <div class="text-[10px] font-body uppercase text-neutral-500">
                            Late 30m+
                        </div>
                        <div
                            class={cn(
                                "text-xs font-body font-semibold tabular-nums",
                                getDeltaClass(tempo().lateDeltaPct, 0.35),
                            )}
                        >
                            {tempo().lateAnchoredPct.toFixed(1)}% (
                            {formatSignedDelta(tempo().lateDeltaPct, 1)}%)
                        </div>
                    </div>
                </div>
            </div>

            <div class="h-60 w-full">
                <ScalingChart curve={props.scalingCurve} />
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] font-body text-neutral-500 border-t border-white/[0.06] pt-2">
                <span>
                    Pure game-phase scaling shape from 30-day time buckets
                    (prior = 50 games), centered on your team&apos;s true Draft
                    Score.
                </span>
                <div class="flex items-center gap-3 shrink-0">
                    <span class="text-blue-400 font-semibold">
                        Above 50% = Ally
                    </span>
                    <span class="text-red-400 font-semibold">
                        Below 50% = Enemy
                    </span>
                </div>
            </div>
        </section>
    );
}
