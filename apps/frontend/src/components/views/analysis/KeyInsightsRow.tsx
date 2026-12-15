import { Show } from "solid-js";
import {
    formatSignedDelta,
    type DraftInsights,
} from "@shakedown/core/src/draft/analysis-view";
import type { Team } from "@shakedown/core/src/models/Team";
import { useDataset } from "../../../contexts/DatasetContext";
import { cn } from "../../../utils/style";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";

type Props = {
    insights: DraftInsights;
    onClickChampion?: (team: Team, championKey: string) => void;
};

export function KeyInsightsRow(props: Props) {
    const { dataset } = useDataset();
    const champName = (key: string) => dataset()?.championData[key]?.name ?? key;

    return (
        <section class="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Left: Top Matchup Edge */}
            <div class="bg-[#101218] border border-white/[0.06] rounded-xl px-4 py-3.5 flex flex-col gap-2">
                <div class="flex items-center justify-between">
                    <h3 class="text-xs font-semibold text-zinc-400">
                        Top Matchup Edge
                    </h3>
                </div>

                <div class="flex flex-col divide-y divide-white/[0.05]">
                    {/* Best Edge */}
                    <div class="py-1.5 flex items-center justify-between gap-3 min-w-0">
                        <span class="text-xs text-zinc-400 shrink-0 w-24">
                            Best Edge
                        </span>
                        <Show
                            when={props.insights.topAllyEdge}
                            fallback={
                                <span class="text-xs text-zinc-500">
                                    No significant edge yet
                                </span>
                            }
                        >
                            {(item) => (
                                <>
                                    <div class="flex items-center gap-1.5 min-w-0 flex-1">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    "ally",
                                                    item().championKeyA,
                                                )
                                            }
                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-100 hover:text-blue-300 transition-colors"
                                        >
                                            <RoleIcon
                                                role={item().roleA}
                                                class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                            />
                                            <ChampionIcon
                                                championKey={
                                                    item().championKeyA
                                                }
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(item().championKeyA)}
                                            </span>
                                        </button>
                                        <span class="text-xs text-zinc-500 shrink-0">
                                            vs
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    "opponent",
                                                    item().championKeyB,
                                                )
                                            }
                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-300 hover:text-red-300 transition-colors"
                                        >
                                            <ChampionIcon
                                                championKey={
                                                    item().championKeyB
                                                }
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(item().championKeyB)}
                                            </span>
                                        </button>
                                    </div>
                                    <span class="text-[13px] font-semibold text-emerald-400 tabular-nums shrink-0">
                                        {formatSignedDelta(item().allyDelta)}
                                    </span>
                                </>
                            )}
                        </Show>
                    </div>

                    {/* Biggest Threat */}
                    <div class="py-1.5 flex items-center justify-between gap-3 min-w-0">
                        <span class="text-xs text-zinc-400 shrink-0 w-24">
                            Biggest Threat
                        </span>
                        <Show
                            when={props.insights.biggestEnemyThreat}
                            fallback={
                                <span class="text-xs text-zinc-500">
                                    No major threat yet
                                </span>
                            }
                        >
                            {(item) => (
                                <>
                                    <div class="flex items-center gap-1.5 min-w-0 flex-1">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    "ally",
                                                    item().championKeyA,
                                                )
                                            }
                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-100 hover:text-blue-300 transition-colors"
                                        >
                                            <RoleIcon
                                                role={item().roleA}
                                                class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                            />
                                            <ChampionIcon
                                                championKey={
                                                    item().championKeyA
                                                }
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(item().championKeyA)}
                                            </span>
                                        </button>
                                        <span class="text-xs text-zinc-500 shrink-0">
                                            vs
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    "opponent",
                                                    item().championKeyB,
                                                )
                                            }
                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-300 hover:text-red-300 transition-colors"
                                        >
                                            <ChampionIcon
                                                championKey={
                                                    item().championKeyB
                                                }
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(item().championKeyB)}
                                            </span>
                                        </button>
                                    </div>
                                    <span class="text-[13px] font-semibold text-rose-400 tabular-nums shrink-0">
                                        {formatSignedDelta(item().allyDelta)}
                                    </span>
                                </>
                            )}
                        </Show>
                    </div>
                </div>
            </div>

            {/* Right: Synergy Spotlight */}
            <div class="bg-[#101218] border border-white/[0.06] rounded-xl px-4 py-3.5 flex flex-col gap-2">
                <div class="flex items-center justify-between">
                    <h3 class="text-xs font-semibold text-zinc-400">
                        Synergy Spotlight
                    </h3>
                </div>

                <div class="flex flex-col divide-y divide-white/[0.05]">
                    {/* Top / Weakest Ally Duo */}
                    <div class="py-1.5 flex items-center justify-between gap-3 min-w-0">
                        <span class="text-xs text-zinc-400 shrink-0 w-[122px]">
                            {props.insights.bestAllyDuo &&
                            formatSignedDelta(
                                props.insights.bestAllyDuo.delta,
                            ).startsWith("-")
                                ? "Weakest Ally Duo"
                                : "Top Ally Duo"}
                        </span>
                        <Show
                            when={props.insights.bestAllyDuo}
                            fallback={
                                <span class="text-xs text-zinc-500">
                                    Needs 2+ ally picks
                                </span>
                            }
                        >
                            {(item) => (
                                <>
                                    <div class="flex items-center gap-1.5 min-w-0 flex-1">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    "ally",
                                                    item().championKeyA,
                                                )
                                            }
                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-100 hover:text-blue-300 transition-colors"
                                        >
                                            <ChampionIcon
                                                championKey={
                                                    item().championKeyA
                                                }
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(item().championKeyA)}
                                            </span>
                                        </button>
                                        <span class="text-xs text-zinc-500 shrink-0">
                                            +
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    "ally",
                                                    item().championKeyB,
                                                )
                                            }
                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-200 hover:text-blue-300 transition-colors"
                                        >
                                            <ChampionIcon
                                                championKey={
                                                    item().championKeyB
                                                }
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(item().championKeyB)}
                                            </span>
                                        </button>
                                    </div>
                                    <span
                                        class={cn(
                                            "text-[13px] font-semibold tabular-nums shrink-0",
                                            item().delta >= 0
                                                ? "text-emerald-400"
                                                : "text-rose-400",
                                        )}
                                    >
                                        {formatSignedDelta(item().delta)}
                                    </span>
                                </>
                            )}
                        </Show>
                    </div>

                    {/* Top / Weakest Enemy Duo */}
                    <div class="py-1.5 flex items-center justify-between gap-3 min-w-0">
                        <span class="text-xs text-zinc-400 shrink-0 w-[122px]">
                            {props.insights.biggestEnemyDuoOutlier &&
                            formatSignedDelta(
                                props.insights.biggestEnemyDuoOutlier.delta,
                            ).startsWith("-")
                                ? "Weakest Enemy Duo"
                                : "Top Enemy Duo"}
                        </span>
                        <Show
                            when={props.insights.biggestEnemyDuoOutlier}
                            fallback={
                                <span class="text-xs text-zinc-500">
                                    Needs 2+ enemy picks
                                </span>
                            }
                        >
                            {(item) => (
                                <>
                                    <div class="flex items-center gap-1.5 min-w-0 flex-1">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    "opponent",
                                                    item().championKeyA,
                                                )
                                            }
                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-100 hover:text-red-300 transition-colors"
                                        >
                                            <ChampionIcon
                                                championKey={
                                                    item().championKeyA
                                                }
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(item().championKeyA)}
                                            </span>
                                        </button>
                                        <span class="text-xs text-zinc-500 shrink-0">
                                            +
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    "opponent",
                                                    item().championKeyB,
                                                )
                                            }
                                            class="inline-flex items-center gap-1.5 min-w-0 text-[13px] font-medium text-zinc-200 hover:text-red-300 transition-colors"
                                        >
                                            <ChampionIcon
                                                championKey={
                                                    item().championKeyB
                                                }
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate">
                                                {champName(item().championKeyB)}
                                            </span>
                                        </button>
                                    </div>
                                    <span
                                        class={cn(
                                            "text-[13px] font-semibold tabular-nums shrink-0",
                                            item().delta >= 0
                                                ? "text-emerald-400"
                                                : "text-rose-400",
                                        )}
                                    >
                                        {formatSignedDelta(item().delta)}
                                    </span>
                                </>
                            )}
                        </Show>
                    </div>
                </div>
            </div>
        </section>
    );
}
