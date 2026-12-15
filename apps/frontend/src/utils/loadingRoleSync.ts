import type {
    LiveGameSnapshot,
    LivePlayerData,
} from "@shakedown/core/src/builds/types";
import { mapRiotPositionToRole } from "@shakedown/core/src/draft/history";
import type { ChampionData } from "@shakedown/core/src/models/dataset/ChampionData";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import { Role, ROLES } from "@shakedown/core/src/models/Role";
import type { Team } from "@shakedown/core/src/models/Team";
import { getTeamComps } from "@shakedown/core/src/role/role-predictor";
import type { TeamPick } from "../contexts/DraftContext";
import type { AppGameMode, StoredHistoryMode } from "../types/Aram";

const RAW_CHAMPION_PREFIX = /^game_character_displayname_/i;

function normalizeAlphaNumeric(value: string) {
    return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function resolveDatasetChampionKey(
    player: LivePlayerData,
    championData: Record<string, Pick<ChampionData, "id" | "name">>,
) {
    const strippedRaw = player.rawChampionName
        .replace(RAW_CHAMPION_PREFIX, "")
        .trim();
    const candidates = [strippedRaw, player.championName].filter(Boolean);
    const entries = Object.entries(championData);

    for (const candidate of candidates) {
        const lower = candidate.toLowerCase();
        const exact = entries.find(
            ([, champ]) =>
                champ.id.toLowerCase() === lower ||
                champ.name.toLowerCase() === lower,
        );
        if (exact) return exact[0];
    }

    for (const candidate of candidates) {
        const compact = normalizeAlphaNumeric(candidate);
        if (!compact) continue;
        const fuzzy = entries.find(
            ([, champ]) =>
                normalizeAlphaNumeric(champ.id) === compact ||
                normalizeAlphaNumeric(champ.name) === compact,
        );
        if (fuzzy) return fuzzy[0];
    }

    return undefined;
}

export function buildLivePositionSignature(snapshot: LiveGameSnapshot) {
    if (
        (snapshot.phase !== "loading" && snapshot.phase !== "in_game") ||
        !snapshot.activePlayerTeam ||
        snapshot.players.length === 0
    ) {
        return "";
    }

    const playerTokens = snapshot.players
        .map(
            (p) =>
                `${p.team}:${p.rawChampionName}:${p.championName}:${p.position.trim().toUpperCase()}`,
        )
        .sort()
        .join("|");

    return `${snapshot.activePlayerTeam}|${playerTokens}`;
}

export type LiveRoleCorrection = {
    team: Team;
    index: number;
    role: Role;
};

export type LiveHydratedSlot = {
    championKey: string;
    role: Role | undefined;
};

function getRolePredictionChampion(
    championKey: string,
    dataset: Dataset,
    dataset30Days?: Dataset,
) {
    const currChamp = dataset.championData[championKey];
    const fullChamp = dataset30Days?.championData[championKey];
    const currGames = currChamp
        ? ROLES.reduce<number>(
              (sum, role) => sum + currChamp.statsByRole[role].games,
              0,
          )
        : 0;
    return currGames >= 200 || !fullChamp ? currChamp : fullChamp;
}

export function resolveLiveTeamSlots(
    players: readonly LivePlayerData[],
    dataset: Dataset,
    dataset30Days?: Dataset,
) {
    const entries: {
        championKey: string;
        explicitRole: Role | undefined;
    }[] = [];
    const usedExplicitRoles = new Set<Role>();
    const seenChampionKeys = new Set<string>();

    for (const player of players) {
        const championKey = resolveDatasetChampionKey(
            player,
            dataset.championData,
        );
        if (!championKey || seenChampionKeys.has(championKey)) continue;
        seenChampionKeys.add(championKey);

        const mapped = mapRiotPositionToRole(player.position);
        const explicitRole =
            mapped !== undefined && !usedExplicitRoles.has(mapped)
                ? mapped
                : undefined;
        if (explicitRole !== undefined) {
            usedExplicitRoles.add(explicitRole);
        }

        entries.push({ championKey, explicitRole });
    }

    const predictedRolesByKey = new Map<string, Role>();
    const needsPrediction = entries.some((e) => e.explicitRole === undefined);
    if (needsPrediction && entries.length > 0 && entries.length <= 5) {
        const champInputs: (ChampionData & {
            role?: Role;
            hovered?: boolean;
        })[] = [];
        for (const e of entries) {
            const champ = getRolePredictionChampion(
                e.championKey,
                dataset,
                dataset30Days,
            );
            if (champ) {
                champInputs.push({
                    ...champ,
                    role: e.explicitRole,
                    hovered: false,
                });
            }
        }

        const topComp = getTeamComps(champInputs).at(0)?.[0];
        if (topComp) {
            for (const [role, champKey] of topComp.entries()) {
                predictedRolesByKey.set(champKey, role);
            }
        }
    }

    const assignedRoles = new Set<Role>(usedExplicitRoles);
    for (const role of predictedRolesByKey.values()) {
        assignedRoles.add(role);
    }

    const resolved: LiveHydratedSlot[] = entries.slice(0, 5).map((e) => {
        let role = e.explicitRole ?? predictedRolesByKey.get(e.championKey);
        if (role === undefined) {
            role = ROLES.find((r) => !assignedRoles.has(r));
            if (role !== undefined) {
                assignedRoles.add(role);
            }
        }
        return {
            championKey: e.championKey,
            role,
        };
    });

    resolved.sort((a, b) => (a.role ?? 99) - (b.role ?? 99));
    return resolved;
}

function sameRosterKeys(
    draftPicks: readonly TeamPick[],
    liveSlots: readonly LiveHydratedSlot[],
) {
    const draftKeys = new Set(
        draftPicks
            .map((p) => (p.hovered ? undefined : p.championKey))
            .filter((k): k is string => k !== undefined),
    );
    const liveKeys = new Set(liveSlots.map((s) => s.championKey));

    if (draftKeys.size !== liveKeys.size) return false;
    for (const key of liveKeys) {
        if (!draftKeys.has(key)) return false;
    }
    return true;
}

export function computeLoadingRoleSyncPlan(
    snapshot: LiveGameSnapshot,
    dataset: Dataset,
    dataset30Days: Dataset | undefined,
    allyTeam: readonly TeamPick[],
    opponentTeam: readonly TeamPick[],
    options?: {
        mode?: AppGameMode;
        draftOriginMode?: StoredHistoryMode | null;
    },
) {
    const emptyPlan = {
        corrections: [] as LiveRoleCorrection[],
        hydrateTeams: undefined as
            | {
                  ally: LiveHydratedSlot[];
                  opponent: LiveHydratedSlot[];
              }
            | undefined,
    };

    if (
        (options?.mode !== undefined && options.mode !== "sr") ||
        options?.draftOriginMode === "aram"
    ) {
        return emptyPlan;
    }

    if (
        (snapshot.phase !== "loading" && snapshot.phase !== "in_game") ||
        !snapshot.activePlayerTeam ||
        snapshot.players.length === 0
    ) {
        return emptyPlan;
    }

    const allyPlayers = snapshot.players.filter(
        (p) => p.team === snapshot.activePlayerTeam,
    );
    const opponentPlayers = snapshot.players.filter(
        (p) => p.team !== snapshot.activePlayerTeam,
    );

    const allyLiveSlots = resolveLiveTeamSlots(
        allyPlayers,
        dataset,
        dataset30Days,
    );
    const opponentLiveSlots = resolveLiveTeamSlots(
        opponentPlayers,
        dataset,
        dataset30Days,
    );

    if (allyLiveSlots.length === 0 && opponentLiveSlots.length === 0) {
        return emptyPlan;
    }

    const matchesActiveDraft =
        sameRosterKeys(allyTeam, allyLiveSlots) &&
        sameRosterKeys(opponentTeam, opponentLiveSlots);

    if (!matchesActiveDraft) {
        return {
            corrections: [] as LiveRoleCorrection[],
            hydrateTeams: {
                ally: allyLiveSlots,
                opponent: opponentLiveSlots,
            },
        };
    }

    // Active draft roster already matches live game (e.g. synced in Champ Select):
    // ONLY apply role corrections where Riot provides explicit non-empty positions.
    const corrections: LiveRoleCorrection[] = [];
    for (const player of snapshot.players) {
        const mappedRole = mapRiotPositionToRole(player.position);
        if (mappedRole === undefined) continue;

        const championKey = resolveDatasetChampionKey(
            player,
            dataset.championData,
        );
        if (!championKey) continue;

        const team: Team =
            player.team === snapshot.activePlayerTeam ? "ally" : "opponent";
        const teamPicks = team === "ally" ? allyTeam : opponentTeam;
        const index = teamPicks.findIndex(
            (slot) => slot.championKey === championKey,
        );
        if (index === -1) continue;

        const currentSlot = teamPicks[index];
        if (currentSlot && currentSlot.role !== mappedRole) {
            corrections.push({
                team,
                index,
                role: mappedRole,
            });
        }
    }

    return {
        corrections,
        hydrateTeams: undefined,
    };
}
