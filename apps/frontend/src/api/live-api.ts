import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { LiveGameSnapshot } from "@draftgap/core/src/cooldowns/types";

export type RiotApiKeyStatus = {
    hasKey: boolean;
    status: "not_set" | "ok" | "invalid_key" | "rate_limited" | "error";
    platform: string;
    isCustomPlatform: boolean;
};

export type TestRiotApiKeyResult = {
    ok: boolean;
    status: "not_set" | "ok" | "invalid_key" | "rate_limited" | "error";
    platform: string;
    httpStatus?: number;
    message: string;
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

export function setRiotApiKey(key: string | null) {
    return invoke<RiotApiKeyStatus>("set_riot_api_key", { key });
}

export function getRiotApiKeyStatus() {
    return invoke<RiotApiKeyStatus>("get_riot_api_key_status");
}

export function setRiotPlatform(platform: string) {
    return invoke<RiotApiKeyStatus>("set_riot_platform", { platform });
}

export function testRiotApiKey() {
    return invoke<TestRiotApiKeyResult>("test_riot_api_key");
}
