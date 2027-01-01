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
import { chevronRight } from "solid-heroicons/solid";
import {
    createEffect,
    createMemo,
    createSignal,
    For,
    JSXElement,
    on,
    Show,
} from "solid-js";
import { formatSignedDelta } from "@shakedown/core/src/draft/analysis-view";
import {
    BanPrimaryDriver,
    BanRoleThreat,
    BanSuggestion,
} from "@shakedown/core/src/draft/bans";
import { displayNameByRole, Role } from "@shakedown/core/src/models/Role";
import { useDraft } from "../../contexts/DraftContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { createTableKeyboardNavigation } from "../../hooks/createTableKeyboardNavigation";
import { championMatchesSearch } from "../../utils/search";
import { cn } from "../../utils/style";
import { focusSearch } from "./Search";
import { createMustSelectToast } from "../../utils/toast";
import { formatPercentage } from "../../utils/rating";
import { tooltip } from "../../directives/tooltip";
import { ContextMenu, ContextMenuTrigger } from "../common/ContextMenu";
import ChampionCell from "../common/ChampionCell";
import { ChampionIcon } from "../icons/ChampionIcon";
import { RoleIcon } from "../icons/roles/RoleIcon";
import { ChampionContextMenuContent } from "./ChampionContextMenu";
import {
    ChampionDetailBreakdown,
    type DetailPairItem,
} from "./ChampionDetailBreakdown";
// eslint-disable-next-line
tooltip;

const DISPLAY_EPSILON = 0.00005;
const DRIVER_BREAKDOWN_EPSILON = 0.05;

function formatPoints(value: number) {
    const sign =
        value > DISPLAY_EPSILON ? "+" : value < -DISPLAY_EPSILON ? "-" : "";
    return `${sign}${formatPercentage(Math.abs(value))}`;
}

function pointsClass(value: number) {
    if (value > DISPLAY_EPSILON) return "text-winrate-good";
    if (value < -DISPLAY_EPSILON) return "text-winrate-meh";
    return "text-neutral-400";
}

function HeaderWithTooltip(props: { label: string; tooltip: JSXElement }) {
    return (
        <span
            // @ts-ignore
            use:tooltip={{ content: props.tooltip }}
        >
            {props.label}
        </span>
    );
}

function buildBreakdownParts(
    threat: BanRoleThreat | undefined,
    isAllyBanning: boolean,
) {
    const b = threat?.breakdown;
    if (!b) return [];
    const parts: string[] = [];
    if (Math.abs(b.base) >= DRIVER_BREAKDOWN_EPSILON) {
        parts.push(`Base ${formatSignedDelta(b.base, 1)}`);
    }
    if (Math.abs(b.matchups) >= DRIVER_BREAKDOWN_EPSILON) {
        const label = isAllyBanning ? "vs Ally" : "vs Enemy";
        parts.push(`${label} ${formatSignedDelta(b.matchups, 1)}`);
    }
    if (Math.abs(b.synergy) >= DRIVER_BREAKDOWN_EPSILON) {
        const label = isAllyBanning ? "w/ Enemy" : "w/ Ally";
        parts.push(`${label} ${formatSignedDelta(b.synergy, 1)}`);
    }
    if (Math.abs(b.blindPick) >= DRIVER_BREAKDOWN_EPSILON) {
        parts.push(`Blind ${formatSignedDelta(b.blindPick, 1)}`);
    }
    return parts;
}

function CounterSummaryText(props: {
    counters: BanPrimaryDriver[];
    champName: (key: string) => string;
    includeImpact?: boolean;
}) {
    const first = () => props.counters[0]!;
    const second = () => props.counters[1];
    const extraCount = () => props.counters.length - 1;

    return (
        <>
            <Show
                when={props.counters.length === 1}
                fallback={
                    <Show
                        when={props.counters.length === 2 && second()}
                        fallback={
                            <>
                                {`Counters ${props.champName(first().targetChampionKey)} +${extraCount()}`}
                            </>
                        }
                    >
                        {`Counters ${props.champName(first().targetChampionKey)}, ${props.champName(second()!.targetChampionKey)}`}
                    </Show>
                }
            >
                {`Counters ${props.champName(first().targetChampionKey)}`}
                <Show when={first().isHovered}>
                    <span class="text-zinc-500"> · hover</span>
                </Show>
            </Show>
            <Show when={props.includeImpact}>
                <span class="text-zinc-400">
                    {` (${formatSignedDelta(first().impactPct, 1)})`}
                </span>
            </Show>
        </>
    );
}

function BanChampionCell(props: {
    championKey: string;
    threat: BanRoleThreat;
}) {
    const { dataset } = useDataset();
    const champName = (key: string) =>
        dataset()?.championData[key]?.name ?? key;

    const counters = () => props.threat.topCounters ?? [];
    const syn = () => props.threat.topSynergy;
    const hasReason = () => counters().length > 0 || Boolean(syn());

    return (
        <Show
            when={hasReason()}
            fallback={<ChampionCell championKey={props.championKey} />}
        >
            <div class="flex items-center gap-2.5 min-w-0">
                <ChampionIcon championKey={props.championKey} size={34} />
                <div class="flex flex-col min-w-0 leading-tight">
                    <span class="text-sm font-medium text-gray-100 truncate leading-tight">
                        {champName(props.championKey)}
                    </span>
                    <span class="text-[11px] leading-tight text-zinc-400 truncate">
                        <Show
                            when={counters().length > 0 && syn()}
                            fallback={
                                <Show
                                    when={counters().length > 0}
                                    fallback={
                                        <Show when={syn()}>
                                            {(s) => (
                                                <>
                                                    {`Synergy w/ ${champName(s().targetChampionKey)}`}
                                                </>
                                            )}
                                        </Show>
                                    }
                                >
                                    <CounterSummaryText
                                        counters={counters()}
                                        champName={champName}
                                    />
                                </Show>
                            }
                        >
                            <Show
                                when={counters().length === 1}
                                fallback={
                                    <>
                                        {`Counters ${champName(counters()[0]!.targetChampionKey)} +${counters().length - 1}`}
                                    </>
                                }
                            >
                                {`Counters ${champName(counters()[0]!.targetChampionKey)}`}
                                <Show when={counters()[0]!.isHovered}>
                                    <span class="text-zinc-500"> · hover</span>
                                </Show>
                            </Show>
                            {` · w/ ${champName(syn()!.targetChampionKey)}`}
                        </Show>
                    </span>
                </div>
            </div>
        </Show>
    );
}

function ThreatBreakdown(props: {
    threats: BanRoleThreat[];
    isAllyBanning: boolean;
}) {
    const { dataset } = useDataset();
    const champName = (key: string) =>
        dataset()?.championData[key]?.name ?? key;

    const main = () => props.threats[0];
    const counters = () => main()?.topCounters ?? [];
    const syn = () => main()?.topSynergy;
    const breakdownParts = () =>
        buildBreakdownParts(main(), props.isAllyBanning);
    const hasTopLine = () => counters().length > 0 || Boolean(syn());
    const hasFooter = () => breakdownParts().length > 0 || hasTopLine();

    return (
        <div class="flex flex-col gap-1.5 text-xs font-body normal-case tabular-nums min-w-[260px]">
            <span class="text-zinc-400">
                Expected enemy Draft Score removed by role
            </span>
            <For each={props.threats}>
                {(t) => (
                    <div class="flex items-center gap-2.5">
                        <RoleIcon role={t.role} class="h-4 w-4 shrink-0" />
                        <span class="flex-1 min-w-20 whitespace-nowrap text-zinc-200">
                            {displayNameByRole[t.role]}
                            <Show when={t.openProbability < 0.995}>
                                <span class="text-zinc-500 font-normal">
                                    {` (${Math.round(t.openProbability * 100)}% open)`}
                                </span>
                            </Show>
                        </span>
                        <span class="w-16 text-right text-zinc-400 shrink-0">
                            {formatPercentage(t.probability, 1)}% pick
                        </span>
                        <span
                            class={`w-12 text-right shrink-0 ${pointsClass(t.delta)}`}
                        >
                            {formatPoints(t.delta)}
                        </span>
                        <span
                            class={`w-12 text-right shrink-0 ${pointsClass(Math.max(0, t.threat))}`}
                        >
                            {formatPoints(Math.max(0, t.threat))}
                        </span>
                    </div>
                )}
            </For>
            <Show when={hasFooter()}>
                <div class="border-t border-white/10 pt-1.5 mt-0.5 flex flex-col gap-0.5 text-[11px]">
                    <Show when={breakdownParts().length > 0}>
                        <span class="text-zinc-400">
                            {breakdownParts().join(" · ")}
                        </span>
                    </Show>
                    <Show when={hasTopLine()}>
                        <span class="text-zinc-300">
                            Top:{" "}
                            <Show when={counters().length > 0}>
                                <CounterSummaryText
                                    counters={counters()}
                                    champName={champName}
                                    includeImpact
                                />
                            </Show>
                            <Show when={counters().length > 0 && syn()}>
                                {" · "}
                            </Show>
                            <Show when={syn()}>
                                {(s) => (
                                    <>
                                        {`Synergy w/ ${champName(s().targetChampionKey)}`}
                                        <span class="text-zinc-400">
                                            {` (${formatSignedDelta(s().impactPct, 1)})`}
                                        </span>
                                    </>
                                )}
                            </Show>
                        </span>
                    </Show>
                </div>
            </Show>
        </div>
    );
}

function BanRowBreakdown(props: {
    suggestion: BanSuggestion;
    isAllyBanning: boolean;
    onRoleChange?: () => void;
}) {
    const [selectedRole, setSelectedRole] = createSignal<Role | undefined>(
        undefined,
    );

    const activeThreat = createMemo(() => {
        const chosen = selectedRole();
        return (
            (chosen !== undefined
                ? props.suggestion.threats.find((t) => t.role === chosen)
                : undefined) ?? props.suggestion.threats[0]!
        );
    });

    const matchups = createMemo<DetailPairItem[]>(() =>
        (activeThreat().matchups ?? []).map((m) => ({
            championKey: m.championKey,
            role: m.role,
            delta: m.deltaPct,
            games: m.games,
            isHovered: m.isHovered,
            ...(m.roleWeights ? { roleWeights: m.roleWeights } : {}),
        })),
    );

    const synergies = createMemo<DetailPairItem[]>(() =>
        (activeThreat().synergies ?? []).map((s) => ({
            championKey: s.championKey,
            role: s.role,
            delta: s.deltaPct,
            games: s.games,
            ...(s.roleWeights ? { roleWeights: s.roleWeights } : {}),
        })),
    );

    const breakdown = createMemo(
        () =>
            activeThreat().breakdown ?? {
                base: 0,
                matchups: 0,
                synergy: 0,
                blindPick: 0,
            },
    );

    return (
        <ChampionDetailBreakdown
            mode="ban"
            targetTeam={props.isAllyBanning ? "opponent" : "ally"}
            championKey={props.suggestion.championKey}
            role={activeThreat().role}
            pickrate={activeThreat().probability}
            scoreDelta={activeThreat().delta}
            banValue={Math.max(0, activeThreat().threat)}
            banRoleTabs={
                props.suggestion.threats.length > 1
                    ? {
                          roles: props.suggestion.threats.map((t) => ({
                              role: t.role,
                              openProbability: t.openProbability,
                          })),
                          activeRole: activeThreat().role,
                          onSelectRole: (role) => {
                              setSelectedRole(role);
                              props.onRoleChange?.();
                          },
                      }
                    : undefined
            }
            breakdown={breakdown()}
            matchups={matchups()}
            synergies={synergies()}
        />
    );
}

const ROLE_ICON_SIZE = 32;

function ThreatRoles(props: { roles: Role[] }) {
    const secondaryRoles = () => props.roles.slice(1);
    const secondarySize = () =>
        ROLE_ICON_SIZE / Math.max(2, secondaryRoles().length);

    return (
        <div class="flex items-center gap-0.5">
            <RoleIcon
                role={props.roles[0]!}
                style={{ height: `${ROLE_ICON_SIZE}px` }}
            />
            <Show when={secondaryRoles().length > 0}>
                <div
                    class="flex flex-col justify-center"
                    style={{ height: `${ROLE_ICON_SIZE}px` }}
                >
                    <For each={secondaryRoles()}>
                        {(role) => (
                            <RoleIcon
                                role={role}
                                class="opacity-75"
                                style={{ height: `${secondarySize()}px` }}
                            />
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );
}

const GRID_TEMPLATE_COLUMNS =
    "52px minmax(180px, 1.5fr) 88px 84px 96px 36px";

export default function BanTable() {
    const { dataset } = useDataset();
    const { selection, select, banChampion } = useDraft();
    const { search } = useDraftFilters();
    const { banSuggestions } = useDraftSuggestions();

    const [expandedKey, setExpandedKey] = createSignal<string | undefined>();

    const filteredSuggestions = createMemo(() => {
        let filtered = banSuggestions();

        if (search()) {
            filtered = filtered.filter((s) =>
                championMatchesSearch(
                    dataset()!.championData[s.championKey],
                    search(),
                ),
            );
        }

        return filtered;
    });

    createEffect(
        on(
            () => selection.team,
            () => {
                setExpandedKey(undefined);
            },
        ),
    );

    createEffect(() => {
        const current = expandedKey();
        if (
            current &&
            !filteredSuggestions().some((s) => s.championKey === current)
        ) {
            setExpandedKey(undefined);
        }
    });

    const toggleExpanded = (championKey: string) => {
        setExpandedKey((curr) => (curr === championKey ? undefined : championKey));
    };

    const mainThreat = (suggestion: BanSuggestion) => suggestion.threats[0]!;

    const columns: ColumnDef<BanSuggestion>[] = [
        {
            id: "role",
            header: "Roles",
            accessorFn: (suggestion) => mainThreat(suggestion).role,
            sortDescFirst: false,
        },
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
            id: "pickrate",
            header: "Pickrate",
            accessorFn: (suggestion) => mainThreat(suggestion).probability,
        },
        {
            id: "delta",
            header: "Score Δ",
            accessorFn: (suggestion) => mainThreat(suggestion).delta,
        },
        {
            id: "score",
            header: "Ban Value",
            accessorFn: (suggestion) => suggestion.score,
        },
    ];

    const [sorting, setSorting] = createSignal<SortingState>([]);
    const table = createSolidTable({
        get data() {
            return filteredSuggestions();
        },
        columns,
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
        estimateSize: () => 52,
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
                (entry): entry is { vIndex: number; row: Row<BanSuggestion> } =>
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

    function ban(row: Row<BanSuggestion>, e: MouseEvent | KeyboardEvent) {
        if (!selection.team) {
            createMustSelectToast();
            return;
        }

        banChampion(selection.team, selection.index, row.original.championKey);

        if (e instanceof KeyboardEvent) {
            focusSearch();
        }
    }

    createTableKeyboardNavigation("ban-table", (team) =>
        select(team, undefined, { type: "ban" }),
    );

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
        <div id="ban-table" class="flex flex-col flex-1 min-h-0">
            <div class="rounded-lg border border-white/[0.06] bg-[#101218] overflow-hidden flex flex-col flex-1 min-h-0">
                <div
                    ref={(el) => {
                        scrollEl = el;
                    }}
                    class="overflow-auto flex-1 min-h-0 [overflow-anchor:none]"
                >
                    <div class="min-w-[536px]">
                    {/* Sticky Header */}
                    <div
                        role="row"
                        class="sticky top-0 z-20 grid items-center bg-[#101218] border-b border-white/[0.06] h-9 text-xs font-medium select-none"
                        style={{
                            "grid-template-columns": GRID_TEMPLATE_COLUMNS,
                        }}
                    >
                        <button
                            type="button"
                            onClick={() => toggleColumnSort("role")}
                            class={cn(
                                "flex items-center gap-1 pl-3 pr-1 h-full text-left transition-colors whitespace-nowrap",
                                getSortIndicator("role")
                                    ? "text-gray-100"
                                    : "text-zinc-400 hover:text-zinc-200",
                            )}
                        >
                            <HeaderWithTooltip
                                label="Roles"
                                tooltip="Roles in which banning this champion removes enemy Draft Score, main role first. The other columns are for the main role"
                            />
                            <Show when={getSortIndicator("role")}>
                                {(arrow) => (
                                    <span class="text-[10px] leading-none">
                                        {arrow()}
                                    </span>
                                )}
                            </Show>
                        </button>

                        <button
                            type="button"
                            onClick={() => toggleColumnSort("champion")}
                            class={cn(
                                "flex items-center gap-1.5 px-2 h-full text-left transition-colors whitespace-nowrap",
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
                            onClick={() => toggleColumnSort("pickrate")}
                            class={cn(
                                "flex items-center justify-end gap-1 px-2 h-full text-right transition-colors whitespace-nowrap",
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
                            <HeaderWithTooltip
                                label="Pickrate"
                                tooltip="Chance the enemy picks this champion in this role, based on pickrate"
                            />
                        </button>

                        <button
                            type="button"
                            onClick={() => toggleColumnSort("delta")}
                            class={cn(
                                "flex items-center justify-end gap-1 px-2 h-full text-right transition-colors whitespace-nowrap",
                                getSortIndicator("delta")
                                    ? "text-gray-100"
                                    : "text-zinc-400 hover:text-zinc-200",
                            )}
                        >
                            <Show when={getSortIndicator("delta")}>
                                {(arrow) => (
                                    <span class="text-[10px] leading-none">
                                        {arrow()}
                                    </span>
                                )}
                            </Show>
                            <HeaderWithTooltip
                                label="Score Δ"
                                tooltip="Enemy Draft Score with this champion compared to their expected Draft Score in this role"
                            />
                        </button>

                        <button
                            type="button"
                            onClick={() => toggleColumnSort("score")}
                            class={cn(
                                "flex items-center justify-end gap-1 px-2 h-full text-right transition-colors whitespace-nowrap",
                                getSortIndicator("score")
                                    ? "text-gray-100"
                                    : "text-zinc-400 hover:text-zinc-200",
                            )}
                        >
                            <Show when={getSortIndicator("score")}>
                                {(arrow) => (
                                    <span class="text-[10px] leading-none">
                                        {arrow()}
                                    </span>
                                )}
                            </Show>
                            <HeaderWithTooltip
                                label="Ban Value"
                                tooltip="Expected enemy Draft Score removed by banning this champion: how much better it scores in this draft than their alternatives, weighted by how likely they pick it"
                            />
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
                                    const threat = () => mainThreat(s);
                                    const isExpanded = () =>
                                        expandedKey() === s.championKey;

                                    let wrapperEl: HTMLDivElement | undefined;
                                    createEffect(() => {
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
                                                    class="group/row grid items-center h-[52px] text-sm tabular-nums transition-colors duration-150 cursor-pointer outline-none hover:bg-[#171A23] focus-visible:bg-[#171A23]"
                                                    style={{
                                                        "grid-template-columns":
                                                            GRID_TEMPLATE_COLUMNS,
                                                    }}
                                                    onClick={(e: MouseEvent) =>
                                                        ban(row, e)
                                                    }
                                                    onKeyDown={(
                                                        e: KeyboardEvent,
                                                    ) => {
                                                        if (e.key === "Enter") {
                                                            ban(row, e);
                                                        }
                                                    }}
                                                >
                                                    {/* 1. Roles */}
                                                    <div class="pl-3 pr-1 flex items-center">
                                                        <ThreatRoles
                                                            roles={s.threats.map(
                                                                (t) => t.role,
                                                            )}
                                                        />
                                                    </div>

                                                    {/* 2. Champion */}
                                                    <div class="px-2 min-w-0">
                                                        <BanChampionCell
                                                            championKey={
                                                                s.championKey
                                                            }
                                                            threat={threat()}
                                                        />
                                                    </div>

                                                    {/* 3. Pickrate */}
                                                    <div class="px-2 text-right text-zinc-400 tabular-nums">
                                                        {formatPercentage(
                                                            threat()
                                                                .probability,
                                                            1,
                                                        )}
                                                        %
                                                    </div>

                                                    {/* 4. Score Δ */}
                                                    <div
                                                        class={`px-2 text-right tabular-nums ${pointsClass(threat().delta)}`}
                                                    >
                                                        {formatPoints(
                                                            threat().delta,
                                                        )}
                                                    </div>

                                                    {/* 5. Ban value */}
                                                    <div
                                                        class={`px-2 text-right tabular-nums ${pointsClass(s.score)}`}
                                                    >
                                                        <span
                                                            // @ts-ignore
                                                            use:tooltip={{
                                                                content: () => (
                                                                    <ThreatBreakdown
                                                                        threats={
                                                                            s.threats
                                                                        }
                                                                        isAllyBanning={
                                                                            selection.team ===
                                                                            "ally"
                                                                        }
                                                                    />
                                                                ),
                                                            }}
                                                        >
                                                            {formatPoints(
                                                                s.score,
                                                            )}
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
                                                    role={threat().role}
                                                    onToggleBreakdown={() =>
                                                        toggleExpanded(
                                                            s.championKey,
                                                        )
                                                    }
                                                />
                                            </ContextMenu>

                                            <Show when={isExpanded()}>
                                                <BanRowBreakdown
                                                    suggestion={s}
                                                    isAllyBanning={
                                                        selection.team ===
                                                        "ally"
                                                    }
                                                    onRoleChange={() => {
                                                        queueMicrotask(() => {
                                                            if (
                                                                wrapperEl?.isConnected
                                                            ) {
                                                                rowVirtualizer.measureElement(
                                                                    wrapperEl,
                                                                );
                                                            }
                                                        });
                                                    }}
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
        </div>
    );
}
