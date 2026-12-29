import { invoke } from "@tauri-apps/api/core";
import {
    LolChampSelectChampSelectSession,
    LolEndOfGameStatsBlock,
    LolGameflowSession,
    LolMatchDetails,
    LolMatchHistoryResponse,
    LolSummonerSummoner,
} from "../types/Lcu";

export async function getChampSelectSession(): Promise<LolChampSelectChampSelectSession | null> {
    return (await invoke(
        "get_champ_select_session",
    )) as LolChampSelectChampSelectSession | null;
}

export async function getCurrentSummoner(): Promise<LolSummonerSummoner | null> {
    return (await invoke("get_current_summoner")) as LolSummonerSummoner | null;
}

export async function getPickableChampionIds(): Promise<number[] | null> {
    return (await invoke("get_pickable_champion_ids")) as number[] | null;
}

export async function getGameflowSession(): Promise<LolGameflowSession | null> {
    return (await invoke("get_gameflow_session")) as LolGameflowSession | null;
}

export async function getEogStatsBlock(): Promise<LolEndOfGameStatsBlock | null> {
    return (await invoke("get_eog_stats_block")) as LolEndOfGameStatsBlock | null;
}

export async function getMatchHistory(): Promise<LolMatchHistoryResponse | null> {
    return (await invoke("get_match_history")) as LolMatchHistoryResponse | null;
}

export async function getMatchDetails(
    gameId: number,
): Promise<LolMatchDetails | null> {
    return (await invoke("get_match_details", {
        gameId,
    })) as LolMatchDetails | null;
}

export async function copyPngToClipboard(
    pngBase64: string,
    rgbaBase64: string,
    width: number,
    height: number,
): Promise<void> {
    await invoke("copy_png_to_clipboard", {
        pngBase64,
        rgbaBase64,
        width,
        height,
    });
}

export async function savePngFile(
    pngBase64: string,
    defaultFilename: string,
): Promise<string | null> {
    return (await invoke("save_png_file", {
        pngBase64,
        defaultFilename,
    })) as string | null;
}

export type ChampionMasteryEntry = {
    championId: number;
    championPoints: number;
    championLevel: number;
    lastPlayTime: number;
};

export type MasteryAccountSnapshot = {
    puuid: string;
    gameName: string;
    tagLine: string;
    syncedAtMs: number;
    champions: ChampionMasteryEntry[];
};

export async function lookupMasteryAccount(
    gameName: string,
    tagLine: string,
): Promise<MasteryAccountSnapshot> {
    return (await invoke("lookup_mastery_account", {
        gameName,
        tagLine,
    })) as MasteryAccountSnapshot;
}

export async function fetchCurrentSummonerMastery(): Promise<MasteryAccountSnapshot> {
    return (await invoke(
        "fetch_current_summoner_mastery",
    )) as MasteryAccountSnapshot;
}

export async function fetchMasteryByPuuid(
    puuid: string,
): Promise<MasteryAccountSnapshot> {
    return (await invoke("fetch_mastery_by_puuid", {
        puuid,
    })) as MasteryAccountSnapshot;
}
