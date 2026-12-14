import { Dialog as DialogPrimitives } from "@kobalte/core";
import { ComponentProps, Show, splitProps } from "solid-js";
import { cn } from "../../utils/style";
import { Icon } from "solid-heroicons";
import { xMark } from "solid-heroicons/solid";

export const Dialog = DialogPrimitives.Root;

export const DialogTrigger = DialogPrimitives.Trigger;

function DialogPortal(props: ComponentProps<typeof DialogPrimitives.Portal>) {
    return (
        <DialogPrimitives.Portal {...props}>
            <div class="fixed inset-0 z-50 flex items-start justify-center p-4 sm:items-center">
                {props.children}
            </div>
        </DialogPrimitives.Portal>
    );
}

function DialogOverlay(props: ComponentProps<typeof DialogPrimitives.Overlay>) {
    const [local, rest] = splitProps(props, ["class"]);
    return (
        <DialogPrimitives.Overlay
            {...rest}
            class={cn(
                "fixed inset-0 bg-black/65 backdrop-blur-sm transition-colors",
                local.class,
            )}
        />
    );
}

export function DialogContent(
    props: ComponentProps<typeof DialogPrimitives.Content> & {
        canClose?: boolean;
    },
) {
    const [local, rest] = splitProps(props, ["class", "children", "canClose"]);
    return (
        <DialogPortal>
            <DialogOverlay class="ui-expanded:animate-enter-opacity animate-leave-opacity" />
            <DialogPrimitives.Content
                {...rest}
                class={cn(
                    "fixed z-50 grid w-full gap-5 rounded-2xl bg-[#14171E] p-6 shadow-2xl max-w-lg border border-white/[0.11] max-h-[calc(100%-3rem)] overflow-y-auto animate-dialog-leave ui-expanded:animate-dialog-enter",
                    local.class,
                )}
            >
                {local.children}
                <Show when={local.canClose ?? true}>
                    <DialogPrimitives.CloseButton class="absolute right-4 top-4 rounded-lg p-1 text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors disabled:pointer-events-none">
                        <Icon path={xMark} class="h-4 w-4" />
                    </DialogPrimitives.CloseButton>
                </Show>
            </DialogPrimitives.Content>
        </DialogPortal>
    );
}

export function DialogHeader(props: ComponentProps<"div">) {
    const [local, rest] = splitProps(props, ["class", "children"]);
    return (
        <div
            {...rest}
            class={cn(
                "flex flex-col space-y-1 text-left pr-6",
                local.class,
            )}
        >
            {local.children}
        </div>
    );
}

export function DialogFooter(props: ComponentProps<"div">) {
    const [local, rest] = splitProps(props, ["class", "children"]);
    return (
        <div
            {...rest}
            class={cn(
                "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
                local.class,
            )}
        >
            {local.children}
        </div>
    );
}

export function DialogTitle(
    props: ComponentProps<typeof DialogPrimitives.Title>,
) {
    const [local, rest] = splitProps(props, ["class", "children"]);
    return (
        <DialogPrimitives.Title
            {...rest}
            class={cn(
                "text-base font-semibold leading-tight text-zinc-100",
                local.class,
            )}
        >
            {local.children}
        </DialogPrimitives.Title>
    );
}

export function DialogDescription(
    props: ComponentProps<typeof DialogPrimitives.Description>,
) {
    const [local, rest] = splitProps(props, ["class", "children"]);
    return (
        <DialogPrimitives.Description
            {...rest}
            class={cn("text-xs text-zinc-400 leading-relaxed", local.class)}
        >
            {local.children}
        </DialogPrimitives.Description>
    );
}
