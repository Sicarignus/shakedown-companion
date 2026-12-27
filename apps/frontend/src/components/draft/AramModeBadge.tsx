import { Component, For, Show } from "solid-js";
import { useGameMode } from "../../contexts/GameModeContext";
import { tooltip } from "../../directives/tooltip";
import type { ManualGameMode } from "../../types/Aram";
import { formatUnsupportedModeLabel } from "../../utils/gameMode";
import { cn } from "../../utils/style";
// eslint-disable-next-line
tooltip;

const MODE_OPTIONS: ReadonlyArray<{
    value: ManualGameMode;
    label: string;
    activeClass: string;
    dotClass: string;
}> = [
    {
        value: "sr",
        label: "SR",
        activeClass: "bg-[#1F2430] text-zinc-100 shadow-xs",
        dotClass: "bg-blue-400",
    },
    {
        value: "aram",
        label: "ARAM",
        activeClass: "bg-[#142033] text-sky-200 ring-1 ring-inset ring-sky-400/35",
        dotClass: "bg-sky-400",
    },
    {
        value: "arena",
        label: "ARENA",
        activeClass:
            "bg-[#1E152B] text-violet-200 ring-1 ring-inset ring-violet-400/35",
        dotClass: "bg-violet-400",
    },
];

export const AramModeBadge: Component = () => {
    const {
        effectiveMode,
        detectedMode,
        isModeLocked,
        modeDetails,
        selectManualMode,
    } = useGameMode();

    const isUnsupported = () => effectiveMode() === "unsupported";
    const locked = () => isModeLocked();

    const tooltipContent = () => {
        const detected = detectedMode();
        if (detected === "arena") {
            return "Arena detected — mode locked during active match";
        }
        if (detected === "aram") {
            return "Classic ARAM detected — mode locked during active match";
        }
        if (detected === "sr") {
            return "Summoner's Rift detected — mode locked during active match";
        }
        if (detected === "unsupported") {
            const label = formatUnsupportedModeLabel(modeDetails());
            return label
                ? `Gamemode not supported (${label}) — locked during active match`
                : "Unsupported gamemode active — mode locked during match";
        }
        return "Switch between Summoner's Rift, Classic ARAM, and Arena";
    };

    return (
        <Show
            when={!isUnsupported()}
            fallback={
                <span
                    class="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs font-medium whitespace-nowrap leading-none bg-[#171A23] border-amber-400/30 text-amber-200 cursor-not-allowed"
                    // @ts-ignore
                    use:tooltip={{
                        content: tooltipContent,
                        placement: "bottom",
                    }}
                >
                    <span class="w-[7px] h-[7px] rounded-full bg-amber-400 shrink-0" />
                    <span>Other</span>
                </span>
            }
        >
            <div
                role="group"
                aria-label="Game mode switcher"
                class={cn(
                    "inline-flex items-center h-7 p-0.5 rounded-md bg-[#101218] border border-white/[0.08] gap-0.5",
                    locked() && "opacity-90",
                )}
                // @ts-ignore
                use:tooltip={{
                    content: tooltipContent,
                    placement: "bottom",
                }}
            >
                <For each={MODE_OPTIONS}>
                    {(opt) => {
                        const isActive = () => effectiveMode() === opt.value;
                        return (
                            <button
                                type="button"
                                aria-pressed={isActive()}
                                aria-disabled={locked()}
                                class={cn(
                                    "inline-flex items-center gap-1 h-[22px] px-2 rounded-[4px] text-[11px] font-medium whitespace-nowrap leading-none transition-colors",
                                    isActive()
                                        ? opt.activeClass
                                        : "text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.04]",
                                    locked()
                                        ? "cursor-not-allowed"
                                        : "cursor-pointer",
                                    !isActive() && locked() && "opacity-55 hover:text-zinc-500 hover:bg-transparent",
                                )}
                                onClick={() => {
                                    if (locked()) return;
                                    selectManualMode(opt.value);
                                }}
                            >
                                <Show when={isActive()}>
                                    <span
                                        class={cn(
                                            "w-[6px] h-[6px] rounded-full shrink-0",
                                            opt.dotClass,
                                        )}
                                    />
                                </Show>
                                <span>{opt.label}</span>
                            </button>
                        );
                    }}
                </For>
            </div>
        </Show>
    );
};
