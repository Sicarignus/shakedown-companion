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

export type AtomicTeamRoles = {
    ally?: (Role | undefined)[];
    opponent?: (Role | undefined)[];
};

export function countLockedChampions(team: readonly TeamPick[]): number {
    let count = 0;
    for (const slot of team) {
        if (!slot.hovered && slot.championKey !== undefined) {
            count++;
        }
    }
    return count;
}

/**
 * Resolves a collision-free 1-to-1 role bijection across all occupied non-hovered
 * champion slots of a team. Manual `roleOverridden` roles win first, followed by
 * unambiguous explicit Riot positions, existing free slot roles (prevents churn),
 * `getTeamComps` prediction, and deterministic open-role assignment.
 *
 * Returns `null` if the resolved 5-slot role vector already matches `picks`.
 */
export function resolveCollisionFreeTeamRoles(params: {
    picks: readonly TeamPick[];
    candidateRolesByKey: ReadonlyMap<string, Role>;
    dataset: Dataset;
    dataset30Days?: Dataset;
}): (Role | undefined)[] | null {
    const { picks, candidateRolesByKey, dataset, dataset30Days } = params;
    const result: (Role | undefined)[] = Array.from(
        { length: 5 },
        (_, i) => picks[i]?.role,
    );
    const assignedRoles = new Set<Role>();
    const assignedIndices = new Set<number>();

    const occupiedIndices: number[] = [];
    for (let i = 0; i < Math.min(5, picks.length); i++) {
        const slot = picks[i];
        if (!slot?.championKey || slot.hovered) continue;
        occupiedIndices.push(i);
    }
    if (occupiedIndices.length === 0) return null;

    // 1. Preserve unique manual role overrides first.
    for (const i of occupiedIndices) {
        const slot = picks[i]!;
        if (
            slot.roleOverridden &&
            slot.role !== undefined &&
            !assignedRoles.has(slot.role)
        ) {
            result[i] = slot.role;
            assignedRoles.add(slot.role);
            assignedIndices.add(i);
        }
    }

    // 2. Count claims for explicit candidate roles among unassigned slots.
    const candidateClaimCounts = new Map<Role, number>();
    for (const i of occupiedIndices) {
        if (assignedIndices.has(i)) continue;
        const candidate = candidateRolesByKey.get(picks[i]!.championKey!);
        if (candidate === undefined || assignedRoles.has(candidate)) continue;
        candidateClaimCounts.set(
            candidate,
            (candidateClaimCounts.get(candidate) ?? 0) + 1,
        );
    }

    // Assign unambiguous explicit positions (claim count === 1).
    for (const i of occupiedIndices) {
        if (assignedIndices.has(i)) continue;
        const candidate = candidateRolesByKey.get(picks[i]!.championKey!);
        if (
            candidate !== undefined &&
            !assignedRoles.has(candidate) &&
            candidateClaimCounts.get(candidate) === 1
        ) {
            result[i] = candidate;
            assignedRoles.add(candidate);
            assignedIndices.add(i);
        }
    }

    // 3. Keep existing non-colliding slot roles to prevent unnecessary jumps
    //    when Riot reports missing or colliding positions (e.g. ADC/Sup).
    for (const i of occupiedIndices) {
        if (assignedIndices.has(i)) continue;
        const existingRole = picks[i]!.role;
        if (existingRole !== undefined && !assignedRoles.has(existingRole)) {
            result[i] = existingRole;
            assignedRoles.add(existingRole);
            assignedIndices.add(i);
        }
    }

    // 4. Solve any remaining unassigned slots via team-comp prediction.
    if (assignedIndices.size < occupiedIndices.length) {
        const champInputs: (ChampionData & {
            role?: Role;
            hovered?: boolean;
        })[] = [];
        for (const i of occupiedIndices) {
            const champ = getRolePredictionChampion(
                picks[i]!.championKey!,
                dataset,
                dataset30Days,
            );
            if (!champ) continue;
            champInputs.push({
                ...champ,
                role: assignedIndices.has(i) ? result[i] : undefined,
                hovered: false,
            });
        }
        const topComp = getTeamComps(champInputs).at(0)?.[0];
        if (topComp) {
            const predictedByKey = new Map<string, Role>();
            for (const [role, champKey] of topComp.entries()) {
                predictedByKey.set(champKey, role);
            }
            for (const i of occupiedIndices) {
                if (assignedIndices.has(i)) continue;
                const pred = predictedByKey.get(picks[i]!.championKey!);
                if (pred !== undefined && !assignedRoles.has(pred)) {
                    result[i] = pred;
                    assignedRoles.add(pred);
                    assignedIndices.add(i);
                }
            }
        }
    }

    // 5. Deterministic fallback: guarantee every occupied slot gets a unique role.
    for (const i of occupiedIndices) {
        if (assignedIndices.has(i)) continue;
        const fallbackRole = ROLES.find((r) => !assignedRoles.has(r));
        if (fallbackRole !== undefined) {
            result[i] = fallbackRole;
            assignedRoles.add(fallbackRole);
            assignedIndices.add(i);
        }
    }

    let changed = false;
    for (let i = 0; i < 5; i++) {
        if (result[i] !== picks[i]?.role) {
            changed = true;
            break;
        }
    }
    return changed ? result : null;
}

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
): {
    corrections: LiveRoleCorrection[];
    hydrateTeams?: {
        ally: LiveHydratedSlot[];
        opponent: LiveHydratedSlot[];
    };
    atomicRoles?: AtomicTeamRoles;
} {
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
        // Loss-protection: never overwrite an occupied SR team with a partial live payload
        // (e.g. missing Support/ADC during a transient reconnect or incomplete snapshot).
        const existingAllyCount = countLockedChampions(allyTeam);
        const existingOpponentCount = countLockedChampions(opponentTeam);
        if (
            (existingAllyCount > 0 && allyLiveSlots.length < existingAllyCount) ||
            (existingOpponentCount > 0 &&
                opponentLiveSlots.length < existingOpponentCount)
        ) {
            return emptyPlan;
        }
        return {
            corrections: [] as LiveRoleCorrection[],
            hydrateTeams: {
                ally: allyLiveSlots,
                opponent: opponentLiveSlots,
            },
        };
    }

    // Active draft roster already matches live game (e.g. synced in Champ Select):
    // Resolve a collision-free 1-to-1 bijection per team without clearing any slot.
    const allyCandidates = new Map<string, Role>();
    const opponentCandidates = new Map<string, Role>();
    for (const player of snapshot.players) {
        const mappedRole = mapRiotPositionToRole(player.position);
        if (mappedRole === undefined) continue;

        const championKey = resolveDatasetChampionKey(
            player,
            dataset.championData,
        );
        if (!championKey) continue;

        if (player.team === snapshot.activePlayerTeam) {
            allyCandidates.set(championKey, mappedRole);
        } else {
            opponentCandidates.set(championKey, mappedRole);
        }
    }

    const nextAllyRoles = resolveCollisionFreeTeamRoles({
        picks: allyTeam,
        candidateRolesByKey: allyCandidates,
        dataset,
        dataset30Days,
    });
    const nextOpponentRoles = resolveCollisionFreeTeamRoles({
        picks: opponentTeam,
        candidateRolesByKey: opponentCandidates,
        dataset,
        dataset30Days,
    });

    if (!nextAllyRoles && !nextOpponentRoles) {
        return emptyPlan;
    }

    const corrections: LiveRoleCorrection[] = [];
    const appendDiff = (
        team: Team,
        picks: readonly TeamPick[],
        nextRoles: (Role | undefined)[] | null,
    ) => {
        if (!nextRoles) return;
        for (let i = 0; i < 5; i++) {
            const role = nextRoles[i];
            if (role !== undefined && picks[i]?.role !== role) {
                corrections.push({ team, index: i, role });
            }
        }
    };
    appendDiff("ally", allyTeam, nextAllyRoles);
    appendDiff("opponent", opponentTeam, nextOpponentRoles);

    return {
        corrections,
        hydrateTeams: undefined,
        atomicRoles: {
            ...(nextAllyRoles ? { ally: nextAllyRoles } : {}),
            ...(nextOpponentRoles ? { opponent: nextOpponentRoles } : {}),
        },
    };
}
