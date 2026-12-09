import { Placement } from "@popperjs/core";
import { Icon } from "solid-heroicons";
import { questionMarkCircle } from "solid-heroicons/solid-mini";
import { JSX } from "solid-js";
import { tooltip } from "../../directives/tooltip";
import { cn } from "../../utils/style";
// eslint-disable-next-line
tooltip;

type Props = {
    content: JSX.Element;
    placement?: Placement;
    class?: string;
};

export function InfoTooltip(props: Props) {
    return (
        <span
            class={cn(
                "inline-flex items-center text-neutral-400 hover:text-neutral-200 transition-colors cursor-help",
                props.class,
            )}
            data-tooltip-delay="100"
            onClick={(e) => e.stopPropagation()}
            // @ts-ignore
            use:tooltip={{
                content: () => props.content,
                placement: props.placement ?? "top",
            }}
        >
            <Icon
                path={questionMarkCircle}
                class="w-4 h-4 pointer-events-none"
            />
        </span>
    );
}
