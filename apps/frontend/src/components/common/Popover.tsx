import { Popover as PopoverPrimitive } from "@kobalte/core";
import { ComponentProps, splitProps } from "solid-js";
import { cn } from "../../utils/style";

export const Popover = PopoverPrimitive.Root;

export const PopoverTrigger = PopoverPrimitive.Trigger;

type PopoverContentProps = ComponentProps<typeof PopoverPrimitive.Content>;

export function PopoverContent(props: PopoverContentProps) {
    const [local, rest] = splitProps(props, ["class"]);

    return (
        <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
                {...rest}
                class={cn(
                    "z-50 w-[260px] rounded-xl border border-white/[0.11] bg-[#171A23] p-3.5 shadow-2xl outline-hidden animate-leave ui-expanded:animate-enter",
                    local.class,
                )}
            />
        </PopoverPrimitive.Portal>
    );
}
