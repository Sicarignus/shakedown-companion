import type { Role } from "../models/Role";
import type {
    EvaluatedItemRecipe,
    EvaluatedRecipeComponent,
    ItemBuildsDataset,
    ItemStatEntry,
    ResolvedRoleBuild,
    RoleItemBuildData,
    StaticItemMeta,
} from "./types";

export const TEAR_FAMILY_MAP: Record<string, string> = {
    "3040": "3003", // Seraph's Embrace -> Archangel's Staff
    "3042": "3004", // Muramana -> Manamune
    "3121": "3119", // Fimbulwinter -> Winter's Approach
};

export const MUTUAL_EXCLUSION_GROUPS: ReadonlyArray<
    readonly [string, ReadonlySet<string>]
> = [
    ["lifeline", new Set(["2525", "3156", "3053", "6673", "3003", "3040"])],
    ["armor_pen", new Set(["3033", "3036", "6694", "3302", "3071"])],
    ["blight", new Set(["3135", "3137", "8010", "3302"])],
    ["tear", new Set(["3003", "3040", "3004", "3042", "3119", "3121"])],
    ["hydra", new Set(["3074", "3748", "6698", "6631"])],
    ["immolate", new Set(["3068", "6664"])],
];

export function normalizeFamilyId(itemId: string) {
    return TEAR_FAMILY_MAP[itemId] ?? itemId;
}

export function getItemExclusionGroups(
    itemId: string,
    itemMeta?: Record<string, StaticItemMeta>,
) {
    const normalized = normalizeOwnedItemId(itemId, itemMeta);
    const familyId = normalizeFamilyId(normalized);
    const groups = new Set<string>([`id:${familyId}`]);

    for (const [groupName, members] of MUTUAL_EXCLUSION_GROUPS) {
        if (members.has(normalized) || members.has(String(itemId).trim())) {
            groups.add(groupName);
        }
    }

    return groups;
}

export function filterSituationalItems(
    situational: readonly ItemStatEntry[],
    ownedItemIds: readonly number[],
    itemMeta?: Record<string, StaticItemMeta>,
    limit = 6,
) {
    if (limit <= 0 || situational.length === 0) return [] as ItemStatEntry[];

    const ownedGroups = new Set<string>();
    for (const rawId of ownedItemIds) {
        if (!Number.isFinite(rawId) || rawId <= 0) continue;
        for (const group of getItemExclusionGroups(String(Math.trunc(rawId)), itemMeta)) {
            ownedGroups.add(group);
        }
    }

    const filtered: ItemStatEntry[] = [];
    const seenFamilies = new Set<string>();

    for (const entry of situational) {
        if (filtered.length >= limit) break;
        if (isItemOwned(entry.itemId, ownedItemIds, itemMeta)) continue;

        const baseId = normalizeOwnedItemId(entry.itemId, itemMeta);
        const famId = normalizeFamilyId(baseId);
        if (seenFamilies.has(famId)) continue;

        const candidateGroups = getItemExclusionGroups(entry.itemId, itemMeta);
        let conflicts = false;
        for (const group of candidateGroups) {
            if (ownedGroups.has(group)) {
                conflicts = true;
                break;
            }
        }
        if (conflicts) continue;

        seenFamilies.add(famId);
        filtered.push(entry);
    }

    return filtered;
}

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

export const LOW_SAMPLE_PATCH_GAMES_THRESHOLD = 1000;

function resolveSnapshotFromEntry(
    entry: RoleItemBuildData,
    use30DayStabilize: boolean,
    minPatchGames: number,
): Omit<ResolvedRoleBuild, "role"> | null {
    const current = entry.currentPatch;
    const thirty = entry.thirtyDays;

    if (!use30DayStabilize) {
        if (current && current.games > 0) {
            return {
                snapshot: current,
                used30DayData: false,
                source: "current-patch",
            };
        }
        return null;
    }

    if (
        current &&
        current.games >= minPatchGames &&
        current.coreBuilds.length > 0
    ) {
        return {
            snapshot: current,
            used30DayData: false,
            source: "current-patch",
        };
    }

    if (thirty && thirty.games > 0) {
        return {
            snapshot: thirty,
            used30DayData: true,
            source: "30-days",
        };
    }

    if (current && current.games > 0) {
        return {
            snapshot: current,
            used30DayData: false,
            source: "current-patch",
        };
    }

    return null;
}

export function resolveRoleBuild(
    builds: ItemBuildsDataset["builds"],
    championId: string | number,
    preferredRole: Role | null,
    options?: {
        use30DayStabilize?: boolean;
        minPatchGames?: number;
    },
): ResolvedRoleBuild | null {
    const use30DayStabilize = options?.use30DayStabilize ?? true;
    const minPatchGames =
        options?.minPatchGames ?? LOW_SAMPLE_PATCH_GAMES_THRESHOLD;

    const champBuilds = builds[String(championId)];
    if (!champBuilds) return null;

    if (preferredRole !== null) {
        const requestedKey = String(preferredRole);
        const exact = champBuilds[requestedKey];
        if (exact) {
            const resolved = resolveSnapshotFromEntry(
                exact,
                use30DayStabilize,
                minPatchGames,
            );
            return resolved ? { ...resolved, role: requestedKey } : null;
        }
    }

    let best: ResolvedRoleBuild | null = null;
    for (const [roleKey, candidate] of Object.entries(champBuilds)) {
        if (!candidate) continue;
        const resolved = resolveSnapshotFromEntry(
            candidate,
            use30DayStabilize,
            minPatchGames,
        );
        if (!resolved) continue;
        if (!best || resolved.snapshot.games > best.snapshot.games) {
            best = { ...resolved, role: roleKey };
        }
    }

    return best;
}
