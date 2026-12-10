import { Show, createMemo } from "solid-js";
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
import { resolveDatasetChampionKey } from "../../../utils/loadingRoleSync";
import { getDeltaClass, getRatingClass } from "../../../utils/rating";
import { cn } from "../../../utils/style";
import { winrateToRating } from "@draftgap/core/src/rating/ratings";
import { ScalingChart } from "../analysis/ScalingChart";
// eslint-disable-next-line
tooltip;

const WARNING_BADGE_MAP = {
    FULL_AD: {
        label: "FULL AD",
        classes: "bg-amber-500/20 border-amber-400/60 text-amber-200",
    },
    HEAVY_AD: {
        label: "HEAVY AD",
        classes: "bg-amber-500/15 border-amber-400/40 text-amber-300",
    },
    FULL_AP: {
        label: "FULL AP",
        classes: "bg-sky-500/20 border-sky-400/60 text-sky-200",
    },
    HEAVY_AP: {
        label: "HEAVY AP",
        classes: "bg-sky-500/15 border-sky-400/40 text-sky-300",
    },
} as const;

export function MatchBriefCard() {
    const { dataset, dataset30Days } = useDataset();
    const { snapshot } = useLiveGame();
    const { opponentTeam } = useDraft();
    const { allyTeamComp, opponentTeamComp, allyDraftAnalysis } =
        useDraftAnalysis();
    const { config } = useUser();

    const enemyDamageSummary = createMemo(() => {
        const currDataset = dataset();
        if (!currDataset) return undefined;

        const snap = snapshot();
        const inputs = [];

        if (snap.activePlayerTeam && snap.players.length > 0) {
            for (const p of snap.players) {
                if (p.team === snap.activePlayerTeam) continue;
                const key = resolveDatasetChampionKey(
                    p,
                    currDataset.championData,
                );
                if (!key) continue;
                inputs.push({
                    championKey: key,
                    role: mapRiotPositionToRole(p.position) ?? null,
                });
            }
        }

        if (inputs.length === 0) {
            for (const slot of opponentTeam) {
                if (!slot.championKey || slot.hovered) continue;
                inputs.push({
                    championKey: slot.championKey,
                    role: slot.role ?? null,
                });
            }
        }

        return summarizeTeamDamageProfile(inputs, currDataset, dataset30Days());
    });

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

    const warningBadge = () => {
        const w = enemyDamageSummary()?.warning;
        return w ? WARNING_BADGE_MAP[w] : undefined;
    };

    const allyScore = () => allyDraftAnalysis()?.draftScore ?? 50;
    const netDelta = () => allyScore() - 50;

    return (
        <section class="flex flex-col gap-2.5 min-w-0 bg-[#131418] border border-white/10 rounded-lg p-3 sm:p-3.5 shrink-0">
            <div class="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div class="flex items-center gap-2 min-w-0">
                    <span class="w-1 h-4 rounded-full bg-blue-400/85 shrink-0" />
                    <h2 class="text-sm sm:text-base font-semibold tracking-wide uppercase text-neutral-100 truncate">
                        Match Brief
                    </h2>
                    <Show when={config.blend30DaysBase}>
                        <span
                            data-tooltip-delay="100"
                            class="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase bg-amber-500/15 border border-amber-400/45 text-amber-200 leading-none cursor-default"
                            // @ts-ignore
                            use:tooltip={{
                                placement: "top",
                                content: () => (
                                    <span class="text-xs font-body text-neutral-100">
                                        30D Stabilize active on draft winrates
                                    </span>
                                ),
                            }}
                        >
                            30D BLEND
                        </span>
                    </Show>
                </div>

                <Show when={hasValid5v5Teams()}>
                    <div class="flex items-center gap-2 text-xs font-body tabular-nums shrink-0">
                        <span class="text-neutral-400 uppercase text-[11px] font-semibold">
                            Draft Verdict
                        </span>
                        <span
                            class={cn(
                                "font-bold text-sm",
                                getRatingClass(
                                    winrateToRating(allyScore() / 100),
                                ),
                            )}
                        >
                            Ally {allyScore().toFixed(1)}%
                        </span>
                        <span
                            class={cn(
                                "px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border",
                                Math.abs(netDelta()) < 0.05
                                    ? "bg-neutral-800 border-white/15 text-neutral-300"
                                    : netDelta() > 0
                                      ? "bg-blue-500/15 border-blue-400/40 text-blue-300"
                                      : "bg-red-500/15 border-red-400/40 text-red-300",
                            )}
                        >
                            {Math.abs(netDelta()) < 0.05
                                ? "EVEN"
                                : `${netDelta() > 0 ? "ALLY" : "ENEMY"} +${Math.abs(netDelta()).toFixed(1)}%`}
                        </span>
                    </div>
                </Show>
            </div>

            {/* Enemy Damage Profile Bar */}
            <Show
                when={
                    enemyDamageSummary() &&
                    enemyDamageSummary()!.validChampions > 0
                }
            >
                <div class="rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-2 flex flex-col gap-1.5 min-w-0">
                    <div class="flex items-center justify-between gap-2 min-w-0">
                        <span class="text-[11px] uppercase tracking-wider font-semibold text-neutral-400">
                            Enemy Damage Profile
                        </span>
                        <div class="flex items-center gap-2.5 shrink-0">
                            <div class="flex items-center gap-2 text-[11px] font-body tabular-nums">
                                <span class="text-amber-300 font-semibold">
                                    Phys {physPct()}%
                                </span>
                                <span class="text-sky-300 font-semibold">
                                    Magic {magicPct()}%
                                </span>
                                <span class="text-neutral-300">
                                    True {truePct()}%
                                </span>
                            </div>
                            <Show when={warningBadge()}>
                                {(badge) => (
                                    <span
                                        class={cn(
                                            "px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border leading-none shrink-0",
                                            badge().classes,
                                        )}
                                    >
                                        {badge().label}
                                    </span>
                                )}
                            </Show>
                        </div>
                    </div>

                    <div class="h-2.5 w-full rounded-full overflow-hidden bg-neutral-950 border border-white/10 flex">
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

            {/* Compact Power Curve (Full 3v3+/5v5 matches only) */}
            <Show
                when={scalingCurve()}
                fallback={
                    <div class="rounded-md bg-neutral-900/60 border border-white/10 px-3 py-2 text-[11px] font-body text-neutral-500">
                        Full power curve &amp; 5v5 draft verdict appear when
                        both teams are populated.
                    </div>
                }
            >
                {(curve) => {
                    const tempo = () => curve().tempoCallout;
                    return (
                        <div class="rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-2 flex flex-col gap-1.5 min-w-0">
                            <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] font-body">
                                <span class="font-semibold text-neutral-300 uppercase tracking-wider">
                                    Power Curve
                                </span>
                                <div class="flex items-center gap-2.5 tabular-nums text-[11px]">
                                    <span>
                                        <span class="text-neutral-500">
                                            Early{" "}
                                        </span>
                                        <span
                                            class={cn(
                                                "font-semibold",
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
                                        <span class="text-neutral-500">
                                            Mid{" "}
                                        </span>
                                        <span
                                            class={cn(
                                                "font-semibold",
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
                                        <span class="text-neutral-500">
                                            Late{" "}
                                        </span>
                                        <span
                                            class={cn(
                                                "font-semibold",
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
                            <div class="h-[112px] w-full min-w-0">
                                <ScalingChart curve={curve()} compact />
                            </div>
                        </div>
                    );
                }}
            </Show>
        </section>
    );
}
