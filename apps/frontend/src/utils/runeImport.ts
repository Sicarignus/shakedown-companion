import { invoke } from "@tauri-apps/api/core";
import type {
    RunePageEntry,
    StaticGameData,
} from "@shakedown/core/src/builds/types";

export const LAST_IMPORTED_RUNE_PAGE_STORAGE_KEY =
    "shakedown-last-imported-rune-page-v1";

export type RuneImportPayload = {
    name: string;
    primaryStyleId: number;
    subStyleId: number;
    selectedPerkIds: number[];
};

export type ImportRunePageResponse = {
    pageId: number;
    pageName: string;
    replacedPageId?: number | null;
};

function normalizeAccountKey(accountKey?: string) {
    const trimmed = accountKey?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : "default";
}

function readStoredPageMap(): Record<string, number> {
    if (typeof localStorage === "undefined") return {};
    try {
        const raw = localStorage.getItem(LAST_IMPORTED_RUNE_PAGE_STORAGE_KEY);
        if (!raw) return {};
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return {};
        }
        const result: Record<string, number> = {};
        for (const [key, value] of Object.entries(parsed)) {
            if (
                typeof value === "number" &&
                Number.isInteger(value) &&
                value > 0
            ) {
                result[key] = value;
            }
        }
        return result;
    } catch {
        return {};
    }
}

export function getLastImportedRunePageId(accountKey?: string) {
    const map = readStoredPageMap();
    const id = map[normalizeAccountKey(accountKey)];
    return typeof id === "number" && Number.isInteger(id) && id > 0
        ? id
        : undefined;
}

export function saveLastImportedRunePageId(pageId: number, accountKey?: string) {
    if (!Number.isInteger(pageId) || pageId <= 0) return;
    if (typeof localStorage === "undefined") return;
    try {
        const map = readStoredPageMap();
        map[normalizeAccountKey(accountKey)] = pageId;
        localStorage.setItem(
            LAST_IMPORTED_RUNE_PAGE_STORAGE_KEY,
            JSON.stringify(map),
        );
    } catch {
        // Ignore storage quota or privacy-mode errors.
    }
}

export function resolveKeystoneName(
    runePage: RunePageEntry | null | undefined,
    staticGameData: StaticGameData | undefined,
) {
    const keystoneId = runePage?.primaryPerks?.[0];
    if (!keystoneId || !Number.isInteger(keystoneId) || keystoneId <= 0) {
        return undefined;
    }

    const fromMeta = staticGameData?.runeMeta?.[String(keystoneId)]?.name?.trim();
    if (fromMeta) return fromMeta;

    const slotZero =
        staticGameData?.runeTrees?.[String(runePage.primaryStyleId)]?.slots?.[0];
    const fromTree = slotZero?.find((r) => r.id === keystoneId)?.name?.trim();
    return fromTree || undefined;
}

export function buildRuneImportPayload(
    runePage: RunePageEntry | null | undefined,
    championName: string,
    keystoneName?: string,
): RuneImportPayload | null {
    if (!runePage) return null;

    if (
        !Number.isInteger(runePage.primaryStyleId) ||
        runePage.primaryStyleId <= 0 ||
        !Number.isInteger(runePage.subStyleId) ||
        runePage.subStyleId <= 0
    ) {
        return null;
    }

    const selectedPerkIds = [
        ...runePage.primaryPerks.slice(0, 4),
        ...runePage.secondaryPerks.slice(0, 2),
        ...runePage.statShards.slice(0, 3),
    ];

    if (
        selectedPerkIds.length !== 9 ||
        selectedPerkIds.some((id) => !Number.isInteger(id) || id <= 0)
    ) {
        return null;
    }

    const cleanChamp = championName.trim();
    const cleanKeystone = keystoneName?.trim();
    const name = cleanKeystone
        ? cleanChamp
            ? `${cleanChamp} - ${cleanKeystone}`
            : cleanKeystone
        : cleanChamp || "Shakedown Runes";

    return {
        name,
        primaryStyleId: runePage.primaryStyleId,
        subStyleId: runePage.subStyleId,
        selectedPerkIds,
    };
}

export function getRuneImportErrorMessage(err: unknown) {
    if (typeof err === "string" && err.trim().length > 0) {
        return err.trim();
    }
    if (err instanceof Error && err.message.trim().length > 0) {
        return err.message.trim();
    }
    return "Could not import rune page to League Client.";
}

export async function importRunePageToClient(
    payload: RuneImportPayload,
    accountKey?: string,
) {
    const preferredReplacePageId = getLastImportedRunePageId(accountKey);
    const response = await invoke<ImportRunePageResponse>("import_rune_page", {
        request: {
            ...payload,
            ...(preferredReplacePageId !== undefined
                ? { preferredReplacePageId }
                : {}),
        },
    });
    if (response?.pageId > 0) {
        saveLastImportedRunePageId(response.pageId, accountKey);
    }
    return response;
}
