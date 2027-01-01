import { Role, ROLES } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import {
    DraftResult,
    AnalyzeDraftConfig,
    ScoreBreakdown,
} from "./analysis";
import {
    FlexRoleWeightsMap,
    WeightedTeamComp,
    analyzeWeightedDraft,
    combineWeightedTeamCompPairs,
    stripAndMergeWeightedComps,
} from "./flex-weighting";
import { CALIBRATED_DRAFT_PARAMS } from "../risk/risk-level";
import { getRoleTierAvgWinrates, getRoleTotals } from "./calibration";
import { getChampionMatchPickratePct } from "./scoring";
import { getStats } from "./utils";

const MIN_SAMPLE_FLOOR = 50;

export type Suggestion = {
    championKey: string;
    role: Role;
    winrate?: number;
    observedWinrate: number;
    draftScore: number;
    breakdown: ScoreBreakdown;
    pickratePct?: number;
    draftResult: DraftResult;
    flexRoleWeights?: FlexRoleWeightsMap;
};

export function toHoverSlotKey(championKey: string, role: Role) {
    return `${championKey}:${role}`;
}

export function isExactHoveredMatch(
    hoveredSlots: ReadonlySet<string>,
    championKey: string,
    role: Role | undefined,
) {
    return (
        role !== undefined &&
        hoveredSlots.has(toHoverSlotKey(championKey, role))
    );
}

export function filterSuggestionsByPickrate<
    T extends Pick<Suggestion, "championKey" | "role" | "pickratePct">,
>(
    suggestions: readonly T[],
    minPickratePct: number,
    options?: {
        hoveredSlotKeys?: ReadonlySet<string>;
        searchActive?: boolean;
    },
) {
    if (minPickratePct <= 0 || options?.searchActive) {
        return [...suggestions];
    }

    return suggestions.filter(
        (s) =>
            (s.pickratePct ?? 0) >= minPickratePct ||
            (options?.hoveredSlotKeys !== undefined &&
                isExactHoveredMatch(
                    options.hoveredSlotKeys,
                    s.championKey,
                    s.role,
                )),
    );
}

export type GetSuggestionsOptions = {
    /** Roles occupied by locked (`!hovered`) team champions; excluded from default open-role suggestions. */
    lockedRoles?: ReadonlySet<Role>;
    /** Champions unavailable to pick (e.g. locked picks across both teams and bans). Hovered champs remain available. */
    unavailableChampions?: ReadonlySet<string>;
    /** Per-role ally team composition maps (allows hovered slots to be replaced in their own role while kept for other roles). */
    teamByRole?: Partial<Record<Role, Map<Role, string>>>;
    /** Optional weighted own-team comps across all open roles. */
    teamComps?: ReadonlyArray<WeightedTeamComp>;
    /** Optional per-role weighted own-team comps (takes precedence over `teamComps` and `teamByRole`). */
    teamCompsByRole?: Partial<Record<Role, ReadonlyArray<WeightedTeamComp>>>;
    /** Optional weighted opposing-team comps (takes precedence over `enemy`). */
    enemyComps?: ReadonlyArray<WeightedTeamComp>;
    /** Champion keys on `enemy` that are only hovered; completely stripped from matchup & exclusion checks. */
    hoveredEnemyKeys?: ReadonlySet<string>;
    /** Explicit subset of roles to generate suggestions for (e.g. when user clicks a specific role filter tab). */
    includeRoles?: ReadonlySet<Role>;
};

function cloneUniqueTeam(
    team: Map<Role, string>,
    excludedKeys?: ReadonlySet<string>,
    excludedChampionKey?: string,
) {
    const clean = new Map<Role, string>();
    const seen = new Set<string>();

    for (const [role, key] of team) {
        if (!key) continue;
        if (key === excludedChampionKey) continue;
        if (excludedKeys?.has(key)) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        clean.set(role, key);
    }

    return clean;
}

export function getSuggestions(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig = {},
    options?: GetSuggestionsOptions,
) {
    // Defensive guard: completely exclude any enemy hovered picks and prevent duplicate champions.
    const effectiveEnemy = cloneUniqueTeam(enemy, options?.hoveredEnemyKeys);
    const cleanTeam = cloneUniqueTeam(team);
    const baseEnemyComps: ReadonlyArray<WeightedTeamComp> =
        options?.enemyComps && options.enemyComps.length > 0
            ? options.enemyComps
            : [{ comp: effectiveEnemy, weight: 1 }];
    const effectiveEnemyComps = stripAndMergeWeightedComps(
        baseEnemyComps,
        options?.hoveredEnemyKeys,
    );
    const lockedRoles = options?.lockedRoles ?? new Set(cleanTeam.keys());
    const remainingRoles = ROLES.filter((role) =>
        options?.includeRoles
            ? options.includeRoles.has(role)
            : !lockedRoles.has(role),
    );
    const unavailableChampions =
        options?.unavailableChampions ??
        new Set([...effectiveEnemy.values(), ...cleanTeam.values()]);
    const currRoleTotals = getRoleTotals(dataset);
    const fullRoleTotals = getRoleTotals(synergyMatchupDataset);
    const currTierAvgs = getRoleTierAvgWinrates(dataset);
    const fullTierAvgs = getRoleTierAvgWinrates(synergyMatchupDataset);
    const minPickratePct =
        config.minPickratePct ?? CALIBRATED_DRAFT_PARAMS.minPickratePct;

    const suggestions: Suggestion[] = [];

    for (const championKey of Object.keys(dataset.championData)) {
        if (unavailableChampions.has(championKey)) continue;

        for (const role of remainingRoles) {
            const explicitTeamForRole = options?.teamByRole?.[role];
            const baseTeam = explicitTeamForRole ?? cleanTeam;
            if (
                !explicitTeamForRole &&
                options?.lockedRoles === undefined &&
                !options?.includeRoles &&
                cleanTeam.has(role)
            ) {
                continue;
            }

            const currStats = getStats(dataset, championKey, role);
            const fullStats = getStats(synergyMatchupDataset, championKey, role);
            const currGames = currStats.games;
            const fullGames = fullStats.games;

            if (currGames < MIN_SAMPLE_FLOOR && fullGames < MIN_SAMPLE_FLOOR) {
                continue;
            }

            const observedWinrate =
                currGames > 0
                    ? currStats.wins / currGames
                    : fullGames > 0
                      ? fullStats.wins / fullGames
                      : currTierAvgs[role] ?? fullTierAvgs[role] ?? 0.5;

            const pickratePct =
                currRoleTotals[role] > 0 && currGames > 0
                    ? getChampionMatchPickratePct(
                          currGames,
                          currRoleTotals[role],
                      )
                    : getChampionMatchPickratePct(
                          fullGames,
                          fullRoleTotals[role],
                      );

            if (minPickratePct > 0 && pickratePct < minPickratePct) {
                continue;
            }

            const evalTeam = cloneUniqueTeam(baseTeam, undefined, championKey);
            evalTeam.set(role, championKey);

            const ownCompsInput =
                options?.teamCompsByRole?.[role] ??
                options?.teamComps ??
                undefined;
            const preparedOwnComps =
                ownCompsInput && ownCompsInput.length > 0
                    ? stripAndMergeWeightedComps(
                          ownCompsInput,
                          new Set([championKey]),
                          (comp) => {
                              const next = new Map(comp);
                              next.set(role, championKey);
                              return next;
                          },
                      )
                    : [{ comp: evalTeam, weight: 1 }];
            const pairs = combineWeightedTeamCompPairs(
                preparedOwnComps,
                effectiveEnemyComps,
            );
            const { draftResult, flexRoleWeights } = analyzeWeightedDraft(
                dataset,
                synergyMatchupDataset,
                pairs,
                config,
                {
                    focusChampionKey: championKey,
                    focusRole: role,
                },
            );
            const hasFlexWeights = Boolean(
                flexRoleWeights.ally || flexRoleWeights.enemy,
            );

            suggestions.push({
                championKey,
                role,
                winrate: observedWinrate,
                observedWinrate,
                draftScore: draftResult.draftScore,
                breakdown: draftResult.breakdown,
                pickratePct,
                draftResult,
                ...(hasFlexWeights ? { flexRoleWeights } : {}),
            });
        }
    }

    return suggestions.sort(
        (a, b) => b.draftResult.totalRating - a.draftResult.totalRating,
    );
}
