export const ELO_SCALE = 400 / Math.LN10;

export function logit(p: number) {
    if (!Number.isFinite(p)) return 0;
    const clamped = Math.min(0.999, Math.max(0.001, p));
    return Math.log(clamped / (1 - clamped));
}

export function sigmoid(z: number) {
    if (!Number.isFinite(z)) return 0.5;
    if (z >= 0) {
        const ez = Math.exp(-z);
        return 1 / (1 + ez);
    }
    const ez = Math.exp(z);
    return ez / (1 + ez);
}

export function logitToRating(z: number) {
    if (!Number.isFinite(z)) return 0;
    return z * ELO_SCALE;
}

export function ratingToLogit(d: number) {
    if (!Number.isFinite(d)) return 0;
    return d / ELO_SCALE;
}

export function ratingToWinrate(d: number) {
    if (!Number.isFinite(d)) return 0.5;
    return 1 / (1 + Math.pow(10, -d / 400));
}

// Get rating difference from winrate
export function winrateToRating(w: number) {
    if (!Number.isFinite(w)) return 0;
    if (w === 0.5) return 0;
    const clamped = Math.min(0.9999, Math.max(0.0001, w));
    return -400 * Math.log10(1 / clamped - 1);
}
