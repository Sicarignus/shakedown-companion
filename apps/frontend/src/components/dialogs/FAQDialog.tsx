import { For, type JSXElement } from "solid-js";
import { useMedia } from "../../hooks/useMedia";
import { openExternalUrl } from "../../utils/sites";
import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "../../utils/stabilize";
import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";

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
            class="underline text-blue-300 hover:text-blue-200 transition-colors"
            onClick={(e) => {
                e.preventDefault();
                openExternalUrl(props.href, props.isDesktop);
            }}
        >
            {props.label}
        </a>
    );
}

export function FAQDialog() {
    const { isDesktop } = useMedia();
    const thresholdLabel = LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString();

    const faqItems: FaqItem[] = [
        {
            question: "How does Draft Score & pick ranking work?",
            answer: () => (
                <p>
                    Draft Score estimates each team&apos;s expected win probability
                    around a <strong>50.0%</strong> baseline by combining in
                    log-odds space: individual champion role strength (adjusted
                    for tier winrate &amp; pickrate meta presence), 5v5
                    lane/cross-lane matchups, allied duo synergies, and optional
                    blind-pick safety. You can tune the Meta vs. Pocket balance
                    or open live sliders under <strong>Settings &rarr; Meta focus</strong>.
                </p>
            ),
        },
        {
            question: `What does 30D Stabilize (< ${thresholdLabel} games) do?`,
            answer: () => (
                <p>
                    Right after a League patch, low-pick champions or flex roles
                    often lack enough current-patch games. When{" "}
                    <strong>30D Stabilize</strong> in the top header is ON,
                    draft winrates blend in 30-day data smoothly by sample size,
                    and champion builds/runes fall back to 30-day snapshots
                    whenever current-patch sample size is{" "}
                    <strong>&lt; {thresholdLabel} games</strong> (marked clearly
                    with <strong>30D</strong>, <strong>30D DATA</strong>, or{" "}
                    <strong>30D BLEND</strong> badges). When turned OFF,
                    Shakedown strictly displays current-patch data and surfaces a
                    proactive amber banner if any drafted pick drops below{" "}
                    {thresholdLabel} games.
                </p>
            ),
        },
        {
            question: "How are Builds, Runes, Lv 1–6 Skills & Support Upgrades selected?",
            answer: () => (
                <p>
                    All build paths come empirically from Lolalytics{" "}
                    <code>build-itemset</code> ranked Emerald+ matches
                    (preserving exact purchase order, excluding Mejai&apos;s and
                    mutual shop conflicts): <strong>POPULAR</strong> is #1
                    pickrate, <strong>HIGHEST WR</strong> uses a Bayesian-weighted
                    score (requires &ge;1% pickrate and strictly higher raw WR
                    than Popular), and rows <strong>#3&ndash;#5</strong> sort by
                    games descending. You also get interactive rune pages,
                    summoner pairs, starter sets, boots, Support Quest upgrades,
                    a Lv 1&ndash;6 opening skill order, and up to 12 situational
                    4th/5th items. In-game Situational slots automatically hide
                    items you already own or cannot co-purchase.
                </p>
            ),
        },
        {
            question: "How do Auto Phase Switching & the Ingame tab work?",
            answer: () => (
                <>
                    <p>
                        When linked to the League Client, Shakedown follows your
                        match automatically:
                    </p>
                    <ul class="list-disc pl-5 mt-1.5 space-y-1 text-neutral-300">
                        <li>
                            <strong>Champ Select:</strong> Switches to{" "}
                            <strong>Builds</strong> once when your own champion
                            locks in (defaulting to your champ, or preserving any
                            teammate/champ lookup you pick).
                        </li>
                        <li>
                            <strong>Loading Screen:</strong> Opens{" "}
                            <strong>Draft Analysis</strong> and syncs official
                            Riot lane assignments for flex picks automatically.
                        </li>
                        <li>
                            <strong>Live Game (Late-Join Ready):</strong>{" "}
                            Transitions to the full-width{" "}
                            <strong>Ingame</strong> dashboard (even if opened
                            mid-game) featuring live{" "}
                            <strong>Enemy Cooldowns</strong>,{" "}
                            <strong>Match Brief</strong> counter callouts &amp;
                            damage split, and your team&apos;s{" "}
                            <strong>Builds</strong>. Use the{" "}
                            <strong>Full / R-Only</strong> toggle in Enemy
                            Cooldowns to collapse rows to enemy ultimates only.
                        </li>
                    </ul>
                </>
            ),
        },
        {
            question: "Do I need a Riot API key for live Enemy Cooldowns?",
            answer: () => (
                <p>
                    No &mdash; Enemy Cooldowns work out of the box using live
                    items, Hextech Drakes (+5 Ability Haste each), and
                    role-aware Q/W/E/R rank inference (with manual{" "}
                    <code>-</code>/<code>+</code> rank adjustments). Optionally,
                    adding a Riot API key under{" "}
                    <strong>Settings &rarr; Live Runes (Riot API)</strong> lets
                    Shakedown pull enemy haste runes (Transcendence, Ability Haste
                    Shard, Legend: Haste, Ultimate Hunter) at match start and
                    switches the status pill from{" "}
                    <strong>Items + Drakes</strong> to{" "}
                    <strong>Runes: Active</strong>.
                </p>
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
                    CommunityDragon spell/charge/item metadata, and updated every 6
                    hours via automated GitHub Actions. Shakedown builds on the
                    open-source{" "}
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
        <DialogContent class="max-w-3xl">
            <DialogHeader>
                <DialogTitle>FAQ &amp; Methodology</DialogTitle>
            </DialogHeader>

            <div class="flex flex-col gap-3 max-h-[70vh] overflow-y-auto pr-1">
                <For each={faqItems}>
                    {(item) => (
                        <section class="rounded-lg border border-white/10 bg-neutral-900/75 p-3.5">
                            <h3 class="text-lg uppercase tracking-wide text-neutral-100 leading-snug">
                                {item.question}
                            </h3>
                            <div class="mt-1.5 text-sm font-body text-neutral-300 leading-relaxed space-y-1.5">
                                {item.answer()}
                            </div>
                        </section>
                    )}
                </For>
            </div>
        </DialogContent>
    );
}
