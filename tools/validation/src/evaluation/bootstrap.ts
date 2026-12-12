import { DEFAULT_BOOTSTRAP_SAMPLES, DEFAULT_BOOTSTRAP_SEED } from "../config";
import { clampProb } from "./metrics";

export function createMulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export type BootstrapDeltaSummary = {
    observedDelta: number;
    meanBootDelta: number;
    se: number;
    ciLower: number;
    ciUpper: number;
    pValueTwoSided: number;
    samples: number;
};

export type PairedBootstrapResult = {
    baselineName: string;
    candidateName: string;
    n: number;
    samples: number;
    seed: number;
    deltaLogLoss: BootstrapDeltaSummary; // candidate - baseline (< 0 => candidate better)
    deltaBrier: BootstrapDeltaSummary; // candidate - baseline (< 0 => candidate better)
};

function summarizeBootstrapDist(
    observedDelta: number,
    bootDeltas: Float64Array,
): BootstrapDeltaSummary {
    const B = bootDeltas.length;
    if (B === 0) {
        return {
            observedDelta,
            meanBootDelta: observedDelta,
            se: 0,
            ciLower: observedDelta,
            ciUpper: observedDelta,
            pValueTwoSided: 1,
            samples: 0,
        };
    }

    let sum = 0;
    let leZero = 0;
    let geZero = 0;
    for (let b = 0; b < B; b++) {
        const d = bootDeltas[b]!;
        sum += d;
        if (d <= 0) leZero++;
        if (d >= 0) geZero++;
    }
    const mean = sum / B;

    let sqSum = 0;
    for (let b = 0; b < B; b++) {
        const diff = bootDeltas[b]! - mean;
        sqSum += diff * diff;
    }
    const se = B > 1 ? Math.sqrt(sqSum / (B - 1)) : 0;

    const sorted = Float64Array.from(bootDeltas).sort();
    const loIdx = Math.max(0, Math.min(B - 1, Math.floor(0.025 * (B - 1))));
    const hiIdx = Math.max(0, Math.min(B - 1, Math.ceil(0.975 * (B - 1))));

    const pValueTwoSided =
        Math.abs(observedDelta) < 1e-15
            ? 1
            : Math.min(1, (2 * Math.min(leZero, geZero) + 1) / (B + 1));

    return {
        observedDelta,
        meanBootDelta: mean,
        se,
        ciLower: sorted[loIdx]!,
        ciUpper: sorted[hiIdx]!,
        pValueTwoSided,
        samples: B,
    };
}

/**
 * Paired bootstrap comparing candidate vs baseline on identical matched pairs.
 * Convention: delta = candidateLoss - baselineLoss (< 0 means candidate is better).
 */
export function pairedBootstrap(
    outcomes: ArrayLike<number>,
    baselineProbs: ArrayLike<number>,
    candidateProbs: ArrayLike<number>,
    options: {
        baselineName?: string;
        candidateName?: string;
        samples?: number;
        seed?: number;
    } = {},
): PairedBootstrapResult {
    const n = outcomes.length;
    const B = options.samples ?? DEFAULT_BOOTSTRAP_SAMPLES;
    const seed = options.seed ?? DEFAULT_BOOTSTRAP_SEED;
    const baselineName = options.baselineName ?? "baseline";
    const candidateName = options.candidateName ?? "candidate";

    if (n === 0) {
        const empty: BootstrapDeltaSummary = {
            observedDelta: 0,
            meanBootDelta: 0,
            se: 0,
            ciLower: 0,
            ciUpper: 0,
            pValueTwoSided: 1,
            samples: B,
        };
        return {
            baselineName,
            candidateName,
            n: 0,
            samples: B,
            seed,
            deltaLogLoss: empty,
            deltaBrier: empty,
        };
    }

    const dLogLoss = new Float64Array(n);
    const dBrier = new Float64Array(n);
    let obsLLSum = 0;
    let obsBrSum = 0;

    for (let i = 0; i < n; i++) {
        const y = outcomes[i]!;
        const pBaseRaw = baselineProbs[i]!;
        const pCandRaw = candidateProbs[i]!;
        const pBase = clampProb(pBaseRaw);
        const pCand = clampProb(pCandRaw);

        const llBase = y === 1 ? -Math.log(pBase) : -Math.log(1 - pBase);
        const llCand = y === 1 ? -Math.log(pCand) : -Math.log(1 - pCand);
        const dll = llCand - llBase;
        dLogLoss[i] = dll;
        obsLLSum += dll;

        const brBase = (pBaseRaw - y) * (pBaseRaw - y);
        const brCand = (pCandRaw - y) * (pCandRaw - y);
        const dbr = brCand - brBase;
        dBrier[i] = dbr;
        obsBrSum += dbr;
    }

    const bootLL = new Float64Array(B);
    const bootBr = new Float64Array(B);
    const rng = createMulberry32(seed);

    for (let b = 0; b < B; b++) {
        let sumLL = 0;
        let sumBr = 0;
        for (let k = 0; k < n; k++) {
            const idx = Math.floor(rng() * n);
            sumLL += dLogLoss[idx]!;
            sumBr += dBrier[idx]!;
        }
        bootLL[b] = sumLL / n;
        bootBr[b] = sumBr / n;
    }

    return {
        baselineName,
        candidateName,
        n,
        samples: B,
        seed,
        deltaLogLoss: summarizeBootstrapDist(obsLLSum / n, bootLL),
        deltaBrier: summarizeBootstrapDist(obsBrSum / n, bootBr),
    };
}
