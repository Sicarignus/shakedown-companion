import { ComponentProps, splitProps } from "solid-js";
import { Switch as SwitchPrimitives } from "@kobalte/core";
import { cn } from "../../utils/style";

export function Switch(props: ComponentProps<typeof SwitchPrimitives.Root>) {
    const [local, rest] = splitProps(props, ["class", "checked"]);

    return (
        <SwitchPrimitives.Root
            checked={local.checked}
            {...rest}
            class={cn(
                "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full p-0.5 transition-colors duration-200 ease-in-out",
                local.checked
                    ? "bg-[#3B82F6]"
                    : "bg-zinc-700 hover:bg-zinc-600",
                local.class,
            )}
        >
            <SwitchPrimitives.Input />
            <SwitchPrimitives.Control class="w-full flex items-center">
                <SwitchPrimitives.Thumb
                    aria-hidden="true"
                    class={cn(
                        "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out",
                        local.checked ? "translate-x-5" : "translate-x-0",
                    )}
                />
            </SwitchPrimitives.Control>
        </SwitchPrimitives.Root>
    );
}
