import {
    CellContext,
    ColumnDef,
    createSolidTable,
    getCoreRowModel,
    getSortedRowModel,
    Row,
    SortingState,
} from "@tanstack/solid-table";
import { isSlotLocked, useDraft } from "../../contexts/DraftContext";
import { Role } from "@draftgap/core/src/models/Role";
import {
    filterSuggestionsByPickrate,
    isExactHoveredMatch,
    Suggestion,
} from "@draftgap/core/src/draft/suggestions";
import { Table } from "../common/Table";
import ChampionCell from "../common/ChampionCell";
import { HoverBadge, HOVER_ROW_CLASS } from "../common/HoverBadge";
import { RoleCell } from "../common/RoleCell";
import { createMemo, createSignal, Show, untrack } from "solid-js";
import { Icon } from "solid-heroicons";
import { star } from "solid-heroicons/solid";
import { star as starOutline } from "solid-heroicons/outline";
import { RatingText } from "../common/RatingText";
import { InfoTooltip } from "../common/InfoTooltip";
import { ScoreBreakdownTooltip } from "../common/ScoreBreakdownTooltip";
import { tooltip } from "../../directives/tooltip";
import { formatPercentage, getRatingClass } from "../../utils/rating";
import { winrateToRating } from "@draftgap/core/src/rating/ratings";
import { createMustSelectToast } from "../../utils/toast";
import { useUser } from "../../contexts/UserContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { informationCircle } from "solid-heroicons/solid-mini";
import { Dialog } from "../common/Dialog";
import { ChampionDraftAnalysisDialog } from "../dialogs/ChampionDraftAnalysisDialog";
import { Team } from "@draftgap/core/src/models/Team";
import { championMatchesSearch } from "../../utils/search";
import { focusSearch } from "./Search";
import { createTableKeyboardNavigation } from "../../hooks/createTableKeyboardNavigation";
import { ChampionContextMenuContent } from "./ChampionContextMenu";
// eslint-disable-next-line
tooltip;
import {
    PreviewDraftAnalysisProvider,
    PreviewPick,
    useDraftAnalysis,
} from "../../contexts/DraftAnalysisContext";

function PreviewDialogContent(props: { pick: PreviewPick }) {
    // Champion shown in the dialog; starts at the previewed champion and can
    // change when clicking matchups/duos inside the dialog.
    const [shown, setShown] = createSignal<{
        team: Team;
        championKey: string;
    }>(
        untrack(() => ({
            team: props.pick.team,
            championKey: props.pick.championKey,
        })),
    );

    return (
        <ChampionDraftAnalysisDialog
            team={shown().team}
            championKey={shown().championKey}
            openChampionDraftAnalysisModal={(team, championKey) =>
                setShown({ team, championKey })
            }
        />
    );
}

export default function DraftTable() {
    const { dataset } = useDataset();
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
        showOffMeta,
        setShowOffMeta,
    } = useDraftFilters();
    const {
        allySuggestions,
        opponentSuggestions,
        explicitLockedRoleSuggestions,
        effectiveMinPickratePct,
    } = useDraftSuggestions();
    const { isFavourite, setFavourite, config } = useUser();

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
        // If we don't have owned champions, we are not logged in, so we own all champions.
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
                    config,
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

    const hiddenOffMetaCount = createMemo(() => {
        if (effectiveMinPickratePct() <= 0 || hasActiveSearch()) return 0;
        return baseFilteredSuggestions().filter(
            (s) => isLowPickrate(s) && !isHoveredSuggestion(s),
        ).length;
    });

    const filteredSuggestions = createMemo(() => {
        let filtered = filterSuggestionsByPickrate(
            baseFilteredSuggestions(),
            effectiveMinPickratePct(),
            {
                hoveredSlotKeys:
                    selection.team !== "opponent"
                        ? allyHoveredSlots()
                        : undefined,
                showOffMeta: showOffMeta(),
                searchActive: hasActiveSearch(),
            },
        );

        if (config.showFavouritesAtTop) {
            // Sort is normally in place, but then tanstack table does not see the update.
            filtered = [...filtered].sort((a, b) => {
                const aFav = isFavourite(a.championKey, a.role);
                const bFav = isFavourite(b.championKey, b.role);
                if (aFav && !bFav) {
                    return -1;
                } else if (!aFav && bFav) {
                    return 1;
                } else {
                    return 0;
                }
            });
        }

        if (config.unownedPlacement === "bottom") {
            filtered = [...filtered].sort((a, b) => {
                const aUnowned = !ownsChampion(a.championKey);
                const bUnowned = !ownsChampion(b.championKey);
                if (aUnowned && !bUnowned) {
                    return 1;
                } else if (!aUnowned && bUnowned) {
                    return -1;
                } else {
                    return 0;
                }
            });
        }

        return filtered;
    });

    // Role the champion in the selected slot is currently played in, so only
    // that row is highlighted instead of every role of the champion.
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

    const [previewPick, setPreviewPick] = createSignal<PreviewPick>();
    const [showPreview, setShowPreview] = createSignal(false);

    function openPreview(championKey: string, role: Role | undefined) {
        if (!selection.team) return;
        setPreviewPick({
            team: selection.team,
            index: selection.index,
            championKey,
            role,
        });
        setShowPreview(true);
    }

    const columns = createMemo<ColumnDef<Suggestion>[]>(() => [
        {
            id: "favourite",
            header: () => (
                <button
                    class="inline-flex group"
                    onClick={() => setFavouriteFilter(!favouriteFilter())}
                >
                    <Icon
                        path={star}
                        class="w-6 inline group-hover:opacity-80 transition duration-200 ease-out"
                        classList={{
                            "opacity-50": !favouriteFilter(),
                            "opacity-100!": favouriteFilter(),
                        }}
                    />
                </button>
            ),
            accessorFn: (suggestion) => suggestion,
            cell: (info) => (
                <div class="flex items-center justify-center">
                    <Show
                        when={isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        )}
                        fallback={
                            <Icon
                                path={starOutline}
                                class="w-6 opacity-0 group-hover/row:opacity-50 transition duration-200 ease-out group-hover/cell:opacity-80!"
                            />
                        }
                    >
                        <Icon
                            path={star}
                            class="w-6 opacity-50 group-hover/cell:opacity-80 transition duration-200 ease-out"
                        />
                    </Show>
                </div>
            ),

            meta: {
                headerClass: "w-1",
                onClickCell: (
                    e: MouseEvent,
                    info: CellContext<Suggestion, unknown>,
                ) => {
                    e.stopPropagation();
                    setFavourite(
                        info.row.original.championKey,
                        info.row.original.role,
                        !isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        ),
                    );
                },
            },
            enableSorting: false,
        },
        {
            header: "Role",
            accessorFn: (suggestion) => suggestion.role,
            cell: (info) => <RoleCell role={info.getValue<Role>()} />,
            meta: {
                headerClass: "w-1",
            },
            sortDescFirst: false,
        },
        {
            header: "Champion",
            accessorFn: (suggestion) => suggestion.championKey,
            cell: (info) => (
                <div class="flex items-center gap-2">
                    <ChampionCell championKey={info.getValue<string>()} />
                    <Show when={isHoveredSuggestion(info.row.original)}>
                        <HoverBadge />
                    </Show>
                    <Show when={isLowPickrate(info.row.original)}>
                        <span
                            class="text-[10px] font-body uppercase tracking-wide px-1.5 py-0.5 rounded bg-neutral-800 border border-white/10 text-neutral-400"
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
            ),
            sortingFn: (a, b, id) =>
                dataset()!.championData[
                    a.getValue<string>(id)
                ].name.localeCompare(
                    dataset()!.championData[b.getValue<string>(id)].name,
                ),
        },
        {
            id: "winrate",
            header: () => (
                <div class="flex items-center justify-end gap-1">
                    <span>Winrate</span>
                    <InfoTooltip content="Raw observed winrate of this champion in this role on the active dataset, before tier normalization, pickrate weighting, or draft context." />
                </div>
            ),
            accessorFn: (suggestion) =>
                suggestion.observedWinrate ?? suggestion.winrate ?? 0.5,
            cell: (info) => (
                <div
                    class={`flex justify-end ${getRatingClass(
                        winrateToRating(info.getValue<number>()),
                    )}`}
                    style={{ "font-variant-numeric": "tabular-nums" }}
                >
                    {formatPercentage(info.getValue<number>(), 2)}%
                </div>
            ),
            meta: {
                headerClass: "w-1",
            },
        },
        {
            id: "pickrate",
            header: () => (
                <div class="flex items-center justify-end gap-1">
                    <span>Pickrate</span>
                    <InfoTooltip content="Match pickrate of this champion in this role on the current patch. Combined with winrate to penalize low-pickrate OTP outliers." />
                </div>
            ),
            accessorFn: (suggestion) => suggestion.pickratePct ?? 0,
            cell: (info) => (
                <div
                    class="flex justify-end text-neutral-400"
                    style={{ "font-variant-numeric": "tabular-nums" }}
                >
                    {formatPercentage(info.getValue<number>() / 100, 1)}%
                </div>
            ),
            meta: {
                headerClass: "w-1",
            },
        },
        ...(config.showAdvancedWinrates
            ? ([
                  {
                      header: "Champions",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyChampionRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
                  {
                      header: "Matchups",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.matchupRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
                  {
                      header: "Duos",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyDuoRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
                  {
                      header: "Blind",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyBlindPickRating -
                          suggestion.draftResult.enemyBlindPickRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
              ] as ColumnDef<Suggestion>[])
            : []),
        {
            id: "draftScore",
            header: () => (
                <div class="flex items-center justify-end gap-1">
                    <span>Draft Score</span>
                    <InfoTooltip content="Tier-normalized Draft Score (50.00 = neutral tier average). Combines smooth log-odds base strength, damped matchups and synergies, and CVaR blind-pick risk. Hover a score for the full breakdown." />
                </div>
            ),
            accessorFn: (suggestion) => suggestion.draftResult.totalRating,
            cell: (info) => (
                <div
                    class="flex justify-end"
                    // @ts-ignore
                    use:tooltip={{
                        content: () => (
                            <ScoreBreakdownTooltip
                                draftScore={info.row.original.draftScore}
                                observedWinrate={
                                    info.row.original.observedWinrate
                                }
                                breakdown={info.row.original.breakdown}
                            />
                        ),
                    }}
                >
                    <RatingText rating={info.getValue<number>()} />
                </div>
            ),
        },
        {
            id: "actions",
            cell: (info) => (
                <button
                    tabIndex={-1}
                    onClick={(e) => {
                        e.stopPropagation();
                        openPreview(
                            info.row.original.championKey,
                            info.row.original.role,
                        );
                    }}
                    class="py-2"
                >
                    <Icon
                        path={informationCircle}
                        class="w-5 h-5 opacity-40 hover:opacity-80 transition duration-150 ease-in-out"
                    />
                </button>
            ),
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
            // Only replace the selected locked slot when explicitly filtering for its role;
            // otherwise route the pick into an open slot so locked picks aren't overwritten.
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

    return (
        <div class="flex flex-col flex-1 min-h-0">
            <Show when={effectiveMinPickratePct() > 0}>
                <div class="flex items-center justify-between gap-2 mb-2 text-xs font-body text-neutral-400">
                    <span>
                        <Show
                            when={hasActiveSearch()}
                            fallback={
                                <Show
                                    when={showOffMeta()}
                                    fallback={
                                        <>
                                            Showing ≥
                                            {effectiveMinPickratePct()}% PR (
                                            {hiddenOffMetaCount()} off-meta
                                            hidden)
                                        </>
                                    }
                                >
                                    Showing all picks (including &lt;
                                    {effectiveMinPickratePct()}% PR)
                                </Show>
                            }
                        >
                            Search active — including off-meta picks (&lt;
                            {effectiveMinPickratePct()}% PR)
                        </Show>
                    </span>
                    <button
                        type="button"
                        onClick={() => setShowOffMeta((v) => !v)}
                        class="px-2.5 py-0.5 rounded border text-xs uppercase tracking-wide transition"
                        classList={{
                            "bg-neutral-700 border-white/25 text-white":
                                showOffMeta(),
                            "bg-primary border-neutral-700 text-neutral-300 hover:bg-neutral-800":
                                !showOffMeta(),
                        }}
                    >
                        {showOffMeta() ? "Hide Off-Meta" : "Show Off-Meta"}
                    </button>
                </div>
            </Show>
            <Table
                class="flex-1 min-h-0"
                table={table}
                onClickRow={pick}
                rowClassName={(r) => {
                    const unownedClass = !ownsChampion(r.original.championKey)
                        ? "opacity-30"
                        : "";
                    if (isHoveredSuggestion(r.original)) {
                        return unownedClass
                            ? `${HOVER_ROW_CLASS} ${unownedClass}`
                            : HOVER_ROW_CLASS;
                    }
                    return isSelectedChampion(r.original)
                        ? "bg-neutral-800! shadow-[inset_3px_0_0_var(--color-neutral-300)]"
                        : unownedClass;
                }}
                rowContextMenu={(row) => (
                    <ChampionContextMenuContent
                        championKey={row.original.championKey}
                        role={row.original.role}
                        onAnalysis={
                            selection.team
                                ? () =>
                                      openPreview(
                                          row.original.championKey,
                                          row.original.role,
                                      )
                                : undefined
                        }
                    />
                )}
                id="draft-table"
            />
            <Dialog open={showPreview()} onOpenChange={setShowPreview}>
                <Show when={previewPick()} keyed>
                    {(pick) => (
                        <PreviewDraftAnalysisProvider pick={pick}>
                            <PreviewDialogContent pick={pick} />
                        </PreviewDraftAnalysisProvider>
                    )}
                </Show>
            </Dialog>
        </div>
    );
}
