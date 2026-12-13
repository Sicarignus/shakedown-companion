import { For, type JSXElement, Show, createMemo } from "solid-js";
import { Icon } from "solid-heroicons";
import { check } from "solid-heroicons/solid-mini";
import {
    LOW_SAMPLE_PATCH_GAMES_THRESHOLD,
    type SkillAnomaly,
    analyzeSkillOrder,
    filterSituationalItems,
    isItemOwned,
    resolveRoleBuild,
} from "@draftgap/core/src/builds";
import type {
    CoreBuildEntry,
    ItemBuildsDataset,
    SkillMaxOrderEntry,
    StaticAbilityDetail,
    StaticItemMeta,
    StaticSpellData,
} from "@draftgap/core/src/builds/types";
import { ROLES, Role, SHORT_ROLE_LABELS } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { tooltip } from "../../../directives/tooltip";
import { cn } from "../../../utils/style";
import { InfoTooltip } from "../../common/InfoTooltip";
import {
    AbilityRichTooltipContent,
    ItemRichTooltipContent,
} from "../../common/RichGameTooltips";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { RunesAndSummonersSection } from "./RunesAndSummonersSection";
// eslint-disable-next-line
tooltip;

type GroupedItemCount = {
    itemId: string;
    count: number;
};

type CoreBuildDisplayBadge = {
    text: string;
    classes: string;
    tooltip?: string;
};

const HIGHEST_WR_BADGE_TOOLTIP =
    "Highest sample-adjusted (Bayesian) winrate among builds with \u2265 1% pickrate or \u2265 300 games (and strictly higher raw WR than the most popular build).";

const SKILL_CHIP_STYLES: Record<"Q" | "W" | "E" | "R", string> = {
    Q: "bg-sky-500/15 border-sky-400/50 text-sky-200",
    W: "bg-emerald-500/15 border-emerald-400/50 text-emerald-200",
    E: "bg-amber-500/15 border-amber-400/50 text-amber-200",
    R: "bg-purple-500/20 border-purple-400/55 text-purple-200",
};

const SKILL_LETTER_TEXT_COLORS: Record<string, string> = {
    Q: "text-sky-300",
    W: "text-emerald-300",
    E: "text-amber-300",
    R: "text-purple-300",
};

const MIN_ALT_SKILL_MAX_PICKRATE = 0.05;
const MIN_ALT_SKILL_MAX_GAMES = 100;
const SIGNIFICANT_ALT_SKILL_WR_GAIN = 0.01;

function formatCompactGames(games: number) {
    if (games >= 1000) {
        return `${(games / 1000).toFixed(1)}k`;
    }
    return String(Math.max(0, Math.round(games)));
}

function formatPct(value: number) {
    return `${(value * 100).toFixed(1)}%`;
}

function getWinrateClass(winrate: number) {
    if (winrate >= 0.54) return "text-emerald-300";
    if (winrate >= 0.51) return "text-blue-300";
    if (winrate < 0.48) return "text-red-300";
    return "text-neutral-200";
}

function groupStarterItemIds(itemIds: readonly string[]) {
    const grouped: GroupedItemCount[] = [];
    const indexById = new Map<string, number>();

    for (const id of itemIds) {
        const existingIdx = indexById.get(id);
        if (existingIdx !== undefined) {
            grouped[existingIdx]!.count += 1;
        } else {
            indexById.set(id, grouped.length);
            grouped.push({ itemId: id, count: 1 });
        }
    }

    return grouped;
}

function computeHonestCoreBadges(
    coreBuilds: readonly CoreBuildEntry[],
): CoreBuildDisplayBadge[] {
    if (coreBuilds.length === 0) return [];
    const row0Wr = coreBuilds[0]!.winrate;
    const maxOtherWr = coreBuilds
        .slice(1)
        .reduce((best, b) => Math.max(best, b.winrate), -1);
    const row0IsBestWr = row0Wr >= maxOtherWr;

    const bestAltWrIdx = row0IsBestWr
        ? -1
        : coreBuilds.reduce(
              (bestIdx, b, i) =>
                  i > 0 &&
                  b.label === "HIGHEST_WR" &&
                  b.winrate > row0Wr &&
                  (bestIdx === -1 || b.winrate > coreBuilds[bestIdx]!.winrate)
                      ? i
                      : bestIdx,
              -1,
          );

    return coreBuilds.map((_, idx) => {
        if (idx === 0) {
            if (row0IsBestWr) {
                return {
                    text: "POPULAR · BEST WR",
                    classes:
                        "bg-emerald-500/15 border-emerald-400/40 text-emerald-300",
                };
            }
            return {
                text: "POPULAR",
                classes: "bg-blue-500/15 border-blue-400/35 text-blue-300",
            };
        }

        if (!row0IsBestWr && idx === bestAltWrIdx) {
            return {
                text: "HIGHEST WR",
                classes:
                    "bg-emerald-500/15 border-emerald-400/40 text-emerald-300",
                tooltip: HIGHEST_WR_BADGE_TOOLTIP,
            };
        }

        return {
            text: `#${idx + 1}`,
            classes:
                "bg-neutral-800/90 border-white/10 text-neutral-400 tabular-nums",
        };
    });
}

function BuildItemIcon(props: {
    itemId: string;
    inventoryIds: readonly number[];
    itemMeta: Record<string, StaticItemMeta>;
    ddragonVersion: string;
    sizeClass?: string;
    stackCount?: number;
}) {
    const owned = createMemo(() =>
        props.inventoryIds.length > 0
            ? isItemOwned(props.itemId, props.inventoryIds, props.itemMeta)
            : false,
    );
    const meta = () => props.itemMeta[props.itemId];
    const iconFile = () => meta()?.icon ?? `${props.itemId}.png`;
    const itemName = () => meta()?.name ?? `Item ${props.itemId}`;
    const hasStackBadge = () => (props.stackCount ?? 1) > 1;

    return (
        <div
            data-tooltip-delay="100"
            class={cn(
                "relative rounded overflow-hidden bg-neutral-950 border shrink-0 transition",
                props.sizeClass ?? "w-9 h-9",
                owned()
                    ? "border-emerald-400 ring-1 ring-emerald-400/75"
                    : "border-white/15 hover:border-white/35",
            )}
            // @ts-ignore
            use:tooltip={{
                variant: "rich",
                placement: "top",
                content: () => (
                    <ItemRichTooltipContent
                        itemId={props.itemId}
                        inventoryIds={props.inventoryIds}
                        itemMeta={props.itemMeta}
                        ddragonVersion={props.ddragonVersion}
                    />
                ),
            }}
        >
            <img
                src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/item/${iconFile()}`}
                alt={itemName()}
                loading="lazy"
                class="w-full h-full object-cover"
            />
            <Show when={hasStackBadge()}>
                <span class="absolute bottom-0 right-0 px-1 py-0 text-[10px] font-bold leading-tight bg-black/85 text-neutral-100 rounded-tl tabular-nums">
                    {props.stackCount}
                </span>
            </Show>
            <Show when={owned()}>
                <span
                    class={cn(
                        "absolute w-3.5 h-3.5 bg-emerald-500 text-neutral-950 flex items-center justify-center shadow",
                        hasStackBadge()
                            ? "top-0 right-0 rounded-bl"
                            : "bottom-0 right-0 rounded-tl",
                    )}
                >
                    <Icon path={check} class="w-2.5 h-2.5" />
                </span>
            </Show>
        </div>
    );
}

function resolveAvailableBuildRoles(
    builds: ItemBuildsDataset["builds"],
    champId: string,
) {
    const champRoles = builds[champId];
    if (!champRoles) return [] as Role[];
    return ROLES.filter((r) => Boolean(champRoles[String(r)]));
}

type Props = {
    mode: "champ_select" | "in_game";
    champId: string;
    champAlias: string;
    champName: string;
    requestedRole: Role | null;
    onSelectRole: (role: Role) => void;
    isSelf?: boolean;
    inventoryIds?: readonly number[];
    headerRightSlot?: JSXElement;
    resetKey?: string;
};

export function ChampionBuildsView(props: Props) {
    const { dataset, staticGameData, itemBuilds } = useDataset();

    const ddragonVersion = () =>
        staticGameData()?.ddragonVersion ??
        itemBuilds()?.ddragonVersion ??
        dataset()?.version ??
        "";

    const itemMeta = () => staticGameData()?.itemMeta ?? {};

    const resolvedBuild = createMemo(() => {
        const builds = itemBuilds()?.builds;
        if (!props.champId || !builds) return null;
        return resolveRoleBuild(builds, props.champId, props.requestedRole, {
            use30DayStabilize: true,
        });
    });

    const availableRoles = createMemo(() => {
        const builds = itemBuilds()?.builds;
        if (!props.champId || !builds) return [] as Role[];
        return resolveAvailableBuildRoles(builds, props.champId);
    });

    const displayedRole = createMemo<Role | null>(() => {
        const res = resolvedBuild();
        if (res) {
            const parsed = Number(res.role) as Role;
            if (ROLES.includes(parsed)) return parsed;
        }
        if (props.requestedRole !== null) return props.requestedRole;
        return availableRoles()[0] ?? null;
    });

    const skillOrder = createMemo(() => {
        const staticData = staticGameData();
        if (!props.champId || !staticData) return undefined;
        const orders = staticData.skillOrders[props.champId];
        if (!orders) return undefined;
        const r = displayedRole();
        if (r !== null && orders[String(r)]) {
            return orders[String(r)];
        }
        return Object.values(orders).find(Boolean);
    });

    const selectedChampSpellsBySlot = createMemo(() => {
        const staticData = staticGameData();
        const map = new Map<string, StaticSpellData>();
        if (!props.champId || !staticData) return map;
        const champ = staticData.champions[props.champId];
        for (const spell of champ?.spells ?? []) {
            map.set(spell.slot, spell);
        }
        return map;
    });

    const selectedChampAbilityMetaBySlot = createMemo(() => {
        const staticData = staticGameData();
        const map = new Map<string, StaticAbilityDetail>();
        if (!props.champId || !staticData?.abilityMeta) return map;
        const entry = staticData.abilityMeta[props.champId];
        if (entry?.passive) {
            map.set("P", entry.passive);
        }
        for (const detail of entry?.spells ?? []) {
            map.set(detail.slot, detail);
        }
        return map;
    });

    const effectiveInventoryIds = () =>
        props.mode === "in_game" ? (props.inventoryIds ?? []) : [];

    const resetToken = () =>
        `${props.resetKey ?? props.champId}:${displayedRole() ?? "none"}`;

    const renderSkillPriorityBlock = (
        earlySkillOrder: readonly ("Q" | "W" | "E" | "R")[] | undefined,
        skillMaxOrders: readonly SkillMaxOrderEntry[] | undefined,
    ) => {
        const primaryStat = () => skillMaxOrders?.[0];
        const primaryOrder = () =>
            primaryStat()?.order ?? (skillOrder() as readonly string[] | undefined);
        const qualifiedAlternatives = () => {
            if (!skillMaxOrders || skillMaxOrders.length <= 1) return [];
            const baseWr = primaryStat()?.winrate ?? 0;
            return skillMaxOrders
                .slice(1)
                .filter(
                    (alt) =>
                        alt.pickrate >= MIN_ALT_SKILL_MAX_PICKRATE &&
                        alt.games >= MIN_ALT_SKILL_MAX_GAMES,
                )
                .map((alt) => ({
                    entry: alt,
                    wrGain: alt.winrate - baseWr,
                    isHigherWr: alt.winrate - baseWr >= SIGNIFICANT_ALT_SKILL_WR_GAIN,
                }));
        };
        const skillAnalysis = createMemo(() => analyzeSkillOrder(earlySkillOrder));
        const pivotInfoByLevel = createMemo(() => {
            const map = new Map<number, SkillAnomaly>();
            for (const anomaly of skillAnalysis().anomalies) {
                for (const lvl of anomaly.pivotLevels) {
                    if (!map.has(lvl)) {
                        map.set(lvl, anomaly);
                    }
                }
            }
            return map;
        });

        const progressionLabel = () => {
            const len = earlySkillOrder?.length ?? 0;
            return len > 0 ? `Lv 1-${len}` : "Lv 1-11";
        };

        return (
            <Show
                when={
                    primaryOrder() ||
                    (earlySkillOrder && earlySkillOrder.length > 0)
                }
            >
                <div class="flex flex-col gap-2 rounded-md bg-neutral-900/90 border border-white/10 px-3 py-2 min-w-0">
                    {/* Row 1: Primary Skill Max Icons + Anomaly Highlights */}
                    <Show
                        when={
                            primaryOrder() ||
                            skillAnalysis().anomalies.length > 0
                        }
                    >
                        <div class="flex flex-wrap items-center justify-between gap-2 min-w-0">
                            <Show when={primaryOrder()}>
                                {(order) => (
                                    <div class="flex flex-wrap items-center gap-2 min-w-0">
                                        <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400 shrink-0">
                                            Skill Max
                                        </span>
                                        <div class="flex items-center gap-1.5">
                                            <For each={order()}>
                                                {(slot, idx) => {
                                                    const spell = () =>
                                                        selectedChampSpellsBySlot().get(
                                                            slot,
                                                        );
                                                    const ability = () =>
                                                        selectedChampAbilityMetaBySlot().get(
                                                            slot,
                                                        );
                                                    const typedSlot = () =>
                                                        (slot === "Q" ||
                                                        slot === "W" ||
                                                        slot === "E" ||
                                                        slot === "R"
                                                            ? slot
                                                            : "Q") as
                                                            | "Q"
                                                            | "W"
                                                            | "E"
                                                            | "R";
                                                    return (
                                                        <>
                                                            <Show when={idx() > 0}>
                                                                <span class="text-neutral-500 text-xs font-semibold select-none">
                                                                    &rarr;
                                                                </span>
                                                            </Show>
                                                            <Show
                                                                when={spell()}
                                                                fallback={
                                                                    <span class="w-7 h-7 rounded border border-white/15 bg-neutral-800 flex items-center justify-center text-xs font-bold text-neutral-100">
                                                                        {slot}
                                                                    </span>
                                                                }
                                                            >
                                                                {(s) => (
                                                                    <div
                                                                        data-tooltip-delay="100"
                                                                        class="relative w-7 h-7 xl:w-8 xl:h-8 rounded overflow-hidden border border-white/15 bg-neutral-950 shrink-0"
                                                                        // @ts-ignore
                                                                        use:tooltip={{
                                                                            variant:
                                                                                "rich",
                                                                            placement:
                                                                                "top",
                                                                            content:
                                                                                () => (
                                                                                    <AbilityRichTooltipContent
                                                                                        slot={typedSlot()}
                                                                                        name={
                                                                                            ability()
                                                                                                ?.name ??
                                                                                            s()
                                                                                                .name
                                                                                        }
                                                                                        icon={
                                                                                            ability()
                                                                                                ?.icon ??
                                                                                            s()
                                                                                                .icon
                                                                                        }
                                                                                        ddragonVersion={ddragonVersion()}
                                                                                        cooldownBurn={
                                                                                            ability()
                                                                                                ?.cooldownBurn
                                                                                        }
                                                                                        costBurn={
                                                                                            ability()
                                                                                                ?.costBurn
                                                                                        }
                                                                                        rangeBurn={
                                                                                            ability()
                                                                                                ?.rangeBurn
                                                                                        }
                                                                                        description={
                                                                                            ability()
                                                                                                ?.description
                                                                                        }
                                                                                    />
                                                                                ),
                                                                        }}
                                                                    >
                                                                        <img
                                                                            src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${s().icon}`}
                                                                            alt={
                                                                                s()
                                                                                    .name
                                                                            }
                                                                            loading="lazy"
                                                                            class="w-full h-full object-cover"
                                                                        />
                                                                        <span class="absolute bottom-0 right-0 px-1 py-0 text-[9px] font-bold leading-tight bg-black/85 text-neutral-100 rounded-tl">
                                                                            {
                                                                                slot
                                                                            }
                                                                        </span>
                                                                    </div>
                                                                )}
                                                            </Show>
                                                        </>
                                                    );
                                                }}
                                            </For>
                                        </div>
                                        <Show when={primaryStat()}>
                                            {(stat) => (
                                                <span
                                                    data-tooltip-delay="100"
                                                    class="text-[11px] font-body tabular-nums text-neutral-400 whitespace-nowrap cursor-default"
                                                    // @ts-ignore
                                                    use:tooltip={{
                                                        placement: "top",
                                                        content: () => (
                                                            <span class="text-xs font-body text-neutral-100">
                                                                Primary Skill Max ({stat().order.join(" > ")}):{" "}
                                                                {formatPct(stat().winrate)} WR &middot;{" "}
                                                                {formatPct(stat().pickrate)} PR (
                                                                {stat().games.toLocaleString()} games)
                                                            </span>
                                                        ),
                                                    }}
                                                >
                                                    <span
                                                        class={cn(
                                                            "font-bold",
                                                            getWinrateClass(
                                                                stat().winrate,
                                                            ),
                                                        )}
                                                    >
                                                        {formatPct(
                                                            stat().winrate,
                                                        )}
                                                    </span>{" "}
                                                    ({formatPct(stat().pickrate)})
                                                </span>
                                            )}
                                        </Show>
                                    </div>
                                )}
                            </Show>

                            <Show when={skillAnalysis().anomalies.length > 0}>
                                <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                                    <For each={skillAnalysis().anomalies}>
                                        {(anomaly) => (
                                            <span
                                                data-tooltip-delay="100"
                                                class={cn(
                                                    "inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wide leading-none cursor-help",
                                                    anomaly.kind === "early_split"
                                                        ? "bg-amber-500/20 border-amber-400/65 text-amber-200 shadow-xs"
                                                        : "bg-sky-500/15 border-sky-400/45 text-sky-200",
                                                )}
                                                // @ts-ignore
                                                use:tooltip={{
                                                    placement: "top",
                                                    content: () => (
                                                        <span class="block max-w-xs text-xs font-body text-neutral-100 leading-snug">
                                                            {anomaly.description}
                                                        </span>
                                                    ),
                                                }}
                                            >
                                                {anomaly.badgeLabel}
                                            </span>
                                        )}
                                    </For>
                                </div>
                            </Show>
                        </div>
                    </Show>

                    {/* Row 2: Scannable Lv 1-11 Leveling Strip (or Lv 1-6 fallback) */}
                    <Show
                        when={earlySkillOrder && earlySkillOrder.length > 0}
                    >
                        <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span class="text-[11px] uppercase tracking-wider font-semibold text-neutral-400 mr-0.5 shrink-0">
                                {progressionLabel()}
                            </span>
                            <div class="flex flex-wrap items-center gap-1 min-w-0">
                                <For each={earlySkillOrder}>
                                    {(slot, idx) => {
                                        const level = () => idx() + 1;
                                        const spell = () =>
                                            selectedChampSpellsBySlot().get(
                                                slot,
                                            );
                                        const ability = () =>
                                            selectedChampAbilityMetaBySlot().get(
                                                slot,
                                            );
                                        const pivotAnomaly = () =>
                                            pivotInfoByLevel().get(level());
                                        const isSplitPivot = () =>
                                            pivotAnomaly()?.kind ===
                                            "early_split";
                                        const isDoublePivot = () =>
                                            pivotAnomaly()?.kind ===
                                            "early_double";
                                        const tooltipSubtitle = () => {
                                            const anomaly = pivotAnomaly();
                                            return anomaly
                                                ? `Learned at Lv ${level()} \u00B7 Pivot (${anomaly.badgeLabel})`
                                                : `Learned at Lv ${level()}`;
                                        };
                                        return (
                                            <div
                                                data-tooltip-delay="100"
                                                class={cn(
                                                    "relative w-[22px] sm:w-6 h-7 rounded border flex flex-col items-center justify-center leading-none shrink-0 tabular-nums transition",
                                                    SKILL_CHIP_STYLES[slot],
                                                    isSplitPivot() &&
                                                        "ring-1 ring-amber-400/95 border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.28)]",
                                                    isDoublePivot() &&
                                                        "ring-1 ring-sky-400/85 border-sky-300 shadow-[0_0_6px_rgba(56,189,248,0.24)]",
                                                )}
                                                // @ts-ignore
                                                use:tooltip={{
                                                    variant: "rich",
                                                    placement: "top",
                                                    content: () => (
                                                        <AbilityRichTooltipContent
                                                            slot={slot}
                                                            name={
                                                                ability()?.name ??
                                                                spell()?.name ??
                                                                slot
                                                            }
                                                            icon={
                                                                ability()?.icon ??
                                                                spell()?.icon ??
                                                                ""
                                                            }
                                                            ddragonVersion={ddragonVersion()}
                                                            subtitle={tooltipSubtitle()}
                                                            cooldownBurn={
                                                                ability()
                                                                    ?.cooldownBurn
                                                            }
                                                            costBurn={
                                                                ability()?.costBurn
                                                            }
                                                            rangeBurn={
                                                                ability()
                                                                    ?.rangeBurn
                                                            }
                                                            description={
                                                                ability()
                                                                    ?.description
                                                            }
                                                        />
                                                    ),
                                                }}
                                            >
                                                <Show when={pivotAnomaly()}>
                                                    <span
                                                        class={cn(
                                                            "absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full shadow",
                                                            isSplitPivot()
                                                                ? "bg-amber-300"
                                                                : "bg-sky-300",
                                                        )}
                                                    />
                                                </Show>
                                                <span class="text-[8px] font-body text-neutral-400 leading-none">
                                                    {level()}
                                                </span>
                                                <span class="text-[11px] font-bold leading-tight">
                                                    {slot}
                                                </span>
                                            </div>
                                        );
                                    }}
                                </For>
                            </div>
                        </div>
                    </Show>

                    {/* Row 3: Qualified Alternative Skill-Max Orders (>= 5% PR & >= 100 games) */}
                    <Show when={qualifiedAlternatives().length > 0}>
                        <div class="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/10 min-w-0">
                            <span class="text-[11px] uppercase tracking-wider font-semibold text-neutral-400 mr-0.5 shrink-0">
                                Alt Max
                            </span>
                            <For each={qualifiedAlternatives()}>
                                {(alt) => (
                                    <div
                                        data-tooltip-delay="100"
                                        class={cn(
                                            "inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-body tabular-nums leading-tight cursor-help transition",
                                            alt.isHigherWr
                                                ? "bg-emerald-500/12 border-emerald-400/50"
                                                : "bg-neutral-950/75 border-white/10",
                                        )}
                                        // @ts-ignore
                                        use:tooltip={{
                                            placement: "top",
                                            content: () => (
                                                <span class="block max-w-xs text-xs font-body text-neutral-100 leading-snug">
                                                    Alternative skill max{" "}
                                                    <strong>
                                                        {alt.entry.order.join(
                                                            " > ",
                                                        )}
                                                    </strong>
                                                    : {formatPct(alt.entry.winrate)}{" "}
                                                    WR &middot;{" "}
                                                    {formatPct(
                                                        alt.entry.pickrate,
                                                    )}{" "}
                                                    PR (
                                                    {alt.entry.games.toLocaleString()}{" "}
                                                    games)
                                                    {primaryStat()
                                                        ? ` · ${alt.wrGain >= 0 ? "+" : ""}${(alt.wrGain * 100).toFixed(1)}% WR vs ${primaryStat()!.order.join(" > ")}`
                                                        : ""}
                                                </span>
                                            ),
                                        }}
                                    >
                                        <span class="font-bold tracking-tight">
                                            <For each={alt.entry.order}>
                                                {(slot, idx) => (
                                                    <>
                                                        <Show when={idx() > 0}>
                                                            <span class="text-neutral-500 mx-0.5 font-normal">
                                                                &gt;
                                                            </span>
                                                        </Show>
                                                        <span
                                                            class={
                                                                SKILL_LETTER_TEXT_COLORS[
                                                                    slot
                                                                ] ??
                                                                "text-neutral-200"
                                                            }
                                                        >
                                                            {slot}
                                                        </span>
                                                    </>
                                                )}
                                            </For>
                                        </span>
                                        <span
                                            class={cn(
                                                "font-bold",
                                                getWinrateClass(
                                                    alt.entry.winrate,
                                                ),
                                            )}
                                        >
                                            {formatPct(alt.entry.winrate)}
                                        </span>
                                        <span class="text-neutral-400">
                                            {formatPct(alt.entry.pickrate)}
                                        </span>
                                        <Show when={alt.isHigherWr}>
                                            <span class="px-1 py-0 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold leading-tight">
                                                +{(alt.wrGain * 100).toFixed(1)}%
                                            </span>
                                        </Show>
                                    </div>
                                )}
                            </For>
                        </div>
                    </Show>
                </div>
            </Show>
        );
    };

    const renderItemBuildSections = (res: NonNullable<ReturnType<typeof resolvedBuild>>) => {
        const snap = () => res.snapshot;
        const badges = createMemo(() => computeHonestCoreBadges(snap().coreBuilds));
        const displayedSituational = createMemo(() =>
            props.mode === "in_game"
                ? filterSituationalItems(
                      snap().situational,
                      effectiveInventoryIds(),
                      itemMeta(),
                      6,
                  )
                : snap().situational.slice(0, 6),
        );

        return (
            <div class="@container flex flex-col gap-2.5 min-w-0">
                <div class="grid grid-cols-1 @[520px]:grid-cols-2 gap-2.5">
                    <div class="rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-2 flex flex-col gap-1.5 min-w-0">
                        <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                            Starter Items
                        </span>
                        <Show
                            when={snap().starters.length > 0}
                            fallback={
                                <span class="text-xs text-neutral-500">—</span>
                            }
                        >
                            <div class="flex flex-col gap-1.5">
                                <For each={snap().starters.slice(0, 3)}>
                                    {(starter) => {
                                        const grouped = () =>
                                            groupStarterItemIds(starter.itemIds);
                                        return (
                                            <div class="flex items-center justify-between gap-2 min-w-0">
                                                <div class="flex items-center gap-1 flex-wrap min-w-0">
                                                    <For each={grouped()}>
                                                        {(item) => (
                                                            <BuildItemIcon
                                                                itemId={
                                                                    item.itemId
                                                                }
                                                                stackCount={
                                                                    item.count
                                                                }
                                                                inventoryIds={effectiveInventoryIds()}
                                                                itemMeta={itemMeta()}
                                                                ddragonVersion={ddragonVersion()}
                                                                sizeClass="w-8 h-8 xl:w-9 xl:h-9"
                                                            />
                                                        )}
                                                    </For>
                                                </div>
                                                <div class="text-right tabular-nums leading-tight shrink-0">
                                                    <div
                                                        class={cn(
                                                            "text-xs font-bold",
                                                            getWinrateClass(
                                                                starter.winrate,
                                                            ),
                                                        )}
                                                    >
                                                        {formatPct(
                                                            starter.winrate,
                                                        )}
                                                    </div>
                                                    <div class="text-[11px] font-body text-neutral-400">
                                                        {formatPct(
                                                            starter.pickrate,
                                                        )}{" "}
                                                        (
                                                        {formatCompactGames(
                                                            starter.games,
                                                        )}
                                                        )
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    }}
                                </For>
                            </div>
                        </Show>
                    </div>

                    <div class="rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-2 flex flex-col gap-1.5 min-w-0">
                        <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                            Boots
                        </span>
                        <Show
                            when={snap().boots.length > 0}
                            fallback={
                                <span class="text-xs text-neutral-500">—</span>
                            }
                        >
                            <div class="flex flex-col gap-1.5">
                                <For each={snap().boots.slice(0, 3)}>
                                    {(boot) => (
                                        <div class="flex items-center justify-between gap-1.5 min-w-0">
                                            <div class="flex items-center gap-2 min-w-0">
                                                <BuildItemIcon
                                                    itemId={boot.itemId}
                                                    inventoryIds={effectiveInventoryIds()}
                                                    itemMeta={itemMeta()}
                                                    ddragonVersion={ddragonVersion()}
                                                    sizeClass="w-8 h-8 @[620px]:w-9 @[620px]:h-9"
                                                />
                                                <span class="text-xs font-body text-neutral-200 truncate">
                                                    {itemMeta()[boot.itemId]
                                                        ?.name ??
                                                        `Boots ${boot.itemId}`}
                                                </span>
                                            </div>
                                            <div class="text-right tabular-nums leading-tight shrink-0">
                                                <div
                                                    class={cn(
                                                        "text-xs font-bold",
                                                        getWinrateClass(
                                                            boot.winrate,
                                                        ),
                                                    )}
                                                >
                                                    {formatPct(boot.winrate)}
                                                </div>
                                                <div class="text-[11px] font-body text-neutral-400 whitespace-nowrap">
                                                    {formatPct(boot.pickrate)} (
                                                    {formatCompactGames(
                                                        boot.games,
                                                    )}
                                                    )
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </For>
                            </div>
                        </Show>
                    </div>
                </div>

                <Show when={(snap().supportUpgrades?.length ?? 0) > 0}>
                    <div class="rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-2 flex flex-col gap-1.5 min-w-0">
                        <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                            Support Upgrade
                        </span>
                        <div class="grid grid-cols-1 @[520px]:grid-cols-3 gap-2">
                            <For each={(snap().supportUpgrades ?? []).slice(0, 3)}>
                                {(upgrade) => (
                                    <div class="flex items-center justify-between gap-2 rounded bg-neutral-950/75 border border-white/10 px-2 py-1.5 min-w-0">
                                        <div class="flex items-center gap-2 min-w-0">
                                            <BuildItemIcon
                                                itemId={upgrade.itemId}
                                                inventoryIds={effectiveInventoryIds()}
                                                itemMeta={itemMeta()}
                                                ddragonVersion={ddragonVersion()}
                                                sizeClass="w-8 h-8"
                                            />
                                            <span class="text-xs font-body text-neutral-200 truncate">
                                                {itemMeta()[upgrade.itemId]
                                                    ?.name ??
                                                    `Upgrade ${upgrade.itemId}`}
                                            </span>
                                        </div>
                                        <div class="text-right tabular-nums leading-tight shrink-0">
                                            <div
                                                class={cn(
                                                    "text-xs font-bold",
                                                    getWinrateClass(
                                                        upgrade.winrate,
                                                    ),
                                                )}
                                            >
                                                {formatPct(upgrade.winrate)}
                                            </div>
                                            <div class="text-[11px] font-body text-neutral-400">
                                                {formatPct(upgrade.pickrate)} (
                                                {formatCompactGames(
                                                    upgrade.games,
                                                )}
                                                )
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </For>
                        </div>
                    </div>
                </Show>

                <div class="flex flex-col gap-1.5 min-w-0">
                    <div class="flex items-center gap-1.5">
                        <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                            Core Builds
                        </span>
                        <InfoTooltip
                            placement="right"
                            content={
                                <div class="max-w-xs text-xs font-body text-neutral-200 leading-snug">
                                    Empirical 3-Legendary purchase paths from
                                    Lolalytics (Mejai&apos;s excluded).{" "}
                                    <strong>POPULAR</strong> is #1 pickrate;{" "}
                                    <strong>HIGHEST WR</strong> uses a Bayesian
                                    score (&ge;1% pickrate or &ge;300 games,
                                    strictly higher raw WR); #3&ndash;#5 sort by
                                    games descending.
                                </div>
                            }
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <For each={snap().coreBuilds.slice(0, 5)}>
                            {(core, idx) => {
                                const badge = () =>
                                    badges()[idx()] ?? {
                                        text: `#${idx() + 1}`,
                                        classes:
                                            "bg-neutral-800/90 border-white/10 text-neutral-400 tabular-nums",
                                    };

                                return (
                                    <div class="flex flex-wrap @[430px]:flex-nowrap items-center justify-between gap-x-3 gap-y-1.5 px-2.5 py-1.5 rounded-md bg-neutral-900/90 border border-white/10 min-w-0">
                                        <div class="flex items-center gap-2 min-w-0 shrink-0">
                                            <Show
                                                when={badge().tooltip}
                                                fallback={
                                                    <span
                                                        class={cn(
                                                            "w-[110px] @[480px]:w-[118px] text-center px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-normal border shrink-0 whitespace-nowrap",
                                                            badge().classes,
                                                        )}
                                                    >
                                                        {badge().text}
                                                    </span>
                                                }
                                            >
                                                {(tip) => (
                                                    <span
                                                        data-tooltip-delay="100"
                                                        class={cn(
                                                            "w-[110px] @[480px]:w-[118px] text-center px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-normal border shrink-0 whitespace-nowrap cursor-help",
                                                            badge().classes,
                                                        )}
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            placement: "top",
                                                            content: () => (
                                                                <span class="block max-w-xs text-xs font-body text-neutral-100 leading-snug">
                                                                    {tip()}
                                                                </span>
                                                            ),
                                                        }}
                                                    >
                                                        {badge().text}
                                                    </span>
                                                )}
                                            </Show>

                                            <div class="flex items-center gap-1 @[480px]:gap-1.5 shrink-0">
                                                <For each={core.itemIds}>
                                                    {(itemId, itemIdx) => (
                                                        <>
                                                            <Show
                                                                when={
                                                                    itemIdx() >
                                                                    0
                                                                }
                                                            >
                                                                <span class="text-neutral-500 text-xs font-semibold select-none">
                                                                    &rarr;
                                                                </span>
                                                            </Show>
                                                            <BuildItemIcon
                                                                itemId={itemId}
                                                                inventoryIds={effectiveInventoryIds()}
                                                                itemMeta={itemMeta()}
                                                                ddragonVersion={ddragonVersion()}
                                                                sizeClass="w-7 h-7 @[480px]:w-8 @[480px]:h-8 @[620px]:w-9 @[620px]:h-9"
                                                            />
                                                        </>
                                                    )}
                                                </For>
                                            </div>
                                        </div>

                                        <div class="flex items-center gap-2.5 shrink-0 ml-auto tabular-nums">
                                            <div class="text-right leading-tight">
                                                <div class="text-xs font-body text-neutral-300 whitespace-nowrap">
                                                    {formatPct(core.pickrate)}
                                                </div>
                                                <div class="text-[11px] font-body text-neutral-500 whitespace-nowrap">
                                                    (
                                                    {formatCompactGames(
                                                        core.games,
                                                    )}
                                                    )
                                                </div>
                                            </div>
                                            <div
                                                class={cn(
                                                    "text-sm font-bold min-w-[46px] text-right whitespace-nowrap",
                                                    getWinrateClass(
                                                        core.winrate,
                                                    ),
                                                )}
                                            >
                                                {formatPct(core.winrate)}
                                            </div>
                                        </div>
                                    </div>
                                );
                            }}
                        </For>
                    </div>
                </div>

                <Show when={displayedSituational().length > 0}>
                    <div class="flex flex-col gap-1.5 min-w-0">
                        <div class="flex items-center gap-1.5">
                            <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                                Situational (4th / 5th)
                            </span>
                            <InfoTooltip
                                placement="right"
                                content={
                                    <div class="max-w-xs text-xs font-body text-neutral-200 leading-snug">
                                        Flexible 4th/5th Legendary options.
                                        In-game automatically hides owned
                                        items and Riot shop mutually exclusive
                                        items.
                                    </div>
                                }
                            />
                        </div>
                        <div class="grid grid-cols-3 @[480px]:grid-cols-6 gap-2">
                            <For each={displayedSituational()}>
                                {(item) => (
                                    <div class="flex flex-col items-center p-1.5 rounded-md bg-neutral-900/80 border border-white/10 min-w-0">
                                        <BuildItemIcon
                                            itemId={item.itemId}
                                            inventoryIds={effectiveInventoryIds()}
                                            itemMeta={itemMeta()}
                                            ddragonVersion={ddragonVersion()}
                                            sizeClass="w-[clamp(32px,2.6vw,38px)] h-[clamp(32px,2.6vw,38px)]"
                                        />
                                        <div class="text-[11px] leading-tight text-center tabular-nums mt-1 w-full truncate">
                                            <div
                                                class={cn(
                                                    "font-bold",
                                                    getWinrateClass(
                                                        item.winrate,
                                                    ),
                                                )}
                                            >
                                                {formatPct(item.winrate)}
                                            </div>
                                            <div class="text-neutral-400 truncate">
                                                {formatPct(item.pickrate)} (
                                                {formatCompactGames(item.games)}
                                                )
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </For>
                        </div>
                    </div>
                </Show>
            </div>
        );
    };

    return (
        <section class="@container flex flex-col min-w-0 min-h-0 bg-[#131418] border border-white/10 rounded-lg p-3 sm:p-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-white/10 shrink-0 min-w-0">
                <div class="flex items-center gap-2 min-w-0 flex-wrap">
                    <span class="w-1 h-5 rounded-full bg-blue-400/85 shrink-0" />
                    <Show when={props.champAlias && ddragonVersion()}>
                        <div class="w-8 h-8 rounded overflow-hidden border border-blue-400/40 bg-neutral-950 shrink-0">
                            <img
                                src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${props.champAlias}.png`}
                                alt={props.champName}
                                loading="lazy"
                                class="w-full h-full object-cover scale-[1.11]"
                            />
                        </div>
                    </Show>
                    <h2 class="text-base sm:text-lg font-semibold uppercase tracking-wide text-neutral-100 truncate">
                        {props.champName}
                    </h2>

                    <Show
                        when={availableRoles().length > 1}
                        fallback={
                            <Show when={displayedRole() !== null}>
                                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-800 border border-white/10 text-[11px] font-semibold uppercase text-blue-300 shrink-0">
                                    <RoleIcon
                                        role={displayedRole()!}
                                        class="w-3.5 h-3.5"
                                    />
                                    {SHORT_ROLE_LABELS[displayedRole()!]}
                                </span>
                            </Show>
                        }
                    >
                        <select
                            aria-label="Select build role"
                            value={
                                displayedRole() !== null
                                    ? String(displayedRole())
                                    : ""
                            }
                            onChange={(e) => {
                                const val = Number(
                                    e.currentTarget.value,
                                ) as Role;
                                if (ROLES.includes(val)) {
                                    props.onSelectRole(val);
                                }
                            }}
                            class="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/15 px-2 py-0.5 text-[11px] font-semibold uppercase text-blue-300 focus:outline-none cursor-pointer shrink-0"
                        >
                            <For each={availableRoles()}>
                                {(r) => (
                                    <option
                                        value={String(r)}
                                        selected={displayedRole() === r}
                                    >
                                        {SHORT_ROLE_LABELS[r]}
                                    </option>
                                )}
                            </For>
                        </select>
                    </Show>

                    <Show when={props.isSelf}>
                        <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase bg-blue-500/15 border border-blue-400/35 text-blue-300 shrink-0">
                            YOU
                        </span>
                    </Show>

                    <Show when={resolvedBuild()}>
                        {(res) => (
                            <div class="flex items-center gap-1.5 shrink-0">
                                <Show
                                    when={res().used30DayData}
                                    fallback={
                                        <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-neutral-800 border border-white/15 text-neutral-300 leading-none">
                                            PATCH
                                        </span>
                                    }
                                >
                                    <span
                                        data-tooltip-delay="100"
                                        class="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-amber-500/20 border border-amber-400/55 text-amber-200 leading-none cursor-default"
                                        // @ts-ignore
                                        use:tooltip={{
                                            placement: "top",
                                            content: () => (
                                                <span class="block max-w-xs text-xs font-body text-neutral-100 leading-snug">
                                                    Fallback to 30-day build
                                                    data (current patch &lt;{" "}
                                                    {LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString()}{" "}
                                                    games or missing build data)
                                                </span>
                                            ),
                                        }}
                                    >
                                        30D DATA
                                    </span>
                                </Show>
                                <span class="text-xs font-body text-neutral-400 tabular-nums">
                                    {formatCompactGames(res().snapshot.games)}{" "}
                                    games
                                </span>
                            </div>
                        )}
                    </Show>
                </div>

                <Show when={props.headerRightSlot}>{props.headerRightSlot}</Show>
            </div>

            <Show
                when={itemBuilds()}
                fallback={
                    <div class="flex-1 flex items-center justify-center p-4">
                        <div class="max-w-sm text-center rounded-md bg-[#16171b] border border-white/10 p-4">
                            <p class="text-sm font-semibold uppercase text-neutral-200">
                                Item Builds Unavailable
                            </p>
                            <p class="mt-1 text-xs font-body text-neutral-400">
                                Could not load item build statistics right now.
                            </p>
                        </div>
                    </div>
                }
            >
                <Show
                    when={resolvedBuild()}
                    fallback={
                        <div class="flex-1 flex items-center justify-center p-6">
                            <div class="max-w-md text-center rounded-md bg-[#16171b] border border-white/10 px-4 py-4">
                                <p class="text-xs font-body text-neutral-400">
                                    No build statistics available for this
                                    champion.
                                </p>
                            </div>
                        </div>
                    }
                >
                    {(res) => (
                        <div class="grid grid-cols-1 @[920px]:grid-cols-[44fr_56fr] gap-3 min-w-0">
                            <div class="flex flex-col gap-2.5 min-w-0">
                                <RunesAndSummonersSection
                                    mode={props.mode}
                                    runePages={res().snapshot.runePages}
                                    summoners={res().snapshot.summoners}
                                    staticGameData={staticGameData()}
                                    resetKey={resetToken()}
                                    used30DayData={res().used30DayData}
                                />
                                {renderSkillPriorityBlock(
                                    res().snapshot.earlySkillOrder,
                                    res().snapshot.skillMaxOrders,
                                )}
                            </div>
                            <div class="flex flex-col gap-2.5 min-w-0">
                                {renderItemBuildSections(res())}
                            </div>
                        </div>
                    )}
                </Show>
            </Show>
        </section>
    );
}
