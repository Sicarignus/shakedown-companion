import { describe, expect, test } from "bun:test";
import { extractMajorMinor } from "../src/config";
import {
    ROLES,
    Role,
    defaultChampionRoleData,
    type Dataset,
} from "../src/core-bridge";
import type { RiotMatchDto } from "../src/riot/client";
import { filterAndExtractMatch } from "../src/riot/collector";
import {
    PerHostRateLimiter,
    RiotApiAuthError,
    parseRateLimitHeader,
} from "../src/riot/rate-limiter";

function createTestSnapshotContext() {
    const championIds = [101, 102, 103, 104, 105, 201, 202, 203, 204, 205];
    const championData: Dataset["championData"] = {};
    for (const id of championIds) {
        const key = String(id);
        championData[key] = {
            id: `Champ${id}`,
            key,
            name: `Champ ${id}`,
            i18n: {},
            statsByRole: Object.fromEntries(
                ROLES.map((r) => [r, defaultChampionRoleData()]),
            ) as Dataset["championData"][string]["statsByRole"],
        };
    }

    return {
        manifest: {
            snapshotTimestampMs: 1_790_000_000_000,
            patchMajorMinor: "16.24",
        },
        currentPatch: { championData },
        region: "euw1" as const,
        seedTier: "EMERALD" as const,
    };
}

function createValidMatchDto(
    overrides: Partial<NonNullable<RiotMatchDto["info"]>> = {},
): RiotMatchDto {
    const positions = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
    const blueIds = [101, 102, 103, 104, 105];
    const redIds = [201, 202, 203, 204, 205];

    const participants = [
        ...blueIds.map((championId, i) => ({
            puuid: `blue-puuid-${i + 1}`,
            championId,
            teamId: 100,
            teamPosition: positions[i]!,
            win: true,
            gameEndedInEarlySurrender: false,
            gameEndedInSurrender: false,
        })),
        ...redIds.map((championId, i) => ({
            puuid: `red-puuid-${i + 1}`,
            championId,
            teamId: 200,
            teamPosition: positions[i]!,
            win: false,
            gameEndedInEarlySurrender: false,
            gameEndedInSurrender: false,
        })),
    ];

    return {
        metadata: {
            matchId: "EUW1_9999999",
        },
        info: {
            endOfGameResult: "GameComplete",
            queueId: 420,
            gameVersion: "16.24.712.4321",
            gameStartTimestamp: 1_790_000_005_000,
            gameDuration: 1850,
            participants,
            ...overrides,
        },
    };
}

describe("Patch parsing & Match-V5 filters + leakage guards", () => {
    const ctx = createTestSnapshotContext();

    test("extractMajorMinor extracts canonical major.minor cleanly", () => {
        expect(extractMajorMinor("16.24.1")).toBe("16.24");
        expect(extractMajorMinor("16.24.712.4321")).toBe("16.24");
        expect(extractMajorMinor("15.1.1")).toBe("15.1");
        expect(extractMajorMinor("bad")).toBeNull();
        expect(extractMajorMinor("")).toBeNull();
    });

    test("accepts valid post-snapshot same-patch Emerald+ match with bijective roles", () => {
        const dto = createValidMatchDto();
        const res = filterAndExtractMatch(dto, ctx);
        expect(res.accepted).toBe(true);
        if (res.accepted) {
            expect(res.match.blueWin).toBe(1);
            expect(res.match.blueLineup[Role.Top]).toBe("101");
            expect(res.match.blueLineup[Role.Support]).toBe("105");
            expect(res.match.redLineup[Role.Jungle]).toBe("202");
            expect(res.match.gameVersion).toBe("16.24.712.4321");
            expect(res.participantPuuids).toHaveLength(10);
        }
    });

    test("timestamp guard enforces gameStartTimestamp >= snapshotTimestampMs (zero data leakage)", () => {
        const exactBoundary = createValidMatchDto({
            gameStartTimestamp: ctx.manifest.snapshotTimestampMs,
        });
        expect(filterAndExtractMatch(exactBoundary, ctx).accepted).toBe(true);

        const oneMsBefore = createValidMatchDto({
            gameStartTimestamp: ctx.manifest.snapshotTimestampMs - 1,
        });
        const rej = filterAndExtractMatch(oneMsBefore, ctx);
        expect(rej.accepted).toBe(false);
        if (!rej.accepted) {
            expect(rej.rejectReason).toBe("pre_snapshot_leak");
        }
    });

    test("patch guard accepts B-patches on same major.minor and rejects different patches", () => {
        const bPatch = createValidMatchDto({ gameVersion: "16.24.719.9999" });
        const acc = filterAndExtractMatch(bPatch, ctx);
        expect(acc.accepted).toBe(true);
        if (acc.accepted) {
            expect(acc.match.gameVersion).toBe("16.24.719.9999");
        }

        const prevPatch = createValidMatchDto({
            gameVersion: "16.23.700.1234",
        });
        const rej = filterAndExtractMatch(prevPatch, ctx);
        expect(rej.accepted).toBe(false);
        if (!rej.accepted) {
            expect(rej.rejectReason).toBe("patch_mismatch");
        }
    });

    test("rejects non-420 queues, remakes, short games, and aborted games while accepting 15m surrenders", () => {
        const wrongQueue = filterAndExtractMatch(
            createValidMatchDto({ queueId: 440 }),
            ctx,
        );
        expect(wrongQueue.accepted).toBe(false);
        if (!wrongQueue.accepted) {
            expect(wrongQueue.rejectReason).toBe("wrong_queue");
        }

        const shortGame = filterAndExtractMatch(
            createValidMatchDto({ gameDuration: 299 }),
            ctx,
        );
        expect(shortGame.accepted).toBe(false);
        if (!shortGame.accepted) {
            expect(shortGame.rejectReason).toBe("short_duration");
        }

        const aborted = filterAndExtractMatch(
            createValidMatchDto({ endOfGameResult: "Abort_Unexpected" }),
            ctx,
        );
        expect(aborted.accepted).toBe(false);
        if (!aborted.accepted) {
            expect(aborted.rejectReason).toBe("aborted_game");
        }

        const base = createValidMatchDto({ gameDuration: 340 });
        base.info!.participants![3]!.gameEndedInEarlySurrender = true;
        const remake = filterAndExtractMatch(base, ctx);
        expect(remake.accepted).toBe(false);
        if (!remake.accepted) {
            expect(remake.rejectReason).toBe("early_surrender_remake");
        }

        // Standard 15-minute surrender (gameEndedInSurrender=true, early=false) is valid
        const ff15 = createValidMatchDto({ gameDuration: 920 });
        for (const p of ff15.info!.participants!) {
            p.gameEndedInSurrender = true;
            p.gameEndedInEarlySurrender = false;
        }
        expect(filterAndExtractMatch(ff15, ctx).accepted).toBe(true);
    });

    test("role bijection guard rejects duplicate roles, missing positions, invalid strings, and duplicate champions", () => {
        // Duplicate BOTTOM on blue team (missing UTILITY)
        const dupRole = createValidMatchDto();
        dupRole.info!.participants![4]!.teamPosition = "BOTTOM";
        const r1 = filterAndExtractMatch(dupRole, ctx);
        expect(r1.accepted).toBe(false);
        if (!r1.accepted) expect(r1.rejectReason).toBe("invalid_role_bijection");

        // Invalid position string
        const invalidRole = createValidMatchDto();
        invalidRole.info!.participants![6]!.teamPosition = "Invalid";
        const r2 = filterAndExtractMatch(invalidRole, ctx);
        expect(r2.accepted).toBe(false);
        if (!r2.accepted) expect(r2.rejectReason).toBe("invalid_role_bijection");

        // Duplicate champion across teams
        const dupChamp = createValidMatchDto();
        dupChamp.info!.participants![5]!.championId = 101;
        const r3 = filterAndExtractMatch(dupChamp, ctx);
        expect(r3.accepted).toBe(false);
        if (!r3.accepted) expect(r3.rejectReason).toBe("duplicate_champion");

        // Champion missing from snapshot
        const unknownChamp = createValidMatchDto();
        unknownChamp.info!.participants![5]!.championId = 88888;
        const r4 = filterAndExtractMatch(unknownChamp, ctx);
        expect(r4.accepted).toBe(false);
        if (!r4.accepted) expect(r4.rejectReason).toBe("unknown_champion");

        // Ambiguous win flags
        const badWin = createValidMatchDto();
        badWin.info!.participants![5]!.win = true;
        const r5 = filterAndExtractMatch(badWin, ctx);
        expect(r5.accepted).toBe(false);
        if (!r5.accepted) expect(r5.rejectReason).toBe("ambiguous_outcome");
    });
});

describe("PerHostRateLimiter header parsing, proactive throttling, and retries", () => {
    test("parses Riot rate limit headers accurately", () => {
        expect(parseRateLimitHeader("20:1,100:120")).toEqual([
            { value: 20, windowSec: 1 },
            { value: 100, windowSec: 120 },
        ]);
        expect(parseRateLimitHeader("")).toEqual([]);
    });

    test("handles 429 Retry-After (+250ms jitter), 503 exponential backoff, and 401 fast fail", async () => {
        let now = 1_000_000;
        const sleeps: number[] = [];
        let callIdx = 0;

        const mockFetch = (async () => {
            callIdx++;
            if (callIdx === 1) {
                return new Response("Rate Limited", {
                    status: 429,
                    headers: { "Retry-After": "3" },
                });
            }
            if (callIdx === 2) {
                return new Response("Unavailable", { status: 503 });
            }
            return new Response(JSON.stringify({ ok: true }), {
                status: 200,
                headers: {
                    "X-App-Rate-Limit": "20:1,100:120",
                    "X-App-Rate-Limit-Count": "3:1,10:120",
                    "X-Method-Rate-Limit": "500:10",
                    "X-Method-Rate-Limit-Count": "1:10",
                },
            });
        }) as unknown as typeof fetch;

        const limiter = new PerHostRateLimiter({
            fetchImpl: mockFetch,
            nowMs: () => now,
            sleepMs: async (ms) => {
                sleeps.push(ms);
                now += ms;
            },
            jitterMs: 250,
        });

        const res = await limiter.requestJson<{ ok: boolean }>(
            "https://europe.api.riotgames.com/lol/match/v5/matches/EUW1_1",
            { methodKey: "match-v5-detail", apiKey: "RGAPI-TEST-SECRET-123" },
        );

        expect(res.ok).toBe(true);
        expect(res.data?.ok).toBe(true);
        expect(limiter.stats.rateLimit429s).toBe(1);
        expect(limiter.stats.serverErrors5xx).toBe(1);
        expect(sleeps).toEqual([3250, 1250]);

        // 403 must throw RiotApiAuthError immediately without exposing API key
        const authFailLimiter = new PerHostRateLimiter({
            fetchImpl: (async () =>
                new Response("Forbidden", { status: 403 })) as unknown as typeof fetch,
        });
        let caught: unknown;
        try {
            await authFailLimiter.requestJson(
                "https://kr.api.riotgames.com/lol/league/v4/entries/RANKED_SOLO_5x5/EMERALD/I?page=1",
                {
                    methodKey: "league-v4-entries",
                    apiKey: "RGAPI-SECRET-KEY-999",
                },
            );
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeInstanceOf(RiotApiAuthError);
        expect((caught as Error).message).not.toContain("RGAPI-SECRET-KEY-999");
    });
});
