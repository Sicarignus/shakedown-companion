import { For, JSX, mergeProps, splitProps } from "solid-js";
import { cn } from "../../utils/style";

export type ButtonGroupOption<T> = {
    label: JSX.Element;
    value: T;
};

type Props<T> = {
    options: readonly ButtonGroupOption<T>[];
    selected: T;
    onChange: (value: T) => void;
    size?: "sm" | "md";
};

export function ButtonGroup<T>(
    _props: Props<T> & Omit<JSX.HTMLAttributes<HTMLDivElement>, "onChange">,
) {
    const mergedProps = mergeProps({ size: "md" as const }, _props);
    const [props, externalProps] = splitProps(mergedProps, [
        "options",
        "selected",
        "onChange",
        "size",
        "class",
    ]);

    return (
        <div
            {...externalProps}
            class={cn(
                "inline-flex items-center gap-0.5 rounded-lg bg-[#0D0F14] p-1 border border-white/[0.06]",
                props.class,
            )}
        >
            <For each={props.options}>
                {(option) => {
                    const isSelected = () => props.selected === option.value;
                    return (
                        <button
                            type="button"
                            class={cn(
                                "inline-flex items-center justify-center rounded-md px-3 text-xs font-medium leading-4 transition-colors duration-150",
                                props.size === "sm" ? "py-1.5" : "py-2",
                                isSelected()
                                    ? "bg-[#1F2430] text-zinc-100 shadow-xs"
                                    : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]",
                            )}
                            onClick={() => props.onChange(option.value)}
                        >
                            {option.label}
                        </button>
                    );
                }}
            </For>
        </div>
    );
}
