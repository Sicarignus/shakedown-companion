import { Show } from "solid-js";
import {
    DraftInsights,
    formatSignedDelta,
} from "@draftgap/core/src/draft/analysis-view";
import { SHORT_ROLE_LABELS } from "@draftgap/core/src/models/Role";
import { Team } from "@draftgap/core/src/models/Team";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { championName } from "../../../utils/i18n";
import { getDeltaClass } from "../../../utils/rating";
import { cn } from "../../../utils/style";
import { ChampionIcon } from "../../icons/ChampionIcon";

type Props = {
    insights: DraftInsights;
    onClickChampion?: (team: Team, championKey: string) => void;
};

export function KeyInsightsRow(props: Props) {
    const { dataset } = useDataset();
    const { config } = useUser();

    const champName = (key: string) => {
        const champ = dataset()?.championData[key];
        return champ ? championName(champ, config) : key;
    };

    return (
        <section class="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* 1. Top Matchup Edge (All 25 pairs) */}
            <div class="rounded-lg border border-neutral-700/80 bg-primary p-4 flex flex-col gap-2.5">
                <div class="flex items-center justify-between">
                    <span class="text-sm uppercase tracking-wider text-neutral-300">
                        Top Matchup Edge
                    </span>
                    <span class="text-[11px] font-body uppercase text-neutral-500">
                        All 25 Pairs
                    </span>
                </div>

                <Show
                    when={props.insights.topAllyEdge}
                    fallback={
                        <div class="text-xs font-body text-neutral-500 py-1">
                            No notable Ally matchup edge yet.
                        </div>
                    }
                >
                    {(edge) => (
                        <div class="flex flex-wrap items-center justify-between gap-2 rounded bg-[#141416] border border-blue-500/25 px-3 py-2">
                            <div class="flex flex-wrap items-center gap-2 min-w-0">
                                <span class="px-1.5 py-0.5 rounded bg-blue-500/15 border border-blue-400/30 text-[10px] font-body font-bold uppercase text-blue-300 shrink-0">
                                    {edge().isDirectLane
                                        ? `Lane ${SHORT_ROLE_LABELS[edge().roleA]}`
                                        : `${SHORT_ROLE_LABELS[edge().roleA]} vs ${SHORT_ROLE_LABELS[edge().roleB]}`}
                                </span>
                                <button
                                    type="button"
                                    class="flex items-center gap-1.5 hover:text-blue-300 transition shrink-0"
                                    onClick={() =>
                                        props.onClickChampion?.(
                                            "ally",
                                            edge().championKeyA,
                                        )
                                    }
                                >
                                    <ChampionIcon
                                        championKey={edge().championKeyA}
                                        size={24}
                                        class="shrink-0"
                                    />
                                    <span class="text-sm uppercase text-neutral-100 whitespace-nowrap">
                                        {champName(edge().championKeyA)}
                                    </span>
                                </button>
                                <span class="text-xs font-body text-neutral-500 shrink-0">
                                    vs
                                </span>
                                <button
                                    type="button"
                                    class="flex items-center gap-1.5 hover:text-red-300 transition shrink-0"
                                    onClick={() =>
                                        props.onClickChampion?.(
                                            "opponent",
                                            edge().championKeyB,
                                        )
                                    }
                                >
                                    <ChampionIcon
                                        championKey={edge().championKeyB}
                                        size={24}
                                        class="shrink-0"
                                    />
                                    <span class="text-sm uppercase text-neutral-200 whitespace-nowrap">
                                        {champName(edge().championKeyB)}
                                    </span>
                                </button>
                            </div>
                            <span class="text-sm font-body font-bold tabular-nums text-blue-400 shrink-0">
                                {formatSignedDelta(edge().allyDelta)}
                            </span>
                        </div>
                    )}
                </Show>

                <Show
                    when={props.insights.biggestEnemyThreat}
                    fallback={
                        <div class="text-xs font-body text-neutral-500 py-1">
                            No major Enemy counter threat detected.
                        </div>
                    }
                >
                    {(threat) => (
                        <div class="flex flex-wrap items-center justify-between gap-2 rounded bg-[#141416] border border-red-500/25 px-3 py-2">
                            <div class="flex flex-wrap items-center gap-2 min-w-0">
                                <span class="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-400/30 text-[10px] font-body font-bold uppercase text-red-300 shrink-0">
                                    {threat().isDirectLane
                                        ? `Threat · ${SHORT_ROLE_LABELS[threat().roleB]}`
                                        : `Threat · ${SHORT_ROLE_LABELS[threat().roleB]}→${SHORT_ROLE_LABELS[threat().roleA]}`}
                                </span>
                                <button
                                    type="button"
                                    class="flex items-center gap-1.5 hover:text-red-300 transition shrink-0"
                                    onClick={() =>
                                        props.onClickChampion?.(
                                            "opponent",
                                            threat().championKeyB,
                                        )
                                    }
                                >
                                    <ChampionIcon
                                        championKey={threat().championKeyB}
                                        size={24}
                                        class="shrink-0"
                                    />
                                    <span class="text-sm uppercase text-neutral-100 whitespace-nowrap">
                                        {champName(threat().championKeyB)}
                                    </span>
                                </button>
                                <span class="text-xs font-body text-neutral-500 shrink-0">
                                    vs
                                </span>
                                <button
                                    type="button"
                                    class="flex items-center gap-1.5 hover:text-blue-300 transition shrink-0"
                                    onClick={() =>
                                        props.onClickChampion?.(
                                            "ally",
                                            threat().championKeyA,
                                        )
                                    }
                                >
                                    <ChampionIcon
                                        championKey={threat().championKeyA}
                                        size={24}
                                        class="shrink-0"
                                    />
                                    <span class="text-sm uppercase text-neutral-300 whitespace-nowrap">
                                        {champName(threat().championKeyA)}
                                    </span>
                                </button>
                            </div>
                            <span class="text-sm font-body font-bold tabular-nums text-red-400 shrink-0">
                                {formatSignedDelta(threat().allyDelta)}
                            </span>
                        </div>
                    )}
                </Show>
            </div>

            {/* 2. Synergy Spotlight (All 20 duos) */}
            <div class="rounded-lg border border-neutral-700/80 bg-primary p-4 flex flex-col gap-2.5">
                <div class="flex items-center justify-between">
                    <span class="text-sm uppercase tracking-wider text-neutral-300">
                        Synergy Spotlight
                    </span>
                    <span class="text-[11px] font-body uppercase text-neutral-500">
                        All 20 Duos
                    </span>
                </div>

                <Show
                    when={props.insights.bestAllyDuo}
                    fallback={
                        <div class="text-xs font-body text-neutral-500 py-1">
                            Pick 2+ Ally champions to evaluate duos.
                        </div>
                    }
                >
                    {(duo) => (
                        <div class="flex flex-wrap items-center justify-between gap-2 rounded bg-[#141416] border border-blue-500/25 px-3 py-2">
                            <div class="flex flex-wrap items-center gap-2 min-w-0">
                                <span class="px-1.5 py-0.5 rounded bg-blue-500/15 border border-blue-400/30 text-[10px] font-body font-bold uppercase text-blue-300 shrink-0">
                                    Ally Duo
                                </span>
                                <button
                                    type="button"
                                    class="flex items-center gap-1.5 hover:text-blue-300 transition shrink-0"
                                    onClick={() =>
                                        props.onClickChampion?.(
                                            "ally",
                                            duo().championKeyA,
                                        )
                                    }
                                >
                                    <ChampionIcon
                                        championKey={duo().championKeyA}
                                        size={24}
                                        class="shrink-0"
                                    />
                                    <span class="text-sm uppercase text-neutral-100 whitespace-nowrap">
                                        {champName(duo().championKeyA)}
                                    </span>
                                </button>
                                <span class="text-xs font-body text-neutral-500 shrink-0">
                                    +
                                </span>
                                <button
                                    type="button"
                                    class="flex items-center gap-1.5 hover:text-blue-300 transition shrink-0"
                                    onClick={() =>
                                        props.onClickChampion?.(
                                            "ally",
                                            duo().championKeyB,
                                        )
                                    }
                                >
                                    <ChampionIcon
                                        championKey={duo().championKeyB}
                                        size={24}
                                        class="shrink-0"
                                    />
                                    <span class="text-sm uppercase text-neutral-100 whitespace-nowrap">
                                        {champName(duo().championKeyB)}
                                    </span>
                                </button>
                            </div>
                            <span
                                class={cn(
                                    "text-sm font-body font-bold tabular-nums shrink-0",
                                    getDeltaClass(duo().delta, 0.05),
                                )}
                            >
                                {formatSignedDelta(duo().delta)}
                            </span>
                        </div>
                    )}
                </Show>

                <Show
                    when={props.insights.biggestEnemyDuoOutlier}
                    fallback={
                        <div class="text-xs font-body text-neutral-500 py-1">
                            Pick 2+ Enemy champions to spot duo outliers.
                        </div>
                    }
                >
                    {(enemyDuo) => (
                        <div
                            class={cn(
                                "flex flex-wrap items-center justify-between gap-2 rounded bg-[#141416] border px-3 py-2",
                                enemyDuo().delta < 0
                                    ? "border-amber-400/30"
                                    : "border-red-500/25",
                            )}
                        >
                            <div class="flex flex-wrap items-center gap-2 min-w-0">
                                <span
                                    class={cn(
                                        "px-1.5 py-0.5 rounded border text-[10px] font-body font-bold uppercase shrink-0",
                                        enemyDuo().delta < 0
                                            ? "bg-amber-500/15 border-amber-400/35 text-amber-200"
                                            : "bg-red-500/15 border-red-400/30 text-red-300",
                                    )}
                                >
                                    {enemyDuo().delta < 0
                                        ? "Enemy Anti-Synergy"
                                        : "Enemy Synergy"}
                                </span>
                                <button
                                    type="button"
                                    class="flex items-center gap-1.5 hover:text-red-300 transition shrink-0"
                                    onClick={() =>
                                        props.onClickChampion?.(
                                            "opponent",
                                            enemyDuo().championKeyA,
                                        )
                                    }
                                >
                                    <ChampionIcon
                                        championKey={enemyDuo().championKeyA}
                                        size={24}
                                        class="shrink-0"
                                    />
                                    <span class="text-sm uppercase text-neutral-100 whitespace-nowrap">
                                        {champName(enemyDuo().championKeyA)}
                                    </span>
                                </button>
                                <span class="text-xs font-body text-neutral-500 shrink-0">
                                    +
                                </span>
                                <button
                                    type="button"
                                    class="flex items-center gap-1.5 hover:text-red-300 transition shrink-0"
                                    onClick={() =>
                                        props.onClickChampion?.(
                                            "opponent",
                                            enemyDuo().championKeyB,
                                        )
                                    }
                                >
                                    <ChampionIcon
                                        championKey={enemyDuo().championKeyB}
                                        size={24}
                                        class="shrink-0"
                                    />
                                    <span class="text-sm uppercase text-neutral-100 whitespace-nowrap">
                                        {champName(enemyDuo().championKeyB)}
                                    </span>
                                </button>
                            </div>
                            <span
                                class={cn(
                                    "text-sm font-body font-bold tabular-nums shrink-0",
                                    enemyDuo().delta < 0
                                        ? "text-amber-300"
                                        : "text-red-400",
                                )}
                            >
                                {formatSignedDelta(enemyDuo().delta)}
                            </span>
                        </div>
                    )}
                </Show>
            </div>
        </section>
    );
}
