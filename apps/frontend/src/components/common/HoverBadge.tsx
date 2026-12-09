import { tooltip } from "../../directives/tooltip";
import { cn } from "../../utils/style";
// eslint-disable-next-line
tooltip;

export const HOVER_ROW_CLASS =
    "bg-amber-500/10! hover:bg-amber-500/15! shadow-[inset_3px_0_0_#fbbf24] border-l-2 border-amber-400";
export const HOVER_ALT_ROW_CLASS =
    "bg-amber-500/5! hover:bg-amber-500/12! shadow-[inset_2px_0_0_rgba(251,191,36,0.6)]";

type Props = {
    label?: string;
    compact?: boolean;
    class?: string;
};

export function HoverBadge(props: Props) {
    return (
        <span
            class={cn(
                "shrink-0 rounded border font-body font-bold uppercase tracking-wider leading-none border-amber-400/75 bg-amber-500/20 text-amber-200",
                props.compact
                    ? "px-1 py-0.5 text-[9px]"
                    : "px-1.5 py-0.5 text-[10px]",
                props.class,
            )}
            // @ts-ignore
            use:tooltip={{
                content: "Hovered by ally (not yet locked)",
            }}
        >
            {props.label ?? "Hover"}
        </span>
    );
}
