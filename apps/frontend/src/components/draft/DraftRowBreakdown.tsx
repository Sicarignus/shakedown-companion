import { createMemo } from "solid-js";
import { ratingToDeltaScore } from "@shakedown/core/src/draft/analysis-view";
import type { Suggestion } from "@shakedown/core/src/draft/suggestions";
import { useDataset } from "../../contexts/DatasetContext";
import { useUser } from "../../contexts/UserContext";
import type { MasteryComfortResult } from "../../utils/masteryComfort";
import { getLowPatchSampleStabilizeInfo } from "../../utils/stabilize";
import { getSlotScoreBreakdown } from "../common/ScoreBreakdownTooltip";
import {
    ChampionDetailBreakdown,
    type DetailPairItem,
} from "./ChampionDetailBreakdown";

export {
    deltaTextClass,
    DivergingDeltaBar,
    LowSamplePill,
} from "./ChampionDetailBreakdown";

type Props = {
    suggestion: Suggestion;
    isOpponentView: boolean;
    masteryComfort?: {
        result: MasteryComfortResult;
        nowMs: number;
        ownerLabel?: string;
        showMuteToggle?: boolean;
    };
};

export function DraftRowBreakdown(props: Props) {
    const { dataset, dataset30Days } = useDataset();
    const { config } = useUser();

    const baseWr = () =>
        props.suggestion.observedWinrate ?? props.suggestion.winrate ?? 0.5;

    const used30DayBase = createMemo(() =>
        Boolean(
            getLowPatchSampleStabilizeInfo(
                dataset(),
                dataset30Days(),
                props.suggestion.championKey,
                props.suggestion.role,
                config.blend30DaysBase,
            ),
        ),
    );

    const slotBreakdown = createMemo(() =>
        getSlotScoreBreakdown(
            props.suggestion.draftResult,
            props.suggestion.championKey,
            baseWr(),
        ),
    );

    const activeBonusPct = () => props.masteryComfort?.result.bonusPct ?? 0;
    const effectiveDraftScore = () =>
        props.suggestion.draftScore + activeBonusPct();

    const matchups = createMemo<DetailPairItem[]>(() =>
        props.suggestion.draftResult.matchupRating.matchupResults
            .filter((m) => m.championKeyA === props.suggestion.championKey)
            .map((m) => {
                const roleWeights =
                    props.suggestion.flexRoleWeights?.enemy?.[m.championKeyB];
                const hasMultiRole = Boolean(
                    roleWeights && roleWeights.length >= 2,
                );
                return {
                    championKey: m.championKeyB,
                    role: m.roleB,
                    delta: ratingToDeltaScore(m.rating),
                    games: m.games,
                    ...(hasMultiRole ? { roleWeights } : {}),
                };
            })
            .sort((a, b) => a.role - b.role),
    );

    const synergies = createMemo<DetailPairItem[]>(() =>
        props.suggestion.draftResult.allyDuoRating.duoResults
            .filter(
                (d) =>
                    d.championKeyA === props.suggestion.championKey ||
                    d.championKeyB === props.suggestion.championKey,
            )
            .map((d) => {
                const isA = d.championKeyA === props.suggestion.championKey;
                const otherKey = isA ? d.championKeyB : d.championKeyA;
                const roleWeights =
                    props.suggestion.flexRoleWeights?.ally?.[otherKey];
                const hasMultiRole = Boolean(
                    roleWeights && roleWeights.length >= 2,
                );
                return {
                    championKey: otherKey,
                    role: isA ? d.roleB : d.roleA,
                    delta: ratingToDeltaScore(d.rating),
                    games: d.games,
                    ...(hasMultiRole ? { roleWeights } : {}),
                };
            })
            .sort((a, b) => a.role - b.role),
    );

    return (
        <ChampionDetailBreakdown
            mode="pick"
            targetTeam={props.isOpponentView ? "opponent" : "ally"}
            championKey={props.suggestion.championKey}
            role={props.suggestion.role}
            baseWinrate={baseWr()}
            used30DayBase={used30DayBase()}
            pickrate={(props.suggestion.pickratePct ?? 0) / 100}
            draftScore={effectiveDraftScore()}
            baseDraftScore={props.suggestion.draftScore}
            breakdown={slotBreakdown().breakdown}
            matchups={matchups()}
            synergies={synergies()}
            masteryComfort={props.masteryComfort}
        />
    );
}
