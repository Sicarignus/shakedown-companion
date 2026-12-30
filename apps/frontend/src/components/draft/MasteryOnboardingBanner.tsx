import { Icon } from "solid-heroicons";
import { arrowPath, xMark } from "solid-heroicons/solid";
import { createSignal, Show } from "solid-js";
import { useGameMode } from "../../contexts/GameModeContext";
import { ClientState, useLolClient } from "../../contexts/LolClientContext";
import { useMastery } from "../../contexts/MasteryContext";
import { useUser } from "../../contexts/UserContext";
import { tooltip } from "../../directives/tooltip";
import { useMedia } from "../../hooks/useMedia";
import { cn } from "../../utils/style";
import { hasSeenWelcomeGuide } from "../dialogs/WelcomeDialog";
// eslint-disable-next-line
tooltip;

const MASTERY_NUDGE_DISMISSED_KEY = "shakedown-mastery-nudge-dismissed-v1";

function isNudgeDismissed(): boolean {
    try {
        return localStorage.getItem(MASTERY_NUDGE_DISMISSED_KEY) === "true";
    } catch {
        return false;
    }
}

function persistNudgeDismissed(): void {
    try {
        localStorage.setItem(MASTERY_NUDGE_DISMISSED_KEY, "true");
    } catch {
        // Ignore storage restrictions
    }
}

type Props = {
    isWelcomeOpen?: boolean;
    onOpenSettings?: () => void;
};

export function MasteryOnboardingBanner(props: Props) {
    const { isDesktop } = useMedia();
    const { effectiveMode, isSrAllRandomMode } = useGameMode();
    const { config } = useUser();
    const { clientState } = useLolClient();
    const { accounts, isAddingAccount, addCurrentAccount } = useMastery();

    const [dismissed, setDismissed] = createSignal(isNudgeDismissed());
    const [errorMessage, setErrorMessage] = createSignal<string | null>(null);

    const isLcuConnected = () =>
        isDesktop &&
        !config.disableLeagueClientIntegration &&
        (clientState() === ClientState.MainMenu ||
            clientState() === ClientState.InChampSelect);

    const shouldShow = () =>
        effectiveMode() === "sr" &&
        !isSrAllRandomMode() &&
        accounts().length === 0 &&
        config.masteryComfortEnabled &&
        !dismissed() &&
        !props.isWelcomeOpen &&
        hasSeenWelcomeGuide();

    const handleDismiss = () => {
        persistNudgeDismissed();
        setDismissed(true);
    };

    const handleAddCurrentAccount = async () => {
        if (isAddingAccount() || !isLcuConnected()) return;
        setErrorMessage(null);
        const result = await addCurrentAccount();
        if (!result.ok) {
            setErrorMessage(result.error);
        }
    };

    return (
        <Show when={shouldShow()}>
            <div class="mb-2.5 rounded-xl bg-[#14171E] border border-white/[0.08] px-3.5 py-2.5 flex flex-col gap-2 shrink-0">
                <div class="flex flex-wrap items-center justify-between gap-2.5">
                    <div class="min-w-0 flex-1 text-xs leading-snug">
                        <span class="font-semibold text-zinc-100">
                            Personalize SR Draft rankings
                        </span>
                        <span class="text-zinc-400">
                            {" "}
                            — Link your League account(s) to factor champion
                            mastery &amp; recent play into Draft Scores.
                        </span>
                    </div>

                    <div class="flex items-center gap-1.5 shrink-0">
                        <Show
                            when={isLcuConnected()}
                            fallback={
                                <button
                                    type="button"
                                    onClick={() => props.onOpenSettings?.()}
                                    class="h-7 px-2.5 rounded-lg bg-[#1F2430] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-100 transition-colors whitespace-nowrap"
                                >
                                    Link in Settings
                                </button>
                            }
                        >
                            <button
                                type="button"
                                disabled={isAddingAccount()}
                                onClick={() => void handleAddCurrentAccount()}
                                class="h-7 px-2.5 rounded-lg bg-[#1F2430] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-100 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 disabled:opacity-50 disabled:pointer-events-none"
                            >
                                <Show when={isAddingAccount()}>
                                    <Icon
                                        path={arrowPath}
                                        class={cn("w-3.5 h-3.5 animate-spin")}
                                    />
                                </Show>
                                <span>
                                    {isAddingAccount()
                                        ? "Adding…"
                                        : "Add Current Account"}
                                </span>
                            </button>
                            <button
                                type="button"
                                onClick={() => props.onOpenSettings?.()}
                                class="h-7 px-2.5 rounded-lg hover:bg-white/[0.06] text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors whitespace-nowrap"
                            >
                                Add Smurfs / Settings
                            </button>
                        </Show>

                        <button
                            type="button"
                            aria-label="Dismiss mastery prompt"
                            onClick={handleDismiss}
                            class="w-7 h-7 rounded-lg inline-flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
                            // @ts-ignore
                            use:tooltip={{
                                content: "Dismiss",
                            }}
                        >
                            <Icon path={xMark} class="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                <Show when={errorMessage()}>
                    {(msg) => (
                        <div class="text-[11px] text-rose-400 leading-snug">
                            {msg()}
                        </div>
                    )}
                </Show>
            </div>
        </Show>
    );
}
