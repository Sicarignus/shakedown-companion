import {
    evaluateProductionDraft,
    logit,
    sigmoid,
    type Dataset,
} from "../core-bridge";
import type { StoredMatch } from "../db";
import {
    ShadowEvaluator,
    createDefaultShadowConfig,
    lineupsToMaps,
    type CompiledMatchData,
    type ShadowConfig,
} from "../shadow-evaluator";

export type LogisticFitResult = {
    weights: number[];
    trainLogLoss: number;
    iterations: number;
};

/**
 * Solves symmetric positive-definite linear system A * x = b via Gaussian elimination
 * with partial pivoting (for small feature dimensions d <= 16).
 */
function solveLinearSystem(A: number[][], b: number[]): number[] {
    const d = b.length;
    const M = A.map((row, i) => [...row, b[i]!]);

    for (let col = 0; col < d; col++) {
        let pivotRow = col;
        let maxAbs = Math.abs(M[col]![col]!);
        for (let r = col + 1; r < d; r++) {
            const val = Math.abs(M[r]![col]!);
            if (val > maxAbs) {
                maxAbs = val;
                pivotRow = r;
            }
        }
        if (pivotRow !== col) {
            const tmp = M[col]!;
            M[col] = M[pivotRow]!;
            M[pivotRow] = tmp;
        }

        const diag = M[col]![col]!;
        if (Math.abs(diag) < 1e-18) {
            M[col]![col] = diag >= 0 ? 1e-12 : -1e-12;
        }

        for (let r = col + 1; r < d; r++) {
            const factor = M[r]![col]! / M[col]![col]!;
            if (factor === 0) continue;
            for (let c = col; c <= d; c++) {
                M[r]![c] = M[r]![c]! - factor * M[col]![c]!;
            }
        }
    }

    const x = new Array<number>(d).fill(0);
    for (let r = d - 1; r >= 0; r--) {
        let sum = M[r]![d]!;
        for (let c = r + 1; c < d; c++) {
            sum -= M[r]![c]! * x[c]!;
        }
        x[r] = sum / M[r]![r]!;
    }
    return x;
}

/**
 * Fits multivariate logistic regression P(y = 1 | x) = sigmoid(w^T x) via damped
 * Newton-Raphson / IRLS. Does not penalize index 0 when `penalizeIntercept` is false.
 */
export function fitLogisticRegression(
    features: readonly (readonly number[])[],
    outcomes: ArrayLike<number>,
    options: {
        l2?: number;
        penalizeIntercept?: boolean;
        maxIter?: number;
        tol?: number;
        initialWeights?: readonly number[];
    } = {},
): LogisticFitResult {
    const n = features.length;
    if (n === 0) {
        return { weights: [], trainLogLoss: Math.LN2, iterations: 0 };
    }
    const d = features[0]!.length;
    const l2 = options.l2 ?? 1e-6;
    const penalizeIntercept = options.penalizeIntercept ?? false;
    const maxIter = options.maxIter ?? 60;
    const tol = options.tol ?? 1e-9;

    let w = options.initialWeights
        ? [...options.initialWeights]
        : new Array<number>(d).fill(0);

    const evalObj = (weights: readonly number[]) => {
        let loss = 0;
        for (let i = 0; i < n; i++) {
            const xi = features[i]!;
            let z = 0;
            for (let j = 0; j < d; j++) z += weights[j]! * xi[j]!;
            const p = Math.min(1 - 1e-15, Math.max(1e-15, sigmoid(z)));
            const y = outcomes[i]!;
            loss -= y === 1 ? Math.log(p) : Math.log(1 - p);
        }
        loss /= n;
        let reg = 0;
        for (let j = 0; j < d; j++) {
            if (j === 0 && !penalizeIntercept) continue;
            reg += 0.5 * l2 * weights[j]! * weights[j]!;
        }
        return loss + reg;
    };

    let iterations = 0;
    for (let iter = 0; iter < maxIter; iter++) {
        iterations = iter + 1;
        const grad = new Array<number>(d).fill(0);
        const hess: number[][] = Array.from({ length: d }, () =>
            new Array<number>(d).fill(0),
        );

        for (let i = 0; i < n; i++) {
            const xi = features[i]!;
            let z = 0;
            for (let j = 0; j < d; j++) z += w[j]! * xi[j]!;
            const p = sigmoid(z);
            const diff = p - outcomes[i]!;
            const weight = Math.max(1e-12, p * (1 - p));

            for (let j = 0; j < d; j++) {
                grad[j]! += diff * xi[j]!;
                for (let k = j; k < d; k++) {
                    hess[j]![k]! += weight * xi[j]! * xi[k]!;
                }
            }
        }

        for (let j = 0; j < d; j++) {
            grad[j]! /= n;
            for (let k = j; k < d; k++) {
                hess[j]![k]! /= n;
                if (k !== j) hess[k]![j] = hess[j]![k]!;
            }
            if (j !== 0 || penalizeIntercept) {
                grad[j]! += l2 * w[j]!;
                hess[j]![j]! += l2;
            } else {
                hess[j]![j]! += 1e-10;
            }
        }

        const step = solveLinearSystem(hess, grad);
        let maxStep = 0;
        for (let j = 0; j < d; j++) {
            if (Math.abs(step[j]!) > maxStep) maxStep = Math.abs(step[j]!);
        }

        // Backtracking line search
        const curObj = evalObj(w);
        let alpha = 1.0;
        let accepted = false;
        while (alpha >= 1e-4) {
            const cand = w.map((wj, j) => wj - alpha * step[j]!);
            if (evalObj(cand) <= curObj + 1e-12) {
                w = cand;
                accepted = true;
                break;
            }
            alpha *= 0.5;
        }
        if (!accepted) break;
        if (maxStep * alpha < tol) break;
    }

    let pureLogLoss = 0;
    for (let i = 0; i < n; i++) {
        const xi = features[i]!;
        let z = 0;
        for (let j = 0; j < d; j++) z += w[j]! * xi[j]!;
        const p = Math.min(1 - 1e-15, Math.max(1e-15, sigmoid(z)));
        const y = outcomes[i]!;
        pureLogLoss -= y === 1 ? Math.log(p) : Math.log(1 - p);
    }

    return {
        weights: w,
        trainLogLoss: pureLogLoss / n,
        iterations,
    };
}

export type BoundedAxisSpec = {
    name: string;
    min: number;
    max: number;
    anchor: number;
    initial: number;
    regScale: number;
};

function clampVec(x: readonly number[], specs: readonly BoundedAxisSpec[]): number[] {
    return x.map((v, i) =>
        Math.min(specs[i]!.max, Math.max(specs[i]!.min, v)),
    );
}

/**
 * 1D Golden-Section search on [a, b] (robust for non-smooth / tabular objectives).
 */
function goldenSectionSearch1D(
    fn1d: (val: number) => number,
    a: number,
    b: number,
    evals: number,
): { x: number; fx: number } {
    const phi = (Math.sqrt(5) - 1) / 2;
    let lo = a;
    let hi = b;
    let c = hi - phi * (hi - lo);
    let d = lo + phi * (hi - lo);
    let fc = fn1d(c);
    let fd = fn1d(d);

    for (let k = 0; k < evals; k++) {
        if (fc < fd) {
            hi = d;
            d = c;
            fd = fc;
            c = hi - phi * (hi - lo);
            fc = fn1d(c);
        } else {
            lo = c;
            c = d;
            fc = fd;
            d = lo + phi * (hi - lo);
            fd = fn1d(d);
        }
    }

    const mid = (lo + hi) / 2;
    const fMid = fn1d(mid);
    if (fc <= fd && fc <= fMid) return { x: c, fx: fc };
    if (fd <= fc && fd <= fMid) return { x: d, fx: fd };
    return { x: mid, fx: fMid };
}

/**
 * Bounded Coordinate / Powell-style line-search optimizer.
 */
export function boundedPowellMinimize(
    objectiveFn: (x: readonly number[]) => number,
    specs: readonly BoundedAxisSpec[],
    startX: readonly number[],
    options: { maxSweeps?: number; lineSearchEvals?: number; tol?: number } = {},
): { x: number[]; fx: number; evals: number } {
    const dim = specs.length;
    const maxSweeps = options.maxSweeps ?? 4;
    const lineEvals = options.lineSearchEvals ?? 10;
    const tol = options.tol ?? 1e-6;

    let evalCount = 0;
    const evalWrapped = (x: readonly number[]) => {
        evalCount++;
        return objectiveFn(clampVec(x, specs));
    };

    let current = clampVec(startX, specs);
    let currentFx = evalWrapped(current);

    for (let sweep = 0; sweep < maxSweeps; sweep++) {
        const prevSweepX = [...current];
        const prevSweepFx = currentFx;

        for (let i = 0; i < dim; i++) {
            const spec = specs[i]!;
            const candFn = (val: number) => {
                const probe = [...current];
                probe[i] = val;
                return evalWrapped(probe);
            };
            const res = goldenSectionSearch1D(candFn, spec.min, spec.max, lineEvals);
            if (res.fx < currentFx) {
                current[i] = res.x;
                currentFx = res.fx;
            }
        }

        // Conjugate direction step (Powell extrapolation)
        const dir = current.map((v, i) => v - prevSweepX[i]!);
        const norm = Math.sqrt(dir.reduce((s, v) => s + v * v, 0));
        if (norm > 1e-9) {
            let tMin = -Infinity;
            let tMax = Infinity;
            for (let i = 0; i < dim; i++) {
                const d = dir[i]!;
                if (Math.abs(d) < 1e-12) continue;
                const b1 = (specs[i]!.min - current[i]!) / d;
                const b2 = (specs[i]!.max - current[i]!) / d;
                tMin = Math.max(tMin, Math.min(b1, b2));
                tMax = Math.min(tMax, Math.max(b1, b2));
            }
            if (Number.isFinite(tMin) && Number.isFinite(tMax) && tMax > tMin) {
                const lo = Math.max(-0.5, tMin);
                const hi = Math.min(1.5, tMax);
                if (hi > lo + 1e-6) {
                    const lineRes = goldenSectionSearch1D(
                        (t) =>
                            evalWrapped(
                                current.map((v, i) => v + t * dir[i]!),
                            ),
                        lo,
                        hi,
                        8,
                    );
                    if (lineRes.fx < currentFx) {
                        current = clampVec(
                            current.map((v, i) => v + lineRes.x * dir[i]!),
                            specs,
                        );
                        currentFx = lineRes.fx;
                    }
                }
            }
        }

        if (Math.abs(prevSweepFx - currentFx) < tol) {
            break;
        }
    }

    return { x: current, fx: currentFx, evals: evalCount };
}

/**
 * Bounded Nelder-Mead simplex optimizer with box clamping.
 */
export function boundedNelderMeadMinimize(
    objectiveFn: (x: readonly number[]) => number,
    specs: readonly BoundedAxisSpec[],
    startX: readonly number[],
    options: { maxIter?: number; tol?: number; stepFraction?: number } = {},
): { x: number[]; fx: number; evals: number } {
    const dim = specs.length;
    const maxIter = options.maxIter ?? 140;
    const tol = options.tol ?? 1e-6;
    const stepFrac = options.stepFraction ?? 0.12;

    let evalCount = 0;
    const evalWrapped = (x: readonly number[]) => {
        evalCount++;
        return objectiveFn(clampVec(x, specs));
    };

    const x0 = clampVec(startX, specs);
    const simplex: { x: number[]; fx: number }[] = [
        { x: x0, fx: evalWrapped(x0) },
    ];

    for (let i = 0; i < dim; i++) {
        const spec = specs[i]!;
        const span = spec.max - spec.min;
        const delta = Math.max(1e-4, span * stepFrac);
        const v = [...x0];
        v[i] = v[i]! + delta <= spec.max ? v[i]! + delta : v[i]! - delta;
        const clamped = clampVec(v, specs);
        simplex.push({ x: clamped, fx: evalWrapped(clamped) });
    }

    const alpha = 1.0;
    const gamma = 2.0;
    const rho = 0.5;
    const sigma = 0.5;

    for (let iter = 0; iter < maxIter; iter++) {
        simplex.sort((a, b) => a.fx - b.fx);
        const best = simplex[0]!;
        const worst = simplex[dim]!;
        const secondWorst = simplex[dim - 1]!;

        if (Math.abs(worst.fx - best.fx) < tol) {
            break;
        }

        // Centroid of all points except worst
        const centroid = new Array<number>(dim).fill(0);
        for (let i = 0; i < dim; i++) {
            for (let j = 0; j < dim; j++) {
                centroid[j]! += simplex[i]!.x[j]!;
            }
        }
        for (let j = 0; j < dim; j++) centroid[j]! /= dim;

        const xr = clampVec(
            centroid.map((cj, j) => cj + alpha * (cj - worst.x[j]!)),
            specs,
        );
        const fr = evalWrapped(xr);

        if (fr < best.fx) {
            const xe = clampVec(
                centroid.map((cj, j) => cj + gamma * (xr[j]! - cj)),
                specs,
            );
            const fe = evalWrapped(xe);
            simplex[dim] = fe < fr ? { x: xe, fx: fe } : { x: xr, fx: fr };
            continue;
        }

        if (fr < secondWorst.fx) {
            simplex[dim] = { x: xr, fx: fr };
            continue;
        }

        if (fr < worst.fx) {
            const xoc = clampVec(
                centroid.map((cj, j) => cj + rho * (xr[j]! - cj)),
                specs,
            );
            const foc = evalWrapped(xoc);
            if (foc <= fr) {
                simplex[dim] = { x: xoc, fx: foc };
                continue;
            }
        } else {
            const xic = clampVec(
                centroid.map((cj, j) => cj - rho * (cj - worst.x[j]!)),
                specs,
            );
            const fic = evalWrapped(xic);
            if (fic < worst.fx) {
                simplex[dim] = { x: xic, fx: fic };
                continue;
            }
        }

        // Shrink toward best
        for (let i = 1; i <= dim; i++) {
            const shrunk = clampVec(
                simplex[i]!.x.map(
                    (vj, j) => best.x[j]! + sigma * (vj - best.x[j]!),
                ),
                specs,
            );
            simplex[i] = { x: shrunk, fx: evalWrapped(shrunk) };
        }
    }

    simplex.sort((a, b) => a.fx - b.fx);
    return {
        x: simplex[0]!.x,
        fx: simplex[0]!.fx,
        evals: evalCount,
    };
}

export type ShadowOptimizationResult = {
    mode: "pure" | "full";
    method: "powell" | "nelder-mead" | "hybrid";
    objective: "logloss" | "brier";
    l2Reg: number;
    bestConfig: ShadowConfig;
    trainLossBefore: number;
    trainLossAfter: number;
    valLossBefore: number;
    valLossAfter: number;
    totalEvals: number;
    elapsedMs: number;
    candidateComparison: {
        blend30DaysBase: boolean;
        trainLoss: number;
        valLoss: number;
    }[];
};

export function optimizeShadowParameters(
    shadow: ShadowEvaluator,
    trainMatches: readonly StoredMatch[],
    valMatches: readonly StoredMatch[],
    options: {
        mode: "pure" | "full";
        method?: "powell" | "nelder-mead" | "hybrid";
        objective?: "logloss" | "brier";
        l2Reg?: number;
        maxIter?: number;
    },
): ShadowOptimizationResult {
    const t0 = performance.now();
    const method = options.method ?? "hybrid";
    const objective = options.objective ?? "logloss";
    const l2Reg = options.l2Reg ?? 1e-4;
    const maxIter = options.maxIter ?? 140;

    const trainCompiled = shadow.compileMatches(trainMatches);
    const valCompiled = shadow.compileMatches(valMatches);

    const trainBlueWins = trainMatches.reduce((s, m) => s + m.blueWin, 0);
    const trainBlueProb =
        trainMatches.length > 0
            ? Math.min(0.95, Math.max(0.05, trainBlueWins / trainMatches.length))
            : 0.5;
    const initialSideOffset = logit(trainBlueProb);

    const baselineCfg = createDefaultShadowConfig(
        options.mode === "pure"
            ? {
                  usePickrateDamping: false,
                  lowPickratePenalty: 0,
                  metaPresenceBonus: 0,
              }
            : {},
    );
    const trainLossBefore = shadow.evaluateLossCompiled(
        trainCompiled,
        baselineCfg,
        objective,
    );
    const valLossBefore = shadow.evaluateLossCompiled(
        valCompiled,
        baselineCfg,
        objective,
    );

    const candidateComparison: {
        blend30DaysBase: boolean;
        trainLoss: number;
        valLoss: number;
    }[] = [];

    let bestOverallConfig = baselineCfg;
    let bestValLoss = Infinity;
    let bestTrainLoss = Infinity;
    let totalEvals = 0;

    for (const blend30DaysBase of [false, true] as const) {
        const fastSpecs: BoundedAxisSpec[] = [
            {
                name: "temperature",
                min: 0.1,
                max: 2.5,
                anchor: 0.55,
                initial: 0.55,
                regScale: 1.0,
            },
            {
                name: "baseWeight",
                min: 0.0,
                max: 2.5,
                anchor: 1.0,
                initial: 1.0,
                regScale: 1.0,
            },
            {
                name: "matchupWeight",
                min: 0.0,
                max: 2.5,
                anchor: 1.0,
                initial: 1.0,
                regScale: 1.0,
            },
            {
                name: "synergyWeight",
                min: 0.0,
                max: 2.5,
                anchor: 1.0,
                initial: 1.0,
                regScale: 1.0,
            },
            {
                name: "basePriorGames",
                min: 100,
                max: 6000,
                anchor: 1500,
                initial: 1500,
                regScale: 1500,
            },
            {
                name: "blueSideOffsetLogit",
                min: -0.35,
                max: 0.35,
                anchor: initialSideOffset,
                initial: initialSideOffset,
                regScale: 0.25,
            },
        ];

        if (options.mode === "full") {
            fastSpecs.push(
                {
                    name: "pickrateRefPct",
                    min: 0.25,
                    max: 6.0,
                    anchor: 2.3,
                    initial: 2.3,
                    regScale: 2.0,
                },
                {
                    name: "lowPickratePenalty",
                    min: 0.0,
                    max: 15.0,
                    anchor: 3.5,
                    initial: 3.5,
                    regScale: 5.0,
                },
                {
                    name: "metaPresenceBonus",
                    min: 0.0,
                    max: 5.0,
                    anchor: 2.8,
                    initial: 2.8,
                    regScale: 2.5,
                },
            );
        }

        let curKLane = 450;
        let curKCross = 1500;

        const buildCfg = (
            fastX: readonly number[],
            kLane: number,
            kCross: number,
        ): ShadowConfig => {
            const baseOverrides: Partial<ShadowConfig> = {
                blend30DaysBase,
                temperature: fastX[0]!,
                baseWeight: fastX[1]!,
                matchupWeight: fastX[2]!,
                synergyWeight: fastX[3]!,
                basePriorGames: fastX[4]!,
                blueSideOffsetLogit: fastX[5]!,
                pairReliabilityKLane: kLane,
                pairReliabilityKCross: kCross,
            };

            if (options.mode === "pure") {
                return createDefaultShadowConfig({
                    ...baseOverrides,
                    usePickrateDamping: false,
                    lowPickratePenalty: 0,
                    metaPresenceBonus: 0,
                });
            }

            return createDefaultShadowConfig({
                ...baseOverrides,
                usePickrateDamping: true,
                pickrateRefPct: fastX[6]!,
                lowPickratePenalty: fastX[7]!,
                metaPresenceBonus: fastX[8]!,
            });
        };

        const fastObjective = (fastX: readonly number[], kLane: number, kCross: number) => {
            const cfg = buildCfg(fastX, kLane, kCross);
            const rawLoss = shadow.evaluateLossCompiled(
                trainCompiled,
                cfg,
                objective,
            );
            let reg = 0;
            for (let i = 0; i < fastSpecs.length; i++) {
                const s = fastSpecs[i]!;
                const z = (fastX[i]! - s.anchor) / s.regScale;
                reg += z * z;
            }
            const kReg =
                Math.pow((kLane - 450) / 1000, 2) +
                Math.pow((kCross - 1500) / 2000, 2);
            return rawLoss + l2Reg * (reg + kReg);
        };

        const runFastOpt = (start: readonly number[], kLane: number, kCross: number) => {
            const fn = (x: readonly number[]) => fastObjective(x, kLane, kCross);
            if (method === "powell") {
                return boundedPowellMinimize(fn, fastSpecs, start, {
                    maxSweeps: 4,
                    lineSearchEvals: 9,
                });
            }
            if (method === "nelder-mead") {
                return boundedNelderMeadMinimize(fn, fastSpecs, start, {
                    maxIter,
                });
            }
            const pRes = boundedPowellMinimize(fn, fastSpecs, start, {
                maxSweeps: 3,
                lineSearchEvals: 8,
            });
            const nmRes = boundedNelderMeadMinimize(fn, fastSpecs, pRes.x, {
                maxIter,
                stepFraction: 0.08,
            });
            return {
                x: nmRes.fx <= pRes.fx ? nmRes.x : pRes.x,
                fx: Math.min(nmRes.fx, pRes.fx),
                evals: pRes.evals + nmRes.evals,
            };
        };

        const initialX = fastSpecs.map((s) => s.initial);
        const stage1 = runFastOpt(initialX, curKLane, curKCross);
        totalEvals += stage1.evals;

        // Stage 2: Optimize pairReliabilityKLane and pairReliabilityKCross via 1D golden-section
        const kLaneSearch = goldenSectionSearch1D(
            (kl) => {
                totalEvals++;
                return fastObjective(stage1.x, kl, curKCross);
            },
            100,
            2500,
            7,
        );
        curKLane = kLaneSearch.x;

        const kCrossSearch = goldenSectionSearch1D(
            (kc) => {
                totalEvals++;
                return fastObjective(stage1.x, curKLane, kc);
            },
            200,
            5000,
            7,
        );
        curKCross = kCrossSearch.x;

        // Stage 3: Final fast polish with updated reliability parameters
        const stage3 = runFastOpt(stage1.x, curKLane, curKCross);
        totalEvals += stage3.evals;

        const finalCfg = buildCfg(stage3.x, curKLane, curKCross);
        const trainLoss = shadow.evaluateLossCompiled(
            trainCompiled,
            finalCfg,
            objective,
        );
        const valLoss = shadow.evaluateLossCompiled(
            valCompiled,
            finalCfg,
            objective,
        );

        candidateComparison.push({
            blend30DaysBase,
            trainLoss,
            valLoss,
        });

        if (valLoss < bestValLoss) {
            bestValLoss = valLoss;
            bestTrainLoss = trainLoss;
            bestOverallConfig = finalCfg;
        }
    }

    return {
        mode: options.mode,
        method,
        objective,
        l2Reg,
        bestConfig: bestOverallConfig,
        trainLossBefore,
        trainLossAfter: bestTrainLoss,
        valLossBefore,
        valLossAfter: bestValLoss,
        totalEvals,
        elapsedMs: performance.now() - t0,
        candidateComparison,
    };
}

export function extractProductionComponentMatrix(
    currentPatch: Dataset,
    thirtyDays: Dataset,
    matches: readonly StoredMatch[],
    blend30DaysBase: boolean,
): {
    features: number[][];
    outcomes: Uint8Array;
    probs: Float64Array;
    logits: Float64Array;
} {
    const features: number[][] = new Array(matches.length);
    const outcomes = new Uint8Array(matches.length);
    const probs = new Float64Array(matches.length);
    const logits = new Float64Array(matches.length);

    for (let i = 0; i < matches.length; i++) {
        const m = matches[i]!;
        const { blue, red } = lineupsToMaps(m.blueLineup, m.redLineup);
        const comp = evaluateProductionDraft(currentPatch, thirtyDays, blue, red, {
            metaFocus: "balanced",
            blend30DaysBase,
        });
        features[i] = [
            1,
            comp.netBaseLogit,
            comp.netMatchupsLogit,
            comp.netSynergyLogit,
        ];
        outcomes[i] = m.blueWin;
        probs[i] = comp.winrate;
        logits[i] = comp.totalLogit;
    }

    return { features, outcomes, probs, logits };
}

export function applyLinearLogitModel(
    features: readonly (readonly number[])[],
    weights: readonly number[],
): { probs: Float64Array; logits: Float64Array } {
    const n = features.length;
    const probs = new Float64Array(n);
    const logits = new Float64Array(n);
    const d = weights.length;

    for (let i = 0; i < n; i++) {
        const xi = features[i]!;
        let z = 0;
        for (let j = 0; j < d; j++) {
            z += weights[j]! * xi[j]!;
        }
        logits[i] = z;
        probs[i] = sigmoid(z);
    }

    return { probs, logits };
}
