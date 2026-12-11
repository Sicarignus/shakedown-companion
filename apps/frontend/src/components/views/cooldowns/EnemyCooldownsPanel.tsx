import { For, Show, createMemo } from "solid-js";
import { calculateEnemyCooldowns } from "@draftgap/core/src/cooldowns/calculateCooldowns";
import type {
    CalculatedSpellCooldown,
    EnemyCooldownStatus,
    EnemyHasteBreakdown,
    StaticAbilityDetail,
} from "@draftgap/core/src/cooldowns/types";
import { SHORT_ROLE_LABELS } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { useUser } from "../../../contexts/UserContext";
import { tooltip } from "../../../directives/tooltip";
import { championName } from "../../../utils/i18n";
import { cn } from "../../../utils/style";
import { AbilityRichTooltipContent } from "../../common/RichGameTooltips";
import { RoleIcon } from "../../icons/roles/RoleIcon";
// eslint-disable-next-line
tooltip;

function formatCooldownSeconds(seconds: number | null) {
    if (seconds === null) {
        return "—";
    }
    if (seconds >= 100) {
        return `${Math.round(seconds)}s`;
    }
    return `${seconds.toFixed(1)}s`;
}

function formatHasteValue(ah: number) {
    return Number.isInteger(ah) ? String(ah) : ah.toFixed(1);
}

function getEnemyOverrideKey(enemy: EnemyCooldownStatus) {
    return enemy.riotId.trim() ? enemy.riotId : enemy.championId;
}

function buildApplicableHasteDetails(
    spell: CalculatedSpellCooldown,
    haste: EnemyHasteBreakdown,
) {
    const s = haste.sources;
    const isUlt = spell.slot === "R";
    const totalAh = haste.global + (isUlt ? haste.ultimate : haste.basic);
    const itemsAh = s.itemsGlobal + (isUlt ? s.itemsUltimate : s.itemsBasic);

    const parts: string[] = [];
    if (itemsAh > 0) {
        parts.push(`Items +${formatHasteValue(itemsAh)}`);
    }
    if (s.hextechDrakes > 0) {
        parts.push(
            s.hextechDrakeCount > 1
                ? `Hextech Drakes +${s.hextechDrakes} (${s.hextechDrakeCount})`
                : `Hextech Drake +${s.hextechDrakes}`,
        );
    }
    if (s.ahShard > 0) {
        parts.push(`AH Shard +${s.ahShard}`);
    }
    if (s.transcendence > 0) {
        parts.push(`Transcendence +${s.transcendence}`);
    }
    if (!isUlt && s.legendHaste > 0) {
        parts.push(
            `Legend: Haste +${formatHasteValue(s.legendHaste)} (${s.legendHasteStacks}/10)`,
        );
    }
    if (isUlt && s.ultimateHunter > 0) {
        parts.push(
            `Ult Hunter +${s.ultimateHunter} (${s.ultimateHunterStacks}/5)`,
        );
    }

    return {
        totalAh,
        parts,
    };
}

function SpellHasteTooltip(props: {
    spell: CalculatedSpellCooldown;
    haste: EnemyHasteBreakdown;
    displayRank: number;
    ddragonVersion: string;
    abilityDetail?: StaticAbilityDetail;
}) {
    const details = createMemo(() =>
        buildApplicableHasteDetails(props.spell, props.haste),
    );
    const rankLabel = () =>
        props.spell.isUnlearned
            ? "Pre-6 (Rank 1)"
            : `Rank ${props.displayRank}/${props.spell.maxrank}`;

    return (
        <AbilityRichTooltipContent
            slot={props.spell.slot}
            name={props.abilityDetail?.name ?? props.spell.name}
            icon={props.abilityDetail?.icon ?? props.spell.icon}
            ddragonVersion={props.ddragonVersion}
            cooldownBurn={props.abilityDetail?.cooldownBurn}
            costBurn={props.abilityDetail?.costBurn}
            rangeBurn={props.abilityDetail?.rangeBurn}
            description={props.abilityDetail?.description}
            liveStatus={{
                rankLabel: rankLabel(),
                baseCdText: formatCooldownSeconds(props.spell.baseCooldown),
                effectiveCdText: formatCooldownSeconds(
                    props.spell.effectiveCooldown,
                ),
                totalAhText: formatHasteValue(details().totalAh),
                parts: details().parts,
                isUnlearned: props.spell.isUnlearned,
            }}
        />
    );
}

function CompactSpellCell(props: {
    enemyKey: string;
    championId: string;
    spell: CalculatedSpellCooldown;
    haste: EnemyHasteBreakdown;
    ddragonVersion: string;
}) {
    const { staticGameData } = useDataset();
    const { isSpellManuallyOverridden, setSpellRankOverride } = useLiveGame();

    const abilityDetail = () =>
        staticGameData()
            ?.abilityMeta?.[props.championId]?.spells?.find(
                (s) => s.slot === props.spell.slot,
            );
    const isOverridden = () =>
        isSpellManuallyOverridden(props.enemyKey, props.spell.slot);
    const minRank = () => (props.spell.slot === "R" ? 0 : 1);
    const displayRank = () =>
        props.spell.slot === "R"
            ? props.spell.rank
            : Math.max(1, props.spell.rank);
    const isDimmedUnlearned = () => props.spell.isUnlearned;

    return (
        <div
            data-tooltip-delay="120"
            class={cn(
                "group rounded-md bg-neutral-900/95 border px-2 py-1.5 min-w-0 flex flex-col justify-between gap-1 transition-colors",
                isOverridden()
                    ? "border-amber-500/45 bg-amber-500/[0.04]"
                    : "border-white/10 hover:border-white/20",
            )}
            // @ts-ignore
            use:tooltip={{
                variant: "rich",
                placement: "top",
                content: () => (
                    <SpellHasteTooltip
                        spell={props.spell}
                        haste={props.haste}
                        displayRank={displayRank()}
                        ddragonVersion={props.ddragonVersion}
                        abilityDetail={abilityDetail()}
                    />
                ),
            }}
        >
            <div class="flex items-center gap-2 min-w-0">
                <div class="relative w-[clamp(28px,2.2vw,36px)] h-[clamp(28px,2.2vw,36px)] rounded overflow-hidden border border-white/15 bg-neutral-950 shrink-0">
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/spell/${props.spell.icon}`}
                        alt={props.spell.name}
                        loading="lazy"
                        class="w-full h-full object-cover"
                    />
                    <span class="absolute bottom-0 right-0 px-1 text-[9px] font-bold leading-tight bg-black/85 text-neutral-100 rounded-tl">
                        {props.spell.slot}
                    </span>
                </div>
                <span class="text-xs xl:text-[13px] font-body font-medium text-neutral-300 truncate flex-1 min-w-0">
                    {props.spell.name}
                </span>
                <Show when={props.spell.isChargeSpell}>
                    <span class="px-1 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider bg-sky-500/15 border border-sky-400/30 text-sky-300 shrink-0 leading-none">
                        CHG
                    </span>
                </Show>
            </div>

            <div class="flex items-end justify-between gap-1.5 min-w-0">
                <div class="flex items-baseline gap-1.5 min-w-0">
                    <span
                        class={cn(
                            "tabular-nums font-bold text-[clamp(1.25rem,1.75vw,1.625rem)] leading-none tracking-tight",
                            isDimmedUnlearned()
                                ? "text-neutral-300 opacity-55"
                                : "text-neutral-50",
                        )}
                    >
                        {formatCooldownSeconds(props.spell.effectiveCooldown)}
                    </span>
                    <Show when={isDimmedUnlearned()}>
                        <span class="text-[10px] font-semibold uppercase px-1 py-0.5 rounded bg-neutral-800 border border-white/10 text-neutral-400 leading-none shrink-0">
                            LV 6
                        </span>
                    </Show>
                </div>

                <div class="flex items-center gap-0.5 shrink-0">
                    <button
                        type="button"
                        aria-label={`Decrease ${props.spell.slot} rank`}
                        disabled={displayRank() <= minRank()}
                        class="w-[18px] h-[18px] rounded flex items-center justify-center bg-neutral-800/85 hover:bg-neutral-700 border border-white/10 text-xs font-semibold text-neutral-200 leading-none opacity-55 group-hover:opacity-100 focus-within:opacity-100 transition-opacity disabled:opacity-20 disabled:pointer-events-none"
                        onClick={() =>
                            setSpellRankOverride(
                                props.enemyKey,
                                props.spell.slot,
                                displayRank() - 1,
                                props.spell.maxrank,
                            )
                        }
                    >
                        -
                    </button>
                    <span
                        class={cn(
                            "text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded leading-none",
                            isOverridden()
                                ? "text-amber-300 bg-amber-500/15"
                                : "text-neutral-300 bg-neutral-800/75",
                        )}
                    >
                        R{displayRank()}
                    </span>
                    <button
                        type="button"
                        aria-label={`Increase ${props.spell.slot} rank`}
                        disabled={displayRank() >= props.spell.maxrank}
                        class="w-[18px] h-[18px] rounded flex items-center justify-center bg-neutral-800/85 hover:bg-neutral-700 border border-white/10 text-xs font-semibold text-neutral-200 leading-none opacity-55 group-hover:opacity-100 focus-within:opacity-100 transition-opacity disabled:opacity-20 disabled:pointer-events-none"
                        onClick={() =>
                            setSpellRankOverride(
                                props.enemyKey,
                                props.spell.slot,
                                displayRank() + 1,
                                props.spell.maxrank,
                            )
                        }
                    >
                        +
                    </button>
                </div>
            </div>
        </div>
    );
}

function SlimUltimateEnemyRow(props: {
    enemy: EnemyCooldownStatus;
    ddragonVersion: string;
}) {
    const { dataset, staticGameData } = useDataset();
    const { config } = useUser();
    const { isSpellManuallyOverridden, setSpellRankOverride } = useLiveGame();

    const enemyKey = () => getEnemyOverrideKey(props.enemy);
    const displayName = () => {
        const champData = dataset()?.championData[props.enemy.championId];
        return champData
            ? championName(champData, config)
            : props.enemy.championName;
    };
    const roleLabel = () =>
        props.enemy.role !== null ? SHORT_ROLE_LABELS[props.enemy.role] : "ENM";
    const ultSpell = () => props.enemy.spells.find((s) => s.slot === "R");
    const ultAbilityDetail = () =>
        staticGameData()
            ?.abilityMeta?.[props.enemy.championId]?.spells?.find(
                (s) => s.slot === "R",
            );

    return (
        <div class="bg-[#16171b] border border-white/10 border-l-2 border-l-red-500/80 rounded-md px-2.5 py-1 flex items-center justify-between gap-2.5 min-w-0">
            <div class="flex items-center gap-2 min-w-0 flex-1">
                <div class="relative w-8 h-8 rounded overflow-hidden border border-red-500/40 bg-neutral-950 shrink-0">
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/champion/${props.enemy.championAlias}.png`}
                        alt={displayName()}
                        loading="lazy"
                        class="w-full h-full object-cover scale-[1.11]"
                    />
                </div>
                <div class="flex items-center gap-1.5 min-w-0 flex-1">
                    <span class="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400 shrink-0">
                        <Show when={props.enemy.role !== null}>
                            <RoleIcon
                                role={props.enemy.role!}
                                class="w-3 h-3 text-neutral-400"
                            />
                        </Show>
                        <span>{roleLabel()}</span>
                    </span>
                    <span class="text-xs sm:text-sm font-semibold text-neutral-100 truncate min-w-0">
                        {displayName()}
                    </span>
                    <span class="text-[10px] font-semibold uppercase tabular-nums px-1.5 py-0.5 rounded bg-neutral-800 border border-white/10 text-neutral-300 leading-none shrink-0">
                        LV {props.enemy.level}
                    </span>
                </div>
            </div>

            <Show when={ultSpell()}>
                {(spell) => {
                    const isOverridden = () =>
                        isSpellManuallyOverridden(enemyKey(), "R");
                    const displayRank = () => spell().rank;
                    const isDimmedUnlearned = () => spell().isUnlearned;

                    return (
                        <div
                            data-tooltip-delay="120"
                            class={cn(
                                "group flex items-center gap-2 rounded bg-neutral-900/95 border px-2 py-1 shrink-0 transition-colors",
                                isOverridden()
                                    ? "border-amber-500/45 bg-amber-500/[0.04]"
                                    : "border-white/10 hover:border-white/20",
                            )}
                            // @ts-ignore
                            use:tooltip={{
                                variant: "rich",
                                placement: "top",
                                content: () => (
                                    <SpellHasteTooltip
                                        spell={spell()}
                                        haste={props.enemy.haste}
                                        displayRank={displayRank()}
                                        ddragonVersion={props.ddragonVersion}
                                        abilityDetail={ultAbilityDetail()}
                                    />
                                ),
                            }}
                        >
                            <div class="relative w-6 h-6 rounded overflow-hidden border border-white/15 bg-neutral-950 shrink-0">
                                <img
                                    src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/spell/${spell().icon}`}
                                    alt={spell().name}
                                    loading="lazy"
                                    class="w-full h-full object-cover"
                                />
                                <span class="absolute bottom-0 right-0 px-0.5 text-[8px] font-bold leading-tight bg-black/85 text-neutral-100 rounded-tl">
                                    R
                                </span>
                            </div>

                            <div class="flex items-baseline gap-1 min-w-[54px] justify-end">
                                <Show when={isDimmedUnlearned()}>
                                    <span class="text-[9px] font-semibold uppercase px-1 py-0.5 rounded bg-neutral-800 border border-white/10 text-neutral-400 leading-none shrink-0">
                                        LV 6
                                    </span>
                                </Show>
                                <span
                                    class={cn(
                                        "tabular-nums font-bold text-base sm:text-lg leading-none tracking-tight",
                                        isDimmedUnlearned()
                                            ? "text-neutral-300 opacity-55"
                                            : "text-neutral-50",
                                    )}
                                >
                                    {formatCooldownSeconds(
                                        spell().effectiveCooldown,
                                    )}
                                </span>
                            </div>

                            <div class="flex items-center gap-0.5 shrink-0">
                                <button
                                    type="button"
                                    aria-label="Decrease R rank"
                                    disabled={displayRank() <= 0}
                                    class="w-4 h-4 rounded flex items-center justify-center bg-neutral-800/85 hover:bg-neutral-700 border border-white/10 text-[11px] font-semibold text-neutral-200 leading-none opacity-60 group-hover:opacity-100 transition-opacity disabled:opacity-20 disabled:pointer-events-none"
                                    onClick={() =>
                                        setSpellRankOverride(
                                            enemyKey(),
                                            "R",
                                            displayRank() - 1,
                                            spell().maxrank,
                                        )
                                    }
                                >
                                    -
                                </button>
                                <span
                                    class={cn(
                                        "text-[10px] font-semibold tabular-nums px-1 py-0.5 rounded leading-none",
                                        isOverridden()
                                            ? "text-amber-300 bg-amber-500/15"
                                            : "text-neutral-300 bg-neutral-800/75",
                                    )}
                                >
                                    R{displayRank()}
                                </span>
                                <button
                                    type="button"
                                    aria-label="Increase R rank"
                                    disabled={displayRank() >= spell().maxrank}
                                    class="w-4 h-4 rounded flex items-center justify-center bg-neutral-800/85 hover:bg-neutral-700 border border-white/10 text-[11px] font-semibold text-neutral-200 leading-none opacity-60 group-hover:opacity-100 transition-opacity disabled:opacity-20 disabled:pointer-events-none"
                                    onClick={() =>
                                        setSpellRankOverride(
                                            enemyKey(),
                                            "R",
                                            displayRank() + 1,
                                            spell().maxrank,
                                        )
                                    }
                                >
                                    +
                                </button>
                            </div>
                        </div>
                    );
                }}
            </Show>
        </div>
    );
}

function CompactEnemyRow(props: {
    enemy: EnemyCooldownStatus;
    ddragonVersion: string;
}) {
    const { dataset } = useDataset();
    const { config } = useUser();

    const enemyKey = () => getEnemyOverrideKey(props.enemy);
    const displayName = () => {
        const champData = dataset()?.championData[props.enemy.championId];
        return champData
            ? championName(champData, config)
            : props.enemy.championName;
    };
    const roleLabel = () =>
        props.enemy.role !== null ? SHORT_ROLE_LABELS[props.enemy.role] : "ENM";

    return (
        <div class="bg-[#16171b] border border-white/10 border-l-2 border-l-red-500/80 rounded-lg px-2.5 py-1.5 flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
            <div class="sm:w-36 xl:w-44 shrink-0 flex items-center gap-2.5 min-w-0">
                <div class="relative w-[clamp(38px,3vw,48px)] h-[clamp(38px,3vw,48px)] rounded-md overflow-hidden border border-red-500/40 bg-neutral-950 shrink-0">
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/champion/${props.enemy.championAlias}.png`}
                        alt={displayName()}
                        loading="lazy"
                        class="w-full h-full object-cover scale-[1.11]"
                    />
                </div>
                <div class="min-w-0 flex-1">
                    <div class="flex items-center justify-between gap-1">
                        <span class="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                            <Show when={props.enemy.role !== null}>
                                <RoleIcon
                                    role={props.enemy.role!}
                                    class="w-3.5 h-3.5 text-neutral-400"
                                />
                            </Show>
                            <span>{roleLabel()}</span>
                        </span>
                        <span class="text-[11px] font-semibold uppercase tabular-nums px-1.5 py-0.5 rounded bg-neutral-800 border border-white/10 text-neutral-200 leading-none">
                            LV {props.enemy.level}
                        </span>
                    </div>
                    <div class="text-sm xl:text-base font-semibold text-neutral-100 truncate mt-0.5 leading-tight">
                        {displayName()}
                    </div>
                </div>
            </div>

            <div class="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <For each={props.enemy.spells}>
                    {(spell) => (
                        <CompactSpellCell
                            enemyKey={enemyKey()}
                            championId={props.enemy.championId}
                            spell={spell}
                            haste={props.enemy.haste}
                            ddragonVersion={props.ddragonVersion}
                        />
                    )}
                </For>
            </div>
        </div>
    );
}

export function EnemyCooldownsPanel() {
    const { staticGameData } = useDataset();
    const {
        snapshot,
        manualRankOverrides,
        hasManualRankOverrides,
        resetManualRankOverrides,
        compactCooldowns,
        setCompactCooldowns,
    } = useLiveGame();

    const enemies = createMemo(() => {
        const staticData = staticGameData();
        if (!staticData) return [] as EnemyCooldownStatus[];
        return calculateEnemyCooldowns(
            snapshot(),
            staticData,
            manualRankOverrides(),
        );
    });

    const runesActive = createMemo(
        () =>
            enemies().some((enemy) => enemy.hasRuneData) ||
            (snapshot().spectatorRunes?.length ?? 0) > 0,
    );

    const ddragonVersion = () => staticGameData()?.ddragonVersion ?? "";

    return (
        <section class="flex flex-col min-w-0 bg-[#131418] border border-white/10 rounded-lg p-3 sm:p-3.5 shrink-0">
            <div class="flex items-center justify-between gap-2 mb-2 shrink-0">
                <div class="flex items-center gap-2 min-w-0">
                    <span class="w-1 h-5 rounded-full bg-red-500/85 shrink-0" />
                    <h2 class="text-base sm:text-lg font-semibold tracking-wide uppercase text-neutral-100 truncate">
                        Enemy Cooldowns
                    </h2>
                </div>

                <div class="flex items-center gap-2 shrink-0 flex-wrap">
                    <Show when={hasManualRankOverrides()}>
                        <button
                            type="button"
                            class="text-xs uppercase px-2.5 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-neutral-200 transition"
                            onClick={resetManualRankOverrides}
                        >
                            Reset Ranks
                        </button>
                    </Show>
                    <div
                        class="inline-flex items-center rounded bg-neutral-900 border border-white/10 p-0.5 shrink-0"
                        role="group"
                        aria-label="Enemy cooldown display mode"
                    >
                        <button
                            type="button"
                            aria-pressed={!compactCooldowns()}
                            onClick={() => setCompactCooldowns(false)}
                            class={cn(
                                "px-2 py-0.5 rounded text-[11px] font-semibold uppercase tracking-wide transition leading-tight",
                                !compactCooldowns()
                                    ? "bg-neutral-700 text-neutral-50"
                                    : "text-neutral-400 hover:text-neutral-200",
                            )}
                            // @ts-ignore
                            use:tooltip={{
                                placement: "top",
                                content: "Show all Q / W / E / R cooldowns",
                            }}
                        >
                            Full
                        </button>
                        <button
                            type="button"
                            aria-pressed={compactCooldowns()}
                            onClick={() => setCompactCooldowns(true)}
                            class={cn(
                                "px-2 py-0.5 rounded text-[11px] font-semibold uppercase tracking-wide transition leading-tight",
                                compactCooldowns()
                                    ? "bg-red-500/20 text-red-200 border border-red-400/40"
                                    : "text-neutral-400 hover:text-neutral-200",
                            )}
                            // @ts-ignore
                            use:tooltip={{
                                placement: "top",
                                content:
                                    "Compact mode: show only enemy Ultimate (R) cooldowns",
                            }}
                        >
                            R-Only
                        </button>
                    </div>
                    <span
                        data-tooltip-delay="120"
                        class={cn(
                            "px-2.5 py-0.5 rounded-full text-xs font-body border cursor-default",
                            runesActive()
                                ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300"
                                : "bg-neutral-800/90 border-white/10 text-neutral-400",
                        )}
                        // @ts-ignore
                        use:tooltip={{
                            placement: "bottom-end",
                            content: () => (
                                <span class="block max-w-xs text-xs font-body text-neutral-100 leading-snug">
                                    {runesActive()
                                        ? "Live enemy runes loaded via Riot Spectator API (Transcendence, AH shard, Legend: Haste, Ultimate Hunter) plus items and Hextech Drakes."
                                        : "Scaling from live items and Hextech Drakes. Add an optional Riot API key in Settings to include enemy haste runes."}
                                </span>
                            ),
                        }}
                    >
                        {runesActive() ? "Runes: Active" : "Items + Drakes"}
                    </span>
                </div>
            </div>

            <Show
                when={staticGameData()}
                fallback={
                    <div class="flex-1 flex items-center justify-center p-4">
                        <div class="max-w-sm text-center rounded-md bg-[#16171b] border border-white/10 p-4">
                            <p class="text-sm font-semibold uppercase text-neutral-200">
                                Static Spell Data Unavailable
                            </p>
                            <p class="mt-1 text-xs font-body text-neutral-400">
                                Could not load static spell metadata. Switch to
                                Draft Analysis above or check your connection.
                            </p>
                        </div>
                    </div>
                }
            >
                <Show
                    when={enemies().length > 0}
                    fallback={
                        <div class="flex-1 flex items-center justify-center p-4">
                            <div class="max-w-sm text-center rounded-md bg-[#16171b] border border-white/10 p-4">
                                <p class="text-sm font-semibold uppercase text-neutral-200">
                                    No Enemy Champions Detected
                                </p>
                                <p class="mt-1 text-xs font-body text-neutral-400">
                                    Waiting for enemy team data from the active
                                    match.
                                </p>
                            </div>
                        </div>
                    }
                >
                    <div
                        class={cn(
                            "flex flex-col min-w-0",
                            compactCooldowns() ? "gap-1" : "gap-1.5",
                        )}
                    >
                        <For each={enemies()}>
                            {(enemy) => (
                                <Show
                                    when={compactCooldowns()}
                                    fallback={
                                        <CompactEnemyRow
                                            enemy={enemy}
                                            ddragonVersion={ddragonVersion()}
                                        />
                                    }
                                >
                                    <SlimUltimateEnemyRow
                                        enemy={enemy}
                                        ddragonVersion={ddragonVersion()}
                                    />
                                </Show>
                            )}
                        </For>
                    </div>
                </Show>
            </Show>
        </section>
    );
}
