import "dotenv/config";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { getChampionWithSkillOrdersFromLolalytics } from "./lolalytics";
import {
    DATASET_VERSION,
    deleteDatasetMatchupSynergyData,
    type Dataset,
    removeRankBias,
} from "@shakedown/core/src/models/dataset/Dataset";
import type { ItemData } from "@shakedown/core/src/models/dataset/ItemData";
import type {
    RuneData,
    RunePathData,
} from "@shakedown/core/src/models/dataset/RuneData";
import {
    MIN_VALID_CHAMPIONS,
    assertValidDatasetForPublish,
    storeDataset,
} from "./storage/storage";
import {
    buildAramItemBuildsDataset,
    getAramDataset,
    storeAramDataset,
    storeAramItemBuilds,
} from "./aram";
import {
    buildArenaItemBuildsDataset,
    buildArenaStaticData,
    fetchArenaStaticSources,
    getArenaDataset,
    storeArenaDataset,
    storeArenaItemBuilds,
    storeArenaStaticData,
} from "./arena";
import {
    getVersions,
    getChampions,
    getChampionsFull,
    getRunes,
    getItems,
    type RiotRunePath,
    type RiotItem,
    type RiotChampion,
    getSummonerSpells,
    type RiotSummonerSpell,
} from "./riot";
import type { RoleBuildSnapshot } from "@shakedown/core/src/builds/types";
import {
    type BasicSkillOrder,
    generateStaticGameData,
    mergeSkillOrders,
    storeStaticGameData,
} from "./static-game-data";
import {
    buildItemBuildsDataset,
    needsThirtyDayBuildSnapshot,
    storeItemBuilds,
} from "./item-builds";
import type { SummonerSpellData } from "@shakedown/core/src/models/dataset/SummonerSpellData";

const BATCH_SIZE = 10;

// TODO: Move to Riot API if exists?
const STAT_SHARD_DATA = {
    5001: {
        id: 5001,
        key: "HealthScaling",
        name: "Health Scaling",
        positions: [
            { slot: 1, index: 2 },
            { slot: 2, index: 2 },
        ],
    },
    5005: {
        id: 5005,
        key: "AttackSpeed",
        name: "Attack Speed",
        positions: [{ slot: 0, index: 1 }],
    },
    5007: {
        id: 5007,
        key: "CDRScaling",
        name: "Ability Haste",
        positions: [{ slot: 0, index: 2 }],
    },
    5008: {
        id: 5008,
        key: "AdaptiveForce",
        name: "Adaptive Force",
        positions: [
            { slot: 0, index: 0 },
            { slot: 1, index: 0 },
        ],
    },
    5010: {
        id: 5010,
        key: "MovementSpeed",
        name: "Move Speed",
        positions: [{ slot: 1, index: 1 }],
    },
    5011: {
        id: 5011,
        key: "Health",
        name: "Health",
        positions: [{ slot: 2, index: 0 }],
    },
    5013: {
        id: 5013,
        key: "TenacityAndSlowResist",
        name: "Tenacity and Slow Resist",
        positions: [{ slot: 2, index: 1 }],
    },
};

export function resolveOutputDir(
    args = process.argv.slice(2),
    env: Record<string, string | undefined> = process.env,
) {
    let rawDir: string | undefined;
    const flagIndex = args.indexOf("--out");
    if (flagIndex !== -1 && args[flagIndex + 1]) {
        rawDir = args[flagIndex + 1];
    } else {
        const eqArg = args.find((arg) => arg.startsWith("--out="));
        if (eqArg) {
            rawDir = eqArg.slice("--out=".length);
        } else {
            rawDir = env.OUTPUT_DIR?.trim() || undefined;
        }
    }

    if (!rawDir) return undefined;
    const baseCwd = env.INIT_CWD?.trim() || process.cwd();
    return resolve(baseCwd, rawDir);
}

export function parseCliOptions(args = process.argv.slice(2)) {
    const aramOnly = args.includes("--aram-only");
    const arenaOnly = args.includes("--arena-only");
    const dryRun = args.includes("--dry-run");

    const readFlagValue = (name: string) => {
        const idx = args.indexOf(name);
        if (idx !== -1 && args[idx + 1] && !args[idx + 1]!.startsWith("--")) {
            return args[idx + 1];
        }
        const eq = args.find((arg) => arg.startsWith(`${name}=`));
        return eq ? eq.slice(name.length + 1) : undefined;
    };

    const rawLimit = readFlagValue("--limit");
    const parsedLimit = rawLimit ? Number(rawLimit) : undefined;
    const limit =
        parsedLimit !== undefined &&
        Number.isInteger(parsedLimit) &&
        parsedLimit > 0
            ? parsedLimit
            : undefined;

    const rawChamps = readFlagValue("--champions");
    const champions = rawChamps
        ? rawChamps
              .split(",")
              .map((s) => s.trim().toLowerCase())
              .filter(Boolean)
        : undefined;

    return {
        aramOnly,
        arenaOnly,
        dryRun,
        limit,
        champions,
    };
}

export function filterChampionsForCli<T extends { id: string; key: string; name: string }>(
    allChampions: readonly T[],
    cli: ReturnType<typeof parseCliOptions>,
): T[] {
    let filtered = [...allChampions];
    if (cli.champions && cli.champions.length > 0) {
        const wanted = new Set(cli.champions);
        filtered = filtered.filter(
            (c) =>
                wanted.has(c.id.toLowerCase()) ||
                wanted.has(c.name.toLowerCase()) ||
                wanted.has(c.key.toLowerCase()),
        );
    }
    if (cli.limit !== undefined) {
        filtered = filtered.slice(0, cli.limit);
    }
    return filtered;
}

async function main() {
    const outputDir = resolveOutputDir();
    const cli = parseCliOptions();

    const runSr = !cli.aramOnly && !cli.arenaOnly;
    const runAram = !cli.arenaOnly;
    const runArena = !cli.aramOnly;

    const expectedFiles = [
        ...(runSr
            ? ["current-patch.json", "30-days.json", "item-builds.json"]
            : []),
        ...(runAram
            ? [
                  "aram-dataset.json",
                  "aram-dataset-30-days.json",
                  "aram-item-builds.json",
                  "static-game-data.json",
              ]
            : []),
        ...(runArena
            ? [
                  "arena-dataset.json",
                  "arena-dataset-30-days.json",
                  "arena-item-builds.json",
                  "arena-static-data.json",
              ]
            : []),
    ];

    if (outputDir) {
        console.log("Local output directory:", outputDir);
        console.log(
            "Target dataset files:",
            expectedFiles
                .map((file) => join(outputDir, `v${DATASET_VERSION}`, file))
                .join(", "),
        );
    }
    if (cli.dryRun) {
        return;
    }

    const currentVersion = (await getVersions())[0];
    console.log("Patch:", currentVersion);

    const [
        championsData,
        championsFull,
        runes,
        items,
        summonerSpells,
        championsDataCn,
    ] = await Promise.all([
        getChampions(currentVersion),
        getChampionsFull(currentVersion),
        getRunes(currentVersion),
        getItems(currentVersion),
        getSummonerSpells(currentVersion),
        getChampions(currentVersion, "zh_CN"),
    ]);

    const champions = championsData.map((c) => ({
        ...c,
        i18n: {
            zh_CN: {
                name: championsDataCn.find((c2) => c2.key === c.key)?.name,
            },
        },
    }));

    const targetChampions = filterChampionsForCli(champions, cli);
    if (targetChampions.length === 0) {
        throw new Error("No champions matched CLI filter");
    }

    const isFilteredRun =
        cli.limit !== undefined || (cli.champions?.length ?? 0) > 0;
    const minChampions = isFilteredRun
        ? Math.min(MIN_VALID_CHAMPIONS, targetChampions.length)
        : MIN_VALID_CHAMPIONS;

    let datasetCurrentPatch: Dataset | undefined;
    let dataset30days: Dataset | undefined;
    let itemBuilds: ReturnType<typeof buildItemBuildsDataset> | undefined;
    let mergedSkillOrders: Record<string, Partial<Record<string, BasicSkillOrder>>> = {};
    let thirtyDaySkillcapDeltas:
        | Record<string, Partial<Record<string, number>>>
        | undefined;

    if (runSr) {
        const {
            dataset: currDataset,
            skillOrders: currentSkillOrders,
            roleSnapshots: currentRoleSnapshots,
        } = await getDataset(
            currentVersion,
            targetChampions,
            runes,
            items,
            summonerSpells,
        );
        const {
            dataset: thirtyDataset,
            skillOrders: thirtyDaySkillOrders,
            roleSnapshots: thirtyDayRoleSnapshots,
            skillcapDeltas: extractedThirtyDaySkillcapDeltas,
        } = await getDataset(
            "30",
            targetChampions,
            runes,
            items,
            summonerSpells,
            (champKey, roleKey) =>
                needsThirtyDayBuildSnapshot(
                    currentRoleSnapshots[champKey]?.[roleKey],
                ),
        );

        deleteDatasetMatchupSynergyData(currDataset);

        assertValidDatasetForPublish(currDataset, "current-patch", minChampions);
        assertValidDatasetForPublish(thirtyDataset, "30-days", minChampions);

        itemBuilds = buildItemBuildsDataset({
            ddragonVersion: currentVersion,
            currentSnapshots: currentRoleSnapshots,
            thirtyDaySnapshots: thirtyDayRoleSnapshots,
        });

        mergedSkillOrders = mergeSkillOrders(
            currentSkillOrders,
            thirtyDaySkillOrders,
        );
        thirtyDaySkillcapDeltas =
            Object.keys(extractedThirtyDaySkillcapDeltas).length > 0
                ? extractedThirtyDaySkillcapDeltas
                : undefined;
        datasetCurrentPatch = currDataset;
        dataset30days = thirtyDataset;
    }

    if (runAram) {
        const aramCurrent = await getAramDataset({
            version: currentVersion,
            champions: targetChampions,
            runes,
            items,
            summonerSpells,
        });
        const aram30 = await getAramDataset({
            version: "30",
            champions: targetChampions,
            runes,
            items,
            summonerSpells,
        });
        const aramItemBuilds = buildAramItemBuildsDataset({
            ddragonVersion: currentVersion,
            currentSnapshots: aramCurrent.snapshots,
            thirtyDaySnapshots: aram30.snapshots,
        });

        // Generate static-game-data AFTER both SR and ARAM item builds so itemMeta covers Map 11 + Map 12 references
        const staticGameData = await generateStaticGameData({
            version: currentVersion,
            championsFull,
            items,
            skillOrders: mergedSkillOrders,
            skillcapDeltas: thirtyDaySkillcapDeltas,
            itemBuilds,
            aramItemBuilds,
            runes,
            summonerSpells,
        });

        if (datasetCurrentPatch && dataset30days && itemBuilds) {
            await storeDataset(datasetCurrentPatch, {
                name: "current-patch",
                outputDir,
                minChampions,
            });
            await storeDataset(dataset30days, {
                name: "30-days",
                outputDir,
                minChampions,
            });
            await storeItemBuilds(itemBuilds, { outputDir, minChampions });
        }

        await storeAramDataset(aramCurrent.dataset, {
            filename: "aram-dataset.json",
            outputDir,
            minChampions,
        });
        await storeAramDataset(aram30.dataset, {
            filename: "aram-dataset-30-days.json",
            outputDir,
            minChampions,
        });
        await storeAramItemBuilds(aramItemBuilds, { outputDir, minChampions });
        await storeStaticGameData(staticGameData, { outputDir });
    }

    if (runArena) {
        const arenaStaticSources = await fetchArenaStaticSources();
        const extraKnownItemIds = new Set<string>();
        for (const ci of arenaStaticSources.cdragonItems) {
            if (typeof ci.id === "number" && ci.id > 0) {
                extraKnownItemIds.add(String(Math.trunc(ci.id)));
            }
        }

        const arenaCurrent = await getArenaDataset({
            version: currentVersion,
            champions: targetChampions,
            items,
            extraKnownItemIds,
        });
        const arena30 = await getArenaDataset({
            version: "30",
            champions: targetChampions,
            items,
            extraKnownItemIds,
        });
        const arenaItemBuilds = buildArenaItemBuildsDataset({
            ddragonVersion: currentVersion,
            currentSnapshots: arenaCurrent.snapshots,
            thirtyDaySnapshots: arena30.snapshots,
        });
        const arenaStaticData = buildArenaStaticData({
            ddragonVersion: currentVersion,
            ddragonItems: items,
            cherryAugments: arenaStaticSources.cherryAugments,
            legacyArenaAugments: arenaStaticSources.legacyArenaAugments,
            stringtableEntries: arenaStaticSources.stringtableEntries,
            cdragonItems: arenaStaticSources.cdragonItems,
            arenaItemBuilds,
        });

        await storeArenaDataset(arenaCurrent.dataset, {
            filename: "arena-dataset.json",
            outputDir,
            minChampions,
        });
        await storeArenaDataset(arena30.dataset, {
            filename: "arena-dataset-30-days.json",
            outputDir,
            minChampions,
        });
        await storeArenaItemBuilds(arenaItemBuilds, {
            outputDir,
            minChampions,
        });
        await storeArenaStaticData(arenaStaticData, { outputDir });
    }

    if (outputDir) {
        for (const filename of expectedFiles) {
            const filePath = join(outputDir, `v${DATASET_VERSION}`, filename);
            if (!existsSync(filePath) || statSync(filePath).size === 0) {
                throw new Error(
                    `Missing or empty dataset output file: ${filePath}`,
                );
            }
        }
    }
}

function riotRunesToRuneData(runes: RiotRunePath[]) {
    const data = {
        runeData: Object.fromEntries(
            runes
                .map((path) => {
                    return path.slots.map((slot, slotIndex) =>
                        slot.runes.map(
                            (r, i) =>
                                [
                                    r.id,
                                    {
                                        id: r.id,
                                        key: r.key,
                                        name: r.name,
                                        pathId: path.id,
                                        icon: r.icon,
                                        slot: slotIndex,
                                        index: i,
                                    } satisfies RuneData,
                                ] as const,
                        ),
                    );
                })
                .flat()
                .flat(),
        ),
        runePathData: Object.fromEntries(
            runes.map(
                (r) =>
                    [
                        r.id,
                        {
                            id: r.id,
                            key: r.key,
                            name: r.name,
                            icon: r.icon,
                        } satisfies RunePathData,
                    ] as const,
            ),
        ),
        statShardData: STAT_SHARD_DATA,
    } satisfies Pick<Dataset, "runeData" | "runePathData" | "statShardData">;

    return data;
}

function riotItemsToItemData(
    items: Record<string, RiotItem>,
): Record<number, ItemData> {
    return Object.fromEntries(
        Object.entries(items).map(
            ([id, item]) =>
                [
                    id,
                    {
                        id: parseInt(id),
                        name: item.name,
                        gold: item.gold.total,
                    },
                ] as const,
        ),
    );
}

function riotSummonerSpellsToSummonerSpellData(
    summonerSpells: Record<string, RiotSummonerSpell>,
): Record<string, SummonerSpellData> {
    return Object.fromEntries(
        Object.entries(summonerSpells).map(
            ([id, spell]) =>
                [
                    spell.key,
                    {
                        id,
                        key: +spell.key,
                        name: spell.name,
                    },
                ] as const,
        ),
    );
}

async function getDataset(
    version: string,
    champions: RiotChampion[],
    runes: RiotRunePath[],
    items: Record<string, RiotItem>,
    summonerSpells: Record<string, RiotSummonerSpell>,
    shouldFetchBuildItemSet?: (
        championKey: string,
        roleKey: string,
        games: number,
    ) => boolean,
) {
    console.log("Getting dataset for version", version);
    const dataset: Dataset = {
        version: version,
        date: new Date().toISOString(),
        championData: {},
        ...riotRunesToRuneData(runes),
        itemData: riotItemsToItemData(items),
        summonerSpellData:
            riotSummonerSpellsToSummonerSpellData(summonerSpells),
    };

    const skillOrders: Record<
        string,
        Partial<Record<string, BasicSkillOrder>>
    > = {};
    const skillcapDeltas: Record<string, Partial<Record<string, number>>> = {};
    const roleSnapshots: Record<
        string,
        Partial<Record<string, RoleBuildSnapshot>>
    > = {};

    for (let i = 0; i < champions.length; i += BATCH_SIZE) {
        console.log(
            `Processing batch ${i / BATCH_SIZE} of ${Math.ceil(
                champions.length / BATCH_SIZE,
            )}`,
        );
        const batch = champions.slice(i, i + BATCH_SIZE);
        const championData = await Promise.all(
            batch.map(
                async (champion) =>
                    [
                        champion,
                        await getChampionWithSkillOrdersFromLolalytics(
                            version,
                            champion,
                            {
                                items,
                                runes,
                                summonerSpells,
                                shouldFetchBuildItemSet,
                            },
                        ),
                    ] as const,
            ),
        );

        for (const [c, result] of championData) {
            if (!result) {
                console.log(
                    "Skipping champion " +
                        c.name +
                        " as it lolalytics has no data for it",
                );
                continue;
            }

            dataset.championData[result.championData.key] = result.championData;
            if (Object.keys(result.skillOrders).length > 0) {
                skillOrders[result.championData.key] = result.skillOrders;
            }
            if (Object.keys(result.skillcapDeltas).length > 0) {
                skillcapDeltas[result.championData.key] = result.skillcapDeltas;
            }
            if (Object.keys(result.roleSnapshots).length > 0) {
                roleSnapshots[result.championData.key] = result.roleSnapshots;
            }
        }
    }

    removeRankBias(dataset);

    return {
        dataset,
        skillOrders,
        skillcapDeltas,
        roleSnapshots,
    };
}

if (import.meta.main) {
    main().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
