import { logit, sigmoid } from "../core-bridge";

const PROB_EPS = 1e-15;
export const Z_SCORE_95 = 1.959963984540054;

export function clampProb(p: number): number {
    if (!Number.isFinite(p)) return 0.5;
    return Math.min(1 - PROB_EPS, Math.max(PROB_EPS, p));
}

export type WilsonInterval = {
    rate: number;
    lower: number;
    upper: number;
    successes: number;
    total: number;
};

export function wilsonScoreInterval(
    successes: number,
    total: number,
    z = Z_SCORE_95,
): WilsonInterval {
    if (total <= 0) {
        return { rate: 0, lower: 0, upper: 0, successes: 0, total: 0 };
    }
    const pHat = Math.min(1, Math.max(0, successes / total));
    const z2 = z * z;
    const denom = 1 + z2 / total;
    const center = (pHat + z2 / (2 * total)) / denom;
    const margin =
        (z * Math.sqrt((pHat * (1 - pHat)) / total + z2 / (4 * total * total))) /
        denom;

    return {
        rate: pHat,
        lower: Math.max(0, center - margin),
        upper: Math.min(1, center + margin),
        successes,
        total,
    };
}

export type ReliabilityBin = {
    binIndex: number;
    lower: number;
    upper: number;
    count: number;
    meanPred: number;
    empiricalWinrate: number;
    absGap: number;
};

export type FixedCalibrationBucket = {
    label: string;
    minPct: number;
    maxPct: number;
    n: number;
    wins: number;
    meanPred: number;
    empiricalWinrate: number;
    diff: number; // empiricalWinrate - meanPred
    wilsonLower: number;
    wilsonUpper: number;
};

export type EvaluationMetrics = {
    n: number;
    positiveCount: number;
    baseRate: number;
    meanPred: number;
    logLoss: number;
    brier: number;
    bssVsCoinflip: number;
    bssVsSideOnly: number;
    rocAuc: number;
    accuracy: number;
    accuracyWilsonLower: number;
    accuracyWilsonUpper: number;
    ece: number;
    mce: number;
    calibrationIntercept: number;
    calibrationSlope: number;
    calibrationSlopeIdentifiable: boolean;
    reliabilityBins: ReliabilityBin[];
};

export function computeRocAuc(
    probs: ArrayLike<number>,
    outcomes: ArrayLike<number>,
): number {
    const n = probs.length;
    if (n === 0) return 0.5;

    let posTotal = 0;
    let negTotal = 0;
    const items: { p: number; y: number }[] = new Array(n);

    for (let i = 0; i < n; i++) {
        const y = outcomes[i]!;
        if (y === 1) posTotal++;
        else negTotal++;
        items[i] = { p: probs[i]!, y };
    }

    if (posTotal === 0 || negTotal === 0) return 0.5;

    items.sort((a, b) => a.p - b.p);

    // 1-based average ranks on ties for Mann-Whitney U
    let rankSumPos = 0;
    let i = 0;
    while (i < n) {
        let j = i + 1;
        while (j < n && items[j]!.p === items[i]!.p) {
            j++;
        }
        const avgRank = (i + 1 + j) / 2;
        for (let k = i; k < j; k++) {
            if (items[k]!.y === 1) {
                rankSumPos += avgRank;
            }
        }
        i = j;
    }

    const u = rankSumPos - (posTotal * (posTotal + 1)) / 2;
    return u / (posTotal * negTotal);
}

/**
 * Fits 1D logistic calibration: P(y = 1 | z) = sigmoid(intercept + slope * z)
 * via Newton-Raphson / IRLS with tiny ridge safeguard.
 */
export function fitCalibrationSlopeIntercept(
    probs: ArrayLike<number>,
    outcomes: ArrayLike<number>,
): {
    intercept: number;
    slope: number;
    identifiable: boolean;
} {
    const n = probs.length;
    if (n === 0) {
        return { intercept: 0, slope: 1, identifiable: false };
    }

    let zSum = 0;
    let ySum = 0;
    const zVals = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const z = logit(clampProb(probs[i]!));
        zVals[i] = z;
        zSum += z;
        ySum += outcomes[i]!;
    }

    const zMean = zSum / n;
    let zVar = 0;
    for (let i = 0; i < n; i++) {
        const dz = zVals[i]! - zMean;
        zVar += dz * dz;
    }
    zVar /= n;

    const meanY = Math.min(0.9999, Math.max(0.0001, ySum / n));
    if (zVar < 1e-12) {
        // Constant predictions (e.g. coinflip / side_only): slope is unidentifiable
        return {
            intercept: Math.log(meanY / (1 - meanY)),
            slope: 0,
            identifiable: false,
        };
    }

    let alpha = 0;
    let beta = 1;
    const ridge = 1e-10;

    for (let iter = 0; iter < 50; iter++) {
        let g0 = 0;
        let g1 = 0;
        let h00 = ridge;
        let h01 = 0;
        let h11 = ridge;

        for (let i = 0; i < n; i++) {
            const z = zVals[i]!;
            const y = outcomes[i]!;
            const p = sigmoid(alpha + beta * z);
            const diff = p - y;
            const w = Math.max(1e-12, p * (1 - p));

            g0 += diff;
            g1 += diff * z;
            h00 += w;
            h01 += w * z;
            h11 += w * z * z;
        }

        const det = h00 * h11 - h01 * h01;
        if (Math.abs(det) < 1e-18) break;

        const dAlpha = (h11 * g0 - h01 * g1) / det;
        const dBeta = (h00 * g1 - h01 * g0) / det;

        alpha -= dAlpha;
        beta -= dBeta;

        if (Math.max(Math.abs(dAlpha), Math.abs(dBeta)) < 1e-10) {
            break;
        }
    }

    return {
        intercept: alpha,
        slope: beta,
        identifiable: true,
    };
}

export function evaluateMetrics(
    probs: ArrayLike<number>,
    outcomes: ArrayLike<number>,
    options: {
        eceBins?: number;
        sideOnlyBrierRef?: number;
    } = {},
): EvaluationMetrics {
    const n = probs.length;
    const binCount = options.eceBins ?? 10;

    if (n === 0) {
        return {
            n: 0,
            positiveCount: 0,
            baseRate: 0.5,
            meanPred: 0.5,
            logLoss: Math.LN2,
            brier: 0.25,
            bssVsCoinflip: 0,
            bssVsSideOnly: 0,
            rocAuc: 0.5,
            accuracy: 0.5,
            accuracyWilsonLower: 0,
            accuracyWilsonUpper: 1,
            ece: 0,
            mce: 0,
            calibrationIntercept: 0,
            calibrationSlope: 0,
            calibrationSlopeIdentifiable: false,
            reliabilityBins: [],
        };
    }

    let posCount = 0;
    let predSum = 0;
    let logLossSum = 0;
    let brierSum = 0;
    let correctCount = 0;

    const binCounts = new Int32Array(binCount);
    const binPredSums = new Float64Array(binCount);
    const binWinSums = new Float64Array(binCount);

    for (let i = 0; i < n; i++) {
        const pRaw = probs[i]!;
        const p = clampProb(pRaw);
        const y = outcomes[i]!;

        if (y === 1) posCount++;
        predSum += pRaw;
        logLossSum -= y === 1 ? Math.log(p) : Math.log(1 - p);

        const diff = pRaw - y;
        brierSum += diff * diff;

        const predLabel = pRaw >= 0.5 ? 1 : 0;
        if (predLabel === y) correctCount++;

        let binIdx = Math.floor(pRaw * binCount);
        if (binIdx < 0) binIdx = 0;
        if (binIdx >= binCount) binIdx = binCount - 1;
        binCounts[binIdx]!++;
        binPredSums[binIdx]! += pRaw;
        binWinSums[binIdx]! += y;
    }

    const baseRate = posCount / n;
    const meanPred = predSum / n;
    const logLoss = logLossSum / n;
    const brier = brierSum / n;

    const bssVsCoinflip = 1 - brier / 0.25;
    const sideRefBrier =
        options.sideOnlyBrierRef ?? Math.max(1e-12, baseRate * (1 - baseRate));
    const bssVsSideOnly = sideRefBrier > 0 ? 1 - brier / sideRefBrier : 0;

    const rocAuc = computeRocAuc(probs, outcomes);
    const accCi = wilsonScoreInterval(correctCount, n);

    const reliabilityBins: ReliabilityBin[] = [];
    let ece = 0;
    let mce = 0;
    for (let b = 0; b < binCount; b++) {
        const c = binCounts[b]!;
        const lower = b / binCount;
        const upper = (b + 1) / binCount;
        if (c > 0) {
            const mPred = binPredSums[b]! / c;
            const empWr = binWinSums[b]! / c;
            const gap = Math.abs(empWr - mPred);
            ece += (c / n) * gap;
            if (gap > mce) mce = gap;
            reliabilityBins.push({
                binIndex: b,
                lower,
                upper,
                count: c,
                meanPred: mPred,
                empiricalWinrate: empWr,
                absGap: gap,
            });
        } else {
            reliabilityBins.push({
                binIndex: b,
                lower,
                upper,
                count: 0,
                meanPred: (lower + upper) / 2,
                empiricalWinrate: 0,
                absGap: 0,
            });
        }
    }

    const cal = fitCalibrationSlopeIntercept(probs, outcomes);

    return {
        n,
        positiveCount: posCount,
        baseRate,
        meanPred,
        logLoss,
        brier,
        bssVsCoinflip,
        bssVsSideOnly,
        rocAuc,
        accuracy: accCi.rate,
        accuracyWilsonLower: accCi.lower,
        accuracyWilsonUpper: accCi.upper,
        ece,
        mce,
        calibrationIntercept: cal.intercept,
        calibrationSlope: cal.slope,
        calibrationSlopeIdentifiable: cal.identifiable,
        reliabilityBins,
    };
}

const BUCKET_SPECS: readonly { label: string; minPct: number; maxPct: number }[] = [
    { label: "<44%", minPct: 0, maxPct: 44 },
    { label: "44-46%", minPct: 44, maxPct: 46 },
    { label: "46-48%", minPct: 46, maxPct: 48 },
    { label: "48-50%", minPct: 48, maxPct: 50 },
    { label: "50-52%", minPct: 50, maxPct: 52 },
    { label: "52-54%", minPct: 52, maxPct: 54 },
    { label: "54-56%", minPct: 54, maxPct: 56 },
    { label: ">56%", minPct: 56, maxPct: 100.0001 },
];

export function computeCalibrationBuckets(
    probs: ArrayLike<number>,
    outcomes: ArrayLike<number>,
): FixedCalibrationBucket[] {
    const counts = new Int32Array(BUCKET_SPECS.length);
    const wins = new Int32Array(BUCKET_SPECS.length);
    const predSums = new Float64Array(BUCKET_SPECS.length);

    for (let i = 0; i < probs.length; i++) {
        const p = probs[i]!;
        const pct = p * 100;
        const y = outcomes[i]!;

        let idx = BUCKET_SPECS.length - 1;
        for (let b = 0; b < BUCKET_SPECS.length; b++) {
            const spec = BUCKET_SPECS[b]!;
            if (pct >= spec.minPct && pct < spec.maxPct) {
                idx = b;
                break;
            }
        }

        counts[idx]!++;
        wins[idx]! += y;
        predSums[idx]! += p;
    }

    return BUCKET_SPECS.map((spec, idx) => {
        const n = counts[idx]!;
        const w = wins[idx]!;
        if (n === 0) {
            return {
                label: spec.label,
                minPct: spec.minPct,
                maxPct: spec.maxPct,
                n: 0,
                wins: 0,
                meanPred: 0,
                empiricalWinrate: 0,
                diff: 0,
                wilsonLower: 0,
                wilsonUpper: 0,
            };
        }
        const meanPred = predSums[idx]! / n;
        const ci = wilsonScoreInterval(w, n);
        return {
            label: spec.label,
            minPct: spec.minPct,
            maxPct: spec.maxPct,
            n,
            wins: w,
            meanPred,
            empiricalWinrate: ci.rate,
            diff: ci.rate - meanPred,
            wilsonLower: ci.lower,
            wilsonUpper: ci.upper,
        };
    });
}
