import { Component } from "solid-js";
import { useGameMode } from "../../contexts/GameModeContext";
import { tooltip } from "../../directives/tooltip";
import { formatUnsupportedModeLabel } from "../../utils/gameMode";
import { cn } from "../../utils/style";
// eslint-disable-next-line
tooltip;

const BADGE_BASE_CLASS =
    "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs font-medium whitespace-nowrap leading-none transition-colors";

export const AramModeBadge: Component = () => {
    const {
        effectiveMode,
        detectedMode,
        isModeLocked,
        modeDetails,
        toggleManualMode,
    } = useGameMode();

    const isAramActive = () => effectiveMode() === "aram";
    const isUnsupported = () => effectiveMode() === "unsupported";
    const locked = () => isModeLocked();

    const tooltipContent = () => {
        const detected = detectedMode();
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
        return isAramActive()
            ? "Classic ARAM active — click to switch back to Summoner's Rift"
            : "Switch to Classic ARAM mode";
    };

    const dotClass = () => {
        if (isAramActive()) return "bg-sky-400";
        if (isUnsupported()) return "bg-amber-400";
        return "bg-zinc-600";
    };

    return (
        <button
            type="button"
            aria-pressed={isAramActive()}
            aria-disabled={locked()}
            class={cn(
                BADGE_BASE_CLASS,
                isAramActive()
                    ? locked()
                        ? "bg-[#142033] border-sky-400/35 text-sky-200 opacity-90 cursor-not-allowed"
                        : "bg-[#142033] hover:bg-[#192840] border-sky-400/40 hover:border-sky-400/60 text-sky-200 cursor-pointer"
                    : locked()
                      ? "bg-[#171A23] border-white/[0.08] text-zinc-500 opacity-75 cursor-not-allowed"
                      : "bg-[#171A23] hover:bg-[#1F2430] border-white/[0.08] hover:border-white/[0.14] text-zinc-400 hover:text-zinc-200 cursor-pointer",
            )}
            onClick={() => {
                if (locked()) return;
                toggleManualMode();
            }}
            // @ts-ignore
            use:tooltip={{
                content: tooltipContent,
                placement: "bottom",
            }}
        >
            <span class={cn("w-[7px] h-[7px] rounded-full shrink-0", dotClass())} />
            <span>ARAM</span>
        </button>
    );
};
