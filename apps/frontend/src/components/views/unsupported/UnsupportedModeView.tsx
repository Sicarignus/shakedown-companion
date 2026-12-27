import { Component, Show } from "solid-js";
import { useGameMode } from "../../../contexts/GameModeContext";
import { formatUnsupportedDebugBadge } from "../../../utils/gameMode";

export const UnsupportedModeView: Component = () => {
    const { modeDetails } = useGameMode();
    const detectedLabel = () => formatUnsupportedDebugBadge(modeDetails());

    return (
        <div class="flex-1 min-h-full flex items-center justify-center p-6">
            <div class="bg-[#101218] border border-white/[0.06] rounded-xl px-8 py-9 max-w-md w-full text-center shadow-2xl">
                <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#171A23] border border-amber-400/25 text-xs font-medium text-amber-300 mb-4">
                    <span class="w-[7px] h-[7px] rounded-full bg-amber-400 shrink-0" />
                    <span>{detectedLabel() ?? "Other Queue"}</span>
                </div>

                <h2 class="text-lg font-semibold text-zinc-100 tracking-tight">
                    Gamemode not supported
                </h2>

                <p class="text-sm text-zinc-400 mt-2 leading-relaxed">
                    Shakedown currently supports{" "}
                    <span class="text-zinc-200 font-medium">
                        Summoner&apos;s Rift
                    </span>
                    ,{" "}
                    <span class="text-zinc-200 font-medium">Classic ARAM</span>,
                    and{" "}
                    <span class="text-zinc-200 font-medium">Arena</span>. Draft
                    sync, live tracking, and match history saving stay paused in
                    other queues.
                </p>

                <Show when={modeDetails().source === "live"}>
                    <p class="text-xs text-zinc-500 mt-4">
                        Detected via Live Client API
                    </p>
                </Show>
            </div>
        </div>
    );
};
