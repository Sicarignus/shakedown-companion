import { createMemo, createSignal } from "solid-js";
import {
    type DraftInsights,
    buildLaneBoardRows,
    computeSmoothedScalingCurve,
    computeTeamDamageForDatasets,
    extractDraftInsights,
    ratingToDeltaScore,
} from "@shakedown/core/src/draft/analysis-view";
import {
    extractLockedHistorySlots,
    normalizeBanSlots,
} from "@shakedown/core/src/draft/history";
import { Team } from "@shakedown/core/src/models/Team";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { getVisibleChampionKey, useDraft } from "../../../contexts/DraftContext";
import { useDraftHistory } from "../../../contexts/DraftHistoryContext";
import { useUser } from "../../../contexts/UserContext";
import { useMedia } from "../../../hooks/useMedia";
import {
    DraftCardRenderInput,
    copyDraftCardPng,
    saveDraftCardPng,
} from "../../../utils/draftCardCanvas";
import { createErrorToast } from "../../../utils/toast";
import { FullMatrixAccordion } from "./FullMatrixAccordion";
import { KeyInsightsRow } from "./KeyInsightsRow";
import { LaneBoardTable } from "./LaneBoardTable";
import { PowerCurveCard } from "./PowerCurveCard";
import { VerdictBanner } from "./VerdictBanner";

export default function AnalysisView() {
    const {
        allyTeamComp,
        opponentTeamComp,
        allyDraftAnalysis,
        opponentDraftAnalysis,
        analyzeHovers,
        setAnalysisPick,
    } = useDraftAnalysis();
    const { allyTeam, opponentTeam, bans } = useDraft();
    const { dataset, dataset30Days } = useDataset();
    const { config } = useUser();
    const { isDesktop } = useMedia();
    const { loadedEntry, saveManualDraft, updateLoadedDraftEntry } =
        useDraftHistory();

    const [pngBusy, setPngBusy] = createSignal(false);

    const scalingCurve = createMemo(() =>
        computeSmoothedScalingCurve(
            allyTeamComp(),
            opponentTeamComp(),
            dataset30Days(),
            dataset(),
            allyDraftAnalysis()?.draftScore ?? 50,
        ),
    );

    const allyDamage = createMemo(() => {
        const curr = dataset();
        if (!curr) {
            return { physicalPct: 0, magicPct: 0, truePct: 0, hasData: false };
        }
        return computeTeamDamageForDatasets(
            curr,
            allyTeamComp(),
            dataset30Days(),
        );
    });

    const opponentDamage = createMemo(() => {
        const curr = dataset();
        if (!curr) {
            return { physicalPct: 0, magicPct: 0, truePct: 0, hasData: false };
        }
        return computeTeamDamageForDatasets(
            curr,
            opponentTeamComp(),
            dataset30Days(),
        );
    });

    const insights = createMemo<DraftInsights>(() => {
        const analysis = allyDraftAnalysis();
        const base = extractDraftInsights({
            allyDraftAnalysis: analysis,
            allyDamage: allyDamage(),
            opponentDamage: opponentDamage(),
        });

        const sortedEnemyDuos = (analysis?.enemyDuoRating.duoResults ?? [])
            .map((duo) => ({
                team: "opponent" as const,
                championKeyA: duo.championKeyA,
                roleA: duo.roleA,
                championKeyB: duo.championKeyB,
                roleB: duo.roleB,
                delta: ratingToDeltaScore(duo.rating),
                games: duo.games,
            }))
            .sort((a, b) => b.delta - a.delta);

        return {
            ...base,
            biggestEnemyDuoOutlier:
                sortedEnemyDuos[0] ?? base.biggestEnemyDuoOutlier,
        };
    });

    const laneBoardRows = createMemo(() =>
        buildLaneBoardRows(allyDraftAnalysis(), opponentDraftAnalysis()),
    );

    const buildActiveCardInput = (): DraftCardRenderInput | undefined => {
        const currDataset = dataset();
        const analysis = allyDraftAnalysis();
        if (!currDataset || !analysis) return undefined;

        const allySlots = allyTeam
            .filter(
                (p) =>
                    getVisibleChampionKey(p, analyzeHovers(), "ally") !==
                    undefined,
            )
            .map((p) => {
                const key = getVisibleChampionKey(p, analyzeHovers(), "ally")!;
                return {
                    championKey: key,
                    role:
                        p.role ??
                        [...allyTeamComp().entries()].find(
                            ([, k]) => k === key,
                        )?.[0],
                };
            });
        const opponentSlots = extractLockedHistorySlots(
            opponentTeam,
            opponentTeamComp(),
        );

        return {
            createdAt: new Date().toISOString(),
            patch: currDataset.version,
            allyTeam: allySlots,
            opponentTeam: opponentSlots,
            allyBans: normalizeBanSlots(bans.ally),
            opponentBans: normalizeBanSlots(bans.opponent),
            draftScore: analysis.draftScore,
            breakdown: { ...analysis.breakdown },
            result: null,
        };
    };

    const getExportOptions = () => ({
        laneBoardRows: laneBoardRows(),
        scalingCurve: scalingCurve(),
        damageBadgeLabel: insights().damageAlert.isSkewed
            ? insights().damageAlert.shortBadgeLabel
            : undefined,
        blend30DaysActive: config.blend30DaysBase,
        dataset30Days: dataset30Days(),
    });

    const handleCopyActivePng = async (): Promise<boolean> => {
        const currDataset = dataset();
        const card = buildActiveCardInput();
        if (!currDataset || !card) {
            createErrorToast(
                "Nothing to export",
                "Wait for dataset load before exporting.",
            );
            return false;
        }
        setPngBusy(true);
        try {
            return await copyDraftCardPng(
                card,
                currDataset,
                isDesktop,
                getExportOptions(),
            );
        } finally {
            setPngBusy(false);
        }
    };

    const handleSaveActivePng = async () => {
        const currDataset = dataset();
        const card = buildActiveCardInput();
        if (!currDataset || !card) {
            createErrorToast(
                "Nothing to export",
                "Wait for dataset load before exporting.",
            );
            return;
        }
        setPngBusy(true);
        try {
            await saveDraftCardPng(
                card,
                currDataset,
                isDesktop,
                getExportOptions(),
            );
        } finally {
            setPngBusy(false);
        }
    };

    const openChampionDraftAnalysisModal = (
        team: Team,
        championKey: string,
    ) => {
        setAnalysisPick({ team, championKey });
    };

    return (
        <div class="max-w-[1200px] mx-auto w-full px-5 py-5 space-y-5">
            <VerdictBanner
                analysis={allyDraftAnalysis()}
                loadedEntry={loadedEntry()}
                damageAlert={insights().damageAlert}
                blend30DaysActive={config.blend30DaysBase}
                pngBusy={pngBusy()}
                onUpdateLoaded={() => void updateLoadedDraftEntry()}
                onSaveDraft={() => void saveManualDraft()}
                onCopyPng={() => handleCopyActivePng()}
                onSavePng={() => void handleSaveActivePng()}
            />

            <KeyInsightsRow
                insights={insights()}
                onClickChampion={openChampionDraftAnalysisModal}
            />

            <LaneBoardTable
                rows={laneBoardRows()}
                onClickChampion={openChampionDraftAnalysisModal}
            />

            <PowerCurveCard scalingCurve={scalingCurve()} />

            <FullMatrixAccordion
                analysis={allyDraftAnalysis()}
                onClickChampion={openChampionDraftAnalysisModal}
            />
        </div>
    );
}
