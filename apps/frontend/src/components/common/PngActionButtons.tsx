import { Show, createSignal, onCleanup } from "solid-js";
import { tooltip } from "../../directives/tooltip";
import { cn } from "../../utils/style";
// eslint-disable-next-line
tooltip;

type CopyPngButtonProps = {
    onCopy: () => Promise<boolean>;
    disabled?: boolean;
    class?: string;
};

export function CopyPngButton(props: CopyPngButtonProps) {
    const [copied, setCopied] = createSignal(false);
    let resetTimer: ReturnType<typeof setTimeout> | undefined;

    onCleanup(() => {
        if (resetTimer !== undefined) {
            clearTimeout(resetTimer);
        }
    });

    const handleClick = async () => {
        if (props.disabled) return;
        const ok = await props.onCopy();
        if (!ok) return;
        setCopied(true);
        if (resetTimer !== undefined) {
            clearTimeout(resetTimer);
        }
        resetTimer = setTimeout(() => {
            setCopied(false);
            resetTimer = undefined;
        }, 1500);
    };

    return (
        <button
            type="button"
            aria-label={copied() ? "Copied!" : "Copy PNG"}
            disabled={props.disabled}
            onClick={() => void handleClick()}
            class={cn(
                "h-8 w-8 inline-flex items-center justify-center rounded-lg border transition-colors disabled:opacity-45 disabled:cursor-not-allowed shrink-0",
                copied()
                    ? "bg-emerald-500/12 border-emerald-500/35 text-emerald-400"
                    : "bg-[#171A23] hover:bg-[#1F2430] border-white/[0.08] text-zinc-300 hover:text-zinc-100",
                props.class,
            )}
            // @ts-ignore
            use:tooltip={{
                content: () => (copied() ? "Copied!" : "Copy PNG"),
            }}
        >
            <Show
                when={copied()}
                fallback={
                    <svg
                        viewBox="0 0 20 20"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.65"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        class="w-4 h-4 pointer-events-none"
                        aria-hidden="true"
                    >
                        <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
                        <path d="M5 13H4.5A1.5 1.5 0 0 1 3 11.5v-7A1.5 1.5 0 0 1 4.5 3h7A1.5 1.5 0 0 1 13 4.5V5" />
                    </svg>
                }
            >
                <svg
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="w-4 h-4 pointer-events-none"
                    aria-hidden="true"
                >
                    <path d="M4.5 10.5 8.2 14.2 15.5 6.5" />
                </svg>
            </Show>
        </button>
    );
}

type SavePngButtonProps = {
    onSave: () => Promise<void> | void;
    disabled?: boolean;
    class?: string;
};

export function SavePngButton(props: SavePngButtonProps) {
    return (
        <button
            type="button"
            aria-label="Save PNG"
            disabled={props.disabled}
            onClick={() => void props.onSave()}
            class={cn(
                "h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-zinc-300 hover:text-zinc-100 transition-colors disabled:opacity-45 disabled:cursor-not-allowed shrink-0",
                props.class,
            )}
            // @ts-ignore
            use:tooltip={{
                content: () => "Save PNG",
            }}
        >
            <svg
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.65"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="w-4 h-4 pointer-events-none"
                aria-hidden="true"
            >
                <path d="M10 3.25v8.5" />
                <path d="M6.75 8.75 10 12l3.25-3.25" />
                <path d="M3.75 13.25v1.5A1.75 1.75 0 0 0 5.5 16.5h9a1.75 1.75 0 0 0 1.75-1.75v-1.5" />
            </svg>
        </button>
    );
}
