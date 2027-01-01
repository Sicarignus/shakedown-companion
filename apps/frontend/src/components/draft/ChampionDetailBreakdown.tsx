import { For, Show, createMemo } from "solid-js";
import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "@shakedown/core/src/builds/itemBuilds";
import type { ScoreBreakdown } from "@shakedown/core/src/draft/analysis";
import { formatSignedDelta } from "@shakedown/core/src/draft/analysis-view";
import type { RoleWeight } from "@shakedown/core/src/draft/flex-weighting";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import {
    displayNameByRole,
    Role,
    SHORT_ROLE_LABELS,
} from "@shakedown/core/src/models/Role";
import type { Team } from "@shakedown/core/src/models/Team";
import { useDataset } from "../../contexts/DatasetContext";
import { useMastery } from "../../contexts/MasteryContext";
import { useUser } from "../../contexts/UserContext";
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
import { ChampionIcon } from "../icons/ChampionIcon";
import { RoleIcon } from "../icons/roles/RoleIcon";
import {
    ChampionScalingSparkline,
    resolveChampionTimeBuckets,
} from "./ChampionScalingSparkline";
// eslint-disable-next-line
tooltip;

export type DetailPairItem = {
    championKey: string;
    role: Role;
    delta: number;
    games: number;
    isDirectLane?: boolean;
    isHovered?: boolean;
    roleWeights?: RoleWeight[];
};

export type ChampionDetailMasteryComfort = {
    result: MasteryComfortResult;
    nowMs: number;
    ownerLabel?: string;
    showMuteToggle?: boolean;
};

export type BanRoleTabOption = {
    role: Role;
    openProbability: number;
};

export type ChampionDetailBreakdownProps = {
    mode: "pick" | "ban" | "analysis";
    targetTeam: Team;
    championKey: string;
    role?: Role;
    baseWinrate?: number; // 0..1 raw WR
    used30DayBase?: boolean;
    pickrate?: number; // 0..1
    banRate?: number; // 0..1
    // Pick / Analysis metrics
    draftScore?: number; // 0..100 (effective score when mastery active)
    baseDraftScore?: number; // 0..100 (before mastery bonus)
    // Ban metrics
    scoreDelta?: number; // 0..1 fraction (matches BanTable formatPoints)
    banValue?: number; // 0..1 fraction (matches BanTable formatPoints)
    banRoleTabs?: {
        roles: BanRoleTabOption[];
        activeRole: Role;
        onSelectRole: (role: Role) => void;
    };
    breakdown: ScoreBreakdown;
    matchups: DetailPairItem[];
    synergies: DetailPairItem[];
    masteryComfort?: ChampionDetailMasteryComfort;
    onClickChampion?: (team: Team, championKey: string) => void;
    class?: string;
};

const DISPLAY_EPSILON = 0.00005;

function getScoreTextClass(scorePct: number) {
    if (scorePct < 45) return "text-winrate-shiggo";
    if (scorePct < 48.5) return "text-winrate-meh";
    if (scorePct < 51.5) return "text-winrate-okay";
    if (scorePct < 53) return "text-winrate-good";
    if (scorePct < 55) return "text-winrate-great";
    if (Number.isNaN(scorePct)) return "text-winrate-okay";
    return "text-winrate-volxd";
}

function formatBanPoints(value: number) {
    const sign =
        value > DISPLAY_EPSILON ? "+" : value < -DISPLAY_EPSILON ? "-" : "";
    return `${sign}${formatPercentage(Math.abs(value))}`;
}

function banPointsClass(value: number) {
    if (value > DISPLAY_EPSILON) return "text-emerald-400";
    if (value < -DISPLAY_EPSILON) return "text-rose-400";
    return "text-zinc-400";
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
    neutralClass = "text-zinc-400",
) {
    if (!Number.isFinite(delta) || Math.abs(delta) <= neutralThreshold) {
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
        <div class="relative w-16 sm:w-24 h-1.5 rounded-full bg-white/[0.06] overflow-hidden shrink-0">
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

export function resolveChampionBanRate(
    currDataset: Dataset | undefined,
    fullDataset: Dataset | undefined,
    championKey: string,
    role: Role | undefined,
): number | undefined {
    if (role === undefined) return undefined;
    const currRole = currDataset?.championData[championKey]?.statsByRole[role];
    const fullRole = fullDataset?.championData[championKey]?.statsByRole[role];

    const currBan = currRole?.banRate;
    const fullBan = fullRole?.banRate;

    if (
        currBan !== undefined &&
        Number.isFinite(currBan) &&
        (currBan > 0 || (currRole?.games ?? 0) >= LOW_SAMPLE_PATCH_GAMES_THRESHOLD)
    ) {
        return currBan;
    }

    if (fullBan !== undefined && Number.isFinite(fullBan)) {
        return fullBan;
    }

    if (currBan !== undefined && Number.isFinite(currBan)) {
        return currBan;
    }

    return undefined;
}

export function resolveChampionObservedWinrate(
    currDataset: Dataset | undefined,
    fullDataset: Dataset | undefined,
    championKey: string,
    role: Role | undefined,
    blend30DaysBase: boolean,
): { winrate: number | undefined; used30DayBase: boolean } {
    if (role === undefined) {
        return { winrate: undefined, used30DayBase: false };
    }

    const currRole = currDataset?.championData[championKey]?.statsByRole[role];
    const fullRole = fullDataset?.championData[championKey]?.statsByRole[role];
    const currGames = currRole?.games ?? 0;
    const fullGames = fullRole?.games ?? 0;

    if (
        blend30DaysBase &&
        currGames < LOW_SAMPLE_PATCH_GAMES_THRESHOLD &&
        fullGames > 0
    ) {
        return {
            winrate: fullRole!.wins / fullGames,
            used30DayBase: true,
        };
    }

    if (currGames > 0) {
        return {
            winrate: currRole!.wins / currGames,
            used30DayBase: false,
        };
    }

    if (fullGames > 0) {
        return {
            winrate: fullRole!.wins / fullGames,
            used30DayBase: true,
        };
    }

    return { winrate: undefined, used30DayBase: false };
}

export function ChampionDetailBreakdown(props: ChampionDetailBreakdownProps) {
    const { dataset, dataset30Days } = useDataset();
    const { toggleChampionComfortMuted } = useMastery();
    const { config } = useUser();

    const champName = (key: string) =>
        dataset()?.championData[key]?.name ?? key;

    const resolvedBanRate = createMemo(() => {
        if (props.banRate !== undefined && Number.isFinite(props.banRate)) {
            return props.banRate;
        }
        return resolveChampionBanRate(
            dataset(),
            dataset30Days(),
            props.championKey,
            props.role,
        );
    });

    const resolvedBaseWr = createMemo(() => {
        if (
            props.baseWinrate !== undefined &&
            Number.isFinite(props.baseWinrate)
        ) {
            return {
                winrate: props.baseWinrate,
                used30DayBase: Boolean(props.used30DayBase),
            };
        }
        return resolveChampionObservedWinrate(
            dataset(),
            dataset30Days(),
            props.championKey,
            props.role,
            config.blend30DaysBase,
        );
    });

    const timeSeries = createMemo(() =>
        resolveChampionTimeBuckets(
            dataset(),
            dataset30Days(),
            props.championKey,
            props.role,
        ),
    );

    const showMastery = () =>
        props.mode === "pick" && Boolean(props.masteryComfort);
    const activeBonusPct = () => props.masteryComfort?.result.bonusPct ?? 0;
    const hasComfortBonus = () =>
        showMastery() && activeBonusPct() >= 0.05;

    const factorItems = createMemo(() => [
        { label: "Base", value: props.breakdown.base },
        { label: "Matchups", value: props.breakdown.matchups },
        { label: "Synergy", value: props.breakdown.synergy },
        { label: "Blind Pick", value: props.breakdown.blindPick },
    ]);

    const maxAbsPair = createMemo(() =>
        Math.max(
            0.35,
            ...props.matchups.map((m) => Math.abs(m.delta)),
            ...props.synergies.map((s) => Math.abs(s.delta)),
        ),
    );

    const renderPairList = (
        title: string,
        items: DetailPairItem[],
        emptyText: string,
        clickTeam: Team,
        isMatchupList: boolean,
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
                <div class="flex flex-col divide-y divide-white/[0.04]">
                    <For each={items}>
                        {(item) => {
                            const inner = () => (
                                <>
                                    <div class="flex items-center gap-2 min-w-0">
                                        <RoleIcon
                                            role={item.role}
                                            class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                        />
                                        <ChampionIcon
                                            championKey={item.championKey}
                                            size={22}
                                            class="rounded shrink-0"
                                        />
                                        <span class="text-[13px] font-medium text-zinc-200 truncate">
                                            {champName(item.championKey)}
                                        </span>
                                        <Show
                                            when={
                                                item.roleWeights &&
                                                item.roleWeights.length >= 2
                                            }
                                        >
                                            {(() => {
                                                const weights =
                                                    item.roleWeights!;
                                                const topTwo = weights.slice(
                                                    0,
                                                    2,
                                                );
                                                const remainingPct =
                                                    weights.length >= 3
                                                        ? Math.round(
                                                              weights
                                                                  .slice(2)
                                                                  .reduce(
                                                                      (
                                                                          sum,
                                                                          rw,
                                                                      ) =>
                                                                          sum +
                                                                          rw.probability,
                                                                      0,
                                                                  ) * 100,
                                                          )
                                                        : 0;
                                                const hasRemaining =
                                                    weights.length >= 3 &&
                                                    remainingPct > 0;
                                                const fullLabel = weights
                                                    .map(
                                                        (rw) =>
                                                            `${SHORT_ROLE_LABELS[rw.role]} ${Math.round(rw.probability * 100)}%`,
                                                    )
                                                    .join(" · ");
                                                const readoutContent = () => (
                                                    <>
                                                        <For each={topTwo}>
                                                            {(rw, idx) => {
                                                                const isEmphasized =
                                                                    isMatchupList &&
                                                                    props.role !==
                                                                        undefined &&
                                                                    rw.role ===
                                                                        props.role &&
                                                                    rw.probability >=
                                                                        0.2;
                                                                return (
                                                                    <>
                                                                        <Show
                                                                            when={
                                                                                idx() >
                                                                                0
                                                                            }
                                                                        >
                                                                            <span>
                                                                                {" · "}
                                                                            </span>
                                                                        </Show>
                                                                        <span
                                                                            class={
                                                                                isEmphasized
                                                                                    ? "text-zinc-200 font-medium"
                                                                                    : undefined
                                                                            }
                                                                        >
                                                                            {
                                                                                SHORT_ROLE_LABELS[
                                                                                    rw
                                                                                        .role
                                                                                ]
                                                                            }{" "}
                                                                            {Math.round(
                                                                                rw.probability *
                                                                                    100,
                                                                            )}
                                                                            %
                                                                        </span>
                                                                    </>
                                                                );
                                                            }}
                                                        </For>
                                                        <Show
                                                            when={hasRemaining}
                                                        >
                                                            <span>
                                                                {` · +${remainingPct}%`}
                                                            </span>
                                                        </Show>
                                                    </>
                                                );
                                                return (
                                                    <Show
                                                        when={
                                                            weights.length >= 3
                                                        }
                                                        fallback={
                                                            <span class="text-[10px] text-zinc-400 tabular-nums shrink-0 whitespace-nowrap">
                                                                {readoutContent()}
                                                            </span>
                                                        }
                                                    >
                                                        <span
                                                            class="text-[10px] text-zinc-400 tabular-nums shrink-0 whitespace-nowrap cursor-default underline decoration-dotted decoration-zinc-600 underline-offset-2"
                                                            // @ts-ignore
                                                            use:tooltip={{
                                                                content:
                                                                    fullLabel,
                                                            }}
                                                        >
                                                            {readoutContent()}
                                                        </span>
                                                    </Show>
                                                );
                                            })()}
                                        </Show>
                                        <Show when={item.isHovered}>
                                            <span class="px-1.5 py-0.5 rounded bg-amber-400/[0.08] text-[10px] font-medium leading-none text-amber-300/80 shrink-0">
                                                Hover
                                            </span>
                                        </Show>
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
                                                "w-12 text-right text-xs font-semibold tabular-nums",
                                                deltaTextClass(item.delta),
                                            )}
                                        >
                                            {formatSignedDelta(item.delta)}
                                        </span>
                                    </div>
                                </>
                            );

                            return (
                                <Show
                                    when={props.onClickChampion}
                                    fallback={
                                        <div class="flex items-center justify-between gap-3 py-1.5 min-w-0">
                                            {inner()}
                                        </div>
                                    }
                                >
                                    <button
                                        type="button"
                                        onClick={() =>
                                            props.onClickChampion?.(
                                                clickTeam,
                                                item.championKey,
                                            )
                                        }
                                        class="flex items-center justify-between gap-3 py-1.5 px-1 -mx-1 rounded-md min-w-0 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                                    >
                                        {inner()}
                                    </button>
                                </Show>
                            );
                        }}
                    </For>
                </div>
            </Show>
        </div>
    );

    // Fixed spatial rule (§1.1): Ally ALWAYS Left, Opponent ALWAYS Right
    const leftColumn = createMemo(() =>
        props.targetTeam === "ally"
            ? {
                  title: "Synergies with Ally",
                  items: props.synergies,
                  emptyText:
                      "Pick other ally champions to view duo synergies.",
                  clickTeam: "ally" as Team,
                  isMatchup: false,
              }
            : {
                  title: "Matchups vs. Ally",
                  items: props.matchups,
                  emptyText:
                      "Pick ally champions to view matchup breakdown.",
                  clickTeam: "ally" as Team,
                  isMatchup: true,
              },
    );

    const rightColumn = createMemo(() =>
        props.targetTeam === "ally"
            ? {
                  title: "Matchups vs. Opponent",
                  items: props.matchups,
                  emptyText:
                      "Pick opponent champions to view matchup breakdown.",
                  clickTeam: "opponent" as Team,
                  isMatchup: true,
              }
            : {
                  title: "Synergies with Opponent",
                  items: props.synergies,
                  emptyText:
                      "Pick other opponent champions to view duo synergies.",
                  clickTeam: "opponent" as Team,
                  isMatchup: false,
              },
    );

    return (
        <div
            class={cn(
                "flex flex-col gap-3 min-w-0",
                props.mode !== "analysis" &&
                    "bg-[#141720] border-y border-white/[0.08] px-5 py-3.5",
                props.class,
            )}
            onClick={(e) => {
                if (props.mode !== "analysis") {
                    e.stopPropagation();
                }
            }}
        >
            {/* Optional Ban Multi-Role Switcher */}
            <Show
                when={
                    props.mode === "ban" &&
                    props.banRoleTabs &&
                    props.banRoleTabs.roles.length > 1
                }
            >
                <div class="flex flex-wrap items-center gap-1.5 pb-2.5 border-b border-white/[0.06]">
                    <For each={props.banRoleTabs!.roles}>
                        {(tab) => {
                            const isActive = () =>
                                tab.role === props.banRoleTabs!.activeRole;
                            return (
                                <button
                                    type="button"
                                    onClick={() =>
                                        props.banRoleTabs!.onSelectRole(
                                            tab.role,
                                        )
                                    }
                                    class={cn(
                                        "inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium leading-none transition-colors cursor-pointer",
                                        isActive()
                                            ? "bg-white/[0.09] text-zinc-100"
                                            : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]",
                                    )}
                                >
                                    <RoleIcon
                                        role={tab.role}
                                        class="w-3.5 h-3.5 shrink-0"
                                    />
                                    <span>{displayNameByRole[tab.role]}</span>
                                    <Show when={tab.openProbability < 0.995}>
                                        <span class="text-[10.5px] text-zinc-500 tabular-nums">
                                            {Math.round(
                                                tab.openProbability * 100,
                                            )}
                                            % open
                                        </span>
                                    </Show>
                                </button>
                            );
                        }}
                    </For>
                </div>
            </Show>

            {/* Zone 1: Aligned KPI Header (Left -> Right matching collapsed table order) */}
            <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2.5 pb-3 border-b border-white/[0.06]">
                <div class="flex flex-wrap items-end gap-x-5 gap-y-2 min-w-0 tabular-nums">
                    <div class="flex flex-col gap-0.5">
                        <div class="flex items-center gap-1">
                            <span class="text-[10px] uppercase tracking-wider text-zinc-500 leading-none">
                                Base WR
                            </span>
                            <Show when={resolvedBaseWr().used30DayBase}>
                                <span class="px-1 py-px rounded bg-amber-400/10 text-[9px] font-medium text-amber-300/85 leading-none">
                                    30D
                                </span>
                            </Show>
                        </div>
                        <span class="text-sm font-medium text-zinc-200 leading-none">
                            {resolvedBaseWr().winrate !== undefined
                                ? `${formatPercentage(resolvedBaseWr().winrate!, 2)}%`
                                : "—"}
                        </span>
                    </div>

                    <div class="flex flex-col gap-0.5">
                        <span class="text-[10px] uppercase tracking-wider text-zinc-500 leading-none">
                            Pickrate
                        </span>
                        <span class="text-sm font-medium text-zinc-300 leading-none">
                            {props.pickrate !== undefined &&
                            Number.isFinite(props.pickrate)
                                ? `${formatPercentage(props.pickrate, 1)}%`
                                : "—"}
                        </span>
                    </div>

                    <div class="flex flex-col gap-0.5">
                        <span class="text-[10px] uppercase tracking-wider text-zinc-500 leading-none">
                            Ban Rate
                        </span>
                        <span class="text-sm font-medium text-zinc-300 leading-none">
                            {resolvedBanRate() !== undefined
                                ? `${formatPercentage(resolvedBanRate()!, 1)}%`
                                : "—"}
                        </span>
                    </div>

                    <Show when={showMastery() && props.masteryComfort}>
                        {(mc) => (
                            <div class="flex flex-col gap-0.5">
                                <span class="text-[10px] uppercase tracking-wider text-zinc-500 leading-none">
                                    Mastery Comfort
                                </span>
                                <span
                                    class={cn(
                                        "text-sm leading-none",
                                        hasComfortBonus()
                                            ? cn(
                                                  "font-semibold",
                                                  mc().result.recencyFactor >=
                                                      0.5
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
                </div>

                {/* Rightmost primary metrics matching collapsed table */}
                <Show
                    when={props.mode === "ban"}
                    fallback={
                        <div class="flex flex-col items-end gap-0.5 ml-auto shrink-0 tabular-nums">
                            <div class="flex items-baseline gap-2">
                                <Show
                                    when={
                                        hasComfortBonus() &&
                                        props.baseDraftScore !== undefined
                                    }
                                >
                                    <span class="text-[11px] text-zinc-500">
                                        Base {props.baseDraftScore!.toFixed(2)}%
                                    </span>
                                </Show>
                                <span class="text-[10px] uppercase tracking-wider text-zinc-500 leading-none">
                                    Draft Score
                                </span>
                            </div>
                            <span
                                class={cn(
                                    "text-lg font-semibold leading-none",
                                    props.draftScore !== undefined
                                        ? getScoreTextClass(props.draftScore)
                                        : "text-zinc-300",
                                )}
                            >
                                {props.draftScore !== undefined
                                    ? `${props.draftScore.toFixed(2)}%`
                                    : "—"}
                            </span>
                        </div>
                    }
                >
                    <div class="flex items-end gap-x-5 ml-auto shrink-0 tabular-nums">
                        <div class="flex flex-col items-end gap-0.5">
                            <span class="text-[10px] uppercase tracking-wider text-zinc-500 leading-none">
                                Score Δ
                            </span>
                            <span
                                class={cn(
                                    "text-sm font-semibold leading-none",
                                    banPointsClass(props.scoreDelta ?? 0),
                                )}
                            >
                                {props.scoreDelta !== undefined
                                    ? formatBanPoints(props.scoreDelta)
                                    : "—"}
                            </span>
                        </div>

                        <div class="flex flex-col items-end gap-0.5">
                            <span class="text-[10px] uppercase tracking-wider text-zinc-500 leading-none">
                                Ban Value
                            </span>
                            <span
                                class={cn(
                                    "text-lg font-semibold leading-none",
                                    banPointsClass(
                                        Math.max(0, props.banValue ?? 0),
                                    ),
                                )}
                            >
                                {props.banValue !== undefined
                                    ? formatBanPoints(
                                          Math.max(0, props.banValue),
                                      )
                                    : "—"}
                            </span>
                        </div>
                    </div>
                </Show>
            </div>

            {/* Zone 2: Tightly Coupled 4-Factor Breakdown Grid */}
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-y-2.5 sm:gap-y-0 sm:divide-x divide-white/[0.06] border-b border-white/[0.06] pb-3">
                <For each={factorItems()}>
                    {(item, idx) => (
                        <div
                            class={cn(
                                "flex flex-col gap-0.5 min-w-0",
                                idx() === 0 ? "sm:pr-3" : "sm:px-3",
                                idx() === 3 && "sm:pr-0",
                                idx() % 2 === 1 && "pl-3 sm:pl-3",
                            )}
                        >
                            <Show
                                when={item.label === "Blind Pick"}
                                fallback={
                                    <span class="text-[10px] uppercase tracking-wider text-zinc-500 leading-none">
                                        {item.label}
                                    </span>
                                }
                            >
                                <span
                                    class="text-[10px] uppercase tracking-wider text-zinc-500 leading-none underline decoration-dotted decoration-zinc-600 underline-offset-2 cursor-help w-fit"
                                    // @ts-ignore
                                    use:tooltip={{
                                        content:
                                            "Counterpick risk penalty while the opposing lane role is still open. Scales with the probability that the direct lane opponent is not yet locked, and drops to 0.00 once the lane matchup is locked.",
                                    }}
                                >
                                    {item.label}
                                </span>
                            </Show>
                            <span
                                class={cn(
                                    "text-xs font-semibold tabular-nums leading-snug",
                                    deltaTextClass(item.value),
                                )}
                            >
                                {formatSignedDelta(item.value)}
                            </span>
                        </div>
                    )}
                </For>
            </div>

            {/* Zone 3: Winrate-by-Gametime Curve (+ Compact Mastery Block for Ally Pick) */}
            <Show
                when={showMastery() && props.masteryComfort}
                fallback={
                    <div class="border-b border-white/[0.06] pb-3">
                        <ChampionScalingSparkline series={timeSeries()} />
                    </div>
                }
            >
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
                        <div class="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.06] border-b border-white/[0.06] pb-3">
                            <div class="pb-3 md:pb-0 md:pr-4 min-w-0">
                                <ChampionScalingSparkline series={timeSeries()} />
                            </div>

                            <div class="pt-3 md:pt-0 md:pl-4 flex flex-col justify-center gap-1.5 min-w-0">
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                    <div class="flex items-baseline gap-2 min-w-0">
                                        <span class="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                                            Mastery
                                        </span>
                                        <span class="text-[11px] text-zinc-500">
                                            {formatDifficultyTierLabel(
                                                result().difficulty,
                                            )}{" "}
                                            difficulty
                                        </span>
                                    </div>

                                    <div class="flex items-center gap-2 shrink-0 tabular-nums">
                                        <span
                                            class={cn(
                                                "text-xs",
                                                result().status === "active" &&
                                                    result().bonusPct >= 0.05
                                                    ? cn(
                                                          "font-semibold",
                                                          result()
                                                              .recencyFactor >=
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
                                        <Show when={mc().showMuteToggle}>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    toggleChampionComfortMuted(
                                                        props.championKey,
                                                    )
                                                }
                                                class="px-1.5 py-0.5 rounded text-[10px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
                                            >
                                                {result().isMuted
                                                    ? "Restore"
                                                    : "Mute"}
                                            </button>
                                        </Show>
                                    </div>
                                </div>

                                <Show
                                    when={result().totalPoints > 0}
                                    fallback={
                                        <div class="text-xs text-zinc-400 tabular-nums">
                                            0 pts · No games played on{" "}
                                            {mc().ownerLabel ??
                                                "linked accounts"}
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
                                    when={
                                        !mc().ownerLabel &&
                                        perAccount().length > 0
                                    }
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
                                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 pt-0.5">
                                        <For each={perAccount()}>
                                            {(acc) => (
                                                <div class="flex items-center justify-between gap-2 text-[11px] tabular-nums min-w-0">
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
                        </div>
                    );
                }}
            </Show>

            {/* Zone 4: Unified 2-Column Matchups & Synergies Panel (Ally Left, Opponent Right) */}
            <div class="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.06] min-w-0">
                <div class="pb-3 md:pb-0 md:pr-4 min-w-0">
                    {renderPairList(
                        leftColumn().title,
                        leftColumn().items,
                        leftColumn().emptyText,
                        leftColumn().clickTeam,
                        leftColumn().isMatchup,
                    )}
                </div>
                <div class="pt-3 md:pt-0 md:pl-4 min-w-0">
                    {renderPairList(
                        rightColumn().title,
                        rightColumn().items,
                        rightColumn().emptyText,
                        rightColumn().clickTeam,
                        rightColumn().isMatchup,
                    )}
                </div>
            </div>
        </div>
    );
}
