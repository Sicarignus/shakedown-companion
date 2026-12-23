import { describe, expect, test } from "bun:test";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { filterSuggestionsByPickrate } from "./suggestions";
import {
    DraftHistoryEntry,
    MAX_DRAFT_HISTORY_ENTRIES,
    MAX_HISTORY_ENTRIES_PER_MODE,
    SMITE_SPELL_ID,
    addDraftHistoryEntry,
    computeDraftHistoryStats,
    createEmptyArchivedHistoryStats,
    extractEogMatchOutcome,
    extractGameflowLocalChampionKey,
    extractGameflowSmiteInfo,
    extractLockedHistorySlots,
    extractMatchHistoryOutcomes,
    extractPostGamePlayers,
    isCompleteLocked5v5,
    normalizeBanSlots,
    pruneModeEntriesWithArchive,
    reconcileDraftHistoryResult,
    resolvePostGameEntryRolesAndRecalculate,
    resolveTeamRolesWithSmite,
    shouldClearBansOnPhaseTransition,
    toggleDraftHistoryResult,
    updateHistorySlotRoleWithSwap,
} from "./history";

function createTestDataset(
    specs: Record<
        string,
        Partial<Record<Role, { games: number; winrate: number }>>
    >,
): Dataset {
    const championData: Dataset["championData"] = {};
    for (const [key, byRole] of Object.entries(specs)) {
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((role) => {
                const data = defaultChampionRoleData();
                const spec = byRole[role as Role];
                if (spec) {
                    data.games = spec.games;
                    data.wins = spec.games * spec.winrate;
                }
                return [role, data];
            }),
        ) as Dataset["championData"][string]["statsByRole"];

        championData[key] = {
            id: key,
            key,
            name: key,
            i18n: {},
            statsByRole,
        };
    }

    return {
        version: "16.24.1",
        date: "2026-12-09",
        championData,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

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

    test("extractGameflowSmiteInfo + resolveTeamRolesWithSmite pins Smite carrier to Jungle and re-solves remaining roles", () => {
        const dataset = createTestDataset({
            // Malphite = "54" (normally Top, rare Jungle)
            "54": {
                [Role.Top]: { games: 5000, winrate: 0.51 },
                [Role.Jungle]: { games: 400, winrate: 0.54 },
            },
            // Twitch = "29" (usually Jungle or Top)
            "29": {
                [Role.Top]: { games: 800, winrate: 0.5 },
                [Role.Jungle]: { games: 4000, winrate: 0.52 },
                [Role.Bottom]: { games: 1500, winrate: 0.51 },
            },
            // Lulu = "117" (Support)
            "117": {
                [Role.Support]: { games: 6000, winrate: 0.51 },
            },
            // Yasuo = "157" (Middle)
            "157": {
                [Role.Middle]: { games: 6000, winrate: 0.5 },
                [Role.Top]: { games: 900, winrate: 0.49 },
            },
            // Kog'Maw = "96" (Bottom)
            "96": {
                [Role.Bottom]: { games: 5500, winrate: 0.52 },
                [Role.Middle]: { games: 300, winrate: 0.46 },
            },
        });

        const gameflow = {
            gameData: {
                gameId: 55501,
                teamOne: [
                    { championId: 54, spell1Id: SMITE_SPELL_ID, spell2Id: 4, summonerId: 10 },
                    { championId: 29, spell1Id: 4, spell2Id: 14 },
                    { championId: 117, spell1Id: 4, spell2Id: 7 },
                    { championId: 157, spell1Id: 4, spell2Id: 12 },
                    { championId: 96, spell1Id: 4, spell2Id: 21 },
                ],
                teamTwo: [
                    { championId: 86, spell1Id: 4, spell2Id: 12 },
                    { championId: 64, spell1Id: SMITE_SPELL_ID, spell2Id: 4 },
                    { championId: 103, spell1Id: 4, spell2Id: 14 },
                    { championId: 222, spell1Id: 4, spell2Id: 7 },
                    { championId: 412, spell1Id: 4, spell2Id: 3 },
                ],
            },
        };

        const smiteInfo = extractGameflowSmiteInfo(
            gameflow,
            new Set(["54", "29", "117", "157", "96"]),
            new Set(["86", "64", "103", "222", "412"]),
            { summonerId: 10 },
        );
        expect([...smiteInfo.allySmiteKeys]).toEqual(["54"]);
        expect([...smiteInfo.opponentSmiteKeys]).toEqual(["64"]);

        // 1. Unassigned slots: Malphite must become Jungle and Twitch resolves to Top
        const resolvedEnemyStyle = resolveTeamRolesWithSmite(
            [
                { championKey: "54" },
                { championKey: "29" },
                { championKey: "117" },
                { championKey: "157" },
                { championKey: "96" },
            ],
            dataset,
            dataset,
            smiteInfo.allySmiteKeys,
        );
        expect(resolvedEnemyStyle).toEqual([
            { championKey: "54", role: Role.Jungle },
            { championKey: "29", role: Role.Top },
            { championKey: "117", role: Role.Support },
            { championKey: "157", role: Role.Middle },
            { championKey: "96", role: Role.Bottom },
        ]);

        // 2. Stale pre-swap Jungle assignment on Twitch clears when Malphite takes Smite
        const resolvedPostSwap = resolveTeamRolesWithSmite(
            [
                { championKey: "54", role: Role.Top, roleOverridden: false },
                { championKey: "29", role: Role.Jungle, roleOverridden: false },
                { championKey: "117", role: Role.Support, roleOverridden: false },
                { championKey: "157", role: Role.Middle, roleOverridden: false },
                { championKey: "96", role: Role.Bottom, roleOverridden: false },
            ],
            dataset,
            dataset,
            smiteInfo.allySmiteKeys,
        );
        expect(resolvedPostSwap.find((s) => s.championKey === "54")?.role).toBe(Role.Jungle);
        expect(resolvedPostSwap.find((s) => s.championKey === "29")?.role).toBe(Role.Top);

        // 3. Explicit manual override on Malphite stays respected
        const resolvedManual = resolveTeamRolesWithSmite(
            [
                { championKey: "54", role: Role.Top, roleOverridden: true },
                { championKey: "29", role: Role.Jungle, roleOverridden: false },
                { championKey: "117", role: Role.Support, roleOverridden: false },
                { championKey: "157", role: Role.Middle, roleOverridden: false },
                { championKey: "96", role: Role.Bottom, roleOverridden: false },
            ],
            dataset,
            dataset,
            smiteInfo.allySmiteKeys,
        );
        expect(resolvedManual.find((s) => s.championKey === "54")?.role).toBe(Role.Top);
        expect(resolvedManual.find((s) => s.championKey === "29")?.role).toBe(Role.Jungle);
    });

    test("extractPostGamePlayers + resolvePostGameEntryRolesAndRecalculate updates roles and recalculates Draft Score", () => {
        const dataset = createTestDataset({
            // Ally team (standard roles)
            "1": { [Role.Top]: { games: 5000, winrate: 0.5 } },
            "2": { [Role.Jungle]: { games: 5000, winrate: 0.5 } },
            "3": { [Role.Middle]: { games: 5000, winrate: 0.5 } },
            "4": { [Role.Bottom]: { games: 5000, winrate: 0.5 } },
            "5": { [Role.Support]: { games: 5000, winrate: 0.5 } },
            // Opponent team where Champ Select mispredicted Kog'Maw Mid vs actual Bottom
            "54": {
                [Role.Top]: { games: 5000, winrate: 0.46 },
                [Role.Jungle]: { games: 500, winrate: 0.56 },
            },
            "29": {
                [Role.Top]: { games: 800, winrate: 0.45 },
                [Role.Middle]: { games: 1200, winrate: 0.51 },
                [Role.Bottom]: { games: 3500, winrate: 0.52 },
            },
            "157": {
                [Role.Middle]: { games: 6000, winrate: 0.48 },
                [Role.Top]: { games: 2000, winrate: 0.47 },
            },
            "96": {
                [Role.Bottom]: { games: 5500, winrate: 0.57 },
                [Role.Middle]: { games: 400, winrate: 0.42 },
            },
            "117": {
                [Role.Support]: { games: 6000, winrate: 0.52 },
            },
        });

        const staleEntry = makeHistoryEntry({
            gameId: 77889,
            allyTeam: [
                { championKey: "1", role: Role.Top },
                { championKey: "2", role: Role.Jungle },
                { championKey: "3", role: Role.Middle },
                { championKey: "4", role: Role.Bottom },
                { championKey: "5", role: Role.Support },
            ],
            opponentTeam: [
                { championKey: "54", role: Role.Top },
                { championKey: "29", role: Role.Jungle },
                { championKey: "96", role: Role.Middle }, // Wrong prediction
                { championKey: "157", role: Role.Bottom }, // Wrong prediction
                { championKey: "117", role: Role.Support },
            ],
            draftScore: 49.0,
            breakdown: { base: -0.05, matchups: 0, synergy: 0, blindPick: 0 },
            result: "pending",
        });

        const eog = {
            gameId: 77889,
            teams: [
                {
                    teamId: 100,
                    isPlayerTeam: true,
                    players: [
                        { championId: 1, summonerId: 42, detectedTeamPosition: "TOP" },
                        { championId: 2, detectedTeamPosition: "JUNGLE" },
                        { championId: 3, detectedTeamPosition: "MIDDLE" },
                        { championId: 4, detectedTeamPosition: "BOTTOM" },
                        { championId: 5, detectedTeamPosition: "UTILITY" },
                    ],
                },
                {
                    teamId: 200,
                    isPlayerTeam: false,
                    players: [
                        { championId: 54 },
                        { championId: 29 },
                        { championId: 96 },
                        { championId: 157 },
                        { championId: 117 },
                    ],
                },
            ],
        };

        const details = {
            gameId: 77889,
            participants: [
                { championId: 54, teamId: 200, spell1Id: 4, spell2Id: SMITE_SPELL_ID }, // Smite -> Jungle
                { championId: 96, teamId: 200, teamPosition: "BOTTOM" }, // Explicit -> Bottom
                {
                    championId: 117,
                    teamId: 200,
                    timeline: { lane: "BOTTOM", role: "DUO_SUPPORT" }, // Timeline -> Support
                },
                { championId: 157, teamId: 200 }, // Solved via getTeamComps -> Middle
                { championId: 29, teamId: 200 }, // Solved uniquely -> Top
            ],
        };

        const players = extractPostGamePlayers(eog, details);
        const updated = resolvePostGameEntryRolesAndRecalculate(
            staleEntry,
            players,
            dataset,
            dataset,
            {
                blend30DaysBase: false,
                minPickratePct: 0,
            },
            { summonerId: 42 },
        );

        expect(updated.roleSource).toBe("post_game");
        expect(updated.opponentTeam).toEqual([
            { championKey: "54", role: Role.Jungle },
            { championKey: "29", role: Role.Top },
            { championKey: "96", role: Role.Bottom },
            { championKey: "157", role: Role.Middle },
            { championKey: "117", role: Role.Support },
        ]);
        expect(new Set(updated.opponentTeam.map((s) => s.role)).size).toBe(5);
        expect(updated.draftScore).not.toBe(staleEntry.draftScore);
        expect(updated.breakdown.base).not.toBe(staleEntry.breakdown.base);
    });

    test("updateHistorySlotRoleWithSwap swaps roles cleanly on the same team", () => {
        const initial = make5v5Slots("ally");
        const swapped = updateHistorySlotRoleWithSwap(initial, 0, Role.Middle);
        expect(swapped[0]?.role).toBe(Role.Middle);
        expect(swapped[2]?.role).toBe(Role.Top);
        expect(new Set(swapped.map((s) => s.role)).size).toBe(5);
    });

    test("filterSuggestionsByPickrate hides < minPickratePct unless actively searching", () => {
        const items = [
            { championKey: "1", role: Role.Middle, pickratePct: 3.5 },
            { championKey: "2", role: Role.Middle, pickratePct: 0.2 },
        ];
        expect(
            filterSuggestionsByPickrate(items, 1, {
                searchActive: false,
            }).map((x) => x.championKey),
        ).toEqual(["1"]);
        expect(
            filterSuggestionsByPickrate(items, 1, {
                searchActive: true,
            }).map((x) => x.championKey),
        ).toEqual(["1", "2"]);
    });

    test("pruneModeEntriesWithArchive caps SR and ARAM independently while preserving lifetime Favored/Underdog stats", () => {
        type ModeEntry = DraftHistoryEntry & { mode: "sr" | "aram" };
        const entries: ModeEntry[] = [];

        // 105 newest-first SR entries: oldest 5 (indices 100..104) are decided (3 favored wins, 2 underdog losses)
        for (let i = 0; i < MAX_HISTORY_ENTRIES_PER_MODE + 5; i++) {
            const isArchivedFavoredWin = i >= MAX_HISTORY_ENTRIES_PER_MODE && i < MAX_HISTORY_ENTRIES_PER_MODE + 3;
            const isArchivedUnderdogLoss = i >= MAX_HISTORY_ENTRIES_PER_MODE + 3;
            entries.push({
                ...makeHistoryEntry({
                    id: `sr-${i}`,
                    draftScore: isArchivedFavoredWin ? 54 : isArchivedUnderdogLoss ? 46 : i % 2 === 0 ? 52 : 48,
                    result: isArchivedFavoredWin ? "win" : isArchivedUnderdogLoss ? "loss" : i % 2 === 0 ? "win" : "loss",
                }),
                mode: "sr",
            });
        }
        // 3 ARAM entries must not be evicted by SR overflow
        for (let i = 0; i < 3; i++) {
            entries.push({
                ...makeHistoryEntry({ id: `aram-${i}`, result: "win" }),
                mode: "aram",
            });
        }

        const pruned = pruneModeEntriesWithArchive(
            entries,
            (e) => e.mode,
            {
                sr: createEmptyArchivedHistoryStats(),
                aram: createEmptyArchivedHistoryStats(),
            },
            MAX_HISTORY_ENTRIES_PER_MODE,
        );

        const keptSr = pruned.entries.filter((e) => e.mode === "sr");
        const keptAram = pruned.entries.filter((e) => e.mode === "aram");
        expect(keptSr).toHaveLength(MAX_HISTORY_ENTRIES_PER_MODE);
        expect(keptAram).toHaveLength(3);
        expect(pruned.evictedCount).toBe(5);

        const lifetimeSrStats = computeDraftHistoryStats(keptSr, pruned.archivedByMode.sr);
        expect(lifetimeSrStats.overall.totalDecided).toBe(105);
        expect(lifetimeSrStats.overall.wins).toBe(53);
        expect(lifetimeSrStats.overall.losses).toBe(52);
        expect(lifetimeSrStats.aboveOrEqual50.wins).toBe(53);
        expect(lifetimeSrStats.aboveOrEqual50.losses).toBe(0);
        expect(lifetimeSrStats.below50.wins).toBe(0);
        expect(lifetimeSrStats.below50.losses).toBe(52);
    });

    test("extractGameflowLocalChampionKey identifies local player champion by puuid or summonerId", () => {
        const gameflow = {
            gameData: {
                teamOne: [
                    { championId: 122, summonerId: 10 },
                    { championId: 96, summonerId: 42, puuid: "local-puuid" },
                ],
                teamTwo: [{ championId: 84, summonerId: 99 }],
            },
        };
        expect(
            extractGameflowLocalChampionKey(gameflow, { puuid: "local-puuid" }),
        ).toBe("96");
        expect(
            extractGameflowLocalChampionKey(gameflow, { summonerId: 10 }),
        ).toBe("122");
        expect(
            extractGameflowLocalChampionKey(gameflow, { summonerId: 999 }),
        ).toBeUndefined();
    });
});
