import { For, Show, createMemo, createSignal } from "solid-js";
import { summarizeTeamDamageProfile } from "@draftgap/core/src/damage-distribution/damage-distribution";
import {
    computeSmoothedScalingCurve,
    formatSignedDelta,
} from "@draftgap/core/src/draft/analysis-view";
import { mapRiotPositionToRole } from "@draftgap/core/src/draft/history";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { useUser } from "../../../contexts/UserContext";
import { tooltip } from "../../../directives/tooltip";
import { championName } from "../../../utils/i18n";
import { resolveDatasetChampionKey } from "../../../utils/loadingRoleSync";
import {
    type MatchCalloutTone,
    buildEnemyMatchCallouts,
} from "../../../utils/matchCallouts";
import { getDeltaClass, getRatingClass } from "../../../utils/rating";
import { cn } from "../../../utils/style";
import { winrateToRating } from "@draftgap/core/src/rating/ratings";
import { ScalingChart } from "../analysis/ScalingChart";
// eslint-disable-next-line
tooltip;

const CALLOUT_TONE_STYLES: Record<
    MatchCalloutTone,
    { card: string; badge: string; title: string; hint: string }
> = {
    amber: {
        card: "bg-amber-500/15 border-amber-400/55 border-l-4 border-l-amber-400",
        badge: "bg-amber-500/25 border-amber-300/60 text-amber-100",
        title: "text-amber-100",
        hint: "text-amber-200/90",
    },
    sky: {
        card: "bg-sky-500/15 border-sky-400/55 border-l-4 border-l-sky-400",
        badge: "bg-sky-500/25 border-sky-300/60 text-sky-100",
        title: "text-sky-100",
        hint: "text-sky-200/90",
    },
    emerald: {
        card: "bg-emerald-500/15 border-emerald-400/55 border-l-4 border-l-emerald-400",
        badge: "bg-emerald-500/25 border-emerald-300/60 text-emerald-100",
        title: "text-emerald-100",
        hint: "text-emerald-200/90",
    },
    orange: {
        card: "bg-orange-500/15 border-orange-400/55 border-l-4 border-l-orange-400",
        badge: "bg-orange-500/25 border-orange-300/60 text-orange-100",
        title: "text-orange-100",
        hint: "text-orange-200/90",
    },
    rose: {
        card: "bg-rose-500/15 border-rose-400/55 border-l-4 border-l-rose-400",
        badge: "bg-rose-500/25 border-rose-300/60 text-rose-100",
        title: "text-rose-100",
        hint: "text-rose-200/90",
    },
    purple: {
        card: "bg-purple-500/15 border-purple-400/55 border-l-4 border-l-purple-400",
        badge: "bg-purple-500/25 border-purple-300/60 text-purple-100",
        title: "text-purple-100",
        hint: "text-purple-200/90",
    },
    neutral: {
        card: "bg-neutral-900/90 border-white/15 border-l-4 border-l-neutral-400",
        badge: "bg-neutral-800 border-white/15 text-neutral-200",
        title: "text-neutral-100",
        hint: "text-neutral-300",
    },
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
    const { dataset, dataset30Days, staticGameData } = useDataset();
    const { snapshot } = useLiveGame();
    const { opponentTeam } = useDraft();
    const { allyTeamComp, opponentTeamComp, allyDraftAnalysis } =
        useDraftAnalysis();
    const { config } = useUser();
    const [collapsed, setCollapsed] = createSignal(readCollapsedPreference());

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
        const currDataset = dataset();
        if (!currDataset) return [];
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
                const key = resolveDatasetChampionKey(
                    p,
                    currDataset.championData,
                );
                if (!key) continue;
                const champ = currDataset.championData[key];
                const alias =
                    staticChamps?.[key]?.alias ?? champ?.id ?? p.championName;
                inputs.push({
                    championKey: key,
                    role: mapRiotPositionToRole(p.position) ?? null,
                    alias,
                    displayName: champ
                        ? championName(champ, config)
                        : p.championName,
                });
            }
        }

        if (inputs.length === 0) {
            for (const slot of opponentTeam) {
                if (!slot.championKey || slot.hovered) continue;
                const champ = currDataset.championData[slot.championKey];
                if (!champ) continue;
                inputs.push({
                    championKey: slot.championKey,
                    role: slot.role ?? null,
                    alias: staticChamps?.[slot.championKey]?.alias ?? champ.id,
                    displayName: championName(champ, config),
                });
            }
        }

        return inputs;
    });

    const enemyDamageSummary = createMemo(() => {
        const currDataset = dataset();
        const roster = enemyRoster();
        if (!currDataset || roster.length === 0) return undefined;
        return summarizeTeamDamageProfile(roster, currDataset, dataset30Days());
    });

    const matchCallouts = createMemo(() =>
        buildEnemyMatchCallouts(enemyRoster(), enemyDamageSummary()),
    );

    const hasValid5v5Teams = createMemo(
        () =>
            allyTeamComp().size >= 3 &&
            opponentTeamComp().size >= 3 &&
            allyDraftAnalysis() !== undefined,
    );

    const scalingCurve = createMemo(() => {
        if (!hasValid5v5Teams()) return undefined;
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

    return (
        <section class="flex flex-col gap-2 min-w-0 bg-[#131418] border border-white/10 rounded-lg px-3 py-2.5 shrink-0">
            <div class="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div class="flex items-center gap-2 flex-wrap min-w-0">
                    <span class="w-1 h-4 rounded-full bg-blue-400/85 shrink-0" />
                    <h2 class="text-sm sm:text-base font-semibold tracking-wide uppercase text-neutral-100 truncate">
                        Match Brief
                    </h2>
                    <span
                        data-tooltip-delay="100"
                        class="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase bg-amber-500/15 border border-amber-400/45 text-amber-200 leading-none cursor-default"
                        // @ts-ignore
                        use:tooltip={{
                            placement: "top",
                            content: () => (
                                <span class="block max-w-xs text-xs font-body text-neutral-100 leading-snug">
                                    Automatic 30D Blend: Draft Verdict
                                    applies sample-weighted 30-day
                                    stabilization to damp small
                                    current-patch samples (&lt; 1,000 games).
                                </span>
                            ),
                        }}
                    >
                        30D BLEND
                    </span>
                    <Show when={collapsed() && matchCallouts().length > 0}>
                        <div class="flex items-center gap-1 flex-wrap min-w-0">
                            <For each={matchCallouts().slice(0, 3)}>
                                {(callout) => (
                                    <span
                                        class={cn(
                                            "px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wide leading-none whitespace-nowrap",
                                            CALLOUT_TONE_STYLES[callout.tone].badge,
                                        )}
                                    >
                                        {callout.badge}
                                    </span>
                                )}
                            </For>
                        </div>
                    </Show>
                </div>

                <div class="flex items-center gap-2.5 ml-auto shrink-0">
                    <Show when={hasValid5v5Teams()}>
                        <div class="flex items-center gap-2 text-xs font-body tabular-nums shrink-0">
                            <span class="text-neutral-400 uppercase text-[11px] font-semibold hidden sm:inline">
                                Draft Verdict
                            </span>
                            <span
                                class={cn(
                                    "font-bold text-xs sm:text-sm",
                                    getRatingClass(
                                        winrateToRating(allyScore() / 100),
                                    ),
                                )}
                            >
                                Ally {allyScore().toFixed(1)}%
                            </span>
                            <span
                                class={cn(
                                    "px-2 py-0.5 rounded text-[10px] font-bold uppercase border leading-none",
                                    Math.abs(netDelta()) < 0.05
                                        ? "bg-neutral-800 border-white/15 text-neutral-300"
                                        : netDelta() > 0
                                          ? "bg-blue-500/20 border-blue-400/50 text-blue-200"
                                          : "bg-red-500/20 border-red-400/50 text-red-200",
                                )}
                            >
                                {Math.abs(netDelta()) < 0.05
                                    ? "EVEN"
                                    : `${netDelta() > 0 ? "ALLY" : "ENEMY"} +${Math.abs(netDelta()).toFixed(1)}%`}
                            </span>
                        </div>
                    </Show>
                    <button
                        type="button"
                        onClick={toggleCollapsed}
                        class="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/15 text-neutral-300 transition shrink-0"
                    >
                        {collapsed() ? "Show \u25BE" : "Hide \u25B4"}
                    </button>
                </div>
            </div>

            <Show when={!collapsed()}>
                <div class="grid grid-cols-1 lg:grid-cols-12 gap-2.5 min-w-0">
                    <div
                        class={cn(
                            "flex flex-col gap-2 min-w-0",
                            scalingCurve()
                                ? "lg:col-span-7"
                                : "lg:col-span-12",
                        )}
                    >
                        {/* High-Contrast Tactical Buy / Teamcomp Callouts */}
                        <Show when={matchCallouts().length > 0}>
                            <div
                                class={cn(
                                    "grid gap-1.5 min-w-0",
                                    matchCallouts().length > 1
                                        ? "grid-cols-1 sm:grid-cols-2"
                                        : "grid-cols-1",
                                )}
                            >
                                <For each={matchCallouts()}>
                                    {(callout) => {
                                        const theme = () =>
                                            CALLOUT_TONE_STYLES[callout.tone];
                                        return (
                                            <div
                                                class={cn(
                                                    "rounded-md border px-2.5 py-1.5 flex flex-col gap-0.5 min-w-0",
                                                    theme().card,
                                                )}
                                            >
                                                <div class="flex items-center justify-between gap-2 min-w-0">
                                                    <span
                                                        class={cn(
                                                            "text-xs font-bold uppercase tracking-wide truncate",
                                                            theme().title,
                                                        )}
                                                    >
                                                        {callout.title}
                                                    </span>
                                                    <span
                                                        class={cn(
                                                            "px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wide leading-none shrink-0 tabular-nums",
                                                            theme().badge,
                                                        )}
                                                    >
                                                        {callout.badge}
                                                    </span>
                                                </div>
                                                <div
                                                    class={cn(
                                                        "text-[11px] font-body font-medium leading-snug truncate",
                                                        theme().hint,
                                                    )}
                                                >
                                                    {callout.buyHint}
                                                    <Show
                                                        when={callout.champions}
                                                    >
                                                        <span class="opacity-80">
                                                            {" "}
                                                            &middot;{" "}
                                                            {callout.champions}
                                                        </span>
                                                    </Show>
                                                </div>
                                            </div>
                                        );
                                    }}
                                </For>
                            </div>
                        </Show>

                        {/* Enemy Damage Profile Bar */}
                        <Show
                            when={
                                enemyDamageSummary() &&
                                enemyDamageSummary()!.validChampions > 0
                            }
                        >
                            <div class="rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-1.5 flex flex-col gap-1 min-w-0">
                                <div class="flex flex-wrap items-center justify-between gap-2 min-w-0">
                                    <span class="text-[11px] uppercase tracking-wider font-semibold text-neutral-300">
                                        Enemy Damage Profile
                                    </span>
                                    <div class="flex items-center gap-3 text-[11px] font-body font-bold tabular-nums shrink-0">
                                        <span class="text-amber-300">
                                            Phys {physPct()}%
                                        </span>
                                        <span class="text-sky-300">
                                            Magic {magicPct()}%
                                        </span>
                                        <span class="text-neutral-200">
                                            True {truePct()}%
                                        </span>
                                    </div>
                                </div>

                                <div class="h-2.5 w-full rounded-full overflow-hidden bg-neutral-950 border border-white/15 flex">
                                    <Show when={physPct() > 0}>
                                        <div
                                            class="h-full bg-amber-500 transition-all duration-300"
                                            style={{ width: `${physPct()}%` }}
                                        />
                                    </Show>
                                    <Show when={magicPct() > 0}>
                                        <div
                                            class="h-full bg-sky-400 transition-all duration-300"
                                            style={{ width: `${magicPct()}%` }}
                                        />
                                    </Show>
                                    <Show when={truePct() > 0}>
                                        <div
                                            class="h-full bg-neutral-200 transition-all duration-300"
                                            style={{ width: `${truePct()}%` }}
                                        />
                                    </Show>
                                </div>
                            </div>
                        </Show>
                    </div>

                    {/* Compact Power Curve (3v3+ / 5v5 teams only) */}
                    <Show when={scalingCurve()}>
                        {(curve) => {
                            const tempo = () => curve().tempoCallout;
                            return (
                                <div class="lg:col-span-5 rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-1.5 flex flex-col gap-1 min-w-0 justify-between">
                                    <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] font-body">
                                        <span class="font-semibold text-neutral-300 uppercase tracking-wider">
                                            Power Curve
                                        </span>
                                        <div class="flex items-center gap-2.5 tabular-nums">
                                            <span>
                                                <span class="text-neutral-400">
                                                    Early{" "}
                                                </span>
                                                <span
                                                    class={cn(
                                                        "font-bold",
                                                        getDeltaClass(
                                                            tempo().earlyDeltaPct,
                                                            0.35,
                                                        ),
                                                    )}
                                                >
                                                    {formatSignedDelta(
                                                        tempo().earlyDeltaPct,
                                                        1,
                                                    )}
                                                    %
                                                </span>
                                            </span>
                                            <span>
                                                <span class="text-neutral-400">
                                                    Mid{" "}
                                                </span>
                                                <span
                                                    class={cn(
                                                        "font-bold",
                                                        getDeltaClass(
                                                            tempo().midDeltaPct,
                                                            0.35,
                                                        ),
                                                    )}
                                                >
                                                    {formatSignedDelta(
                                                        tempo().midDeltaPct,
                                                        1,
                                                    )}
                                                    %
                                                </span>
                                            </span>
                                            <span>
                                                <span class="text-neutral-400">
                                                    Late{" "}
                                                </span>
                                                <span
                                                    class={cn(
                                                        "font-bold",
                                                        getDeltaClass(
                                                            tempo().lateDeltaPct,
                                                            0.35,
                                                        ),
                                                    )}
                                                >
                                                    {formatSignedDelta(
                                                        tempo().lateDeltaPct,
                                                        1,
                                                    )}
                                                    %
                                                </span>
                                            </span>
                                        </div>
                                    </div>
                                    <div class="h-[88px] w-full min-w-0">
                                        <ScalingChart curve={curve()} compact />
                                    </div>
                                </div>
                            );
                        }}
                    </Show>
                </div>
            </Show>
        </section>
    );
}
