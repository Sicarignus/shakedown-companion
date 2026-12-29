import { For, Show } from "solid-js";
import {
    formatSignedDelta,
    type LaneBoardChampionSide,
    type LaneBoardRow,
} from "@shakedown/core/src/draft/analysis-view";
import { SHORT_ROLE_LABELS } from "@shakedown/core/src/models/Role";
import type { Team } from "@shakedown/core/src/models/Team";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { tooltip } from "../../../directives/tooltip";
import { cn } from "../../../utils/style";
import { HoverBadge } from "../../common/HoverBadge";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
// eslint-disable-next-line
tooltip;

type Props = {
    rows: LaneBoardRow[];
    onClickChampion?: (team: Team, championKey: string) => void;
};

const LOW_SAMPLE_GAMES = 1000;

function impactPillClass(delta: number) {
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.05) {
        return "text-zinc-300 bg-[#171A23] border-white/[0.08]";
    }
    return delta > 0
        ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
        : "text-rose-400 bg-rose-500/10 border-rose-500/20";
}

function subMetricTextClass(delta: number) {
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.05) {
        return "text-zinc-300";
    }
    return delta > 0 ? "text-emerald-400" : "text-rose-400";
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

export function LaneBoardTable(props: Props) {
    const { dataset } = useDataset();
    const { isAllyHovered } = useDraftAnalysis();

    const champName = (key: string) => dataset()?.championData[key]?.name ?? key;

    const renderTeamSide = (
        side: LaneBoardChampionSide | undefined,
        team: Team,
        roleLabel: string,
    ) => {
        const isEnemy = team === "opponent";

        return (
            <Show
                when={side}
                fallback={
                    <div
                        class={cn(
                            "flex items-center gap-3 min-w-0 py-1",
                            isEnemy ? "justify-end text-right" : "justify-start",
                        )}
                    >
                        <div
                            class={cn(
                                "w-9 h-9 rounded-lg border border-dashed border-white/[0.1] bg-[#171A23]/50 flex items-center justify-center text-[11px] text-zinc-600 shrink-0",
                                isEnemy && "order-2",
                            )}
                        >
                            —
                        </div>
                        <span
                            class={cn(
                                "text-xs text-zinc-500",
                                isEnemy && "order-1",
                            )}
                        >
                            Open {roleLabel}
                        </span>
                    </div>
                }
            >
                {(s) => {
                    const isLowSample = () =>
                        s().games !== undefined && s().games! < LOW_SAMPLE_GAMES;
                    const hovered = () =>
                        team === "ally" &&
                        isAllyHovered(s().championKey, s().role);

                    return (
                        <div
                            class={cn(
                                "flex items-center justify-between gap-3 min-w-0",
                                isEnemy && "flex-row-reverse",
                            )}
                        >
                            {/* Champion Identity + Sub-Breakdown */}
                            <div
                                class={cn(
                                    "flex items-center gap-2.5 min-w-0 flex-1",
                                    isEnemy && "flex-row-reverse text-right",
                                )}
                            >
                                <button
                                    type="button"
                                    onClick={() =>
                                        props.onClickChampion?.(
                                            team,
                                            s().championKey,
                                        )
                                    }
                                    class="relative shrink-0 rounded-lg overflow-hidden border border-white/[0.08] hover:border-white/25 transition-colors"
                                    title={`Inspect ${champName(s().championKey)}`}
                                >
                                    <ChampionIcon
                                        championKey={s().championKey}
                                        size={36}
                                        class="rounded-lg block"
                                    />
                                </button>

                                <div class="min-w-0 flex flex-col gap-0.5">
                                    <div
                                        class={cn(
                                            "flex items-center gap-1.5 min-w-0",
                                            isEnemy && "flex-row-reverse",
                                        )}
                                    >
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onClickChampion?.(
                                                    team,
                                                    s().championKey,
                                                )
                                            }
                                            class={cn(
                                                "text-[13.5px] font-medium text-zinc-100 truncate transition-colors",
                                                isEnemy
                                                    ? "hover:text-red-300"
                                                    : "hover:text-blue-300",
                                            )}
                                        >
                                            {champName(s().championKey)}
                                        </button>

                                        <Show when={hovered()}>
                                            <HoverBadge compact />
                                        </Show>

                                        <Show when={isLowSample()}>
                                            <LowSamplePill />
                                        </Show>
                                    </div>

                                    {/* Base · MU · Duo */}
                                    <div
                                        class={cn(
                                            "text-[11.5px] text-zinc-400 tabular-nums flex items-center flex-wrap gap-x-1.5",
                                            isEnemy && "justify-end",
                                        )}
                                    >
                                        <span>
                                            Base{" "}
                                            <span
                                                class={cn(
                                                    "font-medium",
                                                    subMetricTextClass(
                                                        s().baseDelta,
                                                    ),
                                                )}
                                            >
                                                {formatSignedDelta(
                                                    s().baseDelta,
                                                )}
                                            </span>
                                        </span>
                                        <span class="text-zinc-600">·</span>
                                        <span>
                                            MU{" "}
                                            <span
                                                class={cn(
                                                    "font-medium",
                                                    subMetricTextClass(
                                                        s().matchup5v5Delta,
                                                    ),
                                                )}
                                            >
                                                {formatSignedDelta(
                                                    s().matchup5v5Delta,
                                                )}
                                            </span>
                                        </span>
                                        <span class="text-zinc-600">·</span>
                                        <span>
                                            Duo{" "}
                                            <span
                                                class={cn(
                                                    "font-medium",
                                                    subMetricTextClass(
                                                        s().duoDelta,
                                                    ),
                                                )}
                                            >
                                                {formatSignedDelta(
                                                    s().duoDelta,
                                                )}
                                            </span>
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Net Impact Pill (+ = Emerald, - = Soft Rose on BOTH sides) */}
                            <div
                                class={cn(
                                    "px-2.5 py-1 rounded-md border text-xs font-semibold tabular-nums shrink-0 cursor-default",
                                    impactPillClass(s().netDelta),
                                )}
                                // @ts-ignore
                                use:tooltip={{
                                    content: () =>
                                        `Net Draft Score contribution for ${
                                            team === "ally"
                                                ? "Ally"
                                                : "Opponent"
                                        } team (${formatSignedDelta(
                                            s().netDelta,
                                        )})`,
                                }}
                            >
                                {formatSignedDelta(s().netDelta)}
                            </div>
                        </div>
                    );
                }}
            </Show>
        );
    };

    return (
        <section class="bg-[#101218] border border-white/[0.06] rounded-xl overflow-hidden">
            {/* Table Header */}
            <div class="grid grid-cols-[minmax(0,1fr)_96px_minmax(0,1fr)] items-center px-4 py-2.5 border-b border-white/[0.06] bg-[#13161E] text-xs font-medium">
                <div class="flex items-center gap-2 text-zinc-200">
                    <span class="w-1.5 h-3.5 rounded-full bg-blue-500 shrink-0" />
                    <span>Ally Team</span>
                </div>

                <div class="text-center text-zinc-400">Lane 1v1</div>

                <div class="flex items-center justify-end gap-2 text-zinc-200">
                    <span>Opponent Team</span>
                    <span class="w-1.5 h-3.5 rounded-full bg-red-500 shrink-0" />
                </div>
            </div>

            {/* Canonical 5 Role Rows */}
            <div class="divide-y divide-white/[0.05]">
                <For each={props.rows}>
                    {(row) => {
                        const lane = () => row.lane1v1;
                        const laneDisplay = () => {
                            const l = lane();
                            if (!l) {
                                return {
                                    text: "—",
                                    cls: "text-zinc-600",
                                    arrow: null as "left" | "right" | null,
                                };
                            }
                            if (Math.abs(l.allyDelta) < 0.05) {
                                return {
                                    text: "0.00",
                                    cls: "text-zinc-400",
                                    arrow: null as "left" | "right" | null,
                                };
                            }
                            if (l.allyDelta > 0) {
                                return {
                                    text: `+${l.allyDelta.toFixed(2)}`,
                                    cls: "text-blue-400",
                                    arrow: "left" as const,
                                };
                            }
                            return {
                                text: `+${Math.abs(l.allyDelta).toFixed(2)}`,
                                cls: "text-red-400",
                                arrow: "right" as const,
                            };
                        };

                        return (
                            <div class="grid grid-cols-[minmax(0,1fr)_96px_minmax(0,1fr)] items-center gap-2 px-4 py-3 hover:bg-white/[0.015] transition-colors">
                                {/* Ally Champion */}
                                <div class="min-w-0">
                                    {renderTeamSide(
                                        row.ally,
                                        "ally",
                                        SHORT_ROLE_LABELS[row.role],
                                    )}
                                </div>

                                {/* Center Lane 1v1 */}
                                <div
                                    class="flex flex-col items-center justify-center gap-1 px-1 cursor-default"
                                    // @ts-ignore
                                    use:tooltip={{
                                        content: () => {
                                            const l = lane();
                                            if (!l) {
                                                return `No direct ${SHORT_ROLE_LABELS[row.role]} lane matchup`;
                                            }
                                            return `Direct ${
                                                SHORT_ROLE_LABELS[row.role]
                                            } 1v1 lane edge: ${formatSignedDelta(
                                                l.allyDelta,
                                            )} (${Math.ceil(
                                                l.rawResult.games,
                                            ).toLocaleString()} games)`;
                                        },
                                    }}
                                >
                                    <RoleIcon
                                        role={row.role}
                                        class="w-4 h-4 text-zinc-400"
                                    />
                                    <span
                                        class={cn(
                                            "inline-flex items-center justify-center gap-1 leading-none text-[11.5px] font-semibold tabular-nums whitespace-nowrap",
                                            laneDisplay().cls,
                                        )}
                                    >
                                        <Show
                                            when={
                                                laneDisplay().arrow === "left"
                                            }
                                        >
                                            <svg
                                                viewBox="0 0 16 16"
                                                class="w-3.5 h-3.5 shrink-0"
                                                fill="none"
                                                stroke="currentColor"
                                                stroke-width="2"
                                                stroke-linecap="round"
                                                stroke-linejoin="round"
                                                aria-hidden="true"
                                            >
                                                <path d="M12.5 8H3.5M7 4.5L3.5 8L7 11.5" />
                                            </svg>
                                        </Show>
                                        <span>{laneDisplay().text}</span>
                                        <Show
                                            when={
                                                laneDisplay().arrow === "right"
                                            }
                                        >
                                            <svg
                                                viewBox="0 0 16 16"
                                                class="w-3.5 h-3.5 shrink-0"
                                                fill="none"
                                                stroke="currentColor"
                                                stroke-width="2"
                                                stroke-linecap="round"
                                                stroke-linejoin="round"
                                                aria-hidden="true"
                                            >
                                                <path d="M3.5 8H12.5M9 4.5L12.5 8L9 11.5" />
                                            </svg>
                                        </Show>
                                    </span>
                                </div>

                                {/* Opponent Champion */}
                                <div class="min-w-0">
                                    {renderTeamSide(
                                        row.enemy,
                                        "opponent",
                                        SHORT_ROLE_LABELS[row.role],
                                    )}
                                </div>
                            </div>
                        );
                    }}
                </For>
            </div>
        </section>
    );
}
