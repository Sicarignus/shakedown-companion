import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { LiveGameSnapshot } from "@draftgap/core/src/builds/types";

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
