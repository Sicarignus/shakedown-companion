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

function formatCooldownSeconds(seconds: number | null) {
    if (seconds === null) {
        return "—";
    }
    if (seconds >= 100) {
        return `${Math.round(seconds)}s`;
    }
    return `${seconds.toFixed(1)}s`;
}

function getEnemyOverrideKey(enemy: EnemyCooldownStatus) {
    return enemy.riotId.trim() ? enemy.riotId : enemy.championId;
}

function CompactSpellCell(props: {
    enemyKey: string;
    spell: CalculatedSpellCooldown;
    ddragonVersion: string;
}) {
    const { isSpellManuallyOverridden, setSpellRankOverride } = useLiveGame();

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
            class={cn(
                "group rounded bg-neutral-900/95 border px-2 py-1 min-w-0 flex flex-col justify-between transition-colors",
                isOverridden()
                    ? "border-amber-500/45 bg-amber-500/[0.04]"
                    : "border-white/10 hover:border-white/15",
            )}
        >
            <div class="flex items-center gap-1.5 min-w-0">
                <div class="relative w-5 h-5 sm:w-6 sm:h-6 rounded overflow-hidden border border-white/15 bg-neutral-950 shrink-0">
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/spell/${props.spell.icon}`}
                        alt={props.spell.name}
                        loading="lazy"
                        class="w-full h-full object-cover"
                    />
                    <span class="absolute bottom-0 right-0 px-0.5 text-[9px] font-bold leading-none bg-black/85 text-neutral-100 rounded-tl">
                        {props.spell.slot}
                    </span>
                </div>
                <span class="text-[11px] font-body text-neutral-400 truncate flex-1 min-w-0">
                    {props.spell.name}
                </span>
                <Show when={props.spell.isChargeSpell}>
                    <span class="px-1 py-0 rounded text-[9px] font-semibold uppercase tracking-wider bg-sky-500/15 border border-sky-400/30 text-sky-300 shrink-0 leading-tight">
                        CHG
                    </span>
                </Show>
            </div>

            <div class="flex items-end justify-between gap-1 mt-1 min-w-0">
                <div class="flex items-baseline gap-1 min-w-0">
                    <span
                        class={cn(
                            "tabular-nums font-bold text-base sm:text-lg leading-none tracking-tight",
                            isDimmedUnlearned()
                                ? "text-neutral-300 opacity-55"
                                : "text-neutral-50",
                        )}
                    >
                        {formatCooldownSeconds(props.spell.effectiveCooldown)}
                    </span>
                    <Show when={isDimmedUnlearned()}>
                        <span class="text-[9px] font-semibold uppercase px-1 py-0.5 rounded bg-neutral-800 border border-white/10 text-neutral-400 leading-none shrink-0">
                            LV 6
                        </span>
                    </Show>
                </div>

                <div class="flex items-center gap-0.5 shrink-0">
                    <button
                        type="button"
                        aria-label={`Decrease ${props.spell.slot} rank`}
                        disabled={displayRank() <= minRank()}
                        class="w-4 h-4 rounded flex items-center justify-center bg-neutral-800/80 hover:bg-neutral-700 border border-white/10 text-[11px] font-semibold text-neutral-200 leading-none opacity-45 group-hover:opacity-100 focus-within:opacity-100 transition-opacity disabled:opacity-20 disabled:pointer-events-none"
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
                            "text-[10px] font-semibold tabular-nums px-1 py-0.5 rounded leading-none",
                            isOverridden()
                                ? "text-amber-300 bg-amber-500/15"
                                : "text-neutral-400 bg-neutral-800/70",
                        )}
                    >
                        R{displayRank()}
                    </span>
                    <button
                        type="button"
                        aria-label={`Increase ${props.spell.slot} rank`}
                        disabled={displayRank() >= props.spell.maxrank}
                        class="w-4 h-4 rounded flex items-center justify-center bg-neutral-800/80 hover:bg-neutral-700 border border-white/10 text-[11px] font-semibold text-neutral-200 leading-none opacity-45 group-hover:opacity-100 focus-within:opacity-100 transition-opacity disabled:opacity-20 disabled:pointer-events-none"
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
        <div class="bg-[#16171b] border border-white/10 border-l-2 border-l-red-500/75 rounded-md px-2.5 py-1.5 flex flex-col sm:flex-row sm:items-center gap-2 min-w-0 min-[1100px]:flex-1 min-h-[66px]">
            <div class="sm:w-32 md:w-36 shrink-0 flex items-center gap-2 min-w-0">
                <div class="relative w-[34px] h-[34px] rounded overflow-hidden border border-red-500/35 bg-neutral-950 shrink-0">
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/champion/${props.enemy.championAlias}.png`}
                        alt={displayName()}
                        loading="lazy"
                        class="w-full h-full object-cover scale-[1.11]"
                    />
                </div>
                <div class="min-w-0 flex-1">
                    <div class="flex items-center justify-between gap-1">
                        <span class="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                            <Show when={props.enemy.role !== null}>
                                <RoleIcon
                                    role={props.enemy.role!}
                                    class="w-3 h-3 text-neutral-400"
                                />
                            </Show>
                            <span>{roleLabel()}</span>
                        </span>
                        <span class="text-[10px] font-semibold uppercase tabular-nums px-1 py-0.5 rounded bg-neutral-800 border border-white/10 text-neutral-200 leading-none">
                            LV {props.enemy.level}
                        </span>
                    </div>
                    <div class="text-xs sm:text-sm font-semibold text-neutral-100 truncate mt-0.5 leading-tight">
                        {displayName()}
                    </div>
                </div>
            </div>

            <div class="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <For each={props.enemy.spells}>
                    {(spell) => (
                        <CompactSpellCell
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

export function EnemyCooldownsPanel() {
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
        <section class="flex flex-col min-w-0 min-h-0 bg-[#131418] border border-white/10 rounded-lg p-2.5 sm:p-3">
            <div class="flex items-center justify-between gap-2 mb-2 shrink-0">
                <div class="flex items-center gap-2 min-w-0">
                    <span class="w-1 h-4 rounded-full bg-red-500/80 shrink-0" />
                    <h2 class="text-sm sm:text-base font-semibold tracking-wide uppercase text-neutral-100 truncate">
                        Enemy Cooldowns
                    </h2>
                </div>

                <div class="flex items-center gap-1.5 shrink-0">
                    <Show when={hasManualRankOverrides()}>
                        <button
                            type="button"
                            class="text-[11px] uppercase px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-neutral-200 transition"
                            onClick={resetManualRankOverrides}
                        >
                            Reset Ranks
                        </button>
                    </Show>
                    <span
                        class={cn(
                            "px-2 py-0.5 rounded-full text-[11px] font-body border",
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
                    <div class="flex-1 min-h-0 flex flex-col gap-1.5 min-[1100px]:overflow-y-auto">
                        <For each={enemies()}>
                            {(enemy) => (
                                <CompactEnemyRow
                                    enemy={enemy}
                                    ddragonVersion={ddragonVersion()}
                                />
                            )}
                        </For>
                    </div>
                </Show>
            </Show>
        </section>
    );
}
