import type { ResolvedRoleBuild, StaticGameData } from "@shakedown/core/src/builds/types";
import type { Role } from "@shakedown/core/src/models/Role";
import type { LiveRunes } from "../api/live-api";
import type { BuildCardRenderInput } from "./buildCardCanvas";
import {
    type BuildSelectionTarget,
    buildSyntheticEquippedRunePage,
    findMatchingRunePageIndex,
    findMatchingSummonerIndex,
} from "./liveBuildMatch";

export function createBuildCardRenderInput(params: {
    champId: string;
    champAlias: string;
    champName: string;
    role: Role | null;
    modeLabel?: string;
    patch: string;
    ddragonVersion: string;
    resolvedBuild: ResolvedRoleBuild;
    staticGameData: StaticGameData | undefined;
    selectedRunePage: BuildSelectionTarget;
    selectedSummoner: BuildSelectionTarget;
    selectedSkillMaxIndex?: number;
    equippedLiveRunes?: LiveRunes | null;
    equippedLiveSpells?: readonly number[] | null;
    fallbackSkillOrder?: readonly string[];
}): BuildCardRenderInput {
    const {
        resolvedBuild,
        staticGameData,
        selectedRunePage,
        selectedSummoner,
        equippedLiveRunes,
        equippedLiveSpells,
    } = params;

    const matchedRuneIdx = equippedLiveRunes
        ? findMatchingRunePageIndex(
              equippedLiveRunes,
              resolvedBuild.snapshot.runePages,
              staticGameData,
          )
        : -1;
    const matchedSumIdx = equippedLiveSpells
        ? findMatchingSummonerIndex(
              equippedLiveSpells,
              resolvedBuild.snapshot.summoners,
          )
        : -1;

    const customRunePage =
        selectedRunePage === "equipped" && equippedLiveRunes
            ? (buildSyntheticEquippedRunePage(
                  equippedLiveRunes,
                  staticGameData,
              ) ?? undefined)
            : undefined;
    const customSummonerSpellIds =
        selectedSummoner === "equipped" && equippedLiveSpells?.length
            ? equippedLiveSpells.map(String)
            : undefined;

    return {
        champId: params.champId,
        champAlias: params.champAlias,
        champName: params.champName,
        role: params.role,
        modeLabel: params.modeLabel,
        patch: params.patch,
        ddragonVersion: params.ddragonVersion,
        resolvedBuild,
        staticGameData,
        selectedRunePageIdx:
            typeof selectedRunePage === "number" ? selectedRunePage : 0,
        selectedSummonerIdx:
            typeof selectedSummoner === "number" ? selectedSummoner : 0,
        selectedSkillMaxIdx: params.selectedSkillMaxIndex ?? 0,
        customRunePage,
        isEquippedRunePage:
            typeof selectedRunePage === "number" &&
            matchedRuneIdx === selectedRunePage,
        customSummonerSpellIds,
        isEquippedSummonerPair:
            typeof selectedSummoner === "number" &&
            matchedSumIdx === selectedSummoner,
        fallbackSkillOrder: params.fallbackSkillOrder,
    };
}
