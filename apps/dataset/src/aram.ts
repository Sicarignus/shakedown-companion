import type { RoleBuildSnapshot } from "@shakedown/core/src/builds/types";
import type { ChampionDamageProfile } from "@shakedown/core/src/models/dataset/ChampionDamageProfile";
import {
    ARAM_BUILD_EXTRACTION_OPTIONS,
    extractRoleBuildSnapshot,
    mergeBuildEntrySnapshots,
} from "./item-builds";
import {
    getLolalyticsQwikAramChampion,
    type QwikLolalyticsData,
} from "./lolalytics/qwik";
import type {
    RiotChampion,
    RiotItem,
    RiotRunePath,
    RiotSummonerSpell,
} from "./riot";
import { MIN_VALID_CHAMPIONS, storeJsonArtifact } from "./storage/storage";

export type AramChampionStats = {
    id: string;
    key: string;
    name: string;
    i18n?: Record<string, { name?: string }>;
    games: number;
    wins: number;
    winrate: number;
    pickrate: number;
    tier?: string;
    damageProfile: ChampionDamageProfile;
};

export type AramDataset = {
    version: string;
    date: string;
    mode: "aram";
    avgWinrate?: number;
    championData: Record<string, AramChampionStats>;
};

export type AramChampionBuildData = {
    currentPatch?: RoleBuildSnapshot;
    thirtyDays?: RoleBuildSnapshot;
};

export type AramItemBuildsDataset = {
    updatedAt: string;
    ddragonVersion: string;
    mode: "aram";
    builds: Record<string, AramChampionBuildData>;
};

const DEFAULT_BATCH_SIZE = 10;

function clamp01(value: number) {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
}

function round4(value: number) {
    return Math.round(value * 10_000) / 10_000;
}

/**
 * Keeps the raw Lolalytics damage profile scale used by SR ChampionDamageProfile.
 */
export function normalizeDamageProfile(
    raw: Partial<ChampionDamageProfile> | undefined,
): ChampionDamageProfile {
    const toSafe = (val: unknown) => {
        const num = Number(val);
        return Number.isFinite(num) && num >= 0 ? num : 0;
    };
    return {
        physical: toSafe(raw?.physical),
        magic: toSafe(raw?.magic),
        true: toSafe(raw?.true),
    };
}

export function extractAramChampionFromQwik(
    champion: RiotChampion,
    qwik: QwikLolalyticsData | undefined,
    {
        items,
        runes,
        summonerSpells,
    }: {
        items: Record<string, RiotItem>;
        runes: readonly RiotRunePath[];
        summonerSpells: Record<string, RiotSummonerSpell>;
    },
): {
    stats: AramChampionStats;
    buildSnapshot?: RoleBuildSnapshot;
} | undefined {
    if (!qwik?.header) return undefined;

    const games = Math.max(0, Math.round(Number(qwik.header.n ?? 0)));
    if (games <= 0) return undefined;

    const rawWrPct = Number(qwik.header.wr ?? 0);
    const safeWrPct = Number.isFinite(rawWrPct)
        ? Math.min(100, Math.max(0, rawWrPct))
        : 50;
    const rawPrPct = Number(qwik.header.pr ?? 0);
    const winrate = round4(clamp01(safeWrPct / 100));
    const wins = Math.round((games * safeWrPct) / 100);
    const pickrate = round4(
        clamp01(Number.isFinite(rawPrPct) ? rawPrPct / 100 : 0),
    );
    const tier =
        typeof qwik.header.tier === "string" && qwik.header.tier.trim() !== ""
            ? qwik.header.tier.trim()
            : undefined;

    const stats: AramChampionStats = {
        id: champion.id,
        key: champion.key,
        name: champion.name,
        ...(champion.i18n ? { i18n: champion.i18n } : {}),
        games,
        wins,
        winrate,
        pickrate,
        ...(tier ? { tier } : {}),
        damageProfile: normalizeDamageProfile(qwik.header.damage),
    };

    const buildSnapshot = extractRoleBuildSnapshot(
        qwik,
        items,
        runes,
        summonerSpells,
        undefined,
        ARAM_BUILD_EXTRACTION_OPTIONS,
    );

    return {
        stats,
        buildSnapshot,
    };
}

export async function getAramDataset({
    version,
    champions,
    runes,
    items,
    summonerSpells,
    batchSize = DEFAULT_BATCH_SIZE,
    fetcher = getLolalyticsQwikAramChampion,
}: {
    version: string;
    champions: readonly RiotChampion[];
    runes: readonly RiotRunePath[];
    items: Record<string, RiotItem>;
    summonerSpells: Record<string, RiotSummonerSpell>;
    batchSize?: number;
    fetcher?: (
        patch: string,
        championId: string,
    ) => Promise<QwikLolalyticsData | undefined>;
}) {
    console.log("Getting ARAM dataset for version", version);
    const championData: Record<string, AramChampionStats> = {};
    const snapshots: Record<string, RoleBuildSnapshot> = {};

    let totalGames = 0;
    let totalWeightedWins = 0;

    for (let i = 0; i < champions.length; i += batchSize) {
        console.log(
            `Processing ARAM batch ${i / batchSize} of ${Math.ceil(
                champions.length / batchSize,
            )}`,
        );
        const batch = champions.slice(i, i + batchSize);
        const batchResults = await Promise.all(
            batch.map(async (champion) => {
                try {
                    const qwik = await fetcher(version, champion.id);
                    const extracted = extractAramChampionFromQwik(
                        champion,
                        qwik,
                        {
                            items,
                            runes,
                            summonerSpells,
                        },
                    );
                    return [champion, extracted] as const;
                } catch (err) {
                    console.warn(
                        `[aram] Skipping champion ${champion.name} (${champion.id}):`,
                        err instanceof Error ? err.message : String(err),
                    );
                    return [champion, undefined] as const;
                }
            }),
        );

        for (const [champion, result] of batchResults) {
            if (!result) {
                console.log(
                    `Skipping ARAM champion ${champion.name} (no ARAM data)`,
                );
                continue;
            }
            championData[result.stats.key] = result.stats;
            totalGames += result.stats.games;
            totalWeightedWins += result.stats.games * result.stats.winrate;
            if (result.buildSnapshot) {
                snapshots[result.stats.key] = result.buildSnapshot;
            }
        }
    }

    const dataset: AramDataset = {
        version,
        date: new Date().toISOString(),
        mode: "aram",
        ...(totalGames > 0
            ? { avgWinrate: round4(totalWeightedWins / totalGames) }
            : {}),
        championData,
    };

    return {
        dataset,
        snapshots,
    };
}

export function buildAramItemBuildsDataset({
    ddragonVersion,
    currentSnapshots,
    thirtyDaySnapshots,
    updatedAt = new Date().toISOString(),
}: {
    ddragonVersion: string;
    currentSnapshots: Record<string, RoleBuildSnapshot | undefined>;
    thirtyDaySnapshots: Record<string, RoleBuildSnapshot | undefined>;
    updatedAt?: string;
}): AramItemBuildsDataset {
    const builds: Record<string, AramChampionBuildData> = {};
    const allChampionIds = new Set([
        ...Object.keys(thirtyDaySnapshots),
        ...Object.keys(currentSnapshots),
    ]);

    for (const champId of allChampionIds) {
        const merged = mergeBuildEntrySnapshots(
            currentSnapshots[champId],
            thirtyDaySnapshots[champId],
        );
        if (merged) {
            builds[champId] = merged;
        }
    }

    return {
        updatedAt,
        ddragonVersion,
        mode: "aram",
        builds,
    };
}

export function assertValidAramDatasetForPublish(
    dataset: AramDataset,
    name: string,
    minChampions = MIN_VALID_CHAMPIONS,
) {
    const champValues = Object.values(dataset.championData ?? {});
    if (
        typeof dataset.version !== "string" ||
        dataset.version.trim() === "" ||
        Number.isNaN(Date.parse(dataset.date)) ||
        dataset.mode !== "aram" ||
        champValues.length < minChampions ||
        !champValues.some((c) => c.games > 0)
    ) {
        throw new Error(
            `ARAM dataset sanity check failed for "${name}": version="${dataset.version ?? ""}", date="${dataset.date ?? ""}", champions=${champValues.length} (expected >= ${minChampions})`,
        );
    }
}

export function assertValidAramItemBuildsDataset(
    data: AramItemBuildsDataset,
    minChampions = MIN_VALID_CHAMPIONS,
) {
    const champCount = Object.keys(data.builds ?? {}).length;
    if (
        !data.ddragonVersion ||
        data.mode !== "aram" ||
        champCount < minChampions
    ) {
        throw new Error(
            `aram-item-builds sanity check failed: version="${data.ddragonVersion}", champions=${champCount} (expected >= ${minChampions})`,
        );
    }
}

export async function storeAramDataset(
    dataset: AramDataset,
    {
        filename,
        outputDir,
        minChampions = MIN_VALID_CHAMPIONS,
    }: {
        filename: "aram-dataset.json" | "aram-dataset-30-days.json";
        outputDir?: string;
        minChampions?: number;
    },
) {
    assertValidAramDatasetForPublish(dataset, filename, minChampions);
    return storeJsonArtifact({
        filename,
        serializedBody: JSON.stringify(dataset),
        outputDir,
        label: filename.replace(".json", ""),
    });
}

export async function storeAramItemBuilds(
    data: AramItemBuildsDataset,
    {
        outputDir,
        minChampions = MIN_VALID_CHAMPIONS,
    }: {
        outputDir?: string;
        minChampions?: number;
    },
) {
    assertValidAramItemBuildsDataset(data, minChampions);
    return storeJsonArtifact({
        filename: "aram-item-builds.json",
        serializedBody: JSON.stringify(data),
        outputDir,
        label: "aram-item-builds",
    });
}
