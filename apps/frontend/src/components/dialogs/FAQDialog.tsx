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
                    Draft Score estimates each team&apos;s calibrated win
                    probability around a <strong>50.0%</strong> zero-sum
                    baseline using a single out-of-sample model validated on
                    51,000+ ranked Emerald+ matches. It combines Empirical-Bayes
                    stabilized champion strength (with gentle outlier protection
                    below 0.25% pickrate so viable off-meta picks stay ranked
                    honestly), zero-sum calibrated 5v5 matchups &amp; duo
                    synergies, blind-pick CVaR safety while lane opponents remain
                    unknown, and a bucket-calibrated early/mid/late Game-Length
                    scaling curve.
                </p>
            ),
        },
        {
            question: `How does automatic 30D Stabilization (< ${thresholdLabel} games) work?`,
            answer: () => (
                <p>
                    Right after a League patch, low-pick champions or flex roles
                    often lack enough current-patch games. Automatic{" "}
                    <strong>30D Stabilization</strong> is always active: draft
                    winrates smoothly blend in 30-day data by sample size, and
                    champion builds/runes fall back to 30-day snapshots
                    whenever current-patch sample size is{" "}
                    <strong>&lt; {thresholdLabel} games</strong> (marked clearly
                    with passive <strong>30D</strong>, <strong>30D DATA</strong>
                    , and <strong>30D BLEND</strong> badges).
                </p>
            ),
        },
        {
            question: "How are Builds, Runes, Lv 1–11 Skills & Anomalies selected?",
            answer: () => (
                <p>
                    All build paths come empirically from Lolalytics{" "}
                    <code>build-itemset</code> ranked Emerald+ matches
                    (preserving exact purchase order, excluding Mejai&apos;s and
                    mutual shop conflicts): <strong>POPULAR</strong> is #1
                    pickrate, <strong>HIGHEST WR</strong> uses a Bayesian-weighted
                    score (requires &ge;1% pickrate or &ge;300 games, with
                    strictly higher raw WR than Popular), and rows{" "}
                    <strong>#3&ndash;#5</strong> sort by games descending. You
                    also get interactive rune pages, summoner pairs, starter
                    sets, boots, Support Quest upgrades, a{" "}
                    <strong>Lv 1&ndash;11</strong> skill progression strip
                    with automatic <strong>Skill Anomaly</strong> highlights
                    (such as <code>3&times; Q &rarr; W MAX</code> split pauses
                    and <code>2&times; @ LV3</code> spikes with marked pivot
                    levels), qualified{" "}
                    <strong>Alternative Skill-Max Orders</strong> (&ge;5%
                    pickrate and &ge;100 games, highlighting &ge;+1.0% WR
                    options), and up to 12 situational 4th/5th items. In-game
                    Situational slots automatically hide items you already own
                    or cannot co-purchase.
                </p>
            ),
        },
        {
            question: "How does Auto Phase Switching work during matches?",
            answer: () => (
                <>
                    <p>
                        Shakedown streamlines live play into{" "}
                        <strong>Draft</strong>, <strong>Draft Analysis</strong>,{" "}
                        <strong>Builds</strong>, and{" "}
                        <strong>Draft History</strong> (with no external OP.GG
                        links or Riot API key needed):
                    </p>
                    <ul class="list-disc pl-5 mt-1.5 space-y-1 text-neutral-300">
                        <li>
                            <strong>Champ Select:</strong> Automatically switches
                            to <strong>Builds</strong> once when your champion
                            locks in (and again once all allies lock), defaulting
                            to your champion while preserving manual teammate or
                            lookup selections.
                        </li>
                        <li>
                            <strong>Loading Screen:</strong> Opens{" "}
                            <strong>Draft Analysis</strong> and syncs official
                            Riot lane assignments for flex picks automatically.
                        </li>
                        <li>
                            <strong>Live Game (Late-Join Ready):</strong>{" "}
                            Transitions directly to <strong>Builds</strong> with
                            the collapsible <strong>Match Brief</strong>{" "}
                            (tactical comp callouts, enemy damage split &amp;
                            Power Curve) and live inventory item/recipe tracking
                            via the local Riot Live Client Data API (even if
                            opened mid-game).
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
