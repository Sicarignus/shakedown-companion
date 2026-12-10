import { For, JSXElement, Show, createSignal, onMount } from "solid-js";
import { ButtonGroup, ButtonGroupOption } from "../common/ButtonGroup";
import { InfoTooltip } from "../common/InfoTooltip";
import { Switch } from "../common/Switch";
import {
    MetaFocus,
    displayNameByMetaFocus,
} from "@draftgap/core/src/risk/risk-level";
import { useUser } from "../../contexts/UserContext";
import { useMedia } from "../../hooks/useMedia";
import { DraftTablePlacement } from "@draftgap/core/src/models/user/Config";
import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";
import {
    RiotApiKeyStatus,
    getRiotApiKeyStatus,
    setRiotApiKey,
    setRiotPlatform,
} from "../../api/live-api";
import { cn } from "../../utils/style";
import { CurveTuner } from "./CurveTuner";

const RIOT_PLATFORM_OPTIONS = [
    { value: "auto", label: "Auto" },
    { value: "EUW1", label: "EUW1" },
    { value: "EUN1", label: "EUN1" },
    { value: "NA1", label: "NA1" },
    { value: "KR", label: "KR" },
    { value: "TR1", label: "TR1" },
    { value: "BR1", label: "BR1" },
    { value: "LA1", label: "LA1" },
    { value: "LA2", label: "LA2" },
    { value: "OC1", label: "OC1" },
    { value: "JP1", label: "JP1" },
    { value: "RU", label: "RU" },
    { value: "ME1", label: "ME1" },
    { value: "SG2", label: "SG2" },
    { value: "TW2", label: "TW2" },
    { value: "VN2", label: "VN2" },
] as const;

const DEFAULT_RIOT_STATUS: RiotApiKeyStatus = {
    hasKey: false,
    status: "not_set",
    platform: "euw1",
    isCustomPlatform: false,
};

function getRiotStatusPill(status: RiotApiKeyStatus) {
    if (status.status === "invalid_key") {
        return {
            label: "Invalid Key",
            classes: "bg-red-500/15 border-red-400/40 text-red-300",
        };
    }
    if (status.status === "rate_limited") {
        return {
            label: "Rate Limited",
            classes: "bg-amber-500/15 border-amber-400/40 text-amber-300",
        };
    }
    if (status.status === "error") {
        return {
            label: "Error",
            classes: "bg-red-500/15 border-red-400/40 text-red-300",
        };
    }
    if (status.hasKey && status.status === "ok") {
        return {
            label: "Active",
            classes: "bg-emerald-500/15 border-emerald-400/40 text-emerald-300",
        };
    }
    return {
        label: "Not set",
        classes: "bg-neutral-800 border-white/10 text-neutral-400",
    };
}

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
    const [showCurveTuner, setShowCurveTuner] = createSignal(
        config.metaFocus === "custom",
    );
    const [riotKeyInput, setRiotKeyInput] = createSignal("");
    const [riotStatus, setRiotStatus] =
        createSignal<RiotApiKeyStatus>(DEFAULT_RIOT_STATUS);
    const [riotBusy, setRiotBusy] = createSignal(false);

    onMount(() => {
        if (!isDesktop) return;
        void getRiotApiKeyStatus()
            .then((status) => setRiotStatus(status))
            .catch(() => undefined);
    });

    const handleSaveRiotKey = async () => {
        const trimmed = riotKeyInput().trim();
        if (!trimmed || riotBusy()) return;
        setRiotBusy(true);
        try {
            const next = await setRiotApiKey(trimmed);
            setRiotStatus(next);
            setRiotKeyInput("");
        } catch {
            // Leave status unchanged if Tauri command fails
        } finally {
            setRiotBusy(false);
        }
    };

    const handleClearRiotKey = async () => {
        if (riotBusy()) return;
        setRiotBusy(true);
        try {
            const next = await setRiotApiKey(null);
            setRiotStatus(next);
            setRiotKeyInput("");
        } catch {
            // Ignore transient failure
        } finally {
            setRiotBusy(false);
        }
    };

    const handlePlatformChange = async (platform: string) => {
        if (riotBusy()) return;
        setRiotBusy(true);
        try {
            const next = await setRiotPlatform(platform);
            setRiotStatus(next);
        } catch {
            // Ignore unsupported platform failure
        } finally {
            setRiotBusy(false);
        }
    };

    const riotStatusPill = () => getRiotStatusPill(riotStatus());
    const selectedPlatformValue = () =>
        riotStatus().isCustomPlatform
            ? riotStatus().platform.toUpperCase()
            : "auto";

    const metaFocusOptions: ButtonGroupOption<MetaFocus>[] = MetaFocus.map(
        (focus) => ({
            value: focus,
            label: displayNameByMetaFocus[focus],
        }),
    );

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
            <div>
                <h3 class="text-3xl uppercase">Draft</h3>
                <div class="mt-2 mb-1 flex items-center justify-between gap-2">
                    <SettingLabel
                        label="Meta focus"
                        tooltip={
                            <>
                                Controls how strongly pickrate and Meta Presence
                                weight winrate &amp; matchup reliability:
                                <br />• <strong>Meta</strong>: Strongest focus
                                on proven high-pickrate staples (accounting for
                                casual-player WR dilution at high pickrates).
                                <br />• <strong>Balanced</strong> (Recommended):
                                Combines winrate with pickrate meta presence
                                without boosting deeply negative (&lt;48.6% WR)
                                traps.
                                <br />• <strong>Pocket</strong>: Lighter
                                pickrate penalty for niche/OTP picks.
                                <br />• <strong>Custom</strong>: Fine-tune the
                                Winrate vs. Pickrate curve with live sliders.
                            </>
                        }
                    />
                    <button
                        type="button"
                        class="text-xs uppercase px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-neutral-300 transition"
                        onClick={() => setShowCurveTuner((v) => !v)}
                    >
                        {showCurveTuner() ? "Hide Curve Tuner" : "Tune Curve"}
                    </button>
                </div>
                <ButtonGroup
                    options={metaFocusOptions}
                    selected={config.metaFocus}
                    size="sm"
                    onChange={(value: MetaFocus) => {
                        setConfig({
                            metaFocus: value,
                        });
                        if (value === "custom") {
                            setShowCurveTuner(true);
                        }
                    }}
                />
                <Show when={showCurveTuner()}>
                    <CurveTuner />
                </Show>
                <div class="flex space-x-8 items-center justify-between mt-3">
                    <SettingLabel
                        label="Blend 30-day base winrate"
                        tooltip={
                            <>
                                <strong>Off (Recommended):</strong> Base
                                champion winrates, pickrates, and role
                                predictions use only the current patch so buffs
                                and nerfs take effect immediately (with
                                Bayesian smoothing toward 50%).
                                <br />
                                <strong>On:</strong> Mixes in 30-day base
                                winrates (up to 3,000 pseudo-games) to damp
                                volatile Patch Day 1 spikes while letting large
                                Day 3+ samples dominate.
                            </>
                        }
                    />
                    <Switch
                        checked={config.blend30DaysBase}
                        onChange={() =>
                            setConfig({
                                blend30DaysBase: !config.blend30DaysBase,
                            })
                        }
                    />
                </div>
                <Show when={isDesktop}>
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
                </Show>
            </div>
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
                        <h3 class="text-3xl uppercase">
                            Live Runes (Riot API)
                        </h3>
                        <span
                            class={cn(
                                "px-2.5 py-0.5 rounded-full text-xs font-body border",
                                riotStatusPill().classes,
                            )}
                        >
                            {riotStatusPill().label}
                        </span>
                    </div>

                    <p class="mt-1 text-xs font-body text-neutral-400">
                        Optional. Fetches enemy minor runes &amp; stat shards in
                        loading screen. Without a key, cooldowns still scale
                        with items &amp; Hextech Drakes.
                    </p>

                    <div class="mt-3 flex items-center gap-2">
                        <input
                            type="password"
                            autocomplete="off"
                            spellcheck={false}
                            placeholder="RGAPI-..."
                            value={riotKeyInput()}
                            onInput={(e) =>
                                setRiotKeyInput(e.currentTarget.value)
                            }
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    void handleSaveRiotKey();
                                }
                            }}
                            class="flex-1 min-w-0 rounded-md bg-neutral-900 border border-white/10 px-3 py-1.5 text-sm font-body text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-white/30"
                        />
                        <button
                            type="button"
                            disabled={
                                riotBusy() || riotKeyInput().trim() === ""
                            }
                            onClick={() => void handleSaveRiotKey()}
                            class="px-3 py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-xs uppercase font-semibold text-neutral-100 transition disabled:opacity-40 disabled:pointer-events-none"
                        >
                            Save
                        </button>
                        <button
                            type="button"
                            disabled={riotBusy()}
                            onClick={() => void handleClearRiotKey()}
                            class="px-3 py-1.5 rounded-md bg-neutral-900 hover:bg-neutral-800 border border-white/10 text-xs uppercase font-semibold text-neutral-300 transition disabled:opacity-40 disabled:pointer-events-none"
                        >
                            Clear
                        </button>
                    </div>

                    <div class="mt-3 flex items-center justify-between gap-4">
                        <div class="flex items-center gap-2 min-w-0">
                            <span class="text-lg uppercase">
                                Region / Platform
                            </span>
                            <span class="text-xs font-body text-neutral-400">
                                {riotStatus().platform.toUpperCase()}
                                <Show when={!riotStatus().isCustomPlatform}>
                                    {" "}
                                    (Auto)
                                </Show>
                            </span>
                        </div>
                        <select
                            aria-label="Riot Region / Platform"
                            disabled={riotBusy()}
                            value={selectedPlatformValue()}
                            onChange={(e) =>
                                void handlePlatformChange(
                                    e.currentTarget.value,
                                )
                            }
                            class="rounded-md bg-neutral-900 border border-white/10 px-2.5 py-1.5 text-sm font-body text-neutral-100 focus:outline-none focus:border-white/30 disabled:opacity-40"
                        >
                            <For each={RIOT_PLATFORM_OPTIONS}>
                                {(option) => (
                                    <option
                                        value={option.value}
                                        selected={
                                            selectedPlatformValue() ===
                                            option.value
                                        }
                                    >
                                        {option.label}
                                    </option>
                                )}
                            </For>
                        </select>
                    </div>
                </div>
            </Show>
        </DialogContent>
    );
}
