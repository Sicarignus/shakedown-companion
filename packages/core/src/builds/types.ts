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

export type CoreBuildLabel =
    | "MOST_POPULAR"
    | "HIGHEST_WR"
    | "ALT_STYLE"
    | "ALT_POPULAR";

export type CoreBuildEntry = {
    label: CoreBuildLabel;
    itemIds: [string, string, string];
    games: number;
    pickrate: number;
    winrate: number;
};

export type RunePageEntry = {
    primaryStyleId: number;
    subStyleId: number;
    primaryPerks: number[];
    secondaryPerks: number[];
    statShards: number[];
    games: number;
    pickrate: number;
    winrate: number;
};

export type SummonerPairEntry = {
    spellIds: [string, string];
    games: number;
    pickrate: number;
    winrate: number;
};

export type RoleBuildSnapshot = {
    games: number;
    starters: StarterBuildEntry[];
    boots: ItemStatEntry[];
    supportUpgrades?: ItemStatEntry[];
    coreBuilds: CoreBuildEntry[];
    situational: ItemStatEntry[];
    earlySkillOrder?: Array<"Q" | "W" | "E" | "R">;
    runePages: RunePageEntry[];
    summoners: SummonerPairEntry[];
};

export type RoleItemBuildData = {
    currentPatch?: RoleBuildSnapshot;
    thirtyDays?: RoleBuildSnapshot;
};

export type ResolvedRoleBuild = {
    snapshot: RoleBuildSnapshot;
    role: string;
    used30DayData: boolean;
    source: "current-patch" | "30-days";
};

export type StaticRuneSlotEntry = {
    id: number;
    name: string;
    icon: string;
};

export type StaticRuneTree = {
    id: number;
    name: string;
    icon: string;
    slots: StaticRuneSlotEntry[][];
};

export type StaticStatShard = {
    id: number;
    name: string;
    icon: string;
    description?: string;
};

export type StaticRuneMeta = {
    name: string;
    icon: string;
    treeName?: string;
    description: string;
};

export type StaticSummonerSpell = {
    key: string;
    id: string;
    name: string;
    icon: string;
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
    goldBase?: number;
    from?: string[];
    baseItemId?: string;
    plaintext?: string;
    description?: string;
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
