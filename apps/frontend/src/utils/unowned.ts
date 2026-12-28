import type { ShakedownConfig } from "@shakedown/core/src/models/user/Config";

export type UnownedPlacement = ShakedownConfig["unownedPlacement"];

/**
 * Returns true only when an owned/pickable champion set is loaded (non-empty)
 * and does not include the given champion key.
 */
export function isChampionUnowned(
    championKey: string,
    ownedChampions: ReadonlySet<string>,
): boolean {
    if (ownedChampions.size === 0) return false;
    return !ownedChampions.has(championKey);
}

/**
 * Applies the user's "Place unowned champion suggestions at…" setting to any
 * champion suggestion list while preserving original sort order within groups.
 * When `ownedChampions` is empty (offline / manual mode), all entries stay intact.
 */
export function applyUnownedPlacement<T extends { championKey: string }>(
    items: readonly T[],
    ownedChampions: ReadonlySet<string>,
    placement: UnownedPlacement,
): (T & { isUnowned: boolean })[] {
    if (ownedChampions.size === 0) {
        return items.map((item) => ({ ...item, isUnowned: false }));
    }

    if (placement === "hidden") {
        return items
            .filter((item) => ownedChampions.has(item.championKey))
            .map((item) => ({ ...item, isUnowned: false }));
    }

    if (placement === "bottom") {
        const owned: (T & { isUnowned: boolean })[] = [];
        const unowned: (T & { isUnowned: boolean })[] = [];
        for (const item of items) {
            if (ownedChampions.has(item.championKey)) {
                owned.push({ ...item, isUnowned: false });
            } else {
                unowned.push({ ...item, isUnowned: true });
            }
        }
        return [...owned, ...unowned];
    }

    return items.map((item) => ({
        ...item,
        isUnowned: !ownedChampions.has(item.championKey),
    }));
}
