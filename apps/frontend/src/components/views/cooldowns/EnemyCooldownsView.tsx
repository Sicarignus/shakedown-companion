import { For, Show, createMemo } from "solid-js";
import { calculateEnemyCooldowns } from "@draftgap/core/src/cooldowns/calculateCooldowns";
import type {
    CalculatedSpellCooldown,
    EnemyCooldownStatus,
} from "@draftgap/core/src/cooldowns/types";
import { SHORT_ROLE_LABELS } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { useUser } from "../../../contexts/UserContext";
import { championName } from "../../../utils/i18n";
import { cn } from "../../../utils/style";
import { RoleIcon } from "../../icons/roles/RoleIcon";

function formatCooldownSeconds(seconds: number | null, rank: number, slot: string) {
    if (seconds === null) {
        return slot === "R" && rank === 0 ? "LV 6" : "—";
    }
    if (seconds >= 100) {
        return `${Math.round(seconds)}s`;
    }
    return `${seconds.toFixed(1)}s`;
}

function getEnemyOverrideKey(enemy: EnemyCooldownStatus) {
    return enemy.riotId.trim() ? enemy.riotId : enemy.championId;
}

function SpellCooldownCard(props: {
    enemyKey: string;
    spell: CalculatedSpellCooldown;
    ddragonVersion: string;
}) {
    const { isSpellManuallyOverridden, setSpellRankOverride } = useLiveGame();

    const isOverridden = () =>
        isSpellManuallyOverridden(props.enemyKey, props.spell.slot);
    const minRank = () => (props.spell.slot === "R" ? 0 : 1);
    const isUnlearned = () => props.spell.effectiveCooldown === null;

    return (
        <div
            class={cn(
                "group flex flex-col justify-between rounded-md bg-neutral-900/90 border px-3 py-2 min-w-0 transition-colors",
                isOverridden()
                    ? "border-amber-500/45 bg-amber-500/[0.04]"
                    : "border-white/10 hover:border-white/15",
            )}
        >
            <div class="flex items-center gap-2 min-w-0">
                <div class="relative w-8 h-8 rounded overflow-hidden border border-white/15 bg-neutral-950 shrink-0">
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/spell/${props.spell.icon}`}
                        alt={props.spell.name}
                        loading="lazy"
                        class="w-full h-full object-cover"
                    />
                    <span class="absolute bottom-0 right-0 px-1 py-0 text-[10px] font-bold leading-tight bg-black/85 text-neutral-100 rounded-tl">
                        {props.spell.slot}
                    </span>
                </div>
                <span class="text-xs font-body text-neutral-400 truncate flex-1">
                    {props.spell.name}
                </span>
                <Show when={props.spell.isChargeSpell}>
                    <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-sky-500/15 border border-sky-400/30 text-sky-300 shrink-0">
                        CHG
                    </span>
                </Show>
            </div>

            <div class="my-1.5 flex items-baseline">
                <span
                    class={cn(
                        "tabular-nums font-bold leading-none tracking-tight",
                        isUnlearned()
                            ? "text-lg xl:text-xl text-neutral-500"
                            : "text-2xl xl:text-[28px] text-neutral-50",
                    )}
                >
                    {formatCooldownSeconds(
                        props.spell.effectiveCooldown,
                        props.spell.rank,
                        props.spell.slot,
                    )}
                </span>
            </div>

            <div class="flex items-center justify-between gap-1.5 pt-1 border-t border-white/5">
                <span
                    class={cn(
                        "text-[11px] font-semibold tabular-nums uppercase tracking-wide",
                        isOverridden()
                            ? "text-amber-300"
                            : "text-neutral-400",
                    )}
                >
                    R{props.spell.rank}/{props.spell.maxrank}
                </span>
                <div class="flex items-center gap-1 opacity-65 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                        type="button"
                        aria-label={`Decrease ${props.spell.slot} rank`}
                        disabled={props.spell.rank <= minRank()}
                        class="w-5 h-5 rounded flex items-center justify-center bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-xs font-semibold text-neutral-200 leading-none disabled:opacity-25 disabled:pointer-events-none"
                        onClick={() =>
                            setSpellRankOverride(
                                props.enemyKey,
                                props.spell.slot,
                                props.spell.rank - 1,
                                props.spell.maxrank,
                            )
                        }
                    >
                        -
                    </button>
                    <button
                        type="button"
                        aria-label={`Increase ${props.spell.slot} rank`}
                        disabled={props.spell.rank >= props.spell.maxrank}
                        class="w-5 h-5 rounded flex items-center justify-center bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-xs font-semibold text-neutral-200 leading-none disabled:opacity-25 disabled:pointer-events-none"
                        onClick={() =>
                            setSpellRankOverride(
                                props.enemyKey,
                                props.spell.slot,
                                props.spell.rank + 1,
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

function EnemyCooldownRow(props: {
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
        <div class="flex-1 min-h-[104px] bg-[#16171b] border border-white/10 border-l-2 border-l-red-500/70 rounded-lg px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-4 shadow-sm">
            <div class="lg:w-48 xl:w-52 shrink-0 flex items-center gap-3 min-w-0">
                <div class="relative w-12 h-12 rounded-md overflow-hidden border border-red-500/35 bg-neutral-950 shrink-0">
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/champion/${props.enemy.championAlias}.png`}
                        alt={displayName()}
                        loading="lazy"
                        class="w-full h-full object-cover scale-[1.11]"
                    />
                </div>
                <div class="min-w-0 flex-1">
                    <div class="flex items-center justify-between gap-2">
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
                    <div class="text-base xl:text-lg font-semibold text-neutral-100 truncate mt-0.5">
                        {displayName()}
                    </div>
                </div>
            </div>

            <div class="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-4 gap-2.5 h-full">
                <For each={props.enemy.spells}>
                    {(spell) => (
                        <SpellCooldownCard
                            enemyKey={enemyKey()}
                            spell={spell}
                            ddragonVersion={props.ddragonVersion}
                        />
                    )}
                </For>
            </div>
        </div>
    );
}

export default function EnemyCooldownsView() {
    const { staticGameData } = useDataset();
    const {
        snapshot,
        manualRankOverrides,
        hasManualRankOverrides,
        resetManualRankOverrides,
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
        <div class="h-full flex flex-col py-3 px-4 xl:px-6 overflow-hidden">
            <div class="flex items-center justify-between gap-3 mb-2.5 shrink-0">
                <div class="flex items-center gap-2.5">
                    <span class="w-1 h-5 rounded-full bg-red-500/80" />
                    <h2 class="text-xl sm:text-2xl font-semibold tracking-wide uppercase text-neutral-100">
                        Enemy Cooldowns
                    </h2>
                </div>

                <div class="flex items-center gap-2">
                    <Show when={hasManualRankOverrides()}>
                        <button
                            type="button"
                            class="text-xs uppercase px-2.5 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-neutral-200 transition"
                            onClick={resetManualRankOverrides}
                        >
                            Reset Ranks
                        </button>
                    </Show>
                    <span
                        class={cn(
                            "px-2.5 py-1 rounded-full text-xs font-body border",
                            runesActive()
                                ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300"
                                : "bg-neutral-800/90 border-white/10 text-neutral-400",
                        )}
                    >
                        {runesActive() ? "Runes: Active" : "Items + Drakes"}
                    </span>
                </div>
            </div>

            <Show
                when={staticGameData()}
                fallback={
                    <div class="flex-1 flex items-center justify-center">
                        <div class="max-w-md text-center rounded-lg bg-[#16171b] border border-white/10 p-6">
                            <p class="text-base font-semibold uppercase text-neutral-200">
                                Static Spell Data Unavailable
                            </p>
                            <p class="mt-1.5 text-sm font-body text-neutral-400">
                                Could not load static spell cooldown metadata.
                                Switch to Draft Analysis above or check your
                                connection.
                            </p>
                        </div>
                    </div>
                }
            >
                <Show
                    when={enemies().length > 0}
                    fallback={
                        <div class="flex-1 flex items-center justify-center">
                            <div class="max-w-md text-center rounded-lg bg-[#16171b] border border-white/10 p-6">
                                <p class="text-base font-semibold uppercase text-neutral-200">
                                    No Enemy Champions Detected
                                </p>
                                <p class="mt-1.5 text-sm font-body text-neutral-400">
                                    Waiting for enemy team data from the active
                                    match.
                                </p>
                            </div>
                        </div>
                    }
                >
                    <div class="flex-1 min-h-0 flex flex-col gap-2 overflow-y-auto pr-0.5">
                        <For each={enemies()}>
                            {(enemy) => (
                                <EnemyCooldownRow
                                    enemy={enemy}
                                    ddragonVersion={ddragonVersion()}
                                />
                            )}
                        </For>
                    </div>
                </Show>
            </Show>
        </div>
    );
}
