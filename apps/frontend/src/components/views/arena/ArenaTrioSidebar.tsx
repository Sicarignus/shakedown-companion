import { Icon } from "solid-heroicons";
import { questionMarkCircle } from "solid-heroicons/solid";
import { xMark } from "solid-heroicons/solid-mini";
import { Component, For, Show, createMemo } from "solid-js";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLolClient } from "../../../contexts/LolClientContext";
import { tooltip } from "../../../directives/tooltip";
import {
    estimateArenaTrioWinrate,
    resolveArenaChampionStats,
} from "../../../utils/arena";
import { cn } from "../../../utils/style";
import { CountUp } from "../../CountUp";
import { ChampionIcon } from "../../icons/ChampionIcon";
// eslint-disable-next-line
tooltip;

type Props = {
    previewChampionKey: string | undefined;
    onSelectAlly: (championKey: string, isSelf: boolean) => void;
    collapsed?: boolean;
    manualMode?: boolean;
    activeSlotIndex?: number;
    onSelectSlot?: (index: number) => void;
    onClearSlot?: (index: number) => void;
};

function wrColorClass(winrate: number) {
    if (winrate >= 0.58) return "text-emerald-400";
    if (winrate >= 0.53) return "text-blue-400";
    if (winrate < 0.48) return "text-rose-400";
    return "text-zinc-200";
}

/**
 * Strict 3-slot Arena Trio sidebar (You + max 2 verified teammates) plus up to 18 Arena bans.
 * NEVER displays opponent/enemy players in ally slots.
 */
export const ArenaTrioSidebar: Component<Props> = (props) => {
    const { dataset, arenaDataset, arenaDataset30Days } = useDataset();
    const { allyTeam, autoSelfChampionKey, arenaBans } = useDraft();
    const { localPlayerSlotIndex } = useLolClient();

    // Hard cap at 3 slots (Arena trio = 3 players total).
    const trioSlots = createMemo(() => {
        const primary = arenaDataset();
        const fallback30 = arenaDataset30Days();
        const srChamps = dataset()?.championData;
        const localIdx = localPlayerSlotIndex();
        const selfKey = autoSelfChampionKey();

        return [0, 1, 2].map((index) => {
            const pick = allyTeam[index];
            const isBravery = Boolean(pick?.isBravery);
            const key = pick?.championKey;
            const isSelf = props.manualMode
                ? false
                : localIdx === index ||
                  (localIdx === -1 &&
                      key !== undefined &&
                      selfKey !== undefined &&
                      selfKey === key);

            if (isBravery) {
                return {
                    index,
                    championKey: undefined as string | undefined,
                    isBravery: true,
                    name: "Bravery",
                    winrate: undefined as number | undefined,
                    firstPlaceRate: undefined as number | undefined,
                    avgPlacement: undefined as number | undefined,
                    used30DayData: false,
                    hovered: Boolean(pick?.hovered),
                    isSelf,
                };
            }

            if (!key || key === "0") {
                return {
                    index,
                    championKey: undefined as string | undefined,
                    isBravery: false,
                    name: undefined as string | undefined,
                    winrate: undefined as number | undefined,
                    firstPlaceRate: undefined as number | undefined,
                    avgPlacement: undefined as number | undefined,
                    used30DayData: false,
                    hovered: false,
                    isSelf: false,
                };
            }
            const resolved = resolveArenaChampionStats(key, primary, fallback30);
            const srChamp = srChamps?.[key];

            return {
                index,
                championKey: key,
                isBravery: false,
                name: resolved?.stats.name ?? srChamp?.name ?? key,
                winrate: resolved?.stats.winrate,
                firstPlaceRate: resolved?.stats.firstPlaceRate,
                avgPlacement: resolved?.stats.avgPlacement,
                used30DayData: resolved?.used30DayData ?? false,
                hovered: Boolean(pick?.hovered),
                isSelf,
            };
        });
    });

    const trioEstimate = createMemo(() =>
        estimateArenaTrioWinrate(
            trioSlots().map((s) => (s.isBravery ? undefined : s.championKey)),
            arenaDataset(),
            arenaDataset30Days(),
        ),
    );

    const resolveBanName = (championKey: string) =>
        arenaDataset()?.championData[championKey]?.name ??
        arenaDataset30Days()?.championData[championKey]?.name ??
        dataset()?.championData[championKey]?.name ??
        championKey;

    return (
        <aside
            aria-hidden={props.collapsed ? true : undefined}
            class={cn(
                "bg-[#101218] h-full relative shrink-0 overflow-hidden transition-[width,opacity,transform] duration-300 ease-out",
                props.collapsed
                    ? "w-0 opacity-0 pointer-events-none border-transparent -translate-x-4"
                    : "w-[184px] min-[1440px]:w-[214px] opacity-100 translate-x-0 border-r border-white/[0.06]",
            )}
        >
            <div class="w-[184px] min-[1440px]:w-[214px] h-full flex flex-col shrink-0 relative">
                {/* Top Arena Violet Accent Line */}
                <div class="h-[2px] w-full shrink-0 bg-violet-500" />

                {/* Hero Trio Top-3 WR Estimate */}
                <div
                    class="relative shrink-0 px-3 py-2.5 border-b border-white/[0.06] flex flex-col items-center justify-center text-center cursor-default"
                    // @ts-ignore
                    use:tooltip={{
                        content: () => {
                            const est = trioEstimate();
                            const bonusPct = est.synergyBonus * 100;
                            const synText =
                                Math.abs(bonusPct) >= 0.05
                                    ? ` (includes ${bonusPct > 0 ? "+" : ""}${bonusPct.toFixed(1)}% pairwise trio synergy)`
                                    : "";
                            return `Estimated Top-3 rate for your Arena trio${synText}.`;
                        },
                    }}
                >
                    <span class="text-xs font-medium leading-none text-violet-300">
                        Your Trio
                    </span>
                    <CountUp
                        value={
                            trioEstimate().validChampions > 0
                                ? trioEstimate().estimatedWinrate
                                : 0.5
                        }
                        formatFn={(val) => `${(val * 100).toFixed(1)}%`}
                        class={cn(
                            "text-[26px] font-semibold tabular-nums leading-tight mt-0.5 transition-colors duration-500",
                            trioEstimate().validChampions > 0
                                ? wrColorClass(trioEstimate().estimatedWinrate)
                                : "text-zinc-400",
                        )}
                    />
                    <span class="text-[11px] text-zinc-400 leading-none mt-0.5">
                        Est. Top-3 WR
                        <Show when={trioEstimate().validChampions > 0}>
                            {" · "}#{trioEstimate().avgPlacement.toFixed(1)}
                        </Show>
                    </span>
                </div>

                {/* Strictly 3 Trio Slots + Multi-Row 18-Ban Grid */}
                <div class="flex-1 min-h-0 overflow-y-auto px-2.5 py-2.5 flex flex-col">
                    <div class="flex flex-col gap-2">
                        <For each={trioSlots()}>
                            {(slot) => (
                                <Show
                                    when={!slot.isBravery}
                                    fallback={
                                        <div
                                            class={cn(
                                                "w-full rounded-lg border px-2.5 py-2 flex items-center gap-2.5 text-left min-w-0",
                                                slot.hovered
                                                    ? "bg-[#14111D] border-dashed border-violet-400/35"
                                                    : slot.isSelf
                                                      ? "bg-[#181322] border-violet-400/35"
                                                      : "bg-[#0C0E14] border-white/[0.08]",
                                            )}
                                            // @ts-ignore
                                            use:tooltip={{
                                                content:
                                                    "Bravery — random champion revealed when the match loads.",
                                            }}
                                        >
                                            <div class="w-[34px] h-[34px] rounded bg-[#1E152B] border border-violet-400/30 flex items-center justify-center shrink-0">
                                                <Icon
                                                    path={questionMarkCircle}
                                                    class="w-5 h-5 text-violet-300"
                                                />
                                            </div>
                                            <div class="min-w-0 flex-1 space-y-1">
                                                <div class="flex items-center gap-1 min-w-0">
                                                    <span class="text-xs font-semibold text-zinc-100 truncate">
                                                        Bravery
                                                    </span>
                                                    <Show when={slot.isSelf}>
                                                        <span class="px-1 py-0.5 rounded bg-violet-400/15 text-violet-300 text-[9px] font-semibold leading-none shrink-0">
                                                            YOU
                                                        </span>
                                                    </Show>
                                                </div>
                                                <div class="flex items-center gap-1.5 text-[10px] leading-none">
                                                    <span
                                                        class={
                                                            slot.hovered
                                                                ? "text-zinc-400"
                                                                : "text-violet-300/85"
                                                        }
                                                    >
                                                        {slot.hovered
                                                            ? "Hovering"
                                                            : "Locked"}
                                                    </span>
                                                    <span class="text-zinc-600">
                                                        · Random
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    }
                                >
                                    <Show
                                        when={slot.championKey}
                                        fallback={
                                            <Show
                                                when={props.manualMode}
                                                fallback={
                                                    <div class="h-[58px] rounded-lg bg-[#0C0E14] border border-dashed border-white/[0.06] px-2.5 flex items-center text-xs text-zinc-600">
                                                        Trio slot{" "}
                                                        {slot.index + 1}
                                                    </div>
                                                }
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        props.onSelectSlot?.(
                                                            slot.index,
                                                        )
                                                    }
                                                    class={cn(
                                                        "w-full h-[58px] rounded-lg border border-dashed px-2.5 flex items-center text-xs transition-colors cursor-pointer",
                                                        props.activeSlotIndex ===
                                                            slot.index
                                                            ? "bg-[#161221] border-violet-400/50 text-zinc-200"
                                                            : "bg-[#0C0E14] border-white/[0.08] hover:border-white/[0.16] text-zinc-500 hover:text-zinc-300",
                                                    )}
                                                >
                                                    <span>
                                                        Pick {slot.index + 1}
                                                    </span>
                                                </button>
                                            </Show>
                                        }
                                    >
                                        {(champKey) => {
                                            const isActive = () =>
                                                props.manualMode
                                                    ? props.activeSlotIndex ===
                                                      slot.index
                                                    : props.previewChampionKey !==
                                                        undefined
                                                      ? props.previewChampionKey ===
                                                        champKey()
                                                      : Boolean(slot.isSelf);
                                            return (
                                                <div class="relative group">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            props.manualMode
                                                                ? props.onSelectSlot?.(
                                                                      slot.index,
                                                                  )
                                                                : props.onSelectAlly(
                                                                      champKey(),
                                                                      Boolean(
                                                                          slot.isSelf,
                                                                      ),
                                                                  )
                                                        }
                                                        class={cn(
                                                            "w-full rounded-lg border px-2.5 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer min-w-0",
                                                            props.manualMode &&
                                                                "pr-7",
                                                            slot.hovered
                                                                ? isActive()
                                                                    ? "bg-[#1A1426] border-dashed border-violet-400/50"
                                                                    : slot.isSelf
                                                                      ? "bg-[#14111D] hover:bg-[#1C1628] border-dashed border-violet-400/35"
                                                                      : "bg-[#0C0E14] hover:bg-[#171A23] border-dashed border-white/[0.14]"
                                                                : isActive()
                                                                  ? "bg-[#1E152B] border-violet-400/50"
                                                                  : slot.isSelf
                                                                    ? "bg-[#181322] hover:bg-[#211830] border-violet-400/30"
                                                                    : "bg-[#0C0E14] hover:bg-[#171A23] border-white/[0.06] hover:border-white/[0.14]",
                                                        )}
                                                    >
                                                        <ChampionIcon
                                                            championKey={champKey()}
                                                            size={34}
                                                            class={cn(
                                                                "rounded shrink-0",
                                                                slot.hovered &&
                                                                    "opacity-80",
                                                            )}
                                                        />
                                                        <div class="min-w-0 flex-1 space-y-1">
                                                            <div class="flex items-center gap-1 min-w-0">
                                                                <span
                                                                    class={cn(
                                                                        "text-xs font-semibold truncate",
                                                                        slot.hovered
                                                                            ? "text-zinc-200"
                                                                            : "text-zinc-100",
                                                                    )}
                                                                >
                                                                    {slot.name}
                                                                </span>
                                                                <Show
                                                                    when={
                                                                        slot.isSelf
                                                                    }
                                                                >
                                                                    <span class="px-1 py-0.5 rounded bg-violet-400/15 text-violet-300 text-[9px] font-semibold leading-none shrink-0">
                                                                        YOU
                                                                    </span>
                                                                </Show>
                                                            </div>
                                                            <div class="flex items-center gap-1.5 text-[10px] tabular-nums min-w-0 flex-wrap">
                                                                <Show
                                                                    when={
                                                                        slot.winrate !==
                                                                        undefined
                                                                    }
                                                                >
                                                                    <span
                                                                        class={cn(
                                                                            "font-semibold leading-none",
                                                                            wrColorClass(
                                                                                slot.winrate!,
                                                                            ),
                                                                        )}
                                                                    >
                                                                        {(
                                                                            slot.winrate! *
                                                                            100
                                                                        ).toFixed(
                                                                            1,
                                                                        )}
                                                                        %
                                                                    </span>
                                                                </Show>
                                                                <Show
                                                                    when={
                                                                        slot.avgPlacement !==
                                                                        undefined
                                                                    }
                                                                >
                                                                    <span class="text-zinc-400 leading-none">
                                                                        #
                                                                        {slot.avgPlacement!.toFixed(
                                                                            2,
                                                                        )}
                                                                    </span>
                                                                </Show>
                                                                <Show
                                                                    when={
                                                                        slot.hovered
                                                                    }
                                                                >
                                                                    <span class="text-zinc-400 leading-none">
                                                                        Hovering
                                                                    </span>
                                                                </Show>
                                                                <Show
                                                                    when={
                                                                        slot.used30DayData
                                                                    }
                                                                >
                                                                    <span class="text-amber-300/80 leading-none">
                                                                        30D
                                                                    </span>
                                                                </Show>
                                                            </div>
                                                        </div>
                                                    </button>
                                                    <Show
                                                        when={
                                                            props.manualMode &&
                                                            props.onClearSlot
                                                        }
                                                    >
                                                        <button
                                                            type="button"
                                                            aria-label={`Remove ${slot.name ?? "champion"}`}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                props.onClearSlot?.(
                                                                    slot.index,
                                                                );
                                                            }}
                                                            class="absolute top-1.5 right-1.5 w-5 h-5 rounded flex items-center justify-center text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.08] opacity-60 group-hover:opacity-100 transition cursor-pointer"
                                                        >
                                                            <Icon
                                                                path={xMark}
                                                                class="w-3.5 h-3.5"
                                                            />
                                                        </button>
                                                    </Show>
                                                </div>
                                            );
                                        }}
                                    </Show>
                                </Show>
                            )}
                        </For>
                    </div>

                    {/* Up to 18 Arena Bans (deduplicated multi-row wrap grid) */}
                    <div class="mt-3 pt-2.5 border-t border-white/[0.06] px-0.5 pb-1 flex flex-col gap-2 shrink-0">
                        <div class="flex items-center justify-between px-0.5">
                            <span class="text-[11px] font-medium text-zinc-400 leading-none">
                                Bans
                                <Show when={arenaBans().length > 0}>
                                    <span class="text-zinc-500 tabular-nums">
                                        {" "}
                                        ({arenaBans().length})
                                    </span>
                                </Show>
                            </span>
                        </div>
                        <Show
                            when={arenaBans().length > 0}
                            fallback={
                                <div class="rounded-lg bg-[#0C0E14] border border-dashed border-white/[0.06] px-2 py-2 text-[10px] text-zinc-600 text-center">
                                    No bans yet
                                </div>
                            }
                        >
                            <div class="flex flex-wrap gap-1 justify-start">
                                <For each={arenaBans()}>
                                    {(banKey) => (
                                        <div
                                            class="relative rounded overflow-hidden border border-rose-400/25 bg-[#0C0E14] shrink-0"
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () =>
                                                    `${resolveBanName(banKey)} (Banned)`,
                                            }}
                                        >
                                            <ChampionIcon
                                                championKey={banKey}
                                                size={24}
                                                class="grayscale opacity-70"
                                            />
                                        </div>
                                    )}
                                </For>
                            </div>
                        </Show>
                    </div>
                </div>
            </div>
        </aside>
    );
};
