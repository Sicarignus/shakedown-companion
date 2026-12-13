import { For, Show } from "solid-js";
import { Icon } from "solid-heroicons";
import {
    arrowDownTray,
    bookmark,
    check,
    clipboardDocument,
    exclamationTriangle,
} from "solid-heroicons/solid";
import type { DraftResult } from "@draftgap/core/src/draft/analysis";
import type { DraftHistoryEntry } from "@draftgap/core/src/draft/history";
import {
    DamageProfileAlert,
    formatSignedDelta,
} from "@draftgap/core/src/draft/analysis-view";
import { winrateToRating } from "@draftgap/core/src/rating/ratings";
import { tooltip } from "../../../directives/tooltip";
import { getDeltaClass, getRatingClass } from "../../../utils/rating";
import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "../../../utils/stabilize";
import { cn } from "../../../utils/style";
import { buttonVariants } from "../../common/Button";
import { ScoreBreakdownTooltip } from "../../common/ScoreBreakdownTooltip";
// eslint-disable-next-line
tooltip;

type Props = {
    analysis: DraftResult | undefined;
    loadedEntry: DraftHistoryEntry | undefined;
    damageAlert?: DamageProfileAlert;
    blend30DaysActive?: boolean;
    pngBusy: boolean;
    onUpdateLoaded: () => void;
    onSaveDraft: () => void;
    onCopyPng: () => void;
    onSavePng: () => void;
};

function advantageBadge(delta: number) {
    if (Math.abs(delta) < 0.05) {
        return {
            label: "EVEN DRAFT",
            classes:
                "bg-neutral-800 border-white/15 text-neutral-300",
        };
    }
    if (delta > 0) {
        return {
            label: `ALLY +${delta.toFixed(2)}%`,
            classes:
                "bg-blue-500/20 border-blue-400/50 text-blue-300",
        };
    }
    return {
        label: `ENEMY +${Math.abs(delta).toFixed(2)}%`,
        classes:
            "bg-red-500/20 border-red-400/50 text-red-300",
    };
}

export function VerdictBanner(props: Props) {
    const allyScore = () => props.analysis?.draftScore ?? 50;
    const enemyScore = () => 100 - allyScore();
    const netDelta = () => allyScore() - 50;
    const clampedAllyWidth = () => Math.min(88, Math.max(12, allyScore()));
    const badge = () => advantageBadge(netDelta());

    const factorChips = () => {
        const b = props.analysis?.breakdown;
        if (!b) return [];
        const items = [
            {
                label: "Champ Strength",
                value: b.base,
                tip: "Net Ally vs Enemy base champion strength (Empirical-Bayes stabilized with gentle < 0.25% outlier protection)",
            },
            {
                label: "5v5 Matchups",
                value: b.matchups,
                tip: "Role-weighted matchup delta across all 25 Ally vs Enemy pairs",
            },
            {
                label: "Team Synergy",
                value: b.synergy,
                tip: "Net Ally duos vs Enemy duos synergy delta",
            },
        ];
        if (Math.abs(b.blindPick) >= 0.005) {
            items.push({
                label: "Blind Pick",
                value: b.blindPick,
                tip: "Net blind-pick counter risk while direct lane opponents remain unpicked",
            });
        }
        return items;
    };

    return (
        <section class="rounded-xl border border-neutral-700/80 bg-primary p-4 md:p-5 flex flex-col gap-4">
            {/* Top Utility Bar */}
            <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                <div class="flex items-center gap-2.5 flex-wrap">
                    <h2 class="text-xl uppercase tracking-wider text-neutral-100 leading-none">
                        Draft Verdict
                    </h2>
                    <Show when={props.blend30DaysActive}>
                        <span
                            class="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/45 text-[11px] font-body font-semibold text-amber-200 uppercase cursor-default"
                            // @ts-ignore
                            use:tooltip={{
                                content: (
                                    <>
                                        Automatic 30D Blend: draft winrates
                                        apply sample-weighted 30-day
                                        stabilization to damp small
                                        current-patch samples (picks &lt;{" "}
                                        {LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString()}{" "}
                                        games show a 30D badge).
                                    </>
                                ),
                            }}
                        >
                            30D Blend
                        </span>
                    </Show>
                    <Show when={props.loadedEntry}>
                        <span class="px-2 py-0.5 rounded bg-blue-500/15 border border-blue-400/40 text-[11px] font-body text-blue-200 uppercase">
                            Editing Saved Draft
                        </span>
                    </Show>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                    <Show when={props.loadedEntry}>
                        <button
                            type="button"
                            class={cn(
                                buttonVariants({ variant: "secondary" }),
                                "px-3 py-1.5 text-sm gap-1.5 border-blue-500/40 text-blue-200 hover:bg-blue-950/50",
                            )}
                            onClick={() => props.onUpdateLoaded()}
                        >
                            <Icon path={check} class="w-4 h-4" />
                            Update Saved Draft
                        </button>
                    </Show>
                    <button
                        type="button"
                        class={cn(
                            buttonVariants({ variant: "secondary" }),
                            "px-3 py-1.5 text-sm gap-1.5",
                        )}
                        onClick={() => props.onSaveDraft()}
                    >
                        <Icon path={bookmark} class="w-4 h-4" />
                        Save Draft
                    </button>
                    <button
                        type="button"
                        disabled={props.pngBusy}
                        class={cn(
                            buttonVariants({ variant: "secondary" }),
                            "px-3 py-1.5 text-sm gap-1.5 disabled:opacity-50",
                        )}
                        onClick={() => props.onCopyPng()}
                    >
                        <Icon path={clipboardDocument} class="w-4 h-4" />
                        Copy PNG
                    </button>
                    <button
                        type="button"
                        disabled={props.pngBusy}
                        class={cn(
                            buttonVariants({ variant: "secondary" }),
                            "px-3 py-1.5 text-sm gap-1.5 disabled:opacity-50",
                        )}
                        onClick={() => props.onSavePng()}
                    >
                        <Icon path={arrowDownTray} class="w-4 h-4" />
                        Save PNG
                    </button>
                </div>
            </div>

            {/* Center Tug-of-War Win-Chance Row */}
            <div class="grid grid-cols-1 md:grid-cols-[auto_1fr_auto] items-center gap-4 md:gap-6">
                {/* Ally Side */}
                <div
                    class="flex items-baseline gap-2.5 md:flex-col md:items-start md:gap-0 cursor-default"
                    // @ts-ignore
                    use:tooltip={{
                        content: () =>
                            props.analysis ? (
                                <ScoreBreakdownTooltip
                                    draftScore={props.analysis.draftScore}
                                    observedWinrate={
                                        props.analysis.observedWinrate
                                    }
                                    breakdown={props.analysis.breakdown}
                                    subtitle="Ally Draft Breakdown (50.00 = even)"
                                />
                            ) : null,
                    }}
                >
                    <span class="text-xs font-body font-bold uppercase tracking-widest text-blue-400">
                        Ally
                    </span>
                    <span
                        class={cn(
                            "text-4xl md:text-5xl font-semibold tabular-nums leading-none",
                            getRatingClass(
                                winrateToRating(allyScore() / 100),
                            ),
                        )}
                    >
                        {allyScore().toFixed(2)}%
                    </span>
                </div>

                {/* Proportional Tug-of-War Bar */}
                <div class="flex flex-col gap-2 min-w-0">
                    <div class="flex items-center justify-center">
                        <span
                            class={cn(
                                "px-3 py-0.5 rounded-full border text-xs font-body font-bold uppercase tracking-wider tabular-nums",
                                badge().classes,
                            )}
                        >
                            {badge().label}
                        </span>
                    </div>

                    <div class="relative h-4 w-full rounded-full overflow-hidden bg-[#111114] border border-white/15 flex">
                        <div
                            class="h-full bg-gradient-to-r from-blue-600 to-blue-400 transition-all duration-300"
                            style={{ width: `${clampedAllyWidth()}%` }}
                        />
                        <div class="h-full flex-1 bg-gradient-to-r from-red-400 to-red-600 transition-all duration-300" />
                        <div
                            aria-hidden="true"
                            class="absolute inset-y-0 left-1/2 -translate-x-1/2 w-0.5 bg-white/85 shadow-[0_0_6px_rgba(255,255,255,0.6)]"
                        />
                    </div>

                    <div class="flex items-center justify-between text-[11px] font-body text-neutral-500 px-0.5">
                        <span>Ally Edge</span>
                        <span>50% Even</span>
                        <span>Enemy Edge</span>
                    </div>
                </div>

                {/* Enemy Side */}
                <div
                    class="flex items-baseline justify-end gap-2.5 md:flex-col md:items-end md:gap-0 cursor-default"
                    // @ts-ignore
                    use:tooltip={{
                        content: () =>
                            props.analysis ? (
                                <ScoreBreakdownTooltip
                                    draftScore={enemyScore()}
                                    breakdown={{
                                        base: -props.analysis.breakdown.base,
                                        matchups:
                                            -props.analysis.breakdown.matchups,
                                        synergy:
                                            -props.analysis.breakdown.synergy,
                                        blindPick:
                                            -props.analysis.breakdown.blindPick,
                                    }}
                                    subtitle="Enemy Draft Breakdown (50.00 = even)"
                                />
                            ) : null,
                    }}
                >
                    <span class="text-xs font-body font-bold uppercase tracking-widest text-red-400">
                        Enemy
                    </span>
                    <span
                        class={cn(
                            "text-4xl md:text-5xl font-semibold tabular-nums leading-none",
                            getRatingClass(
                                winrateToRating(enemyScore() / 100),
                            ),
                        )}
                    >
                        {enemyScore().toFixed(2)}%
                    </span>
                </div>
            </div>

            {/* Net Factor Breakdown Chips (+ Conditional Single Damage Skew Warning) */}
            <div class="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <For each={factorChips()}>
                    {(chip) => (
                        <div
                            class="flex items-center gap-2 rounded-md border border-white/10 bg-[#141416] px-3 py-1.5 cursor-default"
                            // @ts-ignore
                            use:tooltip={{ content: chip.tip }}
                        >
                            <span class="text-xs uppercase tracking-wider text-neutral-400">
                                {chip.label}
                            </span>
                            <span
                                class={cn(
                                    "text-sm font-body font-semibold tabular-nums",
                                    getDeltaClass(chip.value, 0.15),
                                )}
                            >
                                {formatSignedDelta(chip.value)}
                            </span>
                        </div>
                    )}
                </For>

                <Show when={props.damageAlert?.isSkewed}>
                    <div
                        class="flex items-center gap-1.5 rounded-md border border-amber-400/45 bg-amber-500/12 px-3 py-1.5 text-xs font-body font-semibold text-amber-200 cursor-default"
                        // @ts-ignore
                        use:tooltip={{
                            content: () =>
                                props.damageAlert?.secondary
                                    ? `${props.damageAlert.headline} · ${props.damageAlert.secondary}`
                                    : (props.damageAlert?.headline ?? ""),
                        }}
                    >
                        <Icon
                            path={exclamationTriangle}
                            class="w-3.5 h-3.5 text-amber-300 shrink-0"
                        />
                        <span>
                            {props.damageAlert!.shortBadgeLabel ??
                                props.damageAlert!.headline}
                        </span>
                    </div>
                </Show>
            </div>
        </section>
    );
}
