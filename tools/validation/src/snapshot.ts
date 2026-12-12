import { existsSync, mkdirSync } from "node:fs";
import {
    fetchDatasetWithFallback,
    getRoleTotals,
    validateDatasetPayload,
    type Dataset,
    type RoleTotals,
} from "./core-bridge";
import { extractMajorMinor, getRunPaths } from "./config";

export type SnapshotManifest = {
    runId: string;
    snapshotTimestampMs: number;
    snapshotIso: string;
    patchVersion: string;
    patchMajorMinor: string;
    currentPatchDate: string;
    thirtyDaysDate: string;
    championCount: number;
    roleTotalsCurrent: RoleTotals;
    roleTotals30d: RoleTotals;
    sha256CurrentPatch: string;
    sha256ThirtyDays: string;
};

export type LoadedSnapshot = {
    manifest: SnapshotManifest;
    currentPatch: Dataset;
    thirtyDays: Dataset;
};

export type CreateSnapshotOptions = {
    runId: string;
    dataRoot?: string;
    localCurrentPath?: string;
    local30dPath?: string;
    primaryBaseUrl?: string;
    fallbackBaseUrl?: string;
    force?: boolean;
    minChampions?: number;
    fetchImpl?: typeof fetch;
    nowMs?: () => number;
};

export function sha256Hex(data: string | Uint8Array): string {
    const hasher = new Bun.CryptoHasher("sha256");
    hasher.update(data);
    return hasher.digest("hex");
}

async function readAndValidateLocalDataset(
    filePath: string,
    label: string,
    minChampions: number,
): Promise<Dataset> {
    const file = Bun.file(filePath);
    if (!(await file.exists())) {
        throw new Error(`Local ${label} dataset file not found: ${filePath}`);
    }
    const parsed: unknown = await file.json();
    if (!validateDatasetPayload(parsed, minChampions)) {
        throw new Error(
            `Local ${label} dataset failed schema/minimum-champion validation (minChampions=${minChampions}): ${filePath}`,
        );
    }
    return parsed;
}

export async function createSnapshot(
    options: CreateSnapshotOptions,
): Promise<LoadedSnapshot> {
    const paths = getRunPaths(options.runId, options.dataRoot);
    const minChampions = options.minChampions ?? 120;

    if (existsSync(paths.manifestPath) && !options.force) {
        throw new Error(
            `Snapshot already exists for run "${paths.runId}" at ${paths.snapshotDir}. Pass --force to overwrite.`,
        );
    }

    const currentPatch = options.localCurrentPath
        ? await readAndValidateLocalDataset(
              options.localCurrentPath,
              "current-patch",
              minChampions,
          )
        : await fetchDatasetWithFallback("current-patch", {
              primaryBaseUrl: options.primaryBaseUrl,
              fallbackBaseUrl: options.fallbackBaseUrl,
              fetchImpl: options.fetchImpl,
          });

    const thirtyDays = options.local30dPath
        ? await readAndValidateLocalDataset(
              options.local30dPath,
              "30-days",
              minChampions,
          )
        : await fetchDatasetWithFallback("30-days", {
              primaryBaseUrl: options.primaryBaseUrl,
              fallbackBaseUrl: options.fallbackBaseUrl,
              fetchImpl: options.fetchImpl,
          });

    if (!validateDatasetPayload(currentPatch, minChampions)) {
        throw new Error(
            `current-patch.json failed validation (minChampions=${minChampions}).`,
        );
    }
    if (!validateDatasetPayload(thirtyDays, minChampions)) {
        throw new Error(
            `30-days.json failed validation (minChampions=${minChampions}).`,
        );
    }

    // Freeze timestamp strictly AFTER both datasets finished downloading & validating
    const nowFn = options.nowMs ?? (() => Date.now());
    const snapshotTimestampMs = Math.trunc(nowFn());
    const snapshotIso = new Date(snapshotTimestampMs).toISOString();

    const patchVersion = currentPatch.version.trim();
    const patchMajorMinor = extractMajorMinor(patchVersion);
    if (!patchMajorMinor) {
        throw new Error(
            `Could not extract major.minor patch version from current-patch.version="${patchVersion}"`,
        );
    }

    mkdirSync(paths.snapshotDir, { recursive: true });

    const currentPatchJson = JSON.stringify(currentPatch);
    const thirtyDaysJson = JSON.stringify(thirtyDays);

    const sha256CurrentPatch = sha256Hex(currentPatchJson);
    const sha256ThirtyDays = sha256Hex(thirtyDaysJson);

    const manifest: SnapshotManifest = {
        runId: paths.runId,
        snapshotTimestampMs,
        snapshotIso,
        patchVersion,
        patchMajorMinor,
        currentPatchDate: currentPatch.date,
        thirtyDaysDate: thirtyDays.date,
        championCount: Object.keys(currentPatch.championData).length,
        roleTotalsCurrent: getRoleTotals(currentPatch),
        roleTotals30d: getRoleTotals(thirtyDays),
        sha256CurrentPatch,
        sha256ThirtyDays,
    };

    await Promise.all([
        Bun.write(paths.currentPatchPath, currentPatchJson),
        Bun.write(paths.thirtyDaysPath, thirtyDaysJson),
        Bun.write(paths.manifestPath, JSON.stringify(manifest, null, 2)),
    ]);

    return {
        manifest,
        currentPatch,
        thirtyDays,
    };
}

export async function loadVerifiedSnapshot(
    runId: string,
    dataRoot?: string,
): Promise<LoadedSnapshot> {
    const paths = getRunPaths(runId, dataRoot);
    const manifestFile = Bun.file(paths.manifestPath);
    if (!(await manifestFile.exists())) {
        throw new Error(
            `Snapshot manifest not found for run "${paths.runId}" at ${paths.manifestPath}. Run "snapshot --run ${paths.runId}" first.`,
        );
    }

    const manifest = (await manifestFile.json()) as SnapshotManifest;
    if (
        !manifest ||
        typeof manifest.snapshotTimestampMs !== "number" ||
        typeof manifest.patchMajorMinor !== "string" ||
        typeof manifest.sha256CurrentPatch !== "string" ||
        typeof manifest.sha256ThirtyDays !== "string"
    ) {
        throw new Error(`Invalid snapshot manifest schema at ${paths.manifestPath}`);
    }

    const currentFile = Bun.file(paths.currentPatchPath);
    const thirtyDaysFile = Bun.file(paths.thirtyDaysPath);
    if (!(await currentFile.exists()) || !(await thirtyDaysFile.exists())) {
        throw new Error(
            `Snapshot dataset files missing in ${paths.snapshotDir}.`,
        );
    }

    const [currentBytes, thirtyDaysBytes] = await Promise.all([
        currentFile.bytes(),
        thirtyDaysFile.bytes(),
    ]);

    const actualCurrentHash = sha256Hex(currentBytes);
    if (actualCurrentHash !== manifest.sha256CurrentPatch) {
        throw new Error(
            `Snapshot integrity check failed for current-patch.json: expected ${manifest.sha256CurrentPatch}, got ${actualCurrentHash}`,
        );
    }

    const actualThirtyDaysHash = sha256Hex(thirtyDaysBytes);
    if (actualThirtyDaysHash !== manifest.sha256ThirtyDays) {
        throw new Error(
            `Snapshot integrity check failed for 30-days.json: expected ${manifest.sha256ThirtyDays}, got ${actualThirtyDaysHash}`,
        );
    }

    const currentPatch = JSON.parse(
        new TextDecoder().decode(currentBytes),
    ) as Dataset;
    const thirtyDays = JSON.parse(
        new TextDecoder().decode(thirtyDaysBytes),
    ) as Dataset;

    return {
        manifest,
        currentPatch,
        thirtyDays,
    };
}
