import {
    BLEND_30_DAYS_PRIOR_GAMES,
    ELO_SCALE,
    GLOBAL_LOGIT_TEMPERATURE,
    PAIR_RELIABILITY_K_CROSS,
    PAIR_RELIABILITY_K_LANE,
    PAIR_SMALL_SAMPLE_PRIOR,
    ROLES,
    Role,
    computePooledDuoDeltaLogit,
    computePooledMatchupDeltaLogit,
    defaultChampionRoleData,
    getChampionMatchPickratePct,
    getEffectiveInteractionDamping,
    getEffectivePickratePct,
    getPairReliability,
    getPickrateWeight,
    getRoleTierAvgWinrates,
    getRoleTotals,
    getStats,
    isDirectDuoPair,
    isDirectMatchupPair,
    logit,
    logitToCalibratedRating,
    logitToRating,
    ratingToLogit,
    resolveMetaFocusParams,
    sigmoid,
    type CustomCurveConfig,
    type Dataset,
    type MetaFocus,
    type RoleLineup,
    type RoleTierAvgWinrates,
    type RoleTotals,
    type ScoreBreakdown,
} from "./core-bridge";
import type { StoredMatch } from "./db";

export const TRUST_SMOOTHING_LOGIT_DEFAULT = 0.02;
const BLIND_PICK_TAIL_FRACTION = 0.18;
const WELL_SAMPLED_MIN_PR_PCT = 2.0;

export type ShadowConfig = {
    // Basis & recommendation parameters
    basePriorGames: number;
    blend30DaysBase: boolean;
    blend30DaysPriorGames: number;
    usePickrateDamping: boolean;
    pickrateRefPct: number;
    pickrateExponent: number;
    trustSmoothingLogit: number;
    lowPickratePenalty: number;
    metaPresenceBonus: number;
    banPresenceWeight: number;
    metaGateCenterLogit: number;
    metaGatePrShiftLogit: number;
    metaGateWidthLogit: number;
    blindPickRiskWeight: number;

    // Interaction & calibration parameters
    pairSmallSamplePrior: number;
    pairReliabilityKLane: number;
    pairReliabilityKCross: number;
    useZeroSumCalibration: boolean;
    interactionDamping: number;
    matchupRoleWeights: readonly [number, number, number]; // [direct, jg/botSup, cross]
    duoRoleWeights: readonly [number, number, number]; // [botSup, jgLane, cross]

    // Aggregation & side parameters
    temperature: number;
    baseWeight: number;
    matchupWeight: number;
    synergyWeight: number;
    blindPickWeight: number;
    blueSideOffsetLogit: number;
};

export function createDefaultShadowConfig(
    overrides: Partial<ShadowConfig> = {},
): ShadowConfig {
    return {
        basePriorGames: 1500,
        blend30DaysBase: false,
        blend30DaysPriorGames: BLEND_30_DAYS_PRIOR_GAMES,
        usePickrateDamping: true,
        pickrateRefPct: 2.3,
        pickrateExponent: 1.5,
        trustSmoothingLogit: TRUST_SMOOTHING_LOGIT_DEFAULT,
        lowPickratePenalty: 3.5,
        metaPresenceBonus: 2.8,
        banPresenceWeight: 0.35,
        metaGateCenterLogit: -0.014,
        metaGatePrShiftLogit: 0.02,
        metaGateWidthLogit: 0.011,
        blindPickRiskWeight: 0.35,

        pairSmallSamplePrior: PAIR_SMALL_SAMPLE_PRIOR,
        pairReliabilityKLane: PAIR_RELIABILITY_K_LANE,
        pairReliabilityKCross: PAIR_RELIABILITY_K_CROSS,
        useZeroSumCalibration: true,
        interactionDamping: 0.8,
        matchupRoleWeights: [1.0, 0.85, 0.7],
        duoRoleWeights: [0.9, 0.75, 0.65],

        temperature: GLOBAL_LOGIT_TEMPERATURE,
        baseWeight: 1.0,
        matchupWeight: 1.0,
        synergyWeight: 1.0,
        blindPickWeight: 1.0,
        blueSideOffsetLogit: 0.0,
        ...overrides,
    };
}

export function shadowConfigFromMetaFocus(
    metaFocus: MetaFocus,
    blend30DaysBase = false,
    customCurve?: Partial<CustomCurveConfig>,
    extraOverrides: Partial<ShadowConfig> = {},
): ShadowConfig {
    const p = resolveMetaFocusParams(metaFocus, customCurve);
    return createDefaultShadowConfig({
        basePriorGames: p.basePriorGames,
        blend30DaysBase,
        pickrateRefPct: p.pickrateRefPct,
        pickrateExponent: p.pickrateExponent,
        lowPickratePenalty: p.lowPickratePenalty,
        metaPresenceBonus: p.metaPresenceBonus,
        banPresenceWeight: p.banPresenceWeight,
        metaGateCenterLogit: p.metaGateCenterLogit,
        metaGatePrShiftLogit: p.metaGatePrShiftLogit,
        metaGateWidthLogit: p.metaGateWidthLogit,
        interactionDamping: p.interactionDamping,
        blindPickRiskWeight: p.blindPickRiskWeight,
        ...extraOverrides,
    });
}

function softplus(x: number, tau: number) {
    const u = x / tau;
    if (u > 20) return x;
    if (u < -20) return 0;
    return tau * Math.log1p(Math.exp(u));
}

function defaultRoleRecord(): Record<Role, number> {
    return {
        [Role.Top]: 0,
        [Role.Jungle]: 0,
        [Role.Middle]: 0,
        [Role.Bottom]: 0,
        [Role.Support]: 0,
    };
}

function computeWeightedCvar(
    samples: { loss: number; weight: number }[],
    tailFraction: number,
) {
    let totalWeight = 0;
    for (const s of samples) {
        if (s.weight > 0) totalWeight += s.weight;
    }
    if (totalWeight <= 0) return 0;

    samples.sort((a, b) => b.loss - a.loss);
    const tailBudget = Math.max(1e-9, tailFraction * totalWeight);
    let covered = 0;
    let weightedLoss = 0;

    for (const s of samples) {
        if (s.weight <= 0) continue;
        const remaining = tailBudget - covered;
        if (remaining <= 0) break;
        const take = Math.min(s.weight, remaining);
        weightedLoss += take * s.loss;
        covered += take;
    }

    return covered > 0 ? weightedLoss / covered : 0;
}

export function getParamMatchupRoleWeight(
    roleA: Role,
    roleB: Role,
    weights: readonly [number, number, number],
) {
    if (isDirectMatchupPair(roleA, roleB)) return weights[0];
    if (
        roleA === Role.Jungle ||
        roleB === Role.Jungle ||
        isDirectDuoPair(roleA, roleB)
    ) {
        return weights[1];
    }
    return weights[2];
}

export function getParamDuoRoleWeight(
    roleA: Role,
    roleB: Role,
    weights: readonly [number, number, number],
) {
    if (isDirectDuoPair(roleA, roleB)) return weights[0];
    if (roleA === Role.Jungle || roleB === Role.Jungle) return weights[1];
    return weights[2];
}

export function computeShadowBaseComponents(
    wins: number,
    games: number,
    fullWins: number,
    fullGames: number,
    matchPickratePct: number,
    cfg: ShadowConfig,
    tierAvgWinrate = 0.5,
    banRate = 0,
): {
    totalBaseLogit: number;
    bayesLogit: number;
    coreLogit: number;
    metaBonusLogit: number;
    wPR: number;
} {
    let effectiveWins = games > 0 ? wins : 0;
    let effectiveGames = games > 0 ? games : 0;

    if (cfg.blend30DaysBase && fullGames > 0) {
        const fullWr = fullWins / fullGames;
        const blendPrior = Math.min(cfg.blend30DaysPriorGames, fullGames);
        effectiveWins += blendPrior * fullWr;
        effectiveGames += blendPrior;
    }

    const safeTierAvg = Number.isFinite(tierAvgWinrate)
        ? Math.min(0.999, Math.max(0.001, tierAvgWinrate))
        : 0.5;
    const shrunkWinrate =
        (effectiveWins + cfg.basePriorGames * safeTierAvg) /
        (effectiveGames + cfg.basePriorGames);
    const bayesLogit = logit(shrunkWinrate) - logit(safeTierAvg);

    const safeBanRate = Number.isFinite(banRate)
        ? Math.min(1, Math.max(0, banRate))
        : 0;
    const effectivePr = getEffectivePickratePct(matchPickratePct, safeBanRate);
    const wPR = getPickrateWeight(
        effectivePr,
        cfg.pickrateRefPct,
        cfg.pickrateExponent,
    );

    const otpBiasLogit = ratingToLogit(cfg.lowPickratePenalty);
    const trustedLogit = cfg.usePickrateDamping
        ? bayesLogit -
          (1 - wPR) * softplus(bayesLogit, cfg.trustSmoothingLogit)
        : bayesLogit;
    const coreLogit = trustedLogit - otpBiasLogit * (1 - wPR);

    const presencePct = effectivePr + cfg.banPresenceWeight * safeBanRate * 100;
    const gateCenter =
        cfg.metaGateCenterLogit -
        cfg.metaGatePrShiftLogit * Math.tanh(presencePct / 15);
    const metaGate = sigmoid(
        (bayesLogit - gateCenter) / Math.max(1e-4, cfg.metaGateWidthLogit),
    );
    const metaBonusLogit =
        metaGate *
        ratingToLogit(cfg.metaPresenceBonus) *
        Math.log1p(Math.max(0, presencePct));

    return {
        totalBaseLogit: coreLogit + metaBonusLogit,
        bayesLogit,
        coreLogit,
        metaBonusLogit,
        wPR,
    };
}

export type ShadowPairCacheEntry = {
    key: string;
    fullRoleTotals: RoleTotals;
    fullTierAvgWinrates: RoleTierAvgWinrates;
    matchupOffsets: Map<string, Record<Role, number>>;
    duoOffsets: Map<string, Record<Role, number>>;
    blindPickRisk: Map<string, Record<Role, number>>;
    // Dense flat matrices of size S * S where S = champCount * 5
    // Stores calibratedDeltaLogit * roleWeight * pairReliability (pre-damping, pre-temperature)
    matchupMatrix: Float64Array;
    duoMatrix: Float64Array;
    blindRiskArray: Float64Array;
};

export type ShadowDraftResult = {
    totalLogit: number;
    totalRating: number;
    winrate: number;
    draftScore: number;
    netBaseLogit: number;
    netMatchupsLogit: number;
    netSynergyLogit: number;
    netBlindPickLogit: number;
    netMetaBonusLogit: number;
    breakdown: ScoreBreakdown;
};

export type CompiledMatchData = {
    count: number;
    blueSlots: Int32Array; // length count * 5
    redSlots: Int32Array; // length count * 5
    blueWin: Uint8Array; // length count
    pairCacheKey?: string;
    rawMatchupLogits?: Float64Array;
    rawSynergyLogits?: Float64Array;
};

export class ShadowEvaluator {
    readonly currentPatch: Dataset;
    readonly thirtyDays: Dataset;
    readonly currRoleTotals: RoleTotals;
    readonly currTierAvgWinrates: RoleTierAvgWinrates;

    readonly champKeys: string[];
    readonly champIndexByKey = new Map<string, number>();
    readonly slotCount: number;

    // Pre-extracted per-slot dataset numbers (length = slotCount)
    private readonly slotCurrWins: Float64Array;
    private readonly slotCurrGames: Float64Array;
    private readonly slotFullWins: Float64Array;
    private readonly slotFullGames: Float64Array;
    private readonly slotPickratePct: Float64Array;
    private readonly slotBanRate: Float64Array;
    private readonly slotTierAvg: Float64Array;

    private readonly pairCache = new Map<string, ShadowPairCacheEntry>();
    private readonly baseCache = new Map<
        string,
        { baseLogits: Float64Array; metaBonusLogits: Float64Array }
    >();

    constructor(currentPatch: Dataset, thirtyDays: Dataset) {
        this.currentPatch = currentPatch;
        this.thirtyDays = thirtyDays;
        this.currRoleTotals = getRoleTotals(currentPatch);
        this.currTierAvgWinrates = getRoleTierAvgWinrates(currentPatch);

        const keySet = new Set<string>([
            ...Object.keys(currentPatch.championData),
            ...Object.keys(thirtyDays.championData),
        ]);
        this.champKeys = Array.from(keySet).sort();
        this.champKeys.forEach((k, idx) => this.champIndexByKey.set(k, idx));
        this.slotCount = this.champKeys.length * ROLES.length;

        const fullTotals = getRoleTotals(thirtyDays);

        this.slotCurrWins = new Float64Array(this.slotCount);
        this.slotCurrGames = new Float64Array(this.slotCount);
        this.slotFullWins = new Float64Array(this.slotCount);
        this.slotFullGames = new Float64Array(this.slotCount);
        this.slotPickratePct = new Float64Array(this.slotCount);
        this.slotBanRate = new Float64Array(this.slotCount);
        this.slotTierAvg = new Float64Array(this.slotCount);

        for (let cIdx = 0; cIdx < this.champKeys.length; cIdx++) {
            const champKey = this.champKeys[cIdx]!;
            const currChamp = currentPatch.championData[champKey];
            const fullChamp = thirtyDays.championData[champKey];

            for (const role of ROLES) {
                const slot = cIdx * 5 + role;
                const currStats =
                    currChamp?.statsByRole[role] ?? defaultChampionRoleData();
                const fullStats =
                    fullChamp?.statsByRole[role] ?? defaultChampionRoleData();

                this.slotCurrWins[slot] = currStats.wins;
                this.slotCurrGames[slot] = currStats.games;
                this.slotFullWins[slot] = fullStats.wins;
                this.slotFullGames[slot] = fullStats.games;

                const pickratePct =
                    this.currRoleTotals[role] > 0 && currStats.games > 0
                        ? getChampionMatchPickratePct(
                              currStats.games,
                              this.currRoleTotals[role],
                          )
                        : getChampionMatchPickratePct(
                              fullStats.games,
                              fullTotals[role],
                          );

                const rawBan =
                    (currStats.games > 0
                        ? currStats.banRate
                        : fullStats.banRate) ?? 0;
                const banRate = Number.isFinite(rawBan)
                    ? Math.min(1, Math.max(0, rawBan))
                    : 0;

                this.slotPickratePct[slot] = pickratePct;
                this.slotBanRate[slot] = banRate;
                this.slotTierAvg[slot] = this.currTierAvgWinrates[role];
            }
        }
    }

    getSlotIndex(championKey: string, role: Role): number {
        const cIdx = this.champIndexByKey.get(championKey);
        if (cIdx === undefined) return -1;
        return cIdx * 5 + role;
    }

    private getPairCacheKey(cfg: ShadowConfig): string {
        return [
            cfg.pairSmallSamplePrior,
            cfg.pairReliabilityKLane,
            cfg.pairReliabilityKCross,
            cfg.useZeroSumCalibration ? 1 : 0,
            cfg.matchupRoleWeights.join(","),
            cfg.duoRoleWeights.join(","),
        ].join("|");
    }

    private getBaseCacheKey(cfg: ShadowConfig): string {
        return [
            cfg.basePriorGames,
            cfg.blend30DaysBase ? 1 : 0,
            cfg.blend30DaysPriorGames,
            cfg.usePickrateDamping ? 1 : 0,
            cfg.pickrateRefPct,
            cfg.pickrateExponent,
            cfg.trustSmoothingLogit,
            cfg.lowPickratePenalty,
            cfg.metaPresenceBonus,
            cfg.banPresenceWeight,
            cfg.metaGateCenterLogit,
            cfg.metaGatePrShiftLogit,
            cfg.metaGateWidthLogit,
        ].join("|");
    }

    getOrComputeBaseTables(cfg: ShadowConfig): {
        baseLogits: Float64Array;
        metaBonusLogits: Float64Array;
    } {
        const key = this.getBaseCacheKey(cfg);
        const cached = this.baseCache.get(key);
        if (cached) return cached;

        const baseLogits = new Float64Array(this.slotCount);
        const metaBonusLogits = new Float64Array(this.slotCount);

        for (let slot = 0; slot < this.slotCount; slot++) {
            const res = computeShadowBaseComponents(
                this.slotCurrWins[slot]!,
                this.slotCurrGames[slot]!,
                this.slotFullWins[slot]!,
                this.slotFullGames[slot]!,
                this.slotPickratePct[slot]!,
                cfg,
                this.slotTierAvg[slot]!,
                this.slotBanRate[slot]!,
            );
            baseLogits[slot] = res.totalBaseLogit;
            metaBonusLogits[slot] = res.metaBonusLogit;
        }

        const entry = { baseLogits, metaBonusLogits };
        if (this.baseCache.size > 64) {
            this.baseCache.clear();
        }
        this.baseCache.set(key, entry);
        return entry;
    }

    getOrComputePairCache(cfg: ShadowConfig): ShadowPairCacheEntry {
        const key = this.getPairCacheKey(cfg);
        const cached = this.pairCache.get(key);
        if (cached) return cached;

        const fullDataset = this.thirtyDays;
        const fullRoleTotals = getRoleTotals(fullDataset);
        const fullTierAvgWinrates = getRoleTierAvgWinrates(fullDataset);
        const tierLogits = {
            [Role.Top]: logit(fullTierAvgWinrates[Role.Top]),
            [Role.Jungle]: logit(fullTierAvgWinrates[Role.Jungle]),
            [Role.Middle]: logit(fullTierAvgWinrates[Role.Middle]),
            [Role.Bottom]: logit(fullTierAvgWinrates[Role.Bottom]),
            [Role.Support]: logit(fullTierAvgWinrates[Role.Support]),
        };

        const matchupOffsets = new Map<string, Record<Role, number>>();
        const duoOffsets = new Map<string, Record<Role, number>>();
        const blindPickRisk = new Map<string, Record<Role, number>>();

        type DirectLanePair = {
            opponent: ActiveEntry;
            shrunkDelta: number;
            rel: number;
            games: number;
        };

        type ActiveEntry = {
            championKey: string;
            role: Role;
            slotIdx: number;
            prob: number;
            rawPrPct: number;
            effectivePrPct: number;
            tierLogit: number;
            baseLogit: number;
            rawMatchupBias: number;
            rawDuoBias: number;
            matchupWeightSum: number;
            duoWeightSum: number;
            directLanePairs: DirectLanePair[];
            coverage: number;
            rawBlindRisk: number;
        };

        const activeEntries: ActiveEntry[] = [];
        const entriesByRole: Record<Role, ActiveEntry[]> = {
            [Role.Top]: [],
            [Role.Jungle]: [],
            [Role.Middle]: [],
            [Role.Bottom]: [],
            [Role.Support]: [],
        };
        const entryLookup = new Map<
            string,
            Record<Role, ActiveEntry | undefined>
        >();

        for (const [championKey, champion] of Object.entries(
            fullDataset.championData,
        )) {
            const byRole: Record<Role, ActiveEntry | undefined> = {
                [Role.Top]: undefined,
                [Role.Jungle]: undefined,
                [Role.Middle]: undefined,
                [Role.Bottom]: undefined,
                [Role.Support]: undefined,
            };
            entryLookup.set(championKey, byRole);
            matchupOffsets.set(championKey, defaultRoleRecord());
            duoOffsets.set(championKey, defaultRoleRecord());
            blindPickRisk.set(championKey, defaultRoleRecord());

            for (const role of ROLES) {
                const stats = champion.statsByRole[role];
                const roleTotal = fullRoleTotals[role];
                if (!stats || stats.games <= 0 || roleTotal <= 0) continue;

                const prob = stats.games / roleTotal;
                const rawPrPct = prob * 200;
                const banRate = Math.min(1, Math.max(0, stats.banRate ?? 0));
                const effectivePrPct = rawPrPct / Math.max(0.15, 1 - banRate);
                const tierLogit = tierLogits[role];

                const entry: ActiveEntry = {
                    championKey,
                    role,
                    slotIdx: this.getSlotIndex(championKey, role),
                    prob,
                    rawPrPct,
                    effectivePrPct,
                    tierLogit,
                    baseLogit: logit(stats.wins / stats.games) - tierLogit,
                    rawMatchupBias: 0,
                    rawDuoBias: 0,
                    matchupWeightSum: 0,
                    duoWeightSum: 0,
                    directLanePairs: [],
                    coverage: 1,
                    rawBlindRisk: 0,
                };
                byRole[role] = entry;
                entriesByRole[role].push(entry);
                activeEntries.push(entry);
            }
        }

        const kLane = cfg.pairReliabilityKLane;
        const kCross = cfg.pairReliabilityKCross;
        const smallSamplePrior = cfg.pairSmallSamplePrior;

        for (const a of activeEntries) {
            const statsA =
                fullDataset.championData[a.championKey]?.statsByRole[a.role];
            if (!statsA) continue;

            let mSum = 0;
            let mWeight = 0;
            for (const er of ROLES) {
                const isDirectLane = er === a.role;
                for (const b of entriesByRole[er]) {
                    if (isDirectLane && b.championKey === a.championKey) continue;
                    if (b.championKey === a.championKey) continue;

                    const m1 = statsA.matchup?.[er]?.[b.championKey];
                    const m2 =
                        fullDataset.championData[b.championKey]?.statsByRole[er]
                            ?.matchup?.[a.role]?.[a.championKey];
                    const { delta, games } = computePooledMatchupDeltaLogit(
                        m1?.wins ?? 0,
                        m1?.games ?? 0,
                        m2?.wins ?? 0,
                        m2?.games ?? 0,
                        a.baseLogit,
                        b.baseLogit,
                        a.tierLogit,
                        b.tierLogit,
                        smallSamplePrior,
                    );

                    const rel = getPairReliability(
                        games,
                        isDirectLane,
                        kLane,
                        kCross,
                    );
                    const shrunkDelta = delta * rel;

                    if (isDirectLane) {
                        a.directLanePairs.push({
                            opponent: b,
                            shrunkDelta,
                            rel,
                            games,
                        });
                    }

                    if (games > 0 && rel > 0) {
                        const pairWeight = b.prob * rel;
                        mSum += pairWeight * delta;
                        mWeight += pairWeight;
                    }
                }
            }
            a.rawMatchupBias = mWeight > 0 ? mSum / mWeight : 0;
            a.matchupWeightSum = mWeight;

            let dSum = 0;
            let dWeight = 0;
            for (const ar of ROLES) {
                if (ar === a.role) continue;
                const allySynergies = statsA.synergy?.[ar];
                if (!allySynergies) continue;

                const isBotDuo = isDirectDuoPair(a.role, ar);
                for (const [ak, d1] of Object.entries(allySynergies)) {
                    if (ak === a.championKey) continue;
                    const b = entryLookup.get(ak)?.[ar];
                    if (!b) continue;

                    const d2 =
                        fullDataset.championData[ak]?.statsByRole[ar]?.synergy?.[
                            a.role
                        ]?.[a.championKey];
                    const { delta, games } = computePooledDuoDeltaLogit(
                        d1?.wins ?? 0,
                        d1?.games ?? 0,
                        d2?.wins ?? 0,
                        d2?.games ?? 0,
                        a.baseLogit,
                        b.baseLogit,
                        a.tierLogit,
                        b.tierLogit,
                        smallSamplePrior,
                    );
                    if (games <= 0) continue;

                    const rel = getPairReliability(games, isBotDuo, kLane, kCross);
                    if (rel > 0) {
                        const pairWeight = b.prob * rel;
                        dSum += pairWeight * delta;
                        dWeight += pairWeight;
                    }
                }
            }
            a.rawDuoBias = dWeight > 0 ? dSum / dWeight : 0;
            a.duoWeightSum = dWeight;
        }

        const mOff = new Map<ActiveEntry, number>();
        const dOff = new Map<ActiveEntry, number>();

        if (cfg.useZeroSumCalibration) {
            for (const a of activeEntries) {
                mOff.set(a, a.rawMatchupBias);
                dOff.set(a, a.rawDuoBias * 0.5);
            }

            const roleProbSum = defaultRoleRecord();
            for (const a of activeEntries) {
                roleProbSum[a.role] += a.prob;
            }
            const totalProbSum = ROLES.reduce<number>(
                (sum, r) => sum + roleProbSum[r],
                0,
            );

            for (let iter = 0; iter < 5; iter++) {
                const mRoleWeightedSum = defaultRoleRecord();
                const dRoleWeightedSum = defaultRoleRecord();
                for (const a of activeEntries) {
                    mRoleWeightedSum[a.role] += a.prob * (mOff.get(a) ?? 0);
                    dRoleWeightedSum[a.role] += a.prob * (dOff.get(a) ?? 0);
                }

                const totalMWeighted = ROLES.reduce<number>(
                    (sum, r) => sum + mRoleWeightedSum[r],
                    0,
                );
                const totalDWeighted = ROLES.reduce<number>(
                    (sum, r) => sum + dRoleWeightedSum[r],
                    0,
                );

                const mGlobalMean =
                    totalProbSum > 0 ? totalMWeighted / totalProbSum : 0;

                const nextM = new Map<ActiveEntry, number>();
                const nextD = new Map<ActiveEntry, number>();

                for (const a of activeEntries) {
                    if (a.matchupWeightSum > 0) {
                        const curM = mOff.get(a) ?? 0;
                        const otherMProb = totalProbSum - a.prob;
                        const avgOtherM =
                            otherMProb > 0
                                ? (totalMWeighted - a.prob * curM) / otherMProb
                                : 0;
                        const mResidual = a.rawMatchupBias - curM + avgOtherM;
                        nextM.set(
                            a,
                            curM + 0.5 * mResidual - 0.5 * mGlobalMean,
                        );
                    } else {
                        nextM.set(a, 0);
                    }

                    if (a.duoWeightSum > 0) {
                        const curD = dOff.get(a) ?? 0;
                        const otherDProb =
                            totalProbSum - roleProbSum[a.role];
                        const avgOtherD =
                            otherDProb > 0
                                ? (totalDWeighted -
                                      dRoleWeightedSum[a.role]) /
                                  otherDProb
                                : 0;
                        const dResidual = a.rawDuoBias - curD - avgOtherD;
                        nextD.set(a, curD + 0.5 * dResidual);
                    } else {
                        nextD.set(a, 0);
                    }
                }

                for (const a of activeEntries) {
                    mOff.set(a, nextM.get(a) ?? 0);
                    dOff.set(a, nextD.get(a) ?? 0);
                }
            }
        }

        for (const a of activeEntries) {
            const offsetA = cfg.useZeroSumCalibration ? (mOff.get(a) ?? 0) : 0;
            matchupOffsets.get(a.championKey)![a.role] = offsetA;
            duoOffsets.get(a.championKey)![a.role] = cfg.useZeroSumCalibration
                ? (dOff.get(a) ?? 0)
                : 0;

            let covNum = 0;
            let covDen = 0;
            const counterSamples: { loss: number; weight: number }[] = [];

            for (const {
                opponent,
                shrunkDelta,
                rel,
                games,
            } of a.directLanePairs) {
                const oppWeight =
                    opponent.effectivePrPct > 0
                        ? opponent.effectivePrPct
                        : opponent.prob * 200;
                covDen += oppWeight;
                covNum += oppWeight * rel;

                if (games > 0) {
                    const offsetB = cfg.useZeroSumCalibration
                        ? (mOff.get(opponent) ?? 0)
                        : 0;
                    const calibratedDelta =
                        shrunkDelta - rel * (offsetA - offsetB);
                    counterSamples.push({
                        loss: Math.max(0, -calibratedDelta),
                        weight: oppWeight,
                    });
                }
            }

            a.coverage = covDen > 0 ? covNum / covDen : 1;
            a.rawBlindRisk = computeWeightedCvar(
                counterSamples,
                BLIND_PICK_TAIL_FRACTION,
            );
        }

        const blindRiskArray = new Float64Array(this.slotCount);
        for (const role of ROLES) {
            const inRole = entriesByRole[role];
            if (inRole.length === 0) continue;

            const wellSampled = inRole.filter(
                (e) => e.rawPrPct >= WELL_SAMPLED_MIN_PR_PCT,
            );
            const baselinePool = wellSampled.length > 0 ? wellSampled : inRole;
            const roleAvgBlindPickRisk =
                baselinePool.reduce((sum, e) => sum + e.rawBlindRisk, 0) /
                baselinePool.length;

            for (const a of inRole) {
                const effectiveBlindPickRisk =
                    a.coverage * a.rawBlindRisk +
                    (1 - a.coverage) * (1.1 * roleAvgBlindPickRisk);
                blindPickRisk.get(a.championKey)![role] =
                    effectiveBlindPickRisk;
                if (a.slotIdx >= 0) {
                    blindRiskArray[a.slotIdx] = effectiveBlindPickRisk;
                }
            }
        }

        // Precompute flat S * S calibrated matchup & duo interaction matrices
        const S = this.slotCount;
        const matchupMatrix = new Float64Array(S * S);
        const duoMatrix = new Float64Array(S * S);

        for (let slotA = 0; slotA < S; slotA++) {
            const cIdxA = Math.floor(slotA / 5);
            const roleA = (slotA % 5) as Role;
            const keyA = this.champKeys[cIdxA]!;
            const statsA = getStats(fullDataset, keyA, roleA);
            const tierLogitA = tierLogits[roleA];
            const baseLogitA =
                statsA.games > 0
                    ? logit(statsA.wins / statsA.games) - tierLogitA
                    : 0;
            const mOffsetA = matchupOffsets.get(keyA)?.[roleA] ?? 0;
            const dOffsetA = duoOffsets.get(keyA)?.[roleA] ?? 0;

            for (let slotB = 0; slotB < S; slotB++) {
                const cIdxB = Math.floor(slotB / 5);
                const roleB = (slotB % 5) as Role;
                const keyB = this.champKeys[cIdxB]!;
                const statsB = getStats(fullDataset, keyB, roleB);
                const tierLogitB = tierLogits[roleB];
                const baseLogitB =
                    statsB.games > 0
                        ? logit(statsB.wins / statsB.games) - tierLogitB
                        : 0;

                // Matchup term (A vs B)
                const m1 = getStats(
                    fullDataset,
                    keyA,
                    roleA,
                    "matchup",
                    roleB,
                    keyB,
                );
                const m2 = getStats(
                    fullDataset,
                    keyB,
                    roleB,
                    "matchup",
                    roleA,
                    keyA,
                );
                const mPooled = computePooledMatchupDeltaLogit(
                    m1.wins,
                    m1.games,
                    m2.wins,
                    m2.games,
                    baseLogitA,
                    baseLogitB,
                    tierLogitA,
                    tierLogitB,
                    smallSamplePrior,
                );
                const mOffsetB = matchupOffsets.get(keyB)?.[roleB] ?? 0;
                const mCalDelta = mPooled.delta - mOffsetA + mOffsetB;
                const mWeight =
                    getParamMatchupRoleWeight(
                        roleA,
                        roleB,
                        cfg.matchupRoleWeights,
                    ) *
                    getPairReliability(
                        mPooled.games,
                        isDirectMatchupPair(roleA, roleB),
                        kLane,
                        kCross,
                    );
                matchupMatrix[slotA * S + slotB] = mCalDelta * mWeight;

                // Duo term (A + B)
                if (roleA < roleB) {
                    const d1 = getStats(
                        fullDataset,
                        keyA,
                        roleA,
                        "duo",
                        roleB,
                        keyB,
                    );
                    const d2 = getStats(
                        fullDataset,
                        keyB,
                        roleB,
                        "duo",
                        roleA,
                        keyA,
                    );
                    const dPooled = computePooledDuoDeltaLogit(
                        d1.wins,
                        d1.games,
                        d2.wins,
                        d2.games,
                        baseLogitA,
                        baseLogitB,
                        tierLogitA,
                        tierLogitB,
                        smallSamplePrior,
                    );
                    const dOffsetB = duoOffsets.get(keyB)?.[roleB] ?? 0;
                    const dCalDelta = dPooled.delta - dOffsetA - dOffsetB;
                    const dWeight =
                        getParamDuoRoleWeight(roleA, roleB, cfg.duoRoleWeights) *
                        getPairReliability(
                            dPooled.games,
                            isDirectDuoPair(roleA, roleB),
                            kLane,
                            kCross,
                        );
                    const val = dCalDelta * dWeight;
                    duoMatrix[slotA * S + slotB] = val;
                    duoMatrix[slotB * S + slotA] = val;
                }
            }
        }

        const entry: ShadowPairCacheEntry = {
            key,
            fullRoleTotals,
            fullTierAvgWinrates,
            matchupOffsets,
            duoOffsets,
            blindPickRisk,
            matchupMatrix,
            duoMatrix,
            blindRiskArray,
        };
        if (this.pairCache.size > 16) {
            this.pairCache.clear();
        }
        this.pairCache.set(key, entry);
        return entry;
    }

    /**
     * Evaluates a single draft (any size: 1v1, partial, or 5v5) with exact
     * IEEE-754 arithmetic alignment to `analyzeDraft`.
     */
    evaluateDraft(
        team: Map<Role, string>,
        enemy: Map<Role, string>,
        cfg: ShadowConfig,
    ): ShadowDraftResult {
        const pairCache = this.getOrComputePairCache(cfg);
        const { baseLogits, metaBonusLogits } = this.getOrComputeBaseTables(cfg);
        const S = this.slotCount;
        const effectiveDamping = getEffectiveInteractionDamping(
            cfg.interactionDamping,
            team.size,
            enemy.size,
        );
        const temp = cfg.temperature;

        let allyBaseRating = 0;
        let enemyBaseRating = 0;
        let allyBlindRating = 0;
        let enemyBlindRating = 0;
        let allyMetaBonus = 0;
        let enemyMetaBonus = 0;

        for (const [role, championKey] of team) {
            const slot = this.getSlotIndex(championKey, role);
            const baseLogit =
                slot >= 0
                    ? baseLogits[slot]!
                    : computeShadowBaseComponents(
                          0,
                          0,
                          0,
                          0,
                          0,
                          cfg,
                          this.currTierAvgWinrates[role],
                          0,
                      ).totalBaseLogit;
            allyBaseRating += logitToCalibratedRating(baseLogit, temp);
            if (slot >= 0) {
                allyMetaBonus += metaBonusLogits[slot]!;
            }

            const isLaneMatched = enemy.has(role);
            const rawBlind =
                isLaneMatched || slot < 0
                    ? 0
                    : (pairCache.blindRiskArray[slot] ?? 0);
            allyBlindRating += logitToCalibratedRating(
                -cfg.blindPickRiskWeight * rawBlind,
                temp,
            );
        }

        for (const [role, championKey] of enemy) {
            const slot = this.getSlotIndex(championKey, role);
            const baseLogit =
                slot >= 0
                    ? baseLogits[slot]!
                    : computeShadowBaseComponents(
                          0,
                          0,
                          0,
                          0,
                          0,
                          cfg,
                          this.currTierAvgWinrates[role],
                          0,
                      ).totalBaseLogit;
            enemyBaseRating += logitToCalibratedRating(baseLogit, temp);
            if (slot >= 0) {
                enemyMetaBonus += metaBonusLogits[slot]!;
            }

            const isLaneMatched = team.has(role);
            const rawBlind =
                isLaneMatched || slot < 0
                    ? 0
                    : (pairCache.blindRiskArray[slot] ?? 0);
            enemyBlindRating += logitToCalibratedRating(
                -cfg.blindPickRiskWeight * rawBlind,
                temp,
            );
        }

        const computeDuoRatingSum = (t: Map<Role, string>) => {
            const entries = Array.from(t.entries()).sort((a, b) => a[0] - b[0]);
            let sum = 0;
            for (let i = 0; i < entries.length; i++) {
                for (let j = i + 1; j < entries.length; j++) {
                    const [rA, kA] = entries[i]!;
                    const [rB, kB] = entries[j]!;
                    const sA = this.getSlotIndex(kA, rA);
                    const sB = this.getSlotIndex(kB, rB);
                    let calWeighted = 0;
                    if (sA >= 0 && sB >= 0) {
                        calWeighted = pairCache.duoMatrix[sA * S + sB]!;
                    } else {
                        // Exact fallback when a champion is completely absent from both datasets
                        const tierA = logit(pairCache.fullTierAvgWinrates[rA]);
                        const tierB = logit(pairCache.fullTierAvgWinrates[rB]);
                        const { delta, games } = computePooledDuoDeltaLogit(
                            0,
                            0,
                            0,
                            0,
                            0,
                            0,
                            tierA,
                            tierB,
                            cfg.pairSmallSamplePrior,
                        );
                        const offA =
                            pairCache.duoOffsets.get(kA)?.[rA] ?? 0;
                        const offB =
                            pairCache.duoOffsets.get(kB)?.[rB] ?? 0;
                        const weight =
                            getParamDuoRoleWeight(rA, rB, cfg.duoRoleWeights) *
                            getPairReliability(
                                games,
                                isDirectDuoPair(rA, rB),
                                cfg.pairReliabilityKLane,
                                cfg.pairReliabilityKCross,
                            );
                        calWeighted = (delta - offA - offB) * weight;
                    }
                    sum += logitToCalibratedRating(
                        calWeighted * effectiveDamping,
                        temp,
                    );
                }
            }
            return sum;
        };

        const allyDuoRating = computeDuoRatingSum(team);
        const enemyDuoRating = computeDuoRatingSum(enemy);

        let matchupRatingSum = 0;
        for (const [rA, kA] of team) {
            for (const [rB, kB] of enemy) {
                const sA = this.getSlotIndex(kA, rA);
                const sB = this.getSlotIndex(kB, rB);
                let calWeighted = 0;
                if (sA >= 0 && sB >= 0) {
                    calWeighted = pairCache.matchupMatrix[sA * S + sB]!;
                } else {
                    const tierA = logit(pairCache.fullTierAvgWinrates[rA]);
                    const tierB = logit(pairCache.fullTierAvgWinrates[rB]);
                    const { delta, games } = computePooledMatchupDeltaLogit(
                        0,
                        0,
                        0,
                        0,
                        0,
                        0,
                        tierA,
                        tierB,
                        cfg.pairSmallSamplePrior,
                    );
                    const offA = pairCache.matchupOffsets.get(kA)?.[rA] ?? 0;
                    const offB = pairCache.matchupOffsets.get(kB)?.[rB] ?? 0;
                    const weight =
                        getParamMatchupRoleWeight(
                            rA,
                            rB,
                            cfg.matchupRoleWeights,
                        ) *
                        getPairReliability(
                            games,
                            isDirectMatchupPair(rA, rB),
                            cfg.pairReliabilityKLane,
                            cfg.pairReliabilityKCross,
                        );
                    calWeighted = (delta - offA + offB) * weight;
                }
                matchupRatingSum += logitToCalibratedRating(
                    calWeighted * effectiveDamping,
                    temp,
                );
            }
        }

        const netBaseLogit =
            cfg.baseWeight * ratingToLogit(allyBaseRating - enemyBaseRating);
        const netSynergyLogit =
            cfg.synergyWeight * ratingToLogit(allyDuoRating - enemyDuoRating);
        const netMatchupsLogit =
            cfg.matchupWeight * ratingToLogit(matchupRatingSum);
        const netBlindPickLogit =
            cfg.blindPickWeight * ratingToLogit(allyBlindRating - enemyBlindRating);

        const totalLogit =
            netBaseLogit +
            netSynergyLogit +
            netMatchupsLogit +
            netBlindPickLogit +
            cfg.blueSideOffsetLogit;

        const totalRating = logitToRating(totalLogit);
        const winrate = sigmoid(totalLogit);
        const draftScore = winrate * 100;
        const deltaScore = draftScore - 50;
        const secantScale =
            Math.abs(totalLogit) > 1e-9 ? deltaScore / totalLogit : 25;

        return {
            totalLogit,
            totalRating,
            winrate,
            draftScore,
            netBaseLogit,
            netMatchupsLogit,
            netSynergyLogit,
            netBlindPickLogit,
            netMetaBonusLogit:
                cfg.baseWeight * temp * (allyMetaBonus - enemyMetaBonus),
            breakdown: {
                base: netBaseLogit * secantScale,
                matchups: netMatchupsLogit * secantScale,
                synergy: netSynergyLogit * secantScale,
                blindPick: netBlindPickLogit * secantScale,
            },
        };
    }

    compileMatches(matches: readonly StoredMatch[]): CompiledMatchData {
        const count = matches.length;
        const blueSlots = new Int32Array(count * 5);
        const redSlots = new Int32Array(count * 5);
        const blueWin = new Uint8Array(count);

        for (let i = 0; i < count; i++) {
            const m = matches[i]!;
            blueWin[i] = m.blueWin;
            const offset = i * 5;
            for (const role of ROLES) {
                blueSlots[offset + role] = this.getSlotIndex(
                    m.blueLineup[role],
                    role,
                );
                redSlots[offset + role] = this.getSlotIndex(
                    m.redLineup[role],
                    role,
                );
            }
        }

        return {
            count,
            blueSlots,
            redSlots,
            blueWin,
        };
    }

    private ensureCompiledPairSums(
        compiled: CompiledMatchData,
        cfg: ShadowConfig,
    ) {
        const pairKey = this.getPairCacheKey(cfg);
        if (
            compiled.pairCacheKey === pairKey &&
            compiled.rawMatchupLogits &&
            compiled.rawSynergyLogits
        ) {
            return;
        }

        const pairCache = this.getOrComputePairCache(cfg);
        const S = this.slotCount;
        const mMat = pairCache.matchupMatrix;
        const dMat = pairCache.duoMatrix;
        const count = compiled.count;
        const blue = compiled.blueSlots;
        const red = compiled.redSlots;

        const rawMatchupLogits = new Float64Array(count);
        const rawSynergyLogits = new Float64Array(count);

        for (let m = 0; m < count; m++) {
            const off = m * 5;
            const b0 = blue[off]!;
            const b1 = blue[off + 1]!;
            const b2 = blue[off + 2]!;
            const b3 = blue[off + 3]!;
            const b4 = blue[off + 4]!;

            const r0 = red[off]!;
            const r1 = red[off + 1]!;
            const r2 = red[off + 2]!;
            const r3 = red[off + 3]!;
            const r4 = red[off + 4]!;

            let mSum = 0;
            const bArr = [b0, b1, b2, b3, b4];
            const rArr = [r0, r1, r2, r3, r4];
            for (let i = 0; i < 5; i++) {
                const si = bArr[i]!;
                if (si < 0) continue;
                const row = si * S;
                for (let j = 0; j < 5; j++) {
                    const sj = rArr[j]!;
                    if (sj >= 0) {
                        mSum += mMat[row + sj]!;
                    }
                }
            }
            rawMatchupLogits[m] = mSum;

            let allySyn = 0;
            let enemySyn = 0;
            for (let i = 0; i < 5; i++) {
                const bi = bArr[i]!;
                const ri = rArr[i]!;
                for (let j = i + 1; j < 5; j++) {
                    const bj = bArr[j]!;
                    const rj = rArr[j]!;
                    if (bi >= 0 && bj >= 0) {
                        allySyn += dMat[bi * S + bj]!;
                    }
                    if (ri >= 0 && rj >= 0) {
                        enemySyn += dMat[ri * S + rj]!;
                    }
                }
            }
            rawSynergyLogits[m] = allySyn - enemySyn;
        }

        compiled.pairCacheKey = pairKey;
        compiled.rawMatchupLogits = rawMatchupLogits;
        compiled.rawSynergyLogits = rawSynergyLogits;
    }

    /**
     * Ultra-fast batch prediction for full 5v5 matches (< 15ms for 50,000 matches).
     * Note: in complete 5v5 drafts, every lane is matched so blindPick is 0.
     */
    predictBatchCompiled(
        compiled: CompiledMatchData,
        cfg: ShadowConfig,
        outProbs?: Float64Array,
        outLogits?: Float64Array,
    ): {
        probs: Float64Array;
        logits: Float64Array;
        metaBonusDeltas: Float64Array;
    } {
        this.ensureCompiledPairSums(compiled, cfg);
        const { baseLogits, metaBonusLogits } = this.getOrComputeBaseTables(cfg);

        const count = compiled.count;
        const probs = outProbs ?? new Float64Array(count);
        const logits = outLogits ?? new Float64Array(count);
        const metaBonusDeltas = new Float64Array(count);

        const blue = compiled.blueSlots;
        const red = compiled.redSlots;
        const rawMatchups = compiled.rawMatchupLogits!;
        const rawSynergy = compiled.rawSynergyLogits!;

        // 5v5 effective damping: (5 + 5 - 1 - 1) / 8 = 1.0 => interactionDamping
        const effectiveDamping = cfg.interactionDamping;
        const temp = cfg.temperature;
        const baseScale = cfg.baseWeight * temp;
        const matchupScale = cfg.matchupWeight * effectiveDamping * temp;
        const synergyScale = cfg.synergyWeight * effectiveDamping * temp;
        const sideOffset = cfg.blueSideOffsetLogit;

        const fallbackBase = [0, 1, 2, 3, 4].map((r) =>
            computeShadowBaseComponents(
                0,
                0,
                0,
                0,
                0,
                cfg,
                this.currTierAvgWinrates[r as Role],
                0,
            ),
        );

        for (let m = 0; m < count; m++) {
            const off = m * 5;
            const b0 = blue[off]!;
            const b1 = blue[off + 1]!;
            const b2 = blue[off + 2]!;
            const b3 = blue[off + 3]!;
            const b4 = blue[off + 4]!;

            const r0 = red[off]!;
            const r1 = red[off + 1]!;
            const r2 = red[off + 2]!;
            const r3 = red[off + 3]!;
            const r4 = red[off + 4]!;

            const allyBase =
                (b0 >= 0 ? baseLogits[b0]! : fallbackBase[0]!.totalBaseLogit) +
                (b1 >= 0 ? baseLogits[b1]! : fallbackBase[1]!.totalBaseLogit) +
                (b2 >= 0 ? baseLogits[b2]! : fallbackBase[2]!.totalBaseLogit) +
                (b3 >= 0 ? baseLogits[b3]! : fallbackBase[3]!.totalBaseLogit) +
                (b4 >= 0 ? baseLogits[b4]! : fallbackBase[4]!.totalBaseLogit);
            const enemyBase =
                (r0 >= 0 ? baseLogits[r0]! : fallbackBase[0]!.totalBaseLogit) +
                (r1 >= 0 ? baseLogits[r1]! : fallbackBase[1]!.totalBaseLogit) +
                (r2 >= 0 ? baseLogits[r2]! : fallbackBase[2]!.totalBaseLogit) +
                (r3 >= 0 ? baseLogits[r3]! : fallbackBase[3]!.totalBaseLogit) +
                (r4 >= 0 ? baseLogits[r4]! : fallbackBase[4]!.totalBaseLogit);

            const allyMeta =
                (b0 >= 0 ? metaBonusLogits[b0]! : fallbackBase[0]!.metaBonusLogit) +
                (b1 >= 0 ? metaBonusLogits[b1]! : fallbackBase[1]!.metaBonusLogit) +
                (b2 >= 0 ? metaBonusLogits[b2]! : fallbackBase[2]!.metaBonusLogit) +
                (b3 >= 0 ? metaBonusLogits[b3]! : fallbackBase[3]!.metaBonusLogit) +
                (b4 >= 0 ? metaBonusLogits[b4]! : fallbackBase[4]!.metaBonusLogit);
            const enemyMeta =
                (r0 >= 0 ? metaBonusLogits[r0]! : fallbackBase[0]!.metaBonusLogit) +
                (r1 >= 0 ? metaBonusLogits[r1]! : fallbackBase[1]!.metaBonusLogit) +
                (r2 >= 0 ? metaBonusLogits[r2]! : fallbackBase[2]!.metaBonusLogit) +
                (r3 >= 0 ? metaBonusLogits[r3]! : fallbackBase[3]!.metaBonusLogit) +
                (r4 >= 0 ? metaBonusLogits[r4]! : fallbackBase[4]!.metaBonusLogit);

            const z =
                baseScale * (allyBase - enemyBase) +
                matchupScale * rawMatchups[m]! +
                synergyScale * rawSynergy[m]! +
                sideOffset;

            logits[m] = z;
            probs[m] = sigmoid(z);
            metaBonusDeltas[m] = baseScale * (allyMeta - enemyMeta);
        }

        return { probs, logits, metaBonusDeltas };
    }

    /**
     * Evaluates objective (Log-Loss or Brier) directly on compiled matches
     * without allocating new Float64Arrays on each optimizer iteration.
     */
    evaluateLossCompiled(
        compiled: CompiledMatchData,
        cfg: ShadowConfig,
        objective: "logloss" | "brier" = "logloss",
    ): number {
        this.ensureCompiledPairSums(compiled, cfg);
        const { baseLogits } = this.getOrComputeBaseTables(cfg);

        const count = compiled.count;
        if (count === 0) return 0;

        const blue = compiled.blueSlots;
        const red = compiled.redSlots;
        const blueWin = compiled.blueWin;
        const rawMatchups = compiled.rawMatchupLogits!;
        const rawSynergy = compiled.rawSynergyLogits!;

        const effectiveDamping = cfg.interactionDamping;
        const temp = cfg.temperature;
        const baseScale = cfg.baseWeight * temp;
        const matchupScale = cfg.matchupWeight * effectiveDamping * temp;
        const synergyScale = cfg.synergyWeight * effectiveDamping * temp;
        const sideOffset = cfg.blueSideOffsetLogit;

        const fallbackBase = [0, 1, 2, 3, 4].map(
            (r) =>
                computeShadowBaseComponents(
                    0,
                    0,
                    0,
                    0,
                    0,
                    cfg,
                    this.currTierAvgWinrates[r as Role],
                    0,
                ).totalBaseLogit,
        );

        let lossSum = 0;
        for (let m = 0; m < count; m++) {
            const off = m * 5;
            const b0 = blue[off]!;
            const b1 = blue[off + 1]!;
            const b2 = blue[off + 2]!;
            const b3 = blue[off + 3]!;
            const b4 = blue[off + 4]!;

            const r0 = red[off]!;
            const r1 = red[off + 1]!;
            const r2 = red[off + 2]!;
            const r3 = red[off + 3]!;
            const r4 = red[off + 4]!;

            const allyBase =
                (b0 >= 0 ? baseLogits[b0]! : fallbackBase[0]!) +
                (b1 >= 0 ? baseLogits[b1]! : fallbackBase[1]!) +
                (b2 >= 0 ? baseLogits[b2]! : fallbackBase[2]!) +
                (b3 >= 0 ? baseLogits[b3]! : fallbackBase[3]!) +
                (b4 >= 0 ? baseLogits[b4]! : fallbackBase[4]!);
            const enemyBase =
                (r0 >= 0 ? baseLogits[r0]! : fallbackBase[0]!) +
                (r1 >= 0 ? baseLogits[r1]! : fallbackBase[1]!) +
                (r2 >= 0 ? baseLogits[r2]! : fallbackBase[2]!) +
                (r3 >= 0 ? baseLogits[r3]! : fallbackBase[3]!) +
                (r4 >= 0 ? baseLogits[r4]! : fallbackBase[4]!);

            const z =
                baseScale * (allyBase - enemyBase) +
                matchupScale * rawMatchups[m]! +
                synergyScale * rawSynergy[m]! +
                sideOffset;

            const pRaw = sigmoid(z);
            const y = blueWin[m]!;
            if (objective === "brier") {
                const diff = pRaw - y;
                lossSum += diff * diff;
            } else {
                const p = Math.min(1 - 1e-15, Math.max(1e-15, pRaw));
                lossSum -= y === 1 ? Math.log(p) : Math.log(1 - p);
            }
        }

        return lossSum / count;
    }
}

export function lineupsToMaps(blueLineup: RoleLineup, redLineup: RoleLineup) {
    const blue = new Map<Role, string>();
    const red = new Map<Role, string>();
    for (const role of ROLES) {
        if (blueLineup[role]) blue.set(role, blueLineup[role]);
        if (redLineup[role]) red.set(role, redLineup[role]);
    }
    return { blue, red };
}
