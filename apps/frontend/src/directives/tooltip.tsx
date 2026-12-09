import { Accessor, onCleanup, onMount } from "solid-js";
import { HelpPopoverParams, useTooltip } from "../contexts/TooltipContext";

const DEFAULT_TOOLTIP_DELAY_MS = 300;

export function tooltip(
    el: HTMLElement,
    accessor: Accessor<HelpPopoverParams>,
) {
    const { showPopover, hidePopover } = useTooltip();

    let timeout: ReturnType<typeof setTimeout> | undefined;

    const cancelAndHide = () => {
        if (timeout !== undefined) {
            clearTimeout(timeout);
            timeout = undefined;
        }
        hidePopover(el);
    };

    const onHover = () => {
        if (timeout !== undefined) {
            clearTimeout(timeout);
        }

        const rawDelay = el.dataset.tooltipDelay;
        const parsedDelay =
            rawDelay !== undefined ? Number(rawDelay) : undefined;
        const delayMs =
            parsedDelay !== undefined && Number.isFinite(parsedDelay)
                ? parsedDelay
                : DEFAULT_TOOLTIP_DELAY_MS;

        // Defer accessor() evaluation until TooltipBubble mounts inside an
        // owned SolidJS reactive scope so hovering never leaks rootless effects.
        timeout = setTimeout(() => {
            timeout = undefined;
            if (!el.isConnected) return;
            showPopover({
                target: el,
                getParams: accessor,
            });
        }, delayMs);
    };

    onMount(() => {
        el.addEventListener("mouseenter", onHover);
        el.addEventListener("mouseleave", cancelAndHide);
        el.addEventListener("pointerdown", cancelAndHide);
        el.addEventListener("click", cancelAndHide);
    });

    onCleanup(() => {
        el.removeEventListener("mouseenter", onHover);
        el.removeEventListener("mouseleave", cancelAndHide);
        el.removeEventListener("pointerdown", cancelAndHide);
        el.removeEventListener("click", cancelAndHide);
        cancelAndHide();
    });
}
