import { ROLES, Role } from "../models/Role";
import type { ChampionData } from "../models/dataset/ChampionData";
import type { Dataset } from "../models/dataset/Dataset";
import { getTeamComps } from "../role/role-predictor";
import {
    AnalyzeDraftConfig,
    ScoreBreakdown,
    analyzeDraft,
} from "./analysis";

export type DraftHistoryResult = "win" | "loss" | "pending" | null;

export type DraftHistorySource = "auto" | "manual";

export type DraftHistoryRoleSource =
    | "champ_select"
    | "in_progress_smite"
    | "post_game"
    | "manual";

export type DraftHistorySlot = {
    championKey: string;
    role: Role | undefined;
};

export type DraftHistoryEntry = {
    id: string;
    createdAt: string;
    patch: string;
    source: DraftHistorySource;
    roleSource?: DraftHistoryRoleSource;
    gameId?: number;
    allyTeam: DraftHistorySlot[];
    opponentTeam: DraftHistorySlot[];
    allyBans: (string | null)[];
    opponentBans: (string | null)[];
    draftScore: number;
    breakdown: ScoreBreakdown;
    result: DraftHistoryResult;
};

export type DraftSlotLike = {
    championKey: string | undefined;
    role: Role | undefined;
    hovered?: boolean;
};

export type DraftHistoryGroupStats = {
    wins: number;
    losses: number;
    totalDecided: number;
    winratePct: number;
};

export type DraftHistoryStats = {
    overall: DraftHistoryGroupStats;
    aboveOrEqual50: DraftHistoryGroupStats;
    below50: DraftHistoryGroupStats;
};

export type ArchivedHistoryGroupCounters = {
    wins: number;
    losses: number;
};

export type ArchivedHistoryStats = {
    overall: ArchivedHistoryGroupCounters;
    aboveOrEqual50: ArchivedHistoryGroupCounters;
    below50: ArchivedHistoryGroupCounters;
};

export const MAX_DRAFT_HISTORY_ENTRIES = 200;
export const MAX_HISTORY_ENTRIES_PER_MODE = 100;
const AUTO_DEDUP_WINDOW_MS = 15 * 60 * 1000;

export function createEmptyArchivedHistoryStats(): ArchivedHistoryStats {
    return {
        overall: { wins: 0, losses: 0 },
        aboveOrEqual50: { wins: 0, losses: 0 },
        below50: { wins: 0, losses: 0 },
    };
}

export function foldEntryIntoArchivedStats(
    archived: ArchivedHistoryStats,
    entry: Pick<DraftHistoryEntry, "result" | "draftScore">,
): ArchivedHistoryStats {
    if (entry.result !== "win" && entry.result !== "loss") {
        return archived;
    }
    const isWin = entry.result === "win";
    const isFavored = entry.draftScore >= 50;
    return {
        overall: {
            wins: archived.overall.wins + (isWin ? 1 : 0),
            losses: archived.overall.losses + (isWin ? 0 : 1),
        },
        aboveOrEqual50: {
            wins: archived.aboveOrEqual50.wins + (isFavored && isWin ? 1 : 0),
            losses:
                archived.aboveOrEqual50.losses + (isFavored && !isWin ? 1 : 0),
        },
        below50: {
            wins: archived.below50.wins + (!isFavored && isWin ? 1 : 0),
            losses: archived.below50.losses + (!isFavored && !isWin ? 1 : 0),
        },
    };
}

export function pruneModeEntriesWithArchive<
    T extends DraftHistoryEntry,
    M extends string,
>(
    entries: readonly T[],
    getMode: (entry: T) => M,
    archivedByMode: Record<M, ArchivedHistoryStats>,
    maxPerMode = MAX_HISTORY_ENTRIES_PER_MODE,
): {
    entries: T[];
    archivedByMode: Record<M, ArchivedHistoryStats>;
    evictedCount: number;
} {
    const counts = new Map<M, number>();
    const kept: T[] = [];
    const nextArchived: Record<M, ArchivedHistoryStats> = { ...archivedByMode };
    let evictedCount = 0;

    for (const entry of entries) {
        const mode = getMode(entry);
        const seen = counts.get(mode) ?? 0;
        if (seen < maxPerMode) {
            kept.push(entry);
            counts.set(mode, seen + 1);
        } else {
            evictedCount += 1;
            const currentArchive =
                nextArchived[mode] ?? createEmptyArchivedHistoryStats();
            nextArchived[mode] = foldEntryIntoArchivedStats(
                currentArchive,
                entry,
            );
        }
    }

    return {
        entries: evictedCount > 0 ? kept : [...entries],
        archivedByMode: nextArchived,
        evictedCount,
    };
}

export function normalizeBanSlots(
    bans: readonly (string | null | undefined)[],
): (string | null)[] {
    return Array.from({ length: 5 }, (_, i) => bans[i] ?? null);
}

export function isCompleteLocked5v5(
    allyTeam: readonly DraftSlotLike[],
    opponentTeam: readonly DraftSlotLike[],
) {
    const lockedCount = (team: readonly DraftSlotLike[]) =>
        team.filter((p) => p.championKey !== undefined && !p.hovered).length;

    return lockedCount(allyTeam) === 5 && lockedCount(opponentTeam) === 5;
}

export function extractLockedHistorySlots(
    team: readonly DraftSlotLike[],
    teamComp: ReadonlyMap<Role, string>,
): DraftHistorySlot[] {
    const roleByChampionKey = new Map<string, Role>();
    for (const [role, key] of teamComp.entries()) {
        roleByChampionKey.set(key, role);
    }

    const slots: DraftHistorySlot[] = [];
    for (const pick of team) {
        if (!pick.championKey || pick.hovered) continue;
        slots.push({
            championKey: pick.championKey,
            role: pick.role ?? roleByChampionKey.get(pick.championKey),
        });
    }
    return slots;
}

export function getDraftTeamSignature(
    allyTeam: readonly DraftHistorySlot[],
    opponentTeam: readonly DraftHistorySlot[],
) {
    const allyKeys = allyTeam
        .map((s) => s.championKey)
        .sort()
        .join(",");
    const enemyKeys = opponentTeam
        .map((s) => s.championKey)
        .sort()
        .join(",");
    return `${allyKeys}|${enemyKeys}`;
}

export function shouldClearBansOnPhaseTransition(
    wasInChampSelect: boolean,
    nextInChampSelect: boolean,
    manualReset = false,
) {
    if (manualReset) return true;
    return !wasInChampSelect && nextInChampSelect;
}

export function addDraftHistoryEntry(
    entries: readonly DraftHistoryEntry[],
    incoming: DraftHistoryEntry,
    maxEntries = MAX_DRAFT_HISTORY_ENTRIES,
): {
    entries: DraftHistoryEntry[];
    savedEntry: DraftHistoryEntry;
    deduplicated: boolean;
} {
    if (incoming.gameId !== undefined) {
        const byGameIdIdx = entries.findIndex(
            (e) => e.gameId !== undefined && e.gameId === incoming.gameId,
        );
        if (byGameIdIdx !== -1) {
            return {
                entries: [...entries],
                savedEntry: entries[byGameIdIdx]!,
                deduplicated: true,
            };
        }
    }

    if (
        incoming.source === "auto" &&
        incoming.allyTeam.length === 5 &&
        incoming.opponentTeam.length === 5
    ) {
        const incomingSig = getDraftTeamSignature(
            incoming.allyTeam,
            incoming.opponentTeam,
        );
        const incomingMs = Date.parse(incoming.createdAt);
        const matchIdx = entries.findIndex((existing) => {
            if (existing.source !== "auto") return false;
            if (
                existing.gameId !== undefined &&
                incoming.gameId !== undefined &&
                existing.gameId !== incoming.gameId
            ) {
                return false;
            }
            if (
                existing.allyTeam.length !== 5 ||
                existing.opponentTeam.length !== 5
            ) {
                return false;
            }
            if (
                getDraftTeamSignature(
                    existing.allyTeam,
                    existing.opponentTeam,
                ) !== incomingSig
            ) {
                return false;
            }
            const existingMs = Date.parse(existing.createdAt);
            if (!Number.isFinite(incomingMs) || !Number.isFinite(existingMs)) {
                return true;
            }
            return Math.abs(incomingMs - existingMs) <= AUTO_DEDUP_WINDOW_MS;
        });

        if (matchIdx !== -1) {
            const existing = entries[matchIdx]!;
            if (existing.gameId === undefined && incoming.gameId !== undefined) {
                const updated: DraftHistoryEntry = {
                    ...existing,
                    gameId: incoming.gameId,
                    allyTeam:
                        incoming.roleSource === "in_progress_smite"
                            ? incoming.allyTeam
                            : existing.allyTeam,
                    opponentTeam:
                        incoming.roleSource === "in_progress_smite"
                            ? incoming.opponentTeam
                            : existing.opponentTeam,
                    draftScore:
                        incoming.roleSource === "in_progress_smite"
                            ? incoming.draftScore
                            : existing.draftScore,
                    breakdown:
                        incoming.roleSource === "in_progress_smite"
                            ? incoming.breakdown
                            : existing.breakdown,
                    roleSource:
                        incoming.roleSource ?? existing.roleSource,
                };
                const next = [...entries];
                next[matchIdx] = updated;
                return { entries: next, savedEntry: updated, deduplicated: true };
            }
            return {
                entries: [...entries],
                savedEntry: existing,
                deduplicated: true,
            };
        }
    }

    const nextEntries = [incoming, ...entries].slice(0, maxEntries);
    return {
        entries: nextEntries,
        savedEntry: incoming,
        deduplicated: false,
    };
}

export function reconcileDraftHistoryResult(
    entries: readonly DraftHistoryEntry[],
    gameId: number,
    outcome: "win" | "loss",
): { entries: DraftHistoryEntry[]; updated: boolean } {
    let updated = false;
    const nextEntries = entries.map((entry) => {
        if (entry.gameId !== gameId) return entry;
        if (entry.result !== "pending" && entry.result !== null) {
            return entry;
        }
        updated = true;
        return {
            ...entry,
            result: outcome,
        };
    });

    return { entries: nextEntries, updated };
}

export function toggleDraftHistoryResult(
    current: DraftHistoryResult,
): DraftHistoryResult {
    if (current === "pending" || current === null) return "win";
    if (current === "win") return "loss";
    return null;
}

function summarizeGroup(
    entries: readonly DraftHistoryEntry[],
    base?: ArchivedHistoryGroupCounters,
): DraftHistoryGroupStats {
    let wins = base?.wins ?? 0;
    let losses = base?.losses ?? 0;

    for (const entry of entries) {
        if (entry.result === "win") wins++;
        else if (entry.result === "loss") losses++;
    }

    const totalDecided = wins + losses;
    const winratePct = totalDecided > 0 ? (wins / totalDecided) * 100 : 0;

    return { wins, losses, totalDecided, winratePct };
}

export function computeDraftHistoryStats(
    entries: readonly DraftHistoryEntry[],
    archived?: ArchivedHistoryStats,
): DraftHistoryStats {
    const decided = entries.filter(
        (e) => e.result === "win" || e.result === "loss",
    );
    return {
        overall: summarizeGroup(decided, archived?.overall),
        aboveOrEqual50: summarizeGroup(
            decided.filter((e) => e.draftScore >= 50),
            archived?.aboveOrEqual50,
        ),
        below50: summarizeGroup(
            decided.filter((e) => e.draftScore < 50),
            archived?.below50,
        ),
    };
}

export type SummonerIdentityLike = {
    summonerId?: number;
    puuid?: string;
};

export type EogStatsBlockLike = {
    gameId?: number;
    localPlayer?: {
        summonerId?: number;
        puuid?: string;
        teamId?: number;
        stats?: { WIN?: number; LOSE?: number };
    };
    teams?: {
        teamId?: number;
        isPlayerTeam?: boolean;
        isWinningTeam?: boolean;
        stats?: { WIN?: number; LOSE?: number };
        players?: {
            summonerId?: number;
            puuid?: string;
            stats?: { WIN?: number; LOSE?: number };
        }[];
    }[];
};

function matchesIdentity(
    candidate: { summonerId?: number; puuid?: string } | undefined,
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

export function extractEogMatchOutcome(
    eog: EogStatsBlockLike | null | undefined,
    summoner?: SummonerIdentityLike,
): { gameId: number; result: "win" | "loss" } | undefined {
    const gameId = eog?.gameId;
    if (typeof gameId !== "number" || gameId <= 0) return undefined;

    const localStats = eog?.localPlayer?.stats;
    if (localStats?.WIN === 1) return { gameId, result: "win" };
    if (localStats?.LOSE === 1) return { gameId, result: "loss" };

    for (const team of eog?.teams ?? []) {
        const isLocalTeam =
            team.isPlayerTeam === true ||
            (team.teamId !== undefined &&
                eog?.localPlayer?.teamId !== undefined &&
                team.teamId === eog.localPlayer.teamId) ||
            (team.players?.some((p) => matchesIdentity(p, summoner)) ?? false);

        if (!isLocalTeam) continue;

        if (team.isWinningTeam === true) return { gameId, result: "win" };
        if (team.isWinningTeam === false) return { gameId, result: "loss" };
        if (team.stats?.WIN === 1) return { gameId, result: "win" };
        if (team.stats?.LOSE === 1) return { gameId, result: "loss" };

        const matchedPlayer = team.players?.find((p) =>
            matchesIdentity(p, summoner),
        );
        if (matchedPlayer?.stats?.WIN === 1) return { gameId, result: "win" };
        if (matchedPlayer?.stats?.LOSE === 1) return { gameId, result: "loss" };
    }

    return undefined;
}

export type MatchHistoryResponseLike = {
    games?: {
        games?: {
            gameId?: number;
            participants?: {
                participantId?: number;
                stats?: { win?: boolean };
            }[];
            participantIdentities?: {
                participantId?: number;
                player?: { summonerId?: number; puuid?: string };
            }[];
        }[];
    };
};

export function extractMatchHistoryOutcomes(
    history: MatchHistoryResponseLike | null | undefined,
    summoner?: SummonerIdentityLike,
    limit = 10,
): { gameId: number; result: "win" | "loss" }[] {
    const games = history?.games?.games;
    if (!Array.isArray(games)) return [];

    const outcomes: { gameId: number; result: "win" | "loss" }[] = [];
    for (const game of games.slice(0, limit)) {
        if (typeof game.gameId !== "number" || game.gameId <= 0) continue;

        const identity = game.participantIdentities?.find((id) =>
            matchesIdentity(id.player, summoner),
        );
        const participants = game.participants ?? [];
        const participant =
            identity?.participantId !== undefined
                ? participants.find(
                      (p) => p.participantId === identity.participantId,
                  )
                : participants.length === 1
                  ? participants[0]
                  : undefined;

        if (typeof participant?.stats?.win === "boolean") {
            outcomes.push({
                gameId: game.gameId,
                result: participant.stats.win ? "win" : "loss",
            });
        }
    }
    return outcomes;
}

export const SMITE_SPELL_ID = 11;

export type DraftRoleResolutionSlot = {
    championKey: string;
    role?: Role;
    roleOverridden?: boolean;
};

export type GameflowPlayerLike = {
    championId?: number;
    spell1Id?: number;
    spell2Id?: number;
    selectedPosition?: string;
    summonerId?: number;
    puuid?: string;
    teamId?: number;
};

export type GameflowSessionLike = {
    gameData?: {
        gameId?: number;
        teamOne?: GameflowPlayerLike[];
        teamTwo?: GameflowPlayerLike[];
    };
};

export type PostGamePlayerLike = {
    championId?: number;
    teamId?: number;
    summonerId?: number;
    puuid?: string;
    spell1Id?: number;
    spell2Id?: number;
    detectedTeamPosition?: string;
    teamPosition?: string;
    individualPosition?: string;
    selectedPosition?: string;
    timeline?: {
        lane?: string;
        role?: string;
    };
};

export type MatchDetailsLike = {
    gameId?: number;
    participants?: {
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
    }[];
    participantIdentities?: {
        participantId?: number;
        player?: {
            summonerId?: number;
            puuid?: string;
        };
    }[];
};

export function mapRiotPositionToRole(
    position: string | undefined,
): Role | undefined {
    const norm = position?.trim().toUpperCase();
    if (!norm) return undefined;
    if (norm === "TOP") return Role.Top;
    if (norm === "JUNGLE") return Role.Jungle;
    if (norm === "MIDDLE" || norm === "MID") return Role.Middle;
    if (norm === "BOTTOM" || norm === "BOT" || norm === "ADC") {
        return Role.Bottom;
    }
    if (norm === "UTILITY" || norm === "SUPPORT" || norm === "SUP") {
        return Role.Support;
    }
    return undefined;
}

export function mapTimelineToRole(
    timeline: { lane?: string; role?: string } | undefined,
): Role | undefined {
    const lane = timeline?.lane?.trim().toUpperCase();
    const role = timeline?.role?.trim().toUpperCase();
    if (!lane) return undefined;

    if (lane === "TOP") return Role.Top;
    if (lane === "JUNGLE") return Role.Jungle;
    if (lane === "MIDDLE" || lane === "MID") return Role.Middle;
    if (lane === "BOTTOM" || lane === "BOT") {
        if (role === "DUO_SUPPORT") return Role.Support;
        if (role === "DUO_CARRY") return Role.Bottom;
    }
    return undefined;
}

function selectRoleChampionData(
    championKey: string,
    dataset: Dataset,
    fullDataset: Dataset,
): ChampionData | undefined {
    const currChamp = dataset.championData[championKey];
    const fullChamp = fullDataset.championData[championKey];
    const currGames = currChamp
        ? ROLES.reduce<number>(
              (sum, r) => sum + (currChamp.statsByRole[r]?.games ?? 0),
              0,
          )
        : 0;
    return currGames >= 200 || !fullChamp ? currChamp ?? fullChamp : fullChamp;
}

function solveUniqueTeamRoles(
    fixedRoleByKey: ReadonlyMap<string, Role>,
    orderedKeys: readonly string[],
    dataset: Dataset,
    fullDataset: Dataset,
): Map<string, Role> {
    const roleByKey = new Map<string, Role>();
    const usedRoles = new Set<Role>();

    for (const [key, role] of fixedRoleByKey) {
        if (!usedRoles.has(role)) {
            roleByKey.set(key, role);
            usedRoles.add(role);
        }
    }

    const solverInputs: (ChampionData & { role?: Role })[] = [];
    for (const key of orderedKeys) {
        const data = selectRoleChampionData(key, dataset, fullDataset);
        if (!data) continue;
        solverInputs.push({
            ...data,
            role: roleByKey.get(key),
        });
    }

    if (solverInputs.length === orderedKeys.length) {
        const solved = getTeamComps(solverInputs).at(0)?.[0];
        if (solved) {
            for (const [role, key] of solved) {
                roleByKey.set(key, role);
                usedRoles.add(role);
            }
        }
    }

    // Fallback: guarantee every slot gets a unique open role if any champion was sparse/0-game
    const remainingKeys = orderedKeys.filter((k) => !roleByKey.has(k));
    const remainingRoles = ROLES.filter((r) => !usedRoles.has(r));

    for (const key of remainingKeys) {
        const data = selectRoleChampionData(key, dataset, fullDataset);
        let bestRole = remainingRoles[0];
        if (data && remainingRoles.length > 1) {
            bestRole = remainingRoles.reduce((best, r) =>
                (data.statsByRole[r]?.games ?? 0) >
                (data.statsByRole[best]?.games ?? 0)
                    ? r
                    : best,
            );
        }
        if (bestRole !== undefined) {
            roleByKey.set(key, bestRole);
            const idx = remainingRoles.indexOf(bestRole);
            if (idx !== -1) remainingRoles.splice(idx, 1);
        }
    }

    return roleByKey;
}

export function resolveTeamRolesWithSmite(
    slots: readonly DraftRoleResolutionSlot[],
    dataset: Dataset,
    fullDataset: Dataset,
    smiteChampionKeys: ReadonlySet<string>,
    selectedPositionsByKey?: ReadonlyMap<string, Role>,
): DraftHistorySlot[] {
    if (slots.length === 0) return [];

    const fixedByKey = new Map<string, Role>();
    const claimedRoles = new Set<Role>();

    // 1. Respect explicit user manual role overrides first
    for (const slot of slots) {
        if (
            slot.roleOverridden &&
            slot.role !== undefined &&
            !claimedRoles.has(slot.role)
        ) {
            fixedByKey.set(slot.championKey, slot.role);
            claimedRoles.add(slot.role);
        }
    }

    // 2. Pin Smite carrier(s) to Jungle (if not manually overridden & Jungle still open)
    for (const slot of slots) {
        if (fixedByKey.has(slot.championKey)) continue;
        if (smiteChampionKeys.has(slot.championKey)) {
            if (!claimedRoles.has(Role.Jungle)) {
                fixedByKey.set(slot.championKey, Role.Jungle);
                claimedRoles.add(Role.Jungle);
            }
        }
    }

    // 3. Keep non-overridden known slot roles / selectedPosition only if they do not steal Jungle
    //    when a Smite carrier exists on this team and claimed Jungle
    const teamHasSmiteOverride = slots.some(
        (s) => !s.roleOverridden && smiteChampionKeys.has(s.championKey),
    );
    for (const slot of slots) {
        if (fixedByKey.has(slot.championKey)) continue;
        const candidateRole =
            slot.role ?? selectedPositionsByKey?.get(slot.championKey);
        if (candidateRole === undefined) continue;
        if (teamHasSmiteOverride && candidateRole === Role.Jungle) {
            // Stale pre-swap Jungle assignment clears so getTeamComps resolves true open role
            continue;
        }
        if (!claimedRoles.has(candidateRole)) {
            fixedByKey.set(slot.championKey, candidateRole);
            claimedRoles.add(candidateRole);
        }
    }

    const solved = solveUniqueTeamRoles(
        fixedByKey,
        slots.map((s) => s.championKey),
        dataset,
        fullDataset,
    );

    return slots.map((slot) => ({
        championKey: slot.championKey,
        role: solved.get(slot.championKey) ?? slot.role,
    }));
}

function scoreOverlap(
    players: readonly { championId?: number }[],
    teamChampionKeys: ReadonlySet<string>,
) {
    let matches = 0;
    for (const p of players) {
        if (p.championId && teamChampionKeys.has(String(p.championId))) {
            matches++;
        }
    }
    return matches;
}

export function extractGameflowSmiteInfo(
    gameflow: GameflowSessionLike | null | undefined,
    allyKeys: ReadonlySet<string>,
    opponentKeys: ReadonlySet<string>,
    summoner?: SummonerIdentityLike,
) {
    const teamOne = gameflow?.gameData?.teamOne ?? [];
    const teamTwo = gameflow?.gameData?.teamTwo ?? [];

    let allyPlayers = teamOne;
    let enemyPlayers = teamTwo;

    if (summoner && teamTwo.some((p) => matchesIdentity(p, summoner))) {
        allyPlayers = teamTwo;
        enemyPlayers = teamOne;
    } else if (summoner && teamOne.some((p) => matchesIdentity(p, summoner))) {
        allyPlayers = teamOne;
        enemyPlayers = teamTwo;
    } else {
        const oneAlly =
            scoreOverlap(teamOne, allyKeys) - scoreOverlap(teamOne, opponentKeys);
        const twoAlly =
            scoreOverlap(teamTwo, allyKeys) - scoreOverlap(teamTwo, opponentKeys);
        if (twoAlly > oneAlly) {
            allyPlayers = teamTwo;
            enemyPlayers = teamOne;
        }
    }

    const collect = (players: readonly GameflowPlayerLike[]) => {
        const smiteKeys = new Set<string>();
        const selectedPositions = new Map<string, Role>();
        for (const p of players) {
            if (!p.championId || p.championId <= 0) continue;
            const key = String(p.championId);
            if (
                p.spell1Id === SMITE_SPELL_ID ||
                p.spell2Id === SMITE_SPELL_ID
            ) {
                smiteKeys.add(key);
            }
            const pos = mapRiotPositionToRole(p.selectedPosition);
            if (pos !== undefined) {
                selectedPositions.set(key, pos);
            }
        }
        return { smiteKeys, selectedPositions };
    };

    const ally = collect(allyPlayers);
    const enemy = collect(enemyPlayers);

    return {
        allySmiteKeys: ally.smiteKeys,
        opponentSmiteKeys: enemy.smiteKeys,
        allySelectedPositions: ally.selectedPositions,
        opponentSelectedPositions: enemy.selectedPositions,
    };
}

export function extractLocalChampionKeyFromPlayers(
    players: readonly {
        championId?: number;
        summonerId?: number;
        puuid?: string;
    }[],
    summoner?: SummonerIdentityLike,
): string | undefined {
    if (!summoner) return undefined;
    const matched = players.find(
        (p) =>
            p.championId !== undefined &&
            p.championId > 0 &&
            matchesIdentity(p, summoner),
    );
    return matched?.championId ? String(matched.championId) : undefined;
}

export function extractGameflowLocalChampionKey(
    gameflow: GameflowSessionLike | null | undefined,
    summoner?: SummonerIdentityLike,
): string | undefined {
    if (!gameflow?.gameData || !summoner) return undefined;
    const allPlayers = [
        ...(gameflow.gameData.teamOne ?? []),
        ...(gameflow.gameData.teamTwo ?? []),
    ];
    return extractLocalChampionKeyFromPlayers(allPlayers, summoner);
}

export function extractPostGamePlayers(
    eog:
        | {
              teams?: {
                  teamId?: number;
                  isPlayerTeam?: boolean;
                  players?: {
                      championId?: number;
                      teamId?: number;
                      summonerId?: number;
                      puuid?: string;
                      spell1Id?: number;
                      spell2Id?: number;
                      detectedTeamPosition?: string;
                      selectedPosition?: string;
                  }[];
              }[];
          }
        | null
        | undefined,
    details: MatchDetailsLike | null | undefined,
): PostGamePlayerLike[] {
    const mergedByLookup = new Map<string, PostGamePlayerLike>();

    for (const team of eog?.teams ?? []) {
        for (const player of team.players ?? []) {
            if (!player.championId || player.championId <= 0) continue;
            const effectiveTeamId = player.teamId ?? team.teamId;
            const lookupKey = `${effectiveTeamId ?? ""}:${player.championId}`;
            mergedByLookup.set(lookupKey, {
                championId: player.championId,
                teamId: effectiveTeamId,
                summonerId: player.summonerId,
                puuid: player.puuid,
                spell1Id: player.spell1Id,
                spell2Id: player.spell2Id,
                detectedTeamPosition: player.detectedTeamPosition,
                selectedPosition: player.selectedPosition,
            });
        }
    }

    const identityByPid = new Map<
        number,
        { summonerId?: number; puuid?: string }
    >();
    for (const id of details?.participantIdentities ?? []) {
        if (id.participantId !== undefined && id.player) {
            identityByPid.set(id.participantId, id.player);
        }
    }

    for (const p of details?.participants ?? []) {
        if (!p.championId || p.championId <= 0) continue;
        const pidIdentity =
            p.participantId !== undefined
                ? identityByPid.get(p.participantId)
                : undefined;
        const exactKey = `${p.teamId ?? ""}:${p.championId}`;
        const wildcardKey = [...mergedByLookup.keys()].find((k) =>
            k.endsWith(`:${p.championId}`),
        );
        const targetKey = mergedByLookup.has(exactKey)
            ? exactKey
            : wildcardKey ?? exactKey;
        const existing = mergedByLookup.get(targetKey);

        mergedByLookup.set(targetKey, {
            championId: p.championId,
            teamId: p.teamId ?? existing?.teamId,
            summonerId: pidIdentity?.summonerId ?? existing?.summonerId,
            puuid: pidIdentity?.puuid ?? existing?.puuid,
            spell1Id: p.spell1Id ?? existing?.spell1Id,
            spell2Id: p.spell2Id ?? existing?.spell2Id,
            detectedTeamPosition:
                existing?.detectedTeamPosition ?? p.detectedTeamPosition,
            teamPosition: p.teamPosition,
            individualPosition: p.individualPosition,
            selectedPosition:
                existing?.selectedPosition ?? p.selectedPosition,
            timeline: p.timeline ?? existing?.timeline,
        });
    }

    return [...mergedByLookup.values()];
}

export function resolveTeamRolesFromPostGame(
    slots: readonly DraftHistorySlot[],
    teamPlayers: readonly PostGamePlayerLike[],
    dataset: Dataset,
    fullDataset: Dataset,
): DraftHistorySlot[] {
    if (slots.length === 0) return [];

    const playerByKey = new Map<string, PostGamePlayerLike>();
    for (const p of teamPlayers) {
        if (p.championId) {
            playerByKey.set(String(p.championId), p);
        }
    }

    const fixedByKey = new Map<string, Role>();
    const usedRoles = new Set<Role>();

    const countByExplicitRole = new Map<Role, number>();
    const explicitRoleByKey = new Map<string, Role>();

    for (const slot of slots) {
        const p = playerByKey.get(slot.championKey);
        if (!p) continue;
        const explicitRole =
            mapRiotPositionToRole(p.detectedTeamPosition) ??
            mapRiotPositionToRole(p.teamPosition) ??
            mapRiotPositionToRole(p.individualPosition);
        if (explicitRole !== undefined) {
            explicitRoleByKey.set(slot.championKey, explicitRole);
            countByExplicitRole.set(
                explicitRole,
                (countByExplicitRole.get(explicitRole) ?? 0) + 1,
            );
        }
    }

    // 1. Assign unambiguous Riot explicit positions first
    for (const slot of slots) {
        const explicit = explicitRoleByKey.get(slot.championKey);
        if (
            explicit !== undefined &&
            countByExplicitRole.get(explicit) === 1 &&
            !usedRoles.has(explicit)
        ) {
            fixedByKey.set(slot.championKey, explicit);
            usedRoles.add(explicit);
        }
    }

    // 2. Fallback: Smite (spell 11) -> Jungle if still unassigned
    if (!usedRoles.has(Role.Jungle)) {
        const smiteHolder = slots.find((slot) => {
            if (fixedByKey.has(slot.championKey)) return false;
            const p = playerByKey.get(slot.championKey);
            return (
                p !== undefined &&
                (p.spell1Id === SMITE_SPELL_ID || p.spell2Id === SMITE_SPELL_ID)
            );
        });
        if (smiteHolder) {
            fixedByKey.set(smiteHolder.championKey, Role.Jungle);
            usedRoles.add(Role.Jungle);
        }
    }

    // 3. Fallback: Riot timeline lane/role if unique among unassigned slots
    const timelineCandidates = new Map<Role, string[]>();
    for (const slot of slots) {
        if (fixedByKey.has(slot.championKey)) continue;
        const p = playerByKey.get(slot.championKey);
        const tlRole = mapTimelineToRole(p?.timeline);
        if (tlRole !== undefined && !usedRoles.has(tlRole)) {
            const list = timelineCandidates.get(tlRole) ?? [];
            list.push(slot.championKey);
            timelineCandidates.set(tlRole, list);
        }
    }
    for (const [tlRole, keys] of timelineCandidates) {
        if (keys.length === 1 && !usedRoles.has(tlRole)) {
            fixedByKey.set(keys[0]!, tlRole);
            usedRoles.add(tlRole);
        }
    }

    // 4. Solve any remaining ambiguous slots via getTeamComps + unique open fallback
    const solved = solveUniqueTeamRoles(
        fixedByKey,
        slots.map((s) => s.championKey),
        dataset,
        fullDataset,
    );

    return slots.map((slot) => ({
        championKey: slot.championKey,
        role: solved.get(slot.championKey) ?? slot.role,
    }));
}

function buildRoleMapFromHistorySlots(
    slots: readonly DraftHistorySlot[],
    dataset: Dataset,
    fullDataset: Dataset,
): Map<Role, string> {
    const fixedByKey = new Map<string, Role>();
    const usedRoles = new Set<Role>();
    for (const slot of slots) {
        if (slot.role !== undefined && !usedRoles.has(slot.role)) {
            fixedByKey.set(slot.championKey, slot.role);
            usedRoles.add(slot.role);
        }
    }

    const solved = solveUniqueTeamRoles(
        fixedByKey,
        slots.map((s) => s.championKey),
        dataset,
        fullDataset,
    );

    const comp = new Map<Role, string>();
    for (const slot of slots) {
        const role = solved.get(slot.championKey);
        if (role !== undefined && !comp.has(role)) {
            comp.set(role, slot.championKey);
        }
    }
    return comp;
}

export function recalculateHistoryEntryScore(
    entry: DraftHistoryEntry,
    dataset: Dataset,
    fullDataset: Dataset,
    config: AnalyzeDraftConfig,
): DraftHistoryEntry {
    const allyComp = buildRoleMapFromHistorySlots(
        entry.allyTeam,
        dataset,
        fullDataset,
    );
    const opponentComp = buildRoleMapFromHistorySlots(
        entry.opponentTeam,
        dataset,
        fullDataset,
    );
    const analysis = analyzeDraft(
        dataset,
        fullDataset,
        allyComp,
        opponentComp,
        config,
    );

    return {
        ...entry,
        draftScore: analysis.draftScore,
        breakdown: { ...analysis.breakdown },
    };
}

function partitionPostGamePlayers(
    entry: DraftHistoryEntry,
    postGamePlayers: readonly PostGamePlayerLike[],
    summoner?: SummonerIdentityLike,
) {
    const byTeamId = new Map<number, PostGamePlayerLike[]>();
    for (const p of postGamePlayers) {
        if (p.teamId !== undefined) {
            const list = byTeamId.get(p.teamId) ?? [];
            list.push(p);
            byTeamId.set(p.teamId, list);
        }
    }

    if (byTeamId.size === 2) {
        const [idA, idB] = [...byTeamId.keys()];
        const groupA = byTeamId.get(idA!)!;
        const groupB = byTeamId.get(idB!)!;

        if (summoner && groupA.some((p) => matchesIdentity(p, summoner))) {
            return { allyPlayers: groupA, opponentPlayers: groupB };
        }
        if (summoner && groupB.some((p) => matchesIdentity(p, summoner))) {
            return { allyPlayers: groupB, opponentPlayers: groupA };
        }

        const allyKeys = new Set(entry.allyTeam.map((s) => s.championKey));
        const enemyKeys = new Set(
            entry.opponentTeam.map((s) => s.championKey),
        );
        const scoreA =
            scoreOverlap(groupA, allyKeys) - scoreOverlap(groupA, enemyKeys);
        const scoreB =
            scoreOverlap(groupB, allyKeys) - scoreOverlap(groupB, enemyKeys);
        return scoreB > scoreA
            ? { allyPlayers: groupB, opponentPlayers: groupA }
            : { allyPlayers: groupA, opponentPlayers: groupB };
    }

    const allyKeySet = new Set(entry.allyTeam.map((s) => s.championKey));
    const enemyKeySet = new Set(entry.opponentTeam.map((s) => s.championKey));
    return {
        allyPlayers: postGamePlayers.filter(
            (p) => p.championId && allyKeySet.has(String(p.championId)),
        ),
        opponentPlayers: postGamePlayers.filter(
            (p) => p.championId && enemyKeySet.has(String(p.championId)),
        ),
    };
}

export function resolvePostGameEntryRolesAndRecalculate(
    entry: DraftHistoryEntry,
    postGamePlayers: readonly PostGamePlayerLike[],
    dataset: Dataset,
    fullDataset: Dataset,
    config: AnalyzeDraftConfig,
    summoner?: SummonerIdentityLike,
): DraftHistoryEntry {
    if (entry.roleSource === "manual") {
        return entry;
    }

    const { allyPlayers, opponentPlayers } = partitionPostGamePlayers(
        entry,
        postGamePlayers,
        summoner,
    );

    const updatedAlly =
        allyPlayers.length > 0
            ? resolveTeamRolesFromPostGame(
                  entry.allyTeam,
                  allyPlayers,
                  dataset,
                  fullDataset,
              )
            : entry.allyTeam;
    const updatedOpponent =
        opponentPlayers.length > 0
            ? resolveTeamRolesFromPostGame(
                  entry.opponentTeam,
                  opponentPlayers,
                  dataset,
                  fullDataset,
              )
            : entry.opponentTeam;

    return recalculateHistoryEntryScore(
        {
            ...entry,
            allyTeam: updatedAlly,
            opponentTeam: updatedOpponent,
            roleSource: "post_game",
        },
        dataset,
        fullDataset,
        config,
    );
}

export function updateHistorySlotRoleWithSwap(
    slots: readonly DraftHistorySlot[],
    slotIndex: number,
    newRole: Role,
): DraftHistorySlot[] {
    const target = slots[slotIndex];
    if (!target) return [...slots];

    const previousRole = target.role;
    return slots.map((slot, idx) => {
        if (idx === slotIndex) {
            return { ...slot, role: newRole };
        }
        if (slot.role === newRole) {
            return { ...slot, role: previousRole };
        }
        return slot;
    });
}
