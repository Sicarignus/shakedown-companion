import { For } from "solid-js";
import { cn } from "../../utils/style";

type Props<T> = {
    tabs: readonly {
        value: T;
        label: string;
    }[];
    selected: T;
    onChange: (tab: T) => void;
    class?: string;
    equals?: (a: T, b: T) => boolean;
};

export const ViewTabs = <T,>(props: Props<T>) => {
    return (
        <div
            role="tablist"
            class={cn(
                "bg-[#101218] p-1 rounded-lg border border-white/[0.06] inline-flex items-center gap-0.5",
                props.class,
            )}
        >
            <For each={props.tabs}>
                {(tab) => {
                    const isActive = () =>
                        props.equals
                            ? props.equals(tab.value, props.selected)
                            : tab.value === props.selected;
                    return (
                        <button
                            type="button"
                            role="tab"
                            aria-selected={isActive()}
                            class={cn(
                                "px-3 py-1 rounded-md text-xs font-medium leading-none transition-colors whitespace-nowrap",
                                isActive()
                                    ? "bg-[#1F2430] text-gray-100 shadow-xs"
                                    : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]",
                            )}
                            onClick={() => props.onChange(tab.value)}
                        >
                            {tab.label}
                        </button>
                    );
                }}
            </For>
        </div>
    );
};
