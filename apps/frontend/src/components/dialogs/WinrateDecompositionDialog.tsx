import { Component } from "solid-js";
import { SummaryCard } from "../views/analysis/SummaryCards";
import { hashtag, presentationChartLine } from "solid-heroicons/solid";
import { winrateToRating } from "@shakedown/core/src/rating/ratings";
import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";

type Props = {
    data: {
        rating: number;
        games: number;
        wins: number;
    };
};

export const WinrateDecompositionDialog: Component<Props> = (props) => {
    return (
        <DialogContent class="max-w-3xl">
            <DialogHeader>
                <DialogTitle>Winrate Decomposition</DialogTitle>
            </DialogHeader>
            <div
                class={`grid overflow-hidden rounded-lg bg-primary grid-cols-2 sm:grid-cols-3`}
            >
                <SummaryCard
                    class="py-2!"
                    icon={presentationChartLine}
                    title="Draft Score"
                    rating={props.data.rating}
                    tooltip={
                        <>
                            Weighted Draft Score contribution used by Shakedown
                            (50.00 = neutral), adjusted for sample size,
                            zero-sum calibration, lane weight, and Meta Focus
                            pickrate reliability.
                        </>
                    }
                />
                <SummaryCard
                    class="py-2!"
                    icon={presentationChartLine}
                    title="Observed winrate"
                    rating={winrateToRating(
                        props.data.games > 0
                            ? props.data.wins / props.data.games
                            : 0.5,
                    )}
                    tooltip={
                        <>
                            Calibrated normalized winrate from the observed
                            sample in the dataset.
                        </>
                    }
                />
                <SummaryCard
                    class="py-2!"
                    icon={hashtag}
                    title="Observed games"
                    number={Math.ceil(props.data.games)}
                    tooltip={
                        <>Number of games in the sample from the dataset.</>
                    }
                />
            </div>
        </DialogContent>
    );
};
