import {
    DEFAULT_MAX_PER_HOP_SEED,
    DEFAULT_MAX_PER_SEED,
    DEFAULT_REGIONS,
    DEFAULT_TARGET_MATCHES,
    MIN_MATCH_DURATION_SECONDS,
    RANKED_SOLO_QUEUE_ID,
    REGION_TO_CLUSTER,
    STRATIFIED_SEED_BUCKETS,
    extractMajorMinor,
    getRunPaths,
    redactSecrets,
    requireRiotApiKey,
    type LeagueDivision,
    type LeagueTier,
    type RiotRegion,
    type SeedBucketSpec,
} from "../config";
import {
    ROLES,
    Role,
    mapRiotPositionToRole,
    type Dataset,
    type RoleLineup,
} from "../core-bridge";
import { ValidationDatabase, type SeedInput, type StoredMatch } from "../db";
import { loadVerifiedSnapshot, type SnapshotManifest } from "../snapshot";
import {
    RiotApiClient,
    type RiotLeagueEntryDto,
    type RiotMatchDto,
} from "./client";
import { PerHostRateLimiter, RiotApiAuthError } from "./rate-limiter";

export type MatchRejectReason =
    | "invalid_payload"
    | "wrong_queue"
    | "aborted_game"
    | "pre_snapshot_leak"
    | "patch_mismatch"
    | "short_duration"
    | "early_surrender_remake"
    | "invalid_participant_count"
    | "invalid_team_split"
    | "invalid_role_bijection"
    | "duplicate_champion"
    | "unknown_champion"
    | "ambiguous_outcome"
    | "not_found";

export type MatchFilterResult =
    | { accepted: true; match: StoredMatch; participantPuuids: string[] }
    | { accepted: false; matchId: string; rejectReason: MatchRejectReason };

export type MatchFilterContext = {
    manifest: Pick<SnapshotManifest, "snapshotTimestampMs" | "patchMajorMinor">;
    currentPatch: Pick<Dataset, "championData">;
    region: RiotRegion;
    seedTier: LeagueTier;
    seedDepth?: number;
};

type MinimalParticipantExport = {
    championId: number;
    championKey: string;
    role: Role;
    teamId: 100 | 200;
    win: boolean;
    summoner1Id?: number;
    summoner2Id?: number;
};

export function filterAndExtractMatch(
    dto: RiotMatchDto | null | undefined,
    ctx: MatchFilterContext,
): MatchFilterResult {
    const fallbackMatchId = dto?.metadata?.matchId ?? "unknown";
    const info = dto?.info;
    if (!dto?.metadata?.matchId || !info) {
        return {
            accepted: false,
            matchId: fallbackMatchId,
            rejectReason: "invalid_payload",
        };
    }

    const matchId = dto.metadata.matchId;

    if (info.queueId !== RANKED_SOLO_QUEUE_ID) {
        return { accepted: false, matchId, rejectReason: "wrong_queue" };
    }

    if (
        info.endOfGameResult !== undefined &&
        info.endOfGameResult !== "GameComplete"
    ) {
        return { accepted: false, matchId, rejectReason: "aborted_game" };
    }

    if (
        typeof info.gameStartTimestamp !== "number" ||
        !Number.isFinite(info.gameStartTimestamp) ||
        info.gameStartTimestamp < ctx.manifest.snapshotTimestampMs
    ) {
        return { accepted: false, matchId, rejectReason: "pre_snapshot_leak" };
    }

    const matchMajorMinor = extractMajorMinor(info.gameVersion);
    if (!matchMajorMinor || matchMajorMinor !== ctx.manifest.patchMajorMinor) {
        return { accepted: false, matchId, rejectReason: "patch_mismatch" };
    }

    if (
        typeof info.gameDuration !== "number" ||
        !Number.isFinite(info.gameDuration) ||
        info.gameDuration < MIN_MATCH_DURATION_SECONDS
    ) {
        return { accepted: false, matchId, rejectReason: "short_duration" };
    }

    const participants = info.participants;
    if (!Array.isArray(participants) || participants.length !== 10) {
        return {
            accepted: false,
            matchId,
            rejectReason: "invalid_participant_count",
        };
    }

    if (participants.some((p) => p.gameEndedInEarlySurrender === true)) {
        return {
            accepted: false,
            matchId,
            rejectReason: "early_surrender_remake",
        };
    }

    const bluePlayers = participants.filter((p) => p.teamId === 100);
    const redPlayers = participants.filter((p) => p.teamId === 200);
    if (bluePlayers.length !== 5 || redPlayers.length !== 5) {
        return { accepted: false, matchId, rejectReason: "invalid_team_split" };
    }

    const seenChampions = new Set<string>();
    const resolveTeam = (
        players: typeof bluePlayers,
        teamId: 100 | 200,
    ):
        | {
              ok: true;
              lineup: RoleLineup;
              teamWin: boolean;
              exported: MinimalParticipantExport[];
          }
        | { ok: false; reason: MatchRejectReason } => {
        const lineupPartial: Partial<RoleLineup> = {};
        const usedRoles = new Set<Role>();
        const exported: MinimalParticipantExport[] = [];
        let teamWin: boolean | undefined;

        for (const p of players) {
            if (
                typeof p.championId !== "number" ||
                !Number.isInteger(p.championId) ||
                p.championId <= 0
            ) {
                return { ok: false, reason: "invalid_payload" };
            }
            const championKey = String(p.championId);
            if (seenChampions.has(championKey)) {
                return { ok: false, reason: "duplicate_champion" };
            }
            seenChampions.add(championKey);

            if (!ctx.currentPatch.championData[championKey]) {
                return { ok: false, reason: "unknown_champion" };
            }

            const role = mapRiotPositionToRole(p.teamPosition);
            if (role === undefined || usedRoles.has(role)) {
                return { ok: false, reason: "invalid_role_bijection" };
            }
            usedRoles.add(role);
            lineupPartial[role] = championKey;

            if (typeof p.win !== "boolean") {
                return { ok: false, reason: "ambiguous_outcome" };
            }
            if (teamWin === undefined) {
                teamWin = p.win;
            } else if (teamWin !== p.win) {
                return { ok: false, reason: "ambiguous_outcome" };
            }

            exported.push({
                championId: p.championId,
                championKey,
                role,
                teamId,
                win: p.win,
                summoner1Id: p.summoner1Id,
                summoner2Id: p.summoner2Id,
            });
        }

        for (const r of ROLES) {
            if (!usedRoles.has(r) || !lineupPartial[r]) {
                return { ok: false, reason: "invalid_role_bijection" };
            }
        }

        exported.sort((a, b) => a.role - b.role);
        return {
            ok: true,
            lineup: lineupPartial as RoleLineup,
            teamWin: teamWin!,
            exported,
        };
    };

    const blueResolved = resolveTeam(bluePlayers, 100);
    if (!blueResolved.ok) {
        return { accepted: false, matchId, rejectReason: blueResolved.reason };
    }
    const redResolved = resolveTeam(redPlayers, 200);
    if (!redResolved.ok) {
        return { accepted: false, matchId, rejectReason: redResolved.reason };
    }

    if (blueResolved.teamWin === redResolved.teamWin) {
        return { accepted: false, matchId, rejectReason: "ambiguous_outcome" };
    }

    const participantPuuidsSet = new Set<string>();
    for (const p of participants) {
        if (typeof p.puuid === "string" && p.puuid.trim().length > 0) {
            participantPuuidsSet.add(p.puuid.trim());
        }
    }
    if (
        participantPuuidsSet.size < 10 &&
        Array.isArray(dto.metadata?.participants)
    ) {
        for (const rawPuuid of dto.metadata.participants) {
            if (typeof rawPuuid === "string" && rawPuuid.trim().length > 0) {
                participantPuuidsSet.add(rawPuuid.trim());
            }
        }
    }

    return {
        accepted: true,
        participantPuuids: Array.from(participantPuuidsSet),
        match: {
            matchId,
            region: ctx.region,
            seedTier: ctx.seedTier,
            seedDepth: ctx.seedDepth ?? 0,
            gameVersion: info.gameVersion ?? ctx.manifest.patchMajorMinor,
            gameStartTs: Math.trunc(info.gameStartTimestamp),
            gameDuration: Math.trunc(info.gameDuration),
            blueWin: blueResolved.teamWin ? 1 : 0,
            blueLineup: blueResolved.lineup,
            redLineup: redResolved.lineup,
            blueTeamJson: JSON.stringify(blueResolved.exported),
            redTeamJson: JSON.stringify(redResolved.exported),
        },
    };
}

function deterministicShuffle<T>(items: T[]): T[] {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = arr[i]!;
        arr[i] = arr[j]!;
        arr[j] = tmp;
    }
    return arr;
}

export function selectNextSeedBucket(
    region: RiotRegion,
    db: ValidationDatabase,
): SeedBucketSpec | null {
    const acceptedByTier = db.getAcceptedSeedCountsByTier(region);
    const totalAccepted = Array.from(acceptedByTier.values()).reduce(
        (s, n) => s + n,
        0,
    );

    const candidates: { spec: SeedBucketSpec; score: number }[] = [];
    for (const spec of STRATIFIED_SEED_BUCKETS) {
        const cursor = db.getSeedCursor(region, spec.tier, spec.division);
        const pendingCounts = db.getPendingSeedCountsByTier(region);
        const pendingHere = pendingCounts.get(`${spec.tier}:${spec.division}`) ?? 0;

        if (cursor.exhausted && pendingHere === 0) {
            continue;
        }

        // Compute tier share deficit; apex tiers share the 8% pool
        const tierAccepted = acceptedByTier.get(spec.tier) ?? 0;
        const tierTargetWeight =
            spec.tier === "EMERALD"
                ? 0.65
                : spec.tier === "DIAMOND"
                  ? 0.27
                  : spec.tier === "MASTER"
                    ? 0.055
                    : spec.tier === "GRANDMASTER"
                      ? 0.015
                      : 0.01;
        const actualShare =
            totalAccepted > 0 ? tierAccepted / totalAccepted : 0;
        const deficit = tierTargetWeight - actualShare;
        // Slight jitter keeps divisions within the same tier rotating evenly
        candidates.push({
            spec,
            score: deficit + Math.random() * 0.02,
        });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0]!.spec;
}

async function resolveEntryPuuid(
    client: RiotApiClient,
    region: RiotRegion,
    entry: RiotLeagueEntryDto,
    signal?: AbortSignal,
): Promise<string | null> {
    if (typeof entry.puuid === "string" && entry.puuid.trim().length > 0) {
        return entry.puuid.trim();
    }
    if (
        typeof entry.summonerId === "string" &&
        entry.summonerId.trim().length > 0
    ) {
        const summoner = await client.getSummonerById(
            region,
            entry.summonerId.trim(),
            signal,
        );
        if (summoner?.puuid && summoner.puuid.trim().length > 0) {
            return summoner.puuid.trim();
        }
    }
    return null;
}

export type CollectorOptions = {
    runId: string;
    dataRoot?: string;
    targetMatches?: number;
    regions?: RiotRegion[];
    maxPerSeed?: number;
    maxPerHopSeed?: number;
    oneHopEnabled?: boolean;
    statusIntervalMs?: number;
    apiKey?: string;
    fetchImpl?: typeof fetch;
    onLog?: (msg: string) => void;
    externalSignal?: AbortSignal;
};

export type CollectorSummary = {
    runId: string;
    totalAccepted: number;
    targetMatches: number;
    acceptedByRegion: Record<string, number>;
    acceptedByDepth: Record<number, number>;
    seenCounts: { accepted: number; rejected: number };
    topRejectReasons: { rejectReason: string; count: number }[];
    abortedBySignal: boolean;
    elapsedMs: number;
    requestsTotal: number;
    rateLimit429s: number;
    serverErrors5xx: number;
    summonerFallbackCalls: number;
};

export async function runCollector(
    options: CollectorOptions,
): Promise<CollectorSummary> {
    const log = options.onLog ?? ((m: string) => console.log(m));
    const apiKey = options.apiKey ?? requireRiotApiKey();
    const targetMatches = options.targetMatches ?? DEFAULT_TARGET_MATCHES;
    const regions = options.regions ?? [...DEFAULT_REGIONS];
    const maxPerSeed = options.maxPerSeed ?? DEFAULT_MAX_PER_SEED;
    const maxPerHopSeed = options.maxPerHopSeed ?? DEFAULT_MAX_PER_HOP_SEED;
    const oneHopEnabled = options.oneHopEnabled ?? true;
    const statusIntervalMs = options.statusIntervalMs ?? 20_000;

    const { manifest, currentPatch } = await loadVerifiedSnapshot(
        options.runId,
        options.dataRoot,
    );
    const paths = getRunPaths(options.runId, options.dataRoot);
    const db = new ValidationDatabase(paths.dbPath);
    db.initializeRunMeta(options.runId, manifest, targetMatches);

    const rateLimiter = new PerHostRateLimiter({
        fetchImpl: options.fetchImpl,
        onLog: (msg) => log(redactSecrets(msg, apiKey)),
    });
    const client = new RiotApiClient(rateLimiter, apiKey);

    const internalAbort = new AbortController();
    let abortedBySignal = false;

    const onProcessSignal = () => {
        if (!abortedBySignal) {
            abortedBySignal = true;
            log(
                "\n[SIGINT/SIGTERM] Graceful shutdown requested — flushing DB and stopping in-flight requests...",
            );
            internalAbort.abort();
        }
    };
    const onExternalAbort = () => {
        abortedBySignal = true;
        internalAbort.abort();
    };

    process.on("SIGINT", onProcessSignal);
    process.on("SIGTERM", onProcessSignal);
    options.externalSignal?.addEventListener("abort", onExternalAbort, {
        once: true,
    });

    const startTimeMs = Date.now();
    const startAccepted = db.getAcceptedMatchCount();
    const startTimeSec = Math.floor(manifest.snapshotTimestampMs / 1000);

    // Equal per-region quotas summing to targetMatches
    const regionQuotas = new Map<RiotRegion, number>();
    const baseQuota = Math.floor(targetMatches / regions.length);
    let remainder = targetMatches - baseQuota * regions.length;
    for (const region of regions) {
        const extra = remainder > 0 ? 1 : 0;
        if (remainder > 0) remainder--;
        regionQuotas.set(region, baseQuota + extra);
    }

    const formatStatus = () => {
        const now = Date.now();
        const elapsedMin = Math.max(1 / 60, (now - startTimeMs) / 60_000);
        const totalAcc = db.getAcceptedMatchCount();
        const byRegion = db.getAcceptedMatchCountByRegion();
        const byDepth = db.getAcceptedMatchCountByDepth();
        const d0 = byDepth[0] ?? 0;
        const d1 = byDepth[1] ?? 0;
        const seen = db.getSeenMatchCounts();
        const totalSeen = seen.accepted + seen.rejected;
        const acceptRate =
            totalSeen > 0 ? ((seen.accepted / totalSeen) * 100).toFixed(1) : "0.0";
        const topRejects = db
            .getTopRejectReasons(3)
            .map((r) => `${r.rejectReason}:${r.count}`)
            .join(", ");
        const reqPerMin = (rateLimiter.stats.totalRequests / elapsedMin).toFixed(1);
        const sessionAccepted = totalAcc - startAccepted;
        const accPerMin = sessionAccepted / elapsedMin;
        const remaining = Math.max(0, targetMatches - totalAcc);
        const etaStr =
            remaining === 0
                ? "0m"
                : accPerMin > 0.05
                  ? `${Math.ceil(remaining / accPerMin)}m`
                  : "n/a";
        const regionParts = regions
            .map((r) => `${r}:${byRegion[r] ?? 0}/${regionQuotas.get(r)}`)
            .join(" | ");

        return `[collect] ${totalAcc}/${targetMatches} (${regionParts}) | d0=${d0} d1=${d1} | accept=${acceptRate}% | req/min=${reqPerMin} | 429s=${rateLimiter.stats.rateLimit429s} | ETA=${etaStr}${topRejects ? ` | top_rejects=[${topRejects}]` : ""}`;
    };

    const statusTimer = setInterval(() => {
        if (!internalAbort.signal.aborted) {
            log(formatStatus());
        }
    }, statusIntervalMs);

    const shouldStopGlobal = () =>
        internalAbort.signal.aborted ||
        db.getAcceptedMatchCount() >= targetMatches;

    const refillSeedsForBucket = async (
        region: RiotRegion,
        bucket: SeedBucketSpec,
    ): Promise<number> => {
        const cursor = db.getSeedCursor(region, bucket.tier, bucket.division);
        if (cursor.exhausted) return 0;

        let rawEntries: RiotLeagueEntryDto[];
        if (bucket.isApex) {
            rawEntries = await client.getApexLeague(
                region,
                bucket.tier as "MASTER" | "GRANDMASTER" | "CHALLENGER",
                internalAbort.signal,
            );
            rawEntries = deterministicShuffle(rawEntries);
        } else {
            rawEntries = await client.getLeagueEntries(
                region,
                bucket.tier as "EMERALD" | "DIAMOND",
                bucket.division,
                cursor.nextPage,
                internalAbort.signal,
            );
        }

        if (rawEntries.length === 0 || bucket.isApex) {
            db.upsertSeedCursor({
                ...cursor,
                exhausted: true,
            });
        } else {
            db.upsertSeedCursor({
                ...cursor,
                nextPage: cursor.nextPage + 1,
            });
        }

        if (rawEntries.length === 0) return 0;

        // Resolve PUUIDs directly if present, or via Summoner-V4 fallback
        const toInsert: {
            puuid: string;
            region: RiotRegion;
            tier: LeagueTier;
            division: LeagueDivision;
        }[] = [];

        const cappedEntries = bucket.isApex
            ? rawEntries.slice(0, 600)
            : rawEntries;

        for (const entry of cappedEntries) {
            if (shouldStopGlobal()) break;
            const puuid = await resolveEntryPuuid(
                client,
                region,
                entry,
                internalAbort.signal,
            );
            if (puuid) {
                toInsert.push({
                    puuid,
                    region,
                    tier: bucket.tier,
                    division: bucket.division,
                });
            }
        }

        return db.insertSeedsBatch(toInsert);
    };

    const runRegionWorker = async (region: RiotRegion) => {
        const cluster = REGION_TO_CLUSTER[region];
        const quota = regionQuotas.get(region) ?? targetMatches;

        while (!shouldStopGlobal()) {
            const currentRegionCount =
                db.getAcceptedMatchCountByRegion()[region] ?? 0;
            if (currentRegionCount >= quota) {
                break;
            }

            // Prefer pending depth=1 active seeds (guaranteed active post-snapshot);
            // once drained, fall back to stratified depth=0 League-V4 seeds.
            let seed = oneHopEnabled
                ? db.getNextPendingOneHopSeed(region)
                : null;

            if (!seed) {
                const bucket = selectNextSeedBucket(region, db);
                seed = bucket
                    ? db.getNextPendingSeed(
                          region,
                          bucket.tier,
                          bucket.division,
                          0,
                      )
                    : db.getNextPendingSeed(region, undefined, undefined, 0);

                if (!seed && bucket) {
                    await refillSeedsForBucket(region, bucket);
                    seed = db.getNextPendingSeed(
                        region,
                        bucket.tier,
                        bucket.division,
                        0,
                    );
                }

                if (!seed) {
                    seed = db.getNextPendingSeed(region, undefined, undefined, 0);
                }
            }

            if (!seed) {
                log(`[${region}] No more unexhausted seeds available.`);
                break;
            }

            const seedCap = seed.depth === 0 ? maxPerSeed : maxPerHopSeed;
            let seedAccepted = seed.acceptedMatches;
            if (seedAccepted >= seedCap) {
                db.updateSeedStatus(seed.puuid, "done", seedAccepted, Date.now());
                continue;
            }

            const matchIdsCountParam =
                seedCap <= 6 ? 20 : Math.min(100, Math.max(20, seedCap * 3));

            const matchIds = await client.getMatchIdsByPuuid(
                cluster,
                seed.puuid,
                {
                    startTimeSec,
                    queue: RANKED_SOLO_QUEUE_ID,
                    type: "ranked",
                    start: 0,
                    count: matchIdsCountParam,
                },
                internalAbort.signal,
            );

            const unseenIds = db.filterUnseenMatchIds(matchIds);
            let reachedCap = false;

            for (const matchId of unseenIds) {
                if (shouldStopGlobal()) break;
                const regionCountNow =
                    db.getAcceptedMatchCountByRegion()[region] ?? 0;
                if (regionCountNow >= quota) break;
                if (seedAccepted >= seedCap) {
                    reachedCap = true;
                    break;
                }

                const matchDto = await client.getMatchById(
                    cluster,
                    matchId,
                    internalAbort.signal,
                );
                const now = Date.now();

                if (!matchDto) {
                    db.recordMatchOutcomeBatch({
                        accepted: [],
                        rejected: [
                            {
                                matchId,
                                region,
                                rejectReason: "not_found",
                                fetchedAt: now,
                            },
                        ],
                    });
                    continue;
                }

                const filtered = filterAndExtractMatch(matchDto, {
                    manifest,
                    currentPatch,
                    region,
                    seedTier: seed.tier,
                    seedDepth: seed.depth,
                });

                if (filtered.accepted) {
                    seedAccepted++;
                    reachedCap = seedAccepted >= seedCap;

                    // Strict 1-Hop Active Seeding rules:
                    // 1) oneHopEnabled === true
                    // 2) triggering seed has depth === 0 (never depth=2 recursion)
                    // 3) No Platinum drift: EMERALD IV never spawns 1-hop seeds
                    const shouldTriggerOneHop =
                        oneHopEnabled &&
                        seed.depth === 0 &&
                        !(seed.tier === "EMERALD" && seed.division === "IV");

                    let oneHopSeeds: SeedInput[] | undefined;
                    if (shouldTriggerOneHop) {
                        oneHopSeeds = [];
                        for (const pPuuid of filtered.participantPuuids) {
                            if (pPuuid === seed.puuid) continue;
                            oneHopSeeds.push({
                                puuid: pPuuid,
                                region: seed.region,
                                tier: seed.tier,
                                division: seed.division,
                                depth: 1,
                            });
                        }
                    }

                    db.recordMatchOutcomeBatch({
                        accepted: [
                            {
                                match: filtered.match,
                                seedPuuid: seed.puuid,
                                fetchedAt: now,
                            },
                        ],
                        rejected: [],
                        seedUpdate: {
                            puuid: seed.puuid,
                            status: reachedCap ? "done" : "pending",
                            acceptedMatches: seedAccepted,
                            lastFetchedAt: now,
                        },
                        oneHopSeeds,
                    });
                } else {
                    db.recordMatchOutcomeBatch({
                        accepted: [],
                        rejected: [
                            {
                                matchId: filtered.matchId,
                                region,
                                rejectReason: filtered.rejectReason,
                                fetchedAt: now,
                            },
                        ],
                    });
                }

                if (reachedCap) break;
            }

            if (!internalAbort.signal.aborted) {
                const finalStatus =
                    seedAccepted >= seedCap ? "done" : "exhausted";
                db.updateSeedStatus(
                    seed.puuid,
                    finalStatus,
                    seedAccepted,
                    Date.now(),
                );
            }
        }
    };

    try {
        // Group regions by cluster so distinct clusters run in true parallel,
        // and regions sharing a cluster run sequentially inside their cluster worker
        const regionsByCluster = new Map<string, RiotRegion[]>();
        for (const r of regions) {
            const c = REGION_TO_CLUSTER[r];
            const list = regionsByCluster.get(c) ?? [];
            list.push(r);
            regionsByCluster.set(c, list);
        }

        log(
            `[collect] Starting run="${options.runId}" patch=${manifest.patchMajorMinor} snapshotTs=${manifest.snapshotTimestampMs} target=${targetMatches} regions=${regions.join(",")} maxPerSeed=${maxPerSeed} oneHop=${oneHopEnabled} maxPerHopSeed=${maxPerHopSeed}`,
        );

        const clusterTasks = Array.from(regionsByCluster.values()).map(
            async (clusterRegions) => {
                for (const region of clusterRegions) {
                    if (shouldStopGlobal()) break;
                    await runRegionWorker(region);
                }
            },
        );

        const results = await Promise.allSettled(clusterTasks);
        for (const res of results) {
            if (res.status === "rejected") {
                const err = res.reason;
                if (err instanceof RiotApiAuthError) {
                    throw err;
                }
                if (
                    !(
                        err instanceof Error &&
                        err.name === "AbortError" &&
                        abortedBySignal
                    )
                ) {
                    const safeMsg =
                        err instanceof Error
                            ? redactSecrets(err.message, apiKey)
                            : String(err);
                    throw new Error(safeMsg);
                }
            }
        }
    } finally {
        clearInterval(statusTimer);
        process.off("SIGINT", onProcessSignal);
        process.off("SIGTERM", onProcessSignal);
        options.externalSignal?.removeEventListener("abort", onExternalAbort);
        log(formatStatus());
        db.flushWal();
        db.close();
    }

    const reopenDb = new ValidationDatabase(paths.dbPath);
    const summary: CollectorSummary = {
        runId: options.runId,
        totalAccepted: reopenDb.getAcceptedMatchCount(),
        targetMatches,
        acceptedByRegion: reopenDb.getAcceptedMatchCountByRegion(),
        acceptedByDepth: reopenDb.getAcceptedMatchCountByDepth(),
        seenCounts: reopenDb.getSeenMatchCounts(),
        topRejectReasons: reopenDb.getTopRejectReasons(10),
        abortedBySignal,
        elapsedMs: Date.now() - startTimeMs,
        requestsTotal: rateLimiter.stats.totalRequests,
        rateLimit429s: rateLimiter.stats.rateLimit429s,
        serverErrors5xx: rateLimiter.stats.serverErrors5xx,
        summonerFallbackCalls: client.counters.summonerV4FallbackCalls,
    };
    reopenDb.close();
    return summary;
}
