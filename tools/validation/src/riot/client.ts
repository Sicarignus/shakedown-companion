import {
    RANKED_SOLO_QUEUE_NAME,
    getClusterHost,
    getPlatformHost,
    type LeagueDivision,
    type LeagueTier,
    type RiotCluster,
    type RiotRegion,
} from "../config";
import type { PerHostRateLimiter } from "./rate-limiter";

export type RiotLeagueEntryDto = {
    leagueId?: string;
    summonerId?: string;
    puuid?: string;
    queueType?: string;
    tier?: string;
    rank?: string;
    leaguePoints?: number;
    wins?: number;
    losses?: number;
};

export type RiotLeagueListDto = {
    leagueId?: string;
    tier?: string;
    entries?: RiotLeagueEntryDto[];
};

export type RiotSummonerDto = {
    id?: string;
    puuid?: string;
    summonerLevel?: number;
};

export type RiotMatchParticipantDto = {
    puuid?: string;
    championId?: number;
    championName?: string;
    teamId?: number;
    teamPosition?: string;
    individualPosition?: string;
    win?: boolean;
    gameEndedInEarlySurrender?: boolean;
    gameEndedInSurrender?: boolean;
    summoner1Id?: number;
    summoner2Id?: number;
};

export type RiotMatchTeamDto = {
    teamId?: number;
    win?: boolean;
    bans?: { championId?: number; pickTurn?: number }[];
};

export type RiotMatchDto = {
    metadata?: {
        dataVersion?: string;
        matchId?: string;
        participants?: string[];
    };
    info?: {
        endOfGameResult?: string;
        gameCreation?: number;
        gameDuration?: number;
        gameEndTimestamp?: number;
        gameId?: number;
        gameMode?: string;
        gameName?: string;
        gameStartTimestamp?: number;
        gameType?: string;
        gameVersion?: string;
        mapId?: number;
        queueId?: number;
        participants?: RiotMatchParticipantDto[];
        teams?: RiotMatchTeamDto[];
    };
};

export type ClientCallCounters = {
    leagueV4Calls: number;
    summonerV4FallbackCalls: number;
    matchIdsCalls: number;
    matchDetailCalls: number;
};

export class RiotApiClient {
    private readonly rateLimiter: PerHostRateLimiter;
    private readonly apiKey: string;

    readonly counters: ClientCallCounters = {
        leagueV4Calls: 0,
        summonerV4FallbackCalls: 0,
        matchIdsCalls: 0,
        matchDetailCalls: 0,
    };

    constructor(rateLimiter: PerHostRateLimiter, apiKey: string) {
        this.rateLimiter = rateLimiter;
        this.apiKey = apiKey;
    }

    async getLeagueEntries(
        region: RiotRegion,
        tier: Exclude<LeagueTier, "MASTER" | "GRANDMASTER" | "CHALLENGER">,
        division: LeagueDivision,
        page: number,
        signal?: AbortSignal,
    ): Promise<RiotLeagueEntryDto[]> {
        this.counters.leagueV4Calls++;
        const host = getPlatformHost(region);
        const url = `https://${host}/lol/league/v4/entries/${RANKED_SOLO_QUEUE_NAME}/${tier}/${division}?page=${page}`;
        const res = await this.rateLimiter.requestJson<RiotLeagueEntryDto[]>(url, {
            methodKey: "league-v4-entries",
            apiKey: this.apiKey,
            signal,
        });
        return res.data ?? [];
    }

    async getApexLeague(
        region: RiotRegion,
        tier: "MASTER" | "GRANDMASTER" | "CHALLENGER",
        signal?: AbortSignal,
    ): Promise<RiotLeagueEntryDto[]> {
        this.counters.leagueV4Calls++;
        const host = getPlatformHost(region);
        const endpoint =
            tier === "MASTER"
                ? "masterleagues"
                : tier === "GRANDMASTER"
                  ? "grandmasterleagues"
                  : "challengerleagues";
        const url = `https://${host}/lol/league/v4/${endpoint}/by-queue/${RANKED_SOLO_QUEUE_NAME}`;
        const res = await this.rateLimiter.requestJson<RiotLeagueListDto>(url, {
            methodKey: `league-v4-${endpoint}`,
            apiKey: this.apiKey,
            signal,
        });
        return res.data?.entries ?? [];
    }

    async getSummonerById(
        region: RiotRegion,
        encryptedSummonerId: string,
        signal?: AbortSignal,
    ): Promise<RiotSummonerDto | null> {
        this.counters.summonerV4FallbackCalls++;
        const host = getPlatformHost(region);
        const url = `https://${host}/lol/summoner/v4/summoners/${encodeURIComponent(encryptedSummonerId)}`;
        const res = await this.rateLimiter.requestJson<RiotSummonerDto>(url, {
            methodKey: "summoner-v4-by-id",
            apiKey: this.apiKey,
            signal,
        });
        return res.data;
    }

    async getMatchIdsByPuuid(
        cluster: RiotCluster,
        puuid: string,
        params: {
            startTimeSec: number;
            queue?: number;
            type?: string;
            start?: number;
            count?: number;
        },
        signal?: AbortSignal,
    ): Promise<string[]> {
        this.counters.matchIdsCalls++;
        const host = getClusterHost(cluster);
        const query = new URLSearchParams();
        query.set("queue", String(params.queue ?? 420));
        query.set("type", params.type ?? "ranked");
        query.set("startTime", String(params.startTimeSec));
        query.set("start", String(params.start ?? 0));
        query.set("count", String(params.count ?? 20));

        const url = `https://${host}/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids?${query.toString()}`;
        const res = await this.rateLimiter.requestJson<string[]>(url, {
            methodKey: "match-v5-ids",
            apiKey: this.apiKey,
            signal,
        });
        return res.data ?? [];
    }

    async getMatchById(
        cluster: RiotCluster,
        matchId: string,
        signal?: AbortSignal,
    ): Promise<RiotMatchDto | null> {
        this.counters.matchDetailCalls++;
        const host = getClusterHost(cluster);
        const url = `https://${host}/lol/match/v5/matches/${encodeURIComponent(matchId)}`;
        const res = await this.rateLimiter.requestJson<RiotMatchDto>(url, {
            methodKey: "match-v5-detail",
            apiKey: this.apiKey,
            signal,
        });
        return res.data;
    }
}
