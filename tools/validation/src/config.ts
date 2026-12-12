import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

export const VALIDATION_ROOT = resolve(import.meta.dir, "..");

export const DEFAULT_DATA_DIR = resolve(VALIDATION_ROOT, "data");
export const DEFAULT_REPORTS_DIR = resolve(VALIDATION_ROOT, "reports");

export type RiotRegion =
    | "euw1"
    | "eun1"
    | "tr1"
    | "ru"
    | "me1"
    | "kr"
    | "jp1"
    | "na1"
    | "br1"
    | "la1"
    | "la2"
    | "oc1"
    | "sg2"
    | "tw2"
    | "vn2";

export type RiotCluster = "europe" | "asia" | "americas" | "sea";

export const REGION_TO_CLUSTER: Record<RiotRegion, RiotCluster> = {
    euw1: "europe",
    eun1: "europe",
    tr1: "europe",
    ru: "europe",
    me1: "europe",
    kr: "asia",
    jp1: "asia",
    na1: "americas",
    br1: "americas",
    la1: "americas",
    la2: "americas",
    oc1: "sea",
    sg2: "sea",
    tw2: "sea",
    vn2: "sea",
};

export const DEFAULT_REGIONS: readonly RiotRegion[] = ["euw1", "kr", "na1"];

export type LeagueTier =
    | "EMERALD"
    | "DIAMOND"
    | "MASTER"
    | "GRANDMASTER"
    | "CHALLENGER";

export type LeagueDivision = "IV" | "III" | "II" | "I";

export type SeedBucketSpec = {
    tier: LeagueTier;
    division: LeagueDivision;
    weight: number;
    isApex: boolean;
};

/**
 * Stratified Emerald+ tier/division sampling distribution:
 * - EMERALD (IV-I): 65%
 * - DIAMOND (IV-I): 27%
 * - APEX (MASTER / GRANDMASTER / CHALLENGER): 8%
 */
export const STRATIFIED_SEED_BUCKETS: readonly SeedBucketSpec[] = [
    { tier: "EMERALD", division: "IV", weight: 0.1625, isApex: false },
    { tier: "EMERALD", division: "III", weight: 0.1625, isApex: false },
    { tier: "EMERALD", division: "II", weight: 0.1625, isApex: false },
    { tier: "EMERALD", division: "I", weight: 0.1625, isApex: false },
    { tier: "DIAMOND", division: "IV", weight: 0.0675, isApex: false },
    { tier: "DIAMOND", division: "III", weight: 0.0675, isApex: false },
    { tier: "DIAMOND", division: "II", weight: 0.0675, isApex: false },
    { tier: "DIAMOND", division: "I", weight: 0.0675, isApex: false },
    { tier: "MASTER", division: "I", weight: 0.055, isApex: true },
    { tier: "GRANDMASTER", division: "I", weight: 0.015, isApex: true },
    { tier: "CHALLENGER", division: "I", weight: 0.01, isApex: true },
];

export const RANKED_SOLO_QUEUE_ID = 420;
export const RANKED_SOLO_QUEUE_NAME = "RANKED_SOLO_5x5";
export const MIN_MATCH_DURATION_SECONDS = 600;
export const DEFAULT_TARGET_MATCHES = 50_000;
export const DEFAULT_MAX_PER_SEED = 4;
export const DEFAULT_MAX_PER_HOP_SEED = 2;
export const DEFAULT_BOOTSTRAP_SAMPLES = 2000;
export const DEFAULT_SPLIT_SEED = 20261212;
export const DEFAULT_BOOTSTRAP_SEED = 133742;

export function getPlatformHost(region: RiotRegion) {
    return `${region}.api.riotgames.com`;
}

export function getClusterHost(cluster: RiotCluster) {
    return `${cluster}.api.riotgames.com`;
}

export function parseRegion(raw: string): RiotRegion {
    const normalized = raw.trim().toLowerCase() as RiotRegion;
    if (!(normalized in REGION_TO_CLUSTER)) {
        throw new Error(
            `Unsupported Riot region "${raw}". Supported: ${Object.keys(REGION_TO_CLUSTER).join(", ")}`,
        );
    }
    return normalized;
}

export function parseRegionsCsv(raw: string | undefined): RiotRegion[] {
    if (!raw || raw.trim() === "") {
        return [...DEFAULT_REGIONS];
    }
    const seen = new Set<RiotRegion>();
    const out: RiotRegion[] = [];
    for (const part of raw.split(",")) {
        if (!part.trim()) continue;
        const r = parseRegion(part);
        if (!seen.has(r)) {
            seen.add(r);
            out.push(r);
        }
    }
    if (out.length === 0) {
        throw new Error("At least one valid region must be specified.");
    }
    return out;
}

export function extractMajorMinor(version: string | undefined | null): string | null {
    if (typeof version !== "string") return null;
    const trimmed = version.trim();
    if (!trimmed) return null;
    const parts = trimmed.split(".");
    if (parts.length < 2) return null;
    const major = parts[0]?.trim();
    const minor = parts[1]?.trim();
    if (!major || !minor || !/^\d+$/.test(major) || !/^\d+$/.test(minor)) {
        return null;
    }
    return `${major}.${minor}`;
}

export function resolveValidationPath(
    maybeRelative: string | undefined,
    fallback: string,
): string {
    if (!maybeRelative || maybeRelative.trim() === "") {
        return fallback;
    }
    return isAbsolute(maybeRelative)
        ? maybeRelative
        : resolve(VALIDATION_ROOT, maybeRelative);
}

export function getRunPaths(runId: string, dataRootOverride?: string, reportsRootOverride?: string) {
    const cleanRunId = runId.trim();
    if (!cleanRunId || !/^[a-zA-Z0-9._-]+$/.test(cleanRunId)) {
        throw new Error(
            `Invalid --run id "${runId}". Use only [a-zA-Z0-9._-].`,
        );
    }

    const dataRoot = resolveValidationPath(
        dataRootOverride ?? process.env.VALIDATION_DATA_DIR,
        DEFAULT_DATA_DIR,
    );
    const reportsRoot = resolveValidationPath(
        reportsRootOverride ?? process.env.VALIDATION_REPORTS_DIR,
        DEFAULT_REPORTS_DIR,
    );
    const runDataDir = resolve(dataRoot, cleanRunId);
    const snapshotDir = resolve(runDataDir, "snapshot");
    const dbPath = resolve(runDataDir, "matches.sqlite");
    const reportsDir = resolve(reportsRoot, cleanRunId);

    return {
        runId: cleanRunId,
        dataRoot,
        reportsRoot,
        runDataDir,
        snapshotDir,
        currentPatchPath: resolve(snapshotDir, "current-patch.json"),
        thirtyDaysPath: resolve(snapshotDir, "30-days.json"),
        manifestPath: resolve(snapshotDir, "manifest.json"),
        dbPath,
        reportsDir,
    };
}

let envLoaded = false;

export function loadLocalEnv(envPath = resolve(VALIDATION_ROOT, ".env")) {
    if (envLoaded) return;
    envLoaded = true;

    if (!existsSync(envPath)) return;
    const text = readFileSync(envPath, "utf8");
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eqIdx = line.indexOf("=");
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
            (val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith("'") && val.endsWith("'"))
        ) {
            val = val.slice(1, -1);
        }
        if (key && process.env[key] === undefined) {
            process.env[key] = val;
        }
    }
}

export function requireRiotApiKey(): string {
    loadLocalEnv();
    const key = process.env.RIOT_API_KEY?.trim();
    if (!key) {
        throw new Error(
            "RIOT_API_KEY is not set. Create tools/validation/.env (see .env.example) or export RIOT_API_KEY in your environment.",
        );
    }
    if (key.startsWith("RGAPI-00000000")) {
        throw new Error(
            "RIOT_API_KEY is still set to the placeholder value from .env.example. Set a valid Riot API key in tools/validation/.env.",
        );
    }
    return key;
}

export function redactSecrets(input: string, explicitSecret?: string): string {
    let out = input.replace(/RGAPI-[A-Za-z0-9-]+/g, "RGAPI-[REDACTED]");
    if (explicitSecret && explicitSecret.length > 0) {
        out = out.split(explicitSecret).join("[REDACTED]");
    }
    return out;
}
