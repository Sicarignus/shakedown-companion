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
            <div class="bg-[#151923] border-b border-blue-400/35 px-3 py-1.5 text-xs font-body shrink-0">
                <div class="flex flex-wrap items-center justify-between gap-2.5">
                    <div class="flex items-center gap-2 min-w-0 flex-wrap">
                        <span
                            class={cn(
                                "px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider leading-none shrink-0",
                                isError()
                                    ? "bg-red-500/20 border-red-400/50 text-red-200"
                                    : "bg-blue-500/20 border-blue-400/50 text-blue-200",
                            )}
                        >
                            {isError()
                                ? "Update Error"
                                : isDownloading()
                                  ? "Updating"
                                  : "Update"}
                        </span>

                        <span class="font-semibold text-neutral-100 tabular-nums">
                            Update v{availableVersion()} available
                        </span>

                        <Show when={releaseNotes()}>
                            <button
                                type="button"
                                onClick={() => setNotesExpanded((v) => !v)}
                                class="text-[11px] text-blue-300 hover:text-blue-200 underline underline-offset-2 transition shrink-0"
                                // @ts-ignore
                                use:tooltip={{
                                    content: () => (
                                        <span class="block max-w-xs whitespace-pre-wrap text-xs font-body text-neutral-100 leading-snug">
                                            {releaseNotes()}
                                        </span>
                                    ),
                                }}
                            >
                                {notesExpanded() ? "Hide notes" : "Release notes"}
                            </button>
                        </Show>

                        <Show when={isError() && errorMessage()}>
                            <span class="text-red-300 truncate max-w-md">
                                {errorMessage()}
                            </span>
                        </Show>
                    </div>

                    <div class="flex items-center gap-2.5 ml-auto shrink-0">
                        <Show when={isDownloading()}>
                            <div class="flex items-center gap-2 min-w-[160px]">
                                <span class="text-[11px] font-semibold text-blue-200 tabular-nums whitespace-nowrap">
                                    {downloadProgress() === 100
                                        ? "Installing..."
                                        : downloadProgress() !== null
                                          ? `Downloading... ${downloadProgress()}%`
                                          : "Downloading..."}
                                </span>
                                <div class="w-24 h-1.5 rounded-full bg-neutral-800 border border-white/10 overflow-hidden">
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
                                    "inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-bold uppercase tracking-wide border transition",
                                    isError()
                                        ? "bg-red-500/20 hover:bg-red-500/30 border-red-400/55 text-red-100"
                                        : "bg-blue-500/25 hover:bg-blue-500/35 border-blue-400/60 text-blue-100",
                                )}
                            >
                                <Icon path={arrowDownTray} class="w-3.5 h-3.5" />
                                <span>
                                    {isError() ? "Retry" : "Update & Restart"}
                                </span>
                            </button>

                            <button
                                type="button"
                                aria-label="Dismiss update banner"
                                onClick={dismissBanner}
                                class="p-1 rounded text-neutral-400 hover:text-neutral-100 hover:bg-white/10 transition"
                            >
                                <Icon path={xMark} class="w-4 h-4" />
                            </button>
                        </Show>
                    </div>
                </div>

                <Show when={notesExpanded() && releaseNotes()}>
                    <div class="mt-1.5 pt-1.5 border-t border-white/10 text-[11px] text-neutral-300 whitespace-pre-wrap leading-relaxed max-h-24 overflow-y-auto">
                        {releaseNotes()}
                    </div>
                </Show>
            </div>
        </Show>
    );
}
