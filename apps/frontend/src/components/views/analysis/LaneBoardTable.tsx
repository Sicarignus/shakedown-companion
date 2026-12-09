import { For, Show, createSignal } from "solid-js";
import { Icon } from "solid-heroicons";
import { exclamationTriangle } from "solid-heroicons/solid-mini";
import type { AnalyzeMatchupResult } from "@draftgap/core/src/draft/analysis";
import {
    LaneBoardChampionSide,
    LaneBoardRow,
    formatSignedDelta,
} from "@draftgap/core/src/draft/analysis-view";
import { SHORT_ROLE_LABELS } from "@draftgap/core/src/models/Role";
import { Team } from "@draftgap/core/src/models/Team";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { useUser } from "../../../contexts/UserContext";
import { tooltip } from "../../../directives/tooltip";
import { championName } from "../../../utils/i18n";
import { getDeltaClass } from "../../../utils/rating";
import { cn } from "../../../utils/style";
import { Dialog } from "../../common/Dialog";
import { HoverBadge } from "../../common/HoverBadge";
import { WinrateDecompositionDialog } from "../../dialogs/WinrateDecompositionDialog";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
// eslint-disable-next-line
tooltip;

type Props = {
    rows: LaneBoardRow[];
    onClickChampion?: (team: Team, championKey: string) => void;
};

function MatchupBreakdownTooltip(props: {
    side: LaneBoardChampionSide;
    champLabel: (key: string) => string;
}) {
    const positives = () =>
        props.side.matchups.filter((m) => m.delta > 0.005).slice(0, 3);
    const negatives = () =>
        [...props.side.matchups]
            .filter((m) => m.delta < -0.005)
            .sort((a, b) => a.delta - b.delta)
            .slice(0, 3);

    return (
        <div class="flex flex-col gap-1.5 text-xs font-body min-w-[205px]">
            <div class="flex items-center justify-between gap-4 border-b border-white/10 pb-1">
                <span class="font-semibold text-neutral-200">
                    {props.champLabel(props.side.championKey)} — 5v5 Matchups
                </span>
                <span
                    class={cn(
                        "font-bold tabular-nums",
                        getDeltaClass(props.side.matchup5v5Delta, 0.15),
                    )}
                >
                    {formatSignedDelta(props.side.matchup5v5Delta)}
                </span>
            </div>
            <Show
                when={props.side.matchups.length > 0}
                fallback={
                    <span class="text-neutral-400">
                        No opposing champions picked yet.
                    </span>
                }
            >
                <Show when={positives().length > 0}>
                    <div class="text-[10px] uppercase tracking-wider text-blue-300 font-semibold">
                        Best Matchups
                    </div>
                    <For each={positives()}>
                        {(m) => (
                            <div class="flex items-center justify-between gap-3">
                                <span class="text-neutral-300">
                                    vs {props.champLabel(m.opponentKey)}{" "}
                                    <span class="text-neutral-500">
                                        ({SHORT_ROLE_LABELS[m.opponentRole]})
                                    </span>
                                </span>
                                <span class="font-semibold tabular-nums text-blue-400">
                                    {formatSignedDelta(m.delta)}
                                </span>
                            </div>
                        )}
                    </For>
                </Show>
                <Show when={negatives().length > 0}>
                    <div class="text-[10px] uppercase tracking-wider text-red-300 font-semibold mt-0.5">
                        Hardest Matchups
                    </div>
                    <For each={negatives()}>
                        {(m) => (
                            <div class="flex items-center justify-between gap-3">
                                <span class="text-neutral-300">
                                    vs {props.champLabel(m.opponentKey)}{" "}
                                    <span class="text-neutral-500">
                                        ({SHORT_ROLE_LABELS[m.opponentRole]})
                                    </span>
                                </span>
                                <span class="font-semibold tabular-nums text-red-400">
                                    {formatSignedDelta(m.delta)}
                                </span>
                            </div>
                        )}
                    </For>
                </Show>
            </Show>
        </div>
    );
}

function impactBadgeClasses(delta: number, isTopImpact: boolean) {
    if (Math.abs(delta) <= 0.15) {
        return "bg-neutral-800/70 border-white/10 text-neutral-400";
    }
    if (delta > 0) {
        return cn(
            "bg-blue-500/12 border-blue-400/35 text-blue-300",
            isTopImpact && "ring-1 ring-blue-400/50 bg-blue-500/20 text-blue-200",
        );
    }
    return "bg-red-500/12 border-red-400/35 text-red-300";
}

function ImpactBadge(props: { side: LaneBoardChampionSide }) {
    return (
        <div
            class={cn(
                "shrink-0 min-w-[68px] text-center px-2.5 py-1.5 rounded-md border text-base font-body font-bold tabular-nums leading-none cursor-default",
                impactBadgeClasses(props.side.netDelta, props.side.isTopImpact),
            )}
            // @ts-ignore
            use:tooltip={{
                content: props.side.isTopImpact
                    ? "Team's highest overall Draft Score impact"
                    : "Net Draft Score impact (Base + 5v5 MU + Duo)",
            }}
        >
            {formatSignedDelta(props.side.netDelta)}
        </div>
    );
}

export function LaneBoardTable(props: Props) {
    const { dataset } = useDataset();
    const { config } = useUser();
    const { isAllyHovered } = useDraftAnalysis();

    const [selectedMatchup, setSelectedMatchup] =
        createSignal<AnalyzeMatchupResult>();
    const [dialogOpen, setDialogOpen] = createSignal(false);

    const champName = (key: string) => {
        const champ = dataset()?.championData[key];
        return champ ? championName(champ, config) : key;
    };

    const openMatchupModal = (raw: AnalyzeMatchupResult) => {
        setSelectedMatchup(raw);
        setDialogOpen(true);
    };

    const renderLane1v1Badge = (row: LaneBoardRow) => {
        const lane = row.lane1v1;
        if (!lane) {
            return (
                <span class="text-[11px] font-body text-neutral-600">—</span>
            );
        }
        const delta = lane.allyDelta;
        if (Math.abs(delta) <= 0.1) {
            return (
                <span class="px-2 py-0.5 rounded bg-neutral-800/80 border border-white/10 text-[11px] font-body font-semibold text-neutral-400 tabular-nums">
                    EVEN
                </span>
            );
        }
        if (delta > 0) {
            return (
                <span class="px-2 py-0.5 rounded bg-blue-500/15 border border-blue-400/35 text-xs font-body font-bold text-blue-300 tabular-nums whitespace-nowrap">
                    ◄ {formatSignedDelta(delta)}
                </span>
            );
        }
        return (
            <span class="px-2 py-0.5 rounded bg-red-500/15 border border-red-400/35 text-xs font-body font-bold text-red-300 tabular-nums whitespace-nowrap">
                +{Math.abs(delta).toFixed(2)} ►
            </span>
        );
    };

    return (
        <section class="rounded-xl border border-neutral-700/80 bg-primary overflow-hidden">
            <div class="overflow-x-auto">
                <div class="min-w-[680px]">
                    {/* Header Row */}
                    <div class="grid grid-cols-[minmax(0,1fr)_128px_minmax(0,1fr)] items-center bg-neutral-900/90 border-b border-white/10 text-[11px] font-body font-semibold uppercase tracking-wider">
                        <div class="py-2.5 pl-4 pr-3 flex items-center justify-between text-blue-400">
                            <span>Ally Team</span>
                            <span class="text-neutral-400">Impact</span>
                        </div>
                        <div
                            class="py-2.5 px-2 text-center bg-neutral-950/70 border-x border-white/10 text-neutral-300 cursor-default"
                            // @ts-ignore
                            use:tooltip={{
                                content: "Direct head-to-head lane matchup edge",
                            }}
                        >
                            Lane 1v1
                        </div>
                        <div class="py-2.5 pr-4 pl-3 flex items-center justify-between text-red-400">
                            <span class="text-neutral-400">Impact</span>
                            <span>Enemy Team</span>
                        </div>
                    </div>

                    {/* 5 Canonical Rows (TOP -> JGL -> MID -> BOT -> SUP) */}
                    <div class="divide-y divide-white/[0.07]">
                        <For each={props.rows}>
                            {(row) => {
                                const allyHovered = () =>
                                    row.ally
                                        ? isAllyHovered(
                                              row.ally.championKey,
                                              row.role,
                                          )
                                        : false;

                                return (
                                    <div class="grid grid-cols-[minmax(0,1fr)_128px_minmax(0,1fr)] items-stretch hover:bg-white/[0.02] transition-colors">
                                        {/* Left Zone: Ally Champion + Quiet Micro Breakdown + Impact */}
                                        <div
                                            class={cn(
                                                "py-3 pl-4 pr-3 flex items-center justify-between gap-3 min-w-0",
                                                allyHovered() &&
                                                    "bg-amber-500/10 shadow-[inset_3px_0_0_#fbbf24]",
                                            )}
                                        >
                                            <Show
                                                when={row.ally}
                                                fallback={
                                                    <span class="text-xs font-body uppercase text-neutral-600">
                                                        — Open{" "}
                                                        {
                                                            SHORT_ROLE_LABELS[
                                                                row.role
                                                            ]
                                                        }{" "}
                                                        —
                                                    </span>
                                                }
                                            >
                                                {(ally) => (
                                                    <>
                                                        <div class="flex items-center gap-3 min-w-0">
                                                            <button
                                                                type="button"
                                                                class="shrink-0 hover:brightness-110 transition"
                                                                onClick={() =>
                                                                    props.onClickChampion?.(
                                                                        "ally",
                                                                        ally()
                                                                            .championKey,
                                                                    )
                                                                }
                                                            >
                                                                <ChampionIcon
                                                                    championKey={
                                                                        ally()
                                                                            .championKey
                                                                    }
                                                                    size={38}
                                                                    class="ring-1 ring-blue-500/35"
                                                                />
                                                            </button>

                                                            <div class="flex flex-col min-w-0">
                                                                <div class="flex items-center gap-1.5 min-w-0">
                                                                    <button
                                                                        type="button"
                                                                        class="text-base uppercase tracking-wide text-neutral-100 hover:text-blue-300 transition whitespace-nowrap text-left"
                                                                        onClick={() =>
                                                                            props.onClickChampion?.(
                                                                                "ally",
                                                                                ally()
                                                                                    .championKey,
                                                                            )
                                                                        }
                                                                    >
                                                                        {champName(
                                                                            ally()
                                                                                .championKey,
                                                                        )}
                                                                    </button>
                                                                    <Show
                                                                        when={allyHovered()}
                                                                    >
                                                                        <HoverBadge
                                                                            compact
                                                                        />
                                                                    </Show>
                                                                    <Show
                                                                        when={
                                                                            ally()
                                                                                .games <
                                                                            1000
                                                                        }
                                                                    >
                                                                        <span
                                                                            class="inline-flex text-amber-400 shrink-0"
                                                                            // @ts-ignore
                                                                            use:tooltip={{
                                                                                content: `Small sample size (${Math.ceil(ally().games)} games)`,
                                                                            }}
                                                                        >
                                                                            <Icon
                                                                                path={
                                                                                    exclamationTriangle
                                                                                }
                                                                                class="w-4 h-4"
                                                                            />
                                                                        </span>
                                                                    </Show>
                                                                </div>

                                                                <div class="text-[11px] font-body text-neutral-400/75 tabular-nums whitespace-nowrap">
                                                                    Base{" "}
                                                                    {formatSignedDelta(
                                                                        ally()
                                                                            .baseDelta,
                                                                        1,
                                                                    )}{" "}
                                                                    ·{" "}
                                                                    <span
                                                                        class="underline decoration-dotted decoration-neutral-600 underline-offset-2 cursor-help hover:text-neutral-200 transition-colors"
                                                                        // @ts-ignore
                                                                        use:tooltip={{
                                                                            content:
                                                                                () => (
                                                                                    <MatchupBreakdownTooltip
                                                                                        side={ally()}
                                                                                        champLabel={
                                                                                            champName
                                                                                        }
                                                                                    />
                                                                                ),
                                                                        }}
                                                                    >
                                                                        5v5 MU{" "}
                                                                        {formatSignedDelta(
                                                                            ally()
                                                                                .matchup5v5Delta,
                                                                            1,
                                                                        )}
                                                                    </span>{" "}
                                                                    · Duo{" "}
                                                                    {formatSignedDelta(
                                                                        ally()
                                                                            .duoDelta,
                                                                        1,
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <ImpactBadge
                                                            side={ally()}
                                                        />
                                                    </>
                                                )}
                                            </Show>
                                        </div>

                                        {/* Center Zone: Lane Icon + Label + Direct 1v1 Pill */}
                                        <div class="py-2 px-2 bg-neutral-950/60 border-x border-white/10 flex items-center justify-center">
                                            <Show
                                                when={row.lane1v1}
                                                fallback={
                                                    <div class="flex flex-col items-center justify-center gap-0.5">
                                                        <div class="flex items-center gap-1 text-[10px] font-body uppercase text-neutral-500">
                                                            <RoleIcon
                                                                role={row.role}
                                                                class="w-3.5 h-3.5 opacity-75"
                                                            />
                                                            <span>
                                                                {
                                                                    SHORT_ROLE_LABELS[
                                                                        row.role
                                                                    ]
                                                                }
                                                            </span>
                                                        </div>
                                                        {renderLane1v1Badge(
                                                            row,
                                                        )}
                                                    </div>
                                                }
                                            >
                                                {(lane) => (
                                                    <button
                                                        type="button"
                                                        class="w-full flex flex-col items-center justify-center gap-1 rounded py-1 hover:bg-white/[0.04] transition"
                                                        onClick={() =>
                                                            openMatchupModal(
                                                                lane()
                                                                    .rawResult,
                                                            )
                                                        }
                                                    >
                                                        <div class="flex items-center gap-1 text-[10px] font-body font-semibold uppercase tracking-wider text-neutral-400">
                                                            <RoleIcon
                                                                role={row.role}
                                                                class="w-3.5 h-3.5 opacity-85"
                                                            />
                                                            <span>
                                                                {
                                                                    SHORT_ROLE_LABELS[
                                                                        row.role
                                                                    ]
                                                                }
                                                            </span>
                                                        </div>
                                                        {renderLane1v1Badge(
                                                            row,
                                                        )}
                                                    </button>
                                                )}
                                            </Show>
                                        </div>

                                        {/* Right Zone: Impact + Enemy Champion (Symmetrical) + Micro Breakdown */}
                                        <div class="py-3 pr-4 pl-3 flex items-center justify-between gap-3 min-w-0">
                                            <Show
                                                when={row.enemy}
                                                fallback={
                                                    <div class="ml-auto text-right text-xs font-body uppercase text-neutral-600">
                                                        — Open{" "}
                                                        {
                                                            SHORT_ROLE_LABELS[
                                                                row.role
                                                            ]
                                                        }{" "}
                                                        —
                                                    </div>
                                                }
                                            >
                                                {(enemy) => (
                                                    <>
                                                        <ImpactBadge
                                                            side={enemy()}
                                                        />

                                                        <div class="flex items-center justify-end gap-3 min-w-0">
                                                            <div class="flex flex-col items-end min-w-0">
                                                                <div class="flex items-center justify-end gap-1.5 min-w-0">
                                                                    <Show
                                                                        when={
                                                                            enemy()
                                                                                .games <
                                                                            1000
                                                                        }
                                                                    >
                                                                        <span
                                                                            class="inline-flex text-amber-400 shrink-0"
                                                                            // @ts-ignore
                                                                            use:tooltip={{
                                                                                content: `Small sample size (${Math.ceil(enemy().games)} games)`,
                                                                            }}
                                                                        >
                                                                            <Icon
                                                                                path={
                                                                                    exclamationTriangle
                                                                                }
                                                                                class="w-4 h-4"
                                                                            />
                                                                        </span>
                                                                    </Show>
                                                                    <button
                                                                        type="button"
                                                                        class="text-base uppercase tracking-wide text-neutral-100 hover:text-red-300 transition whitespace-nowrap text-right"
                                                                        onClick={() =>
                                                                            props.onClickChampion?.(
                                                                                "opponent",
                                                                                enemy()
                                                                                    .championKey,
                                                                            )
                                                                        }
                                                                    >
                                                                        {champName(
                                                                            enemy()
                                                                                .championKey,
                                                                        )}
                                                                    </button>
                                                                </div>

                                                                <div class="text-[11px] font-body text-neutral-400/75 tabular-nums whitespace-nowrap text-right">
                                                                    Base{" "}
                                                                    {formatSignedDelta(
                                                                        enemy()
                                                                            .baseDelta,
                                                                        1,
                                                                    )}{" "}
                                                                    ·{" "}
                                                                    <span
                                                                        class="underline decoration-dotted decoration-neutral-600 underline-offset-2 cursor-help hover:text-neutral-200 transition-colors"
                                                                        // @ts-ignore
                                                                        use:tooltip={{
                                                                            content:
                                                                                () => (
                                                                                    <MatchupBreakdownTooltip
                                                                                        side={enemy()}
                                                                                        champLabel={
                                                                                            champName
                                                                                        }
                                                                                    />
                                                                                ),
                                                                        }}
                                                                    >
                                                                        5v5 MU{" "}
                                                                        {formatSignedDelta(
                                                                            enemy()
                                                                                .matchup5v5Delta,
                                                                            1,
                                                                        )}
                                                                    </span>{" "}
                                                                    · Duo{" "}
                                                                    {formatSignedDelta(
                                                                        enemy()
                                                                            .duoDelta,
                                                                        1,
                                                                    )}
                                                                </div>
                                                            </div>

                                                            <button
                                                                type="button"
                                                                class="shrink-0 hover:brightness-110 transition"
                                                                onClick={() =>
                                                                    props.onClickChampion?.(
                                                                        "opponent",
                                                                        enemy()
                                                                            .championKey,
                                                                    )
                                                                }
                                                            >
                                                                <ChampionIcon
                                                                    championKey={
                                                                        enemy()
                                                                            .championKey
                                                                    }
                                                                    size={38}
                                                                    class="ring-1 ring-red-500/35"
                                                                />
                                                            </button>
                                                        </div>
                                                    </>
                                                )}
                                            </Show>
                                        </div>
                                    </div>
                                );
                            }}
                        </For>
                    </div>
                </div>
            </div>

            <Show when={selectedMatchup() !== undefined}>
                <Dialog open={dialogOpen()} onOpenChange={setDialogOpen}>
                    <WinrateDecompositionDialog data={selectedMatchup()!} />
                </Dialog>
            </Show>
        </section>
    );
}
