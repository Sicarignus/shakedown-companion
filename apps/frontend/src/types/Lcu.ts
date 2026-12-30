import type { LcuModeMeta, LolChampSelectBenchChampion } from "./Aram";
import type { ArenaTrioMeta } from "./Arena";

export type LolChampSelectChampSelectSession = {
    actions: LolChampSelectChampSelectAction[][];
    allowBattleBoost: boolean;
    allowDuplicatePicks: boolean;
    allowLockedEvents: boolean;
    allowSkinSelection: boolean;
    bans: LolChampSelectChampSelectBans;
    benchChampionIds: number[];
    benchChampions?: LolChampSelectBenchChampion[];
    benchEnabled: boolean;
    boostableSkinCount: number;
    chatDetails: LolChampSelectChampSelectChatRoomDetails;
    counter: number;
    entitledFeatureState: LolChampSelectChampSelectEntitledFeatureState;
    gameId: number;
    hasSimultaneousBans: boolean;
    hasSimultaneousPicks: boolean;
    isCustomGame: boolean;
    isSpectating: boolean;
    localPlayerCellId: number;
    lockedEventIndex: number;
    myTeam: LolChampSelectChampSelectPlayerSelection[];
    recoveryCounter: number;
    rerollsRemaining: number;
    skipChampionSelect: boolean;
    theirTeam: LolChampSelectChampSelectPlayerSelection[];
    timer: LolChampSelectChampSelectTimer;
    trades: LolChampSelectChampSelectTradeContract[];
};

export type LolChampSelectChampSelectAction = {
    actorCellId: number;
    championId: number;
    completed: boolean;
    id: number;
    isAllyAction: boolean;
    isInProgress: boolean;
    pickTurn: number;
    type: string;
};

export type LolChampSelectChampSelectBans = {
    myTeamBans: number[];
    numBans: number;
    theirTeamBans: number[];
};

export type LolChampSelectChampSelectChatRoomDetails = {
    chatRoomName: string;
    chatRoomPassword: string;
};

export type LolChampSelectChampSelectEntitledFeatureState = {
    additionalRerolls: number;
    unlockedSkinIds: number[];
};

export type LolChampSelectChampSelectPlayerSelection = {
    assignedPosition: string;
    cellId: number;
    championId: number;
    championPickIntent: number;
    entitledFeatureType: string;
    nameVisibilityType: string;
    obfuscatedPuuid: string;
    obfuscatedSummonerId: number;
    puuid: string;
    gameName?: string;
    tagLine?: string;
    riotIdGameName?: string;
    riotIdTagLine?: string;
    subteamId?: number;
    playerSubteamId?: number;
    selectedSkinId: number;
    spell1Id: number;
    spell2Id: number;
    summonerId: number;
    team: number;
    wardSkinId: number;
};

export type LolChampSelectChampSelectTimer = {
    adjustedTimeLeftInPhase: number;
    internalNowInEpochMs: number;
    isInfinite: boolean;
    phase: string;
    totalTimeInPhase: number;
};

export type LolChampSelectChampSelectTradeContract = {
    cellId: number;
    id: number;
    state:
        | "AVAILABLE"
        | "BUSY"
        | "INVALID"
        | "RECEIVED"
        | "SENT"
        | "DECLINED"
        | "CANCELLED"
        | "ACCEPTED";
};

// lol-summoner/v1/current-summoner

export type LolSummonerSummoner = {
    accountId: string;
    displayName: string;
    gameName?: string;
    tagLine?: string;
    internalName: string;
    nameChangeFlag: boolean;
    percentCompleteForNextLevel: number;
    privacy: string;
    profileIconId: number;
    puuid: string;
    rerollPoints: LolSummonerRerollPoints;
    summonerId: number;
    summonerLevel: number;
    xpSinceLastLevel: number;
    xpUntilNextLevel: number;
};

export type LolSummonerRerollPoints = {
    currentPoints: number;
    maxRolls: number;
    numberOfRolls: number;
    pointsCostToRoll: number;
    pointsToReroll: number;
};

// lol-gameflow/v1/session

export type LolGameflowPlayerSelection = {
    championId?: number;
    spell1Id?: number;
    spell2Id?: number;
    selectedPosition?: string;
    summonerId?: number;
    puuid?: string;
    teamId?: number;
    subteamId?: number;
    playerSubteamId?: number;
    riotId?: string;
    summonerName?: string;
};

export type LolGameflowSession = {
    phase?: string;
    gameData?: {
        gameId?: number;
        isCustomGame?: boolean;
        playerSubteamId?: number;
        subteamId?: number;
        teamOne?: LolGameflowPlayerSelection[];
        teamTwo?: LolGameflowPlayerSelection[];
    };
    modeMeta?: LcuModeMeta;
    arenaTrio?: ArenaTrioMeta | null;
};

// lol-end-of-game/v1/eog-stats-block

export type LolEogStatsMap = {
    WIN?: number;
    LOSE?: number;
    SUBTEAM_PLACEMENT?: number;
    PLACEMENT?: number;
};

export type LolEogPlayer = {
    summonerId?: number;
    puuid?: string;
    teamId?: number;
    subteamId?: number;
    subteamPlacement?: number;
    placement?: number;
    championId?: number;
    spell1Id?: number;
    spell2Id?: number;
    detectedTeamPosition?: string;
    selectedPosition?: string;
    botPlayer?: boolean;
    stats?: LolEogStatsMap;
};

export type LolEogTeam = {
    teamId?: number;
    isPlayerTeam?: boolean;
    isWinningTeam?: boolean;
    stats?: LolEogStatsMap;
    players?: LolEogPlayer[];
};

export type LolEndOfGameStatsBlock = {
    gameId?: number;
    localPlayer?: LolEogPlayer;
    teams?: LolEogTeam[];
    subteamPlacement?: number;
    placement?: number;
    arenaPlacement?: number | null;
};

// lol-match-history/v1/products/lol/current-summoner/matches

export type LolMatchHistoryParticipant = {
    participantId?: number;
    championId?: number;
    teamId?: number;
    spell1Id?: number;
    spell2Id?: number;
    teamPosition?: string;
    individualPosition?: string;
    detectedTeamPosition?: string;
    selectedPosition?: string;
    timeline?: {
        lane?: string;
        role?: string;
    };
    stats?: {
        win?: boolean;
    };
};

export type LolMatchHistoryIdentity = {
    participantId?: number;
    player?: {
        summonerId?: number;
        puuid?: string;
    };
};

export type LolMatchHistoryGame = {
    gameId?: number;
    participants?: LolMatchHistoryParticipant[];
    participantIdentities?: LolMatchHistoryIdentity[];
};

export type LolMatchHistoryResponse = {
    games?: {
        games?: LolMatchHistoryGame[];
    };
};

export type LolMatchDetails = {
    gameId?: number;
    participants?: LolMatchHistoryParticipant[];
    participantIdentities?: LolMatchHistoryIdentity[];
};


