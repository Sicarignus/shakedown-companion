import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { Icon } from "solid-heroicons";
import { check } from "solid-heroicons/solid-mini";
import { evaluateItemRecipe } from "@shakedown/core/src/builds/itemBuilds";
import type {
    AbilitySlot,
    StaticItemMeta,
    StaticSummonerSpell,
} from "@shakedown/core/src/builds/types";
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
    itemMeta: Record<string, StaticItemMeta & { iconUrl?: string }>;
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
    const iconSrc = () =>
        meta()?.iconUrl ||
        `https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/item/${iconFile()}`;
    const parsedDesc = createMemo(() =>
        splitItemStatsAndBody(meta()?.description),
    );

    return (
        <div class="flex flex-col gap-2 min-w-[230px] max-w-[335px] text-xs font-body">
            {/* Header: Icon + Name + Gold/Combine Cost */}
            <div class="flex items-start justify-between gap-3 border-b border-white/10 pb-2">
                <div class="flex items-center gap-2 min-w-0">
                    <img
                        src={iconSrc()}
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

            {/* Clean Description */}
            <Show when={props.description}>
                <div class="border-t border-white/10 pt-1.5 text-[11px] leading-relaxed text-neutral-300">
                    {renderDDragonMarkup(props.description)}
                </div>
            </Show>
        </div>
    );
}

const AUGMENT_RARITY_BADGE: Record<
    string,
    { label: string; classes: string }
> = {
    prismatic: {
        label: "Prismatic",
        classes: "bg-violet-500/15 border-violet-400/40 text-violet-200",
    },
    gold: {
        label: "Gold",
        classes: "bg-amber-500/15 border-amber-400/40 text-amber-200",
    },
    silver: {
        label: "Silver",
        classes: "bg-zinc-500/15 border-zinc-400/35 text-zinc-200",
    },
    event: {
        label: "Guest",
        classes: "bg-sky-500/15 border-sky-400/35 text-sky-200",
    },
};

export function ArenaAugmentRichTooltipContent(props: {
    name: string;
    rarity: string;
    iconUrl: string;
    description?: string;
    winrate: number;
    rawWinrate?: number;
    isLowSample?: boolean;
    delta: number;
    pickrate: number;
    games: number;
    slots?: readonly [number, number, number, number];
}) {
    const [iconFailed, setIconFailed] = createSignal(false);
    createEffect(() => {
        void props.iconUrl;
        setIconFailed(false);
    });
    const rarityBadge = () =>
        AUGMENT_RARITY_BADGE[props.rarity] ?? AUGMENT_RARITY_BADGE.silver!;
    const deltaPct = () => props.delta * 100;
    const totalSlotPicks = () =>
        props.slots ? props.slots.reduce((a, b) => a + b, 0) : 0;
    const showShrinkageLine = () =>
        Boolean(props.isLowSample) ||
        (props.rawWinrate !== undefined &&
            Math.abs(props.rawWinrate - props.winrate) >= 0.02);

    return (
        <div class="flex flex-col gap-2 min-w-[230px] max-w-[335px] text-xs font-body">
            <div class="flex items-start gap-2.5 border-b border-white/10 pb-2">
                <Show
                    when={props.iconUrl && !iconFailed()}
                    fallback={
                        <div class="w-9 h-9 rounded-md border border-white/15 bg-neutral-950 flex items-center justify-center text-[11px] font-bold text-zinc-300 shrink-0">
                            {props.name.slice(0, 2).toUpperCase()}
                        </div>
                    }
                >
                    <img
                        src={props.iconUrl}
                        alt={props.name}
                        onError={() => setIconFailed(true)}
                        class="w-9 h-9 rounded-md border border-white/20 bg-neutral-950 object-contain p-0.5 shrink-0"
                    />
                </Show>
                <div class="min-w-0 flex-1 flex flex-col gap-1">
                    <span class="font-semibold text-[13px] text-neutral-100 leading-tight break-words">
                        {props.name}
                    </span>
                    <div class="flex items-center gap-1.5 flex-wrap">
                        <span
                            class={cn(
                                "px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none",
                                rarityBadge().classes,
                            )}
                        >
                            {rarityBadge().label}
                        </span>
                        <Show when={props.isLowSample}>
                            <span class="px-1.5 py-0.5 rounded border bg-amber-500/12 border-amber-400/35 text-amber-300 text-[10px] font-semibold leading-none">
                                Low sample
                            </span>
                        </Show>
                        <span class="text-[10px] text-neutral-400 tabular-nums">
                            {props.games.toLocaleString()} picks
                        </span>
                    </div>
                </div>
            </div>

            <div class="flex flex-col gap-1 bg-white/[0.04] border border-white/10 rounded px-2.5 py-1.5 tabular-nums text-[11px]">
                <div class="flex items-center justify-between gap-3">
                    <div>
                        <span class="text-neutral-400">Top-3 WR </span>
                        <span class="font-semibold text-neutral-100">
                            {(props.winrate * 100).toFixed(1)}%
                        </span>
                    </div>
                    <div
                        class={cn(
                            "font-semibold",
                            deltaPct() >= 0.05
                                ? "text-emerald-400"
                                : deltaPct() <= -0.05
                                  ? "text-rose-400"
                                  : "text-neutral-400",
                        )}
                    >
                        {deltaPct() > 0 ? "+" : ""}
                        {deltaPct().toFixed(1)}%
                    </div>
                    <div class="text-neutral-300">
                        {(props.pickrate * 100).toFixed(1)}% PR
                    </div>
                </div>
                <Show when={showShrinkageLine() && props.rawWinrate !== undefined}>
                    <div class="text-[10px] text-amber-300/90 border-t border-white/[0.07] pt-1">
                        {props.isLowSample
                            ? `Low sample (${props.games.toLocaleString()} games) · Raw ${(props.rawWinrate! * 100).toFixed(1)}%`
                            : `Raw ${(props.rawWinrate! * 100).toFixed(1)}% (${props.games.toLocaleString()} games)`}
                    </div>
                </Show>
            </div>

            <Show when={props.description}>
                <div class="text-[11px] leading-relaxed text-neutral-300">
                    {props.description}
                </div>
            </Show>

            <Show when={props.slots && totalSlotPicks() > 0}>
                <div class="border-t border-white/10 pt-1.5 flex items-center justify-between gap-2 text-[10px] text-neutral-400 tabular-nums">
                    <For each={props.slots!}>
                        {(count, idx) => (
                            <span>
                                R{idx() + 1}:{" "}
                                <span class="text-neutral-200 font-medium">
                                    {Math.round(
                                        (count / totalSlotPicks()) * 100,
                                    )}
                                    %
                                </span>
                            </span>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );
}

type FallbackSummonerSpellEntry = {
    name: string;
    icon: string;
    cooldownBurn: string;
    description: string;
};

export const FALLBACK_SUMMONER_SPELLS: Readonly<
    Record<string, FallbackSummonerSpellEntry>
> = {
    "1": {
        name: "Cleanse",
        icon: "SummonerBoost.png",
        cooldownBurn: "240",
        description:
            "Removes all disables (excluding suppression and airborne) and summoner spell debuffs affecting your champion and grants 75% Tenacity for 3 seconds.",
    },
    "3": {
        name: "Exhaust",
        icon: "SummonerExhaust.png",
        cooldownBurn: "240",
        description:
            "Slows an enemy champion by 40% and reduces the damage they deal by 35% for 3 seconds.",
    },
    "4": {
        name: "Flash",
        icon: "SummonerFlash.png",
        cooldownBurn: "300",
        description:
            "Teleports your champion a short distance toward your cursor's location.",
    },
    "6": {
        name: "Ghost",
        icon: "SummonerHaste.png",
        cooldownBurn: "240",
        description:
            "Your champion can move through units and gains 24–48% Move Speed (based on level) for 10 seconds.",
    },
    "7": {
        name: "Heal",
        icon: "SummonerHeal.png",
        cooldownBurn: "240",
        description:
            "Restores 80–318 Health (based on level) and grants 30% Move Speed for 1 second to you and a targeted allied champion.",
    },
    "11": {
        name: "Smite",
        icon: "SummonerSmite.png",
        cooldownBurn: "15",
        description:
            "Deals true damage to a target monster or minion. Uses a charge system (90s recharge per charge, up to 2 charges) and upgrades as your jungle pet grows.",
    },
    "12": {
        name: "Teleport",
        icon: "SummonerTeleport.png",
        cooldownBurn: "300",
        description:
            "After channeling briefly, teleports your champion to an allied structure, minion, or ward.",
    },
    "13": {
        name: "Clarity",
        icon: "SummonerMana.png",
        cooldownBurn: "240",
        description:
            "Restores 50% of your champion's maximum Mana and 25% of maximum Mana to nearby allies.",
    },
    "14": {
        name: "Ignite",
        icon: "SummonerDot.png",
        cooldownBurn: "180",
        description:
            "Sets an enemy champion aflame, dealing true damage over 5 seconds, granting vision of the target, and applying Grievous Wounds.",
    },
    "21": {
        name: "Barrier",
        icon: "SummonerBarrier.png",
        cooldownBurn: "180",
        description:
            "Shields your champion for 120–480 (based on level) for 2.5 seconds.",
    },
    "32": {
        name: "Mark",
        icon: "SummonerSnowball.png",
        cooldownBurn: "80",
        description:
            "Throw a snowball in a straight line at your enemies. If it hits, it marks them, deals true damage, grants True Sight, and lets you recast Dash to travel to the target.",
    },
};

export function resolveSummonerSpellTooltipMeta(
    spellId: string,
    liveMeta?: StaticSummonerSpell,
) {
    const fallback = FALLBACK_SUMMONER_SPELLS[spellId];
    return {
        name: liveMeta?.name ?? fallback?.name ?? `Spell ${spellId}`,
        icon: liveMeta?.icon ?? fallback?.icon ?? "",
        cooldownBurn: liveMeta?.cooldownBurn ?? fallback?.cooldownBurn,
        description: liveMeta?.description ?? fallback?.description,
    };
}

export function SummonerSpellRichTooltipContent(props: {
    name: string;
    icon?: string;
    ddragonVersion: string;
    cooldownBurn?: string;
    description?: string;
}) {
    const iconUrl = () => {
        if (!props.ddragonVersion || !props.icon) return "";
        return `https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/spell/${props.icon}`;
    };

    const showCooldown = () => isMeaningfulStatText(props.cooldownBurn);

    return (
        <div class="flex flex-col gap-1.5 min-w-[200px] max-w-[320px] text-xs font-body">
            <div class="flex items-center justify-between gap-2.5">
                <div class="flex items-center gap-2 min-w-0">
                    <Show
                        when={iconUrl()}
                        fallback={
                            <div class="w-7 h-7 rounded-md border border-white/20 bg-neutral-950 flex items-center justify-center text-[11px] font-bold text-neutral-200 shrink-0">
                                {props.name.slice(0, 1).toUpperCase()}
                            </div>
                        }
                    >
                        <img
                            src={iconUrl()}
                            alt={props.name}
                            class="w-7 h-7 rounded-md border border-white/20 bg-neutral-950 shrink-0"
                        />
                    </Show>
                    <span class="font-semibold text-[13px] text-neutral-100 leading-tight truncate">
                        {props.name}
                    </span>
                </div>

                <Show when={showCooldown()}>
                    <span class="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 text-[10px] font-semibold tabular-nums text-zinc-200 leading-none shrink-0">
                        {props.cooldownBurn}s CD
                    </span>
                </Show>
            </div>

            <Show when={props.description}>
                <div class="border-t border-white/10 pt-1.5 text-[11px] leading-relaxed text-neutral-300">
                    {renderDDragonMarkup(props.description)}
                </div>
            </Show>
        </div>
    );
}
