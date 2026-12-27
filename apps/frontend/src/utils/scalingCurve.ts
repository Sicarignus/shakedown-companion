import type { SmoothedScalingCurve } from "@shakedown/core/src/draft/analysis-view";

export type ScalingBucketMeta = {
    shortLabel: string;
    fullLabel: string;
    midpointMinute: number;
};

export const SCALING_BUCKET_META: readonly ScalingBucketMeta[] = [
    { shortLabel: "<20m", fullLabel: "Early (<20 min)", midpointMinute: 17.5 },
    { shortLabel: "20–25m", fullLabel: "20–25 min", midpointMinute: 22.5 },
    { shortLabel: "25–30m", fullLabel: "25–30 min", midpointMinute: 27.5 },
    { shortLabel: "30–35m", fullLabel: "30–35 min", midpointMinute: 32.5 },
    { shortLabel: "35m+", fullLabel: "Late (35+ min)", midpointMinute: 37.5 },
];

export const SCALING_BUCKET_SHORT_LABELS: readonly string[] =
    SCALING_BUCKET_META.map((b) => b.shortLabel);

export const SCALING_BUCKET_FULL_LABELS: readonly string[] =
    SCALING_BUCKET_META.map((b) => b.fullLabel);

export type ScalingBreakpoint = {
    indexPos: number; // fractional index along the 0..4 bucket axis
    minute: number; // exact linearly interpolated minute
    roundedMinute: number;
    direction: "up" | "down";
    label: string; // e.g. "~29m"
};

export type ScalingBadgeTone = "positive" | "danger" | "mixed" | "neutral";

export type ScalingCurveSummary = {
    breakpoints: ScalingBreakpoint[];
    badgeLabel: string;
    badgeTone: ScalingBadgeTone;
    peakLabel: string;
    bestBucketIndex: number;
};

export function formatScalingPhaseLabels() {
    return {
        early: "Early (<20m)",
        mid: "Mid (25–30m)",
        late: "Late (35m+)",
    };
}

function getBucketMidpoint(idx: number): number {
    if (idx < 0) return SCALING_BUCKET_META[0]!.midpointMinute;
    if (idx >= SCALING_BUCKET_META.length) {
        const last = SCALING_BUCKET_META[SCALING_BUCKET_META.length - 1]!;
        return last.midpointMinute + (idx - (SCALING_BUCKET_META.length - 1)) * 5;
    }
    return SCALING_BUCKET_META[idx]!.midpointMinute;
}

function interpolateMinuteAtIndex(indexPos: number): number {
    const low = Math.floor(indexPos);
    const high = Math.ceil(indexPos);
    if (low === high) return getBucketMidpoint(low);
    const frac = indexPos - low;
    return (
        getBucketMidpoint(low) +
        frac * (getBucketMidpoint(high) - getBucketMidpoint(low))
    );
}

/**
 * Finds all 50% crossings via linear interpolation across the 5 game-length buckets
 * and produces a concise, human-readable scaling badge summary.
 */
export function analyzeScalingCurve(
    curve: Pick<SmoothedScalingCurve, "points">,
): ScalingCurveSummary {
    const vals = curve.points.map((p) => p.anchoredWinratePct);
    if (vals.length === 0) {
        return {
            breakpoints: [],
            badgeLabel: "No data",
            badgeTone: "neutral",
            peakLabel: "",
            bestBucketIndex: 0,
        };
    }

    let bestIdx = 0;
    let bestVal = vals[0]!;
    let minVal = vals[0]!;
    for (let i = 1; i < vals.length; i++) {
        const v = vals[i]!;
        if (v > bestVal) {
            bestVal = v;
            bestIdx = i;
        }
        if (v < minVal) minVal = v;
    }
    const peakBucket =
        SCALING_BUCKET_META[bestIdx]?.shortLabel ?? `T${bestIdx + 1}`;
    const peakLabel = `Peak ${peakBucket}`;

    // Detect 50% crossings cleanly (handling exact y === 50 touches & plateaus without double-counting)
    const EPS = 1e-6;
    const breakpoints: ScalingBreakpoint[] = [];
    let lastSign: -1 | 0 | 1 = 0;
    let lastNonZeroIdx = -1;
    let zeroStartIdx: number | null = null;

    for (let i = 0; i < vals.length; i++) {
        const diff = vals[i]! - 50;
        if (Math.abs(diff) <= EPS) {
            if (zeroStartIdx === null) zeroStartIdx = i;
            continue;
        }
        const sign: -1 | 1 = diff > 0 ? 1 : -1;
        if (lastSign !== 0 && sign !== lastSign) {
            let indexPos: number;
            let minute: number;
            if (zeroStartIdx !== null) {
                indexPos = (zeroStartIdx + (i - 1)) / 2;
                minute = interpolateMinuteAtIndex(indexPos);
            } else {
                const y0 = vals[lastNonZeroIdx]!;
                const y1 = vals[i]!;
                const t = (50 - y0) / (y1 - y0);
                indexPos = lastNonZeroIdx + t * (i - lastNonZeroIdx);
                minute =
                    getBucketMidpoint(lastNonZeroIdx) +
                    t * (getBucketMidpoint(i) - getBucketMidpoint(lastNonZeroIdx));
            }
            const roundedMinute = Math.round(minute);
            breakpoints.push({
                indexPos,
                minute,
                roundedMinute,
                direction: sign > 0 ? "up" : "down",
                label: `~${roundedMinute}m`,
            });
        }
        zeroStartIdx = null;
        lastSign = sign;
        lastNonZeroIdx = i;
    }

    if (breakpoints.length === 0) {
        if (Math.abs(bestVal - 50) <= EPS && Math.abs(minVal - 50) <= EPS) {
            return {
                breakpoints,
                badgeLabel: "Even all game",
                badgeTone: "neutral",
                peakLabel,
                bestBucketIndex: bestIdx,
            };
        }
        if (minVal >= 50 - EPS) {
            return {
                breakpoints,
                badgeLabel: "Ahead all game",
                badgeTone: "positive",
                peakLabel,
                bestBucketIndex: bestIdx,
            };
        }
        return {
            breakpoints,
            badgeLabel: "Behind all game",
            badgeTone: "danger",
            peakLabel: `Best ${peakBucket}`,
            bestBucketIndex: bestIdx,
        };
    }

    if (breakpoints.length === 1) {
        const bp = breakpoints[0]!;
        if (bp.direction === "down") {
            return {
                breakpoints,
                badgeLabel: `Outscaled ${bp.label}`,
                badgeTone: "danger",
                peakLabel,
                bestBucketIndex: bestIdx,
            };
        }
        return {
            breakpoints,
            badgeLabel: `Outscales ${bp.label}`,
            badgeTone: "positive",
            peakLabel,
            bestBucketIndex: bestIdx,
        };
    }

    if (breakpoints.length === 2) {
        const [first, second] = breakpoints as [
            ScalingBreakpoint,
            ScalingBreakpoint,
        ];
        if (first.direction === "up" && second.direction === "down") {
            return {
                breakpoints,
                badgeLabel: `Strong ~${first.roundedMinute}–${second.roundedMinute}m · Outscaled ${second.label}`,
                badgeTone: "mixed",
                peakLabel,
                bestBucketIndex: bestIdx,
            };
        }
        if (first.direction === "down" && second.direction === "up") {
            return {
                breakpoints,
                badgeLabel: `Dip ~${first.roundedMinute}–${second.roundedMinute}m · Outscales ${second.label}`,
                badgeTone: "positive",
                peakLabel,
                bestBucketIndex: bestIdx,
            };
        }
    }

    const last = breakpoints[breakpoints.length - 1]!;
    return {
        breakpoints,
        badgeLabel:
            last.direction === "up"
                ? `Swings · Outscales ${last.label}`
                : `Swings · Outscaled ${last.label}`,
        badgeTone: "mixed",
        peakLabel,
        bestBucketIndex: bestIdx,
    };
}

export function getScalingBadgeClasses(tone: ScalingBadgeTone): string {
    switch (tone) {
        case "positive":
            return "bg-blue-500/12 border-blue-400/35 text-blue-300";
        case "danger":
            return "bg-rose-500/12 border-rose-400/35 text-rose-300";
        case "mixed":
            return "bg-amber-500/12 border-amber-400/35 text-amber-300";
        default:
            return "bg-[#171A23] border-white/[0.08] text-zinc-300";
    }
}
