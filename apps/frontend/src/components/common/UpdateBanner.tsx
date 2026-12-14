import { Show, createSignal } from "solid-js";
import { Icon } from "solid-heroicons";
import { arrowDownTray, xMark } from "solid-heroicons/solid-mini";
import { useUpdater } from "../../contexts/UpdaterContext";
import { tooltip } from "../../directives/tooltip";
import { useMedia } from "../../hooks/useMedia";
import { cn } from "../../utils/style";
// eslint-disable-next-line
tooltip;

export function UpdateBanner() {
    const { isDesktop } = useMedia();
    const {
        status,
        availableUpdate,
        availableVersion,
        releaseNotes,
        downloadProgress,
        errorMessage,
        dismissed,
        installUpdate,
        dismissBanner,
    } = useUpdater();
    const [notesExpanded, setNotesExpanded] = createSignal(false);

    const visible = () =>
        isDesktop &&
        !dismissed() &&
        availableUpdate() !== null &&
        (status() === "available" ||
            status() === "downloading" ||
            status() === "error");

    const isDownloading = () => status() === "downloading";
    const isError = () => status() === "error";

    return (
        <Show when={visible()}>
            <div
                class={cn(
                    "border-b px-3 text-xs shrink-0",
                    isError()
                        ? "bg-rose-500/10 border-rose-500/20"
                        : "bg-blue-500/10 border-blue-500/20",
                )}
            >
                <div class="h-8 flex items-center justify-between gap-2.5">
                    <div class="flex items-center gap-2 min-w-0">
                        <span
                            class={cn(
                                "w-1.5 h-1.5 rounded-full shrink-0",
                                isError() ? "bg-rose-400" : "bg-blue-400",
                            )}
                        />
                        <span class="font-medium text-gray-200 tabular-nums truncate">
                            <Show
                                when={isError() && errorMessage()}
                                fallback={`Update v${availableVersion()} available`}
                            >
                                {errorMessage()}
                            </Show>
                        </span>

                        <Show when={releaseNotes()}>
                            <button
                                type="button"
                                onClick={() => setNotesExpanded((v) => !v)}
                                class="text-[11px] text-blue-300 hover:text-blue-200 underline underline-offset-2 transition shrink-0"
                                // @ts-ignore
                                use:tooltip={{
                                    content: () => (
                                        <span class="block max-w-xs whitespace-pre-wrap text-xs text-gray-100 leading-snug">
                                            {releaseNotes()}
                                        </span>
                                    ),
                                }}
                            >
                                {notesExpanded() ? "Hide notes" : "Notes"}
                            </button>
                        </Show>
                    </div>

                    <div class="flex items-center gap-2 shrink-0">
                        <Show when={isDownloading()}>
                            <div class="flex items-center gap-2 min-w-[140px]">
                                <span class="text-[11px] font-medium text-blue-200 tabular-nums whitespace-nowrap">
                                    {downloadProgress() === 100
                                        ? "Installing..."
                                        : downloadProgress() !== null
                                          ? `Downloading ${downloadProgress()}%`
                                          : "Downloading..."}
                                </span>
                                <div class="w-20 h-1.5 rounded-full bg-[#101218] border border-white/[0.08] overflow-hidden">
                                    <div
                                        class={cn(
                                            "h-full bg-blue-400 transition-all duration-150",
                                            downloadProgress() === null &&
                                                "w-1/2 animate-pulse",
                                        )}
                                        style={
                                            downloadProgress() !== null
                                                ? {
                                                      width: `${downloadProgress()}%`,
                                                  }
                                                : undefined
                                        }
                                    />
                                </div>
                            </div>
                        </Show>

                        <Show when={!isDownloading()}>
                            <button
                                type="button"
                                onClick={() => void installUpdate()}
                                class={cn(
                                    "inline-flex items-center gap-1 h-6 px-2.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap",
                                    isError()
                                        ? "bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/35 text-rose-200"
                                        : "bg-blue-500/20 hover:bg-blue-500/30 border-blue-400/35 text-blue-200",
                                )}
                            >
                                <Icon path={arrowDownTray} class="w-3 h-3" />
                                <span>
                                    {isError() ? "Retry" : "Update & Restart"}
                                </span>
                            </button>

                            <button
                                type="button"
                                aria-label="Dismiss update banner"
                                onClick={dismissBanner}
                                class="w-6 h-6 inline-flex items-center justify-center rounded text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors"
                            >
                                <Icon path={xMark} class="w-3.5 h-3.5" />
                            </button>
                        </Show>
                    </div>
                </div>

                <Show when={notesExpanded() && releaseNotes()}>
                    <div class="pb-2 pt-1.5 border-t border-white/[0.08] text-[11px] text-zinc-300 whitespace-pre-wrap leading-relaxed max-h-24 overflow-y-auto">
                        {releaseNotes()}
                    </div>
                </Show>
            </div>
        </Show>
    );
}
