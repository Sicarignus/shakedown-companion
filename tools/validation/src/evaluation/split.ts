import { DEFAULT_SPLIT_SEED } from "../config";
import type { StoredMatch } from "../db";
import { sha256Hex } from "../snapshot";

export type SplitName = "train" | "val" | "holdout";

export class HoldoutGuardError extends Error {
    constructor(
        message = "Holdout split is sealed. Re-run with --unlock-holdout only for the single final evaluation.",
    ) {
        super(message);
        this.name = "HoldoutGuardError";
    }
}

export type StratumSplitSummary = {
    stratumKey: string;
    total: number;
    train: number;
    val: number;
    holdout: number;
};

export type SplitBundle = {
    seed: number;
    train: readonly StoredMatch[];
    val: readonly StoredMatch[];
    isHoldoutUnlocked: boolean;
    counts: {
        total: number;
        train: number;
        val: number;
        holdout: number;
    };
    strataSummary: readonly StratumSplitSummary[];
    getHoldoutMatches: () => readonly StoredMatch[];
};

export type CreateSplitOptions = {
    seed?: number;
    unlockHoldout?: boolean;
};

/**
 * Deterministically partitions matches into 60% Train / 20% Val / 20% Holdout,
 * stratified by `(region, blue_win)` via SHA-256(seed:matchId) hashing.
 * Holdout matches stay sealed behind `getHoldoutMatches()` unless `unlockHoldout` is true.
 */
export function createStratifiedSplit(
    matches: readonly StoredMatch[],
    options: CreateSplitOptions = {},
): SplitBundle {
    const seed = options.seed ?? DEFAULT_SPLIT_SEED;
    const unlockHoldout = options.unlockHoldout === true;

    const strataMap = new Map<string, StoredMatch[]>();
    for (const m of matches) {
        const key = `${m.region}:${m.blueWin}`;
        const list = strataMap.get(key) ?? [];
        list.push(m);
        strataMap.set(key, list);
    }

    const sortedStrataKeys = Array.from(strataMap.keys()).sort();

    const train: StoredMatch[] = [];
    const val: StoredMatch[] = [];
    const holdout: StoredMatch[] = [];
    const strataSummary: StratumSplitSummary[] = [];

    let assignedSoFar = 0;

    for (const key of sortedStrataKeys) {
        const group = strataMap.get(key)!;
        const ranked = group
            .map((match) => ({
                match,
                digest: sha256Hex(`${seed}:${match.matchId}`),
            }))
            .sort((a, b) => {
                if (a.digest < b.digest) return -1;
                if (a.digest > b.digest) return 1;
                return a.match.matchId.localeCompare(b.match.matchId);
            });

        const n = ranked.length;
        const baseTrain = Math.floor(0.6 * n);
        const baseVal = Math.floor(0.2 * n);
        const baseHold = Math.floor(0.2 * n);

        let stratumTrain = baseTrain;
        let stratumVal = baseVal;
        let stratumHold = baseHold;

        const remainder = n - (baseTrain + baseVal + baseHold);
        for (let r = 0; r < remainder; r++) {
            const totalNext = assignedSoFar + baseTrain + baseVal + baseHold + r + 1;
            const trainDeficit = 0.6 * totalNext - (train.length + stratumTrain);
            const valDeficit = 0.2 * totalNext - (val.length + stratumVal);
            const holdDeficit = 0.2 * totalNext - (holdout.length + stratumHold);

            if (trainDeficit >= valDeficit && trainDeficit >= holdDeficit) {
                stratumTrain++;
            } else if (valDeficit >= holdDeficit) {
                stratumVal++;
            } else {
                stratumHold++;
            }
        }

        for (let i = 0; i < n; i++) {
            const m = ranked[i]!.match;
            if (i < stratumTrain) {
                train.push(m);
            } else if (i < stratumTrain + stratumVal) {
                val.push(m);
            } else {
                holdout.push(m);
            }
        }

        assignedSoFar += n;
        strataSummary.push({
            stratumKey: key,
            total: n,
            train: stratumTrain,
            val: stratumVal,
            holdout: stratumHold,
        });
    }

    // Keep chronological order within each split for deterministic time-quartile diagnostics
    const byTime = (a: StoredMatch, b: StoredMatch) =>
        a.gameStartTs !== b.gameStartTs
            ? a.gameStartTs - b.gameStartTs
            : a.matchId.localeCompare(b.matchId);
    train.sort(byTime);
    val.sort(byTime);
    holdout.sort(byTime);

    return {
        seed,
        train,
        val,
        isHoldoutUnlocked: unlockHoldout,
        counts: {
            total: matches.length,
            train: train.length,
            val: val.length,
            holdout: holdout.length,
        },
        strataSummary,
        getHoldoutMatches: () => {
            if (!unlockHoldout) {
                throw new HoldoutGuardError();
            }
            return holdout;
        },
    };
}
