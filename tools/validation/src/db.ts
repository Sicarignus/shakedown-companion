import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { LeagueDivision, LeagueTier, RiotRegion } from "./config";
import { Role, type RoleLineup } from "./core-bridge";
import type { SnapshotManifest } from "./snapshot";

export type SeedStatus = "pending" | "done" | "exhausted";
export type SeenMatchStatus = "accepted" | "rejected";

export type SeedRecord = {
    puuid: string;
    region: RiotRegion;
    tier: LeagueTier;
    division: LeagueDivision;
    depth: number;
    status: SeedStatus;
    acceptedMatches: number;
    lastFetchedAt: number | null;
};

export type SeedCursorRecord = {
    region: RiotRegion;
    tier: LeagueTier;
    division: LeagueDivision;
    nextPage: number;
    exhausted: boolean;
};

export type MatchParticipantSummary = {
    teamId: 100 | 200;
    role: Role;
    championId: number;
    championKey: string;
    win: boolean;
};

export type StoredMatch = {
    matchId: string;
    region: RiotRegion;
    seedTier: LeagueTier;
    seedDepth?: number;
    gameVersion: string;
    gameStartTs: number;
    gameDuration: number;
    blueWin: 0 | 1;
    blueLineup: RoleLineup;
    redLineup: RoleLineup;
    blueTeamJson: string;
    redTeamJson: string;
};

export type RejectReasonCount = {
    rejectReason: string;
    count: number;
};

export type RegionTierCount = {
    region: string;
    seedTier: string;
    count: number;
    blueWins: number;
};

export type GameVersionStats = {
    gameVersion: string;
    count: number;
    minTs: number;
    maxTs: number;
};

export type DepthUsageStats = {
    depth: number;
    totalSeeds: number;
    activeSeeds: number;
    avgMatchesPerActiveSeed: number;
    maxMatchesPerSeed: number;
    totalSeedAcceptedSum: number;
};

export type RegionDepthCount = {
    region: string;
    seedDepth: number;
    count: number;
};

export type SeedInput = {
    puuid: string;
    region: RiotRegion;
    tier: LeagueTier;
    division: LeagueDivision;
    depth?: number;
};

export class ValidationDatabase {
    readonly db: Database;
    readonly dbPath: string;

    constructor(dbPath: string) {
        this.dbPath = dbPath;
        if (dbPath !== ":memory:") {
            mkdirSync(dirname(dbPath), { recursive: true });
        }
        this.db = new Database(dbPath);
        this.initPragmas();
        this.initSchema();
    }

    private initPragmas() {
        this.db.exec("PRAGMA journal_mode = WAL;");
        this.db.exec("PRAGMA synchronous = NORMAL;");
        this.db.exec("PRAGMA foreign_keys = ON;");
        this.db.exec("PRAGMA busy_timeout = 5000;");
    }

    private hasColumn(tableName: string, columnName: string): boolean {
        const cols = this.db
            .query<{ name: string }, []>(`PRAGMA table_info(${tableName})`)
            .all();
        return cols.some((c) => c.name === columnName);
    }

    private initSchema() {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS seed_cursors (
                region TEXT NOT NULL,
                tier TEXT NOT NULL,
                division TEXT NOT NULL,
                next_page INTEGER NOT NULL DEFAULT 1,
                exhausted INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (region, tier, division)
            );

            CREATE TABLE IF NOT EXISTS seeds (
                puuid TEXT PRIMARY KEY,
                region TEXT NOT NULL,
                tier TEXT NOT NULL,
                division TEXT NOT NULL,
                depth INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'pending',
                accepted_matches INTEGER NOT NULL DEFAULT 0,
                last_fetched_at INTEGER
            );

            CREATE TABLE IF NOT EXISTS seen_matches (
                match_id TEXT PRIMARY KEY,
                region TEXT NOT NULL,
                status TEXT NOT NULL,
                reject_reason TEXT,
                fetched_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS matches (
                match_id TEXT PRIMARY KEY,
                region TEXT NOT NULL,
                seed_tier TEXT NOT NULL,
                seed_depth INTEGER NOT NULL DEFAULT 0,
                game_version TEXT NOT NULL,
                game_start_ts INTEGER NOT NULL,
                game_duration INTEGER NOT NULL,
                blue_win INTEGER NOT NULL,
                blue_top TEXT NOT NULL,
                blue_jg TEXT NOT NULL,
                blue_mid TEXT NOT NULL,
                blue_bot TEXT NOT NULL,
                blue_sup TEXT NOT NULL,
                red_top TEXT NOT NULL,
                red_jg TEXT NOT NULL,
                red_mid TEXT NOT NULL,
                red_bot TEXT NOT NULL,
                red_sup TEXT NOT NULL,
                blue_team_json TEXT NOT NULL,
                red_team_json TEXT NOT NULL
            );
        `);

        // Non-destructive migrations for pre-existing databases
        if (!this.hasColumn("seeds", "depth")) {
            this.db.exec(
                "ALTER TABLE seeds ADD COLUMN depth INTEGER NOT NULL DEFAULT 0;",
            );
        }
        if (!this.hasColumn("matches", "seed_depth")) {
            this.db.exec(
                "ALTER TABLE matches ADD COLUMN seed_depth INTEGER NOT NULL DEFAULT 0;",
            );
        }

        this.db.exec(`
            CREATE INDEX IF NOT EXISTS idx_seeds_region_status
                ON seeds (region, status, tier, division);

            CREATE INDEX IF NOT EXISTS idx_seeds_region_status_depth
                ON seeds (region, status, depth);

            CREATE INDEX IF NOT EXISTS idx_seen_matches_status_reason
                ON seen_matches (status, reject_reason);

            CREATE INDEX IF NOT EXISTS idx_matches_region_tier
                ON matches (region, seed_tier);

            CREATE INDEX IF NOT EXISTS idx_matches_seed_depth
                ON matches (seed_depth, region);

            CREATE INDEX IF NOT EXISTS idx_matches_game_start
                ON matches (game_start_ts);

            CREATE INDEX IF NOT EXISTS idx_matches_version
                ON matches (game_version);
        `);
    }

    setMeta(key: string, value: string) {
        this.db
            .query(
                `INSERT INTO meta (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
            )
            .run(key, value);
    }

    getMeta(key: string): string | null {
        const row = this.db
            .query<{ value: string }, [string]>(
                "SELECT value FROM meta WHERE key = ?1",
            )
            .get(key);
        return row?.value ?? null;
    }

    initializeRunMeta(
        runId: string,
        manifest: SnapshotManifest,
        targetMatches: number,
        nowMs = Date.now(),
    ) {
        const tx = this.db.transaction(() => {
            if (this.getMeta("created_at") === null) {
                this.setMeta("created_at", String(nowMs));
            }
            this.setMeta("run_id", runId);
            this.setMeta("manifest_json", JSON.stringify(manifest));
            this.setMeta("target_matches", String(targetMatches));
            this.setMeta("updated_at", String(nowMs));
        });
        tx();
    }

    touchUpdatedAt(nowMs = Date.now()) {
        this.setMeta("updated_at", String(nowMs));
    }

    getSeedCursor(
        region: RiotRegion,
        tier: LeagueTier,
        division: LeagueDivision,
    ): SeedCursorRecord {
        const row = this.db
            .query<
                {
                    region: RiotRegion;
                    tier: LeagueTier;
                    division: LeagueDivision;
                    next_page: number;
                    exhausted: number;
                },
                [string, string, string]
            >(
                `SELECT region, tier, division, next_page, exhausted
                 FROM seed_cursors
                 WHERE region = ?1 AND tier = ?2 AND division = ?3`,
            )
            .get(region, tier, division);

        if (!row) {
            return {
                region,
                tier,
                division,
                nextPage: 1,
                exhausted: false,
            };
        }

        return {
            region: row.region,
            tier: row.tier,
            division: row.division,
            nextPage: row.next_page,
            exhausted: row.exhausted === 1,
        };
    }

    upsertSeedCursor(cursor: SeedCursorRecord) {
        this.db
            .query(
                `INSERT INTO seed_cursors (region, tier, division, next_page, exhausted)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(region, tier, division) DO UPDATE SET
                    next_page = excluded.next_page,
                    exhausted = excluded.exhausted`,
            )
            .run(
                cursor.region,
                cursor.tier,
                cursor.division,
                cursor.nextPage,
                cursor.exhausted ? 1 : 0,
            );
    }

    insertSeedsBatch(seeds: ReadonlyArray<SeedInput>): number {
        if (seeds.length === 0) return 0;
        const stmt = this.db.query(
            `INSERT OR IGNORE INTO seeds (puuid, region, tier, division, depth, status, accepted_matches)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pending', 0)`,
        );
        let inserted = 0;
        const tx = this.db.transaction(() => {
            for (const s of seeds) {
                const res = stmt.run(
                    s.puuid,
                    s.region,
                    s.tier,
                    s.division,
                    s.depth ?? 0,
                );
                inserted += res.changes;
            }
        });
        tx();
        return inserted;
    }

    /**
     * Enqueues 1-hop active seeds (depth = 1) inheriting region/tier/division
     * from the triggering depth=0 seed via INSERT OR IGNORE so existing depth=0 or
     * depth=1 entries are never overwritten or duplicated.
     */
    enqueueOneHopSeeds(
        puuids: readonly string[],
        sourceSeed: Pick<SeedRecord, "puuid" | "region" | "tier" | "division">,
    ): number {
        const candidates: SeedInput[] = [];
        const seen = new Set<string>();
        for (const raw of puuids) {
            const puuid = raw.trim();
            if (!puuid || puuid === sourceSeed.puuid || seen.has(puuid)) {
                continue;
            }
            seen.add(puuid);
            candidates.push({
                puuid,
                region: sourceSeed.region,
                tier: sourceSeed.tier,
                division: sourceSeed.division,
                depth: 1,
            });
        }
        return this.insertSeedsBatch(candidates);
    }

    getNextPendingOneHopSeed(region: RiotRegion): SeedRecord | null {
        type SeedRow = {
            puuid: string;
            region: RiotRegion;
            tier: LeagueTier;
            division: LeagueDivision;
            depth: number;
            status: SeedStatus;
            accepted_matches: number;
            last_fetched_at: number | null;
        };
        const row = this.db
            .query<SeedRow, [string]>(
                `SELECT puuid, region, tier, division, depth, status, accepted_matches, last_fetched_at
                 FROM seeds
                 WHERE region = ?1 AND status = 'pending' AND depth = 1
                 ORDER BY rowid ASC
                 LIMIT 1`,
            )
            .get(region);

        if (!row) return null;
        return {
            puuid: row.puuid,
            region: row.region,
            tier: row.tier,
            division: row.division,
            depth: row.depth,
            status: row.status,
            acceptedMatches: row.accepted_matches,
            lastFetchedAt: row.last_fetched_at,
        };
    }

    getNextPendingSeed(
        region: RiotRegion,
        preferredTier?: LeagueTier,
        preferredDivision?: LeagueDivision,
        depthFilter = 0,
    ): SeedRecord | null {
        type SeedRow = {
            puuid: string;
            region: RiotRegion;
            tier: LeagueTier;
            division: LeagueDivision;
            depth: number;
            status: SeedStatus;
            accepted_matches: number;
            last_fetched_at: number | null;
        };
        let row: SeedRow | null = null;

        if (preferredTier && preferredDivision) {
            row = this.db
                .query<SeedRow, [string, number, string, string]>(
                    `SELECT puuid, region, tier, division, depth, status, accepted_matches, last_fetched_at
                     FROM seeds
                     WHERE region = ?1 AND status = 'pending' AND depth = ?2 AND tier = ?3 AND division = ?4
                     LIMIT 1`,
                )
                .get(region, depthFilter, preferredTier, preferredDivision);
        }

        if (!row && preferredTier) {
            row = this.db
                .query<SeedRow, [string, number, string]>(
                    `SELECT puuid, region, tier, division, depth, status, accepted_matches, last_fetched_at
                     FROM seeds
                     WHERE region = ?1 AND status = 'pending' AND depth = ?2 AND tier = ?3
                     LIMIT 1`,
                )
                .get(region, depthFilter, preferredTier);
        }

        if (!row) {
            row = this.db
                .query<SeedRow, [string, number]>(
                    `SELECT puuid, region, tier, division, depth, status, accepted_matches, last_fetched_at
                     FROM seeds
                     WHERE region = ?1 AND status = 'pending' AND depth = ?2
                     LIMIT 1`,
                )
                .get(region, depthFilter);
        }

        if (!row) return null;
        return {
            puuid: row.puuid,
            region: row.region,
            tier: row.tier,
            division: row.division,
            depth: row.depth,
            status: row.status,
            acceptedMatches: row.accepted_matches,
            lastFetchedAt: row.last_fetched_at,
        };
    }

    getPendingSeedCountsByTier(region: RiotRegion): Map<string, number> {
        const rows = this.db
            .query<{ tier: string; division: string; cnt: number }, [string]>(
                `SELECT tier, division, COUNT(*) AS cnt
                 FROM seeds
                 WHERE region = ?1 AND status = 'pending' AND depth = 0
                 GROUP BY tier, division`,
            )
            .all(region);
        const map = new Map<string, number>();
        for (const r of rows) {
            map.set(`${r.tier}:${r.division}`, r.cnt);
        }
        return map;
    }

    getAcceptedSeedCountsByTier(region: RiotRegion): Map<string, number> {
        const rows = this.db
            .query<{ seed_tier: string; cnt: number }, [string]>(
                `SELECT seed_tier, COUNT(*) AS cnt
                 FROM matches
                 WHERE region = ?1
                 GROUP BY seed_tier`,
            )
            .all(region);
        const map = new Map<string, number>();
        for (const r of rows) {
            map.set(r.seed_tier, r.cnt);
        }
        return map;
    }

    updateSeedStatus(
        puuid: string,
        status: SeedStatus,
        acceptedMatches: number,
        lastFetchedAt: number,
    ) {
        this.db
            .query(
                `UPDATE seeds
                 SET status = ?2,
                     accepted_matches = ?3,
                     last_fetched_at = ?4
                 WHERE puuid = ?1`,
            )
            .run(puuid, status, acceptedMatches, lastFetchedAt);
    }

    filterUnseenMatchIds(matchIds: readonly string[]): string[] {
        if (matchIds.length === 0) return [];
        const unique = Array.from(new Set(matchIds));
        const seen = new Set<string>();

        const chunkSize = 400;
        for (let i = 0; i < unique.length; i += chunkSize) {
            const chunk = unique.slice(i, i + chunkSize);
            const placeholders = chunk.map((_, idx) => `?${idx + 1}`).join(",");
            const rows = this.db
                .query<{ match_id: string }, string[]>(
                    `SELECT match_id FROM seen_matches WHERE match_id IN (${placeholders})`,
                )
                .all(...chunk);
            for (const row of rows) {
                seen.add(row.match_id);
            }
        }

        return unique.filter((id) => !seen.has(id));
    }

    recordMatchOutcomeBatch(items: {
        accepted: ReadonlyArray<{
            match: StoredMatch;
            seedPuuid?: string;
            fetchedAt: number;
        }>;
        rejected: ReadonlyArray<{
            matchId: string;
            region: RiotRegion;
            rejectReason: string;
            fetchedAt: number;
        }>;
        seedUpdate?: {
            puuid: string;
            status: SeedStatus;
            acceptedMatches: number;
            lastFetchedAt: number;
        };
        oneHopSeeds?: ReadonlyArray<SeedInput>;
    }) {
        const insertSeen = this.db.query(
            `INSERT OR IGNORE INTO seen_matches (match_id, region, status, reject_reason, fetched_at)
             VALUES (?1, ?2, ?3, ?4, ?5)`,
        );
        const insertMatch = this.db.query(
            `INSERT OR IGNORE INTO matches (
                match_id, region, seed_tier, seed_depth, game_version, game_start_ts, game_duration,
                blue_win,
                blue_top, blue_jg, blue_mid, blue_bot, blue_sup,
                red_top, red_jg, red_mid, red_bot, red_sup,
                blue_team_json, red_team_json
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7,
                ?8,
                ?9, ?10, ?11, ?12, ?13,
                ?14, ?15, ?16, ?17, ?18,
                ?19, ?20
            )`,
        );
        const insertSeed = this.db.query(
            `INSERT OR IGNORE INTO seeds (puuid, region, tier, division, depth, status, accepted_matches)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pending', 0)`,
        );

        const tx = this.db.transaction(() => {
            for (const item of items.accepted) {
                const m = item.match;
                insertSeen.run(m.matchId, m.region, "accepted", null, item.fetchedAt);
                insertMatch.run(
                    m.matchId,
                    m.region,
                    m.seedTier,
                    m.seedDepth ?? 0,
                    m.gameVersion,
                    m.gameStartTs,
                    m.gameDuration,
                    m.blueWin,
                    m.blueLineup[Role.Top],
                    m.blueLineup[Role.Jungle],
                    m.blueLineup[Role.Middle],
                    m.blueLineup[Role.Bottom],
                    m.blueLineup[Role.Support],
                    m.redLineup[Role.Top],
                    m.redLineup[Role.Jungle],
                    m.redLineup[Role.Middle],
                    m.redLineup[Role.Bottom],
                    m.redLineup[Role.Support],
                    m.blueTeamJson,
                    m.redTeamJson,
                );
            }

            for (const r of items.rejected) {
                insertSeen.run(
                    r.matchId,
                    r.region,
                    "rejected",
                    r.rejectReason,
                    r.fetchedAt,
                );
            }

            if (items.seedUpdate) {
                this.updateSeedStatus(
                    items.seedUpdate.puuid,
                    items.seedUpdate.status,
                    items.seedUpdate.acceptedMatches,
                    items.seedUpdate.lastFetchedAt,
                );
            }

            if (items.oneHopSeeds) {
                for (const s of items.oneHopSeeds) {
                    insertSeed.run(
                        s.puuid,
                        s.region,
                        s.tier,
                        s.division,
                        s.depth ?? 1,
                    );
                }
            }

            this.touchUpdatedAt(Date.now());
        });

        tx();
    }

    getAcceptedMatchCount(): number {
        const row = this.db
            .query<{ cnt: number }, []>("SELECT COUNT(*) AS cnt FROM matches")
            .get();
        return row?.cnt ?? 0;
    }

    getAcceptedMatchCountByRegion(): Record<string, number> {
        const rows = this.db
            .query<{ region: string; cnt: number }, []>(
                "SELECT region, COUNT(*) AS cnt FROM matches GROUP BY region",
            )
            .all();
        const out: Record<string, number> = {};
        for (const r of rows) {
            out[r.region] = r.cnt;
        }
        return out;
    }

    getAcceptedMatchCountByDepth(): Record<number, number> {
        const rows = this.db
            .query<{ seed_depth: number; cnt: number }, []>(
                "SELECT seed_depth, COUNT(*) AS cnt FROM matches GROUP BY seed_depth",
            )
            .all();
        const out: Record<number, number> = {};
        for (const r of rows) {
            out[r.seed_depth] = r.cnt;
        }
        return out;
    }

    getMatchDepthByRegion(): RegionDepthCount[] {
        return this.db
            .query<RegionDepthCount, []>(
                `SELECT region, seed_depth AS seedDepth, COUNT(*) AS count
                 FROM matches
                 GROUP BY region, seed_depth
                 ORDER BY region, seed_depth`,
            )
            .all();
    }

    getEmeraldIvOneHopSeedCount(): number {
        const row = this.db
            .query<{ cnt: number }, []>(
                `SELECT COUNT(*) AS cnt
                 FROM seeds
                 WHERE depth = 1 AND tier = 'EMERALD' AND division = 'IV'`,
            )
            .get();
        return row?.cnt ?? 0;
    }

    getSeedUsageStatsByDepth(): DepthUsageStats[] {
        const rows = this.db
            .query<
                {
                    depth: number;
                    total_seeds: number;
                    active_seeds: number;
                    max_acc: number | null;
                    sum_acc: number | null;
                },
                []
            >(
                `SELECT
                    depth,
                    COUNT(*) AS total_seeds,
                    SUM(CASE WHEN accepted_matches > 0 THEN 1 ELSE 0 END) AS active_seeds,
                    MAX(accepted_matches) AS max_acc,
                    SUM(accepted_matches) AS sum_acc
                 FROM seeds
                 GROUP BY depth
                 ORDER BY depth ASC`,
            )
            .all();

        return rows.map((row) => {
            const activeSeeds = row.active_seeds ?? 0;
            const totalSeedAcceptedSum = row.sum_acc ?? 0;
            return {
                depth: row.depth,
                totalSeeds: row.total_seeds,
                activeSeeds,
                avgMatchesPerActiveSeed:
                    activeSeeds > 0 ? totalSeedAcceptedSum / activeSeeds : 0,
                maxMatchesPerSeed: row.max_acc ?? 0,
                totalSeedAcceptedSum,
            };
        });
    }

    getSeenMatchCounts(): { accepted: number; rejected: number } {
        const rows = this.db
            .query<{ status: string; cnt: number }, []>(
                "SELECT status, COUNT(*) AS cnt FROM seen_matches GROUP BY status",
            )
            .all();
        let accepted = 0;
        let rejected = 0;
        for (const r of rows) {
            if (r.status === "accepted") accepted = r.cnt;
            else if (r.status === "rejected") rejected = r.cnt;
        }
        return { accepted, rejected };
    }

    getTopRejectReasons(limit = 10): RejectReasonCount[] {
        return this.db
            .query<RejectReasonCount, [number]>(
                `SELECT COALESCE(reject_reason, 'unknown') AS rejectReason, COUNT(*) AS count
                 FROM seen_matches
                 WHERE status = 'rejected'
                 GROUP BY reject_reason
                 ORDER BY count DESC
                 LIMIT ?1`,
            )
            .all(limit);
    }

    getRegionTierBreakdown(): RegionTierCount[] {
        return this.db
            .query<RegionTierCount, []>(
                `SELECT
                    region,
                    seed_tier AS seedTier,
                    COUNT(*) AS count,
                    SUM(blue_win) AS blueWins
                 FROM matches
                 GROUP BY region, seed_tier
                 ORDER BY region, seed_tier`,
            )
            .all();
    }

    getDistinctGameVersions(): GameVersionStats[] {
        return this.db
            .query<GameVersionStats, []>(
                `SELECT
                    game_version AS gameVersion,
                    COUNT(*) AS count,
                    MIN(game_start_ts) AS minTs,
                    MAX(game_start_ts) AS maxTs
                 FROM matches
                 GROUP BY game_version
                 ORDER BY minTs ASC, count DESC`,
            )
            .all();
    }

    getSeedUsageStats(): {
        totalSeeds: number;
        seedsWithAcceptedMatches: number;
        avgMatchesPerActiveSeed: number;
        maxMatchesPerSeed: number;
        totalSeedAcceptedSum: number;
    } {
        const row = this.db
            .query<
                {
                    total_seeds: number;
                    active_seeds: number;
                    max_acc: number | null;
                    sum_acc: number | null;
                },
                []
            >(
                `SELECT
                    COUNT(*) AS total_seeds,
                    SUM(CASE WHEN accepted_matches > 0 THEN 1 ELSE 0 END) AS active_seeds,
                    MAX(accepted_matches) AS max_acc,
                    SUM(accepted_matches) AS sum_acc
                 FROM seeds`,
            )
            .get();

        const totalSeeds = row?.total_seeds ?? 0;
        const seedsWithAcceptedMatches = row?.active_seeds ?? 0;
        const totalSeedAcceptedSum = row?.sum_acc ?? 0;
        const maxMatchesPerSeed = row?.max_acc ?? 0;
        const avgMatchesPerActiveSeed =
            seedsWithAcceptedMatches > 0
                ? totalSeedAcceptedSum / seedsWithAcceptedMatches
                : 0;

        return {
            totalSeeds,
            seedsWithAcceptedMatches,
            avgMatchesPerActiveSeed,
            maxMatchesPerSeed,
            totalSeedAcceptedSum,
        };
    }

    loadAllMatches(gameVersionPrefix?: string): StoredMatch[] {
        type MatchRow = {
            match_id: string;
            region: RiotRegion;
            seed_tier: LeagueTier;
            seed_depth: number;
            game_version: string;
            game_start_ts: number;
            game_duration: number;
            blue_win: 0 | 1;
            blue_top: string;
            blue_jg: string;
            blue_mid: string;
            blue_bot: string;
            blue_sup: string;
            red_top: string;
            red_jg: string;
            red_mid: string;
            red_bot: string;
            red_sup: string;
            blue_team_json: string;
            red_team_json: string;
        };

        const rows = gameVersionPrefix
            ? this.db
                  .query<MatchRow, [string]>(
                      `SELECT * FROM matches WHERE game_version LIKE ?1 ORDER BY game_start_ts ASC, match_id ASC`,
                  )
                  .all(`${gameVersionPrefix}%`)
            : this.db
                  .query<MatchRow, []>(
                      `SELECT * FROM matches ORDER BY game_start_ts ASC, match_id ASC`,
                  )
                  .all();

        return rows.map((r) => ({
            matchId: r.match_id,
            region: r.region,
            seedTier: r.seed_tier,
            seedDepth: r.seed_depth,
            gameVersion: r.game_version,
            gameStartTs: r.game_start_ts,
            gameDuration: r.game_duration,
            blueWin: r.blue_win,
            blueLineup: {
                [Role.Top]: r.blue_top,
                [Role.Jungle]: r.blue_jg,
                [Role.Middle]: r.blue_mid,
                [Role.Bottom]: r.blue_bot,
                [Role.Support]: r.blue_sup,
            },
            redLineup: {
                [Role.Top]: r.red_top,
                [Role.Jungle]: r.red_jg,
                [Role.Middle]: r.red_mid,
                [Role.Bottom]: r.red_bot,
                [Role.Support]: r.red_sup,
            },
            blueTeamJson: r.blue_team_json,
            redTeamJson: r.red_team_json,
        }));
    }

    flushWal() {
        this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    }

    close() {
        try {
            this.flushWal();
        } catch {
            // Ignore checkpoint errors if already closing
        }
        this.db.close();
    }
}
