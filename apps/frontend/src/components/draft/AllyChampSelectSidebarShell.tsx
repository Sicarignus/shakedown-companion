import { Component, For, JSX, Show } from "solid-js";
import type { Team } from "@shakedown/core/src/models/Team";
import { tooltip } from "../../directives/tooltip";
import { getRatingClass } from "../../utils/rating";
import { cn } from "../../utils/style";
import { CountUp } from "../CountUp";
import { ChampionIcon } from "../icons/ChampionIcon";
import { BanRow } from "./BanRow";
// eslint-disable-next-line
tooltip;

export type SidebarAllySlotBase = {
    index: number;
    championKey: string | undefined;
    name?: string;
    isSelf?: boolean;
};

type Props = {
    team?: Team;
    accentTone?: "sky" | "blue";
    heroValue: number;
    heroRating: number;
    heroLabel: string;
    heroFormatFn: (value: number) => string;
    heroTooltip: () => JSX.Element | string;
    damageBalance: {
        physicalPct: number;
        magicPct: number;
        truePct: number;
        hasData: boolean;
    };
    slots: readonly SidebarAllySlotBase[];
    previewChampionKey: string | undefined;
    onSelectAlly: (championKey: string, isSelf: boolean) => void;
    renderSlotMeta: (index: number) => JSX.Element;
    banRowTeam?: Team;
    collapsed?: boolean;
};

/**
 * Shared Obsidian champ-select sidebar shell used by ARAM (ally & opponent)
 * and Custom SR All Random (ally), preserving exact LCU team slot order.
 */
export const AllyChampSelectSidebarShell: Component<Props> = (props) => {
    const isSky = () => (props.accentTone ?? "sky") === "sky";
    const isOpponent = () => props.team === "opponent";

    const physPct = () => Math.round(props.damageBalance.physicalPct * 100);
    const magicPct = () => Math.round(props.damageBalance.magicPct * 100);
    const truePct = () =>
        props.damageBalance.hasData
            ? Math.max(0, 100 - physPct() - magicPct())
            : 0;

    return (
        <aside
            aria-hidden={props.collapsed ? true : undefined}
            class={cn(
                "bg-[#101218] h-full relative shrink-0 overflow-hidden transition-[width,opacity,transform] duration-300 ease-out",
                props.collapsed
                    ? cn(
                          "w-0 opacity-0 pointer-events-none border-transparent",
                          isOpponent() ? "translate-x-4" : "-translate-x-4",
                      )
                    : cn(
                          "w-[184px] min-[1440px]:w-[214px] opacity-100 translate-x-0 border-white/[0.06]",
                          isOpponent() ? "border-l" : "border-r",
                      ),
            )}
        >
            <div class="w-[184px] min-[1440px]:w-[214px] h-full flex flex-col shrink-0 relative">
                {/* Top Team Accent Line */}
                <div
                    class={cn(
                        "h-[2px] w-full shrink-0",
                        isOpponent()
                            ? "bg-red-500"
                            : isSky()
                              ? "bg-sky-500"
                              : "bg-blue-500",
                    )}
                />

                {/* Hero Winrate / Draft Score + Compact Damage Bar */}
                <div
                    class="relative shrink-0 px-3 py-2.5 border-b border-white/[0.06] flex flex-col items-center justify-center text-center cursor-default"
                    // @ts-ignore
                    use:tooltip={{
                        content: () => props.heroTooltip(),
                    }}
                >
                    <span
                        class={cn(
                            "text-xs font-medium leading-none",
                            isOpponent()
                                ? "text-red-400"
                                : isSky()
                                  ? "text-sky-400"
                                  : "text-blue-400",
                        )}
                    >
                        {isOpponent() ? "Opponent" : "Ally"}
                    </span>
                    <CountUp
                        value={props.heroValue}
                        formatFn={props.heroFormatFn}
                        class={cn(
                            "text-[26px] font-semibold tabular-nums leading-tight mt-0.5 transition-colors duration-500",
                            getRatingClass(props.heroRating),
                        )}
                    />
                    <span class="text-[11px] text-zinc-400 leading-none mt-0.5">
                        {props.heroLabel}
                    </span>

                    <Show when={props.damageBalance.hasData}>
                        <div class="mt-2 w-full flex items-center justify-between text-[10px] tabular-nums text-zinc-400 px-0.5">
                            <span
                                class={
                                    isSky()
                                        ? "text-amber-300/90"
                                        : "text-red-400/90"
                                }
                            >
                                AD {physPct()}%
                            </span>
                            <span
                                class={
                                    isSky()
                                        ? "text-indigo-300/90"
                                        : "text-blue-400/90"
                                }
                            >
                                AP {magicPct()}%
                            </span>
                            <Show when={truePct() > 0}>
                                <span class="text-zinc-300">
                                    True {truePct()}%
                                </span>
                            </Show>
                        </div>

                        <div class="flex h-[2px] absolute right-0 left-0 bottom-0 w-full">
                            <div
                                class={cn(
                                    "transition-all duration-300",
                                    isSky() ? "bg-amber-400" : "bg-red-500",
                                )}
                                style={{
                                    width: `${props.damageBalance.physicalPct * 100}%`,
                                }}
                            />
                            <div
                                class={cn(
                                    "transition-all duration-300",
                                    isSky() ? "bg-indigo-400" : "bg-blue-500",
                                )}
                                style={{
                                    width: `${props.damageBalance.magicPct * 100}%`,
                                }}
                            />
                            <div
                                class={cn(
                                    "transition-all duration-300",
                                    isSky() ? "bg-zinc-200" : "bg-gray-200",
                                )}
                                style={{
                                    width: `${props.damageBalance.truePct * 100}%`,
                                }}
                            />
                        </div>
                    </Show>
                </div>

                {/* 5 Pick Slots in exact LCU order + optional Bans Strip */}
                <div class="flex-1 min-h-0 overflow-y-auto px-2.5 py-2.5 flex flex-col">
                    <div class="flex flex-col gap-2">
                        <For each={props.slots}>
                            {(slot) => (
                                <Show
                                    when={slot.championKey}
                                    fallback={
                                        <div class="h-[54px] rounded-lg bg-[#0C0E14] border border-dashed border-white/[0.06] px-2.5 flex items-center text-xs text-zinc-600">
                                            Empty slot
                                        </div>
                                    }
                                >
                                    {(champKey) => {
                                        const isActiveTarget = () =>
                                            props.previewChampionKey !==
                                            undefined
                                                ? props.previewChampionKey ===
                                                  champKey()
                                                : !isOpponent() &&
                                                  Boolean(slot.isSelf);

                                        return (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    props.onSelectAlly(
                                                        champKey(),
                                                        !isOpponent() &&
                                                            Boolean(
                                                                slot.isSelf,
                                                            ),
                                                    )
                                                }
                                                class={cn(
                                                    "w-full rounded-lg border px-2.5 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer min-w-0",
                                                    isActiveTarget()
                                                        ? isOpponent()
                                                            ? "bg-[#221418] border-red-400/50"
                                                            : isSky()
                                                              ? "bg-[#142033] border-sky-400/50"
                                                              : "bg-[#142033] border-blue-500/50"
                                                        : !isOpponent() &&
                                                            slot.isSelf
                                                          ? isSky()
                                                              ? "bg-[#121D2E] hover:bg-[#17263D] border-sky-400/35"
                                                              : "bg-[#121D2E] hover:bg-[#17263D] border-blue-500/35"
                                                          : "bg-[#0C0E14] hover:bg-[#171A23] border-white/[0.06] hover:border-white/[0.14]",
                                                )}
                                            >
                                                <ChampionIcon
                                                    championKey={champKey()}
                                                    size={34}
                                                    class="rounded shrink-0"
                                                />
                                                <div class="min-w-0 flex-1 space-y-1">
                                                    <div class="flex items-center gap-1 min-w-0">
                                                        <span class="text-xs font-semibold text-zinc-100 truncate">
                                                            {slot.name}
                                                        </span>
                                                        <Show
                                                            when={
                                                                !isOpponent() &&
                                                                slot.isSelf
                                                            }
                                                        >
                                                            <span
                                                                class={cn(
                                                                    "px-1 py-0.5 rounded text-[9px] font-semibold leading-none shrink-0",
                                                                    isSky()
                                                                        ? "bg-sky-400/15 text-sky-300"
                                                                        : "bg-blue-400/15 text-blue-300",
                                                                )}
                                                            >
                                                                YOU
                                                            </span>
                                                        </Show>
                                                    </div>

                                                    {props.renderSlotMeta(
                                                        slot.index,
                                                    )}
                                                </div>
                                            </button>
                                        );
                                    }}
                                </Show>
                            )}
                        </For>
                    </div>

                    <Show when={props.banRowTeam}>
                        {(banTeam) => (
                            <div class="mt-2.5 pt-2.5 border-t border-white/[0.06] px-0.5 pb-1 flex flex-col items-center gap-1.5 shrink-0">
                                <span class="text-[11px] font-medium text-zinc-400 leading-none">
                                    Bans
                                </span>
                                <BanRow
                                    team={banTeam()}
                                    class="justify-center gap-[3px] min-[1440px]:gap-1"
                                />
                            </div>
                        )}
                    </Show>
                </div>
            </div>
        </aside>
    );
};
