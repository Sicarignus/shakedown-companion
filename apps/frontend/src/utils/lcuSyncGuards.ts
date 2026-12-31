import type {
    LolChampSelectChampSelectAction,
    LolChampSelectChampSelectPlayerSelection,
    LolChampSelectChampSelectSession,
} from "../types/Lcu";

export function areStringArraysEqual(
    a: readonly string[],
    b: readonly string[],
): boolean {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

export function areOptionalStringArraysEqual(
    a: readonly (string | undefined)[],
    b: readonly (string | undefined)[],
): boolean {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

function areNumberArraysEqual(
    a: readonly number[] | undefined,
    b: readonly number[] | undefined,
): boolean {
    if (a === b) return true;
    const arrA = a ?? [];
    const arrB = b ?? [];
    if (arrA.length !== arrB.length) return false;
    for (let i = 0; i < arrA.length; i++) {
        if (arrA[i] !== arrB[i]) return false;
    }
    return true;
}

function areActionsEqual(
    a: LolChampSelectChampSelectAction,
    b: LolChampSelectChampSelectAction,
): boolean {
    return (
        a.id === b.id &&
        a.actorCellId === b.actorCellId &&
        a.championId === b.championId &&
        a.completed === b.completed &&
        a.isAllyAction === b.isAllyAction &&
        a.isInProgress === b.isInProgress &&
        a.pickTurn === b.pickTurn &&
        a.type === b.type
    );
}

function arePlayerSelectionsEqual(
    a: LolChampSelectChampSelectPlayerSelection,
    b: LolChampSelectChampSelectPlayerSelection,
): boolean {
    return (
        a.cellId === b.cellId &&
        a.championId === b.championId &&
        a.championPickIntent === b.championPickIntent &&
        a.assignedPosition === b.assignedPosition &&
        a.puuid === b.puuid &&
        a.summonerId === b.summonerId &&
        (a.gameName ?? "") === (b.gameName ?? "") &&
        (a.tagLine ?? "") === (b.tagLine ?? "") &&
        (a.riotIdGameName ?? "") === (b.riotIdGameName ?? "") &&
        (a.riotIdTagLine ?? "") === (b.riotIdTagLine ?? "") &&
        (a.nameVisibilityType ?? "") === (b.nameVisibilityType ?? "") &&
        a.spell1Id === b.spell1Id &&
        a.spell2Id === b.spell2Id &&
        a.team === b.team &&
        (a.subteamId ?? null) === (b.subteamId ?? null) &&
        (a.playerSubteamId ?? null) === (b.playerSubteamId ?? null)
    );
}

/**
 * Compares gameplay- and UI-relevant Champ Select session fields while ignoring
 * volatile polling fields (`timer`, `counter`, `selectedSkinId`, etc.) so idle
 * 500ms LCU polls do not trigger unnecessary SolidJS store reconciliation.
 */
export function areChampSelectSessionsEqual(
    a: LolChampSelectChampSelectSession,
    b: LolChampSelectChampSelectSession,
): boolean {
    if (a === b) return true;
    if (
        a.gameId !== b.gameId ||
        a.localPlayerCellId !== b.localPlayerCellId ||
        Boolean(a.benchEnabled) !== Boolean(b.benchEnabled) ||
        Boolean(a.isCustomGame) !== Boolean(b.isCustomGame)
    ) {
        return false;
    }

    if (!areNumberArraysEqual(a.benchChampionIds, b.benchChampionIds)) {
        return false;
    }

    const benchA = a.benchChampions ?? [];
    const benchB = b.benchChampions ?? [];
    if (benchA.length !== benchB.length) return false;
    for (let i = 0; i < benchA.length; i++) {
        if (
            benchA[i]!.championId !== benchB[i]!.championId ||
            Boolean(benchA[i]!.isPriority) !== Boolean(benchB[i]!.isPriority)
        ) {
            return false;
        }
    }

    if (
        (a.bans?.numBans ?? 0) !== (b.bans?.numBans ?? 0) ||
        !areNumberArraysEqual(a.bans?.myTeamBans, b.bans?.myTeamBans) ||
        !areNumberArraysEqual(a.bans?.theirTeamBans, b.bans?.theirTeamBans)
    ) {
        return false;
    }

    if (a.actions.length !== b.actions.length) return false;
    for (let g = 0; g < a.actions.length; g++) {
        const groupA = a.actions[g]!;
        const groupB = b.actions[g]!;
        if (groupA.length !== groupB.length) return false;
        for (let i = 0; i < groupA.length; i++) {
            if (!areActionsEqual(groupA[i]!, groupB[i]!)) return false;
        }
    }

    if (a.myTeam.length !== b.myTeam.length) return false;
    for (let i = 0; i < a.myTeam.length; i++) {
        if (!arePlayerSelectionsEqual(a.myTeam[i]!, b.myTeam[i]!)) return false;
    }

    if (a.theirTeam.length !== b.theirTeam.length) return false;
    for (let i = 0; i < a.theirTeam.length; i++) {
        if (!arePlayerSelectionsEqual(a.theirTeam[i]!, b.theirTeam[i]!)) {
            return false;
        }
    }

    return true;
}

const MATCH_STARTED_OR_ENDED_PHASES = new Set([
    "GameStart",
    "InProgress",
    "Reconnect",
    "PreEndOfGame",
    "WaitingForStats",
    "EndOfGame",
]);

export function isMatchStartedOrEndedPhase(
    phase: string | null | undefined,
): boolean {
    if (!phase) return false;
    return MATCH_STARTED_OR_ENDED_PHASES.has(phase.trim());
}

/**
 * Ensures Champ Select sync logic never mutates draft slots once a match has
 * transitioned into GameStart, InProgress, Reconnect, or post-game phases.
 */
export function shouldProcessChampSelectSession(
    hasSession: boolean,
    gameflowPhase: string | null | undefined,
): boolean {
    return hasSession && !isMatchStartedOrEndedPhase(gameflowPhase);
}
