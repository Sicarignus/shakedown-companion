import { Show, createMemo } from "solid-js";
import type { DraftResult } from "@shakedown/core/src/draft/analysis";
import {
    formatSignedDelta,
    ratingToDeltaScore,
    type DraftInsights,
} from "@shakedown/core/src/draft/analysis-view";
import type { DraftHistoryEntry } from "@shakedown/core/src/draft/history";
import { ratingToWinrate } from "@shakedown/core/src/rating/ratings";
import { tooltip } from "../../../directives/tooltip";
import { cn } from "../../../utils/style";
import { InfoTooltip } from "../../common/InfoTooltip";
import { CopyPngButton, SavePngButton } from "../../common/PngActionButtons";
// eslint-disable-next-line
tooltip;

type Props = {
    analysis: DraftResult | undefined;
    loadedEntry: DraftHistoryEntry | undefined;
    damageAlert: DraftInsights["damageAlert"];
    blend30DaysActive: boolean;
    pngBusy: boolean;
    onUpdateLoaded: () => void;
    onSaveDraft: () => void;
    onCopyPng: () => Promise<boolean>;
    onSavePng: () => Promise<void> | void;
};

function deltaTextClass(delta: number, neutralThreshold = 0.05) {
    if (!Number.isFinite(delta) || Math.abs(delta) < neutralThreshold) {
        return "text-zinc-300";
    }
    return delta > 0 ? "text-emerald-400" : "text-rose-400";
}

export function VerdictBanner(props: Props) {
    const allyWinrate = createMemo(() =>
        props.analysis ? ratingToWinrate(props.analysis.totalRating) : 0.5,
    );
    const allyPct = createMemo(() => allyWinrate() * 100);
    const enemyPct = createMemo(() => 100 - allyPct());
    const edgePct = createMemo(() => allyPct() - 50);

    const metrics = createMemo(() => {
        const a = props.analysis;
        if (!a) return undefined;

        const baseDelta = ratingToDeltaScore(
            a.allyChampionRating.totalRating -
                a.enemyChampionRating.totalRating,
        );
        const matchupsDelta = ratingToDeltaScore(a.matchupRating.totalRating);
        const synergyDelta = ratingToDeltaScore(
            a.allyDuoRating.totalRating - a.enemyDuoRating.totalRating,
        );
        const blindDelta = ratingToDeltaScore(
            a.allyBlindPickRating - a.enemyBlindPickRating,
        );

        return {
            baseDelta,
            matchupsDelta,
            synergyDelta,
            blindDelta,
        };
    });

    const advantageBadge = createMemo(() => {
        const edge = edgePct();
        if (Math.abs(edge) < 0.2) {
            return {
                label: `Even ${edge >= 0 ? "+" : ""}${edge.toFixed(2)}%`,
                cls: "text-zinc-300 bg-[#171A23] border-white/[0.08]",
            };
        }
        if (edge > 0) {
            return {
                label: `Ally +${edge.toFixed(2)}%`,
                cls: "text-blue-300 bg-blue-500/10 border-blue-500/25",
            };
        }
        return {
            label: `Opponent +${Math.abs(edge).toFixed(2)}%`,
            cls: "text-red-300 bg-red-500/10 border-red-500/25",
        };
    });

    const barPosition = createMemo(() => {
        const clamped = Math.max(20, Math.min(80, allyPct()));
        return {
            allyWidth: `${clamped}%`,
            enemyWidth: `${100 - clamped}%`,
        };
    });

    return (
        <section class="bg-[#101218] border border-white/[0.06] rounded-xl p-5 flex flex-col gap-4">
            {/* Header Row */}
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-2.5">
                    <h2 class="text-sm font-semibold text-zinc-100 tracking-tight">
                        Draft Verdict
                    </h2>
                    <InfoTooltip content="Full 5v5 expected winrate combining champion base strength, all 25 cross-team matchups, ally/enemy duos, and blind-pick exposure." />
                    <Show when={props.blend30DaysActive}>
                        <span
                            class="px-2 py-0.5 rounded text-[11px] font-medium text-amber-300/85 bg-amber-400/10 border border-amber-400/20 cursor-default"
                            // @ts-ignore
                            use:tooltip={{
                                content:
                                    "Low-sample champions on the active patch are blended with 30-day baseline stability.",
                            }}
                        >
                            30D Blend
                        </span>
                    </Show>
                </div>

                {/* Quiet Ghost Action Buttons + PNG Icon Buttons */}
                <div class="flex flex-wrap items-center gap-1.5">
                    <Show when={props.loadedEntry}>
                        <button
                            type="button"
                            onClick={() => props.onUpdateLoaded()}
                            class="h-8 px-2.5 rounded-lg text-xs font-medium bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-zinc-200 transition-colors"
                        >
                            Update Saved
                        </button>
                    </Show>
                    <button
                        type="button"
                        onClick={() => props.onSaveDraft()}
                        disabled={!props.analysis}
                        class="h-8 px-2.5 rounded-lg text-xs font-medium bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-zinc-200 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                        Save Draft
                    </button>
                    <CopyPngButton
                        onCopy={() => props.onCopyPng()}
                        disabled={!props.analysis || props.pngBusy}
                    />
                    <SavePngButton
                        onSave={() => props.onSavePng()}
                        disabled={!props.analysis || props.pngBusy}
                    />
                </div>
            </div>

            {/* Hero Winrate Row */}
            <div class="flex flex-col gap-2.5">
                <div class="grid grid-cols-3 items-baseline gap-2">
                    <div class="flex items-baseline gap-2">
                        <span class="text-2xl sm:text-[28px] leading-none font-semibold text-blue-400 tabular-nums">
                            {allyPct().toFixed(2)}%
                        </span>
                        <span class="text-xs font-medium text-zinc-400">
                            Ally
                        </span>
                    </div>

                    <div class="flex justify-center">
                        <span
                            class={cn(
                                "px-2.5 py-0.5 rounded-md border text-xs font-medium tabular-nums whitespace-nowrap",
                                advantageBadge().cls,
                            )}
                        >
                            {advantageBadge().label}
                        </span>
                    </div>

                    <div class="flex items-baseline justify-end gap-2">
                        <span class="text-xs font-medium text-zinc-400">
                            Opponent
                        </span>
                        <span class="text-2xl sm:text-[28px] leading-none font-semibold text-red-400 tabular-nums">
                            {enemyPct().toFixed(2)}%
                        </span>
                    </div>
                </div>

                {/* 8px Split Bar with 50% Notch */}
                <div class="relative h-2 w-full rounded-full overflow-hidden bg-[#171A23] flex">
                    <div
                        class="h-full bg-blue-500 transition-[width] duration-300 ease-out"
                        style={{ width: barPosition().allyWidth }}
                    />
                    <div
                        class="h-full bg-red-500 transition-[width] duration-300 ease-out"
                        style={{ width: barPosition().enemyWidth }}
                    />
                    <div
                        class="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-[#090A0E] ring-1 ring-white/40 z-10 pointer-events-none"
                        aria-hidden="true"
                    />
                </div>
            </div>

            {/* Flat Metric Strip (divide-x, zero nested boxes) */}
            <Show when={metrics()}>
                {(m) => (
                    <div class="pt-3.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-4">
                        <div class="flex flex-wrap items-center divide-x divide-white/[0.06] -mx-3">
                            <div class="px-3 flex items-baseline gap-2">
                                <span class="text-xs text-zinc-400">
                                    Base Strength
                                </span>
                                <span
                                    class={cn(
                                        "text-sm font-semibold tabular-nums",
                                        deltaTextClass(m().baseDelta),
                                    )}
                                >
                                    {formatSignedDelta(m().baseDelta)}
                                </span>
                            </div>

                            <div class="px-3 flex items-baseline gap-2">
                                <span class="text-xs text-zinc-400">
                                    5v5 Matchups
                                </span>
                                <span
                                    class={cn(
                                        "text-sm font-semibold tabular-nums",
                                        deltaTextClass(m().matchupsDelta),
                                    )}
                                >
                                    {formatSignedDelta(m().matchupsDelta)}
                                </span>
                            </div>

                            <div class="px-3 flex items-baseline gap-2">
                                <span class="text-xs text-zinc-400">
                                    Team Synergy
                                </span>
                                <span
                                    class={cn(
                                        "text-sm font-semibold tabular-nums",
                                        deltaTextClass(m().synergyDelta),
                                    )}
                                >
                                    {formatSignedDelta(m().synergyDelta)}
                                </span>
                            </div>

                            <Show when={Math.abs(m().blindDelta) >= 0.05}>
                                <div class="px-3 flex items-baseline gap-2">
                                    <span class="text-xs text-zinc-400">
                                        Blind Risk
                                    </span>
                                    <span
                                        class={cn(
                                            "text-sm font-semibold tabular-nums",
                                            deltaTextClass(m().blindDelta),
                                        )}
                                    >
                                        {formatSignedDelta(m().blindDelta)}
                                    </span>
                                </div>
                            </Show>
                        </div>

                        <Show when={props.damageAlert.isSkewed}>
                            <span
                                class="px-2.5 py-0.5 rounded-md border text-xs font-medium tabular-nums shrink-0 text-amber-300/90 bg-amber-400/10 border-amber-400/20 cursor-default"
                                // @ts-ignore
                                use:tooltip={{
                                    content: () => props.damageAlert.headline,
                                }}
                            >
                                {props.damageAlert.shortBadgeLabel}
                            </span>
                        </Show>
                    </div>
                )}
            </Show>
        </section>
    );
}
