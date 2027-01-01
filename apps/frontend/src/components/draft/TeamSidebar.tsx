import { For } from "solid-js";
import { ratingToWinrate } from "@shakedown/core/src/rating/ratings";
import { CountUp } from "../CountUp";
import { DamageDistributionBar } from "./DamageDistributionBar";
import { Pick } from "./Pick";
import { TeamOptions, TeamOptionsContextMenuContent } from "./TeamOptions";
import { ContextMenu, ContextMenuTrigger } from "../common/ContextMenu";
import { BanRow } from "./BanRow";
import { tooltip } from "../../directives/tooltip";
import { capitalize } from "../../utils/strings";
import { getRatingClass } from "../../utils/rating";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftView } from "../../contexts/DraftViewContext";
import { cn } from "../../utils/style";
// eslint-disable-next-line
tooltip;

type Props = {
    team: "ally" | "opponent";
    collapsed?: boolean;
};

export function TeamSidebar(props: Props) {
    const {
        allyDraftAnalysis: allyDraftResult,
        opponentDraftAnalysis: opponentDraftResult,
        allyLiveDraftAnalysis: allyLiveDraftResult,
        opponentLiveDraftAnalysis: opponentLiveDraftResult,
    } = useDraftAnalysis();
    const { currentDraftView } = useDraftView();

    const isAnalysisView = () => currentDraftView().type === "analysis";

    const rating = () =>
        props.team === "ally"
            ? (isAnalysisView() ? allyDraftResult() : allyLiveDraftResult())
                  ?.totalRating
            : (isAnalysisView()
                  ? opponentDraftResult()
                  : opponentLiveDraftResult()
              )?.totalRating;

    const isAlly = () => props.team === "ally";

    return (
        <aside
            aria-hidden={props.collapsed ? true : undefined}
            class={cn(
                "bg-[#101218] h-full relative shrink-0 overflow-hidden transition-[width,opacity,transform] duration-300 ease-out",
                props.collapsed
                    ? cn(
                          "w-0 opacity-0 pointer-events-none border-transparent",
                          isAlly() ? "-translate-x-4" : "translate-x-4",
                      )
                    : cn(
                          "w-[184px] min-[1440px]:w-[214px] opacity-100 translate-x-0 border-white/[0.06]",
                          isAlly() ? "border-r" : "border-l",
                      ),
            )}
        >
            <div class="w-[184px] min-[1440px]:w-[214px] h-full flex flex-col shrink-0 relative">
                {/* Subtle Team Top Accent Line */}
                <div
                    class={cn(
                        "h-[2px] w-full shrink-0",
                        isAlly() ? "bg-blue-500" : "bg-red-500",
                    )}
                />

                {/* Team Header + Hero Draft Score */}
                <ContextMenu>
                    <ContextMenuTrigger
                        as="div"
                        class="peer/header relative shrink-0 px-3 py-2.5 border-b border-white/[0.06] flex flex-col items-center justify-center text-center"
                    >
                        <div
                            class="flex flex-col items-center cursor-default"
                            // @ts-ignore
                            use:tooltip={{
                                content: () => (
                                    <>
                                        {capitalize(props.team)} Draft Score
                                        (50.00 = neutral, combining
                                        pickrate-adjusted champion strength,
                                        matchups, synergies, and open-lane blind
                                        risk weighted across plausible flex
                                        roles)
                                    </>
                                ),
                            }}
                        >
                            <span
                                class={cn(
                                    "text-xs font-medium leading-none",
                                    isAlly()
                                        ? "text-blue-400"
                                        : "text-red-400",
                                )}
                            >
                                {isAlly() ? "Ally" : "Opponent"}
                            </span>
                            <CountUp
                                value={
                                    rating() ? ratingToWinrate(rating()!) : 0.5
                                }
                                formatFn={(value) => (value * 100).toFixed(2)}
                                class={cn(
                                    "text-[26px] font-semibold tabular-nums leading-tight mt-0.5 transition-colors duration-500",
                                    getRatingClass(rating() ?? 0),
                                )}
                            />
                            <span class="text-[11px] text-zinc-400 leading-none mt-0.5">
                                Draft Score
                            </span>
                        </div>
                        <DamageDistributionBar team={props.team} />
                    </ContextMenuTrigger>
                    <TeamOptionsContextMenuContent team={props.team} />
                </ContextMenu>

                {/* 5 Pick Slots + Compact Bans Strip grouped closely */}
                <div class="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 flex flex-col">
                    <div class="flex flex-col gap-2">
                        <For each={[0, 1, 2, 3, 4]}>
                            {(index) => (
                                <Pick team={props.team} index={index} />
                            )}
                        </For>
                    </div>

                    <div class="mt-2.5 pt-2.5 border-t border-white/[0.06] px-0.5 pb-1 flex flex-col items-center gap-1.5 shrink-0">
                        <span class="text-[11px] font-medium text-zinc-400 leading-none">
                            Bans
                        </span>
                        <BanRow
                            team={props.team}
                            class="justify-center gap-[3px] min-[1440px]:gap-1"
                        />
                    </div>
                </div>

                <TeamOptions
                    team={props.team}
                    class="transition-opacity [@media(hover:hover)]:opacity-0 peer-hover/header:opacity-100 hover:opacity-100 has-focus-visible:opacity-100 has-data-expanded:opacity-100"
                />
            </div>
        </aside>
    );
}
