import {
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    useContext,
} from "solid-js";
import {
    getVisibleChampionKey,
    isSlotLocked,
    TeamPick,
    useDraft,
} from "./DraftContext";
import { useUser } from "./UserContext";
import { getTeamDamageDistribution } from "@shakedown/core/src/damage-distribution/damage-distribution";
import { analyzeDraft } from "@shakedown/core/src/draft/analysis";
import {
    computeOpenRoleProbabilities,
} from "@shakedown/core/src/draft/bans";
import {
    WeightedTeamComp,
    WeightedTeamCompPair,
    analyzeWeightedDraft,
    combineWeightedTeamCompPairs,
    selectWeightedTeamComps,
    serializeCompKey,
    stripAndMergeWeightedComps,
} from "@shakedown/core/src/draft/flex-weighting";
import {
    isExactHoveredMatch,
    toHoverSlotKey,
} from "@shakedown/core/src/draft/suggestions";
import { Team } from "@shakedown/core/src/models/Team";
import { Role, ROLES } from "@shakedown/core/src/models/Role";
import { PickData } from "@shakedown/core/src/models/dataset/PickData";
import predictRoles, {
    getTeamComps,
    predictConditionalRolesForTeam,
} from "@shakedown/core/src/role/role-predictor";
import { useDataset } from "./DatasetContext";
import { useDraftFilters } from "./DraftFiltersContext";
import { useGameMode } from "./GameModeContext";

type DraftAnalysisOptions = {
    allyTeam?: () => TeamPick[];
    opponentTeam?: () => TeamPick[];
    isPreview?: boolean;
};

const WEIGHT_EQ_EPS = 1e-9;

function areWeightedTeamCompsEqual(
    a: readonly WeightedTeamComp[],
    b: readonly WeightedTeamComp[],
): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (Math.abs(a[i]!.weight - b[i]!.weight) > WEIGHT_EQ_EPS) return false;
        if (serializeCompKey(a[i]!.comp) !== serializeCompKey(b[i]!.comp)) {
            return false;
        }
    }
    return true;
}

function areWeightedTeamCompsByRoleEqual(
    a: Partial<Record<Role, WeightedTeamComp[]>>,
    b: Partial<Record<Role, WeightedTeamComp[]>>,
): boolean {
    for (const role of ROLES) {
        const listA = a[role];
        const listB = b[role];
        if (listA === listB) continue;
        if (!listA || !listB) return false;
        if (!areWeightedTeamCompsEqual(listA, listB)) return false;
    }
    return true;
}

function areWeightedCompPairsEqual(
    a: readonly WeightedTeamCompPair[],
    b: readonly WeightedTeamCompPair[],
): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (Math.abs(a[i]!.weight - b[i]!.weight) > WEIGHT_EQ_EPS) return false;
        if (serializeCompKey(a[i]!.team) !== serializeCompKey(b[i]!.team)) {
            return false;
        }
        if (serializeCompKey(a[i]!.enemy) !== serializeCompKey(b[i]!.enemy)) {
            return false;
        }
    }
    return true;
}

export function createDraftAnalysisContext(options: DraftAnalysisOptions = {}) {
    const { config } = useUser();
    const draft = useDraft();
    const { selection } = draft;
    const allyTeam = () => options.allyTeam?.() ?? draft.allyTeam;
    const opponentTeam = () => options.opponentTeam?.() ?? draft.opponentTeam;
    const { roleFilter, setRoleFilter } = useDraftFilters();
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { effectiveMode } = useGameMode();
    const isSrAnalysisAllowed = () =>
        isLoaded() &&
        effectiveMode() === "sr" &&
        draft.draftOriginMode() !== "aram";

    const analyzeHovers = () => true;

    function getRoleSource(championKey: string) {
        const currChamp = dataset()!.championData[championKey];
        const fullChamp = dataset30Days()!.championData[championKey];
        const currGames = currChamp
            ? ROLES.reduce<number>(
                  (sum, r) => sum + currChamp.statsByRole[r].games,
                  0,
              )
            : 0;
        return currGames >= 200 || !fullChamp ? currChamp : fullChamp;
    }

    function getTeamCompsForTeam(team: Team) {
        if (!isSrAnalysisAllowed()) return [];

        const picks = team === "ally" ? allyTeam() : opponentTeam();
        const currData = dataset()!.championData;
        const fullData = dataset30Days()!.championData;

        const selectedByKey = new Map<string, TeamPick>();
        for (const pick of picks) {
            if (team === "opponent" && pick.hovered) continue;
            const key = getVisibleChampionKey(pick, analyzeHovers(), team);
            if (
                key === undefined ||
                (currData[key] === undefined && fullData[key] === undefined)
            ) {
                continue;
            }

            const existing = selectedByKey.get(key);
            if (
                !existing ||
                (!pick.hovered && existing.hovered) ||
                (pick.hovered === existing.hovered &&
                    pick.role !== undefined &&
                    existing.role === undefined)
            ) {
                selectedByKey.set(key, pick);
            }
        }

        const championData = [...selectedByKey.entries()].map(
            ([key, pick]) => ({
                ...getRoleSource(key),
                role: pick.role,
                hovered: pick.hovered,
            }),
        );
        return getTeamComps(championData, {
            excludeHovered: team === "opponent",
        });
    }

    const allyTeamComps = createMemo(() => getTeamCompsForTeam("ally"));
    const opponentTeamComps = createMemo(() => getTeamCompsForTeam("opponent"));
    const allyTeamComp = createMemo(
        () =>
            allyTeamComps().at(0)?.[0] ??
            (new Map() as ReturnType<typeof allyTeamComps>[number][0]),
    );
    const opponentTeamComp = createMemo(
        () =>
            opponentTeamComps().at(0)?.[0] ??
            (new Map() as ReturnType<typeof opponentTeamComps>[number][0]),
    );

    const allyWeightedTeamComps = createMemo(
        () =>
            selectWeightedTeamComps(allyTeamComps(), {
                fallbackComp: allyTeamComp(),
            }),
        undefined,
        { equals: areWeightedTeamCompsEqual },
    );
    const opponentWeightedTeamComps = createMemo(
        () =>
            selectWeightedTeamComps(opponentTeamComps(), {
                fallbackComp: opponentTeamComp(),
            }),
        undefined,
        { equals: areWeightedTeamCompsEqual },
    );

    function computeLockedRoles(team: Team): Set<Role> {
        const picks = team === "ally" ? allyTeam() : opponentTeam();
        const fullComp = team === "ally" ? allyTeamComp() : opponentTeamComp();
        const locked = new Set<Role>();

        for (const pick of picks) {
            if (!isSlotLocked(pick)) continue;
            if (pick.role !== undefined) {
                locked.add(pick.role);
                continue;
            }

            const resolvedRole = [...fullComp.entries()].find(
                ([, k]) => k === pick.championKey,
            )?.[0];
            if (resolvedRole !== undefined) {
                locked.add(resolvedRole);
            }
        }
        return locked;
    }

    const allyLockedRoles = createMemo(() => computeLockedRoles("ally"));
    const opponentLockedRoles = createMemo(() =>
        computeLockedRoles("opponent"),
    );

    function computeExplicitLockedRoles(team: Team): Set<Role> {
        const picks = team === "ally" ? allyTeam() : opponentTeam();
        const locked = new Set<Role>();

        for (const pick of picks) {
            if (!isSlotLocked(pick)) continue;
            if (pick.role !== undefined) {
                locked.add(pick.role);
            }
        }
        return locked;
    }

    const allyExplicitLockedRoles = createMemo(() =>
        computeExplicitLockedRoles("ally"),
    );
    const opponentExplicitLockedRoles = createMemo(() =>
        computeExplicitLockedRoles("opponent"),
    );

    const allyBanOpenRoleProbabilities = createMemo(() =>
        computeOpenRoleProbabilities(
            allyTeamComps(),
            allyExplicitLockedRoles(),
        ),
    );
    const opponentBanOpenRoleProbabilities = createMemo(() =>
        computeOpenRoleProbabilities(
            opponentTeamComps(),
            opponentExplicitLockedRoles(),
        ),
    );

    function computeBanFreeTeamsByRole(
        team: Team,
        openRoleProbs: Record<Role, number>,
    ): Partial<Record<Role, Map<Role, string>>> {
        if (!isSrAnalysisAllowed()) return {};

        const comps = team === "ally" ? allyTeamComps() : opponentTeamComps();
        const topComp = team === "ally" ? allyTeamComp() : opponentTeamComp();
        const teamsByRole: Partial<Record<Role, Map<Role, string>>> = {};

        for (const role of ROLES) {
            if ((openRoleProbs[role] ?? 0) <= 0) {
                continue;
            }
            const matchingComp = comps.find(([comp]) => !comp.has(role))?.[0];
            if (matchingComp) {
                teamsByRole[role] = matchingComp;
                continue;
            }
            const teamWithoutRole = new Map(topComp);
            teamWithoutRole.delete(role);
            teamsByRole[role] = teamWithoutRole;
        }
        return teamsByRole;
    }

    const allyBanFreeTeamsByRole = createMemo(() =>
        computeBanFreeTeamsByRole("ally", allyBanOpenRoleProbabilities()),
    );
    const opponentBanFreeTeamsByRole = createMemo(() =>
        computeBanFreeTeamsByRole(
            "opponent",
            opponentBanOpenRoleProbabilities(),
        ),
    );

    function computeBanFreeWeightedTeamsByRole(
        team: Team,
        openRoleProbs: Record<Role, number>,
    ): Partial<Record<Role, WeightedTeamComp[]>> {
        if (!isSrAnalysisAllowed()) return {};

        const rawComps =
            team === "ally" ? allyTeamComps() : opponentTeamComps();
        const topComp = team === "ally" ? allyTeamComp() : opponentTeamComp();
        const teamsByRole: Partial<Record<Role, WeightedTeamComp[]>> = {};

        for (const role of ROLES) {
            if ((openRoleProbs[role] ?? 0) <= 0) {
                continue;
            }
            const teamWithoutRole = new Map(topComp);
            teamWithoutRole.delete(role);
            // Always pass RAW un-capped comps so requireFreeRole filters BEFORE FLEX_MAX_COMPS = 6.
            teamsByRole[role] = selectWeightedTeamComps(rawComps, {
                requireFreeRole: role,
                fallbackComp: teamWithoutRole,
            });
        }
        return teamsByRole;
    }

    const allyBanFreeWeightedTeamsByRole = createMemo(
        () =>
            computeBanFreeWeightedTeamsByRole(
                "ally",
                allyBanOpenRoleProbabilities(),
            ),
        undefined,
        { equals: areWeightedTeamCompsByRoleEqual },
    );
    const opponentBanFreeWeightedTeamsByRole = createMemo(
        () =>
            computeBanFreeWeightedTeamsByRole(
                "opponent",
                opponentBanOpenRoleProbabilities(),
            ),
        undefined,
        { equals: areWeightedTeamCompsByRoleEqual },
    );

    function computeHoveredSlots(team: Team): ReadonlySet<string> {
        const result = new Set<string>();
        if (team === "opponent" || !analyzeHovers()) return result;

        const picks = allyTeam();
        const fullComp = allyTeamComp();

        for (const pick of picks) {
            if (!pick.hovered || !pick.championKey) continue;
            const resolvedRole =
                pick.role ??
                [...fullComp.entries()].find(
                    ([, k]) => k === pick.championKey,
                )?.[0];
            if (resolvedRole !== undefined) {
                result.add(toHoverSlotKey(pick.championKey, resolvedRole));
            }
        }
        return result;
    }

    const allyHoveredSlots = createMemo(() => computeHoveredSlots("ally"));

    const isAllyHovered = (championKey: string, role: Role | undefined) =>
        isExactHoveredMatch(allyHoveredSlots(), championKey, role);

    function computeSuggestionTeamsByRole(
        team: Team,
    ): Partial<Record<Role, Map<Role, string>>> {
        if (!isSrAnalysisAllowed()) return {};

        const fullComp = team === "ally" ? allyTeamComp() : opponentTeamComp();
        const teamsByRole: Partial<Record<Role, Map<Role, string>>> = {};
        for (const role of ROLES) {
            if (!fullComp.has(role)) {
                teamsByRole[role] = fullComp;
                continue;
            }

            const teamWithoutRole = new Map(fullComp);
            teamWithoutRole.delete(role);
            teamsByRole[role] = teamWithoutRole;
        }
        return teamsByRole;
    }

    const allySuggestionTeamsByRole = createMemo(() =>
        computeSuggestionTeamsByRole("ally"),
    );
    const opponentSuggestionTeamsByRole = createMemo(() =>
        computeSuggestionTeamsByRole("opponent"),
    );

    function computeSuggestionWeightedTeamsByRole(
        team: Team,
    ): Partial<Record<Role, WeightedTeamComp[]>> {
        if (!isSrAnalysisAllowed()) return {};

        const rawComps =
            team === "ally" ? allyTeamComps() : opponentTeamComps();
        const baseWeighted =
            team === "ally"
                ? allyWeightedTeamComps()
                : opponentWeightedTeamComps();
        const topComp = team === "ally" ? allyTeamComp() : opponentTeamComp();
        const explicitLocked =
            team === "ally"
                ? allyExplicitLockedRoles()
                : opponentExplicitLockedRoles();
        const teamsByRole: Partial<Record<Role, WeightedTeamComp[]>> = {};

        for (const role of ROLES) {
            if (
                !explicitLocked.has(role) &&
                rawComps.some(([comp]) => !comp.has(role))
            ) {
                const teamWithoutRole = new Map(topComp);
                teamWithoutRole.delete(role);
                teamsByRole[role] = selectWeightedTeamComps(rawComps, {
                    requireFreeRole: role,
                    fallbackComp: teamWithoutRole,
                });
                continue;
            }

            teamsByRole[role] = stripAndMergeWeightedComps(
                baseWeighted,
                undefined,
                (comp) => {
                    if (!comp.has(role)) return comp;
                    const teamWithoutRole = new Map(comp);
                    teamWithoutRole.delete(role);
                    return teamWithoutRole;
                },
            );
        }
        return teamsByRole;
    }

    const allySuggestionWeightedTeamsByRole = createMemo(
        () => computeSuggestionWeightedTeamsByRole("ally"),
        undefined,
        { equals: areWeightedTeamCompsByRoleEqual },
    );
    const opponentSuggestionWeightedTeamsByRole = createMemo(
        () => computeSuggestionWeightedTeamsByRole("opponent"),
        undefined,
        { equals: areWeightedTeamCompsByRoleEqual },
    );

    const allySuggestionTeamComp = allyTeamComp;
    const opponentSuggestionTeamComp = opponentTeamComp;

    const allyRoles = createMemo(() => predictRoles(allyTeamComps()));
    const opponentRoles = createMemo(() => predictRoles(opponentTeamComps()));

    function computeConditionalSlotRoles(
        team: Team,
    ): (Map<Role, number> | undefined)[] {
        const result: (Map<Role, number> | undefined)[] = Array.from(
            { length: 5 },
            () => undefined,
        );
        if (!isSrAnalysisAllowed()) return result;

        const picks = team === "ally" ? allyTeam() : opponentTeam();
        const teamComp = team === "ally" ? allyTeamComp() : opponentTeamComp();
        const currData = dataset()!.championData;
        const fullData = dataset30Days()!.championData;

        const visibleEntries: {
            slotIndex: number;
            pick: TeamPick;
            championKey: string;
        }[] = [];

        for (let i = 0; i < picks.length; i++) {
            const pick = picks[i];
            const key = getVisibleChampionKey(pick, analyzeHovers(), team);
            if (
                key !== undefined &&
                (currData[key] !== undefined || fullData[key] !== undefined)
            ) {
                visibleEntries.push({
                    slotIndex: i,
                    pick,
                    championKey: key,
                });
            }
        }

        if (visibleEntries.length === 0) return result;

        const compSlots = visibleEntries.map(({ pick, championKey }) => {
            const compRole = [...teamComp.entries()].find(
                ([, k]) => k === championKey,
            )?.[0];
            return {
                ...getRoleSource(championKey),
                role: pick.role,
                activeRole: pick.role ?? compRole,
                hovered: pick.hovered,
                enforceFixedRole:
                    pick.lcuRole !== undefined && !pick.roleOverridden,
            };
        });

        const conditionalDists = predictConditionalRolesForTeam(compSlots, {
            excludeHovered: team === "opponent",
        });
        visibleEntries.forEach((entry, idx) => {
            result[entry.slotIndex] = conditionalDists[idx];
        });
        return result;
    }

    const allySlotRoleProbabilities = createMemo(() =>
        computeConditionalSlotRoles("ally"),
    );
    const opponentSlotRoleProbabilities = createMemo(() =>
        computeConditionalSlotRoles("opponent"),
    );

    const draftAnalysisConfig = () => ({
        blend30DaysBase: true,
        minPickratePct: config.minPickratePct,
    });

    const allyDraftAnalysis = createMemo(() => {
        if (!isSrAnalysisAllowed()) return undefined;
        return analyzeDraft(
            dataset()!,
            dataset30Days()!,
            allyTeamComp(),
            opponentTeamComp(),
            draftAnalysisConfig(),
        );
    });
    const opponentDraftAnalysis = createMemo(() => {
        if (!isSrAnalysisAllowed()) return undefined;
        return analyzeDraft(
            dataset()!,
            dataset30Days()!,
            opponentTeamComp(),
            allyTeamComp(),
            draftAnalysisConfig(),
        );
    });

    const liveDraftCompPairs = createMemo(
        () =>
            combineWeightedTeamCompPairs(
                allyWeightedTeamComps(),
                opponentWeightedTeamComps(),
            ),
        undefined,
        { equals: areWeightedCompPairsEqual },
    );

    const allyLiveDraftAnalysis = createMemo(() => {
        if (!isSrAnalysisAllowed()) return undefined;
        return analyzeWeightedDraft(
            dataset()!,
            dataset30Days()!,
            liveDraftCompPairs(),
            draftAnalysisConfig(),
        ).draftResult;
    });
    const opponentLiveDraftAnalysis = createMemo(() => {
        if (!isSrAnalysisAllowed()) return undefined;
        const flippedPairs = liveDraftCompPairs().map((p) => ({
            team: p.enemy,
            enemy: p.team,
            weight: p.weight,
        }));
        return analyzeWeightedDraft(
            dataset()!,
            dataset30Days()!,
            flippedPairs,
            draftAnalysisConfig(),
        ).draftResult;
    });

    const allyDamageDistribution = createMemo(() => {
        if (!isSrAnalysisAllowed()) return undefined;
        if (!allyTeamComps().length) return undefined;
        return getTeamDamageDistribution(
            dataset()!,
            allyTeamComp(),
            dataset30Days(),
        );
    });

    const opponentDamageDistribution = createMemo(() => {
        if (!isSrAnalysisAllowed()) return undefined;
        if (!opponentTeamComps().length) return undefined;
        return getTeamDamageDistribution(
            dataset()!,
            opponentTeamComp(),
            dataset30Days(),
        );
    });

    function getTeamData(team: Team): Map<string, PickData> {
        if (!isSrAnalysisAllowed()) return new Map();

        const picks = team === "ally" ? allyTeam() : opponentTeam();
        const slotProbs =
            team === "ally"
                ? allySlotRoleProbabilities()
                : opponentSlotRoleProbabilities();

        const teamData = new Map<string, PickData>();

        for (let i = 0; i < picks.length; i++) {
            const pick = picks[i];
            const key = getVisibleChampionKey(pick, analyzeHovers(), team);
            if (!key) continue;

            const championData = dataset()?.championData[key];
            if (!championData) continue;
            const probabilityByRole = slotProbs[i] ?? new Map();
            teamData.set(key, {
                ...championData,
                probabilityByRole,
            });
        }

        return teamData;
    }

    const allyTeamData = createMemo(() => getTeamData("ally"));
    const opponentTeamData = createMemo(() => getTeamData("opponent"));

    const getLockedRoles = (team: Team): Set<Role> =>
        new Set(team === "ally" ? allyLockedRoles() : opponentLockedRoles());

    const getFilledRoles = (team: Team): Set<Role> => getLockedRoles(team);

    const roleFilterTeam = (): Team | undefined => {
        if (!selection.team) return undefined;
        if (selection.type === "ban") {
            return selection.team === "ally" ? "opponent" : "ally";
        }
        return selection.team;
    };

    // Only auto-clear roleFilter when its role newly transitions into locked
    // so an explicit user click on a locked role tab afterward stays active.
    let prevLockedRoles = new Set<Role>();
    let prevLockedTeam: Team | undefined;
    createEffect(() => {
        if (options.isPreview) return;
        const team = roleFilterTeam();
        if (!team) {
            prevLockedRoles = new Set();
            prevLockedTeam = undefined;
            return;
        }

        const locked = getLockedRoles(team);
        if (team !== prevLockedTeam) {
            prevLockedRoles = new Set(locked);
            prevLockedTeam = team;
            return;
        }

        const activeFilter = roleFilter();
        if (
            activeFilter !== undefined &&
            locked.has(activeFilter) &&
            !prevLockedRoles.has(activeFilter)
        ) {
            setRoleFilter(undefined);
        }
        prevLockedRoles = new Set(locked);
    });

    const [analysisPick, _setAnalysisPick] = createSignal<{
        team: Team;
        championKey: string;
    }>();
    const [showAnalysisPick, setShowAnalysisPick] = createSignal(false);

    function setAnalysisPick(
        pick: { team: Team; championKey: string } | undefined,
    ) {
        if (!pick) {
            setShowAnalysisPick(false);
            return;
        }
        _setAnalysisPick(pick);
        setShowAnalysisPick(true);
    }

    return {
        allyTeamData,
        opponentTeamData,
        allyDraftAnalysis,
        opponentDraftAnalysis,
        allyLiveDraftAnalysis,
        opponentLiveDraftAnalysis,
        allyDamageDistribution,
        opponentDamageDistribution,
        allyTeamComps,
        opponentTeamComps,
        allyWeightedTeamComps,
        opponentWeightedTeamComps,
        allyTeamComp,
        opponentTeamComp,
        allySuggestionTeamComp,
        opponentSuggestionTeamComp,
        allySuggestionTeamsByRole,
        opponentSuggestionTeamsByRole,
        allySuggestionWeightedTeamsByRole,
        opponentSuggestionWeightedTeamsByRole,
        allyLockedRoles,
        opponentLockedRoles,
        allyBanOpenRoleProbabilities,
        opponentBanOpenRoleProbabilities,
        allyBanFreeTeamsByRole,
        opponentBanFreeTeamsByRole,
        allyBanFreeWeightedTeamsByRole,
        opponentBanFreeWeightedTeamsByRole,
        allyHoveredSlots,
        isAllyHovered,
        allyRoles,
        opponentRoles,
        allySlotRoleProbabilities,
        opponentSlotRoleProbabilities,
        getLockedRoles,
        getFilledRoles,
        roleFilterTeam,
        draftAnalysisConfig,
        analysisPick,
        showAnalysisPick,
        setAnalysisPick,
        analyzeHovers,
    };
}

export const DraftAnalysisContext =
    createContext<ReturnType<typeof createDraftAnalysisContext>>();

export function DraftAnalysisProvider(props: { children: JSXElement }) {
    return (
        <DraftAnalysisContext.Provider value={createDraftAnalysisContext()}>
            {props.children}
        </DraftAnalysisContext.Provider>
    );
}

export type PreviewPick = {
    team: Team;
    index: number;
    championKey: string;
    role: Role | undefined;
};

/**
 * Provides a draft analysis of the current draft with `pick` placed in its slot,
 * without modifying the actual draft.
 */
export function PreviewDraftAnalysisProvider(props: {
    pick: PreviewPick;
    children: JSXElement;
}) {
    const { allyTeam, opponentTeam } = useDraft();

    const withPreview = (team: Team, picks: TeamPick[]) =>
        team !== props.pick.team
            ? picks
            : picks.map((p, i) =>
                  i === props.pick.index
                      ? {
                            championKey: props.pick.championKey,
                            role: props.pick.role,
                            hovered: false,
                        }
                      : p,
              );

    const ctx = createDraftAnalysisContext({
        allyTeam: () => withPreview("ally", allyTeam),
        opponentTeam: () => withPreview("opponent", opponentTeam),
        isPreview: true,
    });

    return (
        <DraftAnalysisContext.Provider value={ctx}>
            {props.children}
        </DraftAnalysisContext.Provider>
    );
}

export function useDraftAnalysis() {
    const useCtx = useContext(DraftAnalysisContext);
    if (!useCtx) throw new Error("No DraftAnalysisContext found");

    return useCtx;
}
