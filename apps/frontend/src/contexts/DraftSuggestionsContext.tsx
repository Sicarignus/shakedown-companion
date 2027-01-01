import { JSXElement, createContext, createMemo, useContext } from "solid-js";
import { getSuggestions } from "@shakedown/core/src/draft/suggestions";
import { getBanSuggestions } from "@shakedown/core/src/draft/bans";
import { Role, ROLES } from "@shakedown/core/src/models/Role";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useDataset } from "./DatasetContext";
import {
    getVisibleChampionKey,
    isSlotLocked,
    useDraft,
} from "./DraftContext";
import { useDraftFilters } from "./DraftFiltersContext";

export function createDraftSuggestionsContext() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const {
        draftAnalysisConfig,
        allySuggestionTeamComp,
        opponentSuggestionTeamComp,
        allySuggestionTeamsByRole,
        opponentSuggestionTeamsByRole,
        allySuggestionWeightedTeamsByRole,
        opponentSuggestionWeightedTeamsByRole,
        allyWeightedTeamComps,
        opponentWeightedTeamComps,
        allyLockedRoles,
        opponentLockedRoles,
        allyBanOpenRoleProbabilities,
        opponentBanOpenRoleProbabilities,
        allyBanFreeTeamsByRole,
        opponentBanFreeTeamsByRole,
        allyBanFreeWeightedTeamsByRole,
        opponentBanFreeWeightedTeamsByRole,
        analyzeHovers,
    } = useDraftAnalysis();
    const { selection, allyTeam, opponentTeam, allBans } = useDraft();
    const { roleFilter } = useDraftFilters();

    const effectiveMinPickratePct = createMemo(
        () => draftAnalysisConfig().minPickratePct ?? 1,
    );

    const unavailableChampions = createMemo(() => {
        const unavailable = new Set(allBans());
        for (const pick of [...allyTeam, ...opponentTeam]) {
            if (isSlotLocked(pick) && pick.championKey) {
                unavailable.add(pick.championKey);
            }
        }
        return unavailable;
    });

    const hoveredAllyKeys = createMemo(() => {
        const keys = new Set<string>();
        if (!analyzeHovers()) return keys;
        for (const pick of allyTeam) {
            if (pick.hovered && pick.championKey) {
                keys.add(pick.championKey);
            }
        }
        return keys;
    });

    // Defensive: collect any hovered opponent keys unconditionally so suggestions.ts
    // strips them completely from matchup/exclusion checks if ever present.
    const hoveredOpponentKeys = createMemo(() => {
        const keys = new Set<string>();
        for (const pick of opponentTeam) {
            if (pick.hovered && pick.championKey) {
                keys.add(pick.championKey);
            }
        }
        return keys;
    });

    // Compute open-role suggestion list (minPickratePct: 0) so DraftTable can
    // support searching sub-threshold picks while strictly excluding locked
    // roles unless explicitly requested via RoleFilter.
    const allySuggestions = createMemo(() => {
        if (!isLoaded()) return [];

        return getSuggestions(
            dataset()!,
            dataset30Days()!,
            allySuggestionTeamComp(),
            opponentSuggestionTeamComp(),
            { ...draftAnalysisConfig(), minPickratePct: 0 },
            {
                lockedRoles: allyLockedRoles(),
                unavailableChampions: unavailableChampions(),
                teamByRole: allySuggestionTeamsByRole(),
                teamCompsByRole: allySuggestionWeightedTeamsByRole(),
                enemyComps: opponentWeightedTeamComps(),
                hoveredEnemyKeys: hoveredOpponentKeys(),
            },
        );
    });

    const opponentSuggestions = createMemo(() => {
        if (!isLoaded()) return [];

        return getSuggestions(
            dataset()!,
            dataset30Days()!,
            opponentSuggestionTeamComp(),
            allySuggestionTeamComp(),
            { ...draftAnalysisConfig(), minPickratePct: 0 },
            {
                lockedRoles: opponentLockedRoles(),
                unavailableChampions: unavailableChampions(),
                teamByRole: opponentSuggestionTeamsByRole(),
                teamCompsByRole: opponentSuggestionWeightedTeamsByRole(),
                enemyComps: allyWeightedTeamComps(),
                hoveredEnemyKeys: hoveredAllyKeys(),
            },
        );
    });

    const explicitLockedRoleSuggestions = createMemo(() => {
        if (!isLoaded() || selection.type === "ban") return [];
        const rf = roleFilter();
        if (rf === undefined) return [];

        const isOpponent = selection.team === "opponent";
        const lockedRoles = isOpponent
            ? opponentLockedRoles()
            : allyLockedRoles();
        if (!lockedRoles.has(rf)) return [];

        return getSuggestions(
            dataset()!,
            dataset30Days()!,
            isOpponent ? opponentSuggestionTeamComp() : allySuggestionTeamComp(),
            isOpponent ? allySuggestionTeamComp() : opponentSuggestionTeamComp(),
            { ...draftAnalysisConfig(), minPickratePct: 0 },
            {
                lockedRoles,
                unavailableChampions: unavailableChampions(),
                teamByRole: isOpponent
                    ? opponentSuggestionTeamsByRole()
                    : allySuggestionTeamsByRole(),
                teamCompsByRole: isOpponent
                    ? opponentSuggestionWeightedTeamsByRole()
                    : allySuggestionWeightedTeamsByRole(),
                enemyComps: isOpponent
                    ? allyWeightedTeamComps()
                    : opponentWeightedTeamComps(),
                hoveredEnemyKeys: isOpponent
                    ? hoveredAllyKeys()
                    : hoveredOpponentKeys(),
                includeRoles: new Set([rf]),
            },
        );
    });

    const banSuggestions = createMemo(() => {
        if (!isLoaded() || selection.type !== "ban" || !selection.team) {
            return [];
        }

        const unavailable = new Set(allBans());
        for (const pick of allyTeam) {
            const key = getVisibleChampionKey(pick, analyzeHovers(), "ally");
            if (key) unavailable.add(key);
        }
        for (const pick of opponentTeam) {
            const key = getVisibleChampionKey(
                pick,
                analyzeHovers(),
                "opponent",
            );
            if (key) unavailable.add(key);
        }

        const isAllyBanning = selection.team === "ally";
        const openRoleProbabilities = isAllyBanning
            ? opponentBanOpenRoleProbabilities()
            : allyBanOpenRoleProbabilities();
        const closedRoles = new Set<Role>(
            ROLES.filter((r) => (openRoleProbabilities[r] ?? 0) <= 0),
        );

        const targetSuggestions = getSuggestions(
            dataset()!,
            dataset30Days()!,
            isAllyBanning
                ? opponentSuggestionTeamComp()
                : allySuggestionTeamComp(),
            isAllyBanning
                ? allySuggestionTeamComp()
                : opponentSuggestionTeamComp(),
            { ...draftAnalysisConfig(), minPickratePct: 0 },
            {
                lockedRoles: closedRoles,
                unavailableChampions: unavailable,
                teamByRole: isAllyBanning
                    ? opponentBanFreeTeamsByRole()
                    : allyBanFreeTeamsByRole(),
                teamCompsByRole: isAllyBanning
                    ? opponentBanFreeWeightedTeamsByRole()
                    : allyBanFreeWeightedTeamsByRole(),
                enemyComps: isAllyBanning
                    ? allyWeightedTeamComps()
                    : opponentWeightedTeamComps(),
                // Standard case: include ally hovers at full weight (do NOT pass hoveredAllyKeys).
                // Reverse case: keep enemy hovers strictly excluded (BUG-075).
                hoveredEnemyKeys: isAllyBanning
                    ? undefined
                    : hoveredOpponentKeys(),
            },
        );

        const minPr = effectiveMinPickratePct();
        const filteredTargetSuggestions = targetSuggestions.filter(
            (s) => minPr <= 0 || (s.pickratePct ?? 0) >= minPr,
        );

        return getBanSuggestions(
            dataset()!,
            filteredTargetSuggestions,
            unavailable,
            roleFilter(),
            {
                dataset30Days: dataset30Days()!,
                openRoleProbabilities,
                hoveredOpposingChampionKeys: isAllyBanning
                    ? hoveredAllyKeys()
                    : undefined,
            },
        );
    });

    return {
        allySuggestions,
        opponentSuggestions,
        explicitLockedRoleSuggestions,
        banSuggestions,
        effectiveMinPickratePct,
    };
}

export const DraftSuggestionsContext =
    createContext<ReturnType<typeof createDraftSuggestionsContext>>();

export function DraftSuggestionsProvider(props: { children: JSXElement }) {
    return (
        <DraftSuggestionsContext.Provider
            value={createDraftSuggestionsContext()}
        >
            {props.children}
        </DraftSuggestionsContext.Provider>
    );
}

export function useDraftSuggestions() {
    const useCtx = useContext(DraftSuggestionsContext);
    if (!useCtx) throw new Error("No DraftSuggestionsContext found");

    return useCtx;
}
