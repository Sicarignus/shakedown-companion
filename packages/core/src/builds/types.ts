export type ItemStatEntry = {
    itemId: string;
    games: number;
    pickrate: number;
    winrate: number;
};

export type StarterBuildEntry = {
    itemIds: string[];
    games: number;
    pickrate: number;
    winrate: number;
};

export type CoreBuildLabel = "MOST_POPULAR" | "HIGHEST_WR" | "ALT_POPULAR";

export type CoreBuildEntry = {
    label: CoreBuildLabel;
    itemIds: [string, string, string];
    games: number;
    pickrate: number;
    winrate: number;
};

export type RoleItemBuildData = {
    games: number;
    source: "current-patch" | "30-days";
    starters: StarterBuildEntry[];
    boots: ItemStatEntry[];
    coreBuilds: CoreBuildEntry[];
    situational: ItemStatEntry[];
};

export type ItemBuildsDataset = {
    updatedAt: string;
    ddragonVersion: string;
    builds: Record<string, Partial<Record<string, RoleItemBuildData>>>;
};

export type StaticItemMeta = {
    name: string;
    icon: string;
    goldTotal: number;
    from?: string[];
    baseItemId?: string;
};

export type EvaluatedRecipeComponent = {
    itemId: string;
    name: string;
    icon: string;
    goldTotal: number;
    requiredCount: number;
    ownedCount: number;
};

export type EvaluatedItemRecipe = {
    owned: boolean;
    remainingGold: number;
    components: EvaluatedRecipeComponent[];
};
