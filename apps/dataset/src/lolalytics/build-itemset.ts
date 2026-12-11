import { type LolalyticsRole } from "./roles";

export type LolalyticsBuildItemSetResponse = {
    itemSets?: Record<string, Array<[string, number, number]> | undefined>;
    response?: {
        valid?: boolean;
        duration?: string;
    };
};

const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 10_000;

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeChampionSlug(championId: string) {
    const lower = championId.toLowerCase();
    return lower === "monkeyking" ? "wukong" : lower;
}

function normalizeLolalyticsPatch(patch: string) {
    return patch.split(".").slice(0, 2).join(".");
}

export async function getLolalyticsBuildItemSet(
    championSlug: string,
    lane: LolalyticsRole | undefined,
    patch: string,
    tier = "emerald_plus",
) {
    const slug = normalizeChampionSlug(championSlug);
    const normalizedPatch = normalizeLolalyticsPatch(patch);

    const queryParams = new URLSearchParams();
    queryParams.append("ep", "build-itemset");
    queryParams.append("v", "1");
    queryParams.append("patch", normalizedPatch);
    queryParams.append("c", slug);
    queryParams.append("lane", lane ?? "all");
    queryParams.append("tier", tier);
    queryParams.append("queue", "ranked");
    queryParams.append("region", "all");

    const url = `https://a1.lolalytics.com/mega/?${queryParams.toString()}`;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        try {
            const res = await fetch(url, {
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });

            if (res.status === 404) {
                return undefined;
            }

            if (!res.ok) {
                const isRetryable = res.status === 429 || res.status >= 500;
                if (isRetryable && attempt < MAX_ATTEMPTS - 1) {
                    const jitter = Math.random() * 150;
                    await sleep(250 * 2 ** attempt + jitter);
                    continue;
                }
                return undefined;
            }

            const json = (await res.json()) as LolalyticsBuildItemSetResponse;
            if (!json?.itemSets || typeof json.itemSets !== "object") {
                return undefined;
            }

            return json;
        } catch {
            if (attempt < MAX_ATTEMPTS - 1) {
                const jitter = Math.random() * 150;
                await sleep(250 * 2 ** attempt + jitter);
                continue;
            }
            return undefined;
        }
    }

    return undefined;
}
