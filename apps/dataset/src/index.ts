import "dotenv/config";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { getChampionWithSkillOrdersFromLolalytics } from "./lolalytics";
import {
    DATASET_VERSION,
    deleteDatasetMatchupSynergyData,
    type Dataset,
    removeRankBias,
} from "@draftgap/core/src/models/dataset/Dataset";
import type { ItemData } from "@draftgap/core/src/models/dataset/ItemData";
import type {
    RuneData,
    RunePathData,
} from "@draftgap/core/src/models/dataset/RuneData";
import { assertValidDatasetForPublish, storeDataset } from "./storage/storage";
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
import type { RoleBuildSnapshot } from "@draftgap/core/src/builds/types";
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
import type { SummonerSpellData } from "@draftgap/core/src/models/dataset/SummonerSpellData";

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

async function main() {
    const outputDir = resolveOutputDir();
    if (outputDir) {
        console.log("Local output directory:", outputDir);
        console.log(
            "Target dataset files:",
            join(outputDir, `v${DATASET_VERSION}`, "current-patch.json"),
            ",",
            join(outputDir, `v${DATASET_VERSION}`, "30-days.json"),
            "and",
            join(outputDir, `v${DATASET_VERSION}`, "static-game-data.json"),
            ",",
            join(outputDir, `v${DATASET_VERSION}`, "item-builds.json"),
        );
    }
    if (process.argv.includes("--dry-run")) {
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

    const {
        dataset: datasetCurrentPatch,
        skillOrders: currentSkillOrders,
        roleSnapshots: currentRoleSnapshots,
    } = await getDataset(
        currentVersion,
        champions,
        runes,
        items,
        summonerSpells,
    );
    const {
        dataset: dataset30days,
        skillOrders: thirtyDaySkillOrders,
        roleSnapshots: thirtyDayRoleSnapshots,
    } = await getDataset("30", champions, runes, items, summonerSpells, (champKey, roleKey) =>
        needsThirtyDayBuildSnapshot(currentRoleSnapshots[champKey]?.[roleKey]),
    );

    deleteDatasetMatchupSynergyData(datasetCurrentPatch);

    assertValidDatasetForPublish(datasetCurrentPatch, "current-patch");
    assertValidDatasetForPublish(dataset30days, "30-days");

    const itemBuilds = buildItemBuildsDataset({
        ddragonVersion: currentVersion,
        currentSnapshots: currentRoleSnapshots,
        thirtyDaySnapshots: thirtyDayRoleSnapshots,
    });

    const mergedSkillOrders = mergeSkillOrders(
        currentSkillOrders,
        thirtyDaySkillOrders,
    );
    const staticGameData = await generateStaticGameData({
        version: currentVersion,
        championsFull,
        items,
        skillOrders: mergedSkillOrders,
        itemBuilds,
        runes,
        summonerSpells,
    });

    await storeDataset(datasetCurrentPatch, {
        name: "current-patch",
        outputDir,
    });
    await storeDataset(dataset30days, { name: "30-days", outputDir });
    await storeStaticGameData(staticGameData, { outputDir });
    await storeItemBuilds(itemBuilds, { outputDir });

    if (outputDir) {
        for (const name of [
            "current-patch",
            "30-days",
            "static-game-data",
            "item-builds",
        ]) {
            const filePath = join(
                outputDir,
                `v${DATASET_VERSION}`,
                `${name}.json`,
            );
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
            if (Object.keys(result.roleSnapshots).length > 0) {
                roleSnapshots[result.championData.key] = result.roleSnapshots;
            }
        }
    }

    removeRankBias(dataset);

    return {
        dataset,
        skillOrders,
        roleSnapshots,
    };
}

if (import.meta.main) {
    main().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
