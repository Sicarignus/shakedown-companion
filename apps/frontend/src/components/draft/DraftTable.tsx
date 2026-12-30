import {
    ColumnDef,
    createSolidTable,
    getCoreRowModel,
    getSortedRowModel,
    Row,
    SortingState,
} from "@tanstack/solid-table";
import { createVirtualizer } from "@tanstack/solid-virtual";
import { Icon } from "solid-heroicons";
import { chevronRight, star } from "solid-heroicons/solid";
import { star as starOutline } from "solid-heroicons/outline";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Role } from "@shakedown/core/src/models/Role";
import {
    filterSuggestionsByPickrate,
    isExactHoveredMatch,
    Suggestion,
} from "@shakedown/core/src/draft/suggestions";
import { isSlotLocked, useDraft } from "../../contexts/DraftContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useGameMode } from "../../contexts/GameModeContext";
import { useMastery } from "../../contexts/MasteryContext";
import { useUser } from "../../contexts/UserContext";
import { tooltip } from "../../directives/tooltip";
import { createTableKeyboardNavigation } from "../../hooks/createTableKeyboardNavigation";
import {
    computeMasteryComfort,
    resolveActiveDraftMasterySource,
    toSingleAccountAggregatedMastery,
    type MasteryComfortResult,
} from "../../utils/masteryComfort";
import {
    formatPercentage,
    formatRating,
    getRatingClass,
} from "../../utils/rating";
import { championMatchesSearch } from "../../utils/search";
import { getLowPatchSampleStabilizeInfo } from "../../utils/stabilize";
import { cn } from "../../utils/style";
import { createMustSelectToast } from "../../utils/toast";
import { ContextMenu, ContextMenuTrigger } from "../common/ContextMenu";
import { HoverBadge } from "../common/HoverBadge";
import { InfoTooltip } from "../common/InfoTooltip";
import { ScoreBreakdownTooltip } from "../common/ScoreBreakdownTooltip";
import { Stabilized30DBadge } from "../common/Stabilized30DBadge";
import { ChampionIcon } from "../icons/ChampionIcon";
import { RoleIcon } from "../icons/roles/RoleIcon";
import { ChampionContextMenuContent } from "./ChampionContextMenu";
import { DraftRowBreakdown } from "./DraftRowBreakdown";
import { MasteryOnboardingBanner } from "./MasteryOnboardingBanner";
import { focusSearch } from "./Search";
// eslint-disable-next-line
tooltip;

function suggestionKey(championKey: string, role: Role) {
    return `${championKey}:${role}`;
}

function getEffectiveScoreClass(scorePct: number) {
    if (scorePct < 45) return "text-winrate-shiggo";
    if (scorePct < 48.5) return "text-winrate-meh";
    if (scorePct < 51.5) return "text-winrate-okay";
    if (scorePct < 53) return "text-winrate-good";
    if (scorePct < 55) return "text-winrate-great";
    if (Number.isNaN(scorePct)) return "text-winrate-okay";
    return "text-winrate-volxd";
}

type DraftTableProps = {
    isWelcomeOpen?: boolean;
    onOpenSettings?: () => void;
};

export default function DraftTable(props: DraftTableProps) {
    const { dataset, dataset30Days, staticGameData } = useDataset();
    const {
        selection,
        selectedChampionKey,
        allyTeam,
        opponentTeam,
        getNextPick,
        pickChampion,
        select,
        allBans,
        ownedChampions,
    } = useDraft();
    const {
        allyTeamComp,
        opponentTeamComp,
        allyLockedRoles,
        opponentLockedRoles,
        allyHoveredSlots,
    } = useDraftAnalysis();
    const {
        search,
        roleFilter,
        favouriteFilter,
        setFavouriteFilter,
    } = useDraftFilters();
    const {
        allySuggestions,
        opponentSuggestions,
        explicitLockedRoleSuggestions,
        effectiveMinPickratePct,
    } = useDraftSuggestions();
    const { isFavourite, setFavourite, config } = useUser();
    const { effectiveMode, isSrAllRandomMode } = useGameMode();
    const {
        aggregatedMasteryByChampion,
        mutedChampionKeys,
        liveSrAllySlots,
        teammateMasteryByPuuid,
        useTeammateMastery,
        toggleUseTeammateMastery,
        lastMasteryUpdateAt,
    } = useMastery();

    const [expandedKey, setExpandedKey] = createSignal<string | undefined>();

    const suggestions = () => {
        const rf = roleFilter();
        const lockedRoles =
            selection.team === "opponent"
                ? opponentLockedRoles()
                : allyLockedRoles();
        if (rf !== undefined && lockedRoles.has(rf)) {
            return explicitLockedRoleSuggestions();
        }
        return selection.team === "opponent"
            ? opponentSuggestions()
            : allySuggestions();
    };

    const isLowPickrate = (suggestion: Suggestion) => {
        const minPr = effectiveMinPickratePct();
        return minPr > 0 && (suggestion.pickratePct ?? 0) < minPr;
    };

    const ownsChampion = (championKey: string) =>
        ownedChampions().size === 0 || ownedChampions().has(championKey);

    const hasActiveSearch = () => search().trim().length > 0;

    const baseFilteredSuggestions = createMemo(() => {
        let filtered = suggestions();
        if (!dataset()) {
            return filtered;
        }

        if (hasActiveSearch()) {
            filtered = filtered.filter((s) =>
                championMatchesSearch(
                    dataset()!.championData[s.championKey],
                    search(),
                ),
            );
        }

        if (roleFilter() !== undefined) {
            filtered = filtered.filter((s) => s.role === roleFilter());
        }

        if (favouriteFilter()) {
            filtered = filtered.filter((s) =>
                isFavourite(s.championKey, s.role),
            );
        }

        filtered = filtered.filter((s) => !allBans().has(s.championKey));

        if (config.unownedPlacement === "hidden") {
            filtered = filtered.filter((s) => ownsChampion(s.championKey));
        }

        return filtered;
    });

    const isHoveredSuggestion = (suggestion: Suggestion) =>
        selection.team !== "opponent" &&
        isExactHoveredMatch(
            allyHoveredSlots(),
            suggestion.championKey,
            suggestion.role,
        );

    const isLiveSrChampSelect = () =>
        effectiveMode() === "sr" &&
        !isSrAllRandomMode() &&
        liveSrAllySlots().length > 0;

    const activeMasterySource = createMemo(() => {
        const activeSelection =
            selection.team === "ally" || selection.team === "opponent"
                ? { team: selection.team, index: selection.index }
                : undefined;
        return resolveActiveDraftMasterySource({
            selection: activeSelection,
            isLiveSrChampSelect: isLiveSrChampSelect(),
            allySlotIdentities: liveSrAllySlots(),
            teammateMasteryByPuuid: teammateMasteryByPuuid(),
            useTeammateMastery: useTeammateMastery(),
            userAggregatedMastery: aggregatedMasteryByChampion(),
            userMutedChampionKeys: mutedChampionKeys(),
        });
    });

    const teammateBannerInfo = createMemo(() => {
        if (!isLiveSrChampSelect() || !config.masteryComfortEnabled) {
            return null;
        }
        const source = activeMasterySource();
        if (source.kind === "teammate") {
            return {
                state: "active" as const,
                riotId: source.riotId,
            };
        }
        if (
            source.kind === "none" &&
            (source.reason === "teammate_paused" ||
                source.reason === "teammate_loading")
        ) {
            return {
                state:
                    source.reason === "teammate_paused"
                        ? ("paused" as const)
                        : ("loading" as const),
                riotId: source.teammateRiotId ?? "Teammate",
            };
        }
        return null;
    });

    const comfortEvaluation = createMemo(() => {
        const list = suggestions();
        const source = activeMasterySource();
        const enabled = config.masteryComfortEnabled;
        const staticChampions = staticGameData()?.champions;
        // Track lastMasteryUpdateAt stably per update rather than ticking per render.
        void lastMasteryUpdateAt();
        const nowMs = Date.now();
        const byKey = new Map<string, MasteryComfortResult>();

        for (const s of list) {
            const key = suggestionKey(s.championKey, s.role);
            const difficulty = staticChampions?.[s.championKey]?.difficulty;
            if (source.kind === "none") {
                byKey.set(
                    key,
                    computeMasteryComfort({
                        championKey: s.championKey,
                        role: s.role,
                        enabled: false,
                        difficulty,
                        aggregatedMastery: {},
                        nowMs,
                        isMuted: false,
                    }),
                );
                continue;
            }

            if (source.kind === "teammate") {
                byKey.set(
                    key,
                    computeMasteryComfort({
                        championKey: s.championKey,
                        role: s.role,
                        enabled,
                        difficulty,
                        aggregatedMastery: toSingleAccountAggregatedMastery(
                            source,
                            s.championKey,
                        ),
                        nowMs,
                        isMuted: false,
                    }),
                );
                continue;
            }

            byKey.set(
                key,
                computeMasteryComfort({
                    championKey: s.championKey,
                    role: s.role,
                    enabled,
                    difficulty,
                    aggregatedMastery: source.masteryByChampion,
                    nowMs,
                    isMuted: source.mutedChampionKeys.has(s.championKey),
                }),
            );
        }

        return { nowMs, byKey };
    });

    const getComfortResult = (suggestion: Suggestion) =>
        comfortEvaluation().byKey.get(
            suggestionKey(suggestion.championKey, suggestion.role),
        );

    const getEffectiveDraftScore = (suggestion: Suggestion) =>
        suggestion.draftScore + (getComfortResult(suggestion)?.bonusPct ?? 0);

    const filteredSuggestions = createMemo(() => {
        const { byKey } = comfortEvaluation();
        const scoreOf = (s: Suggestion) =>
            s.draftScore +
            (byKey.get(suggestionKey(s.championKey, s.role))?.bonusPct ?? 0);

        let filtered = filterSuggestionsByPickrate(
            baseFilteredSuggestions(),
            effectiveMinPickratePct(),
            {
                hoveredSlotKeys:
                    selection.team !== "opponent"
                        ? allyHoveredSlots()
                        : undefined,
                searchActive: hasActiveSearch(),
            },
        );

        filtered = [...filtered].sort((a, b) => {
            const diff = scoreOf(b) - scoreOf(a);
            if (diff !== 0) return diff;
            return b.draftScore - a.draftScore;
        });

        if (config.showFavouritesAtTop) {
            filtered = [...filtered].sort((a, b) => {
                const aFav = isFavourite(a.championKey, a.role);
                const bFav = isFavourite(b.championKey, b.role);
                if (aFav && !bFav) return -1;
                if (!aFav && bFav) return 1;
                return 0;
            });
        }

        if (config.unownedPlacement === "bottom") {
            filtered = [...filtered].sort((a, b) => {
                const aUnowned = !ownsChampion(a.championKey);
                const bUnowned = !ownsChampion(b.championKey);
                if (aUnowned && !bUnowned) return 1;
                if (!aUnowned && bUnowned) return -1;
                return 0;
            });
        }

        return filtered;
    });

    const topRankMap = createMemo(() => {
        const map = new Map<string, number>();
        const { byKey } = comfortEvaluation();
        const scoreOf = (s: Suggestion) =>
            s.draftScore +
            (byKey.get(suggestionKey(s.championKey, s.role))?.bonusPct ?? 0);
        const top = [...filteredSuggestions()]
            .sort((a, b) => scoreOf(b) - scoreOf(a))
            .slice(0, 3);
        top.forEach((s, idx) => {
            map.set(suggestionKey(s.championKey, s.role), idx + 1);
        });
        return map;
    });

    const selectedChampionRole = () => {
        const key = selectedChampionKey();
        if (!key) return undefined;
        const comp =
            selection.team === "opponent" ? opponentTeamComp() : allyTeamComp();
        return [...comp.entries()].find(([, k]) => k === key)?.[0];
    };

    const isSelectedChampion = (suggestion: Suggestion) => {
        if (suggestion.championKey !== selectedChampionKey()) return false;
        const role = selectedChampionRole();
        return role === undefined || suggestion.role === role;
    };

    const toggleExpanded = (championKey: string, role: Role) => {
        const key = suggestionKey(championKey, role);
        setExpandedKey((curr) => (curr === key ? undefined : key));
    };

    const columns = createMemo<ColumnDef<Suggestion>[]>(() => [
        {
            id: "champion",
            header: "Champion",
            accessorFn: (suggestion) => suggestion.championKey,
            sortingFn: (a, b, id) =>
                dataset()!.championData[
                    a.getValue<string>(id)
                ].name.localeCompare(
                    dataset()!.championData[b.getValue<string>(id)].name,
                ),
        },
        {
            id: "winrate",
            header: "Base WR",
            accessorFn: (suggestion) =>
                suggestion.observedWinrate ?? suggestion.winrate ?? 0.5,
        },
        {
            id: "pickrate",
            header: "Pickrate",
            accessorFn: (suggestion) => suggestion.pickratePct ?? 0,
        },
        ...(config.showAdvancedWinrates
            ? ([
                  {
                      id: "advChampions",
                      header: "Base",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyChampionRating.totalRating,
                  },
                  {
                      id: "advMatchups",
                      header: "MU",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.matchupRating.totalRating,
                  },
                  {
                      id: "advDuos",
                      header: "Duos",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyDuoRating.totalRating,
                  },
                  {
                      id: "advBlind",
                      header: "Blind",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyBlindPickRating -
                          suggestion.draftResult.enemyBlindPickRating,
                  },
              ] as ColumnDef<Suggestion>[])
            : []),
        {
            id: "draftScore",
            header: "Draft Score",
            accessorFn: (suggestion) => getEffectiveDraftScore(suggestion),
        },
    ]);

    const [sorting, setSorting] = createSignal<SortingState>([]);
    const table = createSolidTable({
        get data() {
            return filteredSuggestions();
        },
        get columns() {
            return columns();
        },
        state: {
            get sorting() {
                return sorting();
            },
        },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
    });

    const rows = createMemo(() => table.getRowModel().rows);

    let scrollEl: HTMLDivElement | undefined;
    const rowVirtualizer = createVirtualizer<HTMLDivElement, HTMLDivElement>({
        get count() {
            return rows().length;
        },
        getScrollElement: () => scrollEl!,
        estimateSize: () => 48,
        overscan: 8,
    });

    const virtualRows = createMemo(() => rowVirtualizer.getVirtualItems());
    const visibleRowItems = createMemo(() =>
        virtualRows()
            .map((vItem) => ({
                vIndex: vItem.index,
                row: rows()[vItem.index],
            }))
            .filter(
                (entry): entry is { vIndex: number; row: Row<Suggestion> } =>
                    Boolean(entry.row),
            ),
    );
    const visibleRows = createMemo(() => visibleRowItems().map((i) => i.row));
    const startVirtualIndex = () => visibleRowItems()[0]?.vIndex ?? 0;

    const paddingTop = () =>
        virtualRows().length > 0 ? (virtualRows()[0]?.start ?? 0) : 0;
    const paddingBottom = () =>
        virtualRows().length > 0
            ? rowVirtualizer.getTotalSize() -
              (virtualRows()[virtualRows().length - 1]?.end ?? 0)
            : 0;

    const gridTemplateColumns = () =>
        config.showAdvancedWinrates
            ? "48px minmax(190px, 1.4fr) 92px 84px 68px 68px 68px 68px 176px 36px"
            : "48px minmax(190px, 1.4fr) 92px 84px 176px 36px";

    function pick(row: Row<Suggestion>, e: MouseEvent | KeyboardEvent) {
        if (!selection.team) {
            createMustSelectToast();
            return;
        }

        const team = selection.team;
        const teamPicks = team === "ally" ? allyTeam : opponentTeam;
        const selectedSlot = teamPicks[selection.index];
        let targetIndex = selection.index;

        if (isSlotLocked(selectedSlot)) {
            const selectedSlotRole =
                selectedSlot.role ?? selectedChampionRole();
            const isExplicitReplacement =
                roleFilter() !== undefined &&
                roleFilter() === selectedSlotRole &&
                row.original.role === selectedSlotRole;

            if (!isExplicitReplacement) {
                const openIndex = getNextPick(team);
                if (openIndex !== -1) {
                    targetIndex = openIndex;
                }
            }
        }

        pickChampion(
            team,
            targetIndex,
            row.original.championKey,
            row.original.role,
        );

        if (e instanceof KeyboardEvent) {
            focusSearch();
        }
    }

    createTableKeyboardNavigation("draft-table", (team) => select(team));

    const getSortIndicator = (columnId: string) => {
        const sorted = table.getColumn(columnId)?.getIsSorted();
        if (sorted === "asc") return "▲";
        if (sorted === "desc") return "▼";
        return null;
    };

    const toggleColumnSort = (columnId: string) => {
        const col = table.getColumn(columnId);
        if (!col) return;
        col.toggleSorting(undefined, false);
    };

    return (
        <div id="draft-table" class="flex flex-col flex-1 min-h-0">
            <MasteryOnboardingBanner
                isWelcomeOpen={props.isWelcomeOpen}
                onOpenSettings={props.onOpenSettings}
            />
            <Show when={teammateBannerInfo()}>
                {(info) => (
                    <div class="mb-2 rounded-lg bg-[#14171E] border border-white/[0.08] px-3 py-1.5 text-xs flex items-center justify-between gap-2 shrink-0">
                        <div class="min-w-0 truncate">
                            <Show when={info().state === "active"}>
                                <span class="font-medium text-zinc-100">
                                    Mastery Comfort · {info().riotId}
                                </span>
                                <span class="text-zinc-500">
                                    {" "}
                                    · Current account
                                </span>
                            </Show>
                            <Show when={info().state === "paused"}>
                                <span class="text-zinc-400">
                                    Mastery Comfort · Paused for {info().riotId}
                                </span>
                            </Show>
                            <Show when={info().state === "loading"}>
                                <span class="text-zinc-400">
                                    Loading mastery for {info().riotId}…
                                </span>
                            </Show>
                        </div>
                        <Show
                            when={
                                info().state === "active" ||
                                info().state === "paused"
                            }
                        >
                            <button
                                type="button"
                                onClick={() => toggleUseTeammateMastery()}
                                class="h-6 px-2 rounded-md text-[11px] font-medium text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors shrink-0"
                            >
                                {info().state === "active" ? "Pause" : "Resume"}
                            </button>
                        </Show>
                    </div>
                )}
            </Show>
            <Show when={effectiveMinPickratePct() > 0 && hasActiveSearch()}>
                <div class="mb-2 text-xs text-zinc-400">
                    Search active — including off-meta picks (&lt;
                    {effectiveMinPickratePct()}% PR)
                </div>
            </Show>

            <div
                ref={scrollEl}
                class="flex-1 min-h-0 rounded-xl border border-white/[0.06] bg-[#101218] overflow-auto"
            >
                <div
                    class={
                        config.showAdvancedWinrates
                            ? "min-w-[898px]"
                            : "min-w-[626px]"
                    }
                >
                    {/* Sticky Grid Header */}
                    <div
                        role="row"
                        class="sticky top-0 z-20 grid items-center bg-[#101218] border-b border-white/[0.06] h-9 text-xs font-medium select-none"
                        style={{
                            "grid-template-columns": gridTemplateColumns(),
                        }}
                    >
                        <div class="flex items-center justify-center pl-2">
                            <button
                                type="button"
                                aria-label="Filter favourites"
                                onClick={() =>
                                    setFavouriteFilter(!favouriteFilter())
                                }
                                class={cn(
                                    "p-1 rounded transition-colors",
                                    favouriteFilter()
                                        ? "text-amber-400"
                                        : "text-zinc-500 hover:text-zinc-300",
                                )}
                                // @ts-ignore
                                use:tooltip={{
                                    content: () =>
                                        favouriteFilter()
                                            ? "Showing favourites only (click to show all)"
                                            : "Filter favourites only",
                                }}
                            >
                                <Icon path={star} class="w-4 h-4" />
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => toggleColumnSort("champion")}
                            class={cn(
                                "flex items-center gap-1.5 px-2 h-full text-left transition-colors",
                                getSortIndicator("champion")
                                    ? "text-gray-100"
                                    : "text-zinc-400 hover:text-zinc-200",
                            )}
                        >
                            <span>Champion</span>
                            <Show when={getSortIndicator("champion")}>
                                {(arrow) => (
                                    <span class="text-[10px] leading-none">
                                        {arrow()}
                                    </span>
                                )}
                            </Show>
                        </button>

                        <button
                            type="button"
                            onClick={() => toggleColumnSort("winrate")}
                            class={cn(
                                "flex items-center justify-end gap-1 px-2 h-full text-right transition-colors",
                                getSortIndicator("winrate")
                                    ? "text-gray-100"
                                    : "text-zinc-400 hover:text-zinc-200",
                            )}
                        >
                            <Show when={getSortIndicator("winrate")}>
                                {(arrow) => (
                                    <span class="text-[10px] leading-none">
                                        {arrow()}
                                    </span>
                                )}
                            </Show>
                            <span>Base WR</span>
                            <InfoTooltip content="Raw observed winrate of this champion in this role on the active dataset, before tier normalization, pickrate weighting, or draft context." />
                        </button>

                        <button
                            type="button"
                            onClick={() => toggleColumnSort("pickrate")}
                            class={cn(
                                "flex items-center justify-end gap-1 px-2 h-full text-right transition-colors",
                                getSortIndicator("pickrate")
                                    ? "text-gray-100"
                                    : "text-zinc-400 hover:text-zinc-200",
                            )}
                        >
                            <Show when={getSortIndicator("pickrate")}>
                                {(arrow) => (
                                    <span class="text-[10px] leading-none">
                                        {arrow()}
                                    </span>
                                )}
                            </Show>
                            <span>Pickrate</span>
                            <InfoTooltip content="Match pickrate of this champion in this role on the current patch (extreme < 0.25% off-meta picks receive gentle statistical shrinkage)." />
                        </button>

                        <Show when={config.showAdvancedWinrates}>
                            <For
                                each={[
                                    { id: "advChampions", label: "Base" },
                                    { id: "advMatchups", label: "MU" },
                                    { id: "advDuos", label: "Duos" },
                                    { id: "advBlind", label: "Blind" },
                                ]}
                            >
                                {(advCol) => (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            toggleColumnSort(advCol.id)
                                        }
                                        class={cn(
                                            "flex items-center justify-end gap-1 px-1.5 h-full text-right transition-colors",
                                            getSortIndicator(advCol.id)
                                                ? "text-gray-100"
                                                : "text-zinc-400 hover:text-zinc-200",
                                        )}
                                    >
                                        <Show when={getSortIndicator(advCol.id)}>
                                            {(arrow) => (
                                                <span class="text-[10px] leading-none">
                                                    {arrow()}
                                                </span>
                                            )}
                                        </Show>
                                        <span>{advCol.label}</span>
                                    </button>
                                )}
                            </For>
                        </Show>

                        <button
                            type="button"
                            onClick={() => toggleColumnSort("draftScore")}
                            class={cn(
                                "flex items-center justify-end gap-1 px-2 h-full text-right transition-colors",
                                getSortIndicator("draftScore")
                                    ? "text-gray-100"
                                    : "text-zinc-400 hover:text-zinc-200",
                            )}
                        >
                            <Show when={getSortIndicator("draftScore")}>
                                {(arrow) => (
                                    <span class="text-[10px] leading-none">
                                        {arrow()}
                                    </span>
                                )}
                            </Show>
                            <span>Draft Score</span>
                            <InfoTooltip content="Tier-normalized Draft Score (50.00 = neutral tier average) plus active SR Mastery Comfort bonus. Hover a score for breakdown or click › to expand full matchups & synergies." />
                        </button>

                        <div />
                    </div>

                    {/* Virtualized Body */}
                    <Show
                        when={rows().length > 0}
                        fallback={
                            <div class="py-10 text-center text-sm text-zinc-500">
                                No results
                            </div>
                        }
                    >
                        <div>
                            <Show when={paddingTop() > 0}>
                                <div style={{ height: `${paddingTop()}px` }} />
                            </Show>

                            <For each={visibleRows()}>
                                {(row, i) => {
                                    const s = row.original;
                                    const key = suggestionKey(
                                        s.championKey,
                                        s.role,
                                    );
                                    const champion = () =>
                                        dataset()!.championData[s.championKey];
                                    const baseWr = () =>
                                        s.observedWinrate ?? s.winrate ?? 0.5;
                                    const isFav = () =>
                                        isFavourite(s.championKey, s.role);
                                    const isExpanded = () =>
                                        expandedKey() === key;
                                    const rankNum = () => topRankMap().get(key);
                                    const stabilizeInfo = () =>
                                        getLowPatchSampleStabilizeInfo(
                                            dataset(),
                                            dataset30Days(),
                                            s.championKey,
                                            s.role,
                                            config.blend30DaysBase,
                                        );
                                    const unowned = () =>
                                        !ownsChampion(s.championKey);
                                    const hovered = () =>
                                        isHoveredSuggestion(s);
                                    const selected = () =>
                                        isSelectedChampion(s);
                                    const comfort = () => getComfortResult(s);
                                    const effectiveDraftScore = () =>
                                        s.draftScore +
                                        (comfort()?.bonusPct ?? 0);

                                    let wrapperEl: HTMLDivElement | undefined;
                                    createEffect(() => {
                                        // Re-measure virtual row height whenever accordion expands/collapses
                                        isExpanded();
                                        if (wrapperEl) {
                                            queueMicrotask(() => {
                                                if (wrapperEl?.isConnected) {
                                                    rowVirtualizer.measureElement(
                                                        wrapperEl,
                                                    );
                                                }
                                            });
                                        }
                                    });

                                    return (
                                        <div
                                            ref={(el) => {
                                                wrapperEl = el;
                                                queueMicrotask(() => {
                                                    if (el.isConnected) {
                                                        rowVirtualizer.measureElement(
                                                            el,
                                                        );
                                                    }
                                                });
                                            }}
                                            data-index={
                                                startVirtualIndex() + i()
                                            }
                                            class="border-b border-white/[0.05] last:border-b-0"
                                        >
                                            <ContextMenu>
                                                <ContextMenuTrigger
                                                    as="div"
                                                    data-draft-row=""
                                                    role="row"
                                                    tabindex={0}
                                                    class={cn(
                                                        "group/row grid items-center h-12 transition-colors duration-150 cursor-pointer outline-none focus-visible:bg-[#171A23]",
                                                        hovered()
                                                            ? "bg-amber-400/[0.06] hover:bg-amber-400/[0.1] shadow-[inset_3px_0_0_rgba(251,191,36,0.7)]"
                                                            : selected()
                                                              ? "bg-[#1F2430] shadow-[inset_3px_0_0_#3B82F6]"
                                                              : "hover:bg-[#171A23]",
                                                        unowned() &&
                                                            "opacity-35",
                                                    )}
                                                    style={{
                                                        "grid-template-columns":
                                                            gridTemplateColumns(),
                                                    }}
                                                    onClick={(e: MouseEvent) =>
                                                        pick(row, e)
                                                    }
                                                    onKeyDown={(
                                                        e: KeyboardEvent,
                                                    ) => {
                                                        if (e.key === "Enter") {
                                                            pick(row, e);
                                                        }
                                                    }}
                                                >
                                                    {/* 1. Rank / Favourite Star (48px) */}
                                                    <div class="flex items-center justify-center gap-1 pl-2 pr-1">
                                                        <Show when={rankNum()}>
                                                            {(r) => (
                                                                <span class="text-[11px] font-medium text-zinc-500 tabular-nums leading-none">
                                                                    #{r()}
                                                                </span>
                                                            )}
                                                        </Show>
                                                        <button
                                                            type="button"
                                                            aria-label={
                                                                isFav()
                                                                    ? "Remove from favourites"
                                                                    : "Add to favourites"
                                                            }
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setFavourite(
                                                                    s.championKey,
                                                                    s.role,
                                                                    !isFav(),
                                                                );
                                                            }}
                                                            class="p-0.5 rounded transition-opacity"
                                                        >
                                                            <Show
                                                                when={isFav()}
                                                                fallback={
                                                                    <Icon
                                                                        path={
                                                                            starOutline
                                                                        }
                                                                        class="w-4 h-4 text-zinc-400 opacity-0 group-hover/row:opacity-75 hover:opacity-100! transition-opacity"
                                                                    />
                                                                }
                                                            >
                                                                <Icon
                                                                    path={star}
                                                                    class="w-4 h-4 text-amber-400 opacity-90 hover:opacity-100"
                                                                />
                                                            </Show>
                                                        </button>
                                                    </div>

                                                    {/* 2. Champion */}
                                                    <div class="flex items-center gap-2.5 px-2 min-w-0">
                                                        <ChampionIcon
                                                            championKey={
                                                                s.championKey
                                                            }
                                                            size={34}
                                                            class="rounded-md shrink-0"
                                                        />
                                                        <span class="text-sm font-medium text-zinc-100 truncate">
                                                            {champion().name}
                                                        </span>
                                                        <RoleIcon
                                                            role={s.role}
                                                            class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                                        />
                                                        <Show when={hovered()}>
                                                            <HoverBadge compact />
                                                        </Show>
                                                        <Show
                                                            when={stabilizeInfo()}
                                                        >
                                                            {(stInfo) => (
                                                                <Stabilized30DBadge
                                                                    compact
                                                                    info={stInfo()}
                                                                />
                                                            )}
                                                        </Show>
                                                        <Show
                                                            when={isLowPickrate(
                                                                s,
                                                            )}
                                                        >
                                                            <span
                                                                class="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#171A23] border border-white/[0.08] text-zinc-400 shrink-0"
                                                                // @ts-ignore
                                                                use:tooltip={{
                                                                    content: () =>
                                                                        `Below ${effectiveMinPickratePct()}% pickrate threshold (off-meta / niche sample).`,
                                                                }}
                                                            >
                                                                Low PR
                                                            </span>
                                                        </Show>
                                                    </div>

                                                    {/* 3. Base WR (92px) */}
                                                    <div class="px-2 text-right text-[13px] text-zinc-300 tabular-nums">
                                                        {formatPercentage(
                                                            baseWr(),
                                                            2,
                                                        )}
                                                        %
                                                    </div>

                                                    {/* 4. Pickrate (84px) */}
                                                    <div class="px-2 text-right text-[13px] text-zinc-400 tabular-nums">
                                                        {formatPercentage(
                                                            (s.pickratePct ??
                                                                0) / 100,
                                                            1,
                                                        )}
                                                        %
                                                    </div>

                                                    {/* Optional Advanced Score Columns */}
                                                    <Show
                                                        when={
                                                            config.showAdvancedWinrates
                                                        }
                                                    >
                                                        <For
                                                            each={[
                                                                s.draftResult
                                                                    .allyChampionRating
                                                                    .totalRating,
                                                                s.draftResult
                                                                    .matchupRating
                                                                    .totalRating,
                                                                s.draftResult
                                                                    .allyDuoRating
                                                                    .totalRating,
                                                                s.draftResult
                                                                    .allyBlindPickRating -
                                                                    s
                                                                        .draftResult
                                                                        .enemyBlindPickRating,
                                                            ]}
                                                        >
                                                            {(ratingVal) => (
                                                                <div
                                                                    class={cn(
                                                                        "px-1.5 text-right text-xs tabular-nums",
                                                                        getRatingClass(
                                                                            ratingVal,
                                                                        ),
                                                                    )}
                                                                >
                                                                    {formatRating(
                                                                        ratingVal,
                                                                    )}
                                                                    %
                                                                </div>
                                                            )}
                                                        </For>
                                                    </Show>

                                                    {/* 5. Draft Score (176px) */}
                                                    <div
                                                        class="px-2 flex items-baseline justify-end gap-1.5 tabular-nums"
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            variant: "rich",
                                                            content: () => {
                                                                const c =
                                                                    comfort();
                                                                const src =
                                                                    activeMasterySource();
                                                                return (
                                                                    <ScoreBreakdownTooltip
                                                                        draftScore={
                                                                            s.draftScore
                                                                        }
                                                                        observedWinrate={
                                                                            s.observedWinrate
                                                                        }
                                                                        breakdown={
                                                                            s.breakdown
                                                                        }
                                                                        masteryComfort={
                                                                            c
                                                                                ? {
                                                                                      baseDraftScore:
                                                                                          s.draftScore,
                                                                                      effectiveDraftScore:
                                                                                          effectiveDraftScore(),
                                                                                      result: c,
                                                                                      nowMs: comfortEvaluation()
                                                                                          .nowMs,
                                                                                      ownerLabel:
                                                                                          src.kind ===
                                                                                          "teammate"
                                                                                              ? src.riotId
                                                                                              : undefined,
                                                                                  }
                                                                                : undefined
                                                                        }
                                                                    />
                                                                );
                                                            },
                                                        }}
                                                    >
                                                        <Show
                                                            when={
                                                                comfort() &&
                                                                comfort()!
                                                                    .bonusPct >=
                                                                    0.05
                                                            }
                                                        >
                                                            <span
                                                                class={cn(
                                                                    "text-[11px] font-medium tabular-nums shrink-0",
                                                                    comfort()!
                                                                        .recencyFactor >=
                                                                        0.5
                                                                        ? "text-emerald-400"
                                                                        : "text-amber-400/90",
                                                                )}
                                                            >
                                                                +
                                                                {comfort()!.bonusPct.toFixed(
                                                                    1,
                                                                )}
                                                                %
                                                            </span>
                                                        </Show>
                                                        <span
                                                            class={cn(
                                                                "text-[15px] font-semibold tabular-nums",
                                                                getEffectiveScoreClass(
                                                                    effectiveDraftScore(),
                                                                ),
                                                            )}
                                                        >
                                                            {effectiveDraftScore().toFixed(
                                                                2,
                                                            )}
                                                            %
                                                        </span>
                                                    </div>

                                                    {/* 6. Expand Chevron (36px) */}
                                                    <div class="flex items-center justify-center pr-1">
                                                        <button
                                                            type="button"
                                                            aria-label={
                                                                isExpanded()
                                                                    ? "Collapse breakdown"
                                                                    : "Expand breakdown"
                                                            }
                                                            aria-expanded={isExpanded()}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                toggleExpanded(
                                                                    s.championKey,
                                                                    s.role,
                                                                );
                                                            }}
                                                            class={cn(
                                                                "w-6 h-6 rounded-md inline-flex items-center justify-center text-zinc-400 hover:text-gray-100 hover:bg-[#1F2430] transition-colors",
                                                                isExpanded() &&
                                                                    "text-gray-100 bg-[#1F2430]",
                                                            )}
                                                        >
                                                            <Icon
                                                                path={
                                                                    chevronRight
                                                                }
                                                                class={cn(
                                                                    "w-4 h-4 transition-transform duration-150",
                                                                    isExpanded() &&
                                                                        "rotate-90",
                                                                )}
                                                            />
                                                        </button>
                                                    </div>
                                                </ContextMenuTrigger>

                                                <ChampionContextMenuContent
                                                    championKey={s.championKey}
                                                    role={s.role}
                                                    showMasteryComfortToggle={
                                                        activeMasterySource()
                                                            .kind === "self"
                                                    }
                                                    onToggleBreakdown={() =>
                                                        toggleExpanded(
                                                            s.championKey,
                                                            s.role,
                                                        )
                                                    }
                                                />
                                            </ContextMenu>

                                            <Show when={isExpanded()}>
                                                <DraftRowBreakdown
                                                    suggestion={s}
                                                    isOpponentView={
                                                        selection.team ===
                                                        "opponent"
                                                    }
                                                    masteryComfort={
                                                        comfort()
                                                            ? {
                                                                  result: comfort()!,
                                                                  nowMs: comfortEvaluation()
                                                                      .nowMs,
                                                              }
                                                            : undefined
                                                    }
                                                />
                                            </Show>
                                        </div>
                                    );
                                }}
                            </For>

                            <Show when={paddingBottom() > 0}>
                                <div
                                    style={{ height: `${paddingBottom()}px` }}
                                />
                            </Show>
                        </div>
                    </Show>
                </div>
            </div>
        </div>
    );
}
