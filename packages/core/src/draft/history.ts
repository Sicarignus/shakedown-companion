import { Role } from "../models/Role";
import type { ScoreBreakdown } from "./analysis";

export type DraftHistoryResult = "win" | "loss" | "pending" | null;

export type DraftHistorySource = "auto" | "manual";

export type DraftHistorySlot = {
    championKey: string;
    role: Role | undefined;
};

export type DraftHistoryEntry = {
    id: string;
    createdAt: string;
    patch: string;
    source: DraftHistorySource;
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

export const MAX_DRAFT_HISTORY_ENTRIES = 200;
const AUTO_DEDUP_WINDOW_MS = 15 * 60 * 1000;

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
): DraftHistoryGroupStats {
    let wins = 0;
    let losses = 0;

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
): DraftHistoryStats {
    const decided = entries.filter(
        (e) => e.result === "win" || e.result === "loss",
    );
    return {
        overall: summarizeGroup(decided),
        aboveOrEqual50: summarizeGroup(
            decided.filter((e) => e.draftScore >= 50),
        ),
        below50: summarizeGroup(decided.filter((e) => e.draftScore < 50)),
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
