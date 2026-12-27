import {
    For,
    Show,
    createEffect,
    createMemo,
    createSignal,
    on,
    onCleanup,
} from "solid-js";
import { Portal } from "solid-js/web";
import { Icon } from "solid-heroicons";
import {
    arrowTopRightOnSquare,
    trash,
} from "solid-heroicons/solid";
import {
    DraftHistoryEntry,
    DraftHistoryResult,
    DraftHistorySlot,
    computeDraftHistoryStats,
} from "@shakedown/core/src/draft/history";
import { formatSignedDelta } from "@shakedown/core/src/draft/analysis-view";
import {
    CanonicalLaneCell,
    ROLES,
    Role,
    SHORT_ROLE_LABELS,
    alignTeamToCanonicalSlots,
    displayNameByRole,
} from "@shakedown/core/src/models/Role";
import { winrateToRating } from "@shakedown/core/src/rating/ratings";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftHistory } from "../../../contexts/DraftHistoryContext";
import { useGameMode } from "../../../contexts/GameModeContext";
import type { AppDraftHistoryEntry } from "../../../types/Aram";
import {
    computeArenaPlacementStats,
    computeSimpleWinLossStats,
    getHistoryEntryMode,
} from "../../../utils/historyMode";
import { formatArenaPlacementOrdinal } from "../../../utils/arena";
import { useMedia } from "../../../hooks/useMedia";
import { tooltip } from "../../../directives/tooltip";
import { formatPatch } from "../../../utils/strings";
import { getRatingClass } from "../../../utils/rating";
import {
    copyDraftCardPng,
    entryToDraftCardInput,
    saveDraftCardPng,
} from "../../../utils/draftCardCanvas";
import { cn } from "../../../utils/style";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { ScoreBreakdownTooltip } from "../../common/ScoreBreakdownTooltip";
import { CopyPngButton, SavePngButton } from "../../common/PngActionButtons";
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
    if (result === "win") return "Win";
    if (result === "loss") return "Loss";
    if (result === "pending") return "Pending";
    return "Unmarked";
}

function resultBadgeClasses(result: DraftHistoryResult) {
    if (result === "win") {
        return "bg-emerald-500/12 text-emerald-400 border-emerald-500/25 hover:bg-emerald-500/20";
    }
    if (result === "loss") {
        return "bg-rose-500/12 text-rose-400 border-rose-500/25 hover:bg-rose-500/20";
    }
    if (result === "pending") {
        return "bg-amber-400/10 text-amber-300 border-amber-400/25 hover:bg-amber-400/20";
    }
    return "bg-[#171A23] text-zinc-400 border-white/[0.08] hover:bg-[#1F2430] hover:text-zinc-200";
}

function resultLeftBorderClass(result: DraftHistoryResult) {
    if (result === "win") return "border-l-[3px] border-l-emerald-500";
    if (result === "loss") return "border-l-[3px] border-l-rose-500";
    if (result === "pending") return "border-l-[3px] border-l-amber-400";
    return "border-l-[3px] border-l-zinc-600";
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

const HISTORY_PAGE_SIZE = 20;
const ROLE_PICKER_WIDTH = 178;
const ROLE_PICKER_HEIGHT = 40;

function HistoryLaneCell(props: {
    cell: CanonicalLaneCell<DraftHistorySlot> | undefined;
    laneRole: Role;
    team: "ally" | "opponent";
    isSelf?: boolean;
    onChangeRole: (slotIndex: number, role: Role) => void;
}) {
    const { dataset } = useDataset();
    const [rolePickerOpen, setRolePickerOpen] = createSignal(false);
    const [pickerPos, setPickerPos] = createSignal<{
        top: number;
        left: number;
    }>({ top: 0, left: 0 });
    let triggerRef: HTMLButtonElement | undefined;
    let pickerRef: HTMLDivElement | undefined;

    const updatePickerPosition = () => {
        if (!triggerRef) return;
        const rect = triggerRef.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const openUpward =
            spaceBelow < ROLE_PICKER_HEIGHT + 12 &&
            rect.top > ROLE_PICKER_HEIGHT + 12;
        const top = openUpward
            ? rect.top - ROLE_PICKER_HEIGHT - 6
            : rect.bottom + 6;
        const maxLeft = Math.max(8, window.innerWidth - ROLE_PICKER_WIDTH - 8);
        const preferredLeft = rect.right - ROLE_PICKER_WIDTH;
        const left = Math.min(maxLeft, Math.max(8, preferredLeft));
        setPickerPos({ top, left });
    };

    createEffect(() => {
        if (!rolePickerOpen()) return;
        updatePickerPosition();
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target;
            if (!(target instanceof Node)) return;
            if (pickerRef?.contains(target) || triggerRef?.contains(target)) {
                return;
            }
            setRolePickerOpen(false);
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setRolePickerOpen(false);
            }
        };
        const closeOnViewportChange = () => setRolePickerOpen(false);

        window.addEventListener("pointerdown", onPointerDown, true);
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("scroll", closeOnViewportChange, true);
        window.addEventListener("resize", closeOnViewportChange);
        onCleanup(() => {
            window.removeEventListener("pointerdown", onPointerDown, true);
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("scroll", closeOnViewportChange, true);
            window.removeEventListener("resize", closeOnViewportChange);
        });
    });

    const champ = () =>
        props.cell
            ? dataset()?.championData[props.cell.item.championKey]
            : undefined;
    const displayName = () => {
        if (!props.cell) return "";
        return champ() ? champ()!.name : props.cell.item.championKey;
    };

    return (
        <Show
            when={props.cell}
            fallback={
                <div class="flex items-center justify-center rounded-lg bg-[#0C0E14] px-2 py-2 min-h-[42px] text-xs text-zinc-600">
                    —
                </div>
            }
        >
            {(cell) => (
                <div class="relative min-w-0">
                    <button
                        ref={triggerRef}
                        type="button"
                        aria-label={
                            cell().item.role !== undefined
                                ? `${displayName()} (${displayNameByRole[cell().item.role!]}) — click to swap role`
                                : `${displayName()} — click to assign role`
                        }
                        class={cn(
                            "group flex items-center gap-2 rounded-lg px-2 py-1.5 w-full min-w-0 min-h-[42px] text-left transition-colors cursor-pointer border",
                            props.isSelf
                                ? "border-sky-400/45 bg-[#121B2B] hover:bg-[#172338]"
                                : "border-transparent bg-[#0C0E14]/70 hover:bg-[#171A23]",
                        )}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!rolePickerOpen()) {
                                updatePickerPosition();
                            }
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
                            when={champ()}
                            fallback={
                                <div class="w-7 h-7 rounded bg-[#171A23] flex items-center justify-center text-xs text-zinc-400 shrink-0">
                                    ?
                                </div>
                            }
                        >
                            <ChampionIcon
                                championKey={cell().item.championKey}
                                size={28}
                                class="rounded shrink-0"
                            />
                        </Show>
                        <div class="min-w-0 flex-1">
                            <div class="text-[13px] font-medium text-zinc-200 group-hover:text-zinc-100 leading-tight truncate">
                                {displayName()}
                            </div>
                        </div>
                        <Show when={props.isSelf}>
                            <span class="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-[10px] font-medium text-sky-300 leading-none shrink-0">
                                You
                            </span>
                        </Show>
                        <Show when={cell().item.role === undefined}>
                            <span class="text-[10px] text-zinc-400 px-1 rounded bg-[#171A23] shrink-0">
                                ?
                            </span>
                        </Show>
                    </button>
                    <Show when={rolePickerOpen()}>
                        <Portal>
                            <div
                                ref={pickerRef}
                                style={{
                                    position: "fixed",
                                    top: `${pickerPos().top}px`,
                                    left: `${pickerPos().left}px`,
                                    "z-index": "50",
                                }}
                                class="flex items-center gap-1 rounded-lg bg-[#171A23] border border-white/[0.14] p-1 shadow-2xl"
                            >
                                <For each={ROLES}>
                                    {(role) => (
                                        <button
                                            type="button"
                                            class={cn(
                                                "p-1.5 rounded-md hover:bg-[#1F2430] transition-colors",
                                                cell().item.role === role &&
                                                    "bg-[#1F2430] ring-1 ring-white/25",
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
                                                content:
                                                    displayNameByRole[role],
                                            }}
                                        >
                                            <RoleIcon
                                                role={role}
                                                class="h-4 w-4"
                                            />
                                        </button>
                                    )}
                                </For>
                            </div>
                        </Portal>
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

    return (
        <div class="flex items-center gap-1.5">
            <span class="text-[11px] text-zinc-500 mr-1">
                {props.team === "ally" ? "Ally Bans" : "Opponent Bans"}
            </span>
            <For each={[0, 1, 2, 3, 4]}>
                {(i) => {
                    const key = () => props.bans[i];
                    const champ = () =>
                        key() ? dataset()?.championData[key()!] : undefined;
                    return (
                        <div
                            class="relative w-6 h-6 rounded overflow-hidden border border-white/[0.06] bg-[#0C0E14] flex items-center justify-center"
                            // @ts-ignore
                            use:tooltip={{
                                content: () =>
                                    champ() ? champ()!.name : "No ban",
                            }}
                        >
                            <Show
                                when={champ()}
                                fallback={
                                    <span class="text-[10px] text-zinc-600">
                                        –
                                    </span>
                                }
                            >
                                <ChampionIcon
                                    championKey={key()!}
                                    size={24}
                                    imgClass="opacity-55"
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
    entry: AppDraftHistoryEntry;
    busy: boolean;
    onToggleResult: () => void;
    onChangeRole: (
        team: "ally" | "opponent",
        slotIndex: number,
        role: Role,
    ) => void;
    onLoad: () => void;
    onCopyPng: () => Promise<boolean>;
    onSavePng: () => Promise<void>;
    onDelete: () => void;
}) {
    const allyAligned = createMemo(() =>
        alignTeamToCanonicalSlots(props.entry.allyTeam),
    );
    const enemyAligned = createMemo(() =>
        alignTeamToCanonicalSlots(props.entry.opponentTeam),
    );

    return (
        <article
            class={cn(
                "bg-[#101218] border border-white/[0.06] rounded-xl overflow-hidden px-4 py-3.5 flex flex-col gap-3",
                resultLeftBorderClass(props.entry.result),
            )}
        >
            {/* Header Row */}
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        class={cn(
                            "px-2.5 py-0.5 rounded-md border text-xs font-medium transition-colors",
                            resultBadgeClasses(props.entry.result),
                        )}
                        onClick={() => props.onToggleResult()}
                        // @ts-ignore
                        use:tooltip={{
                            content:
                                "Click to toggle match result (Win / Loss / Unmarked)",
                        }}
                    >
                        {resultBadgeLabel(props.entry.result)}
                    </button>
                    <span class="text-xs text-zinc-400 tabular-nums">
                        {formatEntryTimestamp(props.entry.createdAt)}
                    </span>
                    <span class="px-2 py-0.5 rounded bg-[#171A23] border border-white/[0.06] text-[11px] text-zinc-300 tabular-nums">
                        Patch {formatPatch(props.entry.patch)}
                    </span>
                    <span class="px-2 py-0.5 rounded bg-[#0C0E14] border border-white/[0.06] text-[11px] text-zinc-400">
                        {props.entry.source === "auto" ? "Auto" : "Manual"}
                    </span>
                </div>

                <div
                    class="flex items-baseline gap-2.5 cursor-default"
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
                    <span class="hidden md:inline text-[11px] text-zinc-500 tabular-nums">
                        {formatHistoryBreakdownLine(props.entry)}
                    </span>
                    <span class="text-xs text-zinc-400">Draft Score</span>
                    <span
                        class={cn(
                            "text-[18px] font-semibold tabular-nums leading-none",
                            getRatingClass(
                                winrateToRating(props.entry.draftScore / 100),
                            ),
                        )}
                    >
                        {props.entry.draftScore.toFixed(2)}%
                    </span>
                </div>
            </div>

            {/* 5-Column Canonical Team Comparison Grid (Top | Jgl | Mid | Bot | Sup) */}
            <div class="overflow-x-auto">
                <div class="min-w-[640px] flex flex-col gap-1.5">
                    {/* Role Header Row */}
                    <div class="grid grid-cols-[52px_repeat(5,minmax(0,1fr))] gap-3 items-center">
                        <div />
                        <For each={ROLES}>
                            {(role) => (
                                <div class="flex items-center justify-center gap-1.5 py-0.5 text-xs font-medium text-zinc-400">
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
                    <div class="grid grid-cols-[52px_repeat(5,minmax(0,1fr))] gap-3 items-center">
                        <div class="flex items-center gap-1.5 text-xs font-medium text-blue-400">
                            <span class="w-1.5 h-3 rounded-full bg-blue-500 shrink-0" />
                            <span>Ally</span>
                        </div>
                        <For each={ROLES}>
                            {(role) => (
                                <HistoryLaneCell
                                    cell={allyAligned().lanes[role]}
                                    laneRole={role}
                                    team="ally"
                                    isSelf={
                                        props.entry.localChampionKey !==
                                            undefined &&
                                        allyAligned().lanes[role]?.item
                                            .championKey ===
                                            props.entry.localChampionKey
                                    }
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

                    {/* Opponent Canonical Row */}
                    <div class="grid grid-cols-[52px_repeat(5,minmax(0,1fr))] gap-3 items-center">
                        <div class="flex items-center gap-1.5 text-xs font-medium text-red-400">
                            <span class="w-1.5 h-3 rounded-full bg-red-500 shrink-0" />
                            <span>Opp</span>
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
                        <div class="flex flex-wrap items-center gap-2 pt-1 text-xs text-zinc-400">
                            <span class="text-[11px] text-zinc-500">
                                Unassigned:
                            </span>
                            <For each={allyAligned().overflow}>
                                {(cell) => (
                                    <div class="w-36">
                                        <HistoryLaneCell
                                            cell={cell}
                                            laneRole={Role.Top}
                                            team="ally"
                                            isSelf={
                                                props.entry.localChampionKey !==
                                                    undefined &&
                                                cell.item.championKey ===
                                                    props.entry.localChampionKey
                                            }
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
                                    <div class="w-36">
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
            <div class="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-white/[0.06]">
                <div class="flex flex-wrap items-center gap-4">
                    <HistoryBansStrip bans={props.entry.allyBans} team="ally" />
                    <HistoryBansStrip
                        bans={props.entry.opponentBans}
                        team="opponent"
                    />
                </div>

                <div class="flex items-center gap-1.5 ml-auto">
                    <button
                        type="button"
                        class="h-8 px-2.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
                        onClick={() => props.onLoad()}
                    >
                        <Icon
                            path={arrowTopRightOnSquare}
                            class="w-3.5 h-3.5 text-zinc-400"
                        />
                        Load into Analysis
                    </button>
                    <CopyPngButton
                        onCopy={() => props.onCopyPng()}
                        disabled={props.busy}
                    />
                    <SavePngButton
                        onSave={() => props.onSavePng()}
                        disabled={props.busy}
                    />
                    <button
                        type="button"
                        aria-label="Delete draft entry"
                        class="w-8 h-8 rounded-lg bg-[#171A23] border border-white/[0.08] text-zinc-400 hover:text-rose-300 hover:border-rose-500/35 hover:bg-rose-500/10 inline-flex items-center justify-center transition-colors"
                        onClick={() => props.onDelete()}
                        // @ts-ignore
                        use:tooltip={{ content: "Delete entry" }}
                    >
                        <Icon path={trash} class="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>
        </article>
    );
}

function AramTeamChipRow(props: {
    slots: DraftHistorySlot[];
    team: "ally" | "opponent";
    localChampionKey?: string;
}) {
    const { dataset, aramDataset } = useDataset();
    const isAlly = () => props.team === "ally";

    return (
        <div class="flex flex-wrap items-center gap-2">
            <div
                class={cn(
                    "w-[52px] shrink-0 flex items-center gap-1.5 text-xs font-medium",
                    isAlly() ? "text-blue-400" : "text-red-400",
                )}
            >
                <span
                    class={cn(
                        "w-1.5 h-3 rounded-full shrink-0",
                        isAlly() ? "bg-blue-500" : "bg-red-500",
                    )}
                />
                <span>{isAlly() ? "Ally" : "Opp"}</span>
            </div>

            <div class="flex-1 flex flex-wrap gap-1.5">
                <For each={props.slots}>
                    {(slot) => {
                        const champ = () =>
                            aramDataset()?.championData[slot.championKey] ??
                            dataset()?.championData[slot.championKey];
                        const isSelf = () =>
                            isAlly() &&
                            props.localChampionKey !== undefined &&
                            props.localChampionKey === slot.championKey;

                        return (
                            <div
                                class={cn(
                                    "inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 bg-[#0C0E14]/80 border min-w-0",
                                    isSelf()
                                        ? "border-sky-400/45 bg-[#121B2B]"
                                        : "border-white/[0.06]",
                                )}
                            >
                                <ChampionIcon
                                    championKey={slot.championKey}
                                    size={24}
                                    class="rounded shrink-0"
                                />
                                <span class="text-xs font-medium text-zinc-200 truncate">
                                    {champ()?.name ?? slot.championKey}
                                </span>
                                <Show when={isSelf()}>
                                    <span class="text-[10px] font-medium text-sky-300 shrink-0">
                                        You
                                    </span>
                                </Show>
                            </div>
                        );
                    }}
                </For>
            </div>
        </div>
    );
}

function AramHistoryCard(props: {
    entry: AppDraftHistoryEntry;
    onToggleResult: () => void;
    onDelete: () => void;
}) {
    return (
        <article
            class={cn(
                "bg-[#101218] border border-white/[0.06] rounded-xl overflow-hidden px-4 py-3.5 flex flex-col gap-3",
                resultLeftBorderClass(props.entry.result),
            )}
        >
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        class={cn(
                            "px-2.5 py-0.5 rounded-md border text-xs font-medium transition-colors",
                            resultBadgeClasses(props.entry.result),
                        )}
                        onClick={() => props.onToggleResult()}
                        // @ts-ignore
                        use:tooltip={{
                            content:
                                "Click to toggle match result (Win / Loss / Unmarked)",
                        }}
                    >
                        {resultBadgeLabel(props.entry.result)}
                    </button>
                    <span class="text-xs text-zinc-400 tabular-nums">
                        {formatEntryTimestamp(props.entry.createdAt)}
                    </span>
                    <Show when={props.entry.patch}>
                        <span class="px-2 py-0.5 rounded bg-[#171A23] border border-white/[0.06] text-[11px] text-zinc-300 tabular-nums">
                            Patch {formatPatch(props.entry.patch)}
                        </span>
                    </Show>
                    <span class="px-2 py-0.5 rounded bg-[#142033] border border-sky-400/30 text-[11px] font-medium text-sky-200">
                        ARAM
                    </span>
                </div>

                <button
                    type="button"
                    aria-label="Delete ARAM match entry"
                    class="w-8 h-8 rounded-lg bg-[#171A23] border border-white/[0.08] text-zinc-400 hover:text-rose-300 hover:border-rose-500/35 hover:bg-rose-500/10 inline-flex items-center justify-center transition-colors"
                    onClick={() => props.onDelete()}
                    // @ts-ignore
                    use:tooltip={{ content: "Delete entry" }}
                >
                    <Icon path={trash} class="w-3.5 h-3.5" />
                </button>
            </div>

            <div class="flex flex-col gap-2">
                <AramTeamChipRow
                    slots={props.entry.allyTeam}
                    team="ally"
                    localChampionKey={props.entry.localChampionKey}
                />
                <AramTeamChipRow
                    slots={props.entry.opponentTeam}
                    team="opponent"
                />
            </div>
        </article>
    );
}

function placementBadgeClasses(placement: number | undefined, result: DraftHistoryResult) {
    if (placement === 1) {
        return "bg-amber-500/18 text-amber-200 border-amber-400/45";
    }
    if (placement !== undefined && placement <= 3) {
        return "bg-emerald-500/14 text-emerald-300 border-emerald-400/35";
    }
    if (placement !== undefined && placement >= 4) {
        return "bg-rose-500/12 text-rose-300 border-rose-400/25";
    }
    return resultBadgeClasses(result);
}

function ArenaHistoryCard(props: {
    entry: AppDraftHistoryEntry;
    onToggleResult: () => void;
    onDelete: () => void;
}) {
    const { dataset, arenaDataset } = useDataset();
    const isTop3 = () =>
        props.entry.arenaPlacement !== undefined
            ? props.entry.arenaPlacement <= 3
            : props.entry.result === "win";
    const leftBorder = () =>
        props.entry.arenaPlacement === 1
            ? "border-l-[3px] border-l-amber-400"
            : isTop3()
              ? "border-l-[3px] border-l-emerald-500"
              : resultLeftBorderClass(props.entry.result);
    const trioSlots = () => props.entry.allyTeam.slice(0, 3);

    return (
        <article
            class={cn(
                "bg-[#101218] border border-white/[0.06] rounded-xl overflow-hidden px-4 py-3.5 flex flex-col gap-3",
                leftBorder(),
            )}
        >
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        class={cn(
                            "px-2.5 py-0.5 rounded-md border text-xs font-semibold tabular-nums transition-colors",
                            placementBadgeClasses(
                                props.entry.arenaPlacement,
                                props.entry.result,
                            ),
                        )}
                        onClick={() => props.onToggleResult()}
                        // @ts-ignore
                        use:tooltip={{
                            content:
                                "Click to toggle Top-3 Win / Loss status",
                        }}
                    >
                        {props.entry.arenaPlacement !== undefined
                            ? `${formatArenaPlacementOrdinal(props.entry.arenaPlacement)}${isTop3() ? " · Top 3" : ""}`
                            : resultBadgeLabel(props.entry.result)}
                    </button>
                    <span class="text-xs text-zinc-400 tabular-nums">
                        {formatEntryTimestamp(props.entry.createdAt)}
                    </span>
                    <Show when={props.entry.patch}>
                        <span class="px-2 py-0.5 rounded bg-[#171A23] border border-white/[0.06] text-[11px] text-zinc-300 tabular-nums">
                            Patch {formatPatch(props.entry.patch)}
                        </span>
                    </Show>
                    <span class="px-2 py-0.5 rounded bg-[#1E152B] border border-violet-400/35 text-[11px] font-medium text-violet-200">
                        ARENA
                    </span>
                </div>

                <button
                    type="button"
                    aria-label="Delete Arena match entry"
                    class="w-8 h-8 rounded-lg bg-[#171A23] border border-white/[0.08] text-zinc-400 hover:text-rose-300 hover:border-rose-500/35 hover:bg-rose-500/10 inline-flex items-center justify-center transition-colors"
                    onClick={() => props.onDelete()}
                    // @ts-ignore
                    use:tooltip={{ content: "Delete entry" }}
                >
                    <Icon path={trash} class="w-3.5 h-3.5" />
                </button>
            </div>

            <div class="flex flex-wrap items-center gap-2">
                <div class="w-[52px] shrink-0 flex items-center gap-1.5 text-xs font-medium text-violet-300">
                    <span class="w-1.5 h-3 rounded-full shrink-0 bg-violet-400" />
                    <span>Trio</span>
                </div>
                <div class="flex-1 flex flex-wrap gap-1.5">
                    <For each={trioSlots()}>
                        {(slot) => {
                            const champ = () =>
                                arenaDataset()?.championData[slot.championKey] ??
                                dataset()?.championData[slot.championKey];
                            const isSelf = () =>
                                props.entry.localChampionKey !== undefined &&
                                props.entry.localChampionKey === slot.championKey;
                            return (
                                <div
                                    class={cn(
                                        "inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 bg-[#0C0E14]/80 border min-w-0",
                                        isSelf()
                                            ? "border-violet-400/45 bg-[#1E152B]"
                                            : "border-white/[0.06]",
                                    )}
                                >
                                    <ChampionIcon
                                        championKey={slot.championKey}
                                        size={24}
                                        class="rounded shrink-0"
                                    />
                                    <span class="text-xs font-medium text-zinc-200 truncate">
                                        {champ()?.name ?? slot.championKey}
                                    </span>
                                    <Show when={isSelf()}>
                                        <span class="text-[10px] font-medium text-violet-300 shrink-0">
                                            You
                                        </span>
                                    </Show>
                                </div>
                            );
                        }}
                    </For>
                </div>
            </div>
        </article>
    );
}

export default function DraftHistoryView() {
    const { dataset, dataset30Days } = useDataset();
    const { effectiveMode } = useGameMode();
    const { isDesktop } = useMedia();
    const {
        filteredEntries,
        archivedStats,
        toggleEntryResult,
        updateEntrySlotRole,
        deleteEntry,
        clearAllHistory,
        loadEntryIntoAnalysis,
    } = useDraftHistory();

    const [confirmClearOpen, setConfirmClearOpen] = createSignal(false);
    const [busyEntryId, setBusyEntryId] = createSignal<string | undefined>();
    const [visibleCount, setVisibleCount] = createSignal(HISTORY_PAGE_SIZE);

    const isAramMode = () => effectiveMode() === "aram";
    const isArenaMode = () => effectiveMode() === "arena";
    const activeHistoryMode = () =>
        isArenaMode() ? "arena" : isAramMode() ? "aram" : "sr";

    createEffect(
        on(
            activeHistoryMode,
            () => {
                setVisibleCount(HISTORY_PAGE_SIZE);
            },
            { defer: true },
        ),
    );

    const srStats = createMemo(() =>
        computeDraftHistoryStats(filteredEntries(), archivedStats().sr),
    );
    const aramStats = createMemo(() =>
        computeSimpleWinLossStats(
            filteredEntries(),
            archivedStats().aram.overall,
        ),
    );
    const arenaStats = createMemo(() =>
        computeArenaPlacementStats(
            filteredEntries(),
            archivedStats().arena.overall,
        ),
    );
    const pendingCount = createMemo(
        () => filteredEntries().filter((e) => e.result === "pending").length,
    );
    const visibleEntries = createMemo(() =>
        filteredEntries().slice(0, visibleCount()),
    );

    const handleCopyPng = async (entry: DraftHistoryEntry): Promise<boolean> => {
        const currDataset = dataset();
        if (!currDataset) return false;
        setBusyEntryId(entry.id);
        try {
            return await copyDraftCardPng(
                entryToDraftCardInput(entry),
                currDataset,
                isDesktop,
                {
                    dataset30Days: dataset30Days(),
                },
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
                isDesktop,
                {
                    dataset30Days: dataset30Days(),
                },
            );
        } finally {
            setBusyEntryId(undefined);
        }
    };

    return (
        <div class="max-w-[1260px] mx-auto w-full px-5 py-5 space-y-4">
            {/* Header Bar */}
            <div class="flex flex-wrap items-center justify-between gap-3 bg-[#101218] border border-white/[0.06] rounded-xl px-4 py-3">
                <div class="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                    <div>
                        <h2 class="text-base font-semibold leading-none text-zinc-100">
                            {isArenaMode()
                                ? "Arena History"
                                : isAramMode()
                                  ? "ARAM History"
                                  : "Draft History"}
                        </h2>
                        <p class="text-xs text-zinc-400 mt-1">
                            {filteredEntries().length} saved{" "}
                            {isArenaMode() || isAramMode()
                                ? filteredEntries().length === 1
                                    ? "match"
                                    : "matches"
                                : filteredEntries().length === 1
                                  ? "draft"
                                  : "drafts"}
                            <Show when={pendingCount() > 0}>
                                {" · "}
                                <span class="text-amber-300/90">
                                    {pendingCount()} pending
                                </span>
                            </Show>
                            {" · "}
                            {isArenaMode()
                                ? "Auto-saves your 3-player trio & placement"
                                : "Auto-saves locked 5v5 matches"}
                        </p>
                    </div>

                    <Show
                        when={
                            isArenaMode()
                                ? arenaStats().totalDecided > 0 ||
                                  arenaStats().avgPlacement !== undefined
                                : isAramMode()
                                  ? aramStats().totalDecided > 0
                                  : srStats().overall.totalDecided > 0
                        }
                    >
                        <div class="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                            <Show
                                when={isArenaMode()}
                                fallback={
                                    <div class="flex items-baseline gap-2 px-3 py-1.5 rounded-lg bg-[#0C0E14] border border-white/[0.06]">
                                        <span class="text-[11px] font-medium text-zinc-400">
                                            Overall
                                        </span>
                                        <span class="text-sm font-semibold text-zinc-100 leading-none">
                                            {(isAramMode()
                                                ? aramStats().winratePct
                                                : srStats().overall.winratePct
                                            ).toFixed(0)}
                                            %
                                        </span>
                                        <span class="text-[11px] text-zinc-400">
                                            {isAramMode()
                                                ? aramStats().wins
                                                : srStats().overall.wins}
                                            W–
                                            {isAramMode()
                                                ? aramStats().losses
                                                : srStats().overall.losses}
                                            L
                                        </span>
                                    </div>
                                }
                            >
                                <div class="flex items-baseline gap-2 px-3 py-1.5 rounded-lg bg-[#0C0E14] border border-white/[0.06]">
                                    <span class="text-[11px] font-medium text-zinc-400">
                                        Top-3
                                    </span>
                                    <span class="text-sm font-semibold text-emerald-300 leading-none">
                                        {arenaStats().top3RatePct.toFixed(0)}%
                                    </span>
                                    <span class="text-[11px] text-zinc-400">
                                        {arenaStats().wins}W–
                                        {arenaStats().losses}L
                                    </span>
                                </div>
                                <Show
                                    when={
                                        arenaStats().avgPlacement !== undefined
                                    }
                                >
                                    <div class="flex items-baseline gap-2 px-3 py-1.5 rounded-lg bg-[#1E152B] border border-violet-400/25">
                                        <span class="text-[11px] font-medium text-violet-300">
                                            Avg
                                        </span>
                                        <span class="text-sm font-semibold text-violet-100 leading-none">
                                            #
                                            {arenaStats().avgPlacement!.toFixed(
                                                2,
                                            )}
                                        </span>
                                    </div>
                                </Show>
                                <Show when={arenaStats().firstPlaces > 0}>
                                    <div class="flex items-baseline gap-2 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-400/25">
                                        <span class="text-[11px] font-medium text-amber-300">
                                            1st
                                        </span>
                                        <span class="text-sm font-semibold text-amber-200 leading-none">
                                            {arenaStats().firstPlaces}
                                        </span>
                                    </div>
                                </Show>
                            </Show>

                            <Show
                                when={
                                    !isAramMode() &&
                                    !isArenaMode() &&
                                    srStats().aboveOrEqual50.totalDecided > 0
                                }
                            >
                                <div class="flex items-baseline gap-2 px-3 py-1.5 rounded-lg bg-blue-500/8 border border-blue-400/20">
                                    <span class="text-[11px] font-medium text-blue-300">
                                        Favored ≥50%
                                    </span>
                                    <span class="text-sm font-semibold text-blue-200 leading-none">
                                        {srStats().aboveOrEqual50.winratePct.toFixed(
                                            0,
                                        )}
                                        %
                                    </span>
                                    <span class="text-[11px] text-zinc-400">
                                        {srStats().aboveOrEqual50.wins}W–
                                        {srStats().aboveOrEqual50.losses}L
                                    </span>
                                </div>
                            </Show>

                            <Show
                                when={
                                    !isAramMode() &&
                                    !isArenaMode() &&
                                    srStats().below50.totalDecided > 0
                                }
                            >
                                <div class="flex items-baseline gap-2 px-3 py-1.5 rounded-lg bg-rose-500/8 border border-rose-400/20">
                                    <span class="text-[11px] font-medium text-rose-300">
                                        Underdog &lt;50%
                                    </span>
                                    <span class="text-sm font-semibold text-rose-200 leading-none">
                                        {srStats().below50.winratePct.toFixed(
                                            0,
                                        )}
                                        %
                                    </span>
                                    <span class="text-[11px] text-zinc-400">
                                        {srStats().below50.wins}W–
                                        {srStats().below50.losses}L
                                    </span>
                                </div>
                            </Show>
                        </div>
                    </Show>
                </div>

                <Show when={filteredEntries().length > 0}>
                    <button
                        type="button"
                        class="h-8 px-3 rounded-lg bg-[#171A23] border border-white/[0.08] text-xs font-medium text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 hover:border-rose-500/30 transition-colors"
                        onClick={() => setConfirmClearOpen(true)}
                    >
                        Clear All
                    </button>
                </Show>
            </div>

            <Dialog open={confirmClearOpen()} onOpenChange={setConfirmClearOpen}>
                <DialogContent class="max-w-[420px]">
                    <DialogHeader>
                        <DialogTitle>
                            {isArenaMode()
                                ? "Clear Arena History"
                                : isAramMode()
                                  ? "Clear ARAM History"
                                  : "Clear Draft History"}
                        </DialogTitle>
                        <DialogDescription>
                            Remove all {filteredEntries().length} saved{" "}
                            {isArenaMode()
                                ? "Arena"
                                : isAramMode()
                                  ? "ARAM"
                                  : "Summoner's Rift"}{" "}
                            entries from local storage? This cannot be undone.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter class="gap-2">
                        <button
                            type="button"
                            class="h-8 px-3.5 rounded-lg bg-[#1F2430] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors"
                            onClick={() => setConfirmClearOpen(false)}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            class="h-8 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white transition-colors"
                            onClick={() => {
                                setConfirmClearOpen(false);
                                void clearAllHistory(activeHistoryMode());
                            }}
                        >
                            Delete All
                        </button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Show
                when={filteredEntries().length > 0}
                fallback={
                    <div class="bg-[#101218] border border-white/[0.06] rounded-xl px-6 py-12 text-center">
                        <div class="text-sm font-semibold text-zinc-200">
                            {isArenaMode()
                                ? "No saved Arena matches yet"
                                : isAramMode()
                                  ? "No saved ARAM matches yet"
                                  : "No saved drafts yet"}
                        </div>
                        <p class="text-xs text-zinc-400 max-w-md mx-auto mt-1.5 leading-relaxed">
                            <Show
                                when={isArenaMode()}
                                fallback={
                                    <Show
                                        when={isAramMode()}
                                        fallback={
                                            <>
                                                Completed 5v5 Champ Select drafts
                                                save automatically when a match
                                                starts (and update Win/Loss when
                                                it ends). You can also click{" "}
                                                <span class="text-zinc-200 font-medium">
                                                    Save Draft
                                                </span>{" "}
                                                in Analysis anytime.
                                            </>
                                        }
                                    >
                                        Completed 5v5 Classic ARAM matches save
                                        automatically when the match starts and
                                        update Win/Loss locally at end of game.
                                    </Show>
                                }
                            >
                                Completed Arena matches save your verified
                                3-player trio automatically and record your
                                local 1st–6th placement at end of game.
                            </Show>
                        </p>
                    </div>
                }
            >
                <div class="flex flex-col gap-3">
                    <For each={visibleEntries()}>
                        {(entry) => (
                            <Show
                                when={getHistoryEntryMode(entry) === "arena"}
                                fallback={
                                    <Show
                                        when={
                                            getHistoryEntryMode(entry) ===
                                            "aram"
                                        }
                                        fallback={
                                            <HistoryCard
                                                entry={entry}
                                                busy={
                                                    busyEntryId() === entry.id
                                                }
                                                onToggleResult={() =>
                                                    void toggleEntryResult(
                                                        entry.id,
                                                    )
                                                }
                                                onChangeRole={(
                                                    team,
                                                    slotIdx,
                                                    role,
                                                ) =>
                                                    void updateEntrySlotRole(
                                                        entry.id,
                                                        team,
                                                        slotIdx,
                                                        role,
                                                    )
                                                }
                                                onLoad={() =>
                                                    loadEntryIntoAnalysis(entry)
                                                }
                                                onCopyPng={() =>
                                                    handleCopyPng(entry)
                                                }
                                                onSavePng={() =>
                                                    handleSavePng(entry)
                                                }
                                                onDelete={() =>
                                                    void deleteEntry(entry.id)
                                                }
                                            />
                                        }
                                    >
                                        <AramHistoryCard
                                            entry={entry}
                                            onToggleResult={() =>
                                                void toggleEntryResult(entry.id)
                                            }
                                            onDelete={() =>
                                                void deleteEntry(entry.id)
                                            }
                                        />
                                    </Show>
                                }
                            >
                                <ArenaHistoryCard
                                    entry={entry}
                                    onToggleResult={() =>
                                        void toggleEntryResult(entry.id)
                                    }
                                    onDelete={() => void deleteEntry(entry.id)}
                                />
                            </Show>
                        )}
                    </For>
                    <Show when={filteredEntries().length > visibleCount()}>
                        <div class="flex justify-center pt-1">
                            <button
                                type="button"
                                class="h-9 px-4 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors"
                                onClick={() =>
                                    setVisibleCount(
                                        (prev) => prev + HISTORY_PAGE_SIZE,
                                    )
                                }
                            >
                                Show more ({visibleEntries().length} of{" "}
                                {filteredEntries().length})
                            </button>
                        </div>
                    </Show>
                </div>
            </Show>
        </div>
    );
}
