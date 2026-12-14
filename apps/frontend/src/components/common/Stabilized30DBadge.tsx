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
                "shrink-0 rounded border font-medium tracking-wide leading-none text-amber-300/85 bg-amber-400/10 border-amber-400/20 cursor-default",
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
