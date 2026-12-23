import type { SkillMaxOrderEntry } from "./types";

export type SkillSlot = "Q" | "W" | "E" | "R";

export type ImpliedSkillOrder = {
    firstMax: SkillSlot | undefined;
    secondHint: SkillSlot | undefined;
    counts: Record<SkillSlot, number>;
    reached5: boolean;
};

const ALL_SLOTS: readonly SkillSlot[] = ["Q", "W", "E", "R"];

export function inferSkillOrderFromSequence(
    sequence: readonly string[] | undefined,
): ImpliedSkillOrder {
    const counts: Record<SkillSlot, number> = { Q: 0, W: 0, E: 0, R: 0 };
    if (!sequence || sequence.length === 0) {
        return {
            firstMax: undefined,
            secondHint: undefined,
            counts,
            reached5: false,
        };
    }

    let firstMax: SkillSlot | undefined;
    let reached5 = false;

    for (const raw of sequence) {
        if (raw === "Q" || raw === "W" || raw === "E" || raw === "R") {
            counts[raw] += 1;
            if (!firstMax && counts[raw] === 5) {
                firstMax = raw;
                reached5 = true;
            }
        }
    }

    if (!firstMax) {
        const ranked = ALL_SLOTS.filter(
            (slot) => slot !== "R" || counts.R >= 3,
        ).sort((a, b) => counts[b] - counts[a]);
        const top = ranked[0];
        const runner = ranked[1];
        if (top && counts[top] > 0 && counts[top] > (runner ? counts[runner] : 0)) {
            firstMax = top;
        }
    }

    let secondHint: SkillSlot | undefined;
    if (firstMax) {
        const remaining = ALL_SLOTS.filter(
            (slot) => slot !== firstMax && (slot !== "R" || counts.R >= 3),
        ).sort((a, b) => counts[b] - counts[a]);
        const best = remaining[0];
        const next = remaining[1];
        if (best && counts[best] > 0 && counts[best] > (next ? counts[next] : 0)) {
            secondHint = best;
        }
    }

    return { firstMax, secondHint, counts, reached5 };
}

export function doesSkillSequenceMatchMaxOrder(
    sequence: readonly string[] | undefined,
    targetOrder: readonly string[] | undefined,
    mode: "full" | "first" = "first",
) {
    if (!sequence || sequence.length === 0 || !targetOrder || targetOrder.length === 0) {
        return false;
    }

    const implied = inferSkillOrderFromSequence(sequence);
    if (!implied.firstMax || implied.firstMax !== targetOrder[0]) {
        return false;
    }

    if (mode === "first") {
        return true;
    }

    if (targetOrder.length >= 2 && implied.secondHint !== undefined) {
        return implied.secondHint === targetOrder[1];
    }

    return true;
}

export function resolveActiveSkillOrderView(params: {
    earlySkillOrder?: readonly SkillSlot[];
    skillMaxOrders?: readonly SkillMaxOrderEntry[];
    selectedIndex?: number;
    fallbackOrder?: readonly string[];
}) {
    const orders = params.skillMaxOrders ?? [];
    const safeIndex =
        orders.length > 0 &&
        params.selectedIndex !== undefined &&
        params.selectedIndex >= 0 &&
        params.selectedIndex < orders.length
            ? params.selectedIndex
            : 0;

    const activeStat = orders[safeIndex];
    const activeOrder = activeStat?.order ?? params.fallbackOrder;

    let activeSequence: readonly SkillSlot[] | undefined;
    if (activeStat?.earlySkillOrder && activeStat.earlySkillOrder.length > 0) {
        activeSequence = activeStat.earlySkillOrder;
    } else if (
        params.earlySkillOrder &&
        params.earlySkillOrder.length > 0 &&
        (!activeOrder ||
            doesSkillSequenceMatchMaxOrder(
                params.earlySkillOrder,
                activeOrder,
                "first",
            ))
    ) {
        activeSequence = params.earlySkillOrder;
    }

    return {
        activeIndex: safeIndex,
        activeStat,
        activeOrder,
        activeSequence,
        sequenceUnavailableForOrder:
            Boolean(activeOrder) &&
            !activeSequence &&
            Boolean(params.earlySkillOrder?.length),
    };
}
