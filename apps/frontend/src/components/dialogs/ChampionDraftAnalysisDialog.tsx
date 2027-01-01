import { Show, createMemo } from "solid-js";
import { ratingToDeltaScore } from "@shakedown/core/src/draft/analysis-view";
import { getRoleTotals } from "@shakedown/core/src/draft/calibration";
import { getChampionMatchPickratePct } from "@shakedown/core/src/draft/scoring";
import { displayNameByRole } from "@shakedown/core/src/models/Role";
import { Team } from "@shakedown/core/src/models/Team";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useUser } from "../../contexts/UserContext";
import { capitalize } from "../../utils/strings";
import { DialogContent, DialogTitle } from "../common/Dialog";
import { getSlotScoreBreakdown } from "../common/ScoreBreakdownTooltip";
import {
    ChampionDetailBreakdown,
    type DetailPairItem,
    resolveChampionObservedWinrate,
} from "../draft/ChampionDetailBreakdown";
import { ChampionIcon } from "../icons/ChampionIcon";

type Props = {
    team: Team | undefined;
    championKey: string | undefined;
    openChampionDraftAnalysisModal: (team: Team, championKey: string) => void;
};

export function ChampionDraftAnalysisDialog(props: Props) {
    const { dataset, dataset30Days } = useDataset();
    const { config } = useUser();

    const {
        allyDraftAnalysis: allyDraftResult,
        opponentDraftAnalysis: opponentDraftResult,
        allyTeamComp,
        opponentTeamComp,
    } = useDraftAnalysis();

    const draftResult = () => {
        if (!props.team) return undefined;
        return props.team === "ally"
            ? allyDraftResult()
            : opponentDraftResult();
    };
    const teamComp = () => {
        if (!props.team) return undefined;
        return props.team === "ally" ? allyTeamComp() : opponentTeamComp();
    };

    const champion = () =>
        props.championKey ? dataset()?.championData[props.championKey] : undefined;
    const name = () => champion()?.name ?? props.championKey ?? "";
    const role = createMemo(() => {
        const comp = teamComp();
        const key = props.championKey;
        if (!comp || !key) return undefined;
        return [...comp].find(([, champKey]) => champKey === key)?.[0];
    });

    const observedWrInfo = createMemo(() => {
        const key = props.championKey;
        if (!key) return { winrate: undefined, used30DayBase: false };
        return resolveChampionObservedWinrate(
            dataset(),
            dataset30Days(),
            key,
            role(),
            config.blend30DaysBase,
        );
    });

    const pickrate = createMemo(() => {
        const key = props.championKey;
        const r = role();
        if (!key || r === undefined) return undefined;
        const curr = dataset();
        const full = dataset30Days();
        const currGames = curr?.championData[key]?.statsByRole[r]?.games ?? 0;
        const sourceDataset = curr && currGames > 0 ? curr : full;
        if (!sourceDataset) return undefined;
        const games =
            sourceDataset.championData[key]?.statsByRole[r]?.games ?? 0;
        const totalRoleGames = getRoleTotals(sourceDataset)[r] ?? 0;
        if (totalRoleGames <= 0 || games <= 0) return undefined;
        return getChampionMatchPickratePct(games, totalRoleGames) / 100;
    });

    const slotBreakdown = createMemo(() => {
        const result = draftResult();
        const key = props.championKey;
        if (!result || !key) return undefined;
        return getSlotScoreBreakdown(result, key, observedWrInfo().winrate);
    });

    const matchups = createMemo<DetailPairItem[]>(() => {
        const result = draftResult();
        const key = props.championKey;
        if (!result || !key) return [];
        const champRole = role();
        return result.matchupRating.matchupResults
            .filter((m) => m.championKeyA === key)
            .map((m) => ({
                championKey: m.championKeyB,
                role: m.roleB,
                delta: ratingToDeltaScore(m.rating),
                games: m.games,
                isDirectLane: champRole !== undefined && m.roleB === champRole,
            }))
            .sort((a, b) => a.role - b.role);
    });

    const synergies = createMemo<DetailPairItem[]>(() => {
        const result = draftResult();
        const key = props.championKey;
        if (!result || !key) return [];
        return result.allyDuoRating.duoResults
            .filter((d) => d.championKeyA === key || d.championKeyB === key)
            .map((d) => {
                const isA = d.championKeyA === key;
                return {
                    championKey: isA ? d.championKeyB : d.championKeyA,
                    role: isA ? d.roleB : d.roleA,
                    delta: ratingToDeltaScore(d.rating),
                    games: d.games,
                };
            })
            .sort((a, b) => a.role - b.role);
    });

    return (
        <Show when={props.team && props.championKey}>
            <DialogContent class="max-w-[760px] gap-4">
                {/* Compact Obsidian Modal Header */}
                <div class="flex items-center gap-3.5 pr-8 pb-3 border-b border-white/[0.06]">
                    <ChampionIcon
                        championKey={props.championKey!}
                        size={52}
                        class="rounded-xl shrink-0"
                    />
                    <div class="flex flex-col min-w-0">
                        <DialogTitle class="text-xl leading-tight truncate">
                            {name()}
                        </DialogTitle>
                        <span class="text-xs font-medium text-zinc-400 mt-0.5">
                            {capitalize(props.team!)}
                            {role() !== undefined
                                ? ` ${displayNameByRole[role()!]}`
                                : ""}
                        </span>
                    </div>
                </div>

                <Show
                    when={slotBreakdown()}
                    fallback={
                        <div class="py-6 text-center text-xs text-zinc-500">
                            Draft analysis data unavailable for this champion.
                        </div>
                    }
                >
                    {(slot) => (
                        <ChampionDetailBreakdown
                            mode="analysis"
                            targetTeam={props.team!}
                            championKey={props.championKey!}
                            role={role()}
                            baseWinrate={observedWrInfo().winrate}
                            used30DayBase={observedWrInfo().used30DayBase}
                            pickrate={pickrate()}
                            draftScore={slot().draftScore}
                            breakdown={slot().breakdown}
                            matchups={matchups()}
                            synergies={synergies()}
                            onClickChampion={(team, key) =>
                                props.openChampionDraftAnalysisModal(team, key)
                            }
                        />
                    )}
                </Show>
            </DialogContent>
        </Show>
    );
}
