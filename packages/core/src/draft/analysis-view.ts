import { Role, ROLES } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { logit, ratingToWinrate, sigmoid } from "../rating/ratings";
import {
    TeamDamageBreakdown,
    getTeamDamageBreakdown,
} from "../damage-distribution/damage-distribution";
import type {
    AnalyzeDuoResult,
    AnalyzeMatchupResult,
    DraftResult,
} from "./analysis";

export const SCALING_TIME_LABELS = [
    "0-20",
    "20-25",
    "25-30",
    "30-35",
    "35+",
] as const;

export const SCALING_BUCKET_GAMMA = [
    4.6,
    3.319,
    0.327,
    2.63,
    2.844,
] as const;

export const SCALING_PRIOR_GAMES = 50;
export const DAMAGE_SKEW_THRESHOLD_PCT = 65;
export const MIN_ANCHORED_WINRATE_PCT = 25;
export const MAX_ANCHORED_WINRATE_PCT = 75;

export function ratingToDeltaScore(rating: number) {
    if (!Number.isFinite(rating)) return 0;
    return ratingToWinrate(rating) * 100 - 50;
}

export function formatSignedDelta(value: number, decimals = 2) {
    if (!Number.isFinite(value)) {
        return decimals === 0 ? "0" : `0.${"0".repeat(decimals)}`;
    }
    const zeroThreshold = 0.5 * Math.pow(10, -decimals);
    if (Math.abs(value) < zeroThreshold) {
        return decimals === 0 ? "0" : `0.${"0".repeat(decimals)}`;
    }
    const sign = value > 0 ? "+" : "";
    return `${sign}${value.toFixed(decimals)}`;
}

export type ScalingDriver = {
    championKey: string;
    role: Role;
    shapeDeltaPct: number;
    winratePct: number;
    avgWinratePct: number;
    games: number;
};

export type ScalingCurvePoint = {
    label: (typeof SCALING_TIME_LABELS)[number];
    bucketIndex: number;
    tempoShiftPct: number;
    anchoredWinratePct: number;
    allyAdvantageDeltaPct: number;
    allyAdvantageScorePct: number;
    allyTempoShiftPct: number;
    enemyTempoShiftPct: number;
    allyValidCount: number;
    enemyValidCount: number;
    allyDrivers: ScalingDriver[];
    enemyDrivers: ScalingDriver[];
};

export type TempoCallout = {
    headline: string;
    detail: string;
    earlyAnchoredPct: number;
    midAnchoredPct: number;
    lateAnchoredPct: number;
    earlyDeltaPct: number;
    midDeltaPct: number;
    lateDeltaPct: number;
};

export type SmoothedScalingCurve = {
    actualDraftScorePct: number;
    meanAnchoredPct: number;
    points: ScalingCurvePoint[];
    tempoCallout: TempoCallout;
};

function resolveBucketData(
    fullDataset: Dataset | undefined,
    fallbackDataset: Dataset | undefined,
    championKey: string,
    role: Role,
    bucketIndex: number,
) {
    const primary =
        fullDataset?.championData[championKey]?.statsByRole[role]?.statsByTime?.[
            bucketIndex
        ];
    if (
        primary &&
        Number.isFinite(primary.games) &&
        Number.isFinite(primary.wins) &&
        primary.games > 0
    ) {
        return primary;
    }

    const fb =
        fallbackDataset?.championData[championKey]?.statsByRole[role]
            ?.statsByTime?.[bucketIndex];
    if (
        fb &&
        Number.isFinite(fb.games) &&
        Number.isFinite(fb.wins) &&
        fb.games > 0
    ) {
        return fb;
    }

    return undefined;
}

type ChampionBucketShape = {
    championKey: string;
    role: Role;
    avgWinratePct: number;
    buckets: (
        | {
              shapeDeltaPct: number;
              winratePct: number;
              games: number;
          }
        | undefined
    )[];
};

function computeChampionScalingShapes(
    team: Map<Role, string>,
    fullDataset: Dataset | undefined,
    fallbackDataset: Dataset | undefined,
) {
    const shapes: ChampionBucketShape[] = [];

    for (const [role, championKey] of team.entries()) {
        const validWinrates: ({ winratePct: number; games: number } | undefined)[] =
            SCALING_TIME_LABELS.map((_, bucketIndex) => {
                const bucket = resolveBucketData(
                    fullDataset,
                    fallbackDataset,
                    championKey,
                    role,
                    bucketIndex,
                );
                if (!bucket) return undefined;

                const games = bucket.games;
                const clampedWins = Math.min(games, Math.max(0, bucket.wins));
                const shrunkWr =
                    (clampedWins + 0.5 * SCALING_PRIOR_GAMES) /
                    (games + SCALING_PRIOR_GAMES);
                return {
                    winratePct: shrunkWr * 100,
                    games,
                };
            });

        const present = validWinrates.filter(
            (b): b is { winratePct: number; games: number } => b !== undefined,
        );
        if (present.length === 0) continue;

        const avgWinratePct =
            present.reduce((sum, b) => sum + b.winratePct, 0) / present.length;

        // Zero-centered shape isolates ONLY early vs. late scaling
        shapes.push({
            championKey,
            role,
            avgWinratePct,
            buckets: validWinrates.map((b) =>
                b
                    ? {
                          shapeDeltaPct: b.winratePct - avgWinratePct,
                          winratePct: b.winratePct,
                          games: b.games,
                      }
                    : undefined,
            ),
        });
    }

    return shapes;
}

function summarizeTeamBucketShape(
    shapes: readonly ChampionBucketShape[],
    bucketIndex: number,
) {
    if (shapes.length === 0) {
        return { tempoShiftPct: 0, drivers: [] as ScalingDriver[], validCount: 0 };
    }

    const drivers: ScalingDriver[] = [];
    let sumShape = 0;

    for (const champ of shapes) {
        const entry = champ.buckets[bucketIndex];
        if (!entry) continue;
        sumShape += entry.shapeDeltaPct;
        drivers.push({
            championKey: champ.championKey,
            role: champ.role,
            shapeDeltaPct: entry.shapeDeltaPct,
            winratePct: entry.winratePct,
            avgWinratePct: champ.avgWinratePct,
            games: entry.games,
        });
    }

    // Divide by count of champions with scaling data (not per-bucket count)
    // so sums over all 5 buckets remain zero-centered even if one bucket is missing.
    return {
        tempoShiftPct: sumShape / shapes.length,
        drivers,
        validCount: drivers.length,
    };
}

export function buildTempoCallout(
    points: readonly ScalingCurvePoint[],
    actualDraftScorePct = 50,
): TempoCallout {
    if (points.length < 5) {
        const delta = actualDraftScorePct - 50;
        return {
            headline: "Balanced scaling across Early, Mid, and Late",
            detail: `Early ${formatSignedDelta(delta, 1)}% · Mid ${formatSignedDelta(delta, 1)}% · Late ${formatSignedDelta(delta, 1)}%`,
            earlyAnchoredPct: actualDraftScorePct,
            midAnchoredPct: actualDraftScorePct,
            lateAnchoredPct: actualDraftScorePct,
            earlyDeltaPct: delta,
            midDeltaPct: delta,
            lateDeltaPct: delta,
        };
    }

    const earlyAnchoredPct =
        (points[0]!.anchoredWinratePct + points[1]!.anchoredWinratePct) / 2;
    const midAnchoredPct = points[2]!.anchoredWinratePct;
    const lateAnchoredPct =
        (points[3]!.anchoredWinratePct + points[4]!.anchoredWinratePct) / 2;

    const earlyDeltaPct = earlyAnchoredPct - 50;
    const midDeltaPct = midAnchoredPct - 50;
    const lateDeltaPct = lateAnchoredPct - 50;

    const earlyShift =
        (points[0]!.tempoShiftPct + points[1]!.tempoShiftPct) / 2;
    const lateShift =
        (points[3]!.tempoShiftPct + points[4]!.tempoShiftPct) / 2;
    const slope = lateShift - earlyShift;

    const thr = 0.5;
    const minAdv = Math.min(...points.map((p) => p.allyAdvantageDeltaPct));
    const maxAdv = Math.max(...points.map((p) => p.allyAdvantageDeltaPct));

    let headline: string;
    if (earlyDeltaPct >= thr && lateDeltaPct <= -thr) {
        headline =
            midDeltaPct < 0
                ? "Ally favored early (<25m) · Enemy outscales after 25m"
                : "Ally favored early (<25m) · Enemy scales stronger late (30m+)";
    } else if (earlyDeltaPct <= -thr && lateDeltaPct >= thr) {
        headline =
            midDeltaPct > 0
                ? "Enemy stronger early (<25m) · Ally outscales after 25m"
                : "Enemy stronger early (<25m) · Ally scales stronger late (30m+)";
    } else if (minAdv >= 0.4) {
        if (slope >= 0.8) {
            headline = "Ally favored all game · Scales strongest late (30m+)";
        } else if (slope <= -0.8) {
            headline = "Ally favored all game · Peaks early (<25m)";
        } else {
            headline = "Ally holds steady advantage across all game phases";
        }
    } else if (maxAdv <= -0.4) {
        if (slope <= -0.8) {
            headline = "Enemy favored all game · Scales strongest late (30m+)";
        } else if (slope >= 0.8) {
            headline = "Enemy favored all game · Peaks early (<25m)";
        } else {
            headline = "Enemy holds steady advantage across all game phases";
        }
    } else if (slope >= 0.8) {
        headline =
            earlyDeltaPct <= -0.4
                ? "Enemy stronger early (<25m) · Even late"
                : "Even early lane · Ally scales stronger late (30m+)";
    } else if (slope <= -0.8) {
        headline =
            earlyDeltaPct >= 0.4
                ? "Ally stronger early (<25m) · Even late"
                : "Even early lane · Enemy scales stronger late (30m+)";
    } else if (actualDraftScorePct >= 51) {
        headline = "Ally slightly favored with even scaling curve";
    } else if (actualDraftScorePct <= 49) {
        headline = "Enemy slightly favored with even scaling curve";
    } else {
        headline = "Balanced scaling across Early, Mid, and Late";
    }

    const detail = `Early ${formatSignedDelta(earlyDeltaPct, 1)}% · Mid ${formatSignedDelta(midDeltaPct, 1)}% · Late ${formatSignedDelta(lateDeltaPct, 1)}%`;

    return {
        headline,
        detail,
        earlyAnchoredPct,
        midAnchoredPct,
        lateAnchoredPct,
        earlyDeltaPct,
        midDeltaPct,
        lateDeltaPct,
    };
}

export function computeSmoothedScalingCurve(
    allyTeam: Map<Role, string>,
    opponentTeam: Map<Role, string>,
    fullDataset: Dataset | undefined,
    fallbackDataset?: Dataset | undefined,
    actualDraftScorePct = 50,
): SmoothedScalingCurve {
    const safeDraftScorePct = Number.isFinite(actualDraftScorePct)
        ? Math.min(
              MAX_ANCHORED_WINRATE_PCT,
              Math.max(MIN_ANCHORED_WINRATE_PCT, actualDraftScorePct),
          )
        : 50;
    const baseProb = safeDraftScorePct / 100;
    const baseLogit = logit(baseProb);

    const allyShapes = computeChampionScalingShapes(
        allyTeam,
        fullDataset,
        fallbackDataset,
    );
    const enemyShapes = computeChampionScalingShapes(
        opponentTeam,
        fullDataset,
        fallbackDataset,
    );

    const points: ScalingCurvePoint[] = SCALING_TIME_LABELS.map(
        (label, bucketIndex) => {
            const ally = summarizeTeamBucketShape(allyShapes, bucketIndex);
            const enemy = summarizeTeamBucketShape(enemyShapes, bucketIndex);

            const rawDiffPct = ally.tempoShiftPct - enemy.tempoShiftPct;
            const gamma = SCALING_BUCKET_GAMMA[bucketIndex] ?? 1;
            const rawShiftedProb = Math.min(
                0.95,
                Math.max(0.05, baseProb + rawDiffPct / 100),
            );
            const rawShiftLogit =
                rawDiffPct === 0 ? 0 : logit(rawShiftedProb) - baseLogit;
            const calibratedProb = sigmoid(baseLogit + gamma * rawShiftLogit);
            const anchoredWinratePct = Math.min(
                MAX_ANCHORED_WINRATE_PCT,
                Math.max(MIN_ANCHORED_WINRATE_PCT, calibratedProb * 100),
            );
            const tempoShiftPct = anchoredWinratePct - safeDraftScorePct;
            const scaleFactor =
                Math.abs(rawDiffPct) > 1e-6
                    ? tempoShiftPct / rawDiffPct
                    : gamma * 4 * baseProb * (1 - baseProb);
            const allyTempoShiftPct = ally.tempoShiftPct * scaleFactor;
            const enemyTempoShiftPct = enemy.tempoShiftPct * scaleFactor;

            return {
                label,
                bucketIndex,
                tempoShiftPct,
                anchoredWinratePct,
                allyAdvantageDeltaPct: anchoredWinratePct - 50,
                allyAdvantageScorePct: anchoredWinratePct,
                allyTempoShiftPct,
                enemyTempoShiftPct,
                allyValidCount: ally.validCount,
                enemyValidCount: enemy.validCount,
                allyDrivers: ally.drivers.map((d) => ({
                    ...d,
                    shapeDeltaPct: d.shapeDeltaPct * scaleFactor,
                })),
                enemyDrivers: enemy.drivers.map((d) => ({
                    ...d,
                    shapeDeltaPct: d.shapeDeltaPct * scaleFactor,
                })),
            };
        },
    );

    const meanAnchoredPct =
        points.reduce((sum, p) => sum + p.anchoredWinratePct, 0) /
        points.length;

    return {
        actualDraftScorePct: safeDraftScorePct,
        meanAnchoredPct,
        points,
        tempoCallout: buildTempoCallout(points, safeDraftScorePct),
    };
}

export type MatchupInsightItem = {
    championKeyA: string;
    roleA: Role;
    championKeyB: string;
    roleB: Role;
    allyDelta: number;
    isDirectLane: boolean;
    games: number;
};

export type DuoInsightItem = {
    team: "ally" | "opponent";
    championKeyA: string;
    roleA: Role;
    championKeyB: string;
    roleB: Role;
    delta: number;
    games: number;
};

export type DamageProfileAlert = {
    headline: string;
    shortBadgeLabel?: string;
    secondary?: string;
    isSkewed: boolean;
    allyPhysicalPct: number;
    allyMagicPct: number;
    enemyPhysicalPct: number;
    enemyMagicPct: number;
};

export type DraftInsights = {
    topAllyEdge?: MatchupInsightItem;
    biggestEnemyThreat?: MatchupInsightItem;
    bestAllyDuo?: DuoInsightItem;
    biggestEnemyDuoOutlier?: DuoInsightItem;
    damageAlert: DamageProfileAlert;
};

export function extractDamageProfileAlert(
    allyDamage: TeamDamageBreakdown,
    opponentDamage: TeamDamageBreakdown,
): DamageProfileAlert {
    const messages: string[] = [];
    const shortBadges: string[] = [];

    if (opponentDamage.hasData) {
        const phys = Math.round(opponentDamage.physicalPct);
        const magic = Math.round(opponentDamage.magicPct);
        if (opponentDamage.physicalPct >= DAMAGE_SKEW_THRESHOLD_PCT) {
            messages.push(
                `Enemy is ${phys}% Physical — Armor scales very efficiently`,
            );
            shortBadges.push(`Enemy ${phys}% AD — Armor scales well`);
        } else if (opponentDamage.magicPct >= DAMAGE_SKEW_THRESHOLD_PCT) {
            messages.push(
                `Enemy is ${magic}% Magic — Magic Resist scales very efficiently`,
            );
            shortBadges.push(`Enemy ${magic}% AP — MR scales well`);
        }
    }

    if (allyDamage.hasData) {
        const phys = Math.round(allyDamage.physicalPct);
        const magic = Math.round(allyDamage.magicPct);
        if (allyDamage.physicalPct >= DAMAGE_SKEW_THRESHOLD_PCT) {
            messages.push(
                `Ally is ${phys}% Physical — vulnerable to Armor stacking`,
            );
            shortBadges.push(`Ally ${phys}% AD — Armor risk`);
        } else if (allyDamage.magicPct >= DAMAGE_SKEW_THRESHOLD_PCT) {
            messages.push(
                `Ally is ${magic}% Magic — vulnerable to Magic Resist stacking`,
            );
            shortBadges.push(`Ally ${magic}% AP — MR risk`);
        }
    }

    if (messages.length === 0) {
        return {
            headline: "Balanced AD/AP threats on both teams",
            isSkewed: false,
            allyPhysicalPct: allyDamage.physicalPct,
            allyMagicPct: allyDamage.magicPct,
            enemyPhysicalPct: opponentDamage.physicalPct,
            enemyMagicPct: opponentDamage.magicPct,
        };
    }

    return {
        headline: messages[0]!,
        shortBadgeLabel: shortBadges[0],
        secondary: messages[1],
        isSkewed: true,
        allyPhysicalPct: allyDamage.physicalPct,
        allyMagicPct: allyDamage.magicPct,
        enemyPhysicalPct: opponentDamage.physicalPct,
        enemyMagicPct: opponentDamage.magicPct,
    };
}

export function extractDraftInsights(params: {
    allyDraftAnalysis: DraftResult | undefined;
    allyDamage: TeamDamageBreakdown;
    opponentDamage: TeamDamageBreakdown;
}): DraftInsights {
    const { allyDraftAnalysis, allyDamage, opponentDamage } = params;

    const matchups: MatchupInsightItem[] = (
        allyDraftAnalysis?.matchupRating.matchupResults ?? []
    ).map((m) => ({
        championKeyA: m.championKeyA,
        roleA: m.roleA,
        championKeyB: m.championKeyB,
        roleB: m.roleB,
        allyDelta: ratingToDeltaScore(m.rating),
        isDirectLane: m.roleA === m.roleB,
        games: m.games,
    }));

    const sortedByBestAlly = [...matchups].sort(
        (a, b) => b.allyDelta - a.allyDelta,
    );
    const sortedByWorstAlly = [...matchups].sort(
        (a, b) => a.allyDelta - b.allyDelta,
    );

    const topAllyEdge =
        sortedByBestAlly[0] && sortedByBestAlly[0].allyDelta > 0.005
            ? sortedByBestAlly[0]
            : undefined;
    const biggestEnemyThreat =
        sortedByWorstAlly[0] && sortedByWorstAlly[0].allyDelta < -0.005
            ? sortedByWorstAlly[0]
            : undefined;

    const toDuoInsight = (
        team: "ally" | "opponent",
        duo: AnalyzeDuoResult,
    ): DuoInsightItem => ({
        team,
        championKeyA: duo.championKeyA,
        roleA: duo.roleA,
        championKeyB: duo.championKeyB,
        roleB: duo.roleB,
        delta: ratingToDeltaScore(duo.rating),
        games: duo.games,
    });

    const allyDuos = (allyDraftAnalysis?.allyDuoRating.duoResults ?? []).map(
        (d) => toDuoInsight("ally", d),
    );
    const enemyDuos = (allyDraftAnalysis?.enemyDuoRating.duoResults ?? []).map(
        (d) => toDuoInsight("opponent", d),
    );

    const bestAllyDuo = [...allyDuos].sort((a, b) => b.delta - a.delta)[0];
    const biggestEnemyDuoOutlier = [...enemyDuos].sort(
        (a, b) => Math.abs(b.delta) - Math.abs(a.delta),
    )[0];

    return {
        topAllyEdge,
        biggestEnemyThreat,
        bestAllyDuo,
        biggestEnemyDuoOutlier,
        damageAlert: extractDamageProfileAlert(allyDamage, opponentDamage),
    };
}

export type LaneBoardChampionSide = {
    championKey: string;
    role: Role;
    baseDelta: number;
    matchup5v5Delta: number;
    duoDelta: number;
    netDelta: number;
    isTopImpact: boolean;
    games: number;
    matchups: {
        opponentKey: string;
        opponentRole: Role;
        delta: number;
        games: number;
        rawResult: AnalyzeMatchupResult;
    }[];
};

export type LaneBoardRow = {
    role: Role;
    ally?: LaneBoardChampionSide;
    enemy?: LaneBoardChampionSide;
    lane1v1?: {
        allyDelta: number;
        rawResult: AnalyzeMatchupResult;
    };
};

function buildTeamLaneSides(draftResult: DraftResult | undefined) {
    const byRole = new Map<Role, LaneBoardChampionSide>();
    if (!draftResult) return byRole;

    const matchupByChamp = new Map<string, AnalyzeMatchupResult[]>();
    for (const m of draftResult.matchupRating.matchupResults) {
        const list = matchupByChamp.get(m.championKeyA) ?? [];
        list.push(m);
        matchupByChamp.set(m.championKeyA, list);
    }

    const duoByChamp = new Map<string, AnalyzeDuoResult[]>();
    for (const d of draftResult.allyDuoRating.duoResults) {
        const listA = duoByChamp.get(d.championKeyA) ?? [];
        listA.push(d);
        duoByChamp.set(d.championKeyA, listA);

        const listB = duoByChamp.get(d.championKeyB) ?? [];
        listB.push(d);
        duoByChamp.set(d.championKeyB, listB);
    }

    let highestNetDelta = -Infinity;
    for (const champ of draftResult.allyChampionRating.championResults) {
        const ms = matchupByChamp.get(champ.championKey) ?? [];
        const ds = duoByChamp.get(champ.championKey) ?? [];

        const baseRating = champ.rating;
        const blindPickRating = champ.blindPickRating;
        const matchupRating = ms.reduce((acc, r) => acc + r.rating, 0);
        const duoRating = ds.reduce((acc, r) => acc + r.rating / 2, 0);
        const totalRating =
            baseRating + matchupRating + duoRating + blindPickRating;
        const netDelta = ratingToDeltaScore(totalRating);
        if (netDelta > highestNetDelta) {
            highestNetDelta = netDelta;
        }

        byRole.set(champ.role, {
            championKey: champ.championKey,
            role: champ.role,
            baseDelta: ratingToDeltaScore(baseRating),
            matchup5v5Delta: ratingToDeltaScore(matchupRating),
            duoDelta: ratingToDeltaScore(duoRating),
            netDelta,
            isTopImpact: false,
            games: champ.games,
            matchups: ms
                .map((m) => ({
                    opponentKey: m.championKeyB,
                    opponentRole: m.roleB,
                    delta: ratingToDeltaScore(m.rating),
                    games: m.games,
                    rawResult: m,
                }))
                .sort((a, b) => b.delta - a.delta),
        });
    }

    if (byRole.size >= 2 && highestNetDelta > 0.15) {
        for (const side of byRole.values()) {
            if (Math.abs(side.netDelta - highestNetDelta) < 1e-9) {
                side.isTopImpact = true;
                break;
            }
        }
    }

    return byRole;
}

export function buildLaneBoardRows(
    allyDraftAnalysis: DraftResult | undefined,
    opponentDraftAnalysis: DraftResult | undefined,
): LaneBoardRow[] {
    const allyByRole = buildTeamLaneSides(allyDraftAnalysis);
    const enemyByRole = buildTeamLaneSides(opponentDraftAnalysis);

    return ROLES.map((role) => {
        const direct = allyDraftAnalysis?.matchupRating.matchupResults.find(
            (m) => m.roleA === role && m.roleB === role,
        );

        return {
            role,
            ally: allyByRole.get(role),
            enemy: enemyByRole.get(role),
            lane1v1: direct
                ? {
                      allyDelta: ratingToDeltaScore(direct.rating),
                      rawResult: direct,
                  }
                : undefined,
        };
    });
}

export function computeTeamDamageForDatasets(
    dataset: Dataset,
    team: Map<Role, string>,
    fallbackDataset?: Dataset,
) {
    return getTeamDamageBreakdown(dataset, team, fallbackDataset);
}
