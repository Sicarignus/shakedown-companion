import { normalizeOwnedItemId } from "@shakedown/core/src/builds";
import type { StaticItemMeta } from "@shakedown/core/src/builds/types";

/**
 * Normalizes an item ID for matching across Core Builds, Situational Items,
 * and live inventory arrays.
 *
 * - Always resolves `itemMeta[id].baseItemId` via `@shakedown/core`'s `normalizeOwnedItemId`
 *   (handles Ornn/upgrade variants identically to `isItemOwned`).
 * - When `normalizeArenaIds` is enabled, also maps 6-digit Arena copy IDs (`22xxxx`,
 *   excluding anvils/vouchers `220000`–`220999`) to their 4-digit base ID (`xxxx`).
 */
export function normalizeSituationalItemId(
    itemId: string | number,
    itemMeta?: Record<string, StaticItemMeta>,
    normalizeArenaIds = false,
): string {
    const normalized = normalizeOwnedItemId(itemId, itemMeta);
    if (!normalized) return "";
    if (normalizeArenaIds && /^22\d{4}$/.test(normalized)) {
        const basePart = normalized.slice(2);
        if (Number(basePart) >= 1000) {
            return basePart;
        }
    }
    return normalized;
}

/**
 * Checks whether `targetItemId` is owned in the live inventory, using the same
 * normalization rules as `filterBuiltCoreSituationalItems`.
 */
export function isItemBuiltInLive(
    targetItemId: string,
    inventoryIds: readonly number[],
    itemMeta?: Record<string, StaticItemMeta>,
    normalizeArenaIds = false,
): boolean {
    if (inventoryIds.length === 0) return false;
    const target = normalizeSituationalItemId(
        targetItemId,
        itemMeta,
        normalizeArenaIds,
    );
    if (!target) return false;

    for (const rawId of inventoryIds) {
        if (!Number.isFinite(rawId) || rawId <= 0) continue;
        if (
            normalizeSituationalItemId(rawId, itemMeta, normalizeArenaIds) ===
            target
        ) {
            return true;
        }
    }
    return false;
}

export function buildCoreItemIdSet(
    coreBuilds: readonly { itemIds: readonly string[] }[],
    itemMeta?: Record<string, StaticItemMeta>,
    normalizeArenaIds = false,
): Set<string> {
    const ids = new Set<string>();
    for (const build of coreBuilds) {
        for (const itemId of build.itemIds) {
            const norm = normalizeSituationalItemId(
                itemId,
                itemMeta,
                normalizeArenaIds,
            );
            if (norm) ids.add(norm);
        }
    }
    return ids;
}

export function buildLiveInventoryItemIdSet(
    inventoryIds: readonly number[],
    itemMeta?: Record<string, StaticItemMeta>,
    normalizeArenaIds = false,
): Set<string> {
    const ids = new Set<string>();
    for (const rawId of inventoryIds) {
        if (!Number.isFinite(rawId) || rawId <= 0) continue;
        const norm = normalizeSituationalItemId(
            rawId,
            itemMeta,
            normalizeArenaIds,
        );
        if (norm) ids.add(norm);
    }
    return ids;
}

/**
 * Filters Situational Items BEFORE slicing to `limit`:
 * hides an item strictly if and only if BOTH conditions hold:
 *   1. It appears in the currently displayed Core Build Paths (`isInCoreBuilds`).
 *   2. It is currently built in the viewed champion's live inventory (`isBuiltInLiveGame`).
 *
 * Counter-cases preserved:
 * - Built situational-only items (not in Core Builds) stay visible.
 * - Unbuilt Core Build items stay visible.
 * - Outside live games (`inventoryIds` empty), the list is unchanged.
 */
export function filterBuiltCoreSituationalItems<
    T extends { itemId: string },
>(params: {
    situational: readonly T[];
    coreBuilds: readonly { itemIds: readonly string[] }[];
    inventoryIds: readonly number[];
    itemMeta?: Record<string, StaticItemMeta>;
    limit?: number;
    normalizeArenaIds?: boolean;
}): T[] {
    const limit = params.limit ?? 6;
    if (params.inventoryIds.length === 0) {
        return params.situational.slice(0, limit);
    }

    const normalizeArenaIds = Boolean(params.normalizeArenaIds);
    const builtLiveIds = buildLiveInventoryItemIdSet(
        params.inventoryIds,
        params.itemMeta,
        normalizeArenaIds,
    );
    if (builtLiveIds.size === 0) {
        return params.situational.slice(0, limit);
    }

    const coreIds = buildCoreItemIdSet(
        params.coreBuilds,
        params.itemMeta,
        normalizeArenaIds,
    );
    if (coreIds.size === 0) {
        return params.situational.slice(0, limit);
    }

    return params.situational
        .filter((item) => {
            const norm = normalizeSituationalItemId(
                item.itemId,
                params.itemMeta,
                normalizeArenaIds,
            );
            if (!norm) return true;
            return !(coreIds.has(norm) && builtLiveIds.has(norm));
        })
        .slice(0, limit);
}
