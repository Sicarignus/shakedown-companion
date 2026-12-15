import { Show } from "solid-js";
import { DraftTablePlacement } from "@shakedown/core/src/models/user/Config";
import { useUpdater } from "../../contexts/UpdaterContext";
import { useUser } from "../../contexts/UserContext";
import { useMedia } from "../../hooks/useMedia";
import { ButtonGroup } from "../common/ButtonGroup";
import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";
import { Switch } from "../common/Switch";

function SettingRowText(props: { title: string; description: string }) {
    return (
        <div class="flex flex-col gap-0.5 min-w-0 pr-4">
            <span class="text-[14px] font-medium text-zinc-100 leading-snug">
                {props.title}
            </span>
            <span class="text-[12px] text-zinc-400 leading-snug">
                {props.description}
            </span>
        </div>
    );
}

export default function SettingsDialog() {
    const { isDesktop } = useMedia();
    const { config, setConfig } = useUser();
    const {
        appVersion,
        status: updaterStatus,
        availableVersion,
        downloadProgress,
        errorMessage: updaterError,
        checkForUpdates,
        installUpdate,
    } = useUpdater();

    const unownedPlacementOptions = [
        {
            value: DraftTablePlacement.Bottom,
            label: "Bottom",
        },
        {
            value: DraftTablePlacement.InPlace,
            label: "In Place",
        },
        {
            value: DraftTablePlacement.Hidden,
            label: "Hidden",
        },
    ];

    return (
        <DialogContent class="max-w-[480px]">
            <DialogHeader>
                <DialogTitle>Settings</DialogTitle>
            </DialogHeader>

            <div class="flex flex-col gap-5">
                {/* Draft & UI Preferences */}
                <div class="flex flex-col divide-y divide-white/[0.06]">
                    <div class="pb-4 flex items-center justify-between gap-4">
                        <SettingRowText
                            title="Place favourites at top"
                            description="Pin starred champions above regular draft recommendations."
                        />
                        <Switch
                            checked={config.showFavouritesAtTop}
                            onChange={() =>
                                setConfig({
                                    showFavouritesAtTop:
                                        !config.showFavouritesAtTop,
                                })
                            }
                        />
                    </div>

                    <div class="py-4 flex items-center justify-between gap-4">
                        <SettingRowText
                            title="Show advanced draft scores"
                            description="Display separate Base, Matchups, Duos, and Blind columns."
                        />
                        <Switch
                            checked={config.showAdvancedWinrates}
                            onChange={() =>
                                setConfig({
                                    showAdvancedWinrates:
                                        !config.showAdvancedWinrates,
                                })
                            }
                        />
                    </div>

                    <Show when={isDesktop}>
                        <div class="py-4 flex flex-col gap-2.5">
                            <SettingRowText
                                title="Place unowned champion suggestions at"
                                description="Choose where champions missing from your account appear."
                            />
                            <ButtonGroup
                                options={unownedPlacementOptions}
                                size="sm"
                                selected={config.unownedPlacement}
                                onChange={(v) =>
                                    setConfig({
                                        unownedPlacement: v,
                                    })
                                }
                                class="w-full [&>button]:flex-1"
                            />
                        </div>

                        <div class="pt-4 flex items-center justify-between gap-4">
                            <SettingRowText
                                title="Disable League Client integration"
                                description="Turn off automatic Champ Select and Live Game client syncing."
                            />
                            <Switch
                                checked={config.disableLeagueClientIntegration}
                                onChange={() =>
                                    setConfig({
                                        disableLeagueClientIntegration:
                                            !config.disableLeagueClientIntegration,
                                    })
                                }
                            />
                        </div>
                    </Show>
                </div>

                {/* Desktop Updates */}
                <Show when={isDesktop}>
                    <div class="pt-4 border-t border-white/[0.06] flex flex-col gap-2.5">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-xs font-medium text-zinc-400">
                                Updates
                            </span>
                            <span class="text-xs text-zinc-400 tabular-nums">
                                Current version: v{appVersion()}
                            </span>
                        </div>

                        <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0D0F14] border border-white/[0.06] px-3.5 py-2.5">
                            <div class="text-xs text-zinc-300 min-w-0">
                                <Show
                                    when={updaterStatus() !== "checking"}
                                    fallback={
                                        <span class="text-zinc-300">
                                            Checking for updates…
                                        </span>
                                    }
                                >
                                    <Show
                                        when={
                                            updaterStatus() === "available" &&
                                            availableVersion()
                                        }
                                    >
                                        <span class="font-medium text-blue-300 tabular-nums">
                                            Update v{availableVersion()}{" "}
                                            available
                                        </span>
                                    </Show>
                                    <Show
                                        when={updaterStatus() === "up_to_date"}
                                    >
                                        <span class="font-medium text-emerald-400 tabular-nums">
                                            Up to date (v{appVersion()})
                                        </span>
                                    </Show>
                                    <Show
                                        when={updaterStatus() === "downloading"}
                                    >
                                        <span class="font-medium text-blue-300 tabular-nums">
                                            {downloadProgress() === 100
                                                ? "Installing update…"
                                                : downloadProgress() !== null
                                                  ? `Downloading… ${downloadProgress()}%`
                                                  : "Downloading update…"}
                                        </span>
                                    </Show>
                                    <Show when={updaterStatus() === "error"}>
                                        <span class="text-rose-400">
                                            {updaterError() ??
                                                "Could not check for updates."}
                                        </span>
                                    </Show>
                                    <Show when={updaterStatus() === "idle"}>
                                        <span class="text-zinc-400">
                                            Checks GitHub Releases automatically
                                            on startup.
                                        </span>
                                    </Show>
                                </Show>
                            </div>

                            <div class="flex items-center gap-2 shrink-0">
                                <Show
                                    when={
                                        availableVersion() &&
                                        (updaterStatus() === "available" ||
                                            updaterStatus() === "error")
                                    }
                                >
                                    <button
                                        type="button"
                                        onClick={() => void installUpdate()}
                                        class="h-7 px-2.5 rounded-lg bg-[#3B82F6] hover:bg-blue-500 text-xs font-medium text-white transition-colors"
                                    >
                                        {updaterStatus() === "error"
                                            ? "Retry Update"
                                            : "Update & Restart"}
                                    </button>
                                </Show>

                                <button
                                    type="button"
                                    disabled={
                                        updaterStatus() === "checking" ||
                                        updaterStatus() === "downloading"
                                    }
                                    onClick={() =>
                                        void checkForUpdates({ silent: false })
                                    }
                                    class="h-7 px-2.5 rounded-lg border border-white/[0.11] bg-[#1F2430] hover:bg-white/[0.08] text-xs font-medium text-zinc-100 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                                >
                                    {updaterStatus() === "checking"
                                        ? "Checking…"
                                        : "Check for Updates"}
                                </button>
                            </div>
                        </div>
                    </div>
                </Show>
            </div>
        </DialogContent>
    );
}
