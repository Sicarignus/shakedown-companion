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
import { Portal } from "solid-js/web";

export type HelpPopoverParams = {
    content: JSX.Element | (() => JSX.Element);
    placement?: Placement;
    delay?: number;
    variant?: "default" | "rich";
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
    const isRich = () => params().variant === "rich";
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
                        altAxis: true,
                        rootBoundary: "viewport",
                    },
                },
                {
                    name: "flip",
                    options: {
                        padding: 10,
                        rootBoundary: "viewport",
                        fallbackPlacements: [
                            "top",
                            "bottom",
                            "right",
                            "left",
                            "top-start",
                            "bottom-start",
                            "top-end",
                            "bottom-end",
                        ],
                    },
                },
            ],
        });

        const observer =
            typeof ResizeObserver !== "undefined"
                ? new ResizeObserver(() => {
                      void instance.update();
                  })
                : undefined;
        observer?.observe(el);

        onCleanup(() => {
            observer?.disconnect();
            instance.destroy();
        });
    });

    return (
        <Show when={renderedContent()}>
            {(content) => (
                <div
                    ref={setBubbleEl}
                    id="tooltip"
                    data-variant={isRich() ? "rich" : "default"}
                    class={
                        isRich()
                            ? "w-max max-w-[min(360px,calc(100vw-20px))] pointer-events-none"
                            : "max-w-xs w-max pointer-events-none"
                    }
                >
                    <div
                        class={
                            isRich()
                                ? "rounded-xl bg-[#171A23] shadow-2xl px-3.5 py-2.5 text-xs border border-white/[0.11] max-h-[calc(100vh-20px)] overflow-hidden"
                                : "rounded-lg bg-[#171A23] shadow-xl px-3 py-1.5 text-xs text-gray-200 border border-white/[0.11]"
                        }
                    >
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
            <Portal>
                <div class="fixed z-[9999] top-0 left-0 pointer-events-none">
                    <Show when={ctx.popover()} keyed>
                        {(request) => (
                            <TooltipBubble
                                request={request}
                                onClose={() => ctx.hidePopover()}
                            />
                        )}
                    </Show>
                </div>
            </Portal>
        </TooltipContext.Provider>
    );
}

export const useTooltip = () => {
    const useCtx = useContext(TooltipContext);
    if (!useCtx) throw new Error("No TooltipContext found");

    return useCtx;
};
