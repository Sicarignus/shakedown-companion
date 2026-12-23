import {
    Accessor,
    For,
    Show,
    createEffect,
    createMemo,
    createSignal,
    onCleanup,
    onMount,
} from "solid-js";
import { Icon } from "solid-heroicons";
import { magnifyingGlass, xMark } from "solid-heroicons/solid-mini";
import {
    LOW_SAMPLE_PATCH_GAMES_THRESHOLD,
    resolveRoleBuild,
} from "@shakedown/core/src/builds";
import type { ItemBuildsDataset } from "@shakedown/core/src/builds/types";
import { mapRiotPositionToRole } from "@shakedown/core/src/draft/history";
import { ROLES, Role, SHORT_ROLE_LABELS } from "@shakedown/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useDraftView } from "../../../contexts/DraftViewContext";
import { useGameMode } from "../../../contexts/GameModeContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { useLolClient } from "../../../contexts/LolClientContext";
import { tooltip } from "../../../directives/tooltip";
import { useMedia } from "../../../hooks/useMedia";
import {
    listSortedAramChampions,
    resolveAramBuild,
} from "../../../utils/aramBench";
import { copyBuildCardPng, saveBuildCardPng } from "../../../utils/buildCardCanvas";
import { createBuildCardRenderInput } from "../../../utils/buildCardInput";
import { buildSelectionIdentityKey } from "../../../utils/buildSelection";
import {
    areLiveRunesEqual,
    areNumberArraysEqual,
    resolveSnapshotInventoryIds,
} from "../../../utils/liveBuildMatch";
import { resolveDatasetChampionKey } from "../../../utils/loadingRoleSync";
import { matchesActiveRiotId } from "../../../utils/matchPhase";
import { championMatchesSearch } from "../../../utils/search";
import { cn } from "../../../utils/style";
import { CopyPngButton, SavePngButton } from "../../common/PngActionButtons";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { ChampionBuildsView } from "./ChampionBuildsView";
import { MatchBriefCard } from "./MatchBriefCard";
// eslint-disable-next-line
tooltip;

type AllyBuildPick = {
    slotIndex: number;
    champId: string;
    alias: string;
    displayName: string;
    role: Role | null;
    hovered: boolean;
    isSelf: boolean;
};

function resolveAvailableBuildRoles(
    builds: ItemBuildsDataset["builds"],
    champId: string,
) {
    const champRoles = builds[champId];
    if (!champRoles) return [] as Role[];
    return ROLES.filter((r) => Boolean(champRoles[String(r)]));
}

function formatCompactGames(games: number) {
    if (games >= 1000) {
        return `${(games / 1000).toFixed(1)}k`;
    }
    return String(Math.max(0, Math.round(games)));
}

type BuildsViewProps = {
    showTeamsInGame?: Accessor<boolean>;
    onToggleShowTeams?: () => void;
};

export function BuildsView(props: BuildsViewProps) {
    const {
        dataset,
        staticGameData,
        itemBuilds,
        isItemBuildsLoading,
        isStaticGameDataError,
        retrySrBuilds,
        retryStaticGameData,
        aramDataset,
        aramDataset30Days,
        aramItemBuilds,
        isAramLoading,
        retryAramDatasets,
    } = useDataset();
    const { effectiveMode } = useGameMode();
    const { isDesktop } = useMedia();
    const isAramMode = () => effectiveMode() === "aram";
    const {
        allyTeam,
        opponentTeam,
        buildTarget,
        selectBuildAlly,
        selectBuildLookup,
        clearBuildLookup,
        autoSelfChampionKey,
        setAutoSelfChampionKey,
        buildRoleOverrides,
        setBuildRoleOverride,
        setInspectedBuildTarget,
        buildSelection,
        selectBuildRunePage,
        selectBuildSummoner,
        selectBuildSkillMax,
        syncLiveBuildSelection,
        runesExpandedInGame,
        setRunesExpandedInGame,
    } = useDraft();
    const { localPlayerSlotIndex, gameflowPhase } = useLolClient();
    const {
        snapshot,
        phase,
        activePlayerRunes,
        activePlayerSummonerSpellIds,
    } = useLiveGame();
    const draftView = useDraftView();

    const isShowingTeamsInGame = () =>
        props.showTeamsInGame
            ? props.showTeamsInGame()
            : draftView.showTeamsInGame();
    const handleToggleShowTeams = () => {
        if (props.onToggleShowTeams) {
            props.onToggleShowTeams();
        } else {
            draftView.toggleShowTeamsInGame();
        }
    };

    const [searchQuery, setSearchQuery] = createSignal("");
    const [searchOpen, setSearchOpen] = createSignal(false);
    const [pngBusy, setPngBusy] = createSignal(false);
    const selectedRunePage = () => buildSelection().selectedRunePage;
    const selectedSummoner = () => buildSelection().selectedSummoner;
    const selectedSkillMaxIndex = () => buildSelection().selectedSkillMaxIndex;
    let emptySearchInputEl: HTMLInputElement | undefined;

    const lookupChampId = () => buildTarget().lookupChampionKey ?? null;

    const localSlotIndex = localPlayerSlotIndex;

    const activeChampMap = () =>
        isAramMode()
            ? (aramDataset()?.championData ??
              aramDataset30Days()?.championData ??
              dataset()?.championData)
            : dataset()?.championData;

    // Returns primitive string|undefined so live polls for the same champion do not re-trigger downstream effects.
    const selfChampKeyFromSnapshot = createMemo(() => {
        const snap = snapshot();
        const champData = activeChampMap();
        if (snap.phase === "not_in_game" || !champData) return undefined;
        const selfPlayer = snap.players.find((p) =>
            matchesActiveRiotId(p, snap.activePlayerRiotId),
        );
        return selfPlayer
            ? resolveDatasetChampionKey(selfPlayer, champData)
            : undefined;
    });

    createEffect(() => {
        const selfKey = selfChampKeyFromSnapshot();
        if (selfKey && autoSelfChampionKey() !== selfKey) {
            setAutoSelfChampionKey(selfKey);
        }
    });

    const ddragonVersion = () =>
        staticGameData()?.ddragonVersion ??
        (isAramMode()
            ? (aramItemBuilds()?.ddragonVersion ?? aramDataset()?.version)
            : itemBuilds()?.ddragonVersion) ??
        dataset()?.version ??
        "";

    // Separate stable live position map (keyed by role/champ only, unaffected by kills/items/gameTime ticks).
    const liveRoleByChampKey = createMemo(
        () => {
            const snap = snapshot();
            const champData = activeChampMap();
            const map = new Map<string, Role>();
            if (isAramMode() || snap.phase === "not_in_game" || !champData) {
                return map;
            }
            for (const p of snap.players) {
                if (snap.activePlayerTeam && p.team !== snap.activePlayerTeam) {
                    continue;
                }
                const key = resolveDatasetChampionKey(p, champData);
                const role = mapRiotPositionToRole(p.position);
                if (key && role !== undefined) {
                    map.set(key, role);
                }
            }
            return map;
        },
        undefined,
        {
            equals: (prev, next) => {
                if (prev.size !== next.size) return false;
                for (const [k, v] of prev.entries()) {
                    if (next.get(k) !== v) return false;
                }
                return true;
            },
        },
    );

    const allyPicks = createMemo<AllyBuildPick[]>(() => {
        const champData = activeChampMap();
        const staticData = staticGameData();
        if (!champData) return [];

        const localIdx = localSlotIndex();
        const snapSelfChamp = selfChampKeyFromSnapshot();
        const liveRoles = liveRoleByChampKey();
        const isLive = phase() !== "not_in_game" && liveRoles.size > 0;

        const picks: AllyBuildPick[] = [];
        for (let i = 0; i < allyTeam.length; i++) {
            const pick = allyTeam[i];
            if (!pick?.championKey) continue;
            const champ = champData[pick.championKey];
            if (!champ) continue;
            const staticChamp = staticData?.champions[pick.championKey];

            picks.push({
                slotIndex: i,
                champId: pick.championKey,
                alias: staticChamp?.alias ?? champ.id,
                displayName: champ.name,
                role: isAramMode()
                    ? null
                    : (pick.role ??
                      pick.lcuRole ??
                      liveRoles.get(pick.championKey) ??
                      null),
                hovered: pick.hovered,
                isSelf:
                    localIdx === i ||
                    (snapSelfChamp !== undefined &&
                        snapSelfChamp === pick.championKey) ||
                    (localIdx === -1 &&
                        snapSelfChamp === undefined &&
                        autoSelfChampionKey() !== undefined &&
                        autoSelfChampionKey() === pick.championKey),
            });
        }

        if (isLive && !isAramMode()) {
            picks.sort((a, b) => (a.role ?? 99) - (b.role ?? 99));
        }

        return picks;
    },
    [],
    {
        equals: (prev, next) => {
            if (prev.length !== next.length) return false;
            for (let i = 0; i < prev.length; i++) {
                const a = prev[i]!;
                const b = next[i]!;
                if (
                    a.slotIndex !== b.slotIndex ||
                    a.champId !== b.champId ||
                    a.alias !== b.alias ||
                    a.displayName !== b.displayName ||
                    a.role !== b.role ||
                    a.hovered !== b.hovered ||
                    a.isSelf !== b.isSelf
                ) {
                    return false;
                }
            }
            return true;
        },
    });

    const showMatchBrief = createMemo(() => {
        const snap = snapshot();
        if (
            snap.phase !== "not_in_game" &&
            snap.players.some(
                (p) =>
                    !snap.activePlayerTeam || p.team !== snap.activePlayerTeam,
            )
        ) {
            return true;
        }
        return opponentTeam.some((p) => p.championKey && !p.hovered);
    });

    const activeAllyPick = createMemo(() => {
        const list = allyPicks();
        if (list.length === 0) return undefined;
        const target = buildTarget();
        if (target.mode === "manual" && target.championKey) {
            const matched = list.find((p) => p.champId === target.championKey);
            if (matched) return matched;
        }
        return list.find((p) => p.isSelf) ?? list[0];
    },
    undefined,
    {
        equals: (prev, next) => {
            if (prev === next) return true;
            if (!prev || !next) return false;
            return (
                prev.slotIndex === next.slotIndex &&
                prev.champId === next.champId &&
                prev.role === next.role &&
                prev.hovered === next.hovered &&
                prev.isSelf === next.isSelf
            );
        },
    });

    const allChampionsSorted = createMemo(() => {
        const staticData = staticGameData();
        if (isAramMode()) {
            const aramSorted = listSortedAramChampions(
                aramDataset(),
                aramDataset30Days(),
            );
            if (aramSorted.length > 0) {
                return aramSorted.map((champ) => ({
                    champId: champ.championKey,
                    alias: staticData?.champions[champ.championKey]?.alias ?? champ.id,
                    displayName: champ.name,
                    winrate: champ.winrate as number | undefined,
                }));
            }
        }

        const champData = activeChampMap();
        if (!champData) return [];
        return Object.values(champData)
            .map((champ) => ({
                champId: champ.key,
                alias: staticData?.champions[champ.key]?.alias ?? champ.id,
                displayName: champ.name,
                winrate: undefined as number | undefined,
            }))
            .sort((a, b) => a.displayName.localeCompare(b.displayName));
    });

    const filteredLookupChampions = createMemo(() => {
        const raw = searchQuery().trim();
        const all = allChampionsSorted();
        if (!raw) return all;
        const champData = activeChampMap();
        const normQuery = raw.replaceAll(/[^a-zA-Z0-9]/g, "").toLowerCase();
        return all.filter((c) => {
            const matchedChamp = champData?.[c.champId];
            if (matchedChamp && championMatchesSearch(matchedChamp, raw)) {
                return true;
            }
            if (!normQuery) return true;
            const normAlias = c.alias
                .replaceAll(/[^a-zA-Z0-9]/g, "")
                .toLowerCase();
            const normName = c.displayName
                .replaceAll(/[^a-zA-Z0-9]/g, "")
                .toLowerCase();
            return (
                normName.includes(normQuery) || normAlias.includes(normQuery)
            );
        });
    });

    // Pure identity target: NEVER depends on live inventoryIds or polling ticks.
    const displayedTarget = createMemo(() => {
        const lookupId = lookupChampId();
        const champData = activeChampMap();
        const staticData = staticGameData();
        if (lookupId && champData?.[lookupId]) {
            const champ = champData[lookupId]!;
            const staticChamp = staticData?.champions[lookupId];
            return {
                champId: lookupId,
                alias: staticChamp?.alias ?? champ.id,
                displayName: champ.name,
                defaultRole: null as Role | null,
                isSelf: false,
                isExternalLookup: true,
            };
        }

        const ally = activeAllyPick();
        if (ally) {
            return {
                champId: ally.champId,
                alias: ally.alias,
                displayName: ally.displayName,
                defaultRole: ally.role,
                isSelf: ally.isSelf,
                isExternalLookup: false,
            };
        }

        return undefined;
    },
    undefined,
    {
        equals: (prev, next) => {
            if (prev === next) return true;
            if (!prev || !next) return false;
            return (
                prev.champId === next.champId &&
                prev.alias === next.alias &&
                prev.displayName === next.displayName &&
                prev.defaultRole === next.defaultRole &&
                prev.isSelf === next.isSelf &&
                prev.isExternalLookup === next.isExternalLookup
            );
        },
    });

    const activeChampId = createMemo(() => displayedTarget()?.champId);

    const activeInventoryIds = createMemo<number[]>(
        () =>
            resolveSnapshotInventoryIds({
                champId: activeChampId(),
                isSelf: Boolean(displayedTarget()?.isSelf),
                snap: snapshot(),
                championData: activeChampMap(),
            }),
        [],
        { equals: areNumberArraysEqual },
    );

    onMount(() => {
        if (!activeChampId()) {
            queueMicrotask(() => emptySearchInputEl?.focus());
        }
    });

    const requestedRole = createMemo<Role | null>(() => {
        if (isAramMode()) return null;
        const champId = activeChampId();
        if (!champId) return null;
        return (
            buildRoleOverrides()[champId] ??
            displayedTarget()?.defaultRole ??
            null
        );
    });

    const resolvedBuild = createMemo(() => {
        const champId = activeChampId();
        if (!champId) return null;

        if (isAramMode()) {
            return resolveAramBuild(aramItemBuilds()?.builds, champId, {
                use30DayStabilize: true,
            });
        }

        const builds = itemBuilds()?.builds;
        if (!builds) return null;
        return resolveRoleBuild(builds, champId, requestedRole(), {
            use30DayStabilize: true,
        });
    },
    null,
    {
        equals: (prev, next) =>
            prev === next ||
            (Boolean(prev) &&
                Boolean(next) &&
                prev!.role === next!.role &&
                prev!.used30DayData === next!.used30DayData &&
                prev!.source === next!.source &&
                prev!.snapshot === next!.snapshot),
    });

    const availableRoles = createMemo(() => {
        if (isAramMode()) return [] as Role[];
        const champId = activeChampId();
        const builds = itemBuilds()?.builds;
        if (!champId || !builds) return [] as Role[];
        return resolveAvailableBuildRoles(builds, champId);
    });

    const displayedRole = createMemo<Role | null>(() => {
        if (isAramMode()) return null;
        const res = resolvedBuild();
        if (res) {
            const parsed = Number(res.role) as Role;
            if (ROLES.includes(parsed)) return parsed;
        }
        const req = requestedRole();
        if (req !== null) return req;
        return availableRoles()[0] ?? null;
    });

    const isViewingLocalPlayerInGame = createMemo(
        () => phase() === "in_game" && Boolean(displayedTarget()?.isSelf),
    );

    const equippedLiveRunes = createMemo(
        () => (isViewingLocalPlayerInGame() ? activePlayerRunes() : null),
        null,
        { equals: areLiveRunesEqual },
    );

    const equippedLiveSpells = createMemo(
        () =>
            isViewingLocalPlayerInGame()
                ? activePlayerSummonerSpellIds()
                : null,
        null,
        { equals: areNumberArraysEqual },
    );

    const buildIdentityKey = createMemo(() =>
        buildSelectionIdentityKey(
            effectiveMode(),
            activeChampId(),
            displayedRole(),
        ),
    );

    // Synchronize persistent build selections strictly against the primitive identity key,
    // applying live-equipped auto-match ONCE only when the user has not manually chosen a page/spell.
    createEffect(() => {
        const res = resolvedBuild();
        const flowPhase = gameflowPhase();
        const inActiveMatchOrLoading =
            phase() !== "not_in_game" ||
            flowPhase === "GameStart" ||
            flowPhase === "InProgress" ||
            flowPhase === "Reconnect";

        syncLiveBuildSelection({
            identityKey: buildIdentityKey(),
            isViewingLocalPlayerInGame: isViewingLocalPlayerInGame(),
            preserveEquippedSelection:
                inActiveMatchOrLoading && Boolean(displayedTarget()?.isSelf),
            liveRunes: equippedLiveRunes(),
            runePages: res?.snapshot.runePages ?? [],
            liveSpells: equippedLiveSpells(),
            summoners: res?.snapshot.summoners ?? [],
            staticGameData: staticGameData(),
        });
    });

    createEffect(() => {
        const champId = activeChampId();
        if (!champId) {
            setInspectedBuildTarget(undefined);
            return;
        }
        setInspectedBuildTarget({
            championKey: champId,
            role: displayedRole(),
        });
    });

    onCleanup(() => {
        setInspectedBuildTarget(undefined);
    });

    const setTargetRoleOverride = (role: Role) => {
        const champId = activeChampId();
        if (!champId) return;
        setBuildRoleOverride(champId, role);
    };

    const selectChampionLookup = (champId: string) => {
        selectBuildLookup(champId);
        setSearchQuery("");
        setSearchOpen(false);
    };

    const buildCardExportInput = () => {
        const target = displayedTarget();
        const res = resolvedBuild();
        const staticData = staticGameData();
        const activePatch = isAramMode()
            ? (aramDataset()?.version ?? dataset()?.version ?? ddragonVersion())
            : dataset()?.version;
        if (!target || !res || !activePatch) return undefined;

        const r = displayedRole();
        const fallbackOrders = isAramMode()
            ? undefined
            : staticData?.skillOrders[target.champId];
        const fallbackSkillOrder =
            (r !== null ? fallbackOrders?.[String(r)] : undefined) ??
            (fallbackOrders
                ? Object.values(fallbackOrders).find(Boolean)
                : undefined);

        return createBuildCardRenderInput({
            champId: target.champId,
            champAlias: target.alias,
            champName: target.displayName,
            role: r,
            modeLabel: isAramMode() ? "ARAM" : undefined,
            patch: activePatch,
            ddragonVersion: ddragonVersion(),
            resolvedBuild: res,
            staticGameData: staticData,
            selectedRunePage: selectedRunePage(),
            selectedSummoner: selectedSummoner(),
            selectedSkillMaxIndex: selectedSkillMaxIndex(),
            equippedLiveRunes: equippedLiveRunes(),
            equippedLiveSpells: equippedLiveSpells(),
            fallbackSkillOrder,
        });
    };

    const handleCopyBuildPng = async (): Promise<boolean> => {
        const input = buildCardExportInput();
        if (!input) return false;
        setPngBusy(true);
        try {
            return await copyBuildCardPng(input, isDesktop);
        } finally {
            setPngBusy(false);
        }
    };

    const handleSaveBuildPng = async () => {
        const input = buildCardExportInput();
        if (!input) return;
        setPngBusy(true);
        try {
            await saveBuildCardPng(input, isDesktop);
        } finally {
            setPngBusy(false);
        }
    };

    const renderChampionLookupDropdown = () => (
        <div class="relative min-w-0">
            <div class="flex items-center gap-1.5 h-8 rounded-lg bg-[#171A23] border border-white/[0.11] px-2.5 focus-within:border-blue-500/50 transition-colors">
                <Icon
                    path={magnifyingGlass}
                    class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                />
                <input
                    type="text"
                    value={searchQuery()}
                    placeholder="Look up champion…"
                    onFocus={() => setSearchOpen(true)}
                    onInput={(e) => {
                        setSearchQuery(e.currentTarget.value);
                        setSearchOpen(true);
                    }}
                    class="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none w-28 sm:w-36 xl:w-44 min-w-0"
                />
                <Show when={searchQuery() || lookupChampId()}>
                    <button
                        type="button"
                        aria-label="Clear champion lookup"
                        onClick={() => {
                            setSearchQuery("");
                            clearBuildLookup();
                            setSearchOpen(false);
                        }}
                        class="text-zinc-400 hover:text-zinc-200"
                    >
                        <Icon path={xMark} class="w-3.5 h-3.5" />
                    </button>
                </Show>
            </div>

            <Show when={searchOpen() && filteredLookupChampions().length > 0}>
                <div class="mt-1.5 absolute right-0 z-30 w-64 sm:w-72 max-h-72 overflow-y-auto rounded-xl bg-[#171A23] border border-white/[0.11] shadow-2xl p-1.5 flex flex-col gap-0.5">
                    <For each={filteredLookupChampions()}>
                        {(champ) => (
                            <button
                                type="button"
                                onClick={() =>
                                    selectChampionLookup(champ.champId)
                                }
                                class="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[#1F2430] text-left transition-colors"
                            >
                                <Show when={ddragonVersion()}>
                                    <img
                                        src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${champ.alias}.png`}
                                        alt={champ.displayName}
                                        loading="lazy"
                                        class="w-6 h-6 rounded border border-white/[0.08] shrink-0"
                                    />
                                </Show>
                                <span class="text-xs text-zinc-100 truncate">
                                    {champ.displayName}
                                </span>
                            </button>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );

    return (
        <div
            class={cn(
                "mx-auto w-full px-5 py-3 space-y-3 min-w-0",
                phase() === "in_game" ? "max-w-[1360px]" : "max-w-[1260px]",
            )}
            onClick={(e) => {
                if (
                    !(e.target as HTMLElement).closest(
                        "[data-champ-lookup-root]",
                    )
                ) {
                    setSearchOpen(false);
                }
            }}
        >
            {/* Unified Top Builds Control Bar (Ally Switcher + Compact Build Context + PNG + Lookup + Show Teams) */}
            <Show
                when={
                    allyPicks().length > 0 ||
                    displayedTarget() ||
                    phase() === "in_game"
                }
            >
                <div class="rounded-xl bg-[#101218] border border-white/[0.06] px-2.5 py-1.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap lg:flex-nowrap min-w-0">
                        <Show
                            when={allyPicks().length > 0}
                            fallback={
                                <Show when={displayedTarget()}>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSearchQuery("");
                                            clearBuildLookup();
                                        }}
                                        class="h-8 px-2.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors shrink-0"
                                    >
                                        &larr; All ({allChampionsSorted().length})
                                    </button>
                                </Show>
                            }
                        >
                            <For each={allyPicks()}>
                                {(pick) => {
                                    const isSelected = () =>
                                        lookupChampId() === null &&
                                        activeAllyPick()?.slotIndex ===
                                            pick.slotIndex;
                                    return (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                selectBuildAlly(pick.champId);
                                            }}
                                            class={cn(
                                                "h-7 inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border transition-colors min-w-0",
                                                isSelected()
                                                    ? "bg-[#1F2430] border-blue-500/45 text-zinc-100"
                                                    : "bg-[#171A23] border-white/[0.06] text-zinc-300 hover:bg-[#1F2430] hover:border-white/[0.12]",
                                            )}
                                        >
                                            <Show when={ddragonVersion()}>
                                                <img
                                                    src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${pick.alias}.png`}
                                                    alt={pick.displayName}
                                                    loading="lazy"
                                                    class="w-5 h-5 rounded object-cover scale-[1.08] shrink-0"
                                                />
                                            </Show>
                                            <span class="text-xs font-medium whitespace-nowrap truncate">
                                                {pick.displayName}
                                            </span>
                                            <Show when={pick.isSelf}>
                                                <span
                                                    class="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0"
                                                    title="You"
                                                />
                                            </Show>
                                            <Show when={!isAramMode()}>
                                                <span class="text-[10px] font-medium px-1 py-0.5 rounded bg-[#0C0E14] text-zinc-400 leading-none shrink-0">
                                                    {pick.role !== null
                                                        ? SHORT_ROLE_LABELS[
                                                              pick.role
                                                          ]
                                                        : "Flex"}
                                                </span>
                                            </Show>
                                        </button>
                                    );
                                }}
                            </For>
                        </Show>
                    </div>

                    {/* Right-side Build Context (External Lookup chip, Role Switcher, Sample, 30D Data, PNG, Lookup Search, Show Teams) */}
                    <div class="flex flex-wrap lg:flex-nowrap items-center gap-1.5 xl:gap-2 ml-auto shrink-0">
                        <Show when={displayedTarget()}>
                            {(target) => (
                                <div class="flex items-center gap-2 min-w-0">
                                    {/* Compact [24x24 Portrait] Name for external champion lookup */}
                                    <Show when={target().isExternalLookup}>
                                        <div class="h-8 inline-flex items-center gap-2 pl-1.5 pr-2.5 rounded-lg bg-[#1F2430] border border-blue-500/40 text-zinc-100 shrink-0">
                                            <Show when={ddragonVersion()}>
                                                <img
                                                    src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${target().alias}.png`}
                                                    alt={target().displayName}
                                                    loading="lazy"
                                                    class="w-6 h-6 rounded object-cover scale-[1.08] shrink-0"
                                                />
                                            </Show>
                                            <span class="text-xs font-semibold whitespace-nowrap">
                                                {target().displayName}
                                            </span>
                                        </div>
                                    </Show>

                                    {/* Compact Mode / Role Switcher */}
                                    <Show
                                        when={!isAramMode()}
                                        fallback={
                                            <span class="h-8 inline-flex items-center px-2.5 rounded-lg bg-[#142033] border border-sky-400/35 text-xs font-medium text-sky-200 shrink-0">
                                                ARAM
                                            </span>
                                        }
                                    >
                                        <Show
                                            when={availableRoles().length > 1}
                                            fallback={
                                                <Show
                                                    when={
                                                        displayedRole() !== null
                                                    }
                                                >
                                                    <span class="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-[#171A23] border border-white/[0.08] text-xs font-medium text-blue-300 shrink-0">
                                                        <RoleIcon
                                                            role={displayedRole()!}
                                                            class="w-3.5 h-3.5"
                                                        />
                                                        {
                                                            SHORT_ROLE_LABELS[
                                                                displayedRole()!
                                                            ]
                                                        }
                                                    </span>
                                                </Show>
                                            }
                                        >
                                            <select
                                                aria-label="Select build role"
                                                value={
                                                    displayedRole() !== null
                                                        ? String(
                                                              displayedRole(),
                                                          )
                                                        : ""
                                                }
                                                onChange={(e) => {
                                                    const val = Number(
                                                        e.currentTarget.value,
                                                    ) as Role;
                                                    if (ROLES.includes(val)) {
                                                        setTargetRoleOverride(
                                                            val,
                                                        );
                                                    }
                                                }}
                                                class="h-8 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.11] px-2.5 text-xs font-medium text-blue-300 focus:outline-none cursor-pointer shrink-0"
                                            >
                                                <For each={availableRoles()}>
                                                    {(r) => (
                                                        <option
                                                            value={String(r)}
                                                            selected={
                                                                displayedRole() ===
                                                                r
                                                            }
                                                        >
                                                            {
                                                                SHORT_ROLE_LABELS[
                                                                    r
                                                                ]
                                                            }
                                                        </option>
                                                    )}
                                                </For>
                                            </select>
                                        </Show>
                                    </Show>

                                    <Show when={resolvedBuild()}>
                                        {(res) => (
                                            <div class="flex items-center gap-1.5 shrink-0">
                                                <span
                                                    class="text-xs text-zinc-400 tabular-nums px-1 whitespace-nowrap cursor-default"
                                                    // @ts-ignore
                                                    use:tooltip={{
                                                        content: () =>
                                                            `${res().snapshot.games.toLocaleString()} matches analyzed`,
                                                    }}
                                                >
                                                    {formatCompactGames(
                                                        res().snapshot.games,
                                                    )}
                                                    <span class="hidden xl:inline">
                                                        {" "}
                                                        games
                                                    </span>
                                                </span>

                                                <Show when={res().used30DayData}>
                                                    <span
                                                        data-tooltip-delay="100"
                                                        class="px-2 py-1 rounded-md text-[11px] font-medium text-amber-300/85 bg-amber-400/10 border border-amber-400/20 leading-none whitespace-nowrap shrink-0 cursor-default"
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            placement: "top",
                                                            content: () => (
                                                                <span class="block max-w-xs text-xs text-zinc-100 leading-snug">
                                                                    30D Data
                                                                    fallback
                                                                    active
                                                                    (current
                                                                    patch &lt;{" "}
                                                                    {LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString()}{" "}
                                                                    games).
                                                                </span>
                                                            ),
                                                        }}
                                                    >
                                                        30D Data
                                                    </span>
                                                </Show>
                                            </div>
                                        )}
                                    </Show>

                                    <CopyPngButton
                                        onCopy={() => handleCopyBuildPng()}
                                        disabled={!resolvedBuild() || pngBusy()}
                                    />
                                    <SavePngButton
                                        onSave={() => handleSaveBuildPng()}
                                        disabled={!resolvedBuild() || pngBusy()}
                                    />
                                </div>
                            )}
                        </Show>

                        <div data-champ-lookup-root class="shrink-0">
                            {renderChampionLookupDropdown()}
                        </div>

                        <Show when={!isAramMode() && phase() === "in_game"}>
                            <button
                                type="button"
                                onClick={handleToggleShowTeams}
                                class={cn(
                                    "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap",
                                    isShowingTeamsInGame()
                                        ? "bg-[#1F2430] border-white/[0.14] text-zinc-100"
                                        : "bg-[#171A23] hover:bg-[#1F2430] border-white/[0.08] text-zinc-300",
                                )}
                            >
                                {isShowingTeamsInGame()
                                    ? "Hide Teams"
                                    : "Show Teams"}
                            </button>
                        </Show>
                    </div>
                </div>
            </Show>

            {/* Collapsible 3-Segment Match Brief */}
            <Show when={showMatchBrief()}>
                <MatchBriefCard />
            </Show>

            {/* Active Build View or Empty State Champion Grid */}
            <Show
                when={activeChampId()}
                fallback={
                    <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-5 sm:p-6 flex flex-col gap-5">
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <h2 class="text-base font-semibold text-zinc-100">
                                    {isAramMode()
                                        ? "Classic ARAM Builds & Runes"
                                        : "Champion Builds & Runes"}
                                </h2>
                                <p class="mt-0.5 text-xs text-zinc-400">
                                    {isAramMode()
                                        ? "Search or select any champion to inspect ARAM starters, Guardian items, Snowball, runes, and skill orders."
                                        : "Search or select any champion to inspect runes, spells, skill orders, and live item paths."}
                                </p>
                            </div>

                            <div class="w-full sm:w-72 shrink-0">
                                <div class="flex items-center gap-2 h-9 rounded-lg bg-[#171A23] border border-white/[0.11] hover:border-white/[0.18] focus-within:border-blue-500/50 px-3 transition-colors">
                                    <Icon
                                        path={magnifyingGlass}
                                        class="w-4 h-4 text-zinc-400 shrink-0"
                                    />
                                    <input
                                        ref={(el) => {
                                            emptySearchInputEl = el;
                                            queueMicrotask(() => el.focus());
                                        }}
                                        type="text"
                                        autofocus
                                        value={searchQuery()}
                                        placeholder="Search champion…"
                                        onInput={(e) =>
                                            setSearchQuery(
                                                e.currentTarget.value,
                                            )
                                        }
                                        class="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none flex-1 min-w-0"
                                    />
                                    <span class="text-[11px] text-zinc-500 tabular-nums shrink-0">
                                        {filteredLookupChampions().length}
                                    </span>
                                    <Show when={searchQuery().length > 0}>
                                        <button
                                            type="button"
                                            aria-label="Clear champion search"
                                            onClick={() => setSearchQuery("")}
                                            class="p-0.5 rounded text-zinc-400 hover:text-zinc-100 transition shrink-0"
                                        >
                                            <Icon
                                                path={xMark}
                                                class="w-3.5 h-3.5"
                                            />
                                        </button>
                                    </Show>
                                </div>
                            </div>
                        </div>

                        <Show
                            when={filteredLookupChampions().length > 0}
                            fallback={
                                <div class="py-10 text-center flex flex-col items-center gap-2">
                                    <p class="text-xs text-zinc-400">
                                        No champions found matching &ldquo;
                                        {searchQuery().trim()}&rdquo;.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => setSearchQuery("")}
                                        class="px-3 py-1.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.11] text-xs font-medium text-zinc-200 transition-colors"
                                    >
                                        Clear Search
                                    </button>
                                </div>
                            }
                        >
                            <div class="grid grid-cols-[repeat(auto-fill,minmax(82px,1fr))] gap-2.5">
                                <For each={filteredLookupChampions()}>
                                    {(champ) => (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                selectChampionLookup(
                                                    champ.champId,
                                                )
                                            }
                                            class="flex flex-col items-center gap-1.5 p-2 rounded-lg bg-[#0C0E14] border border-white/[0.06] hover:border-blue-500/45 hover:bg-[#171A23] transition-colors"
                                        >
                                            <Show when={ddragonVersion()}>
                                                <img
                                                    src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${champ.alias}.png`}
                                                    alt={champ.displayName}
                                                    loading="lazy"
                                                    class="w-10 h-10 rounded-md border border-white/[0.08] object-cover scale-[1.08]"
                                                />
                                            </Show>
                                            <span class="text-[11px] font-medium text-zinc-200 truncate w-full text-center">
                                                {champ.displayName}
                                            </span>
                                            <Show
                                                when={
                                                    champ.winrate !== undefined
                                                }
                                            >
                                                <span class="text-[10px] font-medium text-zinc-400 tabular-nums leading-none">
                                                    {(
                                                        champ.winrate! * 100
                                                    ).toFixed(1)}
                                                    %
                                                </span>
                                            </Show>
                                        </button>
                                    )}
                                </For>
                            </div>
                        </Show>
                    </div>
                }
            >
                {(champId) => (
                    <ChampionBuildsView
                        mode={
                            isAramMode()
                                ? phase() === "loading" ||
                                  phase() === "in_game" ||
                                  gameflowPhase() === "GameStart" ||
                                  gameflowPhase() === "InProgress" ||
                                  gameflowPhase() === "Reconnect"
                                    ? "in_game"
                                    : "champ_select"
                                : phase() === "in_game"
                                  ? "in_game"
                                  : "champ_select"
                        }
                        champId={champId()}
                        displayedRole={displayedRole()}
                        resolvedBuild={resolvedBuild()}
                        selectedRunePage={selectedRunePage()}
                        onSelectRunePage={selectBuildRunePage}
                        selectedSummoner={selectedSummoner()}
                        onSelectSummoner={selectBuildSummoner}
                        selectedSkillMaxIndex={selectedSkillMaxIndex()}
                        onSelectSkillMaxIndex={selectBuildSkillMax}
                        equippedRunes={equippedLiveRunes()}
                        equippedSummonerSpellIds={equippedLiveSpells()}
                        inventoryIds={activeInventoryIds()}
                        isAram={isAramMode()}
                        disableStaticSkillFallback={isAramMode()}
                        buildsDatasetAvailable={
                            isAramMode()
                                ? Boolean(aramItemBuilds())
                                : Boolean(itemBuilds())
                        }
                        buildsLoading={
                            isAramMode()
                                ? isAramLoading()
                                : isItemBuildsLoading()
                        }
                        onRetryBuilds={() =>
                            isAramMode()
                                ? retryAramDatasets()
                                : retrySrBuilds()
                        }
                        staticDataError={isStaticGameDataError()}
                        onRetryStaticData={retryStaticGameData}
                        runesExpandedInGame={runesExpandedInGame()}
                        onRunesExpandedInGameChange={setRunesExpandedInGame}
                    />
                )}
            </Show>
        </div>
    );
}
