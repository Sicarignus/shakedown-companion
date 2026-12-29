import type { ChampionData } from "@shakedown/core/src/models/dataset/ChampionData";
import type { ChampionSynergyData } from "@shakedown/core/src/models/dataset/ChampionSynergyData";
import type { ChampionMatchupData } from "@shakedown/core/src/models/dataset/ChampionMatchupData";
import { getRoleFromString, Role } from "@shakedown/core/src/models/Role";
import {
    type ChampionRoleData,
    defaultChampionRoleData,
} from "@shakedown/core/src/models/dataset/ChampionRoleData";
import { LOLALYTICS_ROLES, type LolalyticsRole } from "./roles";
import { getLolalyticsQwikChampion } from "./qwik";
import { getLolalyticsQwikChampion2 } from "./qwik-champion2";
import {
    getLolalyticsBuildItemSet,
    type LolalyticsBuildItemSetResponse,
} from "./build-itemset";
import type { RoleBuildSnapshot } from "@shakedown/core/src/builds/types";
import type {
    RiotChampion,
    RiotItem,
    RiotRunePath,
    RiotSummonerSpell,
} from "../riot";
import { extractRoleBuildSnapshot } from "../item-builds";
import {
    type BasicSkillOrder,
    extractRoleSkillcapDelta,
    extractRoleSkillOrder,
} from "../static-game-data";

export async function getChampionWithSkillOrdersFromLolalytics(
    version: string,
    champion: RiotChampion,
    options?: {
        items?: Record<string, RiotItem>;
        runes?: readonly RiotRunePath[];
        summonerSpells?: Record<string, RiotSummonerSpell>;
        shouldFetchBuildItemSet?: (
            championKey: string,
            roleKey: string,
            games: number,
        ) => boolean;
    },
) {
    const championData = await getLolalyticsQwikChampion(version, champion.id);

    // If data is not available, throw
    if (!championData.skill6) {
        return undefined;
        //throw new Error("No data available for this champion and patch");
    }

    const mainRole = championData.header.lane as LolalyticsRole;
    const remainingRoles = LOLALYTICS_ROLES.filter(
        (role) => role !== championData.header.lane,
    );

    const [champion2Data, roleDataResults] = await Promise.all([
        getLolalyticsQwikChampion2(version, champion.id, mainRole),
        Promise.allSettled(
            remainingRoles.map((role) =>
                Promise.all([
                    getLolalyticsQwikChampion(version, champion.id, role),
                    getLolalyticsQwikChampion2(version, champion.id, role),
                ]),
            ),
        ),
    ]);

    let roleData = roleDataResults.map((result, i) => {
        if (result.status === "fulfilled") {
            return [remainingRoles[i], result.value] as const;
        }

        console.log(
            `No data for ${champion.id} in role ${remainingRoles[i]}`,
            result.reason,
        );

        return [remainingRoles[i], undefined] as const;
    });
    roleData = [[mainRole, [championData, champion2Data]], ...roleData];

    const skillOrders: Partial<Record<Role, BasicSkillOrder>> = {};
    const skillcapDeltas: Partial<Record<string, number>> = {};
    const roleSnapshots: Partial<Record<string, RoleBuildSnapshot>> = {};

    const buildItemSetByRole = new Map<
        LolalyticsRole | undefined,
        LolalyticsBuildItemSetResponse | undefined
    >();
    if (options?.items) {
        const minViableGames = version === "30" ? 30 : 15;
        const viableRoles = roleData.filter(([, data]) => {
            if (!data || data[0].header.n < minViableGames) return false;
            return true;
        });

        await Promise.all(
            viableRoles.map(async ([role, data]) => {
                if (!data) return;
                const roleKey = String(getRoleFromString(role!));
                if (
                    options.shouldFetchBuildItemSet &&
                    !options.shouldFetchBuildItemSet(
                        champion.key,
                        roleKey,
                        data[0].header.n,
                    )
                ) {
                    return;
                }
                const itemSet = await getLolalyticsBuildItemSet(
                    champion.id,
                    role,
                    version,
                );
                buildItemSetByRole.set(role, itemSet);
            }),
        );
    }

    const model: ChampionData = {
        ...champion,
        statsByRole: Object.fromEntries(
            roleData.map(([role, data]) => {
                if (!data || data[0].header.n === 0) {
                    return [getRoleFromString(role), defaultChampionRoleData()];
                }

                const [championData, champion2Data] = data;
                const roleKey = getRoleFromString(role);
                const extractedSkillOrder = extractRoleSkillOrder(championData);
                if (extractedSkillOrder) {
                    skillOrders[roleKey] = extractedSkillOrder;
                }
                const extractedSkillcapDelta = extractRoleSkillcapDelta(
                    championData.header.n,
                    championData.header.topWin,
                    championData.header.wr,
                );
                if (extractedSkillcapDelta !== undefined) {
                    skillcapDeltas[String(roleKey)] = extractedSkillcapDelta;
                }
                if (options?.items) {
                    const extractedSnapshot = extractRoleBuildSnapshot(
                        championData,
                        options.items,
                        options.runes,
                        options.summonerSpells,
                        buildItemSetByRole.get(role),
                    );
                    if (extractedSnapshot) {
                        roleSnapshots[String(roleKey)] = extractedSnapshot;
                    }
                }

                const rawBanRate =
                    championData.header.br != null
                        ? Number(championData.header.br)
                        : NaN;
                const championRoleData: ChampionRoleData = {
                    games: championData.header.n,
                    wins: Math.round(
                        (championData.header.n * championData.header.wr) / 100,
                    ),
                    banRate: Number.isFinite(rawBanRate)
                        ? Math.min(1, Math.max(0, rawBanRate / 100))
                        : 0,
                    matchup: Object.fromEntries(
                        LOLALYTICS_ROLES.map((role) => {
                            const data = championData.enemy?.[role];
                            if (!data) {
                                console.warn(
                                    `Missing enemy matchup data for ${champion.id} (${role})`,
                                );
                                return [getRoleFromString(role), {}];
                            }

                            return [
                                getRoleFromString(role),
                                Object.fromEntries(
                                    data.map((d) => {
                                        const [
                                            championKey,
                                            winRate,
                                            ,
                                            ,
                                            ,
                                            games,
                                        ] = d;
                                        const matchup: ChampionMatchupData = {
                                            championKey: championKey.toString(),
                                            games,
                                            wins: games * (winRate / 100),
                                        };

                                        return [d[0], matchup];
                                    }),
                                ),
                            ];
                        }),
                    ) as Record<Role, Record<string, ChampionMatchupData>>,
                    synergy: Object.fromEntries(
                        LOLALYTICS_ROLES.filter((r) => r !== role).map(
                            (synergyRole) => {
                                const data = champion2Data.team[synergyRole]!;

                                return [
                                    getRoleFromString(synergyRole),
                                    Object.fromEntries(
                                        data.map((d) => {
                                            const [
                                                championKey,
                                                winRate,
                                                ,
                                                ,
                                                ,
                                                games,
                                            ] = d;
                                            const synergy: ChampionSynergyData =
                                                {
                                                    championKey:
                                                        championKey.toString(),
                                                    games,
                                                    wins:
                                                        games * (winRate / 100),
                                                };

                                            return [d[0], synergy];
                                        }),
                                    ),
                                ];
                            },
                        ),
                    ) as Record<Role, Record<string, ChampionSynergyData>>,
                    damageProfile: championData.header.damage,
                    statsByTime: Array.from({ length: 5 }).map((_, i) => {
                        if (i === 0) {
                            return {
                                games:
                                    championData.sidebar.time.time[1] +
                                    championData.sidebar.time.time[2],
                                wins:
                                    championData.sidebar.time.timeWin[1] +
                                    championData.sidebar.time.timeWin[2],
                            };
                        } else if (i === 4) {
                            return {
                                games:
                                    championData.sidebar.time.time[5] +
                                    championData.sidebar.time.time[6],
                                wins:
                                    championData.sidebar.time.timeWin[5] +
                                    championData.sidebar.time.timeWin[6],
                            };
                        } else {
                            return {
                                games: championData.sidebar.time.time[i + 2],
                                wins: championData.sidebar.time.timeWin[i + 2],
                            };
                        }
                    }),
                };

                return [roleKey, championRoleData];
            }),
        ) as Record<Role, ChampionRoleData>,
    };

    return {
        championData: model,
        skillOrders,
        skillcapDeltas,
        roleSnapshots,
    };
}
