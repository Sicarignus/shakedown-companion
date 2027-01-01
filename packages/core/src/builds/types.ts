export type SpellSlot = "Q" | "W" | "E" | "R";
export type SkillSlot = SpellSlot;
export type AbilitySlot = "P" | SpellSlot;
export type BasicSpellSlot = "Q" | "W" | "E";
export type BasicSkillOrder = [BasicSpellSlot, BasicSpellSlot, BasicSpellSlot];

export type SkillMaxOrderEntry = {
    order: string[];
    games: number;
    pickrate: number;
    winrate: number;
    earlySkillOrder?: Array<"Q" | "W" | "E" | "R">;
};

export type StaticSpellData = {
    slot: SpellSlot;
    id: string;
    name: string;
    icon: string;
    maxrank: number;
    cooldown: number[];
    rechargeTime?: number[];
    isChargeSpell?: boolean;
};

export type StaticAbilityDetail = {
    slot: AbilitySlot;
    name: string;
    icon: string;
    description: string;
    cooldownBurn?: string;
    costBurn?: string;
    rangeBurn?: string;
};

export type StaticChampionAbilityMeta = {
    passive: StaticAbilityDetail;
    spells: StaticAbilityDetail[];
};

export type StaticChampionData = {
    id: string;
    alias: string;
    name: string;
    difficulty?: 1 | 2 | 3;
    spells: StaticSpellData[];
};

export type StaticItemHaste = {
    name: string;
    abilityHaste: number;
    basicAbilityHaste: number;
    ultimateHaste: number;
};

export type StaticGameData = {
    ddragonVersion: string;
    updatedAt: string;
    champions: Record<string, StaticChampionData>;
    items: Record<string, StaticItemHaste>;
    skillOrders: Record<string, Partial<Record<string, BasicSkillOrder>>>;
    itemMeta?: Record<string, StaticItemMeta>;
    runeTrees?: Record<string, StaticRuneTree>;
    statShards?: Record<string, StaticStatShard>;
    runeMeta?: Record<string, StaticRuneMeta>;
    summonerSpells?: Record<string, StaticSummonerSpell>;
    abilityMeta?: Record<string, StaticChampionAbilityMeta>;
};

export type LiveGamePhase = "not_in_game" | "loading" | "in_game";
export type LiveTeam = "ORDER" | "CHAOS";

export type LivePlayerData = {
    riotId: string;
    championName: string;
    rawChampionName: string;
    team: LiveTeam;
    position: string;
    level: number;
    itemIds: number[];
    kills: number;
    assists: number;
    creepScore: number;
};

export type LiveGameEvent = {
    eventName: string;
    eventTime: number;
    killerName?: string;
    victimName?: string;
    assisters?: string[];
    dragonType?: string;
};

export type LiveGameSnapshot = {
    phase: LiveGamePhase;
    gameTime: number;
    activePlayerTeam: LiveTeam | null;
    activePlayerRiotId: string | null;
    players: LivePlayerData[];
    events: LiveGameEvent[];
};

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
    skillMaxOrders?: SkillMaxOrderEntry[];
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
    description?: string;
    cooldownBurn?: string;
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
