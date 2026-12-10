import type {
    LiveGameSnapshot,
    LivePlayerData,
} from "@draftgap/core/src/cooldowns/types";
import { mapRiotPositionToRole } from "@draftgap/core/src/draft/history";
import type { ChampionData } from "@draftgap/core/src/models/dataset/ChampionData";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import type { Role } from "@draftgap/core/src/models/Role";
import type { Team } from "@draftgap/core/src/models/Team";
import type { TeamPick } from "../contexts/DraftContext";

const RAW_CHAMPION_PREFIX = /^game_character_displayname_/i;

function normalizeAlphaNumeric(value: string) {
    return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function resolveDatasetChampionKey(
    player: LivePlayerData,
    championData: Record<string, ChampionData>,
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

export type LiveRoleAssignment = {
    team: Team;
    championKey: string;
    role: Role;
};

export function computeLoadingRoleSyncPlan(
    snapshot: LiveGameSnapshot,
    dataset: Dataset,
    allyTeam: readonly TeamPick[],
    opponentTeam: readonly TeamPick[],
) {
    const emptyPlan = {
        corrections: [] as LiveRoleCorrection[],
        initialPopulation: [] as LiveRoleAssignment[],
    };

    if (
        (snapshot.phase !== "loading" && snapshot.phase !== "in_game") ||
        !snapshot.activePlayerTeam
    ) {
        return emptyPlan;
    }

    const validAssignments: LiveRoleAssignment[] = [];
    for (const player of snapshot.players) {
        const role = mapRiotPositionToRole(player.position);
        if (role === undefined) continue;

        const championKey = resolveDatasetChampionKey(
            player,
            dataset.championData,
        );
        if (!championKey) continue;

        const team: Team =
            player.team === snapshot.activePlayerTeam ? "ally" : "opponent";
        validAssignments.push({ team, championKey, role });
    }

    if (validAssignments.length === 0) {
        return emptyPlan;
    }

    const hasAnyPick =
        allyTeam.some((p) => p.championKey !== undefined) ||
        opponentTeam.some((p) => p.championKey !== undefined);

    // If DraftContext is empty (e.g. app launched during loading screen),
    // populate complete Summoner's Rift 5v5 teams cleanly as well.
    if (!hasAnyPick && validAssignments.length >= 8) {
        return {
            corrections: [] as LiveRoleCorrection[],
            initialPopulation: validAssignments,
        };
    }

    const corrections: LiveRoleCorrection[] = [];
    for (const assignment of validAssignments) {
        const teamPicks = assignment.team === "ally" ? allyTeam : opponentTeam;
        const index = teamPicks.findIndex(
            (slot) => slot.championKey === assignment.championKey,
        );
        if (index === -1) continue;

        const currentSlot = teamPicks[index];
        if (currentSlot && currentSlot.role !== assignment.role) {
            corrections.push({
                team: assignment.team,
                index,
                role: assignment.role,
            });
        }
    }

    return {
        corrections,
        initialPopulation: [] as LiveRoleAssignment[],
    };
}
