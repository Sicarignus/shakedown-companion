import { Component, ComponentProps } from "solid-js";
import { JSX } from "solid-js/jsx-runtime";
import { Dynamic } from "solid-js/web";
import { cn } from "../../utils/style";

type BadgeElement = "a" | "button" | "div" | "span";
type Props<T extends BadgeElement = BadgeElement> = {
    children: JSX.Element;
    theme: "primary" | "secondary";
    as?: T;
} & ComponentProps<T>;

export const Badge: Component<Props> = (props) => {
    const themeClass = () =>
        ({
            secondary:
                "bg-[#171A23] border border-white/[0.08] text-zinc-300 font-medium",
            primary:
                "bg-[#171A23] border border-white/[0.08] text-zinc-200 font-medium",
        })[props.theme];

    return (
        <Dynamic
            {...props}
            component={props.as ?? "span"}
            class={cn(
                "inline-flex justify-center items-center rounded-md px-2.5 py-1 text-xs",
                themeClass(),
                props.class,
            )}
        >
            {props.children}
        </Dynamic>
    );
};
