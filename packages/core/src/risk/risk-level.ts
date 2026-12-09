export const MetaFocus = ["meta", "balanced", "pocket", "custom"] as const;

export type MetaFocus = (typeof MetaFocus)[number];

export const displayNameByMetaFocus: Record<MetaFocus, string> = {
    meta: "Meta",
    balanced: "Balanced",
    pocket: "Pocket",
    custom: "Custom",
};

export type CustomCurveConfig = {
    pickrateRefPct: number;
    pickrateExponent: number;
    lowPickratePenalty: number;
    metaPresenceBonus: number;
    interactionDamping: number;
    blindPickRiskWeight: number;
};

export type MetaFocusParams = {
    basePriorGames: number;
    relPriorGames: number;
    buildPriorGames: number;
    pickrateRefPct: number;
    pickrateExponent: number;
    lowPickratePenalty: number;
    metaPresenceBonus: number;
    banPresenceWeight: number;
    metaGateCenterLogit: number;
    metaGatePrShiftLogit: number;
    metaGateWidthLogit: number;
    matchupBaseReliability: number;
    interactionDamping: number;
    blindPickRiskWeight: number;
    minPickratePct: number;
};

export const metaFocusParams: Record<
    Exclude<MetaFocus, "custom">,
    MetaFocusParams
> = {
    meta: {
        basePriorGames: 2000,
        relPriorGames: 1500,
        buildPriorGames: 2000,
        pickrateRefPct: 2.6,
        pickrateExponent: 1.5,
        lowPickratePenalty: 4.5,
        metaPresenceBonus: 3.3,
        banPresenceWeight: 0.35,
        metaGateCenterLogit: -0.014,
        metaGatePrShiftLogit: 0.02,
        metaGateWidthLogit: 0.011,
        matchupBaseReliability: 0.2,
        interactionDamping: 0.8,
        blindPickRiskWeight: 0.45,
        minPickratePct: 1.5,
    },
    balanced: {
        basePriorGames: 1500,
        relPriorGames: 1000,
        buildPriorGames: 1000,
        pickrateRefPct: 2.3,
        pickrateExponent: 1.5,
        lowPickratePenalty: 3.5,
        metaPresenceBonus: 2.8,
        banPresenceWeight: 0.35,
        metaGateCenterLogit: -0.014,
        metaGatePrShiftLogit: 0.02,
        metaGateWidthLogit: 0.011,
        matchupBaseReliability: 0.3,
        interactionDamping: 0.8,
        blindPickRiskWeight: 0.35,
        minPickratePct: 1.0,
    },
    pocket: {
        basePriorGames: 750,
        relPriorGames: 500,
        buildPriorGames: 500,
        pickrateRefPct: 0.9,
        pickrateExponent: 1.5,
        lowPickratePenalty: 1.5,
        metaPresenceBonus: 0.8,
        banPresenceWeight: 0.25,
        metaGateCenterLogit: -0.014,
        metaGatePrShiftLogit: 0.014,
        metaGateWidthLogit: 0.011,
        matchupBaseReliability: 0.6,
        interactionDamping: 0.8,
        blindPickRiskWeight: 0.15,
        minPickratePct: 0.2,
    },
};

export const DEFAULT_CUSTOM_CURVE: CustomCurveConfig = {
    pickrateRefPct: metaFocusParams.balanced.pickrateRefPct,
    pickrateExponent: metaFocusParams.balanced.pickrateExponent,
    lowPickratePenalty: metaFocusParams.balanced.lowPickratePenalty,
    metaPresenceBonus: metaFocusParams.balanced.metaPresenceBonus,
    interactionDamping: metaFocusParams.balanced.interactionDamping,
    blindPickRiskWeight: metaFocusParams.balanced.blindPickRiskWeight,
};

function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}

export function normalizeCustomCurve(
    value: Partial<CustomCurveConfig> | undefined,
): CustomCurveConfig {
    return {
        pickrateRefPct:
            typeof value?.pickrateRefPct === "number" &&
            Number.isFinite(value.pickrateRefPct)
                ? clamp(value.pickrateRefPct, 0.25, 6)
                : DEFAULT_CUSTOM_CURVE.pickrateRefPct,
        pickrateExponent:
            typeof value?.pickrateExponent === "number" &&
            Number.isFinite(value.pickrateExponent)
                ? clamp(value.pickrateExponent, 0.5, 3.5)
                : DEFAULT_CUSTOM_CURVE.pickrateExponent,
        lowPickratePenalty:
            typeof value?.lowPickratePenalty === "number" &&
            Number.isFinite(value.lowPickratePenalty)
                ? clamp(value.lowPickratePenalty, 0, 15)
                : DEFAULT_CUSTOM_CURVE.lowPickratePenalty,
        metaPresenceBonus:
            typeof value?.metaPresenceBonus === "number" &&
            Number.isFinite(value.metaPresenceBonus)
                ? clamp(value.metaPresenceBonus, 0, 5)
                : DEFAULT_CUSTOM_CURVE.metaPresenceBonus,
        interactionDamping:
            typeof value?.interactionDamping === "number" &&
            Number.isFinite(value.interactionDamping)
                ? clamp(value.interactionDamping, 0.5, 1)
                : DEFAULT_CUSTOM_CURVE.interactionDamping,
        blindPickRiskWeight:
            typeof value?.blindPickRiskWeight === "number" &&
            Number.isFinite(value.blindPickRiskWeight)
                ? clamp(value.blindPickRiskWeight, 0, 1)
                : DEFAULT_CUSTOM_CURVE.blindPickRiskWeight,
    };
}

export function resolveMetaFocusParams(
    metaFocus: unknown,
    customCurve?: Partial<CustomCurveConfig>,
): MetaFocusParams {
    const normalized = normalizeMetaFocus(metaFocus);
    if (normalized !== "custom") {
        return metaFocusParams[normalized];
    }

    return {
        ...metaFocusParams.balanced,
        ...normalizeCustomCurve(customCurve),
    };
}

export function normalizeMetaFocus(value: unknown): MetaFocus {
    if (
        value === "meta" ||
        value === "balanced" ||
        value === "pocket" ||
        value === "custom"
    ) {
        return value;
    }
    return "balanced";
}

export function getDefaultMinPickratePct(metaFocus: unknown) {
    const normalized = normalizeMetaFocus(metaFocus);
    if (normalized === "custom") {
        return metaFocusParams.balanced.minPickratePct;
    }
    return metaFocusParams[normalized].minPickratePct;
}
