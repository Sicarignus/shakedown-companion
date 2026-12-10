import { createPopper, Placement } from "@popperjs/core";
import {
    createContext,
    createEffect,
    createMemo,
    createSignal,
    JSX,
    onCleanup,
    Show,
    useContext,
} from "solid-js";

export type HelpPopoverParams = {
    content: JSX.Element | (() => JSX.Element);
    placement?: Placement;
    delay?: number;
};

export type TooltipRequest = {
    target: HTMLElement;
    getParams: () => HelpPopoverParams;
};

export const createTooltipContext = () => {
    const [popover, setPopover] = createSignal<TooltipRequest | null>(null);

    const showPopover = (request: TooltipRequest) => {
        if (!request.target.isConnected) return;
        setPopover(request);
    };

    const hidePopover = (onlyForTarget?: HTMLElement) => {
        if (onlyForTarget && popover()?.target !== onlyForTarget) {
            return;
        }
        setPopover(null);
    };

    return {
        popover,
        showPopover,
        hidePopover,
    };
};

export const TooltipContext =
    createContext<ReturnType<typeof createTooltipContext>>();

function TooltipBubble(props: {
    request: TooltipRequest;
    onClose: () => void;
}) {
    const [bubbleEl, setBubbleEl] = createSignal<HTMLDivElement>();

    const params = createMemo(() => props.request.getParams());
    const placement = () => params().placement ?? "top";
    const renderedContent = () => {
        const content = params().content;
        return typeof content === "function" ? content() : content;
    };

    createEffect(() => {
        const el = bubbleEl();
        const target = props.request.target;
        if (!el) return;
        if (!target.isConnected) {
            props.onClose();
            return;
        }

        const instance = createPopper(target, el, {
            placement: placement(),
            strategy: "fixed",
            modifiers: [
                {
                    name: "offset",
                    options: {
                        offset: [0, 8],
                    },
                },
                {
                    name: "preventOverflow",
                    options: {
                        padding: 10,
                    },
                },
                {
                    name: "flip",
                    options: {
                        fallbackPlacements: ["top", "bottom", "left", "right"],
                    },
                },
            ],
        });

        onCleanup(() => {
            instance.destroy();
        });
    });

    return (
        <Show when={renderedContent()}>
            {(content) => (
                <div
                    ref={setBubbleEl}
                    id="tooltip"
                    class="max-w-xs w-max pointer-events-none"
                >
                    <div class="rounded-md bg-neutral-800 shadow-lg px-4 py-2 font-body text-sm ring-1 ring-white/20">
                        {content()}
                    </div>
                    <div data-popper-arrow id="arrow" />
                </div>
            )}
        </Show>
    );
}

export function TooltipProvider(props: { children: JSX.Element }) {
    const ctx = createTooltipContext();

    createEffect(() => {
        const dismiss = () => ctx.hidePopover();
        window.addEventListener("blur", dismiss);
        window.addEventListener("pointerdown", dismiss, true);
        onCleanup(() => {
            window.removeEventListener("blur", dismiss);
            window.removeEventListener("pointerdown", dismiss, true);
        });
    });

    return (
        <TooltipContext.Provider value={ctx}>
            {props.children}
            <div class="fixed z-1000 top-0 left-0 pointer-events-none">
                <Show when={ctx.popover()} keyed>
                    {(request) => (
                        <TooltipBubble
                            request={request}
                            onClose={() => ctx.hidePopover()}
                        />
                    )}
                </Show>
            </div>
        </TooltipContext.Provider>
    );
}

export const useTooltip = () => {
    const useCtx = useContext(TooltipContext);
    if (!useCtx) throw new Error("No TooltipContext found");

    return useCtx;
};
