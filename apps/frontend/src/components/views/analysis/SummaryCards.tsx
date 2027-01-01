import { Icon } from "solid-heroicons";
import { Show } from "solid-js";
import { JSX } from "solid-js/jsx-runtime";
import { Team } from "@shakedown/core/src/models/Team";
import { tooltip } from "../../../directives/tooltip";
import { cn } from "../../../utils/style";
import { RatingText } from "../../common/RatingText";
// eslint-disable-next-line
tooltip;

export const SummaryCard = (
    props: {
        team?: Team;
        title: string;
        icon: {
            path: JSX.Element;
            outline: boolean;
            mini: boolean;
        };
        rating?: number;
        number?: number;
        href?: string;
        tooltip: JSX.Element | (() => JSX.Element);
    } & JSX.HTMLAttributes<HTMLDivElement>,
) => {
    const colorClasses = () => {
        if (!props.team) return "bg-[#101010]";

        return props.team === "ally" ? "bg-[#3c82f6]" : "bg-opponent";
    };

    return (
        <a
            {...props}
            class={cn(
                "px-4 py-5 flex gap-4 items-center text-left",
                props.class,
            )}
            // @ts-ignore
            use:tooltip={{
                content: () =>
                    typeof props.tooltip === "function"
                        ? props.tooltip()
                        : props.tooltip,
            }}
        >
            <div
                class={`rounded-full h-10 w-10 flex items-center justify-center ${colorClasses()}`}
            >
                <Icon path={props.icon} class="w-5 h-5" />
            </div>
            <div>
                <div class="text-xs font-medium text-zinc-400">
                    {props.title}
                </div>
                <div class="flex items-baseline justify-between md:block lg:flex mt-0.5">
                    <div class="flex items-baseline text-xl font-semibold tabular-nums">
                        <Show
                            when={props.rating !== undefined}
                            fallback={props.number}
                        >
                            <RatingText rating={props.rating!} />
                        </Show>
                    </div>
                </div>
            </div>
        </a>
    );
};
