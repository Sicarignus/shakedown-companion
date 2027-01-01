export const DraftTablePlacement = {
    Bottom: "bottom",
    InPlace: "in-place",
} as const;
type DraftTablePlacement =
    (typeof DraftTablePlacement)[keyof typeof DraftTablePlacement];

export type ShakedownConfig = {
    // DRAFT ANALYSIS
    configVersion?: number;
    blend30DaysBase: boolean;
    minPickratePct: number;
    analyzeHovers: boolean;

    // DRAFT SUGGESTIONS
    showFavouritesAtTop: boolean;
    unownedPlacement: DraftTablePlacement;
    masteryComfortEnabled: boolean;
    language: string;

    // MISC
    enableBetaFeatures: boolean;

    // LOL CLIENT
    disableLeagueClientIntegration: boolean;
};
