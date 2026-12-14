import { ContextMenu as ContextMenuPrimitive } from "@kobalte/core";
import { ComponentProps } from "solid-js";

import { cn } from "../../utils/style";

export function ContextMenu(
    props: ComponentProps<typeof ContextMenuPrimitive.Root>,
) {
    return <ContextMenuPrimitive.Root modal={false} {...props} />;
}

export const ContextMenuTrigger = ContextMenuPrimitive.Trigger;

export function ContextMenuContent(
    props: ComponentProps<typeof ContextMenuPrimitive.Content>,
) {
    return (
        <ContextMenuPrimitive.Portal>
            <ContextMenuPrimitive.Content
                {...props}
                class={cn(
                    "z-50 min-w-44 overflow-hidden rounded-xl border border-white/[0.11] bg-[#171A23] p-1 shadow-2xl animate-leave ui-expanded:animate-enter",
                    props.class,
                )}
            >
                {props.children}
            </ContextMenuPrimitive.Content>
        </ContextMenuPrimitive.Portal>
    );
}
