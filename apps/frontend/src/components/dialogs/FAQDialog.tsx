import { For, type JSXElement, Show, createSignal } from "solid-js";
import { useMedia } from "../../hooks/useMedia";
import { openExternalUrl } from "../../utils/sites";
import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "../../utils/stabilize";
import { cn } from "../../utils/style";
import {
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "../common/Dialog";

type FaqItem = {
    question: string;
    answer: () => JSXElement;
};

function ExternalLink(props: {
    href: string;
    label: string;
    isDesktop: boolean;
}) {
    return (
        <a
            href={props.href}
            class="underline text-blue-400 hover:text-blue-300 transition-colors"
            onClick={(e) => {
                e.preventDefault();
                openExternalUrl(props.href, props.isDesktop);
            }}
        >
            {props.label}
        </a>
    );
}

export function FAQDialog(props: { onOpenQuickGuide?: () => void }) {
    const { isDesktop } = useMedia();
    const thresholdLabel = LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString();
    const [openIndex, setOpenIndex] = createSignal<number | null>(0);

    const faqItems: FaqItem[] = [
        {
            question: "How does Draft Score & pick ranking work?",
            answer: () => (
                <p>
                    Draft Score estimates each team&apos;s calibrated win
                    probability around a <strong class="text-zinc-100">50.0%</strong>{" "}
                    zero-sum baseline using a single out-of-sample model
                    validated on 51,000+ ranked Emerald+ matches. It combines
                    Empirical-Bayes stabilized champion strength, zero-sum
                    calibrated 5v5 matchups &amp; duo synergies, blind-pick CVaR
                    safety while lane opponents remain unknown, and an
                    early/mid/late game-length scaling curve.
                </p>
            ),
        },
        {
            question: `How does automatic 30D Stabilization (< ${thresholdLabel} games) work?`,
            answer: () => (
                <p>
                    Right after a patch, low-pick champions or flex roles often
                    lack enough current-patch games. Automatic{" "}
                    <strong class="text-zinc-100">30D Stabilization</strong>{" "}
                    blends 30-day baseline stability into draft winrates by
                    sample size, and switches champion builds and runes to
                    30-day snapshots whenever current-patch sample size is{" "}
                    <strong class="text-zinc-100">
                        &lt; {thresholdLabel} games
                    </strong>{" "}
                    (marked with subtle <strong class="text-zinc-100">30D</strong>,{" "}
                    <strong class="text-zinc-100">30D Data</strong>, and{" "}
                    <strong class="text-zinc-100">30D Blend</strong> badges).
                </p>
            ),
        },
        {
            question:
                "How are Builds, Runes, Lv 1–11 Skills & Anomalies selected?",
            answer: () => (
                <p>
                    Build paths come empirically from ranked Emerald+ matches
                    (preserving exact purchase order and excluding Mejai&apos;s).
                    All 5 rows sort strictly by pickrate descending (tie-broken
                    by games descending), and{" "}
                    <strong class="text-zinc-100">Best WR</strong> highlights
                    the highest raw winrate among qualified builds (&ge; 1%
                    pickrate or &ge; 300 games) at its natural pickrate slot
                    (or combined as{" "}
                    <strong class="text-zinc-100">Popular · Best WR</strong> on
                    row 1). Skill strips track{" "}
                    <strong class="text-zinc-100">Lv 1–11</strong> with
                    automatic split-max callouts (such as{" "}
                    <code class="text-amber-300">3× Q → W Max</code>) and exact
                    pivot level markers, alongside qualified{" "}
                    <strong class="text-zinc-100">Alt Max</strong> alternatives.
                    During live games, owned Core, Boot, Starter, Support, and
                    Situational items remain visible and receive an emerald
                    checkmark badge.
                </p>
            ),
        },
        {
            question: "How does Auto Phase Switching work during matches?",
            answer: () => (
                <>
                    <p>
                        Shakedown streamlines live play across{" "}
                        <strong class="text-zinc-100">Draft</strong>,{" "}
                        <strong class="text-zinc-100">Analysis</strong>,{" "}
                        <strong class="text-zinc-100">Builds</strong>, and{" "}
                        <strong class="text-zinc-100">History</strong> without
                        requiring any Riot API key:
                    </p>
                    <ul class="list-disc pl-5 mt-2 space-y-1 text-zinc-300">
                        <li>
                            <strong class="text-zinc-100">Champ Select:</strong>{" "}
                            Hovered ally picks are included automatically, and
                            the app switches to{" "}
                            <strong class="text-zinc-100">Builds</strong> once
                            your champion locks in; other allies locking in
                            will not pull you off the{" "}
                            <strong class="text-zinc-100">Builds</strong> tab.
                        </li>
                        <li>
                            <strong class="text-zinc-100">
                                Loading Screen:
                            </strong>{" "}
                            Opens{" "}
                            <strong class="text-zinc-100">Analysis</strong> and
                            syncs official Riot lane assignments for flex picks.
                        </li>
                        <li>
                            <strong class="text-zinc-100">Live Game:</strong>{" "}
                            Transitions directly to{" "}
                            <strong class="text-zinc-100">Builds</strong> with
                            collapsed Runes &amp; Spells for full-width shop
                            scanning, live inventory tracking, and an optional{" "}
                            <strong class="text-zinc-100">Show Teams</strong>{" "}
                            toggle.
                        </li>
                    </ul>
                </>
            ),
        },
        {
            question: "Where does the data come from & how often does it update?",
            answer: () => (
                <p>
                    Matchup, synergy, winrate, build, rune, and spell statistics
                    are collected from{" "}
                    <ExternalLink
                        href="https://lolalytics.com"
                        label="Lolalytics"
                        isDesktop={isDesktop}
                    />{" "}
                    (Ranked Emerald+), enriched with Riot Data Dragon &amp;
                    CommunityDragon metadata, and updated every 2 hours via
                    automated workflows. Shakedown builds on the open-source{" "}
                    <ExternalLink
                        href="https://github.com/vigovlugt/draftgap"
                        label="DraftGap"
                        isDesktop={isDesktop}
                    />{" "}
                    project.
                </p>
            ),
        },
    ];

    return (
        <DialogContent class="max-w-[580px]">
            <DialogHeader>
                <DialogTitle>FAQ &amp; Methodology</DialogTitle>
            </DialogHeader>

            <div class="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.06] bg-[#101218] max-h-[68vh] overflow-y-auto">
                <For each={faqItems}>
                    {(item, idx) => {
                        const isOpen = () => openIndex() === idx();
                        return (
                            <div>
                                <button
                                    type="button"
                                    aria-expanded={isOpen()}
                                    onClick={() =>
                                        setOpenIndex((curr) =>
                                            curr === idx() ? null : idx(),
                                        )
                                    }
                                    class="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors"
                                >
                                    <span class="text-[14px] font-medium text-zinc-100 leading-snug">
                                        {item.question}
                                    </span>
                                    <svg
                                        viewBox="0 0 20 20"
                                        fill="currentColor"
                                        class={cn(
                                            "w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-150",
                                            isOpen() && "rotate-90 text-zinc-200",
                                        )}
                                        aria-hidden="true"
                                    >
                                        <path
                                            fill-rule="evenodd"
                                            d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
                                            clip-rule="evenodd"
                                        />
                                    </svg>
                                </button>
                                <Show when={isOpen()}>
                                    <div class="px-4 pb-4 text-[13px] text-zinc-300 leading-relaxed space-y-1.5">
                                        {item.answer()}
                                    </div>
                                </Show>
                            </div>
                        );
                    }}
                </For>
            </div>
            <Show when={props.onOpenQuickGuide}>
                <DialogFooter class="flex items-center justify-end pt-1">
                    <button
                        type="button"
                        onClick={() => props.onOpenQuickGuide?.()}
                        class="h-8 px-3 rounded-lg bg-transparent hover:bg-white/[0.06] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-zinc-100 transition-colors"
                    >
                        Open Quick Guide
                    </button>
                </DialogFooter>
            </Show>
        </DialogContent>
    );
}
