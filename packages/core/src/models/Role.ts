import { LolalyticsRole } from "../../../../apps/dataset/src/lolalytics/roles";

export const Role = {
    Top: 0,
    Jungle: 1,
    Middle: 2,
    Bottom: 3,
    Support: 4,
} as const;

export type Role = (typeof ROLES)[number];

export const ROLES = [0, 1, 2, 3, 4] as const;

export const displayNameByRole = {
    [Role.Top]: "Top",
    [Role.Jungle]: "Jungle",
    [Role.Middle]: "Middle",
    [Role.Bottom]: "Bottom",
    [Role.Support]: "Support",
};

export function getRoleFromString(role: LolalyticsRole): Role {
    switch (role) {
        case "top":
            return Role.Top;
        case "jungle":
            return Role.Jungle;
        case "middle":
            return Role.Middle;
        case "bottom":
            return Role.Bottom;
        case "support":
            return Role.Support;
    }
}

export const SHORT_ROLE_LABELS: Record<Role, string> = {
    [Role.Top]: "TOP",
    [Role.Jungle]: "JGL",
    [Role.Middle]: "MID",
    [Role.Bottom]: "BOT",
    [Role.Support]: "SUP",
};

export function sortTeamByCanonicalRole<T extends { role?: Role }>(
    slots: readonly T[],
) {
    return slots
        .map((item, originalIndex) => ({ item, originalIndex }))
        .sort((a, b) => {
            const roleA = a.item.role ?? 99;
            const roleB = b.item.role ?? 99;
            if (roleA !== roleB) return roleA - roleB;
            return a.originalIndex - b.originalIndex;
        })
        .map(({ item }) => item);
}

export type CanonicalLaneCell<T> = {
    item: T;
    originalIndex: number;
};

export function alignTeamToCanonicalSlots<T extends { role?: Role }>(
    slots: readonly T[],
) {
    const lanes: (CanonicalLaneCell<T> | undefined)[] = Array.from(
        { length: ROLES.length },
        () => undefined,
    );
    const overflow: CanonicalLaneCell<T>[] = [];

    for (let originalIndex = 0; originalIndex < slots.length; originalIndex++) {
        const item = slots[originalIndex]!;
        const role = item.role;
        if (role !== undefined && role >= 0 && role < ROLES.length && !lanes[role]) {
            lanes[role] = { item, originalIndex };
        } else {
            overflow.push({ item, originalIndex });
        }
    }

    return { lanes, overflow };
}
