import type { Role } from "@shakedown/core/src/models/Role";

export type ChampionDifficultyTier = 1 | 2 | 3;

export const DEFAULT_CHAMPION_DIFFICULTY: ChampionDifficultyTier = 2;
export const MASTERY_MIN_POINTS = 10_000;
export const MASTERY_HILL_EXPONENT = 1.5;
export const RECENCY_GRACE_DAYS = 7;
export const RECENCY_ZERO_DAYS = 180;
export const RECENCY_DECAY_EXPONENT = 2.0;
export const MS_PER_DAY = 86_400_000;

export const DIFFICULTY_CURVE_PARAMS: Record<
    ChampionDifficultyTier,
    { halfSaturationK: number; maxBonusPct: number }
> = {
    1: { halfSaturationK: 45_000, maxBonusPct: 1.5 }, // Low (e.g. Malzahar, Sion, Garen, Amumu)
    2: { halfSaturationK: 75_000, maxBonusPct: 2.0 }, // Moderate (e.g. Taric, Nami, Darius, Gwen)
    3: { halfSaturationK: 120_000, maxBonusPct: 2.6 }, // High (e.g. Azir, Lee Sin, Zed, Riven, Hwei, K'Sante)
};

export function normalizeChampionDifficulty(raw: unknown): ChampionDifficultyTier {
    return raw === 1 || raw === 2 || raw === 3
        ? raw
        : DEFAULT_CHAMPION_DIFFICULTY;
}

export type StoredMasteryChampionEntry = {
    points: number;
    level: number;
    lastPlayTime: number;
};

export type StoredMasteryAccount = {
    puuid: string;
    gameName: string;
    tagLine: string;
    enabled: boolean;
    lastSyncedAt: number;
    lastSyncError?: string | null;
    champions: Record<string, StoredMasteryChampionEntry>;
};

export type MasteryAccountContribution = {
    puuid: string;
    riotId: string;
    points: number;
    lastPlayTime: number;
};

export type AggregatedChampionMastery = {
    totalPoints: number;
    lastPlayTime: number;
    contributingAccounts: MasteryAccountContribution[];
};

export type LiveAllySlotIdentity = {
    cellId: number;
    puuid: string | null;
    riotId: string | null;
    playerName?: string | null;
    isLocalPlayer: boolean;
};

export type EphemeralTeammateMastery = {
    puuid: string;
    riotId: string;
    champions: Record<string, StoredMasteryChampionEntry>;
};

export type ActiveDraftMasterySource =
    | {
          kind: "self";
          masteryByChampion: Record<string, AggregatedChampionMastery>;
          mutedChampionKeys: ReadonlySet<string>;
      }
    | {
          kind: "teammate";
          puuid: string;
          riotId: string;
          champions: Record<string, StoredMasteryChampionEntry>;
      }
    | {
          kind: "none";
          reason:
              | "opponent"
              | "anonymous_teammate"
              | "teammate_paused"
              | "teammate_loading";
          teammateRiotId?: string;
      };

const ALL_ZERO_UUID_REGEX = /^0+(-0+)*$/;

export function normalizeValidLcuPuuid(puuid: unknown): string | null {
    if (typeof puuid !== "string") return null;
    const trimmed = puuid.trim();
    if (!trimmed || ALL_ZERO_UUID_REGEX.test(trimmed)) return null;
    return trimmed;
}

export function areLiveAllySlotIdentitiesEqual(
    a: readonly (LiveAllySlotIdentity | null)[],
    b: readonly (LiveAllySlotIdentity | null)[],
): boolean {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const left = a[i];
        const right = b[i];
        if (left === right) continue;
        if (!left || !right) return false;
        if (
            left.cellId !== right.cellId ||
            left.puuid !== right.puuid ||
            left.riotId !== right.riotId ||
            (left.playerName ?? null) !== (right.playerName ?? null) ||
            left.isLocalPlayer !== right.isLocalPlayer
        ) {
            return false;
        }
    }
    return true;
}

export function toSingleAccountAggregatedMastery(
    mate: EphemeralTeammateMastery,
    championKey: string,
): Record<string, AggregatedChampionMastery> {
    const entry = mate.champions?.[championKey];
    const points = Number.isFinite(entry?.points)
        ? Math.max(0, entry!.points)
        : 0;
    if (points <= 0) return {};

    const lastPlayTime = Number.isFinite(entry?.lastPlayTime)
        ? Math.max(0, entry!.lastPlayTime)
        : 0;

    return {
        [championKey]: {
            totalPoints: points,
            lastPlayTime,
            contributingAccounts: [
                {
                    puuid: mate.puuid,
                    riotId: mate.riotId,
                    points,
                    lastPlayTime,
                },
            ],
        },
    };
}

export function resolveActiveDraftMasterySource(params: {
    selection: { team: "ally" | "opponent"; index: number } | undefined;
    isLiveSrChampSelect: boolean;
    allySlotIdentities: readonly (LiveAllySlotIdentity | null)[];
    teammateMasteryByPuuid: Readonly<Record<string, EphemeralTeammateMastery>>;
    useTeammateMastery: boolean;
    userAggregatedMastery: Record<string, AggregatedChampionMastery>;
    userMutedChampionKeys: ReadonlySet<string>;
}): ActiveDraftMasterySource {
    if (params.selection?.team === "opponent") {
        return { kind: "none", reason: "opponent" };
    }

    if (!params.isLiveSrChampSelect || !params.selection) {
        return {
            kind: "self",
            masteryByChampion: params.userAggregatedMastery,
            mutedChampionKeys: params.userMutedChampionKeys,
        };
    }

    const slotIdentity = params.allySlotIdentities[params.selection.index];
    if (!slotIdentity || slotIdentity.isLocalPlayer) {
        return {
            kind: "self",
            masteryByChampion: params.userAggregatedMastery,
            mutedChampionKeys: params.userMutedChampionKeys,
        };
    }

    if (!slotIdentity.puuid) {
        return { kind: "none", reason: "anonymous_teammate" };
    }

    const teammateRiotId = slotIdentity.riotId ?? "Teammate";
    if (!params.useTeammateMastery) {
        return {
            kind: "none",
            reason: "teammate_paused",
            teammateRiotId,
        };
    }

    const mate = params.teammateMasteryByPuuid[slotIdentity.puuid];
    if (!mate) {
        return {
            kind: "none",
            reason: "teammate_loading",
            teammateRiotId,
        };
    }

    return {
        kind: "teammate",
        puuid: mate.puuid,
        riotId: mate.riotId,
        champions: mate.champions,
    };
}

export type MasteryComfortStatus =
    | "active"
    | "disabled"
    | "muted"
    | "unplayed"
    | "below_threshold"
    | "inactive";

export function formatDifficultyTierLabel(
    tier: ChampionDifficultyTier,
): "Low" | "Moderate" | "High" {
    if (tier === 1) return "Low";
    if (tier === 3) return "High";
    return "Moderate";
}

export type MasteryComfortResult = {
    bonusPct: number;
    status: MasteryComfortStatus;
    difficulty: ChampionDifficultyTier;
    totalPoints: number;
    lastPlayTime: number;
    daysSincePlayed: number | null;
    saturation: number;
    recencyFactor: number;
    contributingAccounts: MasteryAccountContribution[];
    isInactiveOverSixMonths: boolean;
    isMuted: boolean;
};

export function formatAccountRiotId(account: {
    gameName: string;
    tagLine: string;
}) {
    const gameName = account.gameName.trim();
    const tagLine = account.tagLine.trim();
    if (!gameName) return "Unknown Account";
    return tagLine ? `${gameName}#${tagLine}` : gameName;
}

export function aggregateChampionMastery(
    accounts: readonly StoredMasteryAccount[],
): Record<string, AggregatedChampionMastery> {
    const aggregated: Record<string, AggregatedChampionMastery> = {};

    for (const account of accounts) {
        if (!account.enabled) continue;
        const riotId = formatAccountRiotId(account);

        for (const [championKey, entry] of Object.entries(
            account.champions ?? {},
        )) {
            const points = Number.isFinite(entry?.points)
                ? Math.max(0, entry.points)
                : 0;
            if (points <= 0) continue;

            const lastPlayTime = Number.isFinite(entry?.lastPlayTime)
                ? Math.max(0, entry.lastPlayTime)
                : 0;

            let bucket = aggregated[championKey];
            if (!bucket) {
                bucket = {
                    totalPoints: 0,
                    lastPlayTime: 0,
                    contributingAccounts: [],
                };
                aggregated[championKey] = bucket;
            }

            bucket.totalPoints += points;
            if (lastPlayTime > bucket.lastPlayTime) {
                bucket.lastPlayTime = lastPlayTime;
            }
            bucket.contributingAccounts.push({
                puuid: account.puuid,
                riotId,
                points,
                lastPlayTime,
            });
        }
    }

    for (const bucket of Object.values(aggregated)) {
        bucket.contributingAccounts.sort((a, b) => b.points - a.points);
    }

    return aggregated;
}

export function computeMasterySaturation(
    totalPoints: number,
    difficulty: ChampionDifficultyTier = DEFAULT_CHAMPION_DIFFICULTY,
) {
    if (!Number.isFinite(totalPoints) || totalPoints <= MASTERY_MIN_POINTS) {
        return 0;
    }
    const effectivePoints = totalPoints - MASTERY_MIN_POINTS;
    const effectivePow = Math.pow(effectivePoints, MASTERY_HILL_EXPONENT);
    const halfSatPow = Math.pow(
        DIFFICULTY_CURVE_PARAMS[difficulty].halfSaturationK,
        MASTERY_HILL_EXPONENT,
    );
    return effectivePow / (effectivePow + halfSatPow);
}

export function computeRecencyFactor(lastPlayTimeMs: number, nowMs: number) {
    if (
        !Number.isFinite(lastPlayTimeMs) ||
        lastPlayTimeMs <= 0 ||
        !Number.isFinite(nowMs)
    ) {
        return 0;
    }

    const days = Math.max(0, (nowMs - lastPlayTimeMs) / MS_PER_DAY);
    if (days <= RECENCY_GRACE_DAYS) {
        return 1;
    }
    if (days >= RECENCY_ZERO_DAYS) {
        return 0;
    }

    const u =
        (days - RECENCY_GRACE_DAYS) / (RECENCY_ZERO_DAYS - RECENCY_GRACE_DAYS);
    return Math.pow(1 - u, RECENCY_DECAY_EXPONENT);
}

export function computeMasteryComfort(params: {
    championKey: string;
    role: Role;
    enabled: boolean;
    difficulty?: number | null;
    aggregatedMastery: Record<string, AggregatedChampionMastery>;
    nowMs: number;
    isMuted?: boolean;
}): MasteryComfortResult {
    const isMuted = Boolean(params.isMuted);
    const difficulty = normalizeChampionDifficulty(params.difficulty);
    const mastery = params.aggregatedMastery[params.championKey];
    const totalPoints = mastery?.totalPoints ?? 0;
    const lastPlayTime = mastery?.lastPlayTime ?? 0;
    const contributingAccounts = mastery?.contributingAccounts ?? [];

    const saturation = computeMasterySaturation(totalPoints, difficulty);
    const recencyFactor = computeRecencyFactor(lastPlayTime, params.nowMs);
    const daysSincePlayed =
        totalPoints > 0 && lastPlayTime > 0 && Number.isFinite(params.nowMs)
            ? Math.max(0, (params.nowMs - lastPlayTime) / MS_PER_DAY)
            : null;
    const isInactiveOverSixMonths =
        totalPoints > MASTERY_MIN_POINTS && recencyFactor === 0;

    const bonusPct =
        params.enabled &&
        !isMuted &&
        totalPoints > MASTERY_MIN_POINTS &&
        saturation > 0 &&
        recencyFactor > 0
            ? DIFFICULTY_CURVE_PARAMS[difficulty].maxBonusPct *
              saturation *
              recencyFactor
            : 0;

    const status: MasteryComfortStatus = !params.enabled
        ? "disabled"
        : isMuted
          ? "muted"
          : totalPoints <= 0
            ? "unplayed"
            : totalPoints <= MASTERY_MIN_POINTS
              ? "below_threshold"
              : recencyFactor === 0
                ? "inactive"
                : "active";

    return {
        bonusPct,
        status,
        difficulty,
        totalPoints,
        lastPlayTime,
        daysSincePlayed,
        saturation,
        recencyFactor,
        contributingAccounts,
        isInactiveOverSixMonths,
        isMuted,
    };
}

export function parseRiotIdInput(
    input: string,
):
    | { ok: true; gameName: string; tagLine: string }
    | { ok: false; error: string } {
    const trimmed = input.trim();
    const firstHash = trimmed.indexOf("#");
    const lastHash = trimmed.lastIndexOf("#");
    if (firstHash <= 0 || firstHash !== lastHash) {
        return { ok: false, error: "Invalid format — use Name#TAG" };
    }

    const gameName = trimmed.slice(0, firstHash).trim();
    const tagLine = trimmed.slice(firstHash + 1).trim();
    if (!gameName || !tagLine) {
        return { ok: false, error: "Invalid format — use Name#TAG" };
    }

    return { ok: true, gameName, tagLine };
}

export function formatMasteryPoints(points: number) {
    if (!Number.isFinite(points) || points <= 0) return "0";
    if (points >= 1_000_000) {
        return `${(points / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
    }
    if (points >= 100_000) {
        return `${Math.round(points / 1_000)}k`;
    }
    if (points >= 1_000) {
        return `${(points / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
    }
    return String(Math.round(points));
}

export function formatRecencyDays(lastPlayTimeMs: number, nowMs: number) {
    if (
        !Number.isFinite(lastPlayTimeMs) ||
        lastPlayTimeMs <= 0 ||
        !Number.isFinite(nowMs)
    ) {
        return "Unknown";
    }
    const days = Math.max(0, (nowMs - lastPlayTimeMs) / MS_PER_DAY);
    if (days < 1) return "today";
    const wholeDays = Math.floor(days);
    if (wholeDays >= 365) {
        const years = Math.floor(wholeDays / 365);
        return `${years}y+ ago`;
    }
    return `${wholeDays}d ago`;
}
