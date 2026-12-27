import type { RoleBuildSnapshot } from "@shakedown/core/src/builds/types";
import type { DraftHistoryEntry } from "@shakedown/core/src/draft/history";
import type { ChampionDamageProfile } from "@shakedown/core/src/models/dataset/ChampionDamageProfile";

export type AppGameMode = "sr" | "aram" | "arena" | "unsupported";

export type ManualGameMode = "sr" | "aram" | "arena";

export type StoredHistoryMode = "sr" | "aram" | "arena";

export type LcuModeMeta = {
    queueId: number | null;
    rawGameMode: string | null;
    mapId: number | null;
    isCustomGame: boolean;
    pickType?: string | null;
    resolvedMode: AppGameMode | null;
};

export type LolChampSelectBenchChampion = {
    championId: number;
    isPriority: boolean;
};

export type AramChampionStats = {
    id: string;
    key: string;
    name: string;
    i18n?: Record<string, { name?: string }>;
    games: number;
    wins: number;
    winrate: number;
    pickrate: number;
    tier?: string;
    damageProfile: ChampionDamageProfile;
};

export type AramDataset = {
    version: string;
    date: string;
    mode: "aram";
    avgWinrate?: number;
    championData: Record<string, AramChampionStats>;
};

export type AramChampionBuildData = {
    currentPatch?: RoleBuildSnapshot;
    thirtyDays?: RoleBuildSnapshot;
};

export type AramItemBuildsDataset = {
    updatedAt: string;
    ddragonVersion: string;
    mode: "aram";
    builds: Record<string, AramChampionBuildData>;
};

export type AppDraftHistoryEntry = DraftHistoryEntry & {
    mode?: StoredHistoryMode;
    localChampionKey?: string;
    arenaPlacement?: number;
};
