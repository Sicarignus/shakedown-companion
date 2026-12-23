import type {
    RunePageEntry,
    StaticGameData,
    SummonerPairEntry,
} from "@shakedown/core/src/builds/types";
import type { Role } from "@shakedown/core/src/models/Role";
import type { LiveRunes } from "../api/live-api";
import type { AppGameMode } from "../types/Aram";
import {
    type BuildSelectionTarget,
    findMatchingRunePageIndex,
    findMatchingSummonerIndex,
    hasActionableLiveRuneIdentity,
} from "./liveBuildMatch";

export type BuildSelectionState = {
    identityKey: string;
    selectedRunePage: BuildSelectionTarget;
    selectedSummoner: BuildSelectionTarget;
    selectedSkillMaxIndex: number;
    manualRuneSelected: boolean;
    manualSummonerSelected: boolean;
    liveRuneAppliedKey: string | null;
    liveSpellAppliedKey: string | null;
};

export function buildSelectionIdentityKey(
    mode: AppGameMode,
    championKey: string | undefined,
    role: Role | null | undefined,
): string {
    return `${mode}:${championKey ?? "none"}:${role ?? "none"}`;
}

export function createInitialBuildSelectionState(
    identityKey = "sr:none:none",
): BuildSelectionState {
    return {
        identityKey,
        selectedRunePage: 0,
        selectedSummoner: 0,
        selectedSkillMaxIndex: 0,
        manualRuneSelected: false,
        manualSummonerSelected: false,
        liveRuneAppliedKey: null,
        liveSpellAppliedKey: null,
    };
}

export function reconcileBuildSelectionIdentity(
    state: BuildSelectionState,
    nextIdentityKey: string,
): BuildSelectionState {
    if (state.identityKey === nextIdentityKey) {
        return state;
    }
    return createInitialBuildSelectionState(nextIdentityKey);
}

export function applyManualRuneSelection(
    state: BuildSelectionState,
    target: BuildSelectionTarget,
): BuildSelectionState {
    if (state.selectedRunePage === target && state.manualRuneSelected) {
        return state;
    }
    return {
        ...state,
        selectedRunePage: target,
        manualRuneSelected: true,
    };
}

export function applyManualSummonerSelection(
    state: BuildSelectionState,
    target: BuildSelectionTarget,
): BuildSelectionState {
    if (state.selectedSummoner === target && state.manualSummonerSelected) {
        return state;
    }
    return {
        ...state,
        selectedSummoner: target,
        manualSummonerSelected: true,
    };
}

export function applyManualSkillMaxSelection(
    state: BuildSelectionState,
    index: number,
): BuildSelectionState {
    const safeIndex = Math.max(0, Math.floor(index));
    if (state.selectedSkillMaxIndex === safeIndex) {
        return state;
    }
    return {
        ...state,
        selectedSkillMaxIndex: safeIndex,
    };
}

export function reconcileLiveBuildSelection(
    state: BuildSelectionState,
    params: {
        identityKey: string;
        isViewingLocalPlayerInGame: boolean;
        preserveEquippedSelection?: boolean;
        liveRunes: LiveRunes | null | undefined;
        runePages: readonly RunePageEntry[];
        liveSpells: readonly number[] | null | undefined;
        summoners: readonly SummonerPairEntry[];
        staticGameData: StaticGameData | undefined;
    },
): BuildSelectionState {
    const base = reconcileBuildSelectionIdentity(state, params.identityKey);

    let nextRunePage = base.selectedRunePage;
    let nextSummoner = base.selectedSummoner;
    let nextManualRune = base.manualRuneSelected;
    let nextManualSummoner = base.manualSummonerSelected;
    let nextLiveRuneKey = base.liveRuneAppliedKey;
    let nextLiveSpellKey = base.liveSpellAppliedKey;

    if (!params.isViewingLocalPlayerInGame) {
        if (!params.preserveEquippedSelection) {
            nextLiveRuneKey = null;
            nextLiveSpellKey = null;
            if (nextRunePage === "equipped") {
                nextRunePage = 0;
                nextManualRune = false;
            }
            if (nextSummoner === "equipped") {
                nextSummoner = 0;
                nextManualSummoner = false;
            }
        }
    } else {
        if (
            !nextManualRune &&
            nextLiveRuneKey !== params.identityKey &&
            hasActionableLiveRuneIdentity(params.liveRunes) &&
            params.staticGameData
        ) {
            const matchIdx = findMatchingRunePageIndex(
                params.liveRunes,
                params.runePages,
                params.staticGameData,
            );
            nextRunePage = matchIdx >= 0 ? matchIdx : "equipped";
            nextLiveRuneKey = params.identityKey;
        }

        if (
            !nextManualSummoner &&
            nextLiveSpellKey !== params.identityKey &&
            params.liveSpells &&
            params.liveSpells.length > 0
        ) {
            const matchIdx = findMatchingSummonerIndex(
                params.liveSpells,
                params.summoners,
            );
            nextSummoner = matchIdx >= 0 ? matchIdx : "equipped";
            nextLiveSpellKey = params.identityKey;
        }
    }

    if (
        base === state &&
        nextRunePage === state.selectedRunePage &&
        nextSummoner === state.selectedSummoner &&
        nextManualRune === state.manualRuneSelected &&
        nextManualSummoner === state.manualSummonerSelected &&
        nextLiveRuneKey === state.liveRuneAppliedKey &&
        nextLiveSpellKey === state.liveSpellAppliedKey
    ) {
        return state;
    }

    return {
        identityKey: base.identityKey,
        selectedRunePage: nextRunePage,
        selectedSummoner: nextSummoner,
        selectedSkillMaxIndex: base.selectedSkillMaxIndex,
        manualRuneSelected: nextManualRune,
        manualSummonerSelected: nextManualSummoner,
        liveRuneAppliedKey: nextLiveRuneKey,
        liveSpellAppliedKey: nextLiveSpellKey,
    };
}
