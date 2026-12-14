import { DropdownMenu as DropdownMenuPrimitive } from "@kobalte/core";

import { cn } from "../../utils/style";
import { ComponentProps } from "solid-js";
import { Icon } from "solid-heroicons";
import { chevronRight } from "solid-heroicons/solid";
import { check, checkCircle } from "solid-heroicons/solid-mini";

export function DropdownMenu(
    props: ComponentProps<typeof DropdownMenuPrimitive.Root>,
) {
    return <DropdownMenuPrimitive.Root modal={false} {...props} />;
}

export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

export const DropdownMenuGroup = DropdownMenuPrimitive.Group;

export const DropdownMenuPortal = DropdownMenuPrimitive.Portal;

export const DropdownMenuSub = DropdownMenuPrimitive.Sub;

export const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

export function DropdownMenuSubTrigger(
    props: ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & {
        inset?: boolean;
    },
) {
    return (
        <DropdownMenuPrimitive.SubTrigger
            {...props}
            class={cn(
                "relative flex select-none items-center rounded-md mx-1 px-2.5 py-1.5 text-[13px] font-medium text-gray-200 outline-hidden hover:bg-[#1F2430] transition-colors ui-disabled:pointer-events-none ui-disabled:opacity-45",
                {
                    "pl-8": props.inset,
                },
                props.class,
            )}
        >
            {props.children}
            <Icon
                path={chevronRight}
                class="ml-auto h-4 w-4 -mr-[2px]"
                stroke-width={2}
                stroke="currentColor"
            />
        </DropdownMenuPrimitive.SubTrigger>
    );
}

export function DropdownMenuSubContent(
    props: ComponentProps<typeof DropdownMenuPrimitive.SubContent>,
) {
    return (
        <DropdownMenuPrimitive.Portal>
            <DropdownMenuPrimitive.SubContent
                {...props}
                class={cn(
                    "z-50 min-w-44 overflow-hidden rounded-xl border border-white/[0.11] bg-[#171A23] p-1 shadow-2xl animate-leave ui-expanded:animate-enter",
                    props.class,
                )}
            >
                {props.children}
            </DropdownMenuPrimitive.SubContent>
        </DropdownMenuPrimitive.Portal>
    );
}

export function DropdownMenuContent(
    props: ComponentProps<typeof DropdownMenuPrimitive.Content>,
) {
    return (
        <DropdownMenuPrimitive.Portal>
            <DropdownMenuPrimitive.Content
                {...props}
                class={cn(
                    "z-50 min-w-44 overflow-hidden rounded-xl border border-white/[0.11] bg-[#171A23] p-1 shadow-2xl animate-leave ui-expanded:animate-enter",
                    props.class,
                )}
            >
                {props.children}
            </DropdownMenuPrimitive.Content>
        </DropdownMenuPrimitive.Portal>
    );
}

export function DropdownMenuItem(
    props: ComponentProps<typeof DropdownMenuPrimitive.Item> & {
        inset?: boolean;
    },
) {
    return (
        <DropdownMenuPrimitive.Item
            {...props}
            class={cn(
                "relative flex select-none items-center rounded-md px-2.5 py-1.5 text-[13px] font-medium text-gray-200 outline-hidden hover:bg-[#1F2430] focus:bg-[#1F2430] transition-colors ui-disabled:pointer-events-none ui-disabled:opacity-40",
                {
                    "pl-8": props.inset,
                },
                props.class,
            )}
        >
            {props.children}
        </DropdownMenuPrimitive.Item>
    );
}

export function DropdownMenuCheckboxItem(
    props: ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>,
) {
    return (
        <DropdownMenuPrimitive.CheckboxItem
            {...props}
            class={cn(
                "relative flex cursor-default select-none items-center rounded-md py-1.5 pl-8 pr-2 text-[13px] font-medium text-gray-200 outline-hidden transition-colors hover:bg-[#1F2430] ui-disabled:pointer-events-none ui-disabled:opacity-45",
                props.class,
            )}
        >
            <span class="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                <DropdownMenuPrimitive.ItemIndicator>
                    <Icon path={check} class="h-4 w-4" />
                </DropdownMenuPrimitive.ItemIndicator>
            </span>
        </DropdownMenuPrimitive.CheckboxItem>
    );
}

export function DropdownMenuRadioItem(
    props: ComponentProps<typeof DropdownMenuPrimitive.RadioItem>,
) {
    return (
        <DropdownMenuPrimitive.RadioItem
            {...props}
            class={cn(
                "relative flex cursor-default select-none items-center rounded-md py-1.5 pl-8 pr-2 text-[13px] font-medium text-gray-200 outline-hidden transition-colors hover:bg-[#1F2430] ui-disabled:pointer-events-none ui-disabled:opacity-45",
                props.class,
            )}
        >
            <span class="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                <DropdownMenuPrimitive.ItemIndicator>
                    <Icon path={checkCircle} class="h-2 w-2 fill-current" />
                </DropdownMenuPrimitive.ItemIndicator>
            </span>
            {props.children}
        </DropdownMenuPrimitive.RadioItem>
    );
}

export function DropdownMenuLabel(
    props: ComponentProps<"label"> & {
        inset?: boolean;
    },
) {
    return (
        <label
            {...props}
            class={cn(
                "block px-2.5 py-1.5 text-xs font-semibold text-zinc-400",
                props.inset && "pl-8",
                props.class,
            )}
        >
            {props.children}
        </label>
    );
}

export function DropdownMenuSeparator(
    props: ComponentProps<typeof DropdownMenuPrimitive.Separator>,
) {
    return (
        <DropdownMenuPrimitive.Separator
            {...props}
            class={cn("my-1 h-px border-white/[0.06]", props.class)}
        />
    );
}

export function DropdownMenuShortcut(props: ComponentProps<"span">) {
    return (
        <span
            {...props}
            class={cn(
                "ml-auto pl-3 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded bg-[#1F2430] border border-white/[0.08] text-[11px] font-medium text-zinc-400 leading-none",
                props.class,
            )}
        >
            {props.children}
        </span>
    );
}

export function DropdownMenuIcon(props: ComponentProps<typeof Icon>) {
    return (
        <Icon
            {...props}
            class={cn("mr-2.5 h-4 w-4 text-zinc-400 shrink-0", props.class)}
        />
    );
}
