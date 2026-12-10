import { ROLES, Role } from "../models/Role";
import { ChampionDamageProfile } from "../models/dataset/ChampionDamageProfile";
import { Dataset } from "../models/dataset/Dataset";

function sumDamageProfile(profile: ChampionDamageProfile | undefined) {
    if (!profile) return 0;
    const magic = Number.isFinite(profile.magic) ? Math.max(0, profile.magic) : 0;
    const physical = Number.isFinite(profile.physical)
        ? Math.max(0, profile.physical)
        : 0;
    const trueDmg = Number.isFinite(profile.true) ? Math.max(0, profile.true) : 0;
    return magic + physical + trueDmg;
}

function resolveChampionDamageProfile(
    dataset: Dataset,
    championKey: string,
    role: Role,
    fallbackDataset?: Dataset,
) {
    const primary = dataset.championData[championKey]?.statsByRole[role]?.damageProfile;
    if (sumDamageProfile(primary) > 0) return primary;

    const fbRole =
        fallbackDataset?.championData[championKey]?.statsByRole[role]
            ?.damageProfile;
    if (sumDamageProfile(fbRole) > 0) return fbRole;

    // Fallback to the highest-games role with valid damage profile (e.g. Day-1 new role pick)
    const champ =
        fallbackDataset?.championData[championKey] ??
        dataset.championData[championKey];
    if (!champ) return undefined;

    let bestProfile: ChampionDamageProfile | undefined;
    let bestGames = -1;
    for (const r of ROLES) {
        const stats = champ.statsByRole[r];
        if (!stats) continue;
        if (sumDamageProfile(stats.damageProfile) > 0 && stats.games > bestGames) {
            bestGames = stats.games;
            bestProfile = stats.damageProfile;
        }
    }
    return bestProfile;
}

export function getTeamDamageDistribution(
    dataset: Dataset,
    team: Map<Role, string>,
    fallbackDataset?: Dataset,
) {
    const damageDistribution = {
        magic: 0,
        physical: 0,
        true: 0,
    };

    for (const [role, championKey] of team.entries()) {
        const profile = resolveChampionDamageProfile(
            dataset,
            championKey,
            role,
            fallbackDataset,
        );
        const total = sumDamageProfile(profile);
        if (!profile || total <= 0) continue;

        damageDistribution.magic += Math.max(0, profile.magic) / total;
        damageDistribution.physical += Math.max(0, profile.physical) / total;
        damageDistribution.true += Math.max(0, profile.true) / total;
    }

    return damageDistribution;
}

export type TeamDamageBreakdown = {
    physicalPct: number;
    magicPct: number;
    truePct: number;
    hasData: boolean;
};

function pickHighestGamesDamageProfile(
    champ: Dataset["championData"][string] | undefined,
) {
    if (!champ) return undefined;
    let bestProfile: ChampionDamageProfile | undefined;
    let bestGames = -1;
    for (const r of ROLES) {
        const stats = champ.statsByRole[r];
        if (!stats) continue;
        if (sumDamageProfile(stats.damageProfile) > 0 && stats.games > bestGames) {
            bestGames = stats.games;
            bestProfile = stats.damageProfile;
        }
    }
    return bestProfile;
}

function resolveBestRoleDamageProfile(
    dataset: Dataset,
    championKey: string,
    fallbackDataset?: Dataset,
) {
    return (
        pickHighestGamesDamageProfile(dataset.championData[championKey]) ??
        pickHighestGamesDamageProfile(fallbackDataset?.championData[championKey])
    );
}

export type TeamDamageWarning =
    | "FULL_AD"
    | "HEAVY_AD"
    | "FULL_AP"
    | "HEAVY_AP"
    | null;

export type TeamDamageProfileInput =
    | string
    | number
    | { championKey: string | number; role?: Role | null };

export type TeamDamageProfileSummary = {
    physicalShare: number;
    magicShare: number;
    trueShare: number;
    warning: TeamDamageWarning;
    validChampions: number;
};

export function summarizeTeamDamageProfile(
    championKeys: readonly TeamDamageProfileInput[] | Map<Role, string>,
    dataset: Dataset,
    fallbackDataset?: Dataset,
): TeamDamageProfileSummary {
    let physical = 0;
    let magic = 0;
    let trueDmg = 0;
    let validChampions = 0;

    const addProfile = (profile: ChampionDamageProfile | undefined) => {
        const total = sumDamageProfile(profile);
        if (!profile || total <= 0) return;
        physical += Math.max(0, profile.physical) / total;
        magic += Math.max(0, profile.magic) / total;
        trueDmg += Math.max(0, profile.true) / total;
        validChampions += 1;
    };

    if (championKeys instanceof Map) {
        for (const [role, champKey] of championKeys.entries()) {
            addProfile(
                resolveChampionDamageProfile(
                    dataset,
                    champKey,
                    role,
                    fallbackDataset,
                ),
            );
        }
    } else {
        for (const entry of championKeys) {
            if (typeof entry === "string" || typeof entry === "number") {
                addProfile(
                    resolveBestRoleDamageProfile(
                        dataset,
                        String(entry),
                        fallbackDataset,
                    ),
                );
            } else if (entry.role !== undefined && entry.role !== null) {
                addProfile(
                    resolveChampionDamageProfile(
                        dataset,
                        String(entry.championKey),
                        entry.role,
                        fallbackDataset,
                    ),
                );
            } else {
                addProfile(
                    resolveBestRoleDamageProfile(
                        dataset,
                        String(entry.championKey),
                        fallbackDataset,
                    ),
                );
            }
        }
    }

    const total = physical + magic + trueDmg;
    if (total <= 0) {
        return {
            physicalShare: 0,
            magicShare: 0,
            trueShare: 0,
            warning: null,
            validChampions: 0,
        };
    }

    const physicalShare = physical / total;
    const magicShare = magic / total;
    const trueShare = trueDmg / total;

    let warning: TeamDamageWarning = null;
    if (physicalShare >= 0.82) {
        warning = "FULL_AD";
    } else if (physicalShare >= 0.72) {
        warning = "HEAVY_AD";
    } else if (magicShare >= 0.82) {
        warning = "FULL_AP";
    } else if (magicShare >= 0.72) {
        warning = "HEAVY_AP";
    }

    return {
        physicalShare,
        magicShare,
        trueShare,
        warning,
        validChampions,
    };
}

export function getTeamDamageBreakdown(
    dataset: Dataset,
    team: Map<Role, string>,
    fallbackDataset?: Dataset,
): TeamDamageBreakdown {
    const raw = getTeamDamageDistribution(dataset, team, fallbackDataset);
    const total = raw.magic + raw.physical + raw.true;
    if (total <= 0) {
        return { physicalPct: 0, magicPct: 0, truePct: 0, hasData: false };
    }

    return {
        physicalPct: (raw.physical / total) * 100,
        magicPct: (raw.magic / total) * 100,
        truePct: (raw.true / total) * 100,
        hasData: true,
    };
}
