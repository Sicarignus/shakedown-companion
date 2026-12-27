import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
    LiveGameSnapshot as CoreLiveGameSnapshot,
    LivePlayerData as CoreLivePlayerData,
} from "@shakedown/core/src/builds/types";
import type { AppGameMode } from "../types/Aram";

export type LiveRunes = {
    keystoneId?: number | null;
    primaryStyleId?: number | null;
    subStyleId?: number | null;
    generalRuneIds: number[];
    statShardIds: number[];
};

export type LivePlayerRunes = {
    keystoneId?: number | null;
    primaryStyleId?: number | null;
    subStyleId?: number | null;
};

export type LivePlayerData = CoreLivePlayerData & {
    summonerSpellIds?: number[] | null;
    runes?: LivePlayerRunes | null;
};

export type LiveGameSnapshot = Omit<CoreLiveGameSnapshot, "players"> & {
    gameMode?: string | null;
    mapNumber?: number | null;
    detectedMode?: AppGameMode | null;
    activePlayerRunes?: LiveRunes | null;
    players: LivePlayerData[];
    arenaVerifiedAllyRiotIds?: string[] | null;
    arenaTrioVerified?: boolean | null;
};

export const LIVE_GAME_UPDATE_EVENT = "live-game-update";

export function getLiveGameSnapshot() {
    return invoke<LiveGameSnapshot>("get_live_game_snapshot");
}

export function listenLiveGameUpdates(
    handler: (snapshot: LiveGameSnapshot) => void,
) {
    return listen<LiveGameSnapshot>(LIVE_GAME_UPDATE_EVENT, (event) => {
        handler(event.payload);
    });
}
