import type {
    CoreBuildEntry,
    ItemStatEntry,
    SkillMaxOrderEntry,
    StarterBuildEntry,
    StaticItemMeta,
} from "@shakedown/core/src/builds/types";
import type { ChampionDamageProfile } from "@shakedown/core/src/models/dataset/ChampionDamageProfile";

export type ArenaAugmentRarity = "silver" | "gold" | "prismatic" | "event";

export type ArenaAugmentFilterRarity = "all" | "prismatic" | "gold" | "silver";

/** Compact tuple: [winrate(0..1), delta1(0..1), games] */
export type ArenaSynergyTuple = [number, number, number];

export type ArenaChampionStats = {
    id: string;
    key: string;
    name: string;
    i18n?: Record<string, { name?: string }>;
    games: number;
    wins: number;
    winrate: number; // Top-3 rate (0..1)
    firstPlaceRate: number; // 1st place rate (0..1)
    placements: [number, number, number, number, number, number]; // p1..p6 (0..1)
    avgPlacement: number; // 1.00..6.00
    pickrate: number; // 0..1
    banrate: number; // 0..1
    rank?: number;
    rankTotal?: number;
    tier?: string;
    damageProfile: ChampionDamageProfile;
    synergies: Record<string, ArenaSynergyTuple>;
};

export type ArenaDataset = {
    version: string;
    date: string;
    mode: "arena";
    avgWinrate?: number;
    championData: Record<string, ArenaChampionStats>;
};

export type ArenaAugmentStat = {
    id: number;
    games: number;
    pickrate: number; // 0..1
    winrate: number; // Top-3 rate (0..1)
    slots: [number, number, number, number]; // pick counts in augment1..augment4
};

export type ArenaCoreBuildEntry = Omit<CoreBuildEntry, "itemIds"> & {
    itemIds: string[];
};

export type ArenaBuildSnapshot = {
    games: number;
    augments: ArenaAugmentStat[];
    prismatics: ItemStatEntry[];
    starters: StarterBuildEntry[];
    boots: ItemStatEntry[];
    coreBuilds: ArenaCoreBuildEntry[];
    situational: ItemStatEntry[];
    earlySkillOrder?: Array<"Q" | "W" | "E" | "R">;
    skillMaxOrders?: SkillMaxOrderEntry[];
};

export type ArenaChampionBuildData = {
    currentPatch?: ArenaBuildSnapshot;
    thirtyDays?: ArenaBuildSnapshot;
};

export type ArenaItemBuildsDataset = {
    updatedAt: string;
    ddragonVersion: string;
    mode: "arena";
    builds: Record<string, ArenaChampionBuildData>;
};

export type ArenaAugmentMeta = {
    id: number;
    name: string;
    description?: string;
    rarity: ArenaAugmentRarity;
    iconUrl: string;
};

export type ArenaStaticItemMeta = StaticItemMeta & {
    iconUrl?: string;
};

export type ArenaStaticData = {
    ddragonVersion: string;
    updatedAt: string;
    mode: "arena";
    augments: Record<string, ArenaAugmentMeta>;
    items: Record<string, ArenaStaticItemMeta>;
};

export type ArenaTrioPlayer = {
    puuid?: string | null;
    summonerId?: number | null;
    riotId?: string | null;
    summonerName?: string | null;
    championId?: number | null;
    subteamId?: number | null;
};

export type ArenaTrioMeta = {
    gameId?: number | null;
    subteamId?: number | null;
    localPlayerChampionId?: number | null;
    source: string;
    verified: boolean;
    players: ArenaTrioPlayer[];
};

export type ResolvedArenaBuild = {
    snapshot: ArenaBuildSnapshot;
    used30DayData: boolean;
    source: "current-patch" | "blend" | "30-days";
    currentPatchGames: number;
    thirtyDayGames: number;
};
