import {
    BASE_COMPONENT_WEIGHT,
    DEFAULT_BASE_PRIOR_GAMES,
    DEFAULT_BLIND_PICK_RISK_WEIGHT,
    DEFAULT_LOW_PICKRATE_PENALTY,
    DEFAULT_META_PRESENCE_BONUS,
    DEFAULT_PICKRATE_REF_PCT,
    MATCHUP_COMPONENT_WEIGHT,
    SYNERGY_COMPONENT_WEIGHT,
} from "../draft/scoring";

export type CalibratedDraftParams = {
    basePriorGames: number;
    pickrateRefPct: number;
    pickrateExponent: number;
    lowPickratePenalty: number;
    metaPresenceBonus: number;
    banPresenceWeight: number;
    metaGateCenterLogit: number;
    metaGatePrShiftLogit: number;
    metaGateWidthLogit: number;
    interactionDamping: number;
    blindPickRiskWeight: number;
    baseWeight: number;
    matchupWeight: number;
    synergyWeight: number;
    minPickratePct: number;
};

export type MetaFocusParams = CalibratedDraftParams;

/**
 * Authoritative Holdout-validated Option A scoring parameters.
 */
export const CALIBRATED_DRAFT_PARAMS: CalibratedDraftParams = {
    basePriorGames: DEFAULT_BASE_PRIOR_GAMES,
    pickrateRefPct: DEFAULT_PICKRATE_REF_PCT,
    pickrateExponent: 1.5,
    lowPickratePenalty: DEFAULT_LOW_PICKRATE_PENALTY,
    metaPresenceBonus: DEFAULT_META_PRESENCE_BONUS,
    banPresenceWeight: 0.35,
    metaGateCenterLogit: -0.014,
    metaGatePrShiftLogit: 0.02,
    metaGateWidthLogit: 0.011,
    interactionDamping: 0.8,
    blindPickRiskWeight: DEFAULT_BLIND_PICK_RISK_WEIGHT,
    baseWeight: BASE_COMPONENT_WEIGHT,
    matchupWeight: MATCHUP_COMPONENT_WEIGHT,
    synergyWeight: SYNERGY_COMPONENT_WEIGHT,
    minPickratePct: 1.0,
};
