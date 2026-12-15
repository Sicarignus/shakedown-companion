import {
    formatSignedDelta,
    ratingToDeltaScore,
} from "@shakedown/core/src/draft/analysis-view";
import { ratingToWinrate } from "@shakedown/core/src/rating/ratings";

export { formatSignedDelta, ratingToDeltaScore };

export function formatRating(rating: number): string {
    return formatPercentage(ratingToWinrate(rating));
}

export function getDeltaClass(delta: number, neutralThreshold = 0.15) {
    if (!Number.isFinite(delta) || Math.abs(delta) <= neutralThreshold) {
        return "text-neutral-400";
    }
    return delta > 0 ? "text-blue-400" : "text-red-400";
}

export function formatPercentage(
    percentage: number,
    maxDecimals = 2,
    useMinDecimals = false,
): string {
    const p = (percentage * 100).toFixed(maxDecimals).toString();

    if (useMinDecimals) {
        return parseFloat(p).toString();
    }

    return p;
}

export function getRatingClass(rating: number, noOkay = false) {
    const winrate = ratingToWinrate(rating);

    if (winrate < 0.45) {
        return "text-winrate-shiggo";
    } else if (winrate < (noOkay ? 0.5 : 0.485)) {
        return "text-winrate-meh";
    } else if (winrate < 0.515 && !noOkay) {
        return "text-winrate-okay";
    } else if (winrate < 0.53) {
        return "text-winrate-good";
    } else if (winrate < 0.55) {
        return "text-winrate-great";
    } else if (isNaN(winrate)) {
        return "text-winrate-okay";
    }

    return "text-winrate-volxd";
}
