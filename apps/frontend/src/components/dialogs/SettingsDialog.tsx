import { JSXElement, Show } from "solid-js";
import { ButtonGroup } from "../common/ButtonGroup";
import { InfoTooltip } from "../common/InfoTooltip";
import { Switch } from "../common/Switch";
import { useUser } from "../../contexts/UserContext";
import { useMedia } from "../../hooks/useMedia";
import { DraftTablePlacement } from "@draftgap/core/src/models/user/Config";
import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";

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
            </Show>
        </DialogContent>
    );
}
