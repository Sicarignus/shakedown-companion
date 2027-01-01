import {
    type Accessor,
    For,
    Show,
    createEffect,
    createMemo,
    createSignal,
    on,
    untrack,
} from "solid-js";
import { Icon } from "solid-heroicons";
import { check } from "solid-heroicons/solid-mini";
import {
    type SkillAnomaly,
    analyzeSkillOrder,
    isItemOwned,
    resolveActiveSkillOrderView,
} from "@shakedown/core/src/builds";
import type {
    ResolvedRoleBuild,
    StaticAbilityDetail,
    StaticItemMeta,
    StaticSpellData,
} from "@shakedown/core/src/builds/types";
import { Role } from "@shakedown/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import type { LiveRunes } from "../../../api/live-api";
import { tooltip } from "../../../directives/tooltip";
import {
    HIGHEST_WR_BADGE_TOOLTIP,
    orderSrAramCoreBuilds,
} from "../../../utils/coreBuildSort";
import type { BuildSelectionTarget } from "../../../utils/liveBuildMatch";
import { filterBuiltCoreSituationalItems } from "../../../utils/situationalFilter";
import { cn } from "../../../utils/style";
import { InfoTooltip } from "../../common/InfoTooltip";
import { LoadingIcon } from "../../icons/LoadingIcon";
import {
    AbilityRichTooltipContent,
    ItemRichTooltipContent,
} from "../../common/RichGameTooltips";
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

const SKILL_CHIP_STYLES: Record<"Q" | "W" | "E" | "R", string> = {
    Q: "bg-sky-500/15 border-sky-400/45 text-sky-200",
    W: "bg-emerald-500/15 border-emerald-400/45 text-emerald-200",
    E: "bg-amber-500/15 border-amber-400/45 text-amber-200",
    R: "bg-violet-500/20 border-violet-400/55 text-violet-200",
};

const SKILL_LETTER_TEXT_COLORS: Record<string, string> = {
    Q: "text-sky-300",
    W: "text-emerald-300",
    E: "text-amber-300",
    R: "text-violet-300",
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
    if (winrate >= 0.53) return "text-emerald-400";
    if (winrate >= 0.51) return "text-blue-400";
    if (winrate < 0.48) return "text-rose-400";
    return "text-zinc-200";
}

function formatAnomalyBadgeLabel(rawLabel: string) {
    return rawLabel.replace(/\bMAX\b/g, "Max");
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

function coreBuildBadgeToDisplay(
    badge: "popular_best_wr" | "popular" | "best_wr" | "rank",
    rankNumber: number,
): CoreBuildDisplayBadge {
    if (badge === "popular_best_wr") {
        return {
            text: "Popular · Best WR",
            classes:
                "bg-emerald-500/12 border-emerald-500/25 text-emerald-400",
        };
    }
    if (badge === "popular") {
        return {
            text: "Popular",
            classes: "bg-blue-500/12 border-blue-500/25 text-blue-300",
        };
    }
    if (badge === "best_wr") {
        return {
            text: "Best WR",
            classes:
                "bg-emerald-500/12 border-emerald-500/25 text-emerald-400",
            tooltip: HIGHEST_WR_BADGE_TOOLTIP,
        };
    }
    return {
        text: `#${rankNumber}`,
        classes: "bg-[#171A23] border-white/[0.08] text-zinc-400 tabular-nums",
    };
}

function BuildItemIcon(props: {
    itemId: string;
    inventoryIds: readonly number[];
    itemMeta: Record<string, StaticItemMeta>;
    ddragonVersion: string;
    sizeClass?: string;
    stackCount?: number;
    isNextTarget?: boolean;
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
                "relative rounded-lg overflow-hidden bg-[#090A0E] border shrink-0 transition",
                props.sizeClass ?? "w-9 h-9",
                owned()
                    ? "border-emerald-400/70 ring-1 ring-emerald-400/70"
                    : props.isNextTarget
                      ? "border-blue-400/60 ring-1 ring-blue-400/60"
                      : "border-white/[0.11] hover:border-white/30",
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
                class={cn(
                    "w-full h-full object-cover transition-opacity",
                    owned() && "opacity-65",
                )}
            />
            <Show when={hasStackBadge()}>
                <span class="absolute bottom-0 right-0 px-1 py-0 text-[10px] font-bold leading-tight bg-black/85 text-zinc-100 rounded-tl tabular-nums">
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

type Props = {
    mode: "champ_select" | "in_game";
    champId: string;
    displayedRole: Role | null;
    resolvedBuild: ResolvedRoleBuild | null;
    selectedRunePage: BuildSelectionTarget;
    onSelectRunePage: (sel: BuildSelectionTarget) => void;
    selectedSummoner: BuildSelectionTarget;
    onSelectSummoner: (sel: BuildSelectionTarget) => void;
    selectedSkillMaxIndex?: number;
    onSelectSkillMaxIndex?: (idx: number) => void;
    equippedRunes?: LiveRunes | null;
    equippedSummonerSpellIds?: readonly number[] | null;
    inventoryIds?: readonly number[];
    isAram?: boolean;
    disableStaticSkillFallback?: boolean;
    buildsDatasetAvailable?: boolean;
    buildsLoading?: boolean;
    onRetryBuilds?: () => void;
    staticDataError?: boolean;
    onRetryStaticData?: () => void;
    runesExpandedInGame?: boolean;
    onRunesExpandedInGameChange?: (expanded: boolean) => void;
};

export function ChampionBuildsView(props: Props) {
    const { dataset, staticGameData, itemBuilds, aramItemBuilds, aramDataset } =
        useDataset();

    const [localRunesExpanded, setLocalRunesExpanded] = createSignal(
        untrack(() => props.mode === "champ_select"),
    );
    const [localSkillMaxIndex, setLocalSkillMaxIndex] = createSignal(0);

    const selectedSkillMaxIndex = () =>
        props.selectedSkillMaxIndex ?? localSkillMaxIndex();

    const selectSkillMaxIndex = (idx: number) => {
        if (props.onSelectSkillMaxIndex) {
            props.onSelectSkillMaxIndex(idx);
            return;
        }
        setLocalSkillMaxIndex(idx);
    };

    createEffect(
        on(
            () => `${props.isAram ? "aram" : "sr"}:${props.champId}:${props.displayedRole ?? "none"}`,
            () => {
                setLocalSkillMaxIndex(0);
            },
            { defer: true },
        ),
    );

    const runesExpanded = () =>
        props.mode === "in_game" && props.runesExpandedInGame !== undefined
            ? props.runesExpandedInGame
            : localRunesExpanded();

    const setRunesExpanded = (expanded: boolean) => {
        if (props.mode === "in_game" && props.onRunesExpandedInGameChange) {
            props.onRunesExpandedInGameChange(expanded);
            return;
        }
        setLocalRunesExpanded(expanded);
    };

    createEffect(
        on(
            () => props.mode,
            (mode) => {
                setLocalRunesExpanded(mode === "champ_select");
            },
            { defer: true },
        ),
    );

    const ddragonVersion = () =>
        staticGameData()?.ddragonVersion ??
        (props.isAram
            ? (aramItemBuilds()?.ddragonVersion ?? aramDataset()?.version)
            : itemBuilds()?.ddragonVersion) ??
        dataset()?.version ??
        "";

    const itemMeta = () => staticGameData()?.itemMeta ?? {};

    const championName = createMemo(() => {
        if (!props.champId) return undefined;
        return (
            dataset()?.championData[props.champId]?.name ??
            staticGameData()?.champions[props.champId]?.name ??
            aramDataset()?.championData[props.champId]?.name ??
            props.champId
        );
    });

    const skillOrder = createMemo(() => {
        if (props.disableStaticSkillFallback) return undefined;
        const staticData = staticGameData();
        if (!props.champId || !staticData) return undefined;
        const orders = staticData.skillOrders[props.champId];
        if (!orders) return undefined;
        const r = props.displayedRole;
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

    const renderSkillPriorityBlock = (res: Accessor<ResolvedRoleBuild>) => {
        const skillMaxOrders = () => res().snapshot.skillMaxOrders;
        const primaryStat = () => skillMaxOrders()?.[0];
        const skillView = createMemo(() =>
            resolveActiveSkillOrderView({
                earlySkillOrder: res().snapshot.earlySkillOrder,
                skillMaxOrders: skillMaxOrders(),
                selectedIndex: selectedSkillMaxIndex(),
                fallbackOrder: skillOrder() as readonly string[] | undefined,
            }),
        );
        const earlySkillOrder = () => skillView().activeSequence;
        const activeStat = () => skillView().activeStat;
        const primaryOrder = () => skillView().activeOrder;
        const qualifiedAlternatives = () => {
            const orders = skillMaxOrders();
            if (!orders || orders.length <= 1) return [];
            const baseWr = primaryStat()?.winrate ?? 0;
            const activeIdx = skillView().activeIndex;
            return orders
                .map((entry, index) => ({ entry, index }))
                .filter(({ entry, index }) => {
                    if (index === activeIdx) return false;
                    if (index === 0) return true;
                    return (
                        entry.pickrate >= MIN_ALT_SKILL_MAX_PICKRATE &&
                        entry.games >= MIN_ALT_SKILL_MAX_GAMES
                    );
                })
                .map(({ entry, index }) => ({
                    entry,
                    index,
                    isMostPlayed: index === 0,
                    wrGain: entry.winrate - baseWr,
                    isHigherWr:
                        index > 0 &&
                        entry.winrate - baseWr >= SIGNIFICANT_ALT_SKILL_WR_GAIN,
                }));
        };
        const skillAnalysis = createMemo(() =>
            analyzeSkillOrder(earlySkillOrder()),
        );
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
            const len = earlySkillOrder()?.length ?? 0;
            return len > 0 ? `Lv 1–${len}` : "Lv 1–11";
        };

        return (
            <Show
                when={
                    primaryOrder() ||
                    ((earlySkillOrder()?.length ?? 0) > 0)
                }
            >
                <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-3.5 flex flex-col justify-between min-w-0">
                    <div class="flex flex-col gap-2.5 min-w-0">
                        {/* Row 1: Primary Skill Max Icons + Prominent Split-Max Anomaly Callouts */}
                        <Show
                            when={
                                primaryOrder() ||
                                skillAnalysis().anomalies.length > 0
                            }
                        >
                            <div class="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                                <div class="flex flex-wrap items-center gap-2.5 min-w-0">
                                    <Show when={primaryOrder()}>
                                        {(order) => (
                                            <div class="flex flex-wrap items-center gap-2 min-w-0">
                                                <span class="text-xs font-medium text-zinc-400 shrink-0">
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
                                                            const typedSlot =
                                                                () =>
                                                                    (slot ===
                                                                        "Q" ||
                                                                    slot ===
                                                                        "W" ||
                                                                    slot ===
                                                                        "E" ||
                                                                    slot === "R"
                                                                        ? slot
                                                                        : "Q") as
                                                                        | "Q"
                                                                        | "W"
                                                                        | "E"
                                                                        | "R";
                                                            return (
                                                                <>
                                                                    <Show
                                                                        when={
                                                                            idx() >
                                                                            0
                                                                        }
                                                                    >
                                                                        <span class="text-zinc-500 text-xs select-none">
                                                                            &rarr;
                                                                        </span>
                                                                    </Show>
                                                                    <Show
                                                                        when={spell()}
                                                                        fallback={
                                                                            <span class="w-7 h-7 rounded-md border border-white/[0.11] bg-[#171A23] flex items-center justify-center text-xs font-semibold text-zinc-100">
                                                                                {
                                                                                    slot
                                                                                }
                                                                            </span>
                                                                        }
                                                                    >
                                                                        {(s) => (
                                                                            <div
                                                                                data-tooltip-delay="100"
                                                                                class="relative w-7 h-7 rounded-md overflow-hidden border border-white/[0.11] bg-[#090A0E] shrink-0"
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
                                                                                <span class="absolute bottom-0 right-0 px-1 py-0 text-[9px] font-bold leading-tight bg-black/85 text-zinc-100 rounded-tl">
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
                                                <Show when={activeStat()}>
                                                    {(stat) => (
                                                        <span
                                                            data-tooltip-delay="100"
                                                            class="text-xs tabular-nums text-zinc-400 whitespace-nowrap cursor-default"
                                                            // @ts-ignore
                                                            use:tooltip={{
                                                                placement:
                                                                    "top",
                                                                content: () => (
                                                                    <span class="text-xs text-zinc-100">
                                                                        {skillView().activeIndex === 0
                                                                            ? "Primary"
                                                                            : "Selected"}{" "}
                                                                        Skill Max (
                                                                        {stat().order.join(
                                                                            " > ",
                                                                        )}
                                                                        ):{" "}
                                                                        {formatPct(
                                                                            stat()
                                                                                .winrate,
                                                                        )}{" "}
                                                                        WR ·{" "}
                                                                        {formatPct(
                                                                            stat()
                                                                                .pickrate,
                                                                        )}{" "}
                                                                        PR (
                                                                        {stat().games.toLocaleString()}{" "}
                                                                        games)
                                                                    </span>
                                                                ),
                                                            }}
                                                        >
                                                            <span
                                                                class={cn(
                                                                    "font-semibold",
                                                                    getWinrateClass(
                                                                        stat()
                                                                            .winrate,
                                                                    ),
                                                                )}
                                                            >
                                                                {formatPct(
                                                                    stat()
                                                                        .winrate,
                                                                )}
                                                            </span>{" "}
                                                            ({formatPct(
                                                                stat().pickrate,
                                                            )}
                                                            )
                                                        </span>
                                                    )}
                                                </Show>
                                            </div>
                                        )}
                                    </Show>
                                </div>

                                <Show when={skillAnalysis().anomalies.length > 0}>
                                    <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                                        <For each={skillAnalysis().anomalies}>
                                            {(anomaly) => (
                                                <span
                                                    data-tooltip-delay="100"
                                                    class={cn(
                                                        "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-semibold leading-tight cursor-help",
                                                        anomaly.kind ===
                                                            "early_split"
                                                            ? "bg-amber-400/15 text-amber-200 border-amber-400/35"
                                                            : "bg-sky-400/15 text-sky-200 border-sky-400/35",
                                                    )}
                                                    // @ts-ignore
                                                    use:tooltip={{
                                                        placement: "top",
                                                        content: () => (
                                                            <span class="block max-w-xs text-xs text-zinc-100 leading-snug">
                                                                {
                                                                    anomaly.description
                                                                }
                                                            </span>
                                                        ),
                                                    }}
                                                >
                                                    {formatAnomalyBadgeLabel(
                                                        anomaly.badgeLabel,
                                                    )}
                                                </span>
                                            )}
                                        </For>
                                    </div>
                                </Show>
                            </div>
                        </Show>

                        {/* Row 2: Scannable 28x28 Lv 1-11 Strip with Switch-Level Marker */}
                        <Show
                            when={(earlySkillOrder()?.length ?? 0) > 0}
                            fallback={
                                <Show when={skillView().sequenceUnavailableForOrder}>
                                    <p class="pt-1 text-[11px] text-zinc-500">
                                        Exact Lv 1–11 path unavailable for{" "}
                                        {primaryOrder()?.join(" > ")} in this
                                        dataset snapshot.
                                    </p>
                                </Show>
                            }
                        >
                            <div class="flex flex-wrap items-center gap-2 min-w-0 pt-1">
                                <span class="text-xs font-medium text-zinc-400 shrink-0">
                                    {progressionLabel()}
                                </span>
                                <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <For each={earlySkillOrder() ?? []}>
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
                                            const isUltLevel = () =>
                                                slot === "R" ||
                                                level() === 6 ||
                                                level() === 11;
                                            const tooltipSubtitle = () => {
                                                const anomaly = pivotAnomaly();
                                                return anomaly
                                                    ? `Learned at Lv ${level()} · Pivot (${formatAnomalyBadgeLabel(anomaly.badgeLabel)})`
                                                    : `Learned at Lv ${level()}`;
                                            };
                                            return (
                                                <div class="flex items-center gap-1.5">
                                                    <Show when={pivotAnomaly()}>
                                                        <div
                                                            class={cn(
                                                                "w-px h-7 shrink-0",
                                                                isSplitPivot()
                                                                    ? "bg-amber-400/60"
                                                                    : "bg-sky-400/50",
                                                            )}
                                                            aria-hidden="true"
                                                        />
                                                    </Show>
                                                    <div
                                                        data-tooltip-delay="100"
                                                        class={cn(
                                                            "relative w-7 h-7 rounded-md border flex flex-col items-center justify-center leading-none shrink-0 tabular-nums transition",
                                                            SKILL_CHIP_STYLES[
                                                                slot
                                                            ],
                                                            isUltLevel() &&
                                                                "border-violet-400/75 bg-violet-500/25",
                                                            isSplitPivot() &&
                                                                "ring-2 ring-amber-400/80 border-amber-300",
                                                            isDoublePivot() &&
                                                                "ring-2 ring-sky-400/80 border-sky-300",
                                                        )}
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            variant: "rich",
                                                            placement: "top",
                                                            content: () => (
                                                                <AbilityRichTooltipContent
                                                                    slot={slot}
                                                                    name={
                                                                        ability()
                                                                            ?.name ??
                                                                        spell()
                                                                            ?.name ??
                                                                        slot
                                                                    }
                                                                    icon={
                                                                        ability()
                                                                            ?.icon ??
                                                                        spell()
                                                                            ?.icon ??
                                                                        ""
                                                                    }
                                                                    ddragonVersion={ddragonVersion()}
                                                                    subtitle={tooltipSubtitle()}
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
                                                        <Show
                                                            when={pivotAnomaly()}
                                                        >
                                                            <span
                                                                class={cn(
                                                                    "absolute -top-1.5 left-1/2 -translate-x-1/2 text-[8px] font-bold leading-none select-none",
                                                                    isSplitPivot()
                                                                        ? "text-amber-300"
                                                                        : "text-sky-300",
                                                                )}
                                                            >
                                                                ▼
                                                            </span>
                                                        </Show>
                                                        <span class="text-[8px] text-zinc-400 leading-none">
                                                            {level()}
                                                        </span>
                                                        <span class="text-[11px] font-bold leading-tight">
                                                            {slot}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        }}
                                    </For>
                                </div>
                            </div>
                        </Show>
                    </div>

                    {/* Row 3: Qualified Alternative Skill-Max Orders */}
                    <Show when={qualifiedAlternatives().length > 0}>
                        <div class="mt-3 pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center gap-2 min-w-0">
                            <span class="text-xs font-medium text-zinc-400 mr-0.5 shrink-0">
                                Alt Max
                            </span>
                            <For each={qualifiedAlternatives()}>
                                {(alt) => (
                                    <button
                                        type="button"
                                        data-tooltip-delay="100"
                                        onClick={() =>
                                            selectSkillMaxIndex(alt.index)
                                        }
                                        class={cn(
                                            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs tabular-nums leading-tight cursor-pointer transition-colors",
                                            alt.isHigherWr
                                                ? "bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/25"
                                                : alt.isMostPlayed
                                                  ? "bg-sky-500/10 hover:bg-sky-500/20 border-sky-400/30"
                                                  : "bg-[#171A23] hover:bg-[#1F2430] border-white/[0.08] hover:border-white/[0.16]",
                                        )}
                                        // @ts-ignore
                                        use:tooltip={{
                                            placement: "top",
                                            content: () => (
                                                <span class="block max-w-xs text-xs text-zinc-100 leading-snug">
                                                    Click to view{" "}
                                                    <strong>
                                                        {alt.entry.order.join(
                                                            " > ",
                                                        )}
                                                    </strong>{" "}
                                                    ({alt.isMostPlayed ? "most played" : "alt max"}):{" "}
                                                    {formatPct(
                                                        alt.entry.winrate,
                                                    )}{" "}
                                                    WR ·{" "}
                                                    {formatPct(
                                                        alt.entry.pickrate,
                                                    )}{" "}
                                                    PR (
                                                    {alt.entry.games.toLocaleString()}{" "}
                                                    games)
                                                    {!alt.isMostPlayed && primaryStat()
                                                        ? ` · ${alt.wrGain >= 0 ? "+" : ""}${(alt.wrGain * 100).toFixed(1)}% WR vs ${primaryStat()!.order.join(" > ")}`
                                                        : ""}
                                                </span>
                                            ),
                                        }}
                                    >
                                        <span class="font-semibold tracking-tight">
                                            <For each={alt.entry.order}>
                                                {(slot, idx) => (
                                                    <>
                                                        <Show when={idx() > 0}>
                                                            <span class="text-zinc-500 mx-0.5 font-normal">
                                                                &gt;
                                                            </span>
                                                        </Show>
                                                        <span
                                                            class={
                                                                SKILL_LETTER_TEXT_COLORS[
                                                                    slot
                                                                ] ??
                                                                "text-zinc-200"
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
                                                "font-semibold",
                                                getWinrateClass(
                                                    alt.entry.winrate,
                                                ),
                                            )}
                                        >
                                            {formatPct(alt.entry.winrate)}
                                        </span>
                                        <span class="text-zinc-400">
                                            {formatPct(alt.entry.pickrate)}
                                        </span>
                                        <Show when={alt.isMostPlayed}>
                                            <span class="px-1 py-0 rounded bg-sky-500/20 text-sky-300 text-[10px] font-semibold leading-tight">
                                                Main
                                            </span>
                                        </Show>
                                        <Show when={alt.isHigherWr}>
                                            <span class="px-1 py-0 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-semibold leading-tight">
                                                +{(alt.wrGain * 100).toFixed(1)}%
                                            </span>
                                        </Show>
                                    </button>
                                )}
                            </For>
                        </div>
                    </Show>
                </div>
            </Show>
        );
    };

    const renderStarterCard = (res: Accessor<ResolvedRoleBuild>) => {
        const snap = () => res().snapshot;
        return (
            <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-3 flex flex-col gap-2 min-w-0">
                <span class="text-xs font-semibold text-zinc-300">
                    Starter Items
                </span>
                <Show
                    when={snap().starters.length > 0}
                    fallback={<span class="text-xs text-zinc-500">—</span>}
                >
                    <div class="flex flex-col gap-1.5">
                        <For each={snap().starters.slice(0, 3)}>
                            {(starter) => {
                                const grouped = () =>
                                    groupStarterItemIds(starter.itemIds);
                                return (
                                    <div class="flex items-center justify-between gap-2 min-w-0">
                                        <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                                            <For each={grouped()}>
                                                {(item) => (
                                                    <BuildItemIcon
                                                        itemId={item.itemId}
                                                        stackCount={item.count}
                                                        inventoryIds={effectiveInventoryIds()}
                                                        itemMeta={itemMeta()}
                                                        ddragonVersion={ddragonVersion()}
                                                        sizeClass="w-8 h-8"
                                                    />
                                                )}
                                            </For>
                                        </div>
                                        <div class="text-right tabular-nums leading-tight shrink-0">
                                            <div
                                                class={cn(
                                                    "text-xs font-semibold",
                                                    getWinrateClass(
                                                        starter.winrate,
                                                    ),
                                                )}
                                            >
                                                {formatPct(starter.winrate)}
                                            </div>
                                            <div class="text-[11px] text-zinc-400 whitespace-nowrap">
                                                {formatPct(starter.pickrate)} (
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
        );
    };

    const renderBootsCard = (res: Accessor<ResolvedRoleBuild>) => {
        const snap = () => res().snapshot;
        return (
            <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-3 flex flex-col gap-2 min-w-0">
                <span class="text-xs font-semibold text-zinc-300">Boots</span>
                <Show
                    when={snap().boots.length > 0}
                    fallback={<span class="text-xs text-zinc-500">—</span>}
                >
                    <div class="flex flex-col gap-1.5">
                        <For each={snap().boots.slice(0, 3)}>
                            {(boot) => (
                                <div class="flex items-center justify-between gap-2 min-w-0">
                                    <div class="flex items-center gap-2 min-w-0">
                                        <BuildItemIcon
                                            itemId={boot.itemId}
                                            inventoryIds={effectiveInventoryIds()}
                                            itemMeta={itemMeta()}
                                            ddragonVersion={ddragonVersion()}
                                            sizeClass="w-8 h-8"
                                        />
                                        <span class="text-xs text-zinc-200 leading-snug">
                                            {itemMeta()[boot.itemId]?.name ??
                                                `Boots ${boot.itemId}`}
                                        </span>
                                    </div>
                                    <div class="text-right tabular-nums leading-tight shrink-0">
                                        <div
                                            class={cn(
                                                "text-xs font-semibold",
                                                getWinrateClass(boot.winrate),
                                            )}
                                        >
                                            {formatPct(boot.winrate)}
                                        </div>
                                        <div class="text-[11px] text-zinc-400 whitespace-nowrap">
                                            {formatPct(boot.pickrate)} (
                                            {formatCompactGames(boot.games)})
                                        </div>
                                    </div>
                                </div>
                            )}
                        </For>
                    </div>
                </Show>
            </div>
        );
    };

    const renderSupportUpgradeCard = (res: Accessor<ResolvedRoleBuild>) => {
        const snap = () => res().snapshot;
        return (
            <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-3 flex flex-col gap-2 min-w-0">
                <span class="text-xs font-semibold text-zinc-300">
                    Support Upgrade
                </span>
                <div class="flex flex-col gap-1.5">
                    <For each={(snap().supportUpgrades ?? []).slice(0, 3)}>
                        {(upgrade) => (
                            <div class="flex items-center justify-between gap-2 min-w-0">
                                <div class="flex items-center gap-2 min-w-0">
                                    <BuildItemIcon
                                        itemId={upgrade.itemId}
                                        inventoryIds={effectiveInventoryIds()}
                                        itemMeta={itemMeta()}
                                        ddragonVersion={ddragonVersion()}
                                        sizeClass="w-8 h-8"
                                    />
                                    <span class="text-xs text-zinc-200 leading-snug">
                                        {itemMeta()[upgrade.itemId]?.name ??
                                            `Upgrade ${upgrade.itemId}`}
                                    </span>
                                </div>
                                <div class="text-right tabular-nums leading-tight shrink-0">
                                    <div
                                        class={cn(
                                            "text-xs font-semibold",
                                            getWinrateClass(upgrade.winrate),
                                        )}
                                    >
                                        {formatPct(upgrade.winrate)}
                                    </div>
                                    <div class="text-[11px] text-zinc-400 whitespace-nowrap">
                                        {formatPct(upgrade.pickrate)} (
                                        {formatCompactGames(upgrade.games)})
                                    </div>
                                </div>
                            </div>
                        )}
                    </For>
                </div>
            </div>
        );
    };

    const renderCoreBuildsSection = (
        res: Accessor<ResolvedRoleBuild>,
        isFullWidth: boolean,
    ) => {
        const snap = () => res().snapshot;
        const rankedCores = createMemo(() =>
            orderSrAramCoreBuilds(snap().coreBuilds, 5),
        );

        return (
            <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-3.5 flex flex-col gap-2 min-w-0">
                <div class="flex items-center gap-1.5">
                    <h3 class="text-xs font-semibold text-zinc-300">
                        Core Build Paths
                    </h3>
                    <InfoTooltip
                        placement="right"
                        content={
                            <div class="max-w-xs text-xs text-zinc-200 leading-snug">
                                Empirical 3-Legendary purchase paths (Mejai&apos;s
                                excluded), sorted strictly by pickrate. Best WR
                                marks the highest-WR qualified build at its
                                natural pickrate position.
                            </div>
                        }
                    />
                </div>
                <div class="flex flex-col divide-y divide-white/[0.05]">
                    <For each={rankedCores()}>
                        {(ranked) => {
                            const core = () => ranked.entry;
                            const badge = () =>
                                coreBuildBadgeToDisplay(
                                    ranked.badge,
                                    ranked.rankNumber,
                                );
                            const firstUnboughtIdx = () => {
                                const inv = effectiveInventoryIds();
                                return inv.length > 0
                                    ? core().itemIds.findIndex(
                                          (id) =>
                                              !isItemOwned(id, inv, itemMeta()),
                                      )
                                    : -1;
                            };

                            return (
                                <div class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-2 py-2 first:pt-0.5 last:pb-0 min-w-0">
                                    <div class="flex items-center gap-3 min-w-0">
                                        <Show
                                            when={badge().tooltip}
                                            fallback={
                                                <span
                                                    class={cn(
                                                        "w-[116px] text-center px-2 py-0.5 rounded-md text-[11px] font-medium border shrink-0 whitespace-nowrap",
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
                                                        "w-[116px] text-center px-2 py-0.5 rounded-md text-[11px] font-medium border shrink-0 whitespace-nowrap cursor-help",
                                                        badge().classes,
                                                    )}
                                                    // @ts-ignore
                                                    use:tooltip={{
                                                        placement: "top",
                                                        content: () => (
                                                            <span class="block max-w-xs text-xs text-zinc-100 leading-snug">
                                                                {tip()}
                                                            </span>
                                                        ),
                                                    }}
                                                >
                                                    {badge().text}
                                                </span>
                                            )}
                                        </Show>

                                        <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
                                            <For each={core().itemIds}>
                                                {(itemId, itemIdx) => (
                                                    <>
                                                        <Show
                                                            when={itemIdx() > 0}
                                                        >
                                                            <span class="text-zinc-500 text-xs select-none">
                                                                &rarr;
                                                            </span>
                                                        </Show>
                                                        <BuildItemIcon
                                                            itemId={itemId}
                                                            inventoryIds={effectiveInventoryIds()}
                                                            itemMeta={itemMeta()}
                                                            ddragonVersion={ddragonVersion()}
                                                            sizeClass={
                                                                isFullWidth
                                                                    ? "w-10 h-10"
                                                                    : "w-9 h-9"
                                                            }
                                                            isNextTarget={
                                                                itemIdx() ===
                                                                firstUnboughtIdx()
                                                            }
                                                        />
                                                    </>
                                                )}
                                            </For>
                                        </div>
                                    </div>

                                    <div class="flex items-center gap-4 shrink-0 ml-auto tabular-nums">
                                        <div class="text-right leading-tight">
                                            <div class="text-xs text-zinc-300 whitespace-nowrap">
                                                {formatPct(core().pickrate)} PR
                                            </div>
                                            <div class="text-[11px] text-zinc-500 whitespace-nowrap">
                                                {formatCompactGames(core().games)}{" "}
                                                games
                                            </div>
                                        </div>
                                        <div
                                            class={cn(
                                                "text-sm font-semibold min-w-[50px] text-right whitespace-nowrap",
                                                getWinrateClass(core().winrate),
                                            )}
                                        >
                                            {formatPct(core().winrate)}
                                        </div>
                                    </div>
                                </div>
                            );
                        }}
                    </For>
                </div>
            </div>
        );
    };

    const renderSituationalSection = (res: Accessor<ResolvedRoleBuild>) => {
        const snap = () => res().snapshot;
        // Hide built Core Build items from Situational so backups slide up,
        // while keeping built situational-only items visible with their checkmark.
        const displayedSituational = createMemo(() => {
            const rankedCores = orderSrAramCoreBuilds(snap().coreBuilds, 5);
            return filterBuiltCoreSituationalItems({
                situational: snap().situational,
                coreBuilds: rankedCores.map((r) => r.entry),
                inventoryIds: effectiveInventoryIds(),
                itemMeta: itemMeta(),
                limit: 6,
            });
        });

        return (
            <Show when={displayedSituational().length > 0}>
                <div class="flex flex-col gap-2 min-w-0">
                    <div class="flex items-center gap-1.5 px-0.5">
                        <h3 class="text-xs font-semibold text-zinc-300">
                            Situational (4th / 5th)
                        </h3>
                        <InfoTooltip
                            placement="right"
                            content={
                                <div class="max-w-xs text-xs text-zinc-200 leading-snug">
                                    Flexible 4th/5th Legendary options. Built
                                    Core Build items are hidden here so backups
                                    move up; built situational-only items stay
                                    visible with an emerald checkmark badge.
                                </div>
                            }
                        />
                    </div>

                    <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <For each={displayedSituational()}>
                            {(item) => {
                                const name = () =>
                                    itemMeta()[item.itemId]?.name ??
                                    `Item ${item.itemId}`;
                                return (
                                    <div
                                        title={name()}
                                        class="bg-[#101218] border border-white/[0.06] rounded-lg px-2.5 py-2 flex items-center gap-2.5 min-w-0"
                                    >
                                        <BuildItemIcon
                                            itemId={item.itemId}
                                            inventoryIds={effectiveInventoryIds()}
                                            itemMeta={itemMeta()}
                                            ddragonVersion={ddragonVersion()}
                                            sizeClass="w-8 h-8 rounded-md"
                                        />
                                        <div class="min-w-0 flex-1 flex flex-col gap-0.5">
                                            <span class="text-[12.5px] font-medium text-zinc-100 leading-tight truncate">
                                                {name()}
                                            </span>
                                            <div class="text-[11.5px] leading-tight tabular-nums flex items-center gap-1 whitespace-nowrap">
                                                <span
                                                    class={cn(
                                                        "font-medium",
                                                        getWinrateClass(
                                                            item.winrate,
                                                        ),
                                                    )}
                                                >
                                                    {formatPct(item.winrate)}
                                                </span>
                                                <span class="text-zinc-500">
                                                    ·
                                                </span>
                                                <span class="text-zinc-400">
                                                    {formatPct(item.pickrate)}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                );
                            }}
                        </For>
                    </div>
                </div>
            </Show>
        );
    };

    const hasBuildsDataset = () =>
        props.buildsDatasetAvailable !== undefined
            ? props.buildsDatasetAvailable
            : Boolean(itemBuilds());

    return (
        <section class="flex flex-col gap-3 min-w-0">
            <Show
                when={hasBuildsDataset()}
                fallback={
                    <Show
                        when={props.buildsLoading}
                        fallback={
                            <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-8 text-center flex flex-col items-center gap-3">
                                <div>
                                    <p class="text-sm font-semibold text-zinc-200">
                                        {props.isAram
                                            ? "ARAM Item Builds Unavailable"
                                            : "Item Builds Unavailable"}
                                    </p>
                                    <p class="mt-1 text-xs text-zinc-400">
                                        {props.isAram
                                            ? "Could not load Classic ARAM item build statistics right now."
                                            : "Could not load item build statistics right now."}
                                    </p>
                                </div>
                                <Show when={props.onRetryBuilds}>
                                    <button
                                        type="button"
                                        onClick={() => props.onRetryBuilds?.()}
                                        class="px-3.5 py-1.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.11] text-xs font-medium text-zinc-100 transition-colors"
                                    >
                                        Retry
                                    </button>
                                </Show>
                            </div>
                        }
                    >
                        <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-8 flex flex-col items-center gap-2 text-zinc-400">
                            <LoadingIcon class="animate-spin h-6 w-6" />
                            <p class="text-xs">
                                {props.isAram
                                    ? "Loading ARAM item builds…"
                                    : "Loading item builds…"}
                            </p>
                        </div>
                    </Show>
                }
            >
                <Show when={props.staticDataError}>
                    <div class="rounded-lg bg-amber-500/10 border border-amber-400/25 px-3.5 py-2 flex items-center justify-between gap-3">
                        <p class="text-xs text-amber-200/90">
                            Could not load rune trees, icons, and item tooltips.
                        </p>
                        <Show when={props.onRetryStaticData}>
                            <button
                                type="button"
                                onClick={() => props.onRetryStaticData?.()}
                                class="px-2.5 py-1 rounded-md bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-[11px] font-medium text-amber-100 transition-colors shrink-0"
                            >
                                Retry
                            </button>
                        </Show>
                    </div>
                </Show>
                <Show
                    when={props.resolvedBuild}
                    fallback={
                        <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-8 text-center">
                            <p class="text-xs text-zinc-400">
                                No build statistics available for this
                                champion.
                            </p>
                        </div>
                    }
                >
                    {(res) => (
                        <Show
                            when={runesExpanded()}
                            fallback={
                                /* Zustand B: Balanced 2-Column In-Game Reflow (Runes collapsed) */
                                <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start min-w-0">
                                    <div class="lg:col-span-5 space-y-3 min-w-0">
                                        <RunesAndSummonersSection
                                            expanded={false}
                                            onExpandedChange={setRunesExpanded}
                                            championName={championName()}
                                            runePages={
                                                res().snapshot.runePages
                                            }
                                            summoners={
                                                res().snapshot.summoners
                                            }
                                            selectedPage={
                                                props.selectedRunePage
                                            }
                                            onSelectPage={
                                                props.onSelectRunePage
                                            }
                                            selectedSummoner={
                                                props.selectedSummoner
                                            }
                                            onSelectSummoner={
                                                props.onSelectSummoner
                                            }
                                            equippedRunes={props.equippedRunes}
                                            equippedSummonerSpellIds={
                                                props.equippedSummonerSpellIds
                                            }
                                            staticGameData={staticGameData()}
                                            used30DayData={res().used30DayData}
                                            isInGame={props.mode === "in_game"}
                                        />

                                        {renderSkillPriorityBlock(res)}

                                        <div class="grid grid-cols-1 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-3 min-w-0">
                                            {renderStarterCard(res)}
                                            {renderBootsCard(res)}
                                        </div>

                                        <Show
                                            when={
                                                (res().snapshot.supportUpgrades
                                                    ?.length ?? 0) > 0
                                            }
                                        >
                                            {renderSupportUpgradeCard(res)}
                                        </Show>
                                    </div>

                                    <div class="lg:col-span-7 space-y-3 min-w-0">
                                        {renderCoreBuildsSection(res, true)}
                                        {renderSituationalSection(res)}
                                    </div>
                                </div>
                            }
                        >
                            {/* Zustand A: Pre-Game / Champ Select (Runes expanded -> 2-column grid) */}
                            <div class="grid grid-cols-1 xl:grid-cols-12 gap-5 min-w-0">
                                <div class="xl:col-span-5 flex flex-col gap-4 min-w-0">
                                    <RunesAndSummonersSection
                                        expanded={true}
                                        onExpandedChange={setRunesExpanded}
                                        championName={championName()}
                                        runePages={res().snapshot.runePages}
                                        summoners={res().snapshot.summoners}
                                        selectedPage={props.selectedRunePage}
                                        onSelectPage={props.onSelectRunePage}
                                        selectedSummoner={
                                            props.selectedSummoner
                                        }
                                        onSelectSummoner={
                                            props.onSelectSummoner
                                        }
                                        equippedRunes={props.equippedRunes}
                                        equippedSummonerSpellIds={
                                            props.equippedSummonerSpellIds
                                        }
                                        staticGameData={staticGameData()}
                                        used30DayData={res().used30DayData}
                                        isInGame={props.mode === "in_game"}
                                    />
                                    {renderSkillPriorityBlock(res)}
                                </div>

                                <div class="xl:col-span-7 flex flex-col gap-4 min-w-0">
                                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
                                        {renderStarterCard(res)}
                                        {renderBootsCard(res)}
                                    </div>
                                    <Show
                                        when={
                                            (res().snapshot.supportUpgrades
                                                ?.length ?? 0) > 0
                                        }
                                    >
                                        {renderSupportUpgradeCard(res)}
                                    </Show>
                                    {renderCoreBuildsSection(res, false)}
                                    {renderSituationalSection(res)}
                                </div>
                            </div>
                        </Show>
                    )}
                </Show>
            </Show>
        </section>
    );
}
