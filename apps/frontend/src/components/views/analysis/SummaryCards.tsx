import { Icon } from "solid-heroicons";
import {
    arrowsRightLeft,
    users,
    user,
    presentationChartLine,
    exclamationTriangle,
} from "solid-heroicons/solid";
import { JSX } from "solid-js/jsx-runtime";
import { Team } from "@draftgap/core/src/models/Team";
import { tooltip } from "../../../directives/tooltip";
import { RatingText } from "../../common/RatingText";
import {
    ScoreBreakdownTooltip,
    getSlotScoreBreakdown,
} from "../../common/ScoreBreakdownTooltip";
import { Component, Show } from "solid-js";
import { capitalize } from "../../../utils/strings";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { cn } from "../../../utils/style";
// eslint-disable-next-line
tooltip;

export const SummaryCard = (
    props: {
        team?: Team;
        title: string;
        icon: {
            path: JSX.Element;
            outline: boolean;
            mini: boolean;
        };
        rating?: number;
        number?: number;
        href?: string;
        tooltip: JSX.Element | (() => JSX.Element);
    } & JSX.HTMLAttributes<HTMLDivElement>,
) => {
    const colorClasses = () => {
        if (!props.team) return "bg-[#101010]";

        return props.team === "ally" ? "bg-[#3c82f6]" : "bg-opponent";
    };

    return (
        <a
            {...props}
            class={cn(
                "px-4 py-5 flex gap-4 items-center text-left",
                props.class,
            )}
            // @ts-ignore
            use:tooltip={{
                content: () =>
                    typeof props.tooltip === "function"
                        ? props.tooltip()
                        : props.tooltip,
            }}
        >
            <div
                class={`rounded-full h-[48px] w-[48px] flex items-center justify-center ${colorClasses()}`}
            >
                <Icon path={props.icon} class="w-6" />
            </div>
            <div>
                <div class="text-lg text-neutral-400 uppercase">
                    {props.title}
                </div>
                <div class="flex items-baseline justify-between md:block lg:flex -mt-1">
                    <div class="flex items-baseline text-3xl">
                        <Show
                            when={props.rating !== undefined}
                            fallback={props.number}
                        >
                            <RatingText rating={props.rating!} />
                        </Show>
                    </div>
                </div>
            </div>
        </a>
    );
};

export const DraftSummaryCards = (
    props: { team: Team } & JSX.HTMLAttributes<HTMLDivElement>,
) => {
    const { allyDraftAnalysis, opponentDraftAnalysis } = useDraftAnalysis();

    const draftResult = () =>
        props.team === "ally" ? allyDraftAnalysis() : opponentDraftAnalysis();

    return (
        <div
            {...props}
            class={cn(
                "grid divide-neutral-700 overflow-hidden rounded-lg bg-primary grid-cols-2 md:grid-cols-5 md:divide-x",
                props.class,
            )}
        >
            <SummaryCard
                team={props.team}
                icon={user}
                title="Champions"
                rating={draftResult()?.allyChampionRating.totalRating ?? 0}
                href="#champions-result"
                tooltip={
                    <>
                        {capitalize(props.team)} Draft Score contribution from
                        pickrate-adjusted {props.team} champions
                    </>
                }
            />
            <SummaryCard
                team={props.team}
                icon={arrowsRightLeft}
                title="Matchups"
                rating={draftResult()?.matchupRating.totalRating ?? 0}
                href="#matchup-result"
                tooltip={
                    <>
                        {capitalize(props.team)} Draft Score contribution from
                        lane-weighted matchups between the two teams
                    </>
                }
            />
            <SummaryCard
                team={props.team}
                icon={users}
                title="Duos"
                rating={draftResult()?.allyDuoRating.totalRating ?? 0}
                href="#duo-result"
                tooltip={
                    <>
                        {capitalize(props.team)} Draft Score contribution from
                        role-weighted {props.team} duos
                    </>
                }
            />
            <SummaryCard
                team={props.team}
                icon={exclamationTriangle}
                title="Blind Pick"
                rating={
                    (draftResult()?.allyBlindPickRating ?? 0) -
                    (draftResult()?.enemyBlindPickRating ?? 0)
                }
                tooltip={
                    <>
                        Net Expected Shortfall (CVaR) blind-pick risk for{" "}
                        {props.team} lanes whose direct opponent is not yet
                        picked (drops to 50.00 / +0.00 once locked in)
                    </>
                }
            />
            <SummaryCard
                team={props.team}
                icon={presentationChartLine}
                title="Draft Score"
                rating={draftResult()?.totalRating ?? 0}
                href="#total-result"
                tooltip={() => {
                    const result = draftResult();
                    if (!result) return null;
                    return (
                        <ScoreBreakdownTooltip
                            draftScore={result.draftScore}
                            observedWinrate={result.observedWinrate}
                            breakdown={result.breakdown}
                            subtitle={`${capitalize(props.team)} Draft Breakdown (50.00 = neutral)`}
                        />
                    );
                }}
            />
        </div>
    );
};

type ChampionSummaryCardProps = {
    championKey: string;
    team: Team;
} & JSX.HTMLAttributes<HTMLDivElement>;

export const ChampionSummaryCards: Component<ChampionSummaryCardProps> = (
    props,
) => {
    const { dataset } = useDataset();
    const { allyDraftAnalysis, opponentDraftAnalysis } = useDraftAnalysis();

    const draftResult = () =>
        props.team === "ally" ? allyDraftAnalysis() : opponentDraftAnalysis();

    const name = () => dataset()!.championData[props.championKey].name;

    const slotBreakdown = () => {
        const result = draftResult();
        if (!result) return undefined;
        return getSlotScoreBreakdown(result, props.championKey);
    };

    const baseChampionRating = () => slotBreakdown()?.baseRating ?? 0;
    const duoRating = () => slotBreakdown()?.duoRating ?? 0;
    const matchupRating = () => slotBreakdown()?.matchupRating ?? 0;
    const blindPickRating = () => slotBreakdown()?.blindPickRating ?? 0;
    const totalRating = () => slotBreakdown()?.totalRating ?? 0;

    return (
        <div
            {...props}
            class={cn(
                "grid overflow-hidden rounded-lg bg-primary grid-cols-2 sm:grid-cols-5",
                props.class,
            )}
        >
            <SummaryCard
                class="py-2!"
                icon={user}
                title="Champion"
                rating={baseChampionRating()}
                tooltip={
                    <>
                        {capitalize(name())} pickrate-adjusted base Draft Score
                    </>
                }
            />
            <SummaryCard
                class="py-2!"
                icon={arrowsRightLeft}
                title="Matchups"
                rating={matchupRating()}
                href="#matchup-champion-result"
                tooltip={
                    <>
                        {capitalize(name())} Draft Score contribution from all{" "}
                        {name()} matchups with opponent champions
                    </>
                }
            />
            <SummaryCard
                class="py-2!"
                icon={users}
                title="Duos"
                rating={duoRating()}
                href="#duo-champion-result"
                tooltip={
                    <>
                        {capitalize(name())} Draft Score contribution from all{" "}
                        {name()} duos with ally champions
                    </>
                }
            />
            <SummaryCard
                class="py-2!"
                icon={exclamationTriangle}
                title="Blind Pick"
                rating={blindPickRating()}
                tooltip={
                    <>
                        {capitalize(name())} blind-pick counter risk while the
                        direct lane opponent is unpicked (drops to 50.00 / +0.00
                        once locked in)
                    </>
                }
            />
            <SummaryCard
                class="py-2!"
                icon={presentationChartLine}
                title="Draft Score"
                rating={totalRating()}
                tooltip={() => {
                    const slot = slotBreakdown();
                    if (slot) {
                        return (
                            <ScoreBreakdownTooltip
                                draftScore={slot.draftScore}
                                observedWinrate={slot.observedWinrate}
                                breakdown={slot.breakdown}
                                subtitle={`${capitalize(name())} draft contribution`}
                            />
                        );
                    }
                    return (
                        <>
                            {capitalize(name())} total Draft Score contribution
                            in this draft
                        </>
                    );
                }}
            />
        </div>
    );
};
