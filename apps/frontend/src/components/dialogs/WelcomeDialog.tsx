import { For } from "solid-js";
import { Dialog as DialogPrimitives } from "@kobalte/core";
import shakedownLogo from "../../assets/shakedown-logo.png";
import {
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "../common/Dialog";

export const WELCOME_SEEN_STORAGE_KEY = "shakedown_welcome_seen_v1";

export function hasSeenWelcomeGuide(): boolean {
    try {
        return localStorage.getItem(WELCOME_SEEN_STORAGE_KEY) === "true";
    } catch {
        return false;
    }
}

export function markWelcomeGuideSeen(): void {
    try {
        localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, "true");
    } catch {
        // Ignore storage restrictions
    }
}

type WelcomeDialogProps = {
    onClose: () => void;
};

export function WelcomeDialog(props: WelcomeDialogProps) {
    const items = [
        {
            title: "Calibrated 5v5 Math",
            body: "Calculates real team winrates across 51k+ matches, factoring cross-role matchups and synergies — not naive winrate stacking.",
            icon: () => (
                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    class="w-4 h-4 text-sky-400"
                    aria-hidden="true"
                >
                    <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z"
                    />
                </svg>
            ),
        },
        {
            title: "Real Data, No Fake Stats",
            body: (
                <>
                    Actual patch builds, runes, and skill paths for SR, ARAM
                    &amp; Arena — automatically stabilized with 30-day data (
                    <span class="inline-block px-1 py-0.5 rounded text-[10px] font-medium bg-amber-400/10 border border-amber-400/20 text-amber-300/85 leading-none">
                        30D
                    </span>
                    ) under 1,000 games.
                </>
            ),
            icon: () => (
                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    class="w-4 h-4 text-amber-300"
                    aria-hidden="true"
                >
                    <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z"
                    />
                </svg>
            ),
        },
        {
            title: "No Setup, Zero Bloat",
            body: "Automatically connects and syncs to your local League client — no Overwolf, no overlays, no login.",
            icon: () => (
                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    class="w-4 h-4 text-emerald-400"
                    aria-hidden="true"
                >
                    <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="M9.348 14.652a3.75 3.75 0 0 1 0-5.304m5.304 0a3.75 3.75 0 0 1 0 5.304m-7.425 2.121a6.75 6.75 0 0 1 0-9.546m9.546 0a6.75 6.75 0 0 1 0 9.546M5.106 18.894c-3.808-3.807-3.808-9.98 0-13.788m13.788 0c3.808 3.807 3.808 9.98 0 13.788M12 12h.008v.008H12V12Z"
                    />
                </svg>
            ),
        },
    ];

    return (
        <DialogContent class="max-w-[520px] rounded-xl bg-[#14171E] border border-white/[0.08] p-6 gap-4">
            <DialogHeader>
                <div class="flex items-center gap-3">
                    <img
                        src={shakedownLogo}
                        alt="Shakedown"
                        class="w-9 h-9 object-contain shrink-0"
                    />
                    <div class="flex flex-col gap-0.5">
                        <DialogTitle class="text-base font-semibold text-zinc-100">
                            Welcome to Shakedown
                        </DialogTitle>
                        <DialogPrimitives.Description class="text-xs text-zinc-400">
                            Mathematically proven draft edge. Real math. Zero bloat.
                        </DialogPrimitives.Description>
                    </div>
                </div>
            </DialogHeader>

            <div class="rounded-xl bg-[#101218] border border-white/[0.06] divide-y divide-white/[0.05]">
                <For each={items}>
                    {(item) => (
                        <div class="px-4 py-3 flex items-start gap-3">
                            <div class="w-8 h-8 rounded-lg bg-[#171A23] border border-white/[0.08] flex items-center justify-center shrink-0 mt-0.5">
                                {item.icon()}
                            </div>
                            <div class="min-w-0 flex-1 space-y-0.5">
                                <div class="text-[13px] font-medium text-zinc-100 leading-snug">
                                    {item.title}
                                </div>
                                <p class="text-[12.5px] text-zinc-300 leading-relaxed">
                                    {item.body}
                                </p>
                            </div>
                        </div>
                    )}
                </For>
            </div>

            <DialogFooter class="flex items-center justify-end pt-1">
                <button
                    type="button"
                    onClick={() => props.onClose()}
                    class="h-9 px-4 rounded-lg bg-[#3B82F6] hover:bg-blue-500 text-xs font-semibold text-white transition-colors"
                >
                    Get Started
                </button>
            </DialogFooter>
        </DialogContent>
    );
}
