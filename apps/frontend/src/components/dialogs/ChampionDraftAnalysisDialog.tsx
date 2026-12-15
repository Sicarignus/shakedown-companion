import { displayNameByRole } from "@shakedown/core/src/models/Role";
import { Team } from "@shakedown/core/src/models/Team";
import { ChampionIcon } from "../icons/ChampionIcon";
import { MatchupResultTable } from "../views/analysis/MatchupResultTable";
import { ChampionSummaryCards } from "../views/analysis/SummaryCards";
import { tooltip } from "../../directives/tooltip";
import { DuoResultTable } from "../views/analysis/DuoResultTable";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDataset } from "../../contexts/DatasetContext";
import { DialogContent, DialogTitle } from "../common/Dialog";
import { capitalize } from "../../utils/strings";
// eslint-disable-next-line
tooltip;

type Props = {
    team: Team;
    championKey: string;
    openChampionDraftAnalysisModal: (team: Team, championKey: string) => void;
};

export function ChampionDraftAnalysisDialog(props: Props) {
    const { dataset } = useDataset();

    const {
        allyDraftAnalysis: allyDraftResult,
        opponentDraftAnalysis: opponentDraftResult,
        allyTeamComp,
        opponentTeamComp,
    } = useDraftAnalysis();

    const draftResult = () =>
        props.team === "ally" ? allyDraftResult() : opponentDraftResult();
    const teamComp = () =>
        props.team === "ally" ? allyTeamComp() : opponentTeamComp();

    const champion = () => dataset()!.championData[props.championKey];
    const name = () => champion().name;
    const role = () =>
        [...teamComp()].find(
            ([, championKey]) => championKey === props.championKey,
        )?.[0];

    return (
        <DialogContent class="max-w-3xl">
            <div class="h-24 bg-[#101218] border-b border-white/[0.06] -m-6 mb-0" />
            <div class="flex gap-4 -mt-[78px] items-center">
                <div class="rounded-full border-[#171A23] border-8">
                    <ChampionIcon
                        championKey={props.championKey}
                        size={120 / 1.1}
                        class="rounded-full!"
                    />
                </div>
                <div class="flex flex-col justify-center">
                    <DialogTitle class="text-2xl">{name()}</DialogTitle>
                    <span class="text-sm font-medium text-zinc-400 mb-[16px]">
                        {capitalize(props.team)}{" "}
                        {role() !== undefined ? displayNameByRole[role()!] : ""}
                    </span>
                </div>
            </div>
            <ChampionSummaryCards
                team={props.team}
                championKey={props.championKey}
            />

            <div
                id="matchup-champion-result"
                class="overflow-x-hidden -m-1 p-1"
            >
                <h3
                    class="text-base font-semibold text-gray-100 ml-2"
                    // @ts-ignore
                    use:tooltip={{
                        content: (
                            <>Draft Score contributions of all {name()} matchups</>
                        ),
                    }}
                >
                    Matchups
                </h3>
                <p
                    class="text-xs text-zinc-400 mb-2 ml-2"
                    // @ts-ignore
                    use:tooltip={{
                        content: (
                            <>
                                The individual champion winrates have been
                                normalized (removed) before calculating the
                                matchup winrates.
                            </>
                        ),
                    }}
                >
                    Champion winrates normalized
                </p>
                <MatchupResultTable
                    showAll={true}
                    class="ring-1 ring-white/10"
                    data={() => {
                        const data =
                            draftResult()
                                ?.matchupRating.matchupResults.filter(
                                    (result) =>
                                        result.championKeyA ===
                                            props.championKey ||
                                        result.championKeyB ===
                                            props.championKey,
                                )
                                .sort((a, b) => a.roleB - b.roleB) ?? [];

                        return data;
                    }}
                    onClickChampion={(team, championKey) => {
                        props.openChampionDraftAnalysisModal(
                            props.team === "ally"
                                ? team
                                : team === "ally"
                                  ? "opponent"
                                  : "ally",
                            championKey,
                        );
                    }}
                    truncateChampionNames
                />
            </div>

            <div id="duo-champion-result" class="overflow-x-hidden -m-1 p-1">
                <h3
                    class="text-base font-semibold text-gray-100 mb-2 ml-2"
                    // @ts-ignore
                    use:tooltip={{
                        content: (
                            <>Draft Score contributions of all {name()} duos</>
                        ),
                    }}
                >
                    Duos
                </h3>
                <DuoResultTable
                    team={props.team}
                    class="ring-1 ring-white/10"
                    halfDuoRating
                    data={() => {
                        const data = draftResult()!
                            .allyDuoRating.duoResults.filter(
                                (result) =>
                                    result.championKeyA === props.championKey ||
                                    result.championKeyB === props.championKey,
                            )
                            .map((r) => {
                                if (r.championKeyA === props.championKey) {
                                    return r;
                                }

                                return {
                                    ...r,
                                    championKeyA: r.championKeyB,
                                    roleA: r.roleB,
                                    championKeyB: r.championKeyA,
                                    roleB: r.roleA,
                                };
                            })
                            .sort((a, b) => a.roleB - b.roleB);

                        return data;
                    }}
                    onClickChampion={(championKey) => {
                        props.openChampionDraftAnalysisModal(
                            props.team,
                            championKey,
                        );
                    }}
                />
            </div>
        </DialogContent>
    );
}
