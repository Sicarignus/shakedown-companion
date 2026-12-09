import {
    Accessor,
    JSXElement,
    createContext,
    createSignal,
    useContext,
} from "solid-js";
import { del, get, set } from "idb-keyval";
import { analyzeDraft } from "@draftgap/core/src/draft/analysis";
import { Role } from "@draftgap/core/src/models/Role";
import {
    DraftHistoryEntry,
    DraftHistoryResult,
    DraftHistorySlot,
    MAX_DRAFT_HISTORY_ENTRIES,
    addDraftHistoryEntry,
    extractLockedHistorySlots,
    isCompleteLocked5v5,
    normalizeBanSlots,
    reconcileDraftHistoryResult,
    toggleDraftHistoryResult,
} from "@draftgap/core/src/draft/history";
import { useDataset } from "./DatasetContext";
import { useDraft } from "./DraftContext";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { createErrorToast, createSuccessToast } from "../utils/toast";

export const DRAFT_HISTORY_STORAGE_KEY = "shakedown-draft-history";

function generateEntryId() {
    if (
        typeof crypto !== "undefined" &&
        typeof crypto.randomUUID === "function"
    ) {
        return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeStoredEntries(raw: unknown): DraftHistoryEntry[] {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter(
            (item): item is DraftHistoryEntry =>
                Boolean(item) &&
                typeof item === "object" &&
                typeof (item as DraftHistoryEntry).id === "string" &&
                typeof (item as DraftHistoryEntry).createdAt === "string" &&
                Array.isArray((item as DraftHistoryEntry).allyTeam) &&
                Array.isArray((item as DraftHistoryEntry).opponentTeam),
        )
        .slice(0, MAX_DRAFT_HISTORY_ENTRIES);
}

function slotsToTeamComp(
    slots: readonly DraftHistorySlot[],
    fallbackComp: ReadonlyMap<Role, string>,
) {
    const comp = new Map<Role, string>();
    const fallbackRoleByKey = new Map<string, Role>();
    for (const [role, key] of fallbackComp.entries()) {
        fallbackRoleByKey.set(key, role);
    }

    for (const slot of slots) {
        const resolvedRole = slot.role ?? fallbackRoleByKey.get(slot.championKey);
        if (resolvedRole !== undefined && !comp.has(resolvedRole)) {
            comp.set(resolvedRole, slot.championKey);
        }
    }
    return comp;
}

export function createDraftHistoryContext() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { allyTeam, opponentTeam, bans, loadDraftFromHistory } = useDraft();
    const {
        allyTeamComp,
        opponentTeamComp,
        allyDraftAnalysis,
        draftAnalysisConfig,
    } = useDraftAnalysis();

    const [entries, setEntries] = createSignal<DraftHistoryEntry[]>([]);
    const [isHydrated, setIsHydrated] = createSignal(false);

    let writeQueue: Promise<void> = Promise.resolve();
    const persistEntries = (nextEntries: DraftHistoryEntry[]) => {
        writeQueue = writeQueue
            .then(() => set(DRAFT_HISTORY_STORAGE_KEY, nextEntries))
            .catch((err) => {
                console.error("Failed to persist draft history:", err);
            });
        return writeQueue;
    };

    const hydrationPromise = get<unknown>(DRAFT_HISTORY_STORAGE_KEY)
        .then((stored) => {
            setEntries(sanitizeStoredEntries(stored));
        })
        .catch((err) => {
            console.error("Failed to load draft history:", err);
        })
        .finally(() => {
            setIsHydrated(true);
        });

    const buildEntrySnapshot = (
        source: "auto" | "manual",
        result: DraftHistoryResult,
        gameId?: number,
    ): DraftHistoryEntry | undefined => {
        if (!isLoaded()) return undefined;
        const currDataset = dataset()!;
        const fullDataset = dataset30Days()!;

        const allyComp = allyTeamComp();
        const enemyComp = opponentTeamComp();
        const allySlots = extractLockedHistorySlots(allyTeam, allyComp);
        const enemySlots = extractLockedHistorySlots(opponentTeam, enemyComp);

        if (source === "auto" && (allySlots.length !== 5 || enemySlots.length !== 5)) {
            return undefined;
        }
        if (allySlots.length === 0 && enemySlots.length === 0) {
            return undefined;
        }

        const hasHoveredAlly = allyTeam.some(
            (p) => p.hovered && p.championKey !== undefined,
        );
        const analysis = hasHoveredAlly
            ? analyzeDraft(
                  currDataset,
                  fullDataset,
                  slotsToTeamComp(allySlots, allyComp),
                  slotsToTeamComp(enemySlots, enemyComp),
                  draftAnalysisConfig(),
              )
            : allyDraftAnalysis();

        if (!analysis) return undefined;

        return {
            id: generateEntryId(),
            createdAt: new Date().toISOString(),
            patch: currDataset.version,
            source,
            gameId: gameId && gameId > 0 ? gameId : undefined,
            allyTeam: allySlots,
            opponentTeam: enemySlots,
            allyBans: normalizeBanSlots(bans.ally),
            opponentBans: normalizeBanSlots(bans.opponent),
            draftScore: analysis.draftScore,
            breakdown: { ...analysis.breakdown },
            result,
        };
    };

    const saveAutoDraft = async (gameId?: number) => {
        if (!isCompleteLocked5v5(allyTeam, opponentTeam)) return false;
        await hydrationPromise;

        const snapshot = buildEntrySnapshot("auto", "pending", gameId);
        if (!snapshot) return false;

        const outcome = addDraftHistoryEntry(entries(), snapshot);
        if (outcome.entries !== entries()) {
            setEntries(outcome.entries);
            await persistEntries(outcome.entries);
        }
        return !outcome.deduplicated;
    };

    const saveManualDraft = async () => {
        await hydrationPromise;

        const snapshot = buildEntrySnapshot("manual", null);
        if (!snapshot) {
            createErrorToast(
                "Cannot save draft",
                "Pick at least one locked champion before saving.",
            );
            return undefined;
        }

        const outcome = addDraftHistoryEntry(entries(), snapshot);
        setEntries(outcome.entries);
        await persistEntries(outcome.entries);
        createSuccessToast(
            "Draft saved",
            "Added snapshot to Draft History.",
        );
        return outcome.savedEntry;
    };

    const resolveMatchResult = async (
        gameId: number,
        outcome: "win" | "loss",
    ) => {
        await hydrationPromise;
        const { entries: nextEntries, updated } = reconcileDraftHistoryResult(
            entries(),
            gameId,
            outcome,
        );
        if (!updated) return false;

        setEntries(nextEntries);
        await persistEntries(nextEntries);
        return true;
    };

    const toggleEntryResult = async (id: string) => {
        await hydrationPromise;
        const nextEntries = entries().map((entry) =>
            entry.id === id
                ? { ...entry, result: toggleDraftHistoryResult(entry.result) }
                : entry,
        );
        setEntries(nextEntries);
        await persistEntries(nextEntries);
    };

    const deleteEntry = async (id: string) => {
        await hydrationPromise;
        const nextEntries = entries().filter((entry) => entry.id !== id);
        setEntries(nextEntries);
        await persistEntries(nextEntries);
    };

    const clearAllHistory = async () => {
        await hydrationPromise;
        setEntries([]);
        writeQueue = writeQueue
            .then(() => del(DRAFT_HISTORY_STORAGE_KEY))
            .catch((err) => {
                console.error("Failed to clear draft history:", err);
            });
        await writeQueue;
    };

    const loadEntryIntoAnalysis = (entry: DraftHistoryEntry) => {
        loadDraftFromHistory(entry);
    };

    const getPendingEntries = async () => {
        await hydrationPromise;
        return entries().filter((e) => e.result === "pending");
    };

    return {
        entries: entries as Accessor<DraftHistoryEntry[]>,
        isHydrated,
        saveAutoDraft,
        saveManualDraft,
        resolveMatchResult,
        toggleEntryResult,
        deleteEntry,
        clearAllHistory,
        loadEntryIntoAnalysis,
        getPendingEntries,
    };
}

export const DraftHistoryContext =
    createContext<ReturnType<typeof createDraftHistoryContext>>();

export function DraftHistoryProvider(props: { children: JSXElement }) {
    const ctx = createDraftHistoryContext();

    return (
        <DraftHistoryContext.Provider value={ctx}>
            {props.children}
        </DraftHistoryContext.Provider>
    );
}

export function useDraftHistory() {
    const useCtx = useContext(DraftHistoryContext);
    if (!useCtx) throw new Error("No DraftHistoryContext found");
    return useCtx;
}
