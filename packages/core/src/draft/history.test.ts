import { describe, expect, test } from "bun:test";
import { Role } from "../models/Role";
import {
    DraftHistoryEntry,
    MAX_DRAFT_HISTORY_ENTRIES,
    addDraftHistoryEntry,
    computeDraftHistoryStats,
    extractEogMatchOutcome,
    extractLockedHistorySlots,
    extractMatchHistoryOutcomes,
    isCompleteLocked5v5,
    normalizeBanSlots,
    reconcileDraftHistoryResult,
    shouldClearBansOnPhaseTransition,
    toggleDraftHistoryResult,
} from "./history";

function make5v5Slots(prefix: string) {
    return [
        Role.Top,
        Role.Jungle,
        Role.Middle,
        Role.Bottom,
        Role.Support,
    ].map((role, idx) => ({
        championKey: `${prefix}_${idx}`,
        role,
    }));
}

function makeHistoryEntry(
    overrides: Partial<DraftHistoryEntry> = {},
): DraftHistoryEntry {
    return {
        id: overrides.id ?? "entry-1",
        createdAt: overrides.createdAt ?? "2026-12-09T10:00:00.000Z",
        patch: overrides.patch ?? "16.24.1",
        source: overrides.source ?? "auto",
        gameId: overrides.gameId,
        allyTeam: overrides.allyTeam ?? make5v5Slots("ally"),
        opponentTeam: overrides.opponentTeam ?? make5v5Slots("enemy"),
        allyBans: overrides.allyBans ?? ["1", "2", "3", "4", "5"],
        opponentBans: overrides.opponentBans ?? ["6", "7", "8", "9", "10"],
        draftScore: overrides.draftScore ?? 52.5,
        breakdown: overrides.breakdown ?? {
            base: 1.5,
            matchups: 0.7,
            synergy: 0.3,
            blindPick: 0,
        },
        result: overrides.result !== undefined ? overrides.result : "pending",
    };
}

describe("Draft History & Ban Persistence", () => {
    test("bans persist when leaving ChampSelect and clear only on new ChampSelect or manual reset", () => {
        // Leaving ChampSelect (InProgress / EndOfGame / None / MainMenu): keep bans visible
        expect(shouldClearBansOnPhaseTransition(true, false)).toBe(false);
        expect(shouldClearBansOnPhaseTransition(false, false)).toBe(false);

        // Entering a new ChampSelect session: clear previous bans
        expect(shouldClearBansOnPhaseTransition(false, true)).toBe(true);

        // Manual reset always clears bans regardless of phase
        expect(shouldClearBansOnPhaseTransition(true, false, true)).toBe(true);
        expect(shouldClearBansOnPhaseTransition(false, false, true)).toBe(true);
        expect(normalizeBanSlots(["103", undefined, "163"])).toEqual([
            "103",
            null,
            "163",
            null,
            null,
        ]);
    });

    test("isCompleteLocked5v5 & extractLockedHistorySlots exclude hovered picks and dodged incomplete drafts", () => {
        const fiveLocked = [0, 1, 2, 3, 4].map((role, idx) => ({
            championKey: `c_${idx}`,
            role: role as Role,
            hovered: false,
        }));
        const withOneHover = fiveLocked.map((slot, idx) =>
            idx === 2 ? { ...slot, hovered: true } : slot,
        );

        expect(isCompleteLocked5v5(fiveLocked, fiveLocked)).toBe(true);
        expect(isCompleteLocked5v5(withOneHover, fiveLocked)).toBe(false);
        expect(
            isCompleteLocked5v5(fiveLocked.slice(0, 4), fiveLocked),
        ).toBe(false);

        const extracted = extractLockedHistorySlots(
            withOneHover,
            new Map([
                [Role.Top, "c_0"],
                [Role.Jungle, "c_1"],
                [Role.Middle, "c_2"],
                [Role.Bottom, "c_3"],
                [Role.Support, "c_4"],
            ]),
        );
        expect(extracted.map((s) => s.championKey)).toEqual([
            "c_0",
            "c_1",
            "c_3",
            "c_4",
        ]);
    });

    test("addDraftHistoryEntry deduplicates by gameId and recent identical 5v5 auto drafts", () => {
        const first = makeHistoryEntry({
            id: "a1",
            gameId: undefined,
            createdAt: "2026-12-09T10:00:00.000Z",
        });
        const r1 = addDraftHistoryEntry([], first);
        expect(r1.deduplicated).toBe(false);
        expect(r1.entries).toHaveLength(1);

        // Second event in InProgress attaches gameId cleanly without duplicating entry
        const secondWithGameId = makeHistoryEntry({
            id: "a2",
            gameId: 777123,
            createdAt: "2026-12-09T10:01:00.000Z",
        });
        const r2 = addDraftHistoryEntry(r1.entries, secondWithGameId);
        expect(r2.deduplicated).toBe(true);
        expect(r2.entries).toHaveLength(1);
        expect(r2.entries[0]!.gameId).toBe(777123);

        // Repeat with same gameId is deduplicated cleanly
        const thirdDuplicateId = makeHistoryEntry({
            id: "a3",
            gameId: 777123,
            allyTeam: make5v5Slots("different"),
        });
        const r3 = addDraftHistoryEntry(r2.entries, thirdDuplicateId);
        expect(r3.deduplicated).toBe(true);
        expect(r3.entries).toHaveLength(1);

        // Different gameId saves a new entry newest-first
        const fourth = makeHistoryEntry({
            id: "a4",
            gameId: 888456,
            createdAt: "2026-12-09T10:40:00.000Z",
        });
        const r4 = addDraftHistoryEntry(r3.entries, fourth);
        expect(r4.deduplicated).toBe(false);
        expect(r4.entries.map((e) => e.id)).toEqual(["a1", "a4"].reverse());

        // Capping at MAX_DRAFT_HISTORY_ENTRIES
        let capped: DraftHistoryEntry[] = [];
        for (let i = 0; i < MAX_DRAFT_HISTORY_ENTRIES + 5; i++) {
            capped = addDraftHistoryEntry(
                capped,
                makeHistoryEntry({
                    id: `cap-${i}`,
                    gameId: 10_000 + i,
                }),
            ).entries;
        }
        expect(capped).toHaveLength(MAX_DRAFT_HISTORY_ENTRIES);
        expect(capped[0]!.id).toBe(`cap-${MAX_DRAFT_HISTORY_ENTRIES + 4}`);
    });

    test("reconcileDraftHistoryResult resolves pending -> win/loss by gameId and computes W/L stats", () => {
        const entries: DraftHistoryEntry[] = [
            makeHistoryEntry({
                id: "g1",
                gameId: 5001,
                draftScore: 54.2,
                result: "pending",
            }),
            makeHistoryEntry({
                id: "g2",
                gameId: 5002,
                draftScore: 47.1,
                result: "pending",
            }),
            makeHistoryEntry({
                id: "manual1",
                source: "manual",
                draftScore: 55.0,
                result: null,
            }),
        ];

        const afterWin = reconcileDraftHistoryResult(entries, 5001, "win");
        expect(afterWin.updated).toBe(true);
        expect(afterWin.entries[0]!.result).toBe("win");
        expect(afterWin.entries[1]!.result).toBe("pending");

        const afterLoss = reconcileDraftHistoryResult(
            afterWin.entries,
            5002,
            "loss",
        );
        expect(afterLoss.updated).toBe(true);
        expect(afterLoss.entries[1]!.result).toBe("loss");

        // Reconciling non-pending/already-decided gameId is a no-op
        const repeated = reconcileDraftHistoryResult(
            afterLoss.entries,
            5001,
            "loss",
        );
        expect(repeated.updated).toBe(false);
        expect(repeated.entries[0]!.result).toBe("win");

        const stats = computeDraftHistoryStats(afterLoss.entries);
        expect(stats.overall).toEqual({
            wins: 1,
            losses: 1,
            totalDecided: 2,
            winratePct: 50,
        });
        expect(stats.aboveOrEqual50).toEqual({
            wins: 1,
            losses: 0,
            totalDecided: 1,
            winratePct: 100,
        });
        expect(stats.below50).toEqual({
            wins: 0,
            losses: 1,
            totalDecided: 1,
            winratePct: 0,
        });

        expect(toggleDraftHistoryResult(null)).toBe("win");
        expect(toggleDraftHistoryResult("pending")).toBe("win");
        expect(toggleDraftHistoryResult("win")).toBe("loss");
        expect(toggleDraftHistoryResult("loss")).toBe(null);
    });

    test("extractEogMatchOutcome and extractMatchHistoryOutcomes resolve LCU gameId results cleanly", () => {
        expect(
            extractEogMatchOutcome({
                gameId: 9911,
                localPlayer: { stats: { WIN: 1 } },
            }),
        ).toEqual({ gameId: 9911, result: "win" });

        expect(
            extractEogMatchOutcome(
                {
                    gameId: 9912,
                    teams: [
                        {
                            teamId: 100,
                            isPlayerTeam: true,
                            isWinningTeam: false,
                        },
                        {
                            teamId: 200,
                            isPlayerTeam: false,
                            isWinningTeam: true,
                        },
                    ],
                },
                { summonerId: 123 },
            ),
        ).toEqual({ gameId: 9912, result: "loss" });

        expect(
            extractMatchHistoryOutcomes(
                {
                    games: {
                        games: [
                            {
                                gameId: 9913,
                                participantIdentities: [
                                    {
                                        participantId: 3,
                                        player: { puuid: "my-puuid" },
                                    },
                                ],
                                participants: [
                                    {
                                        participantId: 1,
                                        stats: { win: false },
                                    },
                                    {
                                        participantId: 3,
                                        stats: { win: true },
                                    },
                                ],
                            },
                            {
                                gameId: 9914,
                                participants: [{ stats: { win: false } }],
                            },
                        ],
                    },
                },
                { puuid: "my-puuid" },
            ),
        ).toEqual([
            { gameId: 9913, result: "win" },
            { gameId: 9914, result: "loss" },
        ]);
    });
});
