import type {
    RunePageEntry,
    StaticGameData,
    SummonerPairEntry,
} from "@shakedown/core/src/builds/types";
import type { ChampionData } from "@shakedown/core/src/models/dataset/ChampionData";
import type { LiveGameSnapshot, LiveRunes } from "../api/live-api";
import { resolveDatasetChampionKey } from "./loadingRoleSync";
import { matchesActiveRiotId } from "./matchPhase";

export type BuildSelectionTarget = number | "equipped";

export function areNumberArraysEqual(
    prev: readonly number[] | null | undefined,
    next: readonly number[] | null | undefined,
): boolean {
    if (prev === next) return true;
    if (!prev || !next || prev.length !== next.length) return false;
    for (let i = 0; i < prev.length; i++) {
        if (prev[i] !== next[i]) return false;
    }
    return true;
}

export function areLiveRunesEqual(
    prev: LiveRunes | null | undefined,
    next: LiveRunes | null | undefined,
): boolean {
    if (prev === next) return true;
    if (!prev || !next) return false;
    return (
        (prev.keystoneId ?? null) === (next.keystoneId ?? null) &&
        (prev.primaryStyleId ?? null) === (next.primaryStyleId ?? null) &&
        (prev.subStyleId ?? null) === (next.subStyleId ?? null) &&
        areNumberArraysEqual(prev.generalRuneIds, next.generalRuneIds) &&
        areNumberArraysEqual(prev.statShardIds, next.statShardIds)
    );
}

export function normalizePositiveIds(
    ids: readonly number[] | null | undefined,
): number[] {
    if (!ids) return [];
    return ids.filter((id) => Number.isFinite(id) && id > 0);
}

export function normalizeActivePlayerRunes(
    snap: Pick<LiveGameSnapshot, "phase" | "activePlayerRunes">,
): LiveRunes | null {
    if (snap.phase === "not_in_game" || !snap.activePlayerRunes) {
        return null;
    }
    const raw = snap.activePlayerRunes;
    const keystoneId =
        raw.keystoneId && raw.keystoneId > 0 ? raw.keystoneId : null;
    const primaryStyleId =
        raw.primaryStyleId && raw.primaryStyleId > 0
            ? raw.primaryStyleId
            : null;
    const subStyleId =
        raw.subStyleId && raw.subStyleId > 0 ? raw.subStyleId : null;
    const generalRuneIds = normalizePositiveIds(raw.generalRuneIds);
    const statShardIds = normalizePositiveIds(raw.statShardIds);

    if (
        keystoneId === null &&
        primaryStyleId === null &&
        subStyleId === null &&
        generalRuneIds.length === 0 &&
        statShardIds.length === 0
    ) {
        return null;
    }

    return {
        keystoneId,
        primaryStyleId,
        subStyleId,
        generalRuneIds,
        statShardIds,
    };
}

export function extractActivePlayerSummonerSpellIds(
    snap: Pick<LiveGameSnapshot, "phase" | "activePlayerRiotId" | "players">,
): number[] | null {
    if (snap.phase === "not_in_game") return null;
    const selfPlayer = snap.players.find((p) =>
        matchesActiveRiotId(p, snap.activePlayerRiotId),
    );
    const ids = normalizePositiveIds(selfPlayer?.summonerSpellIds);
    return ids.length > 0 ? ids : null;
}

export function hasActionableLiveRuneIdentity(
    liveRunes: LiveRunes | null | undefined,
): boolean {
    if (!liveRunes) return false;
    return (
        (liveRunes.keystoneId ?? 0) > 0 || liveRunes.generalRuneIds.length > 0
    );
}

export function resolveSnapshotInventoryIds(params: {
    champId: string | undefined;
    isSelf: boolean;
    snap: Pick<
        LiveGameSnapshot,
        "phase" | "activePlayerTeam" | "activePlayerRiotId" | "players"
    >;
    championData: Record<string, Pick<ChampionData, "id" | "name">> | undefined;
}): number[] {
    const { champId, isSelf, snap, championData } = params;
    if (!champId || snap.phase !== "in_game" || !championData) {
        return [];
    }

    const selfPlayer =
        isSelf && snap.activePlayerRiotId
            ? snap.players.find(
                  (p) =>
                      matchesActiveRiotId(p, snap.activePlayerRiotId) &&
                      resolveDatasetChampionKey(p, championData) === champId,
              )
            : undefined;

    const player =
        selfPlayer ??
        snap.players.find(
            (p) =>
                (!snap.activePlayerTeam ||
                    p.team === snap.activePlayerTeam) &&
                resolveDatasetChampionKey(p, championData) === champId,
        );

    return player?.itemIds ? [...player.itemIds] : [];
}

function findTreeIdContainingRune(
    staticGameData: StaticGameData | undefined,
    runeId: number | undefined,
    excludeTreeId?: number,
): number | undefined {
    if (!runeId || !staticGameData?.runeTrees) return undefined;
    for (const tree of Object.values(staticGameData.runeTrees)) {
        if (excludeTreeId !== undefined && tree.id === excludeTreeId) continue;
        for (const slot of tree.slots) {
            if (slot.some((r) => r.id === runeId)) {
                return tree.id;
            }
        }
    }
    return undefined;
}

function getTreeRuneIdSet(
    staticGameData: StaticGameData | undefined,
    treeId: number | undefined,
): Set<number> {
    const ids = new Set<number>();
    if (!treeId || !staticGameData?.runeTrees) return ids;
    const tree = staticGameData.runeTrees[String(treeId)];
    if (!tree) return ids;
    for (const slot of tree.slots) {
        for (const r of slot) {
            ids.add(r.id);
        }
    }
    return ids;
}

export function buildSyntheticEquippedRunePage(
    liveRunes: LiveRunes | null | undefined,
    staticGameData: StaticGameData | undefined,
): RunePageEntry | null {
    if (!liveRunes) return null;

    const keystoneId =
        liveRunes.keystoneId && liveRunes.keystoneId > 0
            ? liveRunes.keystoneId
            : liveRunes.generalRuneIds[0] && liveRunes.generalRuneIds[0] > 0
              ? liveRunes.generalRuneIds[0]
              : undefined;

    const resolvedPrimaryStyle =
        (liveRunes.primaryStyleId && liveRunes.primaryStyleId > 0
            ? liveRunes.primaryStyleId
            : undefined) ?? findTreeIdContainingRune(staticGameData, keystoneId);

    const primaryTreeIds = getTreeRuneIdSet(
        staticGameData,
        resolvedPrimaryStyle,
    );

    const inferredSecondaryCandidate = liveRunes.generalRuneIds.find(
        (id) => id > 0 && id !== keystoneId && !primaryTreeIds.has(id),
    );
    const resolvedSubStyle =
        (liveRunes.subStyleId && liveRunes.subStyleId > 0
            ? liveRunes.subStyleId
            : undefined) ??
        findTreeIdContainingRune(
            staticGameData,
            inferredSecondaryCandidate,
            resolvedPrimaryStyle,
        );
    const subTreeIds = getTreeRuneIdSet(staticGameData, resolvedSubStyle);

    let primaryPerks: number[] = [];
    let secondaryPerks: number[] = [];

    if (primaryTreeIds.size > 0 || subTreeIds.size > 0) {
        for (const id of liveRunes.generalRuneIds) {
            if (id <= 0) continue;
            if (primaryTreeIds.has(id) && !primaryPerks.includes(id)) {
                primaryPerks.push(id);
            } else if (subTreeIds.has(id) && !secondaryPerks.includes(id)) {
                secondaryPerks.push(id);
            }
        }
        if (keystoneId && !primaryPerks.includes(keystoneId)) {
            primaryPerks = [keystoneId, ...primaryPerks];
        } else if (keystoneId && primaryPerks[0] !== keystoneId) {
            primaryPerks = [
                keystoneId,
                ...primaryPerks.filter((id) => id !== keystoneId),
            ];
        }
    } else if (liveRunes.generalRuneIds.length > 0) {
        primaryPerks = liveRunes.generalRuneIds.slice(0, 4);
        secondaryPerks = liveRunes.generalRuneIds.slice(4, 6);
        if (keystoneId && primaryPerks[0] !== keystoneId) {
            primaryPerks = [
                keystoneId,
                ...primaryPerks.filter((id) => id !== keystoneId),
            ];
        }
    } else if (keystoneId) {
        primaryPerks = [keystoneId];
    }

    const statShards = liveRunes.statShardIds.filter((id) => id > 0).slice(0, 3);

    if (
        !resolvedPrimaryStyle &&
        primaryPerks.length === 0 &&
        secondaryPerks.length === 0
    ) {
        return null;
    }

    return {
        primaryStyleId: resolvedPrimaryStyle ?? 0,
        subStyleId: resolvedSubStyle ?? 0,
        primaryPerks,
        secondaryPerks,
        statShards,
        games: 0,
        pickrate: 0,
        winrate: 0,
    };
}

function sameNumberSet(a: readonly number[], b: readonly number[]): boolean {
    if (a.length !== b.length) return false;
    const setA = new Set(a);
    if (setA.size !== new Set(b).size) return false;
    return b.every((id) => setA.has(id));
}

export function findMatchingRunePageIndex(
    liveRunes: LiveRunes | null | undefined,
    runePages: readonly RunePageEntry[],
    staticGameData: StaticGameData | undefined,
): number {
    const equipped = buildSyntheticEquippedRunePage(liveRunes, staticGameData);
    if (!equipped) return -1;

    const visiblePages = runePages.slice(0, 4);
    const hasFullPrimary = equipped.primaryPerks.length >= 4;
    const hasFullSecondary = equipped.secondaryPerks.length >= 2;
    const hasFullShards = equipped.statShards.length === 3;

    for (let i = 0; i < visiblePages.length; i++) {
        const page = visiblePages[i];
        if (!page) continue;

        if (
            equipped.primaryStyleId > 0 &&
            page.primaryStyleId !== equipped.primaryStyleId
        ) {
            continue;
        }
        if (equipped.subStyleId > 0 && page.subStyleId !== equipped.subStyleId) {
            continue;
        }
        if (
            equipped.primaryPerks[0] !== undefined &&
            page.primaryPerks[0] !== equipped.primaryPerks[0]
        ) {
            continue;
        }

        if (hasFullPrimary && hasFullSecondary) {
            if (!sameNumberSet(page.primaryPerks, equipped.primaryPerks)) {
                continue;
            }
            if (!sameNumberSet(page.secondaryPerks, equipped.secondaryPerks)) {
                continue;
            }
            if (hasFullShards && page.statShards.length === 3) {
                const shardsMatch = page.statShards.every(
                    (id, idx) => id === equipped.statShards[idx],
                );
                if (!shardsMatch) continue;
            }
            return i;
        }

        // Partial live rune payload fallback (keystone + tree IDs only)
        if (
            equipped.primaryStyleId > 0 &&
            equipped.subStyleId > 0 &&
            equipped.primaryPerks[0] !== undefined
        ) {
            return i;
        }
    }

    return -1;
}

export function findMatchingSummonerIndex(
    liveSpellIds: readonly number[] | null | undefined,
    summoners: readonly SummonerPairEntry[],
): number {
    if (!liveSpellIds || liveSpellIds.length === 0) return -1;
    const targetSig = [...liveSpellIds].map(String).sort().join(",");
    const visible = summoners.slice(0, 3);

    for (let i = 0; i < visible.length; i++) {
        const entry = visible[i];
        if (!entry) continue;
        const entrySig = [...entry.spellIds].map(String).sort().join(",");
        if (entrySig === targetSig) return i;
    }

    return -1;
}
