import type {
    LolChampSelectChampSelectPlayerSelection,
    LolChampSelectChampSelectSession,
} from "../types/Lcu";
import { normalizeValidLcuPuuid } from "./masteryComfort";

export type LocalSummonerNameFallback = {
    puuid?: string | null;
    gameName?: string | null;
    tagLine?: string | null;
    displayName?: string | null;
};

export type ResolvedAllyPickSlot = {
    pickSlotIndex: number;
    member: LolChampSelectChampSelectPlayerSelection;
    cellId: number;
    puuid: string | null;
    playerName: string | null;
    fullRiotId: string | null;
    isLocalPlayer: boolean;
    isAnonymous: boolean;
};

/**
 * Derives canonical real-time SR ally pick order (Pick 1..5 -> indices 0..4).
 * Uses `session.actions` (`type === "pick"`) in phase order as primary source of truth
 * so every accepted Pick Order Swap immediately reorders slots, falling back to
 * ascending `cellId` (then original array order) when pick actions are absent/incomplete.
 *
 * Strictly respects Solo/Duo anonymity (`nameVisibilityType === "HIDDEN"` or no valid
 * `puuid`/`summonerId`) by returning `playerName: null`, `fullRiotId: null`, `puuid: null`.
 */
export function resolveAllyPickOrder(
    session: Pick<
        LolChampSelectChampSelectSession,
        "actions" | "myTeam" | "localPlayerCellId"
    >,
    localSummoner?: LocalSummonerNameFallback,
): ResolvedAllyPickSlot[] {
    const myTeam = session.myTeam ?? [];
    if (myTeam.length === 0) return [];

    const memberByCellId = new Map<
        number,
        {
            member: LolChampSelectChampSelectPlayerSelection;
            originalIndex: number;
        }
    >();
    myTeam.forEach((member, originalIndex) => {
        memberByCellId.set(member.cellId, { member, originalIndex });
    });

    const orderedCellIds: number[] = [];
    const seenCellIds = new Set<number>();
    const flatActions = (session.actions ?? []).flat();

    for (const action of flatActions) {
        if (action.type !== "pick") continue;
        if (!memberByCellId.has(action.actorCellId)) continue;
        if (seenCellIds.has(action.actorCellId)) continue;
        seenCellIds.add(action.actorCellId);
        orderedCellIds.push(action.actorCellId);
    }

    const remaining = myTeam
        .map((member, originalIndex) => ({ member, originalIndex }))
        .filter(({ member }) => !seenCellIds.has(member.cellId))
        .sort((a, b) => {
            const cellDiff = a.member.cellId - b.member.cellId;
            if (cellDiff !== 0) return cellDiff;
            return a.originalIndex - b.originalIndex;
        });

    for (const { member } of remaining) {
        if (seenCellIds.has(member.cellId)) continue;
        seenCellIds.add(member.cellId);
        orderedCellIds.push(member.cellId);
    }

    const localPuuid = normalizeValidLcuPuuid(localSummoner?.puuid);

    return orderedCellIds.map((cellId, pickSlotIndex) => {
        const entry = memberByCellId.get(cellId)!;
        const member = entry.member;
        const normalizedPuuid = normalizeValidLcuPuuid(member.puuid);
        const summonerId =
            typeof member.summonerId === "number" && member.summonerId > 0
                ? member.summonerId
                : 0;
        const isLocalPlayer =
            member.cellId === session.localPlayerCellId ||
            Boolean(
                normalizedPuuid &&
                    localPuuid &&
                    normalizedPuuid.toLowerCase() === localPuuid.toLowerCase(),
            );

        const isHiddenByLcu =
            (member.nameVisibilityType ?? "").trim().toUpperCase() === "HIDDEN";
        const isAnonymous =
            !isLocalPlayer &&
            (isHiddenByLcu || (!normalizedPuuid && summonerId <= 0));

        let playerName: string | null = null;
        let fullRiotId: string | null = null;

        if (!isAnonymous) {
            let gameName = (
                member.gameName ??
                member.riotIdGameName ??
                ""
            ).trim();
            let tagLine = (
                member.tagLine ??
                member.riotIdTagLine ??
                ""
            ).trim();

            if (!gameName && isLocalPlayer && localSummoner) {
                gameName = (
                    localSummoner.gameName ??
                    localSummoner.displayName ??
                    ""
                ).trim();
                if (!tagLine) {
                    tagLine = (localSummoner.tagLine ?? "").trim();
                }
            }

            if (gameName) {
                playerName = gameName;
                fullRiotId = tagLine ? `${gameName}#${tagLine}` : gameName;
            }
        }

        return {
            pickSlotIndex,
            member,
            cellId: member.cellId,
            puuid: isAnonymous ? null : normalizedPuuid,
            playerName,
            fullRiotId,
            isLocalPlayer,
            isAnonymous,
        };
    });
}

/**
 * If the user had their own pick slot selected and a Pick Order Swap moves the local
 * player to a different index, returns the new slot index so focus follows them.
 * Never hijacks focus when inspecting an opponent slot, another teammate, or bans.
 */
export function computeNextSelectionAfterPickOrderSwap(params: {
    selection: {
        type: "pick" | "ban";
        team: "ally" | "opponent" | undefined;
        index: number;
    };
    prevLocalSlotIndex: number;
    nextLocalSlotIndex: number;
}): number | null {
    if (params.selection.type !== "pick" || params.selection.team !== "ally") {
        return null;
    }
    if (params.prevLocalSlotIndex < 0 || params.nextLocalSlotIndex < 0) {
        return null;
    }
    if (params.prevLocalSlotIndex === params.nextLocalSlotIndex) {
        return null;
    }
    if (params.selection.index !== params.prevLocalSlotIndex) {
        return null;
    }
    return params.nextLocalSlotIndex;
}
