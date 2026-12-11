import { For, Show, createMemo } from "solid-js";
import { Icon } from "solid-heroicons";
import { check } from "solid-heroicons/solid-mini";
import { evaluateItemRecipe } from "@draftgap/core/src/builds/itemBuilds";
import type { StaticItemMeta } from "@draftgap/core/src/builds/types";
import type { AbilitySlot } from "@draftgap/core/src/cooldowns/types";
import {
    renderDDragonMarkup,
    splitItemStatsAndBody,
} from "../../utils/ddragonMarkup";
import { cn } from "../../utils/style";

const SLOT_BADGE_COLORS: Record<AbilitySlot, string> = {
    P: "bg-amber-500/20 border-amber-400/50 text-amber-200",
    Q: "bg-sky-500/20 border-sky-400/50 text-sky-200",
    W: "bg-emerald-500/20 border-emerald-400/50 text-emerald-200",
    E: "bg-amber-500/20 border-amber-400/50 text-amber-200",
    R: "bg-purple-500/20 border-purple-400/55 text-purple-200",
};

function isMeaningfulStatText(val: string | undefined) {
    const clean = val?.trim() ?? "";
    if (!clean || clean === "0") return false;
    return !/^0+(?:\.0+)?(?:\/0+(?:\.0+)?)*$/.test(clean);
}

export function ItemRichTooltipContent(props: {
    itemId: string;
    inventoryIds?: readonly number[];
    itemMeta: Record<string, StaticItemMeta>;
    ddragonVersion: string;
}) {
    const meta = () => props.itemMeta[props.itemId];
    const hasInventory = () => (props.inventoryIds?.length ?? 0) > 0;
    const recipe = createMemo(() =>
        evaluateItemRecipe(props.itemId, props.inventoryIds ?? [], props.itemMeta),
    );
    const displayComponents = createMemo(() => {
        if (!recipe().owned) return recipe().components;
        if (!(meta()?.from?.length)) return [];
        return evaluateItemRecipe(props.itemId, [], props.itemMeta).components;
    });
    const totalGold = () => meta()?.goldTotal ?? 0;
    const goldBase = () => meta()?.goldBase;
    const hasFrom = () => (meta()?.from?.length ?? 0) > 0;
    const itemName = () => meta()?.name ?? `Item ${props.itemId}`;
    const iconFile = () => meta()?.icon ?? `${props.itemId}.png`;
    const parsedDesc = createMemo(() =>
        splitItemStatsAndBody(meta()?.description),
    );

    return (
        <div class="flex flex-col gap-2 min-w-[230px] max-w-[335px] text-xs font-body">
            {/* Header: Icon + Name + Gold/Combine Cost */}
            <div class="flex items-start justify-between gap-3 border-b border-white/10 pb-2">
                <div class="flex items-center gap-2 min-w-0">
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/item/${iconFile()}`}
                        alt={itemName()}
                        class="w-8 h-8 rounded border border-white/20 bg-neutral-950 shrink-0"
                    />
                    <div class="min-w-0 flex flex-col gap-0.5">
                        <span class="font-semibold text-[13px] text-neutral-100 leading-tight break-words">
                            {itemName()}
                        </span>
                        <Show when={recipe().owned}>
                            <span class="inline-flex items-center gap-1 self-start px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-[10px] font-semibold text-emerald-300 leading-none">
                                <Icon path={check} class="w-3 h-3" />
                                <span>Owned</span>
                            </span>
                        </Show>
                    </div>
                </div>

                <Show when={totalGold() > 0}>
                    <div class="text-right tabular-nums shrink-0 leading-tight">
                        <div class="font-bold text-[13px] text-amber-300">
                            {totalGold().toLocaleString()}g
                        </div>
                        <Show when={hasFrom() && goldBase() !== undefined && goldBase()! > 0}>
                            <div class="text-[10px] text-neutral-400 mt-0.5">
                                ({goldBase()!.toLocaleString()}g combine)
                            </div>
                        </Show>
                    </div>
                </Show>
            </div>

            {/* Builds From Recipe */}
            <Show when={displayComponents().length > 0}>
                <div class="flex flex-col gap-1 border-b border-white/10 pb-2">
                    <span class="text-[10px] uppercase tracking-wider font-semibold text-neutral-400">
                        Builds From
                    </span>
                    <div class="flex flex-col gap-1">
                        <For each={displayComponents()}>
                            {(comp) => {
                                const fullyOwned = () =>
                                    hasInventory() &&
                                    !recipe().owned &&
                                    comp.ownedCount >= comp.requiredCount;
                                const partialOwned = () =>
                                    hasInventory() &&
                                    !recipe().owned &&
                                    comp.ownedCount > 0 &&
                                    comp.ownedCount < comp.requiredCount;

                                return (
                                    <div
                                        class={cn(
                                            "flex items-center justify-between gap-2.5 text-[11px]",
                                            fullyOwned()
                                                ? "text-emerald-300"
                                                : "text-neutral-200",
                                        )}
                                    >
                                        <div class="flex items-center gap-1.5 min-w-0">
                                            <img
                                                src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/item/${comp.icon}`}
                                                alt={comp.name}
                                                class={cn(
                                                    "w-4 h-4 rounded border shrink-0",
                                                    fullyOwned()
                                                        ? "border-emerald-400/70"
                                                        : "border-white/15",
                                                )}
                                            />
                                            <span
                                                class={cn(
                                                    "truncate",
                                                    fullyOwned() &&
                                                        "line-through opacity-80",
                                                )}
                                            >
                                                {comp.name}
                                            </span>
                                            <Show when={comp.requiredCount > 1}>
                                                <span
                                                    class={cn(
                                                        "px-1 rounded text-[10px] font-semibold tabular-nums shrink-0",
                                                        fullyOwned()
                                                            ? "bg-emerald-500/20 text-emerald-300"
                                                            : partialOwned()
                                                              ? "bg-amber-500/20 text-amber-300"
                                                              : "bg-neutral-700 text-neutral-300",
                                                    )}
                                                >
                                                    {hasInventory() && !recipe().owned
                                                        ? `${comp.ownedCount}/${comp.requiredCount}`
                                                        : `x${comp.requiredCount}`}
                                                </span>
                                            </Show>
                                        </div>
                                        <div class="flex items-center gap-1 shrink-0 tabular-nums">
                                            <Show when={fullyOwned()}>
                                                <Icon
                                                    path={check}
                                                    class="w-3 h-3 text-emerald-400"
                                                />
                                            </Show>
                                            <span class="text-neutral-400">
                                                {comp.goldTotal}g
                                            </span>
                                        </div>
                                    </div>
                                );
                            }}
                        </For>
                    </div>
                    <Show when={hasInventory() && !recipe().owned && totalGold() > 0}>
                        <div class="flex items-center justify-between gap-3 pt-1 mt-0.5 text-[11px]">
                            <span class="text-neutral-400">Remaining</span>
                            <span class="font-semibold tabular-nums text-amber-300">
                                {recipe().remainingGold.toLocaleString()}g left
                            </span>
                        </div>
                    </Show>
                </div>
            </Show>

            {/* Stats & Passive/Active Effects */}
            <Show when={parsedDesc().statsHtml}>
                <div class="rounded bg-white/[0.04] border border-white/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-neutral-200">
                    {renderDDragonMarkup(parsedDesc().statsHtml)}
                </div>
            </Show>

            <Show
                when={parsedDesc().bodyHtml}
                fallback={
                    <Show when={!parsedDesc().statsHtml && meta()?.plaintext}>
                        <div class="text-[11px] leading-relaxed text-neutral-300">
                            {meta()!.plaintext}
                        </div>
                    </Show>
                }
            >
                <div class="text-[11px] leading-relaxed text-neutral-300">
                    {renderDDragonMarkup(parsedDesc().bodyHtml)}
                </div>
            </Show>
        </div>
    );
}

export function RuneRichTooltipContent(props: {
    icon: string;
    name: string;
    treeName?: string;
    description?: string;
    fallbackLabel?: string;
}) {
    return (
        <div class="flex flex-col gap-1.5 min-w-[200px] max-w-[330px] text-xs font-body">
            <div class="flex items-center gap-2">
                <Show
                    when={props.icon}
                    fallback={
                        <div class="w-7 h-7 rounded-full border border-white/20 bg-neutral-950 flex items-center justify-center text-[11px] font-bold text-neutral-200 shrink-0">
                            {props.fallbackLabel ?? "R"}
                        </div>
                    }
                >
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/img/${props.icon}`}
                        alt={props.name}
                        class="w-7 h-7 rounded-full border border-white/20 bg-neutral-950 p-0.5 shrink-0"
                    />
                </Show>
                <div class="min-w-0 flex flex-col">
                    <span class="font-semibold text-[13px] text-neutral-100 leading-tight">
                        {props.name}
                    </span>
                    <Show when={props.treeName}>
                        <span class="text-[10px] uppercase tracking-wider text-neutral-400">
                            {props.treeName}
                        </span>
                    </Show>
                </div>
            </div>

            <Show when={props.description}>
                <div class="border-t border-white/10 pt-1.5 text-[11px] leading-relaxed text-neutral-300">
                    {renderDDragonMarkup(props.description)}
                </div>
            </Show>
        </div>
    );
}

export function AbilityRichTooltipContent(props: {
    slot: AbilitySlot;
    name: string;
    icon: string;
    ddragonVersion: string;
    cooldownBurn?: string;
    costBurn?: string;
    rangeBurn?: string;
    description?: string;
    subtitle?: string;
    liveStatus?: {
        rankLabel: string;
        baseCdText: string;
        effectiveCdText: string;
        totalAhText: string;
        parts: readonly string[];
        isUnlearned?: boolean;
    };
}) {
    const iconUrl = () => {
        if (!props.ddragonVersion || !props.icon) return "";
        const folder = props.slot === "P" ? "passive" : "spell";
        return `https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/${folder}/${props.icon}`;
    };

    const showCd = () => isMeaningfulStatText(props.cooldownBurn);
    const showCost = () => isMeaningfulStatText(props.costBurn);
    const showRange = () => isMeaningfulStatText(props.rangeBurn);
    const hasMetaBar = () => showCd() || showCost() || showRange();

    return (
        <div class="flex flex-col gap-1.5 min-w-[230px] max-w-[335px] text-xs font-body">
            {/* Header: Ability icon + Key badge + Name */}
            <div class="flex items-start justify-between gap-2.5">
                <div class="flex items-center gap-2 min-w-0">
                    <Show when={iconUrl()}>
                        <img
                            src={iconUrl()}
                            alt={props.name}
                            class="w-8 h-8 rounded border border-white/20 bg-neutral-950 shrink-0"
                        />
                    </Show>
                    <div class="min-w-0 flex flex-col gap-0.5">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <span
                                class={cn(
                                    "px-1.5 py-0.5 rounded border text-[10px] font-bold leading-none shrink-0",
                                    SLOT_BADGE_COLORS[props.slot],
                                )}
                            >
                                {props.slot}
                            </span>
                            <span class="font-semibold text-[13px] text-neutral-100 leading-tight">
                                {props.name}
                            </span>
                        </div>
                        <Show when={props.subtitle}>
                            <span class="text-[10px] font-medium text-neutral-400">
                                {props.subtitle}
                            </span>
                        </Show>
                    </div>
                </div>

                <Show when={props.liveStatus?.rankLabel}>
                    <span class="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-neutral-800 border border-white/10 text-neutral-300 shrink-0 leading-none">
                        {props.liveStatus!.rankLabel}
                    </span>
                </Show>
            </div>

            {/* Meta bar: Cooldown, Cost, Range */}
            <Show when={hasMetaBar()}>
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums bg-white/[0.04] border border-white/10 rounded px-2 py-1">
                    <Show when={showCd()}>
                        <span class="text-neutral-300">
                            <span class="text-neutral-400">Cooldown: </span>
                            <span class="font-semibold text-neutral-100">
                                {props.cooldownBurn}s
                            </span>
                        </span>
                    </Show>
                    <Show when={showCost()}>
                        <span class="text-neutral-300">
                            <span class="text-neutral-400">Cost: </span>
                            <span class="font-semibold text-sky-300">
                                {props.costBurn}
                            </span>
                        </span>
                    </Show>
                    <Show when={showRange()}>
                        <span class="text-neutral-300">
                            <span class="text-neutral-400">Range: </span>
                            <span class="font-semibold text-neutral-200">
                                {props.rangeBurn}
                            </span>
                        </span>
                    </Show>
                </div>
            </Show>

            {/* Live Enemy Cooldown + Haste Breakdown */}
            <Show when={props.liveStatus}>
                {(live) => (
                    <div class="text-[11px] tabular-nums rounded bg-sky-500/10 border border-sky-400/25 px-2 py-1 text-neutral-200">
                        <div>
                            Base <span class="font-semibold">{live().baseCdText}</span>{" "}
                            &rarr;{" "}
                            <span class="font-bold text-neutral-50">
                                {live().effectiveCdText}
                            </span>
                            <span class="text-neutral-400"> (</span>
                            <span class="font-semibold text-sky-300">
                                {live().totalAhText} AH
                            </span>
                            <span class="text-neutral-400">)</span>
                        </div>
                        <Show
                            when={live().parts.length > 0}
                            fallback={
                                <div class="text-[10px] text-neutral-400 mt-0.5">
                                    No active haste sources
                                </div>
                            }
                        >
                            <div class="text-[10px] text-neutral-300 mt-0.5">
                                {live().parts.join(", ")}
                            </div>
                        </Show>
                    </div>
                )}
            </Show>

            {/* Clean Description */}
            <Show when={props.description}>
                <div class="border-t border-white/10 pt-1.5 text-[11px] leading-relaxed text-neutral-300">
                    {renderDDragonMarkup(props.description)}
                </div>
            </Show>
        </div>
    );
}
