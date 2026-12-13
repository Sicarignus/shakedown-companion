import { JSXElement, Show } from "solid-js";
import { ButtonGroup } from "../common/ButtonGroup";
import { InfoTooltip } from "../common/InfoTooltip";
import { Switch } from "../common/Switch";
import { useUser } from "../../contexts/UserContext";
import { useUpdater } from "../../contexts/UpdaterContext";
import { useMedia } from "../../hooks/useMedia";
import { DraftTablePlacement } from "@draftgap/core/src/models/user/Config";
import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";
import { cn } from "../../utils/style";

function SettingLabel(props: { label: string; tooltip: JSXElement }) {
    return (
        <div class="flex items-center gap-1.5">
            <span class="text-lg uppercase">{props.label}</span>
            <InfoTooltip content={props.tooltip} />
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
        <DialogContent class="max-w-2xl">
            <DialogHeader>
                <DialogTitle>Settings</DialogTitle>
            </DialogHeader>
            <Show when={isDesktop}>
                <div>
                    <h3 class="text-3xl uppercase">Draft</h3>
                    <div class="flex space-x-8 items-center justify-between mt-2">
                        <SettingLabel
                            label="Include hovered ally champions (not yet locked)"
                            tooltip={
                                <>
                                    When enabled, champions hovered (not yet
                                    locked in) by allies in Champion Select are
                                    included in the live draft analysis and
                                    suggestions. Enemy hovers are always
                                    ignored.
                                </>
                            }
                        />
                        <Switch
                            checked={config.analyzeHovers}
                            onChange={() =>
                                setConfig({
                                    analyzeHovers: !config.analyzeHovers,
                                })
                            }
                        />
                    </div>
                </div>
            </Show>
            <div>
                <h3 class="text-3xl uppercase">UI</h3>
                <div class="flex space-x-8 items-center justify-between mt-2">
                    <SettingLabel
                        label="Place favourites at top of suggestions"
                        tooltip={
                            <>
                                Pins champions you starred (favourited) to the
                                top of the suggestion table regardless of
                                winrate, so your champion pool is always visible
                                first.
                            </>
                        }
                    />
                    <Switch
                        checked={config.showFavouritesAtTop}
                        onChange={() =>
                            setConfig({
                                showFavouritesAtTop: !config.showFavouritesAtTop,
                            })
                        }
                    />
                </div>

                <Show when={isDesktop}>
                    <div class="flex flex-col gap-1 mt-2">
                        <SettingLabel
                            label="Place unowned champion suggestions at"
                            tooltip={
                                <>
                                    Controls where champions you do not own on
                                    your League account appear in the draft
                                    table: moved to the bottom, kept in normal
                                    rank order, or hidden completely.
                                </>
                            }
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
                        />
                    </div>
                </Show>

                <div class="flex space-x-8 items-center justify-between mt-2">
                    <SettingLabel
                        label="Show advanced Draft Scores"
                        tooltip={
                            <>
                                Shows individual Champions, Matchups, and Duos
                                Draft Score columns in the draft suggestion
                                table so you can inspect why each pick is ranked
                                where it is.
                            </>
                        }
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
            </div>

            <Show when={isDesktop}>
                <div>
                    <h3 class="text-3xl uppercase">League Client</h3>
                    <div class="flex space-x-8 items-center justify-between mt-2">
                        <SettingLabel
                            label="Disable league client integration"
                            tooltip={
                                <>
                                    Stops connecting to the local League Client
                                    (LCU API). Turn this on if you only want to
                                    simulate drafts manually.
                                </>
                            }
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
                </div>

                <div>
                    <div class="flex items-center justify-between gap-2">
                        <h3 class="text-3xl uppercase">Updates</h3>
                        <span class="text-xs font-body text-neutral-400 tabular-nums">
                            Current version: v{appVersion()}
                        </span>
                    </div>

                    <div class="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-md bg-neutral-900/75 border border-white/10 px-3 py-2.5">
                        <div class="text-sm font-body text-neutral-300 min-w-0">
                            <Show
                                when={updaterStatus() !== "checking"}
                                fallback={
                                    <span class="text-neutral-300">
                                        Checking...
                                    </span>
                                }
                            >
                                <Show
                                    when={
                                        updaterStatus() === "available" &&
                                        availableVersion()
                                    }
                                >
                                    <span class="font-semibold text-blue-300 tabular-nums">
                                        Update v{availableVersion()} available
                                    </span>
                                </Show>
                                <Show when={updaterStatus() === "up_to_date"}>
                                    <span class="font-semibold text-emerald-300 tabular-nums">
                                        Up to date (v{appVersion()})
                                    </span>
                                </Show>
                                <Show when={updaterStatus() === "downloading"}>
                                    <span class="font-semibold text-blue-300 tabular-nums">
                                        {downloadProgress() === 100
                                            ? "Installing update..."
                                            : downloadProgress() !== null
                                              ? `Downloading... ${downloadProgress()}%`
                                              : "Downloading update..."}
                                    </span>
                                </Show>
                                <Show when={updaterStatus() === "error"}>
                                    <span class="text-red-300">
                                        {updaterError() ??
                                            "Could not check for updates."}
                                    </span>
                                </Show>
                                <Show when={updaterStatus() === "idle"}>
                                    <span class="text-neutral-400">
                                        Checks GitHub Releases automatically on
                                        startup.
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
                                    class="px-3 py-1.5 rounded-md bg-blue-500/20 hover:bg-blue-500/30 border border-blue-400/50 text-xs uppercase font-semibold text-blue-100 transition"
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
                                class={cn(
                                    "px-3 py-1.5 rounded-md border text-xs uppercase font-semibold transition disabled:opacity-40 disabled:pointer-events-none",
                                    "bg-neutral-800 hover:bg-neutral-700 border-white/15 text-neutral-100",
                                )}
                            >
                                {updaterStatus() === "checking"
                                    ? "Checking..."
                                    : "Check for Updates"}
                            </button>
                        </div>
                    </div>
                </div>
            </Show>
        </DialogContent>
    );
}
