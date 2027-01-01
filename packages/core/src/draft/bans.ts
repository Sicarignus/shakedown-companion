import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "../builds/itemBuilds";
import { Role, ROLES } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ratingToLogit, sigmoid } from "../rating/ratings";
import { ScoreBreakdown } from "./analysis";
import { RoleWeight } from "./flex-weighting";
import { Suggestion } from "./suggestions";
import { getStats } from "./utils";

export const MIN_ROLE_THREAT = 0.00005;
export const MIN_OPEN_ROLE_PROB = 0.05;
export const MIN_PRIMARY_DRIVER_IMPACT_PCT = 0.8;

export type BanBreakdownPair = {
    championKey: string;
    role: Role;
    deltaPct: number;
    games: number;
    isDirectLane: boolean;
    isHovered?: boolean;
    roleWeights?: RoleWeight[];
    directLaneProbability?: number;
};

export type BanPrimaryDriver = {
    kind: "counter" | "synergy";
    targetChampionKey: string;
    targetRole?: Role;
    impactPct: number;
    isDirectLane?: boolean;
    isHovered?: boolean;
};

export type BanRoleThreat = {
    role: Role;
    probability: number;
    openProbability: number;
    rolePickProbability: number;
    delta: number;
    threat: number;
    breakdown?: ScoreBreakdown;
    matchups?: BanBreakdownPair[];
    synergies?: BanBreakdownPair[];
    topCounters?: BanPrimaryDriver[];
    topCounter?: BanPrimaryDriver;
    topSynergy?: BanPrimaryDriver;
    primaryDriver?: BanPrimaryDriver;
};

export type BanSuggestion = {
    championKey: string;
    score: number;
    threats: BanRoleThreat[];
};

export type GetBanSuggestionsOptions = {
    dataset30Days?: Dataset;
    openRoleProbabilities?: Partial<Record<Role, number>>;
    /** Opposing team hovered keys (e.g., ally hovers when banning against enemy). */
    hoveredOpposingChampionKeys?: ReadonlySet<string>;
};

export function computeOpenRoleProbabilities(
    teamComps: ReadonlyArray<readonly [Map<Role, string>, number]>,
    explicitLockedRoles?: ReadonlySet<Role>,
    minOpenProb = MIN_OPEN_ROLE_PROB,
): Record<Role, number> {
    const result = {} as Record<Role, number>;
    const validComps = teamComps.filter(
        ([, weight]) => Number.isFinite(weight) && weight > 0,
    );
    const totalWeight = validComps.reduce((sum, [, weight]) => sum + weight, 0);

    if (validComps.length === 0 || totalWeight <= 0) {
        for (const role of ROLES) {
            result[role] = explicitLockedRoles?.has(role) ? 0 : 1;
        }
        return result;
    }

    const rawOpen = {} as Record<Role, number>;
    let maxTeamSize = 0;
    for (const [comp] of validComps) {
        if (comp.size > maxTeamSize) maxTeamSize = comp.size;
    }

    let keptAny = false;
    let highestRawOpen = 0;
    for (const role of ROLES) {
        if (explicitLockedRoles?.has(role)) {
            rawOpen[role] = 0;
            result[role] = 0;
            continue;
        }

        const openWeight = validComps.reduce(
            (sum, [comp, weight]) => (comp.has(role) ? sum : sum + weight),
            0,
        );
        const prob = Math.max(0, Math.min(1, openWeight / totalWeight));
        rawOpen[role] = prob;
        if (prob > highestRawOpen) highestRawOpen = prob;

        if (prob >= minOpenProb) {
            result[role] = prob;
            keptAny = true;
        } else {
            result[role] = 0;
        }
    }

    // Fail-safe: if a partial team (< 5 champs) drops all roles below the cutoff,
    // retain the highest rawOpen role(s) so ban evaluation never collapses to empty.
    if (!keptAny && maxTeamSize < ROLES.length && highestRawOpen > 0) {
        for (const role of ROLES) {
            if (Math.abs(rawOpen[role] - highestRawOpen) < 1e-12) {
                result[role] = rawOpen[role];
            }
        }
    }

    return result;
}

type RoleThreatDetails = {
    breakdown?: ScoreBreakdown;
    matchups?: BanBreakdownPair[];
    synergies?: BanBreakdownPair[];
    topCounters?: BanPrimaryDriver[];
    topCounter?: BanPrimaryDriver;
    topSynergy?: BanPrimaryDriver;
    primaryDriver?: BanPrimaryDriver;
};

function extractRoleThreatDetails(
    suggestion: Suggestion,
    hoveredOpposingChampionKeys?: ReadonlySet<string>,
): RoleThreatDetails {
    const dr = suggestion.draftResult;
    if (!dr?.allyChampionRating || !dr.matchupRating || !dr.allyDuoRating) {
        return {};
    }

    const champResult = dr.allyChampionRating.championResults.find(
        (r) => r.championKey === suggestion.championKey,
    );
    if (!champResult) return {};

    const matchupEntries = dr.matchupRating.matchupResults.filter(
        (m) => m.championKeyA === suggestion.championKey,
    );
    const duoEntries = dr.allyDuoRating.duoResults.filter(
        (d) =>
            d.championKeyA === suggestion.championKey ||
            d.championKeyB === suggestion.championKey,
    );

    const baseRating = champResult.rating;
    const blindPickRating = champResult.blindPickRating;
    const matchupRating = matchupEntries.reduce((acc, m) => acc + m.rating, 0);
    const duoRating = duoEntries.reduce((acc, d) => acc + d.rating / 2, 0);

    const totalRating =
        baseRating + matchupRating + duoRating + blindPickRating;
    const totalLogit = ratingToLogit(totalRating);
    const draftScore = sigmoid(totalLogit) * 100;
    const secantScale =
        Math.abs(totalLogit) > 1e-9 ? (draftScore - 50) / totalLogit : 25;

    const breakdown: ScoreBreakdown = {
        base: ratingToLogit(baseRating) * secantScale,
        matchups: ratingToLogit(matchupRating) * secantScale,
        synergy: ratingToLogit(duoRating) * secantScale,
        blindPick: ratingToLogit(blindPickRating) * secantScale,
    };

    const matchups: BanBreakdownPair[] = matchupEntries
        .map((m) => {
            const isHovered = Boolean(
                hoveredOpposingChampionKeys?.has(m.championKeyB),
            );
            const roleWeights =
                suggestion.flexRoleWeights?.enemy?.[m.championKeyB];
            const hasMultiRole = Boolean(roleWeights && roleWeights.length >= 2);
            const directLaneProbability = hasMultiRole
                ? (roleWeights!.find((rw) => rw.role === suggestion.role)
                      ?.probability ?? 0)
                : undefined;
            const isDirectLane = hasMultiRole
                ? (directLaneProbability ?? 0) >= 0.5
                : m.roleB === suggestion.role;
            return {
                championKey: m.championKeyB,
                role: m.roleB,
                deltaPct: ratingToLogit(m.rating) * secantScale,
                games: m.games,
                isDirectLane,
                ...(isHovered ? { isHovered: true } : {}),
                ...(hasMultiRole ? { roleWeights } : {}),
                ...(directLaneProbability !== undefined
                    ? { directLaneProbability }
                    : {}),
            };
        })
        .sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct));

    const synergies: BanBreakdownPair[] = duoEntries
        .map((d) => {
            const isA = d.championKeyA === suggestion.championKey;
            const targetKey = isA ? d.championKeyB : d.championKeyA;
            const targetRole = isA ? d.roleB : d.roleA;
            const roleWeights = suggestion.flexRoleWeights?.ally?.[targetKey];
            const hasMultiRole = Boolean(roleWeights && roleWeights.length >= 2);
            return {
                championKey: targetKey,
                role: targetRole,
                deltaPct: ratingToLogit(d.rating / 2) * secantScale,
                games: d.games,
                isDirectLane: targetRole === suggestion.role,
                ...(hasMultiRole ? { roleWeights } : {}),
            };
        })
        .sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct));

    const strongCounters: BanPrimaryDriver[] = matchups
        .filter((m) => m.deltaPct >= MIN_PRIMARY_DRIVER_IMPACT_PCT)
        .map((m) => ({
            kind: "counter" as const,
            targetChampionKey: m.championKey,
            targetRole: m.role,
            impactPct: m.deltaPct,
            ...(m.isDirectLane ? { isDirectLane: true } : {}),
            ...(m.isHovered ? { isHovered: true } : {}),
        }))
        .sort((a, b) => {
            const aLane = a.isDirectLane ? 1 : 0;
            const bLane = b.isDirectLane ? 1 : 0;
            if (aLane !== bLane) return bLane - aLane;
            return b.impactPct - a.impactPct;
        });

    const topCounters = strongCounters.length > 0 ? strongCounters : undefined;
    const topCounter = topCounters?.[0];

    const bestSynergyPair = synergies
        .filter((s) => s.deltaPct >= MIN_PRIMARY_DRIVER_IMPACT_PCT)
        .sort((a, b) => b.deltaPct - a.deltaPct)[0];
    const topSynergy: BanPrimaryDriver | undefined = bestSynergyPair
        ? {
              kind: "synergy",
              targetChampionKey: bestSynergyPair.championKey,
              targetRole: bestSynergyPair.role,
              impactPct: bestSynergyPair.deltaPct,
          }
        : undefined;

    let primaryDriver: BanPrimaryDriver | undefined;
    if (topCounter && topSynergy) {
        primaryDriver =
            topSynergy.impactPct > topCounter.impactPct + 1e-9
                ? topSynergy
                : topCounter;
    } else {
        primaryDriver = topCounter ?? topSynergy;
    }

    return {
        breakdown,
        matchups,
        synergies,
        ...(topCounters ? { topCounters } : {}),
        ...(topCounter ? { topCounter } : {}),
        ...(topSynergy ? { topSynergy } : {}),
        ...(primaryDriver ? { primaryDriver } : {}),
    };
}

function resolveEffectiveGames(
    dataset: Dataset,
    suggestions: Suggestion[],
    role: Role,
    dataset30Days?: Dataset,
): number[] {
    const patchGames = suggestions.map(
        (s) => getStats(dataset, s.championKey, role).games,
    );
    const patchTotal = patchGames.reduce((sum, g) => sum + g, 0);
    if (!dataset30Days) {
        return patchGames;
    }

    const games30d = suggestions.map(
        (s) => getStats(dataset30Days, s.championKey, role).games,
    );
    const total30d = games30d.reduce((sum, g) => sum + g, 0);
    if (total30d <= 0) {
        return patchGames;
    }

    if (patchTotal < LOW_SAMPLE_PATCH_GAMES_THRESHOLD) {
        return games30d;
    }

    return patchGames.map((pg, i) => {
        if (pg > 0) return pg;
        const g30 = games30d[i]!;
        return g30 > 0 ? (g30 / total30d) * patchTotal : 0;
    });
}

export function getBanSuggestions(
    dataset: Dataset,
    enemySuggestions: Suggestion[],
    unavailable: Set<string>,
    role?: Role,
    options?: GetBanSuggestionsOptions,
) {
    const suggestionsByRole = new Map<Role, Suggestion[]>();
    for (const s of enemySuggestions) {
        if (unavailable.has(s.championKey)) continue;
        if (role !== undefined && s.role !== role) continue;
        suggestionsByRole.set(s.role, [
            ...(suggestionsByRole.get(s.role) ?? []),
            s,
        ]);
    }

    const threatsByChampion = new Map<string, BanRoleThreat[]>();
    for (const [role, suggestions] of suggestionsByRole) {
        const openProbability = Math.max(
            0,
            Math.min(1, options?.openRoleProbabilities?.[role] ?? 1),
        );
        if (openProbability <= 0) continue;

        const effectiveGames = resolveEffectiveGames(
            dataset,
            suggestions,
            role,
            options?.dataset30Days,
        );
        const totalGames = effectiveGames.reduce((sum, g) => sum + g, 0);
        if (totalGames <= 0) continue;

        const expectedWinrate = suggestions.reduce(
            (sum, s, i) =>
                sum + (effectiveGames[i]! / totalGames) * s.draftResult.winrate,
            0,
        );

        suggestions.forEach((s, i) => {
            const rolePickProbability = effectiveGames[i]! / totalGames;
            const probability = openProbability * rolePickProbability;
            const delta = s.draftResult.winrate - expectedWinrate;
            const details = extractRoleThreatDetails(
                s,
                options?.hoveredOpposingChampionKeys,
            );

            threatsByChampion.set(s.championKey, [
                ...(threatsByChampion.get(s.championKey) ?? []),
                {
                    role,
                    probability,
                    openProbability,
                    rolePickProbability,
                    delta,
                    threat: probability * delta,
                    ...details,
                },
            ]);
        });
    }

    const banSuggestions: BanSuggestion[] = [];
    for (const [championKey, threats] of threatsByChampion) {
        threats.sort((a, b) => b.threat - a.threat);
        const mainThreats = threats.filter((t) => t.threat >= MIN_ROLE_THREAT);

        banSuggestions.push({
            championKey,
            score: threats.reduce((sum, t) => sum + Math.max(0, t.threat), 0),
            threats: mainThreats.length > 0 ? mainThreats : threats.slice(0, 1),
        });
    }

    return banSuggestions.sort((a, b) => b.score - a.score);
}
