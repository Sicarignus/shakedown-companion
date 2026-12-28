import type { SummonerIdentityLike } from "@shakedown/core/src/draft/history";
import type { ChampionData } from "@shakedown/core/src/models/dataset/ChampionData";
import type { Team } from "@shakedown/core/src/models/Team";
import type { LiveGameSnapshot } from "../api/live-api";
import type { TeamPick } from "../contexts/DraftContext";
import type { LolGameflowPlayerSelection, LolGameflowSession } from "../types/Lcu";
import type { AppGameMode, StoredHistoryMode } from "../types/Aram";
import { type LiveHydratedSlot, resolveDatasetChampionKey } from "./loadingRoleSync";

const ACTIVE_OR_POSTGAME_PHASES = new Set([
    "ChampSelect",
    "GameStart",
    "InProgress",
    "Reconnect",
    "PreEndOfGame",
    "WaitingForStats",
    "EndOfGame",
]);

const IDLE_OR_LOBBY_PHASES = new Set([
    "None",
    "Lobby",
    "Matchmaking",
    "ReadyCheck",
]);

/**
 * Returns true when an idle/lobby LCU poll (or disconnect/disable transition) should
 * clear local draft slots — strictly on a real transition out of Champ Select or an
 * active/post-game match, never repeatedly during idle/main-menu polls so manual
 * theorycraft drafts (SR, ARAM, Arena) stay intact while League Client is open.
 */
export function shouldClearDraftOnIdlePoll(params: {
    wasInChampSelect: boolean;
    prevGameflowPhase?: string | null;
    nextGameflowPhase?: string | null;
    hasChampSelectSession: boolean;
}): boolean {
    return shouldClearDraftOnGameflowTransition(params);
}
export function shouldClearDraftOnGameflowTransition(params: {
    wasInChampSelect: boolean;
    prevGameflowPhase?: string | null;
    nextGameflowPhase?: string | null;
    hasChampSelectSession: boolean;
}): boolean {
    if (params.hasChampSelectSession) return false;
    const next = params.nextGameflowPhase?.trim();
    if (!next || !IDLE_OR_LOBBY_PHASES.has(next)) {
        return false;
    }
    const prev = params.prevGameflowPhase?.trim();
    return Boolean(
        params.wasInChampSelect ||
            (prev && ACTIVE_OR_POSTGAME_PHASES.has(prev)),
    );
}

/**
 * Returns true when the effective app mode diverges from the mode that populated
 * the current draft slots (e.g. ARAM <-> SR or any -> unsupported), preventing
 * cross-mode champion state from leaking into the wrong engine.
 */
export function shouldResetDraftOnModeChange(
    nextMode: AppGameMode,
    originMode: StoredHistoryMode | null,
): boolean {
    return Boolean(originMode && originMode !== nextMode);
}

export type ClashSlotTarget = {
    team: Team;
    index: number;
};

/**
 * Finds conflicting champion slots when placing `championKey` into `(team, index)`.
 * In mirror-enabled modes (Custom ARAM), deduplication runs within `team` only so
 * mirror picks on the opposing team are never cleared.
 */
export function findSlotClashTargets(params: {
    allyTeam: readonly Pick<TeamPick, "championKey">[];
    opponentTeam: readonly Pick<TeamPick, "championKey">[];
    team: Team;
    championKey: string;
    index: number;
    allowCrossTeamMirrors: boolean;
}): ClashSlotTarget[] {
    const teams: readonly (readonly [
        Team,
        readonly Pick<TeamPick, "championKey">[],
    ])[] = params.allowCrossTeamMirrors
        ? [
              [
                  params.team,
                  params.team === "ally" ? params.allyTeam : params.opponentTeam,
              ],
          ]
        : [
              ["ally", params.allyTeam],
              ["opponent", params.opponentTeam],
          ];

    const targets: ClashSlotTarget[] = [];
    for (const [slotTeam, picks] of teams) {
        for (let i = 0; i < picks.length; i++) {
            if (slotTeam === params.team && i === params.index) continue;
            if (picks[i]?.championKey === params.championKey) {
                targets.push({ team: slotTeam, index: i });
            }
        }
    }
    return targets;
}

function matchesSummonerIdentity(
    candidate: Pick<LolGameflowPlayerSelection, "summonerId" | "puuid"> | undefined,
    summoner: SummonerIdentityLike | undefined,
) {
    if (!candidate || !summoner) return false;
    if (summoner.puuid && candidate.puuid === summoner.puuid) return true;
    if (
        summoner.summonerId !== undefined &&
        summoner.summonerId > 0 &&
        candidate.summonerId === summoner.summonerId
    ) {
        return true;
    }
    return false;
}

function sortedKeysSignature(keys: readonly string[]) {
    return [...keys].sort().join(",");
}

function extractDraftLockedKeys(team: readonly Pick<TeamPick, "championKey" | "hovered">[]) {
    return team
        .map((p) => (!p.hovered ? p.championKey : undefined))
        .filter((k): k is string => k !== undefined);
}

function sameTeamKeys(
    a: readonly string[],
    b: readonly string[],
) {
    if (a.length !== b.length) return false;
    return sortedKeysSignature(a) === sortedKeysSignature(b);
}

/**
 * Resolves ally/opponent ARAM team keys + local champion from an LCU gameflow payload,
 * deduplicating strictly per team so cross-team Custom ARAM mirrors stay intact.
 */
export function resolveAramGameflowTeams(params: {
    gameflow: LolGameflowSession | null | undefined;
    summonerIdentity?: SummonerIdentityLike;
    allyDraftKeys?: ReadonlySet<string>;
    opponentDraftKeys?: ReadonlySet<string>;
    knownChampionData?: Record<string, unknown>;
}) {
    const teamOne = params.gameflow?.gameData?.teamOne ?? [];
    const teamTwo = params.gameflow?.gameData?.teamTwo ?? [];
    if (teamOne.length === 0 && teamTwo.length === 0) {
        return {
            allyKeys: [] as string[],
            opponentKeys: [] as string[],
            localChampionKey: undefined as string | undefined,
        };
    }

    const oneHasSelf = teamOne.some((p) =>
        matchesSummonerIdentity(p, params.summonerIdentity),
    );
    const twoHasSelf = teamTwo.some((p) =>
        matchesSummonerIdentity(p, params.summonerIdentity),
    );

    let isTeamTwoAlly = false;
    if (oneHasSelf && !twoHasSelf) {
        isTeamTwoAlly = false;
    } else if (twoHasSelf && !oneHasSelf) {
        isTeamTwoAlly = true;
    } else {
        const allySet = params.allyDraftKeys ?? new Set<string>();
        const oppSet = params.opponentDraftKeys ?? new Set<string>();
        const overlapScore = (players: readonly LolGameflowPlayerSelection[]) =>
            players.reduce((acc, p) => {
                if (!p.championId || p.championId <= 0) return acc;
                const key = String(p.championId);
                return acc + (allySet.has(key) ? 1 : 0) - (oppSet.has(key) ? 1 : 0);
            }, 0);
        isTeamTwoAlly = overlapScore(teamTwo) > overlapScore(teamOne);
    }

    const extractPerTeamKeys = (players: readonly LolGameflowPlayerSelection[]) => {
        const seen = new Set<string>();
        const keys: string[] = [];
        for (const p of players) {
            if (!p.championId || p.championId <= 0) continue;
            const key = String(p.championId);
            if (
                params.knownChampionData &&
                params.knownChampionData[key] === undefined
            ) {
                continue;
            }
            if (seen.has(key)) continue;
            seen.add(key);
            keys.push(key);
        }
        return keys;
    };

    const allyFlow = isTeamTwoAlly ? teamTwo : teamOne;
    const enemyFlow = isTeamTwoAlly ? teamOne : teamTwo;
    const selfPlayer = allyFlow.find((p) =>
        matchesSummonerIdentity(p, params.summonerIdentity),
    );
    const localChampionKey =
        selfPlayer?.championId && selfPlayer.championId > 0
            ? String(selfPlayer.championId)
            : undefined;

    return {
        allyKeys: extractPerTeamKeys(allyFlow),
        opponentKeys: extractPerTeamKeys(enemyFlow),
        localChampionKey,
    };
}

/**
 * Hydrates ARAM ally & opponent slots from LCU gameflow when loading starts
 * (especially revealing blind ARAM opponents without invoking SR role prediction).
 */
export function computeAramGameflowTeamSyncPlan(params: {
    gameflow: LolGameflowSession | null | undefined;
    summonerIdentity?: SummonerIdentityLike;
    knownChampionData?: Record<string, unknown>;
    allyTeam: readonly TeamPick[];
    opponentTeam: readonly TeamPick[];
}): {
    hydrateTeams?: {
        ally: LiveHydratedSlot[];
        opponent: LiveHydratedSlot[];
    };
} {
    const resolved = resolveAramGameflowTeams({
        gameflow: params.gameflow,
        summonerIdentity: params.summonerIdentity,
        allyDraftKeys: new Set(extractDraftLockedKeys(params.allyTeam)),
        opponentDraftKeys: new Set(extractDraftLockedKeys(params.opponentTeam)),
        knownChampionData: params.knownChampionData,
    });

    if (resolved.allyKeys.length === 0 && resolved.opponentKeys.length === 0) {
        return {};
    }

    const currentAllyKeys = extractDraftLockedKeys(params.allyTeam);
    const currentEnemyKeys = extractDraftLockedKeys(params.opponentTeam);

    const allyMatches = sameTeamKeys(currentAllyKeys, resolved.allyKeys);
    const enemyMatches = sameTeamKeys(currentEnemyKeys, resolved.opponentKeys);

    if (allyMatches && enemyMatches) {
        return {};
    }

    // Wait for gameflow to contain at least one known team with identity or matched ally roster
    const canTrustAssignment =
        sameTeamKeys(currentAllyKeys, resolved.allyKeys) ||
        (currentAllyKeys.length === 0 && currentEnemyKeys.length === 0 && resolved.localChampionKey !== undefined);

    if (!canTrustAssignment && resolved.localChampionKey === undefined) {
        return {};
    }

    return {
        hydrateTeams: {
            ally: resolved.allyKeys.map((championKey) => ({
                championKey,
                role: undefined,
            })),
            opponent: resolved.opponentKeys.map((championKey) => ({
                championKey,
                role: undefined,
            })),
        },
    };
}

/**
 * Hydrates ARAM teams from the Live Client API without SR role inference,
 * deduplicating strictly per team so cross-team Custom ARAM mirrors are preserved.
 */
export function computeAramLiveTeamSyncPlan(params: {
    snapshot: LiveGameSnapshot;
    championData: Record<string, Pick<ChampionData, "id" | "name">>;
    allyTeam: readonly TeamPick[];
    opponentTeam: readonly TeamPick[];
}): {
    hydrateTeams?: {
        ally: LiveHydratedSlot[];
        opponent: LiveHydratedSlot[];
    };
} {
    const { snapshot, championData, allyTeam, opponentTeam } = params;
    if (
        (snapshot.phase !== "loading" && snapshot.phase !== "in_game") ||
        !snapshot.activePlayerTeam ||
        snapshot.players.length === 0
    ) {
        return {};
    }

    const extractLiveKeys = (players: readonly LiveGameSnapshot["players"][number][]) => {
        const seen = new Set<string>();
        const keys: string[] = [];
        for (const p of players) {
            const key = resolveDatasetChampionKey(p, championData);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            keys.push(key);
        }
        return keys;
    };

    const allyPlayers = snapshot.players.filter(
        (p) => p.team === snapshot.activePlayerTeam,
    );
    const opponentPlayers = snapshot.players.filter(
        (p) => p.team !== snapshot.activePlayerTeam,
    );

    const allyKeys = extractLiveKeys(allyPlayers);
    const opponentKeys = extractLiveKeys(opponentPlayers);
    if (allyKeys.length === 0 && opponentKeys.length === 0) {
        return {};
    }

    const currentAllyKeys = extractDraftLockedKeys(allyTeam);
    const currentEnemyKeys = extractDraftLockedKeys(opponentTeam);

    if (
        sameTeamKeys(currentAllyKeys, allyKeys) &&
        sameTeamKeys(currentEnemyKeys, opponentKeys)
    ) {
        return {};
    }

    return {
        hydrateTeams: {
            ally: allyKeys.map((championKey) => ({ championKey, role: undefined })),
            opponent: opponentKeys.map((championKey) => ({
                championKey,
                role: undefined,
            })),
        },
    };
}
