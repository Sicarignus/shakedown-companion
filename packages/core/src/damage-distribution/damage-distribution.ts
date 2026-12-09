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
