import { tooltip } from "../../directives/tooltip";
import { cn } from "../../utils/style";
import {
    LowPatchSampleStabilizeInfo,
    formatStabilize30DTooltip,
} from "../../utils/stabilize";
// eslint-disable-next-line
tooltip;

type Props = {
    info: LowPatchSampleStabilizeInfo;
    compact?: boolean;
    class?: string;
};

export function Stabilized30DBadge(props: Props) {
    return (
        <span
            class={cn(
                "shrink-0 rounded border font-body font-bold uppercase tracking-wider leading-none border-amber-400/50 bg-amber-500/20 text-amber-200 cursor-default",
                props.compact
                    ? "px-1 py-0.5 text-[9px]"
                    : "px-1.5 py-0.5 text-[10px]",
                props.class,
            )}
            // @ts-ignore
            use:tooltip={{
                content: () => formatStabilize30DTooltip(props.info),
            }}
        >
            30D
        </span>
    );
}
