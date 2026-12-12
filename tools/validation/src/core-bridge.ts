export {
    analyzeDraft,
    analyzeChampion,
    analyzeChampions,
    analyzeDuos,
    analyzeMatchups,
    GLOBAL_LOGIT_TEMPERATURE,
    type AnalyzeChampionResult,
    type AnalyzeChampionsResult,
    type AnalyzeDraftConfig,
    type AnalyzeDuoResult,
    type AnalyzeDuosResult,
    type AnalyzeMatchupResult,
    type AnalyzeMatchupsResult,
    type DraftResult,
    type ScoreBreakdown,
} from "../../../packages/core/src/draft/analysis";

export {
    computePooledDuoDeltaLogit,
    computePooledMatchupDeltaLogit,
    getPairCalibration,
    getRoleTierAvgWinrates,
    getRoleTotals,
    type PairCalibration,
    type RoleTierAvgWinrates,
    type RoleTotals,
} from "../../../packages/core/src/draft/calibration";

export {
    BLEND_30_DAYS_PRIOR_GAMES,
    PAIR_RELIABILITY_K_CROSS,
    PAIR_RELIABILITY_K_LANE,
    PAIR_SMALL_SAMPLE_PRIOR,
    computeEffectiveBaseLogit,
    computeEffectiveBaseRating,
    getChampionMatchPickratePct,
    getDuoRoleWeight,
    getEffectiveInteractionDamping,
    getEffectivePickratePct,
    getMatchupRoleWeight,
    getPairReliability,
    getPickrateWeight,
    isDirectDuoPair,
    isDirectMatchupPair,
    logitToCalibratedRating,
} from "../../../packages/core/src/draft/scoring";

export { getStats } from "../../../packages/core/src/draft/utils";

export { mapRiotPositionToRole } from "../../../packages/core/src/draft/history";

export {
    FALLBACK_DATASET_BASE_URL,
    PRIMARY_DATASET_BASE_URL,
    fetchDatasetWithFallback,
    validateDatasetPayload,
    type DatasetName,
} from "../../../packages/core/src/dataset/dataset-loader";

export {
    ROLES,
    Role,
    SHORT_ROLE_LABELS,
    displayNameByRole,
} from "../../../packages/core/src/models/Role";

export {
    DATASET_VERSION,
    type Dataset,
} from "../../../packages/core/src/models/dataset/Dataset";

export type { ChampionData } from "../../../packages/core/src/models/dataset/ChampionData";
export {
    defaultChampionRoleData,
    type ChampionRoleData,
} from "../../../packages/core/src/models/dataset/ChampionRoleData";

export {
    ELO_SCALE,
    logit,
    logitToRating,
    ratingToLogit,
    sigmoid,
} from "../../../packages/core/src/rating/ratings";

export {
    DEFAULT_CUSTOM_CURVE,
    MetaFocus,
    getDefaultMinPickratePct,
    metaFocusParams,
    resolveMetaFocusParams,
    type CustomCurveConfig,
    type MetaFocusParams,
} from "../../../packages/core/src/risk/risk-level";

import {
    analyzeDraft,
    type AnalyzeDraftConfig,
    type DraftResult,
} from "../../../packages/core/src/draft/analysis";
import type { Dataset } from "../../../packages/core/src/models/dataset/Dataset";
import { ROLES, type Role } from "../../../packages/core/src/models/Role";
import { ratingToLogit } from "../../../packages/core/src/rating/ratings";

export type RoleLineup = Record<Role, string>;

export function buildTeamRoleMap(lineup: RoleLineup): Map<Role, string> {
    const map = new Map<Role, string>();
    for (const role of ROLES) {
        const key = lineup[role];
        if (key) {
            map.set(role, key);
        }
    }
    return map;
}

export type ProductionDraftComponents = {
    winrate: number;
    draftScore: number;
    totalLogit: number;
    netBaseLogit: number;
    netMatchupsLogit: number;
    netSynergyLogit: number;
    netBlindPickLogit: number;
    result: DraftResult;
};

export function evaluateProductionDraft(
    currentPatch: Dataset,
    thirtyDays: Dataset,
    blueTeam: Map<Role, string>,
    redTeam: Map<Role, string>,
    config: AnalyzeDraftConfig,
): ProductionDraftComponents {
    const result = analyzeDraft(
        currentPatch,
        thirtyDays,
        blueTeam,
        redTeam,
        config,
    );
    const netBaseLogit = ratingToLogit(
        result.allyChampionRating.totalRating -
            result.enemyChampionRating.totalRating,
    );
    const netSynergyLogit = ratingToLogit(
        result.allyDuoRating.totalRating - result.enemyDuoRating.totalRating,
    );
    const netMatchupsLogit = ratingToLogit(result.matchupRating.totalRating);
    const netBlindPickLogit = ratingToLogit(
        result.allyBlindPickRating - result.enemyBlindPickRating,
    );
    const totalLogit = ratingToLogit(result.totalRating);

    return {
        winrate: result.winrate,
        draftScore: result.draftScore,
        totalLogit,
        netBaseLogit,
        netMatchupsLogit,
        netSynergyLogit,
        netBlindPickLogit,
        result,
    };
}
