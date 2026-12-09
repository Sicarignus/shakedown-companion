import type { Dataset } from "../models/dataset/Dataset";

export const PRIMARY_DATASET_BASE_URL =
    "https://raw.githubusercontent.com/Sicarignus/shakedown-companion/datasets/v5";
export const FALLBACK_DATASET_BASE_URL =
    "https://bucket.draftgap.com/datasets/v5";

export type DatasetName = "current-patch" | "30-days";

export function validateDatasetPayload(
    data: unknown,
    minChampions = 1,
): data is Dataset {
    if (!data || typeof data !== "object") return false;
    const candidate = data as Partial<Dataset>;

    if (typeof candidate.version !== "string" || candidate.version.trim() === "") {
        return false;
    }
    if (
        typeof candidate.date !== "string" ||
        Number.isNaN(Date.parse(candidate.date))
    ) {
        return false;
    }
    if (!candidate.championData || typeof candidate.championData !== "object") {
        return false;
    }

    const championValues = Object.values(candidate.championData);
    if (championValues.length < minChampions) {
        return false;
    }

    return championValues.some((champ) =>
        Object.values(champ?.statsByRole ?? {}).some(
            (stats) => (stats?.games ?? 0) > 0,
        ),
    );
}

async function fetchSingleDataset(
    url: string,
    fetchImpl: typeof fetch,
    timeoutMs: number,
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
        if (!validateDatasetPayload(json, 1)) {
            throw new Error(`Invalid dataset schema from ${url}`);
        }
        return json;
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}

export async function fetchDatasetWithFallback(
    name: DatasetName,
    options?: {
        primaryBaseUrl?: string;
        fallbackBaseUrl?: string;
        timeoutMs?: number;
        fetchImpl?: typeof fetch;
    },
): Promise<Dataset> {
    const primaryBase = options?.primaryBaseUrl ?? PRIMARY_DATASET_BASE_URL;
    const fallbackBase = options?.fallbackBaseUrl ?? FALLBACK_DATASET_BASE_URL;
    const timeoutMs = options?.timeoutMs ?? 6000;
    const fetchImpl = options?.fetchImpl ?? fetch;

    try {
        return await fetchSingleDataset(
            `${primaryBase}/${name}.json`,
            fetchImpl,
            timeoutMs,
        );
    } catch {
        return await fetchSingleDataset(
            `${fallbackBase}/${name}.json`,
            fetchImpl,
            timeoutMs * 2,
        );
    }
}
