import {
    batch,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    JSXElement,
    untrack,
    useContext,
} from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { Role } from "@shakedown/core/src/models/Role";
import { Team } from "@shakedown/core/src/models/Team";
import type { DraftHistoryEntry } from "@shakedown/core/src/draft/history";
import type { AppDraftHistoryEntry, StoredHistoryMode } from "../types/Aram";
import {
    findSlotClashTargets,
    shouldResetDraftOnModeChange,
} from "../utils/aramSync";
import {
    type BuildSelectionState,
    applyManualRuneSelection,
    applyManualSkillMaxSelection,
    applyManualSummonerSelection,
    createInitialBuildSelectionState,
    reconcileBuildSelectionIdentity,
    reconcileLiveBuildSelection,
} from "../utils/buildSelection";
import type { BuildSelectionTarget } from "../utils/liveBuildMatch";
import { getHistoryEntryMode } from "../utils/historyMode";
import {
    areOptionalStringArraysEqual,
    areStringArraysEqual,
} from "../utils/lcuSyncGuards";
import { countLockedChampions } from "../utils/loadingRoleSync";
import { useDraftView } from "./DraftViewContext";
import { useDataset } from "./DatasetContext";
import { useDraftFilters } from "./DraftFiltersContext";
import { useGameMode } from "./GameModeContext";

export type TeamPick = {
    championKey: string | undefined;
    role: Role | undefined;
    hovered: boolean;
    lcuRole?: Role;
    roleOverridden?: boolean;
    isBravery?: boolean;
};

export const isSlotLocked = (pick: TeamPick | undefined) =>
    pick !== undefined &&
    (pick.championKey !== undefined || Boolean(pick.isBravery)) &&
    !pick.hovered;

export const getPickedChampionKey = (pick: TeamPick) =>
    pick.hovered ? undefined : pick.championKey;

export const getVisibleChampionKey = (
    pick: TeamPick,
    analyzeHovers: boolean,
    team?: Team,
) => (pick.hovered && (team === "opponent" || !analyzeHovers) ? undefined : pick.championKey);

const emptyPick = (): TeamPick => ({
    championKey: undefined,
    role: undefined,
    hovered: false,
    lcuRole: undefined,
    roleOverridden: false,
    isBravery: false,
});

type TeamPicks = [TeamPick, TeamPick, TeamPick, TeamPick, TeamPick];

export type SelectionType = "pick" | "ban";

export type BuildTargetState = {
    mode: "auto" | "manual";
    championKey: string | undefined;
    lookupChampionKey: string | undefined;
};

type Selection = {
    type: SelectionType;
    team: Team | undefined;
    index: number;
};

const toTeamBans = (championKeys: (string | undefined)[] = []) =>
    Array.from({ length: 5 }, (_, i) => championKeys[i]);

export function createDraftContext() {
    const { dataset, aramDataset, arenaDataset } = useDataset();
    const { setCurrentDraftView, currentDraftView } = useDraftView();
    const { resetDraftFilters } = useDraftFilters();
    const { effectiveMode, isCustomGame, isSrAllRandomMode, pickType } =
        useGameMode();

    const isKnownChampion = (championKey: string) =>
        dataset()?.championData[championKey] !== undefined ||
        aramDataset()?.championData[championKey] !== undefined ||
        arenaDataset()?.championData[championKey] !== undefined;

    const [allyTeam, setAllyTeam] = createStore<TeamPicks>([
        emptyPick(),
        emptyPick(),
        emptyPick(),
        emptyPick(),
        emptyPick(),
    ]);
    const [opponentTeam, setOpponentTeam] = createStore<TeamPicks>([
        emptyPick(),
        emptyPick(),
        emptyPick(),
        emptyPick(),
        emptyPick(),
    ]);

    const [bans, setBans] = createStore<Record<Team, (string | undefined)[]>>({
        ally: toTeamBans(),
        opponent: toTeamBans(),
    });
    const [dismissedClientKeys, setDismissedClientKeys] = createStore<
        Record<Team, (string | undefined)[]>
    >({
        ally: toTeamBans(),
        opponent: toTeamBans(),
    });
    const [arenaBans, setArenaBansRaw] = createSignal<string[]>([]);
    const setArenaBans = (next: string[]) =>
        setArenaBansRaw((prev) =>
            areStringArraysEqual(prev, next) ? prev : next,
        );
    const allBans = createMemo(
        () =>
            new Set([
                ...bans.ally.filter((b): b is string => b !== undefined),
                ...bans.opponent.filter((b): b is string => b !== undefined),
                ...arenaBans(),
            ]),
    );
    // If empty, assume all champions are owned
    const [ownedChampions, setOwnedChampions] = createSignal<Set<string>>(
        new Set(),
    );
    const [draftOriginMode, setDraftOriginMode] =
        createSignal<StoredHistoryMode | null>(null);

    const stampDraftOrigin = (explicit?: StoredHistoryMode) => {
        const mode = explicit ?? effectiveMode();
        if (mode === "sr" || mode === "aram" || mode === "arena") {
            setDraftOriginMode(mode);
        }
    };

    const [arenaAugmentQuery, setArenaAugmentQuery] = createSignal("");
    const [arenaAugmentRarity, setArenaAugmentRarity] = createSignal<
        "all" | "prismatic" | "gold" | "silver"
    >("all");
    const [arenaAugmentSort, setArenaAugmentSort] = createSignal<
        "winrate" | "delta" | "pickrate"
    >("winrate");
    const [arenaPrismaticQuery, setArenaPrismaticQuery] = createSignal("");
    const [arenaManualTeammates, setArenaManualTeammates] = createSignal<
        string[]
    >([]);

    const toggleArenaManualTeammate = (championKey: string) => {
        setArenaManualTeammates((prev) => {
            if (prev.includes(championKey)) {
                return prev.filter((k) => k !== championKey);
            }
            if (prev.length >= 2) {
                return [prev[1]!, championKey];
            }
            return [...prev, championKey];
        });
    };

    const clearArenaManualTeammates = () => setArenaManualTeammates([]);

    const resetArenaFilters = () => {
        setArenaAugmentQuery("");
        setArenaAugmentRarity("all");
        setArenaAugmentSort("winrate");
        setArenaPrismaticQuery("");
    };

    const [buildTarget, setBuildTarget] = createSignal<BuildTargetState>({
        mode: "auto",
        championKey: undefined,
        lookupChampionKey: undefined,
    });
    const [autoSelfChampionKey, setAutoSelfChampionKey] = createSignal<
        string | undefined
    >(undefined);
    const [buildRoleOverrides, setBuildRoleOverrides] = createSignal<
        Record<string, Role>
    >({});
    const [buildSelection, setBuildSelection] =
        createSignal<BuildSelectionState>(createInitialBuildSelectionState());
    const [runesExpandedInGame, setRunesExpandedInGame] = createSignal(false);

    const syncBuildSelectionIdentity = (identityKey: string) => {
        setBuildSelection((prev) =>
            reconcileBuildSelectionIdentity(prev, identityKey),
        );
    };

    const selectBuildRunePage = (target: BuildSelectionTarget) => {
        setBuildSelection((prev) => applyManualRuneSelection(prev, target));
    };

    const selectBuildSummoner = (target: BuildSelectionTarget) => {
        setBuildSelection((prev) => applyManualSummonerSelection(prev, target));
    };

    const selectBuildSkillMax = (index: number) => {
        setBuildSelection((prev) => applyManualSkillMaxSelection(prev, index));
    };

    const syncLiveBuildSelection = (
        params: Parameters<typeof reconcileLiveBuildSelection>[1],
    ) => {
        setBuildSelection((prev) => reconcileLiveBuildSelection(prev, params));
    };

    const resetBuildState = () => {
        setBuildTarget({
            mode: "auto",
            championKey: undefined,
            lookupChampionKey: undefined,
        });
        setAutoSelfChampionKey(undefined);
        setBuildRoleOverrides({});
        setBuildSelection(createInitialBuildSelectionState());
        setRunesExpandedInGame(false);
    };

    const selectBuildAlly = (championKey: string) => {
        setBuildTarget({
            mode: "manual",
            championKey,
            lookupChampionKey: undefined,
        });
    };

    const selectBuildLookup = (championKey: string) => {
        setBuildTarget((prev) => ({
            ...prev,
            lookupChampionKey: championKey,
        }));
    };

    const clearBuildLookup = () => {
        setBuildTarget((prev) => ({
            ...prev,
            lookupChampionKey: undefined,
        }));
    };

    const setBuildRoleOverride = (championKey: string, role: Role) => {
        setBuildRoleOverrides((prev) => ({
            ...prev,
            [championKey]: role,
        }));
    };

    function getNextPick(team: Team) {
        const picks = team === "ally" ? allyTeam : opponentTeam;

        return picks.findIndex(
            (pick) => getPickedChampionKey(pick) === undefined,
        );
    }

    function getNextBan(team: Team) {
        return bans[team].findIndex((ban) => ban === undefined);
    }

    function removeBan(championKey: string) {
        for (const team of ["ally", "opponent"] as const) {
            const index = bans[team].indexOf(championKey);
            if (index !== -1) {
                setBans(team, index, undefined);
            }
        }
    }

    function fixClashes(team: Team, championKey: string, index: number) {
        const currentPickType = pickType();
        const isStrictDraftPick =
            currentPickType === "DRAFT_MODE" ||
            currentPickType === "TOURNAMENT_DRAFT";
        const clashTargets = findSlotClashTargets({
            allyTeam,
            opponentTeam,
            team,
            championKey,
            index,
            allowCrossTeamMirrors:
                !isStrictDraftPick &&
                (effectiveMode() === "aram" ||
                    effectiveMode() === "arena" ||
                    isCustomGame()),
        });
        for (const target of clashTargets) {
            resetChampion(target.team, target.index, { preserveLcuRole: true });
        }
    }

    function fixRoleClashes(team: Team, role: Role, index: number) {
        const teamPicks = team === "ally" ? allyTeam : opponentTeam;
        const setTeam = team === "ally" ? setAllyTeam : setOpponentTeam;

        for (let i = 0; i < teamPicks.length; i++) {
            if (i === index) continue;
            const other = teamPicks[i];
            if (other.role === role) {
                const fallbackRole =
                    other.lcuRole !== undefined && other.lcuRole !== role
                        ? other.lcuRole
                        : undefined;
                setTeam(i, {
                    role: fallbackRole,
                    roleOverridden: false,
                });
            }
        }
    }

    function pickChampion(
        team: "ally" | "opponent",
        index: number,
        championKey: string | undefined,
        role: Role | undefined,
        {
            updateSelection = true,
            resetFilters = true,
            updateView = true,
            preserveLcuRole = false,
        } = {},
    ) {
        batch(() => {
            if (effectiveMode() === "unsupported") return;
            if (championKey && !isKnownChampion(championKey)) {
                return;
            }

            const teamPicks = team === "ally" ? allyTeam : opponentTeam;
            const setTeam = team === "ally" ? setAllyTeam : setOpponentTeam;
            const current = teamPicks[index];
            const isSr = effectiveMode() === "sr";

            if (championKey !== undefined) {
                stampDraftOrigin();
                fixClashes(team, championKey, index);
                removeBan(championKey);
                setDismissedClientKeys(team, index, undefined);
            }
            if (isSr && championKey !== undefined && role !== undefined) {
                fixRoleClashes(team, role, index);
            }

            const nextLcuRole =
                isSr && preserveLcuRole ? current?.lcuRole : undefined;
            const nextRole = !isSr
                ? undefined
                : championKey === undefined
                  ? preserveLcuRole
                      ? current?.lcuRole
                      : undefined
                  : role;

            setTeam(index, {
                championKey,
                role: nextRole,
                hovered: false,
                lcuRole: nextLcuRole,
                roleOverridden: false,
                isBravery: false,
            });

            if (updateSelection) {
                let nextIndex = getNextPick(team);
                if (nextIndex === -1) {
                    const otherTeam = team === "ally" ? "opponent" : "ally";
                    nextIndex = getNextPick(otherTeam);
                    if (nextIndex !== -1) {
                        select(otherTeam, nextIndex);
                    } else {
                        select(undefined, 0);
                    }
                } else {
                    select(team, nextIndex);
                }
            }

            if (
                effectiveMode() === "sr" &&
                !isSrAllRandomMode() &&
                draftFinished() &&
                updateView &&
                currentDraftView().type === "draft"
            ) {
                setCurrentDraftView({
                    type: "analysis",
                });
            }

            if (resetFilters) {
                resetDraftFilters();
            }
        });
    }

    function hoverChampion(
        team: "ally" | "opponent",
        index: number,
        championKey: string | undefined,
        role: Role | undefined,
    ) {
        if (team === "opponent" || effectiveMode() !== "sr") return;

        batch(() => {
            if (championKey && !isKnownChampion(championKey)) {
                return;
            }

            const setTeam = setAllyTeam;

            if (championKey !== undefined) {
                stampDraftOrigin("sr");
                fixClashes(team, championKey, index);
            }
            if (championKey !== undefined && role !== undefined) {
                fixRoleClashes(team, role, index);
            }

            setTeam(index, {
                championKey,
                role,
                hovered: championKey !== undefined,
                roleOverridden: false,
            });
        });
    }

    function syncLcuSlot(
        team: Team,
        index: number,
        {
            championKey,
            hovered,
            lcuRole,
            isBravery = false,
            updateView = true,
            resetManualRole = false,
        }: {
            championKey: string | undefined;
            hovered: boolean;
            lcuRole: Role | undefined;
            isBravery?: boolean;
            updateView?: boolean;
            resetManualRole?: boolean;
        },
    ) {
        batch(() => {
            if (effectiveMode() === "unsupported") return;
            if (!isBravery && championKey && !isKnownChampion(championKey)) {
                return;
            }

            const teamPicks = team === "ally" ? allyTeam : opponentTeam;
            const setTeam = team === "ally" ? setAllyTeam : setOpponentTeam;
            const current = teamPicks[index];
            if (!current) return;

            const isSr = effectiveMode() === "sr";
            const effectiveIsBravery = team === "ally" && Boolean(isBravery);
            const effectiveChampionKey = effectiveIsBravery
                ? undefined
                : team === "opponent" && hovered
                  ? undefined
                  : championKey;
            const isHovered = team === "ally" && hovered;
            const hasSelection =
                effectiveChampionKey !== undefined || effectiveIsBravery;
            const isLocked = hasSelection && !isHovered;
            const nextLcuRoleInput = isSr ? lcuRole : undefined;

            const keepManualRole =
                !resetManualRole &&
                isSr &&
                Boolean(current.roleOverridden && current.role !== undefined) &&
                (nextLcuRoleInput !== undefined ||
                    (effectiveChampionKey !== undefined &&
                        current.championKey === effectiveChampionKey));

            const effectiveRole = !isSr
                ? undefined
                : keepManualRole
                  ? current.role
                  : nextLcuRoleInput !== undefined
                    ? nextLcuRoleInput
                    : effectiveChampionKey !== undefined &&
                        current.championKey === effectiveChampionKey
                      ? current.role
                      : undefined;

            const effectiveOverridden =
                isSr &&
                keepManualRole &&
                effectiveRole !== undefined &&
                (nextLcuRoleInput === undefined ||
                    effectiveRole !== nextLcuRoleInput);

            const nextHovered = hasSelection && isHovered;
            const slotChanged =
                current.championKey !== effectiveChampionKey ||
                current.role !== effectiveRole ||
                Boolean(current.hovered) !== nextHovered ||
                current.lcuRole !== nextLcuRoleInput ||
                Boolean(current.roleOverridden) !== effectiveOverridden ||
                Boolean(current.isBravery) !== effectiveIsBravery;
            if (!slotChanged) {
                return;
            }

            if (hasSelection) {
                stampDraftOrigin();
            }

            if (effectiveChampionKey !== undefined && !isHovered) {
                fixClashes(team, effectiveChampionKey, index);
                removeBan(effectiveChampionKey);
                setDismissedClientKeys(team, index, undefined);
            } else if (effectiveIsBravery && !isHovered) {
                setDismissedClientKeys(team, index, undefined);
            }

            if (
                isSr &&
                effectiveRole !== undefined &&
                (isLocked || nextLcuRoleInput !== current.lcuRole)
            ) {
                fixRoleClashes(team, effectiveRole, index);
            }

            setTeam(index, {
                championKey: effectiveChampionKey,
                role: effectiveRole,
                hovered: nextHovered,
                lcuRole: nextLcuRoleInput,
                roleOverridden: effectiveOverridden,
                isBravery: effectiveIsBravery,
            });

            if (
                effectiveMode() === "sr" &&
                !isSrAllRandomMode() &&
                isLocked &&
                updateView &&
                draftFinished() &&
                currentDraftView().type === "draft"
            ) {
                setCurrentDraftView({
                    type: "analysis",
                });
            }
        });
    }

    const resetChampion = (
        team: "ally" | "opponent",
        index: number,
        { preserveLcuRole = false } = {},
    ) => {
        pickChampion(team, index, undefined, undefined, {
            updateSelection: false,
            resetFilters: false,
            preserveLcuRole,
        });
    };

    const clearSlot = (
        team: Team,
        index: number,
        { selectSlot = false }: { selectSlot?: boolean } = {},
    ) => {
        batch(() => {
            const current = (team === "ally" ? allyTeam : opponentTeam)[index];
            if (current?.championKey !== undefined) {
                setDismissedClientKeys(
                    team,
                    index,
                    `${current.championKey}:${current.hovered ? "h" : "l"}`,
                );
            }
            resetChampion(team, index, {
                preserveLcuRole: current?.lcuRole !== undefined,
            });
            if (selectSlot) {
                select(team, index, { resetFilters: false });
            }
        });
    };

    const setSlotRole = (team: Team, index: number, role: Role | undefined) => {
        if (
            effectiveMode() !== "sr" ||
            draftOriginMode() === "aram" ||
            draftOriginMode() === "arena"
        ) {
            return;
        }
        batch(() => {
            const teamPicks = team === "ally" ? allyTeam : opponentTeam;
            const setTeam = team === "ally" ? setAllyTeam : setOpponentTeam;
            const current = teamPicks[index];
            if (!current?.championKey) return;

            if (role === undefined) {
                const revertedRole = current.lcuRole;
                if (revertedRole !== undefined) {
                    fixRoleClashes(team, revertedRole, index);
                }
                setTeam(index, {
                    role: revertedRole,
                    roleOverridden: false,
                });
                return;
            }

            fixRoleClashes(team, role, index);
            setTeam(index, {
                role,
                roleOverridden:
                    current.lcuRole === undefined || role !== current.lcuRole,
            });
        });
    };

    function selectNextPick(
        team: Team = "ally",
        {
            resetFilters = true,
            updateView = true,
        }: { resetFilters?: boolean; updateView?: boolean } = {},
    ) {
        const otherTeam: Team = team === "ally" ? "opponent" : "ally";
        for (const t of [team, otherTeam]) {
            if (getNextPick(t) !== -1)
                return select(t, undefined, { resetFilters, updateView });
        }
        select(undefined, 0, { resetFilters, updateView });
    }

    function selectNextEmptySlot(team: Team) {
        const otherTeam: Team = team === "ally" ? "opponent" : "ally";
        for (const t of [team, otherTeam]) {
            if (getNextBan(t) !== -1)
                return select(t, undefined, { type: "ban" });
        }
        selectNextPick();
    }

    function banChampion(team: Team, index: number, championKey: string) {
        batch(() => {
            removeBan(championKey);
            setBans(team, index, championKey);
            selectNextEmptySlot(team);
        });
    }

    /** Bans a champion in the team's next empty ban slot, without changing the selection. */
    function addBan(team: Team, championKey: string) {
        batch(() => {
            removeBan(championKey);
            const index = getNextBan(team);
            if (index === -1) return;
            setBans(team, index, championKey);
        });
    }

    const resetBan = (team: Team, index: number) =>
        setBans(team, index, undefined);

    const setTeamBans = (team: Team, championKeys: (string | undefined)[]) => {
        const next = toTeamBans(championKeys);
        if (areOptionalStringArraysEqual(bans[team], next)) {
            return;
        }
        setBans(team, reconcile(next));
    };

    const resetTeam = (team: "ally" | "opponent") => {
        batch(() => {
            for (let i = 0; i < 5; i++) {
                resetChampion(team, i);
            }
            setDismissedClientKeys(team, reconcile(toTeamBans()));
            setBans(team, toTeamBans());

            select(team, 0);
        });
    };

    const clearDraftState = ({
        preserveView = false,
    }: { preserveView?: boolean } = {}) => {
        batch(() => {
            setAllyTeam(
                reconcile([
                    emptyPick(),
                    emptyPick(),
                    emptyPick(),
                    emptyPick(),
                    emptyPick(),
                ]),
            );
            setOpponentTeam(
                reconcile([
                    emptyPick(),
                    emptyPick(),
                    emptyPick(),
                    emptyPick(),
                    emptyPick(),
                ]),
            );
            setDismissedClientKeys("ally", reconcile(toTeamBans()));
            setDismissedClientKeys("opponent", reconcile(toTeamBans()));
            setBans("ally", reconcile(toTeamBans()));
            setBans("opponent", reconcile(toTeamBans()));
            setArenaBans([]);
            resetDraftFilters();
            resetBuildState();
            resetArenaFilters();
            setArenaManualTeammates([]);
            setDraftOriginMode(null);
            setSelection({ type: "pick", team: "ally", index: 0 });
            if (!preserveView) {
                setCurrentDraftView({ type: "draft" });
            }
        });
    };

    const resetAll = () => {
        clearDraftState({ preserveView: false });
    };

    createEffect(() => {
        const mode = effectiveMode();
        const origin = untrack(draftOriginMode);
        if (shouldResetDraftOnModeChange(mode, origin)) {
            clearDraftState({ preserveView: true });
        }
    });

    const applyTeamRolesAtomic = (
        team: Team,
        roles: readonly (Role | undefined)[],
    ) => {
        if (
            effectiveMode() !== "sr" ||
            draftOriginMode() === "aram" ||
            draftOriginMode() === "arena"
        ) {
            return;
        }
        const teamPicks = team === "ally" ? allyTeam : opponentTeam;
        const setTeam = team === "ally" ? setAllyTeam : setOpponentTeam;
        let changed = false;
        const nextPicks = Array.from({ length: 5 }, (_, i) => {
            const current = teamPicks[i] ?? emptyPick();
            const nextRole = roles[i];
            if (!current.championKey || current.hovered) {
                return { ...current };
            }
            if (current.role !== nextRole) {
                changed = true;
            }
            return {
                ...current,
                role: nextRole,
            };
        }) as TeamPicks;
        if (!changed) return;
        setTeam(reconcile(nextPicks));
    };

    const hydrateLiveTeams = (
        allySlots: { championKey: string; role: Role | undefined }[],
        opponentSlots: { championKey: string; role: Role | undefined }[],
        {
            clearBans = true,
            originMode,
        }: { clearBans?: boolean; originMode?: StoredHistoryMode } = {},
    ) => {
        const mode = effectiveMode();
        if (mode === "unsupported") return;
        const resolvedOrigin =
            originMode ??
            (mode === "aram" ? "aram" : mode === "arena" ? "arena" : "sr");
        const allowRoles = resolvedOrigin === "sr";

        // Loss-protection during active SR games: never replace occupied locked slots
        // with a shorter/partial snapshot (prevents clearing Support/ADC slots).
        if (resolvedOrigin === "sr") {
            const currentAllyCount = countLockedChampions(allyTeam);
            const currentOpponentCount = countLockedChampions(opponentTeam);
            if (
                (currentAllyCount > 0 && allySlots.length < currentAllyCount) ||
                (currentOpponentCount > 0 &&
                    opponentSlots.length < currentOpponentCount)
            ) {
                return;
            }
        }

        const toPicks = (
            slots: { championKey: string; role: Role | undefined }[],
        ): TeamPicks =>
            Array.from({ length: 5 }, (_, i) => {
                const slot = slots[i];
                if (!slot) return emptyPick();
                const slotRole = allowRoles ? slot.role : undefined;
                return {
                    championKey: slot.championKey,
                    role: slotRole,
                    hovered: false,
                    lcuRole: slotRole,
                    roleOverridden: false,
                };
            }) as TeamPicks;

        const nextAllyPicks = toPicks(allySlots);
        const nextOpponentPicks = toPicks(opponentSlots);
        const isSameTeamPicks = (
            prev: readonly TeamPick[],
            next: readonly TeamPick[],
        ) =>
            next.every((slot, i) => {
                const p = prev[i];
                return (
                    p?.championKey === slot.championKey &&
                    p?.role === slot.role &&
                    Boolean(p?.hovered) === Boolean(slot.hovered) &&
                    p?.lcuRole === slot.lcuRole &&
                    Boolean(p?.roleOverridden) === Boolean(slot.roleOverridden)
                );
            });
        const allyChanged = !isSameTeamPicks(allyTeam, nextAllyPicks);
        const opponentChanged = !isSameTeamPicks(
            opponentTeam,
            nextOpponentPicks,
        );
        if (!allyChanged && !opponentChanged && !clearBans) {
            return;
        }
        if (!allyChanged && !opponentChanged) {
            const hasAnyBan =
                bans.ally.some((b) => b !== undefined) ||
                bans.opponent.some((b) => b !== undefined);
            if (!hasAnyBan) {
                return;
            }
        }

        const allyKeySet = new Set(allySlots.map((s) => s.championKey));

        batch(() => {
            const currentTarget = untrack(buildTarget);
            const nextAutoSelf = untrack(autoSelfChampionKey);
            if (
                currentTarget.lookupChampionKey &&
                !allyKeySet.has(currentTarget.lookupChampionKey)
            ) {
                setBuildTarget((prev) => ({
                    ...prev,
                    lookupChampionKey: undefined,
                }));
            }
            if (
                currentTarget.mode === "manual" &&
                currentTarget.championKey &&
                !allyKeySet.has(currentTarget.championKey)
            ) {
                setBuildTarget({
                    mode: "auto",
                    championKey: undefined,
                    lookupChampionKey: undefined,
                });
            }
            if (nextAutoSelf && !allyKeySet.has(nextAutoSelf)) {
                setAutoSelfChampionKey(undefined);
            }
            setBuildRoleOverrides((prev) => {
                const kept: Record<string, Role> = {};
                let changed = false;
                for (const [k, v] of Object.entries(prev)) {
                    if (allyKeySet.has(k)) {
                        kept[k] = v;
                    } else {
                        changed = true;
                    }
                }
                return changed ? kept : prev;
            });
            stampDraftOrigin(resolvedOrigin);
            if (allyChanged) {
                setAllyTeam(reconcile(nextAllyPicks));
            }
            if (opponentChanged) {
                setOpponentTeam(reconcile(nextOpponentPicks));
            }
            setDismissedClientKeys("ally", reconcile(toTeamBans()));
            setDismissedClientKeys("opponent", reconcile(toTeamBans()));
            if (clearBans) {
                setBans("ally", reconcile(toTeamBans()));
                setBans("opponent", reconcile(toTeamBans()));
            }
        });
    };

    const loadDraftFromHistory = (
        entry: DraftHistoryEntry | AppDraftHistoryEntry,
    ) => {
        if (getHistoryEntryMode(entry) !== "sr") return;
        const toTeamPicks = (
            slots: DraftHistoryEntry["allyTeam"],
        ): TeamPicks => [
            ...Array.from({ length: 5 }, (_, i) => {
                const slot = slots[i];
                if (!slot) return emptyPick();
                return {
                    championKey: slot.championKey,
                    role: slot.role,
                    hovered: false,
                    lcuRole: undefined,
                    roleOverridden: false,
                };
            }),
        ] as TeamPicks;

        batch(() => {
            resetBuildState();
            stampDraftOrigin("sr");
            setAllyTeam(reconcile(toTeamPicks(entry.allyTeam)));
            setOpponentTeam(reconcile(toTeamPicks(entry.opponentTeam)));
            setDismissedClientKeys("ally", reconcile(toTeamBans()));
            setDismissedClientKeys("opponent", reconcile(toTeamBans()));
            setBans(
                "ally",
                reconcile(toTeamBans(entry.allyBans.map((b) => b ?? undefined))),
            );
            setBans(
                "opponent",
                reconcile(
                    toTeamBans(entry.opponentBans.map((b) => b ?? undefined)),
                ),
            );
            resetDraftFilters();
            setSelection({ type: "pick", team: "ally", index: 0 });
            setCurrentDraftView({ type: "analysis" });
        });
    };

    const [selection, setSelection] = createStore<Selection>({
        type: "pick",
        team: "ally",
        index: 0,
    });

    const select = (
        team: Team | undefined,
        index?: number,
        {
            type = "pick",
            resetFilters = true,
            updateView = true,
        }: {
            type?: SelectionType;
            resetFilters?: boolean;
            updateView?: boolean;
        } = {},
    ) => {
        // Filled pick slots can be selected to replace their champion.
        if (
            type === "ban" &&
            team !== undefined &&
            index !== undefined &&
            bans[team][index] !== undefined
        ) {
            return;
        }

        if (index === undefined && team !== undefined) {
            index = type === "ban" ? getNextBan(team) : getNextPick(team);
        }

        setSelection({ type, team, index: index ?? 0 });
        if (resetFilters) {
            resetDraftFilters();
        }

        if (updateView) {
            setCurrentDraftView({
                type: "draft",
            });
        }
    };

    /** Champion in the selected pick slot, which a new pick would replace. */
    const selectedChampionKey = () => {
        if (selection.type !== "pick" || !selection.team) return undefined;
        const picks = selection.team === "ally" ? allyTeam : opponentTeam;
        return picks[selection.index]?.championKey;
    };

    const draftFinished = () =>
        [...allyTeam, ...opponentTeam].every(
            (s) => getPickedChampionKey(s) !== undefined,
        );

    return {
        allyTeam,
        opponentTeam,
        bans,
        arenaBans,
        setArenaBans,
        allBans,
        banChampion,
        addBan,
        getNextPick,
        getNextBan,
        resetBan,
        setTeamBans,
        ownedChampions,
        setOwnedChampions,
        pickChampion,
        hoverChampion,
        syncLcuSlot,
        resetChampion,
        clearSlot,
        setSlotRole,
        applyTeamRolesAtomic,
        dismissedClientKeys,
        setDismissedClientKeys,
        resetTeam,
        resetAll,
        clearDraftState,
        draftOriginMode,
        hydrateLiveTeams,
        loadDraftFromHistory,
        selection,
        selectedChampionKey,
        select,
        selectNextPick,
        draftFinished,
        buildTarget,
        resetBuildState,
        selectBuildAlly,
        selectBuildLookup,
        clearBuildLookup,
        autoSelfChampionKey,
        setAutoSelfChampionKey,
        buildRoleOverrides,
        setBuildRoleOverride,
        buildSelection,
        syncBuildSelectionIdentity,
        selectBuildRunePage,
        selectBuildSummoner,
        selectBuildSkillMax,
        syncLiveBuildSelection,
        runesExpandedInGame,
        setRunesExpandedInGame,
        arenaAugmentQuery,
        setArenaAugmentQuery,
        arenaAugmentRarity,
        setArenaAugmentRarity,
        arenaAugmentSort,
        setArenaAugmentSort,
        arenaPrismaticQuery,
        setArenaPrismaticQuery,
        arenaManualTeammates,
        setArenaManualTeammates,
        toggleArenaManualTeammate,
        clearArenaManualTeammates,
        resetArenaFilters,
    };
}

const DraftContext = createContext<ReturnType<typeof createDraftContext>>();

export function DraftProvider(props: { children: JSXElement }) {
    const ctx = createDraftContext();

    return (
        <DraftContext.Provider value={ctx}>
            {props.children}
        </DraftContext.Provider>
    );
}

export const useDraft = () => {
    const useCtx = useContext(DraftContext);
    if (!useCtx) throw new Error("No DraftContext found");

    return useCtx;
};
