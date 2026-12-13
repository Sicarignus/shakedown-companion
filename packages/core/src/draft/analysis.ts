import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { logit, logitToRating, ratingToLogit, sigmoid } from "../rating/ratings";
import {
    CALIBRATED_DRAFT_PARAMS,
    CalibratedDraftParams,
} from "../risk/risk-level";
import {
    computePooledDuoDeltaLogit,
    computePooledMatchupDeltaLogit,
    getPairCalibration,
    getRoleTierAvgWinrates,
    getRoleTotals,
    PairCalibration,
    RoleTierAvgWinrates,
    RoleTotals,
} from "./calibration";
import {
    BASE_COMPONENT_WEIGHT,
    GLOBAL_LOGIT_TEMPERATURE,
    MATCHUP_COMPONENT_WEIGHT,
    SYNERGY_COMPONENT_WEIGHT,
    computeEffectiveBaseLogit,
    getChampionMatchPickratePct,
    getDuoRoleWeight,
    getEffectiveInteractionDamping,
    getEffectivePickratePct,
    getMatchupRoleWeight,
    getPairReliability,
    isDirectDuoPair,
    isDirectMatchupPair,
    logitToCalibratedRating,
    PAIR_SMALL_SAMPLE_PRIOR,
} from "./scoring";
import { getStats } from "./utils";

export { GLOBAL_LOGIT_TEMPERATURE, CALIBRATED_DRAFT_PARAMS };

export type ScoreBreakdown = {
    base: number;
    matchups: number;
    synergy: number;
    blindPick: number;
};

export type DraftResult = {
    allyChampionRating: AnalyzeChampionsResult;
    enemyChampionRating: AnalyzeChampionsResult;
    allyDuoRating: AnalyzeDuosResult;
    enemyDuoRating: AnalyzeDuosResult;
    matchupRating: AnalyzeMatchupsResult;
    allyBlindPickRating: number;
    enemyBlindPickRating: number;

    totalRating: number;
    winrate: number;
    observedWinrate: number;
    draftScore: number;
    breakdown: ScoreBreakdown;
};

export type AnalyzeDraftConfig = {
    blend30DaysBase?: boolean;
    minPickratePct?: number;
    /** Optional global logit temperature override (defaults to `GLOBAL_LOGIT_TEMPERATURE`). */
    logitTemperature?: number;
    /** Optional calibration overrides (defaults to `CALIBRATED_DRAFT_PARAMS`). */
    params?: Partial<CalibratedDraftParams>;
};

function resolvePickrateAndBanRate(
    dataset: Dataset,
    fullDataset: Dataset,
    roleTotals: RoleTotals,
    fullRoleTotals: RoleTotals,
    championKey: string,
    role: Role,
) {
    const currStats = dataset.championData[championKey]?.statsByRole[role];
    const fullStats = fullDataset.championData[championKey]?.statsByRole[role];
    const currGames = currStats?.games ?? 0;
    const fullGames = fullStats?.games ?? 0;

    const pickratePct =
        roleTotals[role] > 0 && currGames > 0
            ? getChampionMatchPickratePct(currGames, roleTotals[role])
            : getChampionMatchPickratePct(fullGames, fullRoleTotals[role]);

    const rawBanRate =
        (currGames > 0 ? currStats?.banRate : fullStats?.banRate) ?? 0;
    const banRate = Number.isFinite(rawBanRate)
        ? Math.min(1, Math.max(0, rawBanRate))
        : 0;

    return {
        pickratePct,
        banRate,
        effectivePickratePct: getEffectivePickratePct(pickratePct, banRate),
    };
}

export function analyzeDraft(
    dataset: Dataset,
    fullDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig = {},
): DraftResult {
    const params: CalibratedDraftParams = config.params
        ? { ...CALIBRATED_DRAFT_PARAMS, ...config.params }
        : CALIBRATED_DRAFT_PARAMS;
    const blend30DaysBase = config.blend30DaysBase ?? true;
    const temperature =
        config.logitTemperature ?? GLOBAL_LOGIT_TEMPERATURE;
    const roleTotals = getRoleTotals(dataset);
    const roleTierAvgWinrates = getRoleTierAvgWinrates(dataset);
    const calibration = getPairCalibration(fullDataset);
    const effectiveDamping = getEffectiveInteractionDamping(
        params.interactionDamping,
        team.size,
        enemy.size,
    );

    const allyChampionRating = analyzeChampions(
        dataset,
        fullDataset,
        team,
        params,
        roleTotals,
        calibration.roleTotals,
        blend30DaysBase,
        roleTierAvgWinrates,
        calibration.blindPickRisk,
        enemy,
        temperature,
    );
    const enemyChampionRating = analyzeChampions(
        dataset,
        fullDataset,
        enemy,
        params,
        roleTotals,
        calibration.roleTotals,
        blend30DaysBase,
        roleTierAvgWinrates,
        calibration.blindPickRisk,
        team,
        temperature,
    );

    const allyDuoRating = analyzeDuos(
        fullDataset,
        team,
        calibration,
        effectiveDamping,
        temperature,
        params.synergyWeight,
    );
    const enemyDuoRating = analyzeDuos(
        fullDataset,
        enemy,
        calibration,
        effectiveDamping,
        temperature,
        params.synergyWeight,
    );
    const matchupRating = analyzeMatchups(
        fullDataset,
        team,
        enemy,
        calibration,
        effectiveDamping,
        temperature,
        params.matchupWeight,
    );

    const allyBlindPickRating = allyChampionRating.championResults.reduce(
        (sum, r) => sum + r.blindPickRating,
        0,
    );
    const enemyBlindPickRating = enemyChampionRating.championResults.reduce(
        (sum, r) => sum + r.blindPickRating,
        0,
    );

    const netBaseLogit = ratingToLogit(
        allyChampionRating.totalRating - enemyChampionRating.totalRating,
    );
    const netSynergyLogit = ratingToLogit(
        allyDuoRating.totalRating - enemyDuoRating.totalRating,
    );
    const netMatchupsLogit = ratingToLogit(matchupRating.totalRating);
    const netBlindPickLogit = ratingToLogit(
        allyBlindPickRating - enemyBlindPickRating,
    );

    const totalLogit =
        netBaseLogit + netSynergyLogit + netMatchupsLogit + netBlindPickLogit;
    const totalRating = logitToRating(totalLogit);
    const winrate = sigmoid(totalLogit);
    const draftScore = winrate * 100;

    const deltaScore = draftScore - 50;
    const secantScale =
        Math.abs(totalLogit) > 1e-9 ? deltaScore / totalLogit : 25;
    const breakdown: ScoreBreakdown = {
        base: netBaseLogit * secantScale,
        matchups: netMatchupsLogit * secantScale,
        synergy: netSynergyLogit * secantScale,
        blindPick: netBlindPickLogit * secantScale,
    };

    const observedWinrate =
        allyChampionRating.championResults.length > 0
            ? allyChampionRating.championResults.reduce(
                  (sum, r) => sum + r.observedWinrate,
                  0,
              ) / allyChampionRating.championResults.length
            : 0.5;

    return {
        allyChampionRating,
        enemyChampionRating,
        allyDuoRating,
        enemyDuoRating,
        matchupRating,
        allyBlindPickRating,
        enemyBlindPickRating,
        totalRating,
        winrate,
        observedWinrate,
        draftScore,
        breakdown,
    };
}

export type AnalyzeChampionResult = {
    role: Role;
    championKey: string;
    rating: number;
    observedWinrate: number;
    blindPickRisk: number;
    blindPickRating: number;
    wins: number;
    games: number;
    pickratePct: number;
};

export type AnalyzeChampionsResult = {
    championResults: AnalyzeChampionResult[];
    totalRating: number;
};

export function analyzeChampions(
    dataset: Dataset,
    fullDataset: Dataset,
    team: Map<Role, string>,
    params: CalibratedDraftParams = CALIBRATED_DRAFT_PARAMS,
    roleTotals: RoleTotals,
    fullRoleTotals: RoleTotals,
    blend30DaysBase = true,
    roleTierAvgWinrates?: RoleTierAvgWinrates,
    blindPickRiskMap?: Map<string, Record<Role, number>>,
    opponentTeam?: Map<Role, string>,
    temperature = GLOBAL_LOGIT_TEMPERATURE,
): AnalyzeChampionsResult {
    const tierAvgByRole = roleTierAvgWinrates ?? getRoleTierAvgWinrates(dataset);
    const championResults: AnalyzeChampionResult[] = [];
    let totalRating = 0;

    for (const [role, championKey] of team) {
        const isLaneMatched = opponentTeam?.has(role) ?? false;
        const championResult = analyzeChampion(
            dataset,
            fullDataset,
            role,
            championKey,
            params,
            roleTotals,
            fullRoleTotals,
            blend30DaysBase,
            tierAvgByRole[role],
            blindPickRiskMap?.get(championKey)?.[role] ?? 0,
            isLaneMatched,
            temperature,
        );

        championResults.push(championResult);
        totalRating += championResult.rating;
    }

    return {
        championResults,
        totalRating,
    };
}

export function analyzeChampion(
    dataset: Dataset,
    fullDataset: Dataset,
    role: Role,
    championKey: string,
    params: CalibratedDraftParams = CALIBRATED_DRAFT_PARAMS,
    roleTotals: RoleTotals,
    fullRoleTotals: RoleTotals,
    blend30DaysBase = true,
    tierAvgWinrate?: number,
    rawBlindPickRisk = 0,
    isDirectLanePicked = false,
    temperature = GLOBAL_LOGIT_TEMPERATURE,
): AnalyzeChampionResult {
    const championData = dataset.championData[championKey];
    const roleData =
        championData?.statsByRole[role] ?? defaultChampionRoleData();

    const fullChampionRoleData =
        fullDataset.championData[championKey]?.statsByRole[role] ??
        defaultChampionRoleData();

    const { pickratePct, banRate } = resolvePickrateAndBanRate(
        dataset,
        fullDataset,
        roleTotals,
        fullRoleTotals,
        championKey,
        role,
    );

    const effectiveTierAvg =
        tierAvgWinrate ?? getRoleTierAvgWinrates(dataset)[role];
    const baseLogit = computeEffectiveBaseLogit(
        roleData.wins,
        roleData.games,
        fullChampionRoleData.wins,
        fullChampionRoleData.games,
        pickratePct,
        params,
        blend30DaysBase,
        effectiveTierAvg,
        banRate,
    );
    const rating = logitToCalibratedRating(
        baseLogit * (params.baseWeight ?? BASE_COMPONENT_WEIGHT),
        temperature,
    );
    const observedWinrate =
        roleData.games > 0
            ? roleData.wins / roleData.games
            : fullChampionRoleData.games > 0
              ? fullChampionRoleData.wins / fullChampionRoleData.games
              : effectiveTierAvg;

    const appliedRisk = isDirectLanePicked ? 0 : rawBlindPickRisk;
    const blindPickRating = logitToCalibratedRating(
        -params.blindPickRiskWeight * appliedRisk,
        temperature,
    );

    return {
        role,
        championKey,
        rating,
        observedWinrate,
        blindPickRisk: rawBlindPickRisk,
        blindPickRating,
        wins: roleData.wins,
        games: roleData.games,
        pickratePct,
    };
}

export type AnalyzeDuoResult = {
    roleA: Role;
    championKeyA: string;
    roleB: Role;
    championKeyB: string;
    rating: number;
    rawRating: number;
    weight: number;
    wins: number;
    games: number;
};

export type AnalyzeDuosResult = {
    duoResults: AnalyzeDuoResult[];
    totalRating: number;
};

export function analyzeDuos(
    fullDataset: Dataset,
    team: Map<Role, string>,
    calibration: PairCalibration,
    effectiveDamping: number,
    temperature = GLOBAL_LOGIT_TEMPERATURE,
    synergyWeight = SYNERGY_COMPONENT_WEIGHT,
): AnalyzeDuosResult {
    const teamEntries = Array.from(team.entries()).sort((a, b) => a[0] - b[0]);

    const duoResults: AnalyzeDuoResult[] = [];
    let totalRating = 0;

    for (let i = 0; i < teamEntries.length; i++) {
        for (let j = i + 1; j < teamEntries.length; j++) {
            const [role, championKey] = teamEntries[i];
            const [role2, championKey2] = teamEntries[j];
            const roleStats = getStats(fullDataset, championKey, role);
            const champion2RoleStats = getStats(
                fullDataset,
                championKey2,
                role2,
            );
            const tierLogitA = logit(calibration.roleTierAvgWinrates[role]);
            const tierLogitB = logit(calibration.roleTierAvgWinrates[role2]);
            const baseLogitA =
                roleStats.games > 0
                    ? logit(roleStats.wins / roleStats.games) - tierLogitA
                    : 0;
            const baseLogitB =
                champion2RoleStats.games > 0
                    ? logit(
                          champion2RoleStats.wins / champion2RoleStats.games,
                      ) - tierLogitB
                    : 0;

            const duoStats = getStats(
                fullDataset,
                championKey,
                role,
                "duo",
                role2,
                championKey2,
            );
            const champion2DuoStats = getStats(
                fullDataset,
                championKey2,
                role2,
                "duo",
                role,
                championKey,
            );

            const { delta, games } = computePooledDuoDeltaLogit(
                duoStats.wins,
                duoStats.games,
                champion2DuoStats.wins,
                champion2DuoStats.games,
                baseLogitA,
                baseLogitB,
                tierLogitA,
                tierLogitB,
                PAIR_SMALL_SAMPLE_PRIOR,
            );

            const offsetA =
                calibration.duoOffsets.get(championKey)?.[role] ?? 0;
            const offsetB =
                calibration.duoOffsets.get(championKey2)?.[role2] ?? 0;

            const calibratedDeltaLogit = delta - offsetA - offsetB;
            const weight =
                getDuoRoleWeight(role, role2) *
                getPairReliability(games, isDirectDuoPair(role, role2));
            const dampedRatingLogit =
                calibratedDeltaLogit * weight * effectiveDamping;
            const rating = logitToCalibratedRating(
                dampedRatingLogit * synergyWeight,
                temperature,
            );

            const { delta: rawDeltaLogit } = computePooledDuoDeltaLogit(
                duoStats.wins,
                duoStats.games,
                champion2DuoStats.wins,
                champion2DuoStats.games,
                baseLogitA,
                baseLogitB,
                tierLogitA,
                tierLogitB,
                0,
            );
            const centeredRawLogit = rawDeltaLogit - offsetA - offsetB;

            duoResults.push({
                roleA: role,
                championKeyA: championKey,
                roleB: role2,
                championKeyB: championKey2,
                rating,
                rawRating: logitToCalibratedRating(
                    calibratedDeltaLogit,
                    temperature,
                ),
                weight,
                wins: games > 0 ? sigmoid(centeredRawLogit) * games : 0,
                games,
            });
            totalRating += rating;
        }
    }

    return {
        duoResults,
        totalRating,
    };
}

export type AnalyzeMatchupResult = {
    roleA: Role;
    championKeyA: string;
    roleB: Role;
    championKeyB: string;
    rating: number;
    rawRating: number;
    weight: number;
    wins: number;
    games: number;
};

export type AnalyzeMatchupsResult = {
    matchupResults: AnalyzeMatchupResult[];
    totalRating: number;
};

export function analyzeMatchups(
    fullDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    calibration: PairCalibration,
    effectiveDamping: number,
    temperature = GLOBAL_LOGIT_TEMPERATURE,
    matchupWeight = MATCHUP_COMPONENT_WEIGHT,
): AnalyzeMatchupsResult {
    const matchupResults: AnalyzeMatchupResult[] = [];
    let totalRating = 0;

    for (const [allyRole, allyChampionKey] of team) {
        for (const [enemyRole, enemyChampionKey] of enemy) {
            const roleStats = getStats(fullDataset, allyChampionKey, allyRole);
            const enemyRoleStats = getStats(
                fullDataset,
                enemyChampionKey,
                enemyRole,
            );
            const tierLogitA = logit(
                calibration.roleTierAvgWinrates[allyRole],
            );
            const tierLogitB = logit(
                calibration.roleTierAvgWinrates[enemyRole],
            );
            const baseLogitA =
                roleStats.games > 0
                    ? logit(roleStats.wins / roleStats.games) - tierLogitA
                    : 0;
            const baseLogitB =
                enemyRoleStats.games > 0
                    ? logit(enemyRoleStats.wins / enemyRoleStats.games) -
                      tierLogitB
                    : 0;

            const matchupStats = getStats(
                fullDataset,
                allyChampionKey,
                allyRole,
                "matchup",
                enemyRole,
                enemyChampionKey,
            );
            const enemyMatchupStats = getStats(
                fullDataset,
                enemyChampionKey,
                enemyRole,
                "matchup",
                allyRole,
                allyChampionKey,
            );

            const { delta, games } = computePooledMatchupDeltaLogit(
                matchupStats.wins,
                matchupStats.games,
                enemyMatchupStats.wins,
                enemyMatchupStats.games,
                baseLogitA,
                baseLogitB,
                tierLogitA,
                tierLogitB,
                PAIR_SMALL_SAMPLE_PRIOR,
            );

            const offsetA =
                calibration.matchupOffsets.get(allyChampionKey)?.[allyRole] ??
                0;
            const offsetB =
                calibration.matchupOffsets.get(enemyChampionKey)?.[enemyRole] ??
                0;

            const calibratedDeltaLogit = delta - offsetA + offsetB;
            const weight =
                getMatchupRoleWeight(allyRole, enemyRole) *
                getPairReliability(
                    games,
                    isDirectMatchupPair(allyRole, enemyRole),
                );
            const dampedRatingLogit =
                calibratedDeltaLogit * weight * effectiveDamping;
            const rating = logitToCalibratedRating(
                dampedRatingLogit * matchupWeight,
                temperature,
            );

            const { delta: rawDeltaLogit } = computePooledMatchupDeltaLogit(
                matchupStats.wins,
                matchupStats.games,
                enemyMatchupStats.wins,
                enemyMatchupStats.games,
                baseLogitA,
                baseLogitB,
                tierLogitA,
                tierLogitB,
                0,
            );
            const centeredRawLogit = rawDeltaLogit - offsetA + offsetB;

            matchupResults.push({
                roleA: allyRole,
                championKeyA: allyChampionKey,
                roleB: enemyRole,
                championKeyB: enemyChampionKey,
                rating,
                rawRating: logitToCalibratedRating(
                    calibratedDeltaLogit,
                    temperature,
                ),
                weight,
                wins: games > 0 ? sigmoid(centeredRawLogit) * games : 0,
                games,
            });
            totalRating += rating;
        }
    }

    return {
        matchupResults,
        totalRating,
    };
}
