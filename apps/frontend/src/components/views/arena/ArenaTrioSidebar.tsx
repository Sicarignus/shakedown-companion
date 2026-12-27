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
import { BanRow } from "../../draft/BanRow";
import { ChampionIcon } from "../../icons/ChampionIcon";
// eslint-disable-next-line
tooltip;

type Props = {
    previewChampionKey: string | undefined;
    onSelectAlly: (championKey: string, isSelf: boolean) => void;
    collapsed?: boolean;
};

function wrColorClass(winrate: number) {
    if (winrate >= 0.58) return "text-emerald-400";
    if (winrate >= 0.53) return "text-blue-400";
    if (winrate < 0.48) return "text-rose-400";
    return "text-zinc-200";
}

/**
 * Strict 3-slot Arena Trio sidebar (You + max 2 verified teammates).
 * NEVER displays opponent/enemy players in ally slots.
 */
export const ArenaTrioSidebar: Component<Props> = (props) => {
    const { dataset, arenaDataset, arenaDataset30Days } = useDataset();
    const { allyTeam, autoSelfChampionKey, allBans } = useDraft();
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
            const key = pick?.championKey;
            if (!key || key === "0") {
                return { index, championKey: undefined as string | undefined };
            }
            const resolved = resolveArenaChampionStats(key, primary, fallback30);
            const srChamp = srChamps?.[key];
            const isSelf =
                localIdx === index ||
                (localIdx === -1 && selfKey !== undefined && selfKey === key);

            return {
                index,
                championKey: key,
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
            trioSlots().map((s) => s.championKey),
            arenaDataset(),
            arenaDataset30Days(),
        ),
    );

    const hasBans = () => allBans().size > 0;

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

                {/* Strictly 3 Trio Slots + Compact Bans */}
                <div class="flex-1 min-h-0 overflow-y-auto px-2.5 py-2.5 flex flex-col">
                    <div class="flex flex-col gap-2">
                        <For each={trioSlots()}>
                            {(slot) => (
                                <Show
                                    when={slot.championKey}
                                    fallback={
                                        <div class="h-[58px] rounded-lg bg-[#0C0E14] border border-dashed border-white/[0.06] px-2.5 flex items-center text-xs text-zinc-600">
                                            Trio slot {slot.index + 1}
                                        </div>
                                    }
                                >
                                    {(champKey) => {
                                        const isActive = () =>
                                            props.previewChampionKey !==
                                            undefined
                                                ? props.previewChampionKey ===
                                                  champKey()
                                                : Boolean(slot.isSelf);
                                        return (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    props.onSelectAlly(
                                                        champKey(),
                                                        Boolean(slot.isSelf),
                                                    )
                                                }
                                                class={cn(
                                                    "w-full rounded-lg border px-2.5 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer min-w-0",
                                                    isActive()
                                                        ? "bg-[#1E152B] border-violet-400/50"
                                                        : slot.isSelf
                                                          ? "bg-[#181322] hover:bg-[#211830] border-violet-400/30"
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
                                                        <Show when={slot.isSelf}>
                                                            <span class="px-1 py-0.5 rounded bg-violet-400/15 text-violet-300 text-[9px] font-semibold leading-none shrink-0">
                                                                YOU
                                                            </span>
                                                        </Show>
                                                    </div>
                                                    <div class="flex items-center gap-1.5 text-[10px] tabular-nums min-w-0">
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
                                                                ).toFixed(1)}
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
                                                            <span class="text-zinc-500 leading-none">
                                                                Hover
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
                                        );
                                    }}
                                </Show>
                            )}
                        </For>
                    </div>

                    <div class="mt-3 pt-2.5 border-t border-white/[0.06] px-0.5 pb-1 flex flex-col items-center gap-1.5 shrink-0">
                        <span class="text-[11px] font-medium text-zinc-400 leading-none">
                            Bans
                        </span>
                        <BanRow
                            team="ally"
                            class="justify-center gap-[3px] min-[1440px]:gap-1"
                        />
                        <Show when={hasBans()}>
                            <span class="text-[10px] text-zinc-500 tabular-nums">
                                {allBans().size} banned
                            </span>
                        </Show>
                    </div>
                </div>
            </div>
        </aside>
    );
};
