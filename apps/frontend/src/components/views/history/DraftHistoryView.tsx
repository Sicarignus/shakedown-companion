import {
    For,
    Show,
    createEffect,
    createMemo,
    createSignal,
    onCleanup,
} from "solid-js";
import { Icon } from "solid-heroicons";
import {
    arrowDownTray,
    arrowTopRightOnSquare,
    clipboardDocument,
    trash,
} from "solid-heroicons/solid";
import {
    DraftHistoryEntry,
    DraftHistoryResult,
    DraftHistorySlot,
    computeDraftHistoryStats,
} from "@draftgap/core/src/draft/history";
import { formatSignedDelta } from "@draftgap/core/src/draft/analysis-view";
import {
    CanonicalLaneCell,
    ROLES,
    Role,
    SHORT_ROLE_LABELS,
    alignTeamToCanonicalSlots,
    displayNameByRole,
} from "@draftgap/core/src/models/Role";
import { winrateToRating } from "@draftgap/core/src/rating/ratings";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftHistory } from "../../../contexts/DraftHistoryContext";
import { useUser } from "../../../contexts/UserContext";
import { useMedia } from "../../../hooks/useMedia";
import { tooltip } from "../../../directives/tooltip";
import { formatPatch } from "../../../utils/strings";
import { championName } from "../../../utils/i18n";
import { getDeltaClass, getRatingClass } from "../../../utils/rating";
import {
    copyDraftCardPng,
    entryToDraftCardInput,
    saveDraftCardPng,
} from "../../../utils/draftCardCanvas";
import { cn } from "../../../utils/style";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { ScoreBreakdownTooltip } from "../../common/ScoreBreakdownTooltip";
import { buttonVariants } from "../../common/Button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "../../common/Dialog";
// eslint-disable-next-line
tooltip;

function formatEntryTimestamp(iso: string) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function resultBadgeLabel(result: DraftHistoryResult) {
    if (result === "win") return "WIN";
    if (result === "loss") return "LOSS";
    if (result === "pending") return "PENDING";
    return "—";
}

function resultBadgeClasses(result: DraftHistoryResult) {
    if (result === "win") {
        return "bg-emerald-500/20 text-emerald-300 border-emerald-500/50 hover:bg-emerald-500/30";
    }
    if (result === "loss") {
        return "bg-red-500/20 text-red-300 border-red-500/50 hover:bg-red-500/30";
    }
    if (result === "pending") {
        return "bg-amber-500/20 text-amber-200 border-amber-400/50 hover:bg-amber-500/30";
    }
    return "bg-neutral-800 text-neutral-400 border-white/15 hover:bg-neutral-700 hover:text-neutral-200";
}

function resultAccentBarClass(result: DraftHistoryResult) {
    if (result === "win") return "bg-emerald-500";
    if (result === "loss") return "bg-red-500";
    if (result === "pending") return "bg-amber-400";
    return "bg-neutral-600";
}

function formatHistoryBreakdownLine(entry: DraftHistoryEntry) {
    const parts = [
        `Base ${formatSignedDelta(entry.breakdown.base, 1)}`,
        `MU ${formatSignedDelta(entry.breakdown.matchups, 1)}`,
        `Duo ${formatSignedDelta(entry.breakdown.synergy, 1)}`,
    ];
    if (Math.abs(entry.breakdown.blindPick) >= 0.05) {
        parts.push(`Blind ${formatSignedDelta(entry.breakdown.blindPick, 1)}`);
    }
    return parts.join(" · ");
}

function HistoryLaneCell(props: {
    cell: CanonicalLaneCell<DraftHistorySlot> | undefined;
    laneRole: Role;
    team: "ally" | "opponent";
    onChangeRole: (slotIndex: number, role: Role) => void;
}) {
    const { dataset } = useDataset();
    const { config } = useUser();
    const [rolePickerOpen, setRolePickerOpen] = createSignal(false);
    let pickerRef: HTMLDivElement | undefined;

    createEffect(() => {
        if (!rolePickerOpen()) return;
        const onPointerDown = (e: PointerEvent) => {
            if (
                pickerRef &&
                e.target instanceof Node &&
                !pickerRef.contains(e.target)
            ) {
                setRolePickerOpen(false);
            }
        };
        window.addEventListener("pointerdown", onPointerDown, true);
        onCleanup(() =>
            window.removeEventListener("pointerdown", onPointerDown, true),
        );
    });

    const champ = () =>
        props.cell
            ? dataset()?.championData[props.cell.item.championKey]
            : undefined;
    const displayName = () => {
        if (!props.cell) return "";
        return champ()
            ? championName(champ()!, config)
            : props.cell.item.championKey;
    };

    const rowTintClass = () =>
        props.team === "ally"
            ? "bg-blue-500/[0.06] border-blue-500/20 hover:border-blue-400/40"
            : "bg-red-500/[0.06] border-red-500/20 hover:border-red-400/40";

    return (
        <Show
            when={props.cell}
            fallback={
                <div class="flex items-center justify-center rounded border border-dashed border-white/10 bg-[#121215]/70 px-2 py-2 min-h-[48px] text-[11px] font-body uppercase text-neutral-600">
                    —
                </div>
            }
        >
            {(cell) => (
                <div
                    ref={pickerRef}
                    class={cn(
                        "group relative flex items-center gap-2 rounded border px-2 py-1.5 min-w-0 min-h-[48px] transition-colors",
                        rowTintClass(),
                    )}
                >
                    <Show
                        when={champ()}
                        fallback={
                            <div class="w-8 h-8 rounded-sm bg-neutral-800 border border-white/10 flex items-center justify-center text-xs text-neutral-400 shrink-0">
                                ?
                            </div>
                        }
                    >
                        <ChampionIcon
                            championKey={cell().item.championKey}
                            size={34}
                            class="shrink-0 ring-1 ring-white/10"
                        />
                    </Show>
                    <div class="min-w-0 flex-1">
                        <div class="text-sm uppercase tracking-wide text-neutral-100 leading-tight break-words">
                            {displayName()}
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="Edit slot role"
                        class="p-1 rounded opacity-70 group-hover:opacity-100 hover:bg-neutral-800 border border-transparent hover:border-white/15 transition shrink-0"
                        onClick={(e) => {
                            e.stopPropagation();
                            setRolePickerOpen((v) => !v);
                        }}
                        // @ts-ignore
                        use:tooltip={{
                            content: () =>
                                cell().item.role !== undefined
                                    ? `${displayNameByRole[cell().item.role!]} — click to swap role`
                                    : `Assign role (${SHORT_ROLE_LABELS[props.laneRole]})`,
                        }}
                    >
                        <Show
                            when={cell().item.role !== undefined}
                            fallback={
                                <span class="text-[10px] font-body uppercase text-neutral-400 px-0.5">
                                    ?
                                </span>
                            }
                        >
                            <RoleIcon
                                role={cell().item.role!}
                                class="h-3.5 w-3.5 text-neutral-300"
                            />
                        </Show>
                    </button>
                    <Show when={rolePickerOpen()}>
                        <div class="absolute top-full right-0 mt-1 z-30 flex items-center gap-1 rounded-md bg-neutral-900 border border-white/20 p-1 shadow-xl">
                            <For each={ROLES}>
                                {(role) => (
                                    <button
                                        type="button"
                                        class={cn(
                                            "p-1 rounded hover:bg-neutral-700 transition",
                                            cell().item.role === role &&
                                                "bg-neutral-700 ring-1 ring-white/30",
                                        )}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setRolePickerOpen(false);
                                            props.onChangeRole(
                                                cell().originalIndex,
                                                role,
                                            );
                                        }}
                                        // @ts-ignore
                                        use:tooltip={{
                                            content: displayNameByRole[role],
                                        }}
                                    >
                                        <RoleIcon role={role} class="h-4 w-4" />
                                    </button>
                                )}
                            </For>
                        </div>
                    </Show>
                </div>
            )}
        </Show>
    );
}

function HistoryBansStrip(props: {
    bans: (string | null)[];
    team: "ally" | "opponent";
}) {
    const { dataset } = useDataset();
    const { config } = useUser();

    return (
        <div class="flex items-center gap-1.5">
            <span
                class={cn(
                    "text-[11px] uppercase tracking-wider font-semibold mr-1",
                    props.team === "ally"
                        ? "text-blue-400/80"
                        : "text-red-400/80",
                )}
            >
                {props.team === "ally" ? "Ally Bans" : "Enemy Bans"}
            </span>
            <For each={[0, 1, 2, 3, 4]}>
                {(i) => {
                    const key = () => props.bans[i];
                    const champ = () =>
                        key() ? dataset()?.championData[key()!] : undefined;
                    return (
                        <div
                            class={cn(
                                "relative w-6 h-6 rounded-sm overflow-hidden border bg-[#141416] flex items-center justify-center",
                                key()
                                    ? props.team === "ally"
                                        ? "border-blue-500/30"
                                        : "border-red-500/30"
                                    : "border-white/10",
                            )}
                            // @ts-ignore
                            use:tooltip={{
                                content: () =>
                                    champ()
                                        ? championName(champ()!, config)
                                        : "No ban",
                            }}
                        >
                            <Show
                                when={champ()}
                                fallback={
                                    <span class="text-[10px] text-neutral-600">
                                        –
                                    </span>
                                }
                            >
                                <ChampionIcon
                                    championKey={key()!}
                                    size={24}
                                    imgClass="opacity-65"
                                />
                            </Show>
                        </div>
                    );
                }}
            </For>
        </div>
    );
}

function HistoryCard(props: {
    entry: DraftHistoryEntry;
    busy: boolean;
    onToggleResult: () => void;
    onChangeRole: (
        team: "ally" | "opponent",
        slotIndex: number,
        role: Role,
    ) => void;
    onLoad: () => void;
    onCopyPng: () => void;
    onSavePng: () => void;
    onDelete: () => void;
}) {
    const allyAligned = createMemo(() =>
        alignTeamToCanonicalSlots(props.entry.allyTeam),
    );
    const enemyAligned = createMemo(() =>
        alignTeamToCanonicalSlots(props.entry.opponentTeam),
    );
    const scoreDelta = () => props.entry.draftScore - 50;

    return (
        <div class="relative bg-primary border border-neutral-700/80 rounded-lg pl-4 pr-4 py-3.5 flex flex-col gap-3">
            <div
                class={cn(
                    "absolute inset-y-0 left-0 w-1 rounded-l-lg",
                    resultAccentBarClass(props.entry.result),
                )}
            />

            {/* Header Row */}
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        class={cn(
                            "px-2.5 py-0.5 rounded border text-[11px] font-body font-bold uppercase tracking-wider transition",
                            resultBadgeClasses(props.entry.result),
                        )}
                        onClick={() => props.onToggleResult()}
                        // @ts-ignore
                        use:tooltip={{
                            content:
                                "Click to toggle match result (WIN / LOSS / —)",
                        }}
                    >
                        {resultBadgeLabel(props.entry.result)}
                    </button>
                    <span class="text-xs font-body text-neutral-400 tabular-nums">
                        {formatEntryTimestamp(props.entry.createdAt)}
                    </span>
                    <span class="px-2 py-0.5 rounded bg-neutral-800 border border-white/10 text-[11px] font-body uppercase text-neutral-300">
                        Patch {formatPatch(props.entry.patch)}
                    </span>
                    <span class="px-2 py-0.5 rounded bg-neutral-900 border border-white/10 text-[11px] font-body uppercase text-neutral-400">
                        {props.entry.source === "auto" ? "Auto" : "Manual"}
                    </span>
                </div>

                <div
                    class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 justify-end cursor-default"
                    // @ts-ignore
                    use:tooltip={{
                        content: () => (
                            <ScoreBreakdownTooltip
                                draftScore={props.entry.draftScore}
                                breakdown={props.entry.breakdown}
                                subtitle="Saved Draft Breakdown"
                            />
                        ),
                    }}
                >
                    <div class="flex items-baseline gap-2">
                        <span class="text-xs uppercase tracking-wider text-neutral-400">
                            Draft Score
                        </span>
                        <span
                            class={cn(
                                "text-2xl font-semibold tabular-nums leading-none",
                                getRatingClass(
                                    winrateToRating(
                                        props.entry.draftScore / 100,
                                    ),
                                ),
                            )}
                        >
                            {props.entry.draftScore.toFixed(2)}%
                        </span>
                        <span
                            class={cn(
                                "text-xs font-body font-semibold tabular-nums px-1.5 py-0.5 rounded bg-[#141416] border border-white/10",
                                getDeltaClass(scoreDelta(), 0.2),
                            )}
                        >
                            {formatSignedDelta(scoreDelta())}
                        </span>
                    </div>
                    <span class="text-[11px] font-body text-neutral-400 tabular-nums">
                        {formatHistoryBreakdownLine(props.entry)}
                    </span>
                </div>
            </div>

            {/* 5-Column Canonical Team Comparison Grid (TOP | JGL | MID | BOT | SUP) */}
            <div class="overflow-x-auto pb-0.5">
                <div class="min-w-[660px] flex flex-col gap-1.5">
                    {/* Role Header Row */}
                    <div class="grid grid-cols-[44px_repeat(5,minmax(0,1fr))] gap-1.5 items-center">
                        <div />
                        <For each={ROLES}>
                            {(role) => (
                                <div class="flex items-center justify-center gap-1.5 py-0.5 text-[11px] font-body font-semibold uppercase tracking-wider text-neutral-400">
                                    <RoleIcon
                                        role={role}
                                        class="h-3.5 w-3.5 opacity-80"
                                    />
                                    <span>{SHORT_ROLE_LABELS[role]}</span>
                                </div>
                            )}
                        </For>
                    </div>

                    {/* Ally Canonical Row */}
                    <div class="grid grid-cols-[44px_repeat(5,minmax(0,1fr))] gap-1.5 items-stretch">
                        <div class="flex items-center justify-center rounded border border-blue-500/25 bg-blue-500/10 text-[11px] font-header uppercase tracking-wider text-blue-300">
                            Ally
                        </div>
                        <For each={ROLES}>
                            {(role) => (
                                <HistoryLaneCell
                                    cell={allyAligned().lanes[role]}
                                    laneRole={role}
                                    team="ally"
                                    onChangeRole={(slotIdx, newRole) =>
                                        props.onChangeRole(
                                            "ally",
                                            slotIdx,
                                            newRole,
                                        )
                                    }
                                />
                            )}
                        </For>
                    </div>

                    {/* Enemy Canonical Row */}
                    <div class="grid grid-cols-[44px_repeat(5,minmax(0,1fr))] gap-1.5 items-stretch">
                        <div class="flex items-center justify-center rounded border border-red-500/25 bg-red-500/10 text-[11px] font-header uppercase tracking-wider text-red-300">
                            Enemy
                        </div>
                        <For each={ROLES}>
                            {(role) => (
                                <HistoryLaneCell
                                    cell={enemyAligned().lanes[role]}
                                    laneRole={role}
                                    team="opponent"
                                    onChangeRole={(slotIdx, newRole) =>
                                        props.onChangeRole(
                                            "opponent",
                                            slotIdx,
                                            newRole,
                                        )
                                    }
                                />
                            )}
                        </For>
                    </div>

                    <Show
                        when={
                            allyAligned().overflow.length > 0 ||
                            enemyAligned().overflow.length > 0
                        }
                    >
                        <div class="flex flex-wrap items-center gap-2 pt-1 text-xs font-body text-neutral-400">
                            <span class="text-[11px] uppercase tracking-wider text-neutral-500">
                                Unassigned / Extra:
                            </span>
                            <For each={allyAligned().overflow}>
                                {(cell) => (
                                    <div class="w-40">
                                        <HistoryLaneCell
                                            cell={cell}
                                            laneRole={Role.Top}
                                            team="ally"
                                            onChangeRole={(slotIdx, newRole) =>
                                                props.onChangeRole(
                                                    "ally",
                                                    slotIdx,
                                                    newRole,
                                                )
                                            }
                                        />
                                    </div>
                                )}
                            </For>
                            <For each={enemyAligned().overflow}>
                                {(cell) => (
                                    <div class="w-40">
                                        <HistoryLaneCell
                                            cell={cell}
                                            laneRole={Role.Top}
                                            team="opponent"
                                            onChangeRole={(slotIdx, newRole) =>
                                                props.onChangeRole(
                                                    "opponent",
                                                    slotIdx,
                                                    newRole,
                                                )
                                            }
                                        />
                                    </div>
                                )}
                            </For>
                        </div>
                    </Show>
                </div>
            </div>

            {/* Footer Row */}
            <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
                <div class="flex flex-wrap items-center gap-3">
                    <HistoryBansStrip bans={props.entry.allyBans} team="ally" />
                    <div class="hidden sm:block h-4 w-px bg-white/10" />
                    <HistoryBansStrip
                        bans={props.entry.opponentBans}
                        team="opponent"
                    />
                </div>

                <div class="flex flex-wrap items-center gap-2 ml-auto">
                    <button
                        type="button"
                        class={cn(
                            buttonVariants({ variant: "secondary" }),
                            "px-2.5 py-1 text-xs gap-1.5",
                        )}
                        onClick={() => props.onLoad()}
                    >
                        <Icon
                            path={arrowTopRightOnSquare}
                            class="w-3.5 h-3.5"
                        />
                        Load into Analysis
                    </button>
                    <button
                        type="button"
                        disabled={props.busy}
                        class={cn(
                            buttonVariants({ variant: "secondary" }),
                            "px-2.5 py-1 text-xs gap-1.5 disabled:opacity-50",
                        )}
                        onClick={() => props.onCopyPng()}
                    >
                        <Icon path={clipboardDocument} class="w-3.5 h-3.5" />
                        Copy PNG
                    </button>
                    <button
                        type="button"
                        disabled={props.busy}
                        class={cn(
                            buttonVariants({ variant: "secondary" }),
                            "px-2.5 py-1 text-xs gap-1.5 disabled:opacity-50",
                        )}
                        onClick={() => props.onSavePng()}
                    >
                        <Icon path={arrowDownTray} class="w-3.5 h-3.5" />
                        Save PNG
                    </button>
                    <button
                        type="button"
                        aria-label="Delete draft entry"
                        class="p-1.5 rounded border border-white/10 bg-neutral-900 text-neutral-400 hover:text-red-300 hover:border-red-500/40 hover:bg-red-950/40 transition"
                        onClick={() => props.onDelete()}
                    >
                        <Icon path={trash} class="w-4 h-4" />
                    </button>
                </div>
            </div>
        </div>
    );
}

export default function DraftHistoryView() {
    const { dataset } = useDataset();
    const { config } = useUser();
    const { isDesktop } = useMedia();
    const {
        entries,
        toggleEntryResult,
        updateEntrySlotRole,
        deleteEntry,
        clearAllHistory,
        loadEntryIntoAnalysis,
    } = useDraftHistory();

    const [confirmClearOpen, setConfirmClearOpen] = createSignal(false);
    const [busyEntryId, setBusyEntryId] = createSignal<string | undefined>();

    const stats = createMemo(() => computeDraftHistoryStats(entries()));

    const handleCopyPng = async (entry: DraftHistoryEntry) => {
        const currDataset = dataset();
        if (!currDataset) return;
        setBusyEntryId(entry.id);
        try {
            await copyDraftCardPng(
                entryToDraftCardInput(entry),
                currDataset,
                config,
                isDesktop,
            );
        } finally {
            setBusyEntryId(undefined);
        }
    };

    const handleSavePng = async (entry: DraftHistoryEntry) => {
        const currDataset = dataset();
        if (!currDataset) return;
        setBusyEntryId(entry.id);
        try {
            await saveDraftCardPng(
                entryToDraftCardInput(entry),
                currDataset,
                config,
                isDesktop,
            );
        } finally {
            setBusyEntryId(undefined);
        }
    };

    return (
        <div class="flex flex-col gap-4 max-w-7xl mx-auto">
            <div class="flex flex-wrap items-center justify-between gap-3 bg-primary border border-neutral-700/80 rounded-lg px-4 py-3">
                <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <div>
                        <h2 class="text-2xl uppercase tracking-wide leading-none text-neutral-100">
                            Draft History
                        </h2>
                        <p class="text-xs font-body text-neutral-400 mt-1">
                            {entries().length} saved{" "}
                            {entries().length === 1 ? "draft" : "drafts"}
                            {" · "}
                            Auto-saves locked 5v5 matches when launching
                        </p>
                    </div>

                    <Show when={stats().overall.totalDecided > 0}>
                        <div class="flex flex-wrap items-center gap-3 text-sm font-body">
                            <div class="px-3 py-1 rounded bg-[#141416] border border-white/10 text-neutral-200 tabular-nums">
                                <span class="text-neutral-400 uppercase text-xs mr-1.5 font-header tracking-wider">
                                    Record:
                                </span>
                                <span class="font-semibold text-white">
                                    {stats().overall.wins}W -{" "}
                                    {stats().overall.losses}L
                                </span>{" "}
                                <span class="text-neutral-400">
                                    ({stats().overall.winratePct.toFixed(0)}%)
                                </span>
                            </div>

                            <Show when={stats().aboveOrEqual50.totalDecided > 0}>
                                <div class="px-3 py-1 rounded bg-[#141416] border border-white/10 text-neutral-300 tabular-nums">
                                    <span class="text-blue-400 uppercase text-xs mr-1.5 font-header tracking-wider">
                                        Score ≥ 50:
                                    </span>
                                    {stats().aboveOrEqual50.wins}W -{" "}
                                    {stats().aboveOrEqual50.losses}L (
                                    {stats().aboveOrEqual50.winratePct.toFixed(
                                        0,
                                    )}
                                    %)
                                </div>
                            </Show>

                            <Show when={stats().below50.totalDecided > 0}>
                                <div class="px-3 py-1 rounded bg-[#141416] border border-white/10 text-neutral-300 tabular-nums">
                                    <span class="text-red-400 uppercase text-xs mr-1.5 font-header tracking-wider">
                                        Score &lt; 50:
                                    </span>
                                    {stats().below50.wins}W -{" "}
                                    {stats().below50.losses}L (
                                    {stats().below50.winratePct.toFixed(0)}%)
                                </div>
                            </Show>
                        </div>
                    </Show>
                </div>

                <Show when={entries().length > 0}>
                    <button
                        type="button"
                        class={cn(
                            buttonVariants({ variant: "secondary" }),
                            "px-3 py-1.5 text-sm text-red-300 border-red-500/30 hover:bg-red-950/50",
                        )}
                        onClick={() => setConfirmClearOpen(true)}
                    >
                        <Icon path={trash} class="w-4 h-4 mr-1.5" />
                        Clear All
                    </button>
                </Show>
            </div>

            <Dialog open={confirmClearOpen()} onOpenChange={setConfirmClearOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Clear Draft History</DialogTitle>
                        <DialogDescription>
                            Remove all {entries().length} saved draft entries
                            from local storage? This cannot be undone.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter class="gap-2 mt-2">
                        <button
                            type="button"
                            class={cn(
                                buttonVariants({ variant: "secondary" }),
                                "px-4 py-1.5 text-base",
                            )}
                            onClick={() => setConfirmClearOpen(false)}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            class="uppercase inline-flex items-center justify-center rounded-md px-4 py-1.5 text-base font-medium bg-red-600 hover:bg-red-500 text-white transition"
                            onClick={() => {
                                setConfirmClearOpen(false);
                                void clearAllHistory();
                            }}
                        >
                            Delete All
                        </button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Show
                when={entries().length > 0}
                fallback={
                    <div class="bg-primary border border-neutral-700/70 rounded-lg px-6 py-12 text-center">
                        <div class="text-2xl uppercase text-neutral-300">
                            No saved drafts yet
                        </div>
                        <p class="text-sm font-body text-neutral-400 max-w-md mx-auto mt-2">
                            Completed 5v5 Champ Select drafts save automatically
                            when a match starts (and update Win/Loss when it
                            ends). You can also click{" "}
                            <span class="text-neutral-200 font-semibold">
                                Save Draft
                            </span>{" "}
                            in Draft Analysis anytime.
                        </p>
                    </div>
                }
            >
                <div class="flex flex-col gap-3">
                    <For each={entries()}>
                        {(entry) => (
                            <HistoryCard
                                entry={entry}
                                busy={busyEntryId() === entry.id}
                                onToggleResult={() =>
                                    void toggleEntryResult(entry.id)
                                }
                                onChangeRole={(team, slotIdx, role) =>
                                    void updateEntrySlotRole(
                                        entry.id,
                                        team,
                                        slotIdx,
                                        role,
                                    )
                                }
                                onLoad={() => loadEntryIntoAnalysis(entry)}
                                onCopyPng={() => void handleCopyPng(entry)}
                                onSavePng={() => void handleSavePng(entry)}
                                onDelete={() => void deleteEntry(entry.id)}
                            />
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );
}
