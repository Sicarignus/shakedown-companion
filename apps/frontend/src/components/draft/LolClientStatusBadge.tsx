import { Component, Show, createMemo } from "solid-js";
import { useLolClient } from "../../contexts/LolClientContext";
import { useUser } from "../../contexts/UserContext";
import { tooltip } from "../../directives/tooltip";
import { useMedia } from "../../hooks/useMedia";
import { getClientStatusDisplay } from "../../utils/clientStatus";
import { cn } from "../../utils/style";
// eslint-disable-next-line
tooltip;

const CHIP_BASE_CLASS =
    "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs font-medium whitespace-nowrap leading-none transition-colors duration-150";

export const LolClientStatusBadge: Component = () => {
    const { isDesktop } = useMedia();
    const { config, setConfig } = useUser();
    const { clientState, clientError } = useLolClient();

    const status = createMemo(() =>
        getClientStatusDisplay({
            clientState: clientState(),
            disabled: config.disableLeagueClientIntegration,
            clientError: clientError(),
        }),
    );

    const toggleIntegration = () => {
        setConfig({
            disableLeagueClientIntegration:
                !config.disableLeagueClientIntegration,
        });
    };

    return (
        <Show
            when={isDesktop}
            fallback={
                <span
                    class={cn(
                        CHIP_BASE_CLASS,
                        "hidden md:inline-flex bg-[#171A23] border-white/[0.08] text-zinc-400",
                    )}
                    // @ts-ignore
                    use:tooltip={{
                        content: () =>
                            "Desktop app required for live League Client sync",
                        placement: "bottom",
                    }}
                >
                    <span class="w-[7px] h-[7px] rounded-full bg-zinc-500 shrink-0" />
                    <span>Web Mode</span>
                </span>
            }
        >
            <button
                type="button"
                aria-pressed={status().isDisabled}
                aria-label={status().tooltipText}
                onClick={toggleIntegration}
                class={cn(
                    CHIP_BASE_CLASS,
                    "cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25",
                    status().buttonClass,
                )}
                // @ts-ignore
                use:tooltip={{
                    content: () => status().tooltipText,
                    placement: "bottom",
                }}
            >
                <span
                    class={cn(
                        "w-[7px] h-[7px] rounded-full shrink-0 transition-colors",
                        status().dotClass,
                    )}
                />
                <span>{status().label}</span>
            </button>
        </Show>
    );
};
