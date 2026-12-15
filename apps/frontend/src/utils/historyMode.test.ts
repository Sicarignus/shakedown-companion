/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { AppDraftHistoryEntry } from "../types/Aram";
import {
    buildAramHistoryEntry,
    computeSimpleWinLossStats,
    filterHistoryEntriesByMode,
    getHistoryEntryMode,
} from "./historyMode";

function makeSrEntry(
    id: string,
    omitMode = false,
): AppDraftHistoryEntry {
    const entry: AppDraftHistoryEntry = {
        id,
        createdAt: "2026-12-15T12:00:00.000Z",
        patch: "16.24.1",
        source: "auto",
        allyTeam: [],
        opponentTeam: [],
        allyBans: [null, null, null, null, null],
        opponentBans: [null, null, null, null, null],
        draftScore: 51.2,
        breakdown: { base: 1, matchups: 0.2, synergy: 0, blindPick: 0 },
        result: "win",
    };
    if (!omitMode) {
        entry.mode = "sr";
    }
    return entry;
}

describe("historyMode", () => {
    test("defaults legacy entries without mode field to sr and filters strictly by mode", () => {
        const legacySr = makeSrEntry("legacy-1", true);
        const explicitSr = makeSrEntry("sr-2", false);
        const aram = buildAramHistoryEntry({
            id: "aram-1",
            patch: "16.24.1",
            gameId: 98765,
            allyChampionKeys: ["103", "222", "99", "89", "24"],
            opponentChampionKeys: ["64", "81", "117", "266", "13"],
            localChampionKey: "99",
            result: "loss",
        })!;

        expect(getHistoryEntryMode(legacySr)).toBe("sr");
        expect(getHistoryEntryMode(explicitSr)).toBe("sr");
        expect(getHistoryEntryMode(aram)).toBe("aram");

        const all = [aram, explicitSr, legacySr];
        expect(filterHistoryEntriesByMode(all, "sr").map((e) => e.id)).toEqual([
            "sr-2",
            "legacy-1",
        ]);
        expect(
            filterHistoryEntriesByMode(all, "aram").map((e) => e.id),
        ).toEqual(["aram-1"]);
    });

    test("buildAramHistoryEntry stores 5v5 champion keys without SR roles or SR draft analysis", () => {
        const incomplete = buildAramHistoryEntry({
            id: "bad",
            patch: "16.24.1",
            allyChampionKeys: ["103", "222", "99", "89"],
            opponentChampionKeys: ["64", "81", "117", "266", "13"],
        });
        expect(incomplete).toBeUndefined();

        const valid = buildAramHistoryEntry({
            id: "aram-2",
            patch: "16.24.1",
            gameId: 555,
            allyChampionKeys: ["103", "222", "99", "89", "24"],
            opponentChampionKeys: ["64", "81", "117", "266", "13"],
            localChampionKey: "103",
        })!;

        expect(valid.mode).toBe("aram");
        expect(valid.result).toBe("pending");
        expect(valid.localChampionKey).toBe("103");
        expect(valid.allyTeam.every((slot) => slot.role === undefined)).toBe(
            true,
        );
        expect(
            valid.opponentTeam.every((slot) => slot.role === undefined),
        ).toBe(true);
    });

    test("computeSimpleWinLossStats counts decided ARAM results cleanly", () => {
        const stats = computeSimpleWinLossStats([
            { result: "win" },
            { result: "win" },
            { result: "loss" },
            { result: "pending" },
            { result: null },
        ]);
        expect(stats).toEqual({
            wins: 2,
            losses: 1,
            totalDecided: 3,
            winratePct: (2 / 3) * 100,
        });
    });
});
