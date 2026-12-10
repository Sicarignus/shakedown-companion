import type { Role } from "../models/Role";
import type {
    EvaluatedItemRecipe,
    EvaluatedRecipeComponent,
    ItemBuildsDataset,
    StaticItemMeta,
} from "./types";

export function normalizeOwnedItemId(
    itemId: string | number,
    itemMeta?: Record<string, StaticItemMeta>,
) {
    const rawId = String(itemId).trim();
    const baseId = itemMeta?.[rawId]?.baseItemId?.trim();
    return baseId && baseId.length > 0 ? baseId : rawId;
}

export function isItemOwned(
    targetItemId: string,
    inventoryItemIds: readonly number[],
    itemMeta?: Record<string, StaticItemMeta>,
) {
    const normalizedTarget = normalizeOwnedItemId(targetItemId, itemMeta);
    if (!normalizedTarget) return false;

    for (const rawItemId of inventoryItemIds) {
        if (!Number.isFinite(rawItemId) || rawItemId <= 0) continue;
        if (normalizeOwnedItemId(rawItemId, itemMeta) === normalizedTarget) {
            return true;
        }
    }

    return false;
}

function consumeSubcomponentGold(
    itemId: string,
    availableCounts: Map<string, number>,
    itemMeta: Record<string, StaticItemMeta>,
) {
    const meta = itemMeta[itemId];
    if (!meta) return 0;

    const currentCount = availableCounts.get(itemId) ?? 0;
    if (currentCount > 0) {
        availableCounts.set(itemId, currentCount - 1);
        return Math.max(0, meta.goldTotal);
    }

    if (!meta.from || meta.from.length === 0) {
        return 0;
    }

    let subOwnedGold = 0;
    for (const subId of meta.from) {
        subOwnedGold += consumeSubcomponentGold(subId, availableCounts, itemMeta);
    }

    return Math.min(Math.max(0, meta.goldTotal), subOwnedGold);
}

export function evaluateItemRecipe(
    targetItemId: string,
    inventoryItemIds: readonly number[],
    itemMeta: Record<string, StaticItemMeta> = {},
): EvaluatedItemRecipe {
    if (isItemOwned(targetItemId, inventoryItemIds, itemMeta)) {
        return {
            owned: true,
            remainingGold: 0,
            components: [],
        };
    }

    const targetKey = normalizeOwnedItemId(targetItemId, itemMeta);
    const targetMeta = itemMeta[targetKey] ?? itemMeta[String(targetItemId)];
    if (!targetMeta) {
        return {
            owned: false,
            remainingGold: 0,
            components: [],
        };
    }

    const availableCounts = new Map<string, number>();
    for (const rawId of inventoryItemIds) {
        if (!Number.isFinite(rawId) || rawId <= 0) continue;
        const key = normalizeOwnedItemId(rawId, itemMeta);
        availableCounts.set(key, (availableCounts.get(key) ?? 0) + 1);
    }

    const directFrom = targetMeta.from ?? [];
    if (directFrom.length === 0) {
        return {
            owned: false,
            remainingGold: Math.max(0, targetMeta.goldTotal),
            components: [],
        };
    }

    // Match direct components first so an already-complete epic item never gets
    // bypassed by consuming loose basic components meant for another branch.
    const matchedDirect = directFrom.map((compId) => {
        const count = availableCounts.get(compId) ?? 0;
        if (count > 0) {
            availableCounts.set(compId, count - 1);
            return true;
        }
        return false;
    });

    let ownedComponentGold = 0;
    const groupedComponents = new Map<string, EvaluatedRecipeComponent>();

    for (let i = 0; i < directFrom.length; i++) {
        const compId = directFrom[i]!;
        const compMeta = itemMeta[compId];
        const compGold = Math.max(0, compMeta?.goldTotal ?? 0);
        const directlyOwned = matchedDirect[i] ?? false;

        if (directlyOwned) {
            ownedComponentGold += compGold;
        } else if (compMeta?.from?.length) {
            let subOwnedGold = 0;
            for (const subId of compMeta.from) {
                subOwnedGold += consumeSubcomponentGold(
                    subId,
                    availableCounts,
                    itemMeta,
                );
            }
            ownedComponentGold += Math.min(compGold, subOwnedGold);
        }

        const existing = groupedComponents.get(compId);
        if (existing) {
            existing.requiredCount += 1;
            if (directlyOwned) {
                existing.ownedCount += 1;
            }
        } else {
            groupedComponents.set(compId, {
                itemId: compId,
                name: compMeta?.name ?? `Item ${compId}`,
                icon: compMeta?.icon ?? `${compId}.png`,
                goldTotal: compGold,
                requiredCount: 1,
                ownedCount: directlyOwned ? 1 : 0,
            });
        }
    }

    return {
        owned: false,
        remainingGold: Math.max(0, targetMeta.goldTotal - ownedComponentGold),
        components: Array.from(groupedComponents.values()),
    };
}

export function resolveRoleBuild(
    builds: ItemBuildsDataset["builds"],
    championId: string | number,
    preferredRole: Role | null,
) {
    const champBuilds = builds[String(championId)];
    if (!champBuilds) return undefined;

    if (preferredRole !== null) {
        const exact = champBuilds[String(preferredRole)];
        if (exact) return exact;
    }

    let bestRoleBuild = undefined;
    for (const candidate of Object.values(champBuilds)) {
        if (!candidate) continue;
        if (!bestRoleBuild || candidate.games > bestRoleBuild.games) {
            bestRoleBuild = candidate;
        }
    }

    return bestRoleBuild;
}
