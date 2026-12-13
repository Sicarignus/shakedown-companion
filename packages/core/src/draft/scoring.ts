import { Role } from "../models/Role";
import { logit, logitToRating, ratingToLogit, sigmoid } from "../rating/ratings";
import type { MetaFocusParams } from "../risk/risk-level";

export const PAIR_RELIABILITY_K_LANE = 500;
export const PAIR_RELIABILITY_K_CROSS = 1400;
export const PAIR_SMALL_SAMPLE_PRIOR = 50;
export const GLOBAL_LOGIT_TEMPERATURE = 1.0;
export const BASE_COMPONENT_WEIGHT = 0.85;
export const MATCHUP_COMPONENT_WEIGHT = 1.33;
export const SYNERGY_COMPONENT_WEIGHT = 1.13;
export const DEFAULT_BASE_PRIOR_GAMES = 180;
export const DEFAULT_PICKRATE_REF_PCT = 0.25;
export const DEFAULT_LOW_PICKRATE_PENALTY = 3.0;
export const DEFAULT_META_PRESENCE_BONUS = 0.25;
export const DEFAULT_BLIND_PICK_RISK_WEIGHT = 0.35;

const TRUST_SMOOTHING_LOGIT = 0.02;

function softplus(x: number, tau: number) {
    const u = x / tau;
    if (u > 20) return x;
    if (u < -20) return 0;
    return tau * Math.log1p(Math.exp(u));
}

export function isDirectMatchupPair(roleA: Role, roleB: Role) {
    return roleA === roleB;
}

export function isDirectDuoPair(roleA: Role, roleB: Role) {
    return (
        (roleA === Role.Bottom && roleB === Role.Support) ||
        (roleA === Role.Support && roleB === Role.Bottom)
    );
}

/**
 * Converts champion-role games into true match pickrate percentage (% of games
 * in which the champion appears in this role on either team).
 */
export function getChampionMatchPickratePct(
    games: number,
    totalRoleGames: number,
) {
    if (games <= 0 || totalRoleGames <= 0) return 0;
    return (games / totalRoleGames) * 200;
}

/**
 * Adjusts raw match pickrate for ban rate so heavily banned meta champions
 * are not treated as niche OTP picks.
 */
export function getEffectivePickratePct(
    matchPickratePct: number,
    banRate = 0,
) {
    if (matchPickratePct <= 0 || !Number.isFinite(matchPickratePct)) return 0;
    const safeBanRate = Number.isFinite(banRate)
        ? Math.min(1, Math.max(0, banRate))
        : 0;
    return matchPickratePct / Math.max(0.15, 1 - safeBanRate);
}

/**
 * Smooth Hill saturation weight in [0, 1] that approaches 1 for mainstream
 * pickrates and pulls ultra-niche picks toward 0.
 */
export function getPickrateWeight(
    matchPickratePct: number,
    pickrateRefPct: number,
    pickrateExponent = 2,
) {
    if (matchPickratePct <= 0 || pickrateRefPct <= 0) return 0;
    const pExp = Math.pow(matchPickratePct, pickrateExponent);
    const refExp = Math.pow(pickrateRefPct, pickrateExponent);
    return pExp / (pExp + refExp);
}

/**
 * Sample-size reliability in [0, 1] using `games / (games + K)`, with tighter
 * shrinkage (`PAIR_RELIABILITY_K_LANE`) for direct lane/bot pairs and heavier
 * shrinkage (`PAIR_RELIABILITY_K_CROSS`) for cross-map pairs.
 */
export function getPairReliability(
    games: number,
    isDirectPair: boolean,
    kLane = PAIR_RELIABILITY_K_LANE,
    kCross = PAIR_RELIABILITY_K_CROSS,
) {
    if (games <= 0 || !Number.isFinite(games)) return 0;
    const k = isDirectPair ? kLane : kCross;
    return k > 0 ? games / (games + k) : 1;
}

/**
 * Principled structural role weights: direct lane matchups carry full weight
 * (1.0), jungle/bot-lane interactions carry high weight (0.85), and cross-map
 * interactions carry moderate weight (0.70) while noise shrinks via `K_cross`.
 */
export function getMatchupRoleWeight(roleA: Role, roleB: Role) {
    if (isDirectMatchupPair(roleA, roleB)) return 1.0;
    if (
        roleA === Role.Jungle ||
        roleB === Role.Jungle ||
        isDirectDuoPair(roleA, roleB)
    ) {
        return 0.85;
    }
    return 0.7;
}

/**
 * Weights bot-lane duos highest (0.90), jungle-lane duos moderately high
 * (0.75), and cross-lane synergies more conservatively (0.65).
 */
export function getDuoRoleWeight(roleA: Role, roleB: Role) {
    if (isDirectDuoPair(roleA, roleB)) return 0.9;
    if (roleA === Role.Jungle || roleB === Role.Jungle) return 0.75;
    return 0.65;
}

/**
 * Scales configured 5v5 `interactionDamping` by draft size so a single 1v1
 * counterpick (or single 2v0 duo) gets 100% weight while smoothly decaying to
 * `interactionDamping` at full 5v5 (`m = 9` interactions per champion).
 * Strictly symmetric under swapping `allyCount` and `enemyCount`.
 */
export function getEffectiveInteractionDamping(
    interactionDamping: number,
    allyCount: number,
    enemyCount: number,
) {
    const activeInteractionsPerChamp = Math.max(1, allyCount + enemyCount - 1);
    const t = Math.min(1, Math.max(0, (activeInteractionsPerChamp - 1) / 8));
    return 1 - (1 - interactionDamping) * t;
}

export const BLEND_30_DAYS_PRIOR_GAMES = 3000;

/**
 * Smooth, differentiable, strictly monotonic base-score curve in natural
 * log-odds space combining:
 * 1) Current-patch Bayesian shrinkage toward empirical `tierAvgWinrate`
 *    (optionally blended with 30d stats up to BLEND_30_DAYS_PRIOR_GAMES)
 * 2) C-infinity multiplicative pickrate trust on positive `bayesLogit` (with
 *    slope `wPR + (1 - wPR) * sigmoid(-x / tau)` via softplus integration so
 *    negative winrates retain slope ~1.0 without upward buffing or non-monotonic dips)
 * 3) Smooth Hill-based OTP/niche inflation bias subtraction
 * 4) Smooth sigmoid-gated logarithmic meta presence bonus using effective PR
 *    and ban-rate presence
 */
export function computeEffectiveBaseLogit(
    wins: number,
    games: number,
    fullWins: number,
    fullGames: number,
    matchPickratePct: number,
    params: MetaFocusParams,
    blend30DaysBase = true,
    tierAvgWinrate = 0.5,
    banRate = 0,
) {
    let effectiveWins = games > 0 ? wins : 0;
    let effectiveGames = games > 0 ? games : 0;

    if (blend30DaysBase && fullGames > 0) {
        const fullWr = fullWins / fullGames;
        const blendPrior = Math.min(BLEND_30_DAYS_PRIOR_GAMES, fullGames);
        effectiveWins += blendPrior * fullWr;
        effectiveGames += blendPrior;
    }

    const safeTierAvg = Number.isFinite(tierAvgWinrate)
        ? Math.min(0.999, Math.max(0.001, tierAvgWinrate))
        : 0.5;
    const shrunkWinrate =
        (effectiveWins + params.basePriorGames * safeTierAvg) /
        (effectiveGames + params.basePriorGames);
    const bayesLogit = logit(shrunkWinrate) - logit(safeTierAvg);

    const safeBanRate = Number.isFinite(banRate)
        ? Math.min(1, Math.max(0, banRate))
        : 0;
    const effectivePr = getEffectivePickratePct(matchPickratePct, safeBanRate);
    const wPR = getPickrateWeight(
        effectivePr,
        params.pickrateRefPct,
        params.pickrateExponent,
    );

    const otpBiasLogit = ratingToLogit(params.lowPickratePenalty);
    const trustedLogit =
        bayesLogit -
        (1 - wPR) * softplus(bayesLogit, TRUST_SMOOTHING_LOGIT);
    const coreLogit = trustedLogit - otpBiasLogit * (1 - wPR);

    const presencePct =
        effectivePr + params.banPresenceWeight * safeBanRate * 100;
    const gateCenter =
        params.metaGateCenterLogit -
        params.metaGatePrShiftLogit * Math.tanh(presencePct / 15);
    const metaGate = sigmoid(
        (bayesLogit - gateCenter) / Math.max(1e-4, params.metaGateWidthLogit),
    );
    const metaBonusLogit =
        metaGate *
        ratingToLogit(params.metaPresenceBonus) *
        Math.log1p(Math.max(0, presencePct));

    return coreLogit + metaBonusLogit;
}

/**
 * Projects a raw model natural log-odds contribution onto the calibrated display
 * rating scale using `GLOBAL_LOGIT_TEMPERATURE` (rank- and symmetry-invariant).
 */
export function logitToCalibratedRating(
    rawLogit: number,
    temperature = GLOBAL_LOGIT_TEMPERATURE,
) {
    if (!Number.isFinite(rawLogit)) return 0;
    return logitToRating(rawLogit * temperature);
}

/**
 * Calibrated Elo-scaled convenience wrapper over `computeEffectiveBaseLogit` for UI callers.
 */
export function computeEffectiveBaseRating(
    wins: number,
    games: number,
    fullWins: number,
    fullGames: number,
    matchPickratePct: number,
    params: MetaFocusParams,
    blend30DaysBase = true,
    tierAvgWinrate = 0.5,
    banRate = 0,
    temperature = GLOBAL_LOGIT_TEMPERATURE,
    baseWeight = BASE_COMPONENT_WEIGHT,
) {
    return logitToCalibratedRating(
        computeEffectiveBaseLogit(
            wins,
            games,
            fullWins,
            fullGames,
            matchPickratePct,
            params,
            blend30DaysBase,
            tierAvgWinrate,
            banRate,
        ) * baseWeight,
        temperature,
    );
}
