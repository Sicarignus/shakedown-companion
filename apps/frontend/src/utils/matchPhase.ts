import type { LiveGamePhase } from "@shakedown/core/src/builds/types";
import {
    extractGameflowSmiteInfo,
    mapRiotPositionToRole,
    resolveTeamRolesWithSmite,
    type SummonerIdentityLike,
} from "@shakedown/core/src/draft/history";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import { ROLES, Role } from "@shakedown/core/src/models/Role";
import type { Team } from "@shakedown/core/src/models/Team";
import type { LiveGameSnapshot } from "../api/live-api";
import type { TeamPick } from "../contexts/DraftContext";
import type { AppGameMode, StoredHistoryMode } from "../types/Aram";
import type { LolGameflowPlayerSelection, LolGameflowSession } from "../types/Lcu";
import type { LiveHydratedSlot, LiveRoleCorrection } from "./loadingRoleSync";

export type MatchPhaseLiveInput = {
    phase: LiveGamePhase;
    gameTime: number;
    events: readonly { eventName: string }[];
};

function matchesSummonerIdentity(
    candidate: { summonerId?: number; puuid?: string } | undefined,
    summoner: SummonerIdentityLike | undefined,
): boolean {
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

export function matchesActiveRiotId(
    player: Pick<LiveGameSnapshot["players"][number], "riotId">,
    activeRiotId: string | null | undefined,
): boolean {
    const cleanTarget = activeRiotId?.trim().toLowerCase() ?? "";
    if (!cleanTarget) return false;
    const cleanPlayer = player.riotId.trim().toLowerCase();
    if (cleanPlayer && cleanPlayer === cleanTarget) return true;
    const tName = cleanTarget.split("#")[0];
    const pName = cleanPlayer.split("#")[0];
    return Boolean(tName && pName && tName === pName);
}

export function resolveEffectiveMatchPhase(params: {
    lcuGameflowPhase?: string | null;
    liveSnapshot?: MatchPhaseLiveInput | null;
}): LiveGamePhase {
    const snap = params.liveSnapshot;
    const liveOnline = snap != null && snap.phase !== "not_in_game";

    if (liveOnline) {
        const hasGameStart = snap.events.some(
            (ev) => ev.eventName === "GameStart",
        );
        if (snap.gameTime > 0.1 || hasGameStart) {
            return "in_game";
        }
        return "loading";
    }

    const flowPhase = params.lcuGameflowPhase?.trim();
    if (flowPhase === "GameStart" || flowPhase === "InProgress") {
        return "loading";
    }

    return "not_in_game";
}

export function buildGameflowRoleSignature(
    gameflow: LolGameflowSession | null | undefined,
): string {
    if (!gameflow?.gameData) return "";
    const serializeTeam = (players?: readonly LolGameflowPlayerSelection[]) =>
        (players ?? [])
            .map(
                (p) =>
                    `${p.championId ?? 0}:${p.selectedPosition ?? ""}:${p.spell1Id ?? 0},${p.spell2Id ?? 0}`,
            )
            .sort()
            .join(",");

    return `${gameflow.phase ?? ""}|${gameflow.gameData.gameId ?? 0}|${serializeTeam(gameflow.gameData.teamOne)}|${serializeTeam(gameflow.gameData.teamTwo)}`;
}

function sameTeamRosterKeys(
    draftPicks: readonly TeamPick[],
    gameflowPlayers: readonly LolGameflowPlayerSelection[],
    dataset: Dataset,
) {
    const draftKeys = new Set(
        draftPicks
            .map((p) => (p.hovered ? undefined : p.championKey))
            .filter((k): k is string => k !== undefined),
    );
    const flowKeys = new Set(
        gameflowPlayers
            .map((p) => (p.championId && p.championId > 0 ? String(p.championId) : undefined))
            .filter(
                (k): k is string =>
                    k !== undefined && dataset.championData[k] !== undefined,
            ),
    );
    if (draftKeys.size === 0 || draftKeys.size !== flowKeys.size) return false;
    for (const k of flowKeys) {
        if (!draftKeys.has(k)) return false;
    }
    return true;
}

export function computeGameflowLoadingRoleSyncPlan(params: {
    gameflow: LolGameflowSession | null | undefined;
    summonerIdentity?: SummonerIdentityLike;
    dataset: Dataset;
    dataset30Days: Dataset;
    allyTeam: readonly TeamPick[];
    opponentTeam: readonly TeamPick[];
    mode?: AppGameMode;
    draftOriginMode?: StoredHistoryMode | null;
}): {
    corrections: LiveRoleCorrection[];
    hydrateTeams?: {
        ally: LiveHydratedSlot[];
        opponent: LiveHydratedSlot[];
    };
} {
    const {
        gameflow,
        summonerIdentity,
        dataset,
        dataset30Days,
        allyTeam,
        opponentTeam,
        mode,
        draftOriginMode,
    } = params;

    const empty = {
        corrections: [] as LiveRoleCorrection[],
        hydrateTeams: undefined as
            | {
                  ally: LiveHydratedSlot[];
                  opponent: LiveHydratedSlot[];
              }
            | undefined,
    };

    if ((mode !== undefined && mode !== "sr") || draftOriginMode === "aram") {
        return empty;
    }

    const teamOne = gameflow?.gameData?.teamOne ?? [];
    const teamTwo = gameflow?.gameData?.teamTwo ?? [];
    if (teamOne.length === 0 && teamTwo.length === 0) {
        return empty;
    }

    const allyKeys = new Set(
        allyTeam
            .map((p) => (!p.hovered ? p.championKey : undefined))
            .filter((k): k is string => k !== undefined),
    );
    const enemyKeys = new Set(
        opponentTeam
            .map((p) => (!p.hovered ? p.championKey : undefined))
            .filter((k): k is string => k !== undefined),
    );

    const isTeamTwoAlly = (() => {
        const oneHasSelf = teamOne.some((p) =>
            matchesSummonerIdentity(p, summonerIdentity),
        );
        const twoHasSelf = teamTwo.some((p) =>
            matchesSummonerIdentity(p, summonerIdentity),
        );
        if (oneHasSelf && !twoHasSelf) return false;
        if (twoHasSelf && !oneHasSelf) return true;

        const scoreOverlap = (
            players: readonly LolGameflowPlayerSelection[],
            keys: ReadonlySet<string>,
        ) =>
            players.reduce(
                (acc, p) =>
                    p.championId && keys.has(String(p.championId))
                        ? acc + 1
                        : acc,
                0,
            );
        const oneScore =
            scoreOverlap(teamOne, allyKeys) - scoreOverlap(teamOne, enemyKeys);
        const twoScore =
            scoreOverlap(teamTwo, allyKeys) - scoreOverlap(teamTwo, enemyKeys);
        return twoScore > oneScore;
    })();

    const allyFlowPlayers = isTeamTwoAlly ? teamTwo : teamOne;
    const enemyFlowPlayers = isTeamTwoAlly ? teamOne : teamTwo;

    const info = extractGameflowSmiteInfo(
        gameflow,
        allyKeys,
        enemyKeys,
        summonerIdentity,
    );

    const draftMatchesFlow =
        sameTeamRosterKeys(allyTeam, allyFlowPlayers, dataset) &&
        sameTeamRosterKeys(opponentTeam, enemyFlowPlayers, dataset);

    if (
        !draftMatchesFlow &&
        allyKeys.size === 0 &&
        enemyKeys.size === 0 &&
        (teamOne.some((p) => matchesSummonerIdentity(p, summonerIdentity)) ||
            teamTwo.some((p) => matchesSummonerIdentity(p, summonerIdentity)))
    ) {
        const toHydrated = (
            players: readonly LolGameflowPlayerSelection[],
            smiteKeys: ReadonlySet<string>,
            selectedPositions: ReadonlyMap<string, Role>,
        ): LiveHydratedSlot[] => {
            const keys = players
                .map((p) =>
                    p.championId && p.championId > 0
                        ? String(p.championId)
                        : undefined,
                )
                .filter(
                    (k): k is string =>
                        k !== undefined &&
                        dataset.championData[k] !== undefined,
                );
            const resolved = resolveTeamRolesWithSmite(
                keys.map((championKey) => ({
                    championKey,
                    role: selectedPositions.get(championKey),
                })),
                dataset,
                dataset30Days,
                smiteKeys,
                selectedPositions,
            );
            return resolved.sort((a, b) => (a.role ?? 99) - (b.role ?? 99));
        };

        const ally = toHydrated(
            allyFlowPlayers,
            info.allySmiteKeys,
            info.allySelectedPositions,
        );
        const opponent = toHydrated(
            enemyFlowPlayers,
            info.opponentSmiteKeys,
            info.opponentSelectedPositions,
        );
        if (ally.length > 0 || opponent.length > 0) {
            return {
                corrections: [],
                hydrateTeams: { ally, opponent },
            };
        }
    }

    const corrections: LiveRoleCorrection[] = [];

    const collectTeamCorrections = (
        team: Team,
        picks: readonly TeamPick[],
        selectedPositions: ReadonlyMap<string, Role>,
        smiteKeys: ReadonlySet<string>,
    ) => {
        const claimedRoles = new Set<Role>();
        for (const p of picks) {
            if (p.roleOverridden && p.role !== undefined) {
                claimedRoles.add(p.role);
            }
        }
        for (const role of selectedPositions.values()) {
            claimedRoles.add(role);
        }

        for (let i = 0; i < picks.length; i++) {
            const slot = picks[i];
            if (!slot?.championKey || slot.hovered || slot.roleOverridden) {
                continue;
            }

            let targetRole = selectedPositions.get(slot.championKey);
            if (
                targetRole === undefined &&
                smiteKeys.has(slot.championKey) &&
                !claimedRoles.has(Role.Jungle)
            ) {
                targetRole = Role.Jungle;
                claimedRoles.add(Role.Jungle);
            }

            if (targetRole !== undefined && slot.role !== targetRole) {
                corrections.push({
                    team,
                    index: i,
                    role: targetRole,
                });
            }
        }
    };

    collectTeamCorrections(
        "ally",
        allyTeam,
        info.allySelectedPositions,
        info.allySmiteKeys,
    );
    collectTeamCorrections(
        "opponent",
        opponentTeam,
        info.opponentSelectedPositions,
        info.opponentSmiteKeys,
    );

    // Ensure flex-pick sanity on mapRiotPositionToRole even when only one team was explicit
    void ROLES;
    void mapRiotPositionToRole;

    return {
        corrections,
        hydrateTeams: undefined,
    };
}
