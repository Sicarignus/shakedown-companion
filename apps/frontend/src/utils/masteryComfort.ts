import type { Role } from "@shakedown/core/src/models/Role";
import type { MasteryComfortPreset } from "@shakedown/core/src/models/user/Config";

export type { MasteryComfortPreset };

export const MASTERY_MIN_POINTS = 10_000;
export const MASTERY_HALF_SATURATION_POINTS = 50_000;
export const MASTERY_GRACE_DAYS = 14;
export const MASTERY_INACTIVE_DAYS = 365;
export const MASTERY_RECENCY_EXPONENT = 2.5;
export const MS_PER_DAY = 86_400_000;

export const MASTERY_COMFORT_ALPHA: Record<MasteryComfortPreset, number> = {
    off: 0,
    subtle: 0.35,
    balanced: 0.5,
    strong: 0.7,
};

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

export type MasteryComfortResult = {
    bonusPct: number;
    skillcapDelta: number;
    alpha: number;
    totalPoints: number;
    lastPlayTime: number;
    daysSincePlayed: number | null;
    saturation: number;
    recencyFactor: number;
    contributingAccounts: MasteryAccountContribution[];
    isInactiveOverYear: boolean;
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

export function computeMasterySaturation(totalPoints: number) {
    if (!Number.isFinite(totalPoints) || totalPoints <= MASTERY_MIN_POINTS) {
        return 0;
    }
    const effectivePoints = totalPoints - MASTERY_MIN_POINTS;
    return effectivePoints / (effectivePoints + MASTERY_HALF_SATURATION_POINTS);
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
    if (days <= MASTERY_GRACE_DAYS) {
        return 1;
    }
    if (days >= MASTERY_INACTIVE_DAYS) {
        return 0;
    }

    const u =
        (days - MASTERY_GRACE_DAYS) /
        (MASTERY_INACTIVE_DAYS - MASTERY_GRACE_DAYS);
    return Math.pow(1 - u, MASTERY_RECENCY_EXPONENT);
}

export function computeMasteryComfort(params: {
    championKey: string;
    role: Role;
    preset: MasteryComfortPreset;
    skillcapDeltas?: Record<string, Partial<Record<string, number>>>;
    aggregatedMastery: Record<string, AggregatedChampionMastery>;
    nowMs: number;
}): MasteryComfortResult {
    const alpha = MASTERY_COMFORT_ALPHA[params.preset] ?? 0;
    const mastery = params.aggregatedMastery[params.championKey];
    const totalPoints = mastery?.totalPoints ?? 0;
    const lastPlayTime = mastery?.lastPlayTime ?? 0;
    const contributingAccounts = mastery?.contributingAccounts ?? [];

    const rawDelta =
        params.skillcapDeltas?.[params.championKey]?.[String(params.role)];
    const skillcapDelta =
        typeof rawDelta === "number" &&
        Number.isFinite(rawDelta) &&
        rawDelta > 0
            ? rawDelta
            : 0;

    const saturation = computeMasterySaturation(totalPoints);
    const recencyFactor = computeRecencyFactor(lastPlayTime, params.nowMs);
    const daysSincePlayed =
        totalPoints > 0 && lastPlayTime > 0 && Number.isFinite(params.nowMs)
            ? Math.max(0, (params.nowMs - lastPlayTime) / MS_PER_DAY)
            : null;
    const isInactiveOverYear =
        totalPoints > MASTERY_MIN_POINTS && recencyFactor === 0;

    const bonusPct =
        alpha > 0 && skillcapDelta > 0 && saturation > 0 && recencyFactor > 0
            ? 100 * alpha * skillcapDelta * saturation * recencyFactor
            : 0;

    return {
        bonusPct,
        skillcapDelta,
        alpha,
        totalPoints,
        lastPlayTime,
        daysSincePlayed,
        saturation,
        recencyFactor,
        contributingAccounts,
        isInactiveOverYear,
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
    if (wholeDays >= MASTERY_INACTIVE_DAYS) {
        const years = Math.floor(wholeDays / MASTERY_INACTIVE_DAYS);
        return `${years}y+ ago`;
    }
    return `${wholeDays}d ago`;
}
