import { For, Show, createMemo, createSignal } from "solid-js";
import { summarizeTeamDamageProfile } from "@shakedown/core/src/damage-distribution/damage-distribution";
import {
    computeSmoothedScalingCurve,
    formatSignedDelta,
} from "@shakedown/core/src/draft/analysis-view";
import { mapRiotPositionToRole } from "@shakedown/core/src/draft/history";
import { winrateToRating } from "@shakedown/core/src/rating/ratings";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useGameMode } from "../../../contexts/GameModeContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { tooltip } from "../../../directives/tooltip";
import {
    computeAramTeamDamageBalance,
    toEnemyTeamDamageSummary,
} from "../../../utils/aramBench";
import { resolveDatasetChampionKey } from "../../../utils/loadingRoleSync";
import {
    type MatchCalloutTone,
    buildEnemyMatchCallouts,
} from "../../../utils/matchCallouts";
import { getRatingClass } from "../../../utils/rating";
import {
    analyzeScalingCurve,
    getScalingBadgeClasses,
} from "../../../utils/scalingCurve";
import { cn } from "../../../utils/style";
import { ScalingChart } from "../analysis/ScalingChart";
// eslint-disable-next-line
tooltip;

const CALLOUT_DOT_STYLES: Record<MatchCalloutTone, string> = {
    amber: "bg-amber-400",
    sky: "bg-sky-400",
    emerald: "bg-emerald-400",
    orange: "bg-orange-400",
    rose: "bg-rose-400",
    purple: "bg-purple-400",
    neutral: "bg-emerald-400",
};

const MATCH_BRIEF_COLLAPSED_STORAGE_KEY = "shakedown-match-brief-collapsed";

function readCollapsedPreference() {
    try {
        return localStorage.getItem(MATCH_BRIEF_COLLAPSED_STORAGE_KEY) === "true";
    } catch {
        return false;
    }
}

export function MatchBriefCard() {
    const { dataset, dataset30Days, aramDataset, aramDataset30Days, staticGameData } =
        useDataset();
    const { effectiveMode } = useGameMode();
    const { snapshot } = useLiveGame();
    const { opponentTeam } = useDraft();
    const { allyTeamComp, opponentTeamComp, allyDraftAnalysis } =
        useDraftAnalysis();
    const [collapsed, setCollapsed] = createSignal(readCollapsedPreference());

    const isAramMode = () => effectiveMode() === "aram";

    const toggleCollapsed = () => {
        const next = !collapsed();
        setCollapsed(next);
        try {
            localStorage.setItem(
                MATCH_BRIEF_COLLAPSED_STORAGE_KEY,
                next ? "true" : "false",
            );
        } catch {
            // Ignore storage restriction
        }
    };

    const enemyRoster = createMemo(() => {
        const champData = isAramMode()
            ? (aramDataset()?.championData ??
              aramDataset30Days()?.championData ??
              dataset()?.championData)
            : dataset()?.championData;
        if (!champData) return [];
        const staticChamps = staticGameData()?.champions;

        const snap = snapshot();
        const inputs: {
            championKey: string;
            role: ReturnType<typeof mapRiotPositionToRole> | null;
            alias: string;
            displayName: string;
        }[] = [];

        if (snap.activePlayerTeam && snap.players.length > 0) {
            for (const p of snap.players) {
                if (p.team === snap.activePlayerTeam) continue;
                const key = resolveDatasetChampionKey(p, champData);
                if (!key) continue;
                const champ = champData[key];
                const alias =
                    staticChamps?.[key]?.alias ?? champ?.id ?? p.championName;
                inputs.push({
                    championKey: key,
                    role: isAramMode()
                        ? null
                        : (mapRiotPositionToRole(p.position) ?? null),
                    alias,
                    displayName: champ ? champ.name : p.championName,
                });
            }
        }

        if (inputs.length === 0) {
            for (const slot of opponentTeam) {
                if (!slot.championKey || slot.hovered) continue;
                const champ = champData[slot.championKey];
                if (!champ) continue;
                inputs.push({
                    championKey: slot.championKey,
                    role: isAramMode() ? null : (slot.role ?? null),
                    alias: staticChamps?.[slot.championKey]?.alias ?? champ.id,
                    displayName: champ.name,
                });
            }
        }

        return inputs;
    });

    const enemyDamageSummary = createMemo(() => {
        const roster = enemyRoster();
        if (roster.length === 0) return undefined;

        if (isAramMode()) {
            const balance = computeAramTeamDamageBalance(
                roster.map((r) => r.championKey),
                aramDataset(),
                aramDataset30Days(),
            );
            return balance.validChampions > 0
                ? toEnemyTeamDamageSummary(balance)
                : undefined;
        }

        const currDataset = dataset();
        if (!currDataset) return undefined;
        return summarizeTeamDamageProfile(roster, currDataset, dataset30Days());
    });

    const matchCallouts = createMemo(() =>
        buildEnemyMatchCallouts(enemyRoster(), enemyDamageSummary()),
    );

    const hasValid5v5Teams = createMemo(
        () =>
            !isAramMode() &&
            allyTeamComp().size >= 3 &&
            opponentTeamComp().size >= 3 &&
            allyDraftAnalysis() !== undefined,
    );

    const scalingCurve = createMemo(() => {
        if (isAramMode() || !hasValid5v5Teams()) return undefined;
        return computeSmoothedScalingCurve(
            allyTeamComp(),
            opponentTeamComp(),
            dataset30Days(),
            dataset(),
            allyDraftAnalysis()?.draftScore ?? 50,
        );
    });

    const physPct = () =>
        Math.round((enemyDamageSummary()?.physicalShare ?? 0) * 100);
    const magicPct = () =>
        Math.round((enemyDamageSummary()?.magicShare ?? 0) * 100);
    const truePct = () =>
        Math.max(0, 100 - physPct() - magicPct());

    const allyScore = () => allyDraftAnalysis()?.draftScore ?? 50;
    const netDelta = () => allyScore() - 50;

    const primaryDiagnosis = () => matchCallouts()[0];
    const secondaryTags = () => matchCallouts().slice(1, 3);

    return (
        <section class="bg-[#101218] border border-white/[0.06] rounded-xl overflow-hidden min-w-0 shrink-0">
            {/* Header */}
            <div
                class={cn(
                    "px-4 py-2 flex flex-wrap items-center justify-between gap-2 min-w-0",
                    !collapsed() && "border-b border-white/[0.06]",
                )}
            >
                <div class="flex items-center gap-2.5 flex-wrap min-w-0">
                    <h2 class="text-sm font-semibold text-zinc-100 truncate">
                        Match Brief
                    </h2>
                    <Show
                        when={!isAramMode()}
                        fallback={
                            <span class="px-2 py-0.5 rounded bg-[#142033] border border-sky-400/35 text-[11px] font-medium text-sky-200 leading-none">
                                ARAM
                            </span>
                        }
                    >
                        <span
                            data-tooltip-delay="100"
                            class="px-2 py-0.5 rounded text-[11px] font-medium text-amber-300/85 bg-amber-400/10 border border-amber-400/20 leading-none cursor-default"
                            // @ts-ignore
                            use:tooltip={{
                                placement: "top",
                                content: () => (
                                    <span class="block max-w-xs text-xs text-zinc-100 leading-snug">
                                        Automatic 30D Blend applies
                                        sample-weighted 30-day stabilization for
                                        small current-patch samples (&lt; 1,000
                                        games).
                                    </span>
                                ),
                            }}
                        >
                            30D Blend
                        </span>
                    </Show>
                </div>

                <div class="flex items-center gap-2 ml-auto shrink-0">
                    <Show when={hasValid5v5Teams()}>
                        <div class="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#171A23] border border-white/[0.08] text-xs tabular-nums">
                            <span class="text-zinc-400 hidden sm:inline">
                                Draft Verdict
                            </span>
                            <span
                                class={cn(
                                    "font-semibold",
                                    getRatingClass(
                                        winrateToRating(allyScore() / 100),
                                    ),
                                )}
                            >
                                {allyScore().toFixed(1)}%
                            </span>
                            <span
                                class={cn(
                                    "text-[11px] font-medium",
                                    Math.abs(netDelta()) < 0.15
                                        ? "text-zinc-400"
                                        : netDelta() > 0
                                          ? "text-blue-400"
                                          : "text-red-400",
                                )}
                            >
                                {Math.abs(netDelta()) < 0.15
                                    ? "Even"
                                    : `${netDelta() > 0 ? "Ally" : "Opp"} +${Math.abs(netDelta()).toFixed(1)}%`}
                            </span>
                        </div>
                    </Show>

                    <button
                        type="button"
                        onClick={toggleCollapsed}
                        class="h-7 px-2.5 rounded-md bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs font-medium text-zinc-300 transition-colors shrink-0"
                    >
                        {collapsed() ? "Show ▾" : "Hide ▴"}
                    </button>
                </div>
            </div>

            {/* Match Brief Content (3 segments in SR, 2 segments in ARAM) */}
            <Show when={!collapsed()}>
                <div
                    class={cn(
                        "grid grid-cols-1 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]",
                        isAramMode() ? "lg:grid-cols-2" : "lg:grid-cols-3",
                    )}
                >
                    {/* Segment 1: Calm Team Diagnosis */}
                    <div class="px-4 py-2.5 flex flex-col justify-center gap-1 min-w-0">
                        <span class="text-[11px] font-medium text-zinc-400">
                            Opponent Composition
                        </span>
                        <Show
                            when={primaryDiagnosis()}
                            fallback={
                                <div class="flex items-center gap-2">
                                    <span class="w-2 h-2 rounded-full bg-zinc-500 shrink-0" />
                                    <span class="text-xs font-medium text-zinc-300">
                                        Waiting for enemy picks
                                    </span>
                                </div>
                            }
                        >
                            {(diag) => (
                                <>
                                    <div class="flex items-center gap-2 min-w-0">
                                        <span
                                            class={cn(
                                                "w-2 h-2 rounded-full shrink-0",
                                                CALLOUT_DOT_STYLES[diag().tone],
                                            )}
                                        />
                                        <span class="text-[13px] font-semibold text-zinc-100 truncate">
                                            {diag().title}
                                        </span>
                                        <span class="text-[11px] font-medium text-zinc-400 tabular-nums shrink-0">
                                            · {diag().badge}
                                        </span>
                                    </div>
                                    <p class="text-xs text-zinc-400 leading-snug truncate">
                                        {diag().buyHint}
                                        <Show when={diag().champions}>
                                            <span class="text-zinc-500">
                                                {" "}
                                                · {diag().champions}
                                            </span>
                                        </Show>
                                    </p>
                                    <Show when={secondaryTags().length > 0}>
                                        <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                                            <For each={secondaryTags()}>
                                                {(tag) => (
                                                    <span
                                                        class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#171A23] border border-white/[0.06] text-[11px] text-zinc-300"
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            content: () =>
                                                                `${tag.buyHint}${tag.champions ? ` (${tag.champions})` : ""}`,
                                                        }}
                                                    >
                                                        <span
                                                            class={cn(
                                                                "w-1.5 h-1.5 rounded-full shrink-0",
                                                                CALLOUT_DOT_STYLES[
                                                                    tag.tone
                                                                ],
                                                            )}
                                                        />
                                                        {tag.title}
                                                    </span>
                                                )}
                                            </For>
                                        </div>
                                    </Show>
                                </>
                            )}
                        </Show>
                    </div>

                    {/* Segment 2: Enemy Damage Profile */}
                    <div class="px-4 py-2.5 flex flex-col justify-center gap-1.5 min-w-0">
                        <Show
                            when={
                                enemyDamageSummary() &&
                                enemyDamageSummary()!.validChampions > 0
                            }
                            fallback={
                                <div class="text-xs text-zinc-500">
                                    Enemy damage split appears once champions
                                    are picked.
                                </div>
                            }
                        >
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <span class="text-[11px] font-medium text-zinc-400">
                                    Enemy Damage Profile
                                </span>
                                <div class="flex items-center gap-2.5 text-xs font-medium tabular-nums">
                                    <span class="text-amber-300">
                                        Phys {physPct()}%
                                    </span>
                                    <span class="text-indigo-300">
                                        Magic {magicPct()}%
                                    </span>
                                    <span class="text-zinc-200">
                                        True {truePct()}%
                                    </span>
                                </div>
                            </div>
                            <div class="h-1.5 w-full rounded-full overflow-hidden bg-[#171A23] flex">
                                <Show when={physPct() > 0}>
                                    <div
                                        class="h-full bg-amber-400 transition-[width] duration-300"
                                        style={{ width: `${physPct()}%` }}
                                    />
                                </Show>
                                <Show when={magicPct() > 0}>
                                    <div
                                        class="h-full bg-indigo-400 transition-[width] duration-300"
                                        style={{ width: `${magicPct()}%` }}
                                    />
                                </Show>
                                <Show when={truePct() > 0}>
                                    <div
                                        class="h-full bg-zinc-200 transition-[width] duration-300"
                                        style={{ width: `${truePct()}%` }}
                                    />
                                </Show>
                            </div>
                        </Show>
                    </div>

                    {/* Segment 3: Mini Power Curve (SR only) */}
                    <Show when={!isAramMode()}>
                        <div class="px-4 py-2.5 flex flex-col justify-center gap-1 min-w-0">
                        <Show
                            when={scalingCurve()}
                            fallback={
                                <div class="text-xs text-zinc-500">
                                    Power curve requires at least 3 picks per
                                    team.
                                </div>
                            }
                        >
                            {(curve) => {
                                const tempo = () => curve().tempoCallout;
                                const summary = createMemo(() =>
                                    analyzeScalingCurve(curve()),
                                );
                                const deltaText = (v: number) =>
                                    `${formatSignedDelta(v, 1)}%`;
                                return (
                                    <>
                                        <div class="flex items-center justify-between gap-2 text-[11px] flex-wrap">
                                            <div class="flex items-center gap-1.5 min-w-0">
                                                <span class="font-medium text-zinc-400">
                                                    Early &rarr; Late
                                                </span>
                                                <span
                                                    class={cn(
                                                        "px-1.5 py-0.5 rounded border text-[10px] font-medium tabular-nums leading-none whitespace-nowrap",
                                                        getScalingBadgeClasses(
                                                            summary().badgeTone,
                                                        ),
                                                    )}
                                                >
                                                    {summary().badgeLabel}
                                                </span>
                                            </div>
                                            <div class="flex items-center gap-2 tabular-nums text-zinc-400">
                                                <span>
                                                    E{" "}
                                                    <span class="text-zinc-200 font-medium">
                                                        {deltaText(
                                                            tempo()
                                                                .earlyDeltaPct,
                                                        )}
                                                    </span>
                                                </span>
                                                <span>
                                                    M{" "}
                                                    <span class="text-zinc-200 font-medium">
                                                        {deltaText(
                                                            tempo().midDeltaPct,
                                                        )}
                                                    </span>
                                                </span>
                                                <span>
                                                    L{" "}
                                                    <span class="text-zinc-200 font-medium">
                                                        {deltaText(
                                                            tempo()
                                                                .lateDeltaPct,
                                                        )}
                                                    </span>
                                                </span>
                                            </div>
                                        </div>
                                        <div class="h-[78px] w-full min-w-0">
                                            <ScalingChart
                                                curve={curve()}
                                                compact
                                            />
                                        </div>
                                    </>
                                );
                            }}
                        </Show>
                        </div>
                    </Show>
                </div>
            </Show>
        </section>
    );
}
