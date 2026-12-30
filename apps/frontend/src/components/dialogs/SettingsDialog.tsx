import { Icon } from "solid-heroicons";
import { arrowPath, check, trash, xMark } from "solid-heroicons/solid";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { DraftTablePlacement } from "@shakedown/core/src/models/user/Config";
import { useDataset } from "../../contexts/DatasetContext";
import { ClientState, useLolClient } from "../../contexts/LolClientContext";
import { useMastery } from "../../contexts/MasteryContext";
import { useUpdater } from "../../contexts/UpdaterContext";
import { useUser } from "../../contexts/UserContext";
import { tooltip } from "../../directives/tooltip";
import { useMedia } from "../../hooks/useMedia";
import { formatAccountRiotId } from "../../utils/masteryComfort";
import { cn } from "../../utils/style";
import { ButtonGroup } from "../common/ButtonGroup";
import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";
import { Switch } from "../common/Switch";
import { ChampionIcon } from "../icons/ChampionIcon";
// eslint-disable-next-line
tooltip;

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

function formatCompactAgo(timestampMs: number) {
    if (!Number.isFinite(timestampMs) || timestampMs <= 0) return "never";
    const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
    if (diffSec < 60) return "just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    return `${diffDays}d ago`;
}

export default function SettingsDialog() {
    const { isDesktop } = useMedia();
    const { dataset } = useDataset();
    const { config, setConfig } = useUser();
    const { clientState } = useLolClient();
    const {
        accounts,
        mutedChampionKeys,
        unmuteChampionComfort,
        isAddingAccount,
        isAccountSyncing,
        addAccountByRiotId,
        addCurrentAccount,
        refreshAccount,
        setAccountEnabled,
        removeAccount,
    } = useMastery();

    const champName = (championKey: string) =>
        dataset()?.championData[championKey]?.name ?? `Champion ${championKey}`;
    const {
        appVersion,
        status: updaterStatus,
        availableVersion,
        downloadProgress,
        errorMessage: updaterError,
        checkForUpdates,
        installUpdate,
    } = useUpdater();

    const [riotIdInput, setRiotIdInput] = createSignal("");
    const [statusBanner, setStatusBanner] = createSignal<{
        tone: "success" | "error";
        message: string;
    } | null>(null);
    const [recentlyRefreshed, setRecentlyRefreshed] = createSignal<Set<string>>(
        new Set(),
    );

    const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();
    onCleanup(() => {
        for (const timer of refreshTimers.values()) {
            clearTimeout(timer);
        }
        refreshTimers.clear();
    });

    const isLcuConnected = () =>
        isDesktop &&
        !config.disableLeagueClientIntegration &&
        (clientState() === ClientState.MainMenu ||
            clientState() === ClientState.InChampSelect);

    const currentAccountDisabledReason = () => {
        if (!isDesktop) {
            return "Available in the Shakedown desktop app.";
        }
        if (config.disableLeagueClientIntegration) {
            return "League Client integration is disabled.";
        }
        if (!isLcuConnected()) {
            return "League Client not connected.";
        }
        return undefined;
    };

    const favoritesBehaviorOptions: ReadonlyArray<{
        value: boolean;
        label: string;
    }> = [
        { value: false, label: "Highlight Only" },
        { value: true, label: "Pin to Top" },
    ];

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

    const markRefreshedBriefly = (puuid: string) => {
        const prevTimer = refreshTimers.get(puuid);
        if (prevTimer !== undefined) clearTimeout(prevTimer);

        setRecentlyRefreshed((prev) => {
            const next = new Set(prev);
            next.add(puuid);
            return next;
        });

        const timer = setTimeout(() => {
            refreshTimers.delete(puuid);
            setRecentlyRefreshed((prev) => {
                const next = new Set(prev);
                next.delete(puuid);
                return next;
            });
        }, 1500);
        refreshTimers.set(puuid, timer);
    };

    const handleAddByRiotId = async () => {
        if (isAddingAccount()) return;
        setStatusBanner(null);
        const result = await addAccountByRiotId(riotIdInput());
        if (result.ok) {
            const label = formatAccountRiotId(result.account);
            setRiotIdInput("");
            setStatusBanner({
                tone: "success",
                message: `Verified ${label} · ${result.championCount} champions synced`,
            });
        } else {
            setStatusBanner({
                tone: "error",
                message: result.error,
            });
        }
    };

    const handleAddCurrentAccount = async () => {
        if (isAddingAccount() || !isLcuConnected()) return;
        setStatusBanner(null);
        const result = await addCurrentAccount();
        if (result.ok) {
            const label = formatAccountRiotId(result.account);
            setStatusBanner({
                tone: "success",
                message: `Verified ${label} · ${result.championCount} champions synced`,
            });
        } else {
            setStatusBanner({
                tone: "error",
                message: result.error,
            });
        }
    };

    const handleRefreshAccount = async (puuid: string) => {
        if (isAccountSyncing(puuid)) return;
        const result = await refreshAccount(puuid);
        if (result.ok) {
            markRefreshedBriefly(puuid);
        }
    };

    return (
        <DialogContent class="max-w-[520px]">
            <DialogHeader>
                <DialogTitle>Settings</DialogTitle>
            </DialogHeader>

            <div class="flex flex-col gap-5">
                {/* Mastery Comfort (SR) */}
                <div class="flex flex-col gap-4 pb-4 border-b border-white/[0.06]">
                    <span class="text-xs font-medium text-zinc-400">
                        Mastery Comfort (SR)
                    </span>

                    <div class="flex items-center justify-between gap-4">
                        <SettingRowText
                            title="Mastery Comfort"
                            description="Factors your champion mastery & recent play into SR Draft rankings (10k+ points, decays to 0% after 6 months inactive)."
                        />
                        <Switch
                            checked={config.masteryComfortEnabled}
                            aria-label="Enable Mastery Comfort"
                            onChange={(checked) =>
                                setConfig({
                                    masteryComfortEnabled: checked,
                                })
                            }
                        />
                    </div>

                    <div class="flex flex-col gap-2">
                        <SettingRowText
                            title="Favorites Behavior"
                            description="Control whether starred champions stay highlighted in place or pin to the top."
                        />
                        <ButtonGroup
                            options={favoritesBehaviorOptions}
                            size="sm"
                            selected={config.showFavouritesAtTop}
                            onChange={(v) =>
                                setConfig({
                                    showFavouritesAtTop: v,
                                })
                            }
                            class="w-full [&>button]:flex-1 [&>button]:whitespace-nowrap"
                        />
                    </div>

                    {/* Linked Accounts */}
                    <div class="flex flex-col gap-2.5">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-[14px] font-medium text-zinc-100 leading-snug">
                                Linked Accounts
                            </span>
                            <span class="text-[11px] text-zinc-400 tabular-nums">
                                {accounts().length}{" "}
                                {accounts().length === 1
                                    ? "account"
                                    : "accounts"}
                            </span>
                        </div>

                        <div class="flex flex-col sm:flex-row gap-2">
                            <input
                                type="text"
                                value={riotIdInput()}
                                onInput={(e) =>
                                    setRiotIdInput(e.currentTarget.value)
                                }
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        void handleAddByRiotId();
                                    }
                                }}
                                placeholder="GameName#TAG"
                                aria-label="Riot ID"
                                class="h-8 flex-1 min-w-0 rounded-lg bg-[#0D0F14] border border-white/[0.11] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-blue-500/70 transition-colors"
                            />
                            <button
                                type="button"
                                disabled={isAddingAccount()}
                                onClick={() => void handleAddByRiotId()}
                                class="h-8 px-3 rounded-lg bg-[#1F2430] hover:bg-white/[0.08] border border-white/[0.11] text-xs font-medium text-zinc-100 transition-colors whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none shrink-0"
                            >
                                {isAddingAccount()
                                    ? "Checking…"
                                    : "Add & Verify"}
                            </button>
                            <div
                                class="shrink-0"
                                // @ts-ignore
                                use:tooltip={{
                                    content: () =>
                                        currentAccountDisabledReason() ?? "",
                                }}
                            >
                                <button
                                    type="button"
                                    disabled={
                                        isAddingAccount() || !isLcuConnected()
                                    }
                                    onClick={() =>
                                        void handleAddCurrentAccount()
                                    }
                                    class="h-8 w-full sm:w-auto px-3 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.06] text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none"
                                >
                                    Add Current Account
                                </button>
                            </div>
                        </div>

                        <Show when={statusBanner()}>
                            {(banner) => (
                                <div
                                    class={cn(
                                        "text-xs leading-snug px-2.5 py-1.5 rounded-lg",
                                        banner().tone === "success"
                                            ? "bg-emerald-500/10 text-emerald-400"
                                            : "bg-rose-500/10 text-rose-400",
                                    )}
                                >
                                    {banner().message}
                                </div>
                            )}
                        </Show>

                        <div class="rounded-xl bg-[#0D0F14] border border-white/[0.06] divide-y divide-white/[0.06]">
                            <Show
                                when={accounts().length > 0}
                                fallback={
                                    <div class="px-3.5 py-3 text-xs text-zinc-400 leading-snug">
                                        No accounts linked yet. Add your main or
                                        smurf accounts via the local League
                                        Client to enable Mastery Comfort.
                                    </div>
                                }
                            >
                                <For each={accounts()}>
                                    {(account) => {
                                        const champCount = () =>
                                            Object.keys(account.champions ?? {})
                                                .length;
                                        const syncing = () =>
                                            isAccountSyncing(account.puuid);
                                        const refreshed = () =>
                                            recentlyRefreshed().has(
                                                account.puuid,
                                            );
                                        const riotId = () =>
                                            formatAccountRiotId(account);

                                        return (
                                            <div class="px-3.5 py-2.5 flex items-center justify-between gap-3">
                                                <div class="flex flex-col gap-0.5 min-w-0">
                                                    <span
                                                        class={cn(
                                                            "text-[13px] font-medium truncate",
                                                            account.enabled
                                                                ? "text-zinc-100"
                                                                : "text-zinc-400",
                                                        )}
                                                    >
                                                        {riotId()}
                                                    </span>
                                                    <Show
                                                        when={
                                                            account.lastSyncError
                                                        }
                                                        fallback={
                                                            <span class="text-[11px] text-zinc-400 tabular-nums truncate">
                                                                {champCount()}{" "}
                                                                champs · synced{" "}
                                                                {formatCompactAgo(
                                                                    account.lastSyncedAt,
                                                                )}
                                                            </span>
                                                        }
                                                    >
                                                        {(errMsg) => (
                                                            <span
                                                                class="text-[11px] text-amber-400/90 tabular-nums truncate cursor-default"
                                                                // @ts-ignore
                                                                use:tooltip={{
                                                                    content:
                                                                        () =>
                                                                            errMsg(),
                                                                }}
                                                            >
                                                                Cached ·{" "}
                                                                {formatCompactAgo(
                                                                    account.lastSyncedAt,
                                                                )}
                                                            </span>
                                                        )}
                                                    </Show>
                                                </div>

                                                <div class="flex items-center gap-2 shrink-0">
                                                    <Switch
                                                        checked={
                                                            account.enabled
                                                        }
                                                        aria-label={`Enable ${riotId()}`}
                                                        onChange={(checked) =>
                                                            setAccountEnabled(
                                                                account.puuid,
                                                                checked,
                                                            )
                                                        }
                                                    />
                                                    <button
                                                        type="button"
                                                        aria-label={`Refresh ${riotId()}`}
                                                        disabled={syncing()}
                                                        onClick={() =>
                                                            void handleRefreshAccount(
                                                                account.puuid,
                                                            )
                                                        }
                                                        class={cn(
                                                            "w-7 h-7 rounded-md inline-flex items-center justify-center transition-colors disabled:opacity-50",
                                                            refreshed()
                                                                ? "text-emerald-400 bg-emerald-500/10"
                                                                : "text-zinc-400 hover:text-zinc-100 hover:bg-[#1F2430]",
                                                        )}
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            content: () =>
                                                                refreshed()
                                                                    ? "Synced"
                                                                    : "Refresh mastery",
                                                        }}
                                                    >
                                                        <Icon
                                                            path={
                                                                refreshed()
                                                                    ? check
                                                                    : arrowPath
                                                            }
                                                            class={cn(
                                                                "w-3.5 h-3.5",
                                                                syncing() &&
                                                                    "animate-spin",
                                                            )}
                                                        />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        aria-label={`Remove ${riotId()}`}
                                                        onClick={() =>
                                                            removeAccount(
                                                                account.puuid,
                                                            )
                                                        }
                                                        class="w-7 h-7 rounded-md inline-flex items-center justify-center text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            content:
                                                                "Remove account",
                                                        }}
                                                    >
                                                        <Icon
                                                            path={trash}
                                                            class="w-3.5 h-3.5"
                                                        />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    }}
                                </For>
                            </Show>
                        </div>
                    </div>

                    <Show when={mutedChampionKeys().size > 0}>
                        <div class="flex flex-col gap-2">
                            <span class="text-[14px] font-medium text-zinc-100 leading-snug">
                                Ignored Champions
                            </span>
                            <div class="flex flex-wrap gap-1.5">
                                <For each={[...mutedChampionKeys()]}>
                                    {(champKey) => (
                                        <button
                                            type="button"
                                            aria-label={`Restore Mastery Comfort for ${champName(champKey)}`}
                                            onClick={() =>
                                                unmuteChampionComfort(champKey)
                                            }
                                            class="inline-flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs text-zinc-200 transition-colors"
                                            // @ts-ignore
                                            use:tooltip={{
                                                content:
                                                    "Click to restore Mastery Comfort",
                                            }}
                                        >
                                            <ChampionIcon
                                                championKey={champKey}
                                                size={18}
                                                class="rounded-sm shrink-0"
                                            />
                                            <span class="truncate max-w-[120px]">
                                                {champName(champKey)}
                                            </span>
                                            <Icon
                                                path={xMark}
                                                class="w-3 h-3 text-zinc-400 shrink-0"
                                            />
                                        </button>
                                    )}
                                </For>
                            </div>
                        </div>
                    </Show>
                </div>

                {/* Draft & UI Preferences */}
                <div class="flex flex-col divide-y divide-white/[0.06]">
                    <div class="pb-4 flex items-center justify-between gap-4">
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
