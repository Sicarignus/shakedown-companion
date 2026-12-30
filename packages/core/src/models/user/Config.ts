export const DraftTablePlacement = {
    Bottom: "bottom",
    Hidden: "hidden",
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
    showAdvancedWinrates: boolean;
    masteryComfortEnabled: boolean;
    language: string;

    // MISC
    enableBetaFeatures: boolean;

    // LOL CLIENT
    disableLeagueClientIntegration: boolean;
};
