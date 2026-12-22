import { PRIMARY_DATASET_BASE_URL } from "@shakedown/core/src/dataset/dataset-loader";

/**
 * jsDelivr mirrors the `datasets` branch of `Sicarignus/shakedown-companion`
 * and serves all Shakedown-specific JSON files (`item-builds.json`,
 * `static-game-data.json`, `aram-*.json`) that do not exist on the legacy
 * `bucket.draftgap.com` fallback bucket.
 */
export const AUX_MIRROR_DATASET_BASE_URL =
    "https://cdn.jsdelivr.net/gh/Sicarignus/shakedown-companion@datasets/v5";

export const AUX_PRIMARY_TIMEOUT_MS = 15_000;
export const AUX_MIRROR_TIMEOUT_MS = 20_000;
export const AUX_QUERY_RETRY_COUNT = 3;
export const DATASET_STALE_TIME_MS = 30 * 60 * 1000;

export function auxQueryRetryDelay(attemptIndex: number) {
    return Math.min(1000 * 2 ** attemptIndex, 8000);
}

async function fetchSingleAuxJson<T>(
    url: string,
    timeoutMs: number,
    validate: (data: unknown) => data is T,
    fetchImpl: typeof fetch,
) {
    const controller = new AbortController();
    const timer =
        timeoutMs > 0
            ? setTimeout(() => controller.abort(), timeoutMs)
            : undefined;

    try {
        const response = await fetchImpl(url, { signal: controller.signal });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} from ${url}`);
        }
        const json: unknown = await response.json();
        if (!validate(json)) {
            throw new Error(`Invalid schema from ${url}`);
        }
        return json;
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}

export async function fetchAuxJsonWithFallback<T>(
    filename: string,
    validate: (data: unknown) => data is T,
    options?: {
        primaryBaseUrl?: string;
        fallbackBaseUrl?: string;
        primaryTimeoutMs?: number;
        fallbackTimeoutMs?: number;
        fetchImpl?: typeof fetch;
    },
): Promise<T> {
    const primaryBaseUrl = options?.primaryBaseUrl ?? PRIMARY_DATASET_BASE_URL;
    const fallbackBaseUrl =
        options?.fallbackBaseUrl ?? AUX_MIRROR_DATASET_BASE_URL;
    const primaryTimeoutMs =
        options?.primaryTimeoutMs ?? AUX_PRIMARY_TIMEOUT_MS;
    const fallbackTimeoutMs =
        options?.fallbackTimeoutMs ?? AUX_MIRROR_TIMEOUT_MS;
    const fetchImpl = options?.fetchImpl ?? fetch;

    const primaryUrl = `${primaryBaseUrl}/${filename}`;
    const fallbackUrl = `${fallbackBaseUrl}/${filename}`;

    try {
        return await fetchSingleAuxJson(
            primaryUrl,
            primaryTimeoutMs,
            validate,
            fetchImpl,
        );
    } catch (primaryErr) {
        const primaryMsg =
            primaryErr instanceof Error
                ? primaryErr.message
                : String(primaryErr);
        console.warn(
            `[dataset] Primary fetch failed for ${filename}, trying mirror:`,
            primaryMsg,
        );

        try {
            return await fetchSingleAuxJson(
                fallbackUrl,
                fallbackTimeoutMs,
                validate,
                fetchImpl,
            );
        } catch (fallbackErr) {
            const fallbackMsg =
                fallbackErr instanceof Error
                    ? fallbackErr.message
                    : String(fallbackErr);
            console.warn(
                `[dataset] Mirror fetch failed for ${filename}:`,
                fallbackMsg,
            );
            throw new Error(
                `Failed to load ${filename} (primary: ${primaryMsg}; mirror: ${fallbackMsg})`,
            );
        }
    }
}
