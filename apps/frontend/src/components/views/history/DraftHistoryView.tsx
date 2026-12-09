import { For, Show, createMemo, createSignal } from "solid-js";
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
import { winrateToRating } from "@draftgap/core/src/rating/ratings";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftHistory } from "../../../contexts/DraftHistoryContext";
import { useUser } from "../../../contexts/UserContext";
import { useMedia } from "../../../hooks/useMedia";
import { tooltip } from "../../../directives/tooltip";
import { formatPatch } from "../../../utils/strings";
import { championName } from "../../../utils/i18n";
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

function HistorySlotRow(props: {
    slot: DraftHistorySlot;
    team: "ally" | "opponent";
}) {
    const { dataset } = useDataset();
    const { config } = useUser();

    const champ = () => dataset()?.championData[props.slot.championKey];
    const displayName = () =>
        champ() ? championName(champ()!, config) : props.slot.championKey;

    return (
        <div
            class={cn(
                "flex items-center gap-2 rounded border border-white/10 bg-[#141416] px-2 py-1 min-w-0",
                props.team === "opponent" && "flex-row-reverse text-right",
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
                    championKey={props.slot.championKey}
                    size={32}
                    class="shrink-0"
                />
            </Show>
            <div class="min-w-0 flex-1">
                <div class="text-sm uppercase tracking-wide text-neutral-100 truncate leading-tight">
                    {displayName()}
                </div>
            </div>
            <Show when={props.slot.role !== undefined}>
                <RoleIcon
                    role={props.slot.role!}
                    class="h-4 w-4 shrink-0 text-neutral-300 opacity-85"
                />
            </Show>
        </div>
    );
}

function HistoryBansStrip(props: {
    bans: (string | null)[];
    team: "ally" | "opponent";
}) {
    const { dataset } = useDataset();
    const { config } = useUser();

    return (
        <div
            class={cn(
                "flex items-center gap-1.5",
                props.team === "opponent" && "justify-end",
            )}
        >
            <span class="text-[11px] uppercase tracking-wider text-neutral-500 mr-1">
                {props.team === "ally" ? "Ally Bans" : "Enemy Bans"}
            </span>
            <For each={[0, 1, 2, 3, 4]}>
                {(i) => {
                    const key = () => props.bans[i];
                    const champ = () =>
                        key() ? dataset()?.championData[key()!] : undefined;
                    return (
                        <div
                            class="relative w-6 h-6 rounded-sm overflow-hidden border border-white/10 bg-[#141416] flex items-center justify-center"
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

export default function DraftHistoryView() {
    const { dataset } = useDataset();
    const { config } = useUser();
    const { isDesktop } = useMedia();
    const {
        entries,
        toggleEntryResult,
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
        <div class="flex flex-col gap-4 max-w-6xl mx-auto">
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
                            <div class="bg-primary border border-neutral-700/80 rounded-lg p-4 flex flex-col gap-3">
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                    <div class="flex flex-wrap items-center gap-2">
                                        <span class="text-xs font-body text-neutral-400 tabular-nums">
                                            {formatEntryTimestamp(
                                                entry.createdAt,
                                            )}
                                        </span>
                                        <span class="px-2 py-0.5 rounded bg-neutral-800 border border-white/10 text-[11px] font-body uppercase text-neutral-300">
                                            Patch {formatPatch(entry.patch)}
                                        </span>
                                        <span class="px-2 py-0.5 rounded bg-neutral-900 border border-white/10 text-[11px] font-body uppercase text-neutral-400">
                                            {entry.source === "auto"
                                                ? "Auto"
                                                : "Manual"}
                                        </span>
                                        <button
                                            type="button"
                                            class={cn(
                                                "px-2.5 py-0.5 rounded border text-[11px] font-body font-bold uppercase tracking-wider transition",
                                                resultBadgeClasses(
                                                    entry.result,
                                                ),
                                            )}
                                            onClick={() =>
                                                void toggleEntryResult(entry.id)
                                            }
                                            // @ts-ignore
                                            use:tooltip={{
                                                content:
                                                    "Click to toggle match result (WIN / LOSS / —)",
                                            }}
                                        >
                                            {resultBadgeLabel(entry.result)}
                                        </button>
                                    </div>

                                    <div class="flex items-center gap-3">
                                        <div
                                            class="flex items-baseline gap-2 cursor-default"
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () => (
                                                    <ScoreBreakdownTooltip
                                                        draftScore={
                                                            entry.draftScore
                                                        }
                                                        breakdown={
                                                            entry.breakdown
                                                        }
                                                        subtitle="Saved Draft Breakdown"
                                                    />
                                                ),
                                            }}
                                        >
                                            <span class="text-xs uppercase tracking-wider text-neutral-400">
                                                Draft Score
                                            </span>
                                            <span
                                                class={cn(
                                                    "text-2xl font-semibold tabular-nums leading-none",
                                                    getRatingClass(
                                                        winrateToRating(
                                                            entry.draftScore /
                                                                100,
                                                        ),
                                                    ),
                                                )}
                                            >
                                                {entry.draftScore.toFixed(2)}%
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                                        <For each={entry.allyTeam}>
                                            {(slot) => (
                                                <HistorySlotRow
                                                    slot={slot}
                                                    team="ally"
                                                />
                                            )}
                                        </For>
                                    </div>
                                    <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                                        <For each={entry.opponentTeam}>
                                            {(slot) => (
                                                <HistorySlotRow
                                                    slot={slot}
                                                    team="opponent"
                                                />
                                            )}
                                        </For>
                                    </div>
                                </div>

                                <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                                    <div class="flex flex-wrap items-center gap-4">
                                        <HistoryBansStrip
                                            bans={entry.allyBans}
                                            team="ally"
                                        />
                                        <HistoryBansStrip
                                            bans={entry.opponentBans}
                                            team="opponent"
                                        />
                                    </div>

                                    <div class="flex flex-wrap items-center gap-2 ml-auto">
                                        <button
                                            type="button"
                                            class={cn(
                                                buttonVariants({
                                                    variant: "secondary",
                                                }),
                                                "px-2.5 py-1 text-xs gap-1.5",
                                            )}
                                            onClick={() =>
                                                loadEntryIntoAnalysis(entry)
                                            }
                                        >
                                            <Icon
                                                path={arrowTopRightOnSquare}
                                                class="w-3.5 h-3.5"
                                            />
                                            Load into Analysis
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busyEntryId() === entry.id}
                                            class={cn(
                                                buttonVariants({
                                                    variant: "secondary",
                                                }),
                                                "px-2.5 py-1 text-xs gap-1.5 disabled:opacity-50",
                                            )}
                                            onClick={() =>
                                                void handleCopyPng(entry)
                                            }
                                        >
                                            <Icon
                                                path={clipboardDocument}
                                                class="w-3.5 h-3.5"
                                            />
                                            Copy PNG
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busyEntryId() === entry.id}
                                            class={cn(
                                                buttonVariants({
                                                    variant: "secondary",
                                                }),
                                                "px-2.5 py-1 text-xs gap-1.5 disabled:opacity-50",
                                            )}
                                            onClick={() =>
                                                void handleSavePng(entry)
                                            }
                                        >
                                            <Icon
                                                path={arrowDownTray}
                                                class="w-3.5 h-3.5"
                                            />
                                            Save PNG
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Delete draft entry"
                                            class="p-1.5 rounded border border-white/10 bg-neutral-900 text-neutral-400 hover:text-red-300 hover:border-red-500/40 hover:bg-red-950/40 transition"
                                            onClick={() =>
                                                void deleteEntry(entry.id)
                                            }
                                        >
                                            <Icon path={trash} class="w-4 h-4" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );
}
