import {
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    createSignal,
    useContext,
} from "solid-js";
import {
    fetchCurrentSummonerMastery,
    fetchMasteryByPuuid,
    lookupMasteryAccount,
    type MasteryAccountSnapshot,
} from "../api/lcu-api";
import { useMedia } from "../hooks/useMedia";
import {
    aggregateChampionMastery,
    parseRiotIdInput,
    type StoredMasteryAccount,
    type StoredMasteryChampionEntry,
} from "../utils/masteryComfort";

const MASTERY_STORAGE_KEY = "shakedown-mastery-accounts-v1";
const MASTERY_STORAGE_VERSION = 1;

type StoredMasteryPayloadV1 = {
    version: number;
    accounts: StoredMasteryAccount[];
};

export type MasteryActionResult =
    | {
          ok: true;
          account: StoredMasteryAccount;
          championCount: number;
      }
    | {
          ok: false;
          error: string;
      };

function extractInvokeError(err: unknown) {
    if (typeof err === "string" && err.trim()) return err.trim();
    if (err instanceof Error && err.message.trim()) return err.message.trim();
    return String(err);
}

function snapshotChampionsToRecord(snapshot: MasteryAccountSnapshot) {
    const champions: Record<string, StoredMasteryChampionEntry> = {};
    for (const entry of snapshot.champions ?? []) {
        if (!Number.isFinite(entry.championId) || entry.championId <= 0) {
            continue;
        }
        champions[String(Math.trunc(entry.championId))] = {
            points: Number.isFinite(entry.championPoints)
                ? Math.max(0, Math.trunc(entry.championPoints))
                : 0,
            level: Number.isFinite(entry.championLevel)
                ? Math.max(0, Math.trunc(entry.championLevel))
                : 0,
            lastPlayTime: Number.isFinite(entry.lastPlayTime)
                ? Math.max(0, Math.trunc(entry.lastPlayTime))
                : 0,
        };
    }
    return champions;
}

function sanitizeStoredAccount(raw: unknown): StoredMasteryAccount | null {
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Partial<StoredMasteryAccount>;
    if (typeof obj.puuid !== "string" || !obj.puuid.trim()) return null;

    const champions: Record<string, StoredMasteryChampionEntry> = {};
    if (obj.champions && typeof obj.champions === "object") {
        for (const [champKey, entry] of Object.entries(obj.champions)) {
            if (!entry || typeof entry !== "object") continue;
            const points = Number((entry as StoredMasteryChampionEntry).points);
            const level = Number((entry as StoredMasteryChampionEntry).level);
            const lastPlayTime = Number(
                (entry as StoredMasteryChampionEntry).lastPlayTime,
            );
            champions[champKey] = {
                points: Number.isFinite(points)
                    ? Math.max(0, Math.trunc(points))
                    : 0,
                level: Number.isFinite(level)
                    ? Math.max(0, Math.trunc(level))
                    : 0,
                lastPlayTime: Number.isFinite(lastPlayTime)
                    ? Math.max(0, Math.trunc(lastPlayTime))
                    : 0,
            };
        }
    }

    return {
        puuid: obj.puuid.trim(),
        gameName: typeof obj.gameName === "string" ? obj.gameName.trim() : "",
        tagLine: typeof obj.tagLine === "string" ? obj.tagLine.trim() : "",
        enabled: typeof obj.enabled === "boolean" ? obj.enabled : true,
        lastSyncedAt:
            typeof obj.lastSyncedAt === "number" &&
            Number.isFinite(obj.lastSyncedAt)
                ? obj.lastSyncedAt
                : 0,
        lastSyncError:
            typeof obj.lastSyncError === "string" ? obj.lastSyncError : null,
        champions,
    };
}

function loadStoredAccounts(): StoredMasteryAccount[] {
    try {
        const raw = localStorage.getItem(MASTERY_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as Partial<StoredMasteryPayloadV1>;
        if (!parsed || !Array.isArray(parsed.accounts)) return [];
        const seen = new Set<string>();
        const accounts: StoredMasteryAccount[] = [];
        for (const entry of parsed.accounts) {
            const sanitized = sanitizeStoredAccount(entry);
            if (!sanitized || seen.has(sanitized.puuid)) continue;
            seen.add(sanitized.puuid);
            accounts.push(sanitized);
        }
        return accounts;
    } catch {
        return [];
    }
}

function createMasteryContext() {
    const { isDesktop } = useMedia();
    const [accounts, setAccounts] = createSignal<StoredMasteryAccount[]>(
        loadStoredAccounts(),
    );
    const [syncingPuuids, setSyncingPuuids] = createSignal<Set<string>>(
        new Set(),
    );
    const [isAddingAccount, setIsAddingAccount] = createSignal(false);
    const [lastMasteryUpdateAt, setLastMasteryUpdateAt] = createSignal(
        Date.now(),
    );

    let bulkSyncInFlight = false;

    createEffect(() => {
        const payload: StoredMasteryPayloadV1 = {
            version: MASTERY_STORAGE_VERSION,
            accounts: accounts(),
        };
        try {
            localStorage.setItem(MASTERY_STORAGE_KEY, JSON.stringify(payload));
        } catch {
            // Ignore storage quota or private-mode failures
        }
    });

    const aggregatedMasteryByChampion = createMemo(() =>
        aggregateChampionMastery(accounts()),
    );

    const setPuuidSyncing = (puuid: string, syncing: boolean) => {
        setSyncingPuuids((prev) => {
            const next = new Set(prev);
            if (syncing) {
                next.add(puuid);
            } else {
                next.delete(puuid);
            }
            return next;
        });
    };

    const upsertSnapshot = (snapshot: MasteryAccountSnapshot) => {
        const champions = snapshotChampionsToRecord(snapshot);
        const syncedAt =
            Number.isFinite(snapshot.syncedAtMs) && snapshot.syncedAtMs > 0
                ? snapshot.syncedAtMs
                : Date.now();
        const incomingGameName = snapshot.gameName?.trim() ?? "";
        const incomingTagLine = snapshot.tagLine?.trim() ?? "";

        let savedAccount: StoredMasteryAccount | undefined;
        setAccounts((prev) => {
            const existingIdx = prev.findIndex(
                (acc) => acc.puuid === snapshot.puuid,
            );
            if (existingIdx !== -1) {
                const existing = prev[existingIdx]!;
                const updated: StoredMasteryAccount = {
                    ...existing,
                    gameName: incomingGameName || existing.gameName,
                    tagLine: incomingTagLine || existing.tagLine,
                    enabled: true,
                    lastSyncedAt: syncedAt,
                    lastSyncError: null,
                    champions,
                };
                savedAccount = updated;
                const next = [...prev];
                next[existingIdx] = updated;
                return next;
            }

            const created: StoredMasteryAccount = {
                puuid: snapshot.puuid,
                gameName: incomingGameName,
                tagLine: incomingTagLine,
                enabled: true,
                lastSyncedAt: syncedAt,
                lastSyncError: null,
                champions,
            };
            savedAccount = created;
            return [...prev, created];
        });
        setLastMasteryUpdateAt(Date.now());
        return savedAccount!;
    };

    const addAccountByRiotId = async (
        input: string,
    ): Promise<MasteryActionResult> => {
        const parsed = parseRiotIdInput(input);
        if (!parsed.ok) {
            return { ok: false, error: parsed.error };
        }
        if (!isDesktop) {
            return { ok: false, error: "League Client not connected" };
        }

        setIsAddingAccount(true);
        try {
            const snapshot = await lookupMasteryAccount(
                parsed.gameName,
                parsed.tagLine,
            );
            const account = upsertSnapshot(snapshot);
            return {
                ok: true,
                account,
                championCount: Object.keys(account.champions).length,
            };
        } catch (err) {
            return { ok: false, error: extractInvokeError(err) };
        } finally {
            setIsAddingAccount(false);
        }
    };

    const addCurrentAccount = async (): Promise<MasteryActionResult> => {
        if (!isDesktop) {
            return { ok: false, error: "League Client not connected" };
        }

        setIsAddingAccount(true);
        try {
            const snapshot = await fetchCurrentSummonerMastery();
            const account = upsertSnapshot(snapshot);
            return {
                ok: true,
                account,
                championCount: Object.keys(account.champions).length,
            };
        } catch (err) {
            return { ok: false, error: extractInvokeError(err) };
        } finally {
            setIsAddingAccount(false);
        }
    };

    const refreshAccount = async (
        puuid: string,
    ): Promise<MasteryActionResult> => {
        if (!isDesktop) {
            return { ok: false, error: "League Client not connected" };
        }
        const existing = accounts().find((acc) => acc.puuid === puuid);
        if (!existing) {
            return { ok: false, error: "Account not found" };
        }

        setPuuidSyncing(puuid, true);
        try {
            const snapshot = await fetchMasteryByPuuid(puuid);
            const champions = snapshotChampionsToRecord(snapshot);
            const syncedAt =
                Number.isFinite(snapshot.syncedAtMs) && snapshot.syncedAtMs > 0
                    ? snapshot.syncedAtMs
                    : Date.now();
            const incomingGameName = snapshot.gameName?.trim() ?? "";
            const incomingTagLine = snapshot.tagLine?.trim() ?? "";

            let updatedAccount: StoredMasteryAccount | undefined;
            setAccounts((prev) =>
                prev.map((acc) => {
                    if (acc.puuid !== puuid) return acc;
                    const updated: StoredMasteryAccount = {
                        ...acc,
                        gameName: incomingGameName || acc.gameName,
                        tagLine: incomingTagLine || acc.tagLine,
                        lastSyncedAt: syncedAt,
                        lastSyncError: null,
                        champions,
                    };
                    updatedAccount = updated;
                    return updated;
                }),
            );
            setLastMasteryUpdateAt(Date.now());
            const resolved = updatedAccount ?? existing;
            return {
                ok: true,
                account: resolved,
                championCount: Object.keys(resolved.champions).length,
            };
        } catch (err) {
            const errorMsg = extractInvokeError(err);
            setAccounts((prev) =>
                prev.map((acc) =>
                    acc.puuid === puuid
                        ? { ...acc, lastSyncError: errorMsg }
                        : acc,
                ),
            );
            return { ok: false, error: errorMsg };
        } finally {
            setPuuidSyncing(puuid, false);
        }
    };

    const refreshAllEnabledAccounts = async (options?: {
        minAgeMs?: number;
    }) => {
        if (!isDesktop || bulkSyncInFlight) return;
        const minAgeMs = options?.minAgeMs ?? 0;
        const now = Date.now();
        const targets = accounts().filter(
            (acc) => acc.enabled && now - acc.lastSyncedAt >= minAgeMs,
        );
        if (targets.length === 0) return;

        bulkSyncInFlight = true;
        try {
            for (const target of targets) {
                try {
                    await refreshAccount(target.puuid);
                } catch {
                    // Fail-soft sequential refresh
                }
            }
        } finally {
            bulkSyncInFlight = false;
        }
    };

    const setAccountEnabled = (puuid: string, enabled: boolean) => {
        setAccounts((prev) =>
            prev.map((acc) =>
                acc.puuid === puuid ? { ...acc, enabled } : acc,
            ),
        );
        setLastMasteryUpdateAt(Date.now());
    };

    const removeAccount = (puuid: string) => {
        setAccounts((prev) => prev.filter((acc) => acc.puuid !== puuid));
        setLastMasteryUpdateAt(Date.now());
    };

    const isAccountSyncing = (puuid: string) => syncingPuuids().has(puuid);

    return {
        accounts,
        aggregatedMasteryByChampion,
        lastMasteryUpdateAt,
        isAddingAccount,
        isAccountSyncing,
        addAccountByRiotId,
        addCurrentAccount,
        refreshAccount,
        refreshAllEnabledAccounts,
        setAccountEnabled,
        removeAccount,
    };
}

const MasteryContext =
    createContext<ReturnType<typeof createMasteryContext>>();

export function MasteryProvider(props: { children: JSXElement }) {
    return (
        <MasteryContext.Provider value={createMasteryContext()}>
            {props.children}
        </MasteryContext.Provider>
    );
}

export function useMastery() {
    const useCtx = useContext(MasteryContext);
    if (!useCtx) throw new Error("No MasteryContext found");

    return useCtx;
}
