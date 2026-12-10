import {
    JSXElement,
    createContext,
    useContext,
} from "solid-js";
import {
    DATASET_VERSION,
    Dataset,
} from "@draftgap/core/src/models/dataset/Dataset";
import type { StaticGameData } from "@draftgap/core/src/cooldowns/types";
import {
    DatasetName,
    FALLBACK_DATASET_BASE_URL,
    PRIMARY_DATASET_BASE_URL,
    fetchDatasetWithFallback,
} from "@draftgap/core/src/dataset/dataset-loader";
import { createQuery } from "@tanstack/solid-query";

const fetchDataset = (name: DatasetName) => fetchDatasetWithFallback(name);

function isValidStaticGameData(data: unknown): data is StaticGameData {
    if (!data || typeof data !== "object") return false;
    const candidate = data as Partial<StaticGameData>;
    return (
        typeof candidate.ddragonVersion === "string" &&
        candidate.ddragonVersion.trim() !== "" &&
        Boolean(candidate.champions && typeof candidate.champions === "object") &&
        Boolean(candidate.items && typeof candidate.items === "object") &&
        Boolean(
            candidate.skillOrders && typeof candidate.skillOrders === "object",
        )
    );
}

async function fetchSingleStaticGameData(url: string, timeoutMs: number) {
    const controller = new AbortController();
    const timer =
        timeoutMs > 0
            ? setTimeout(() => controller.abort(), timeoutMs)
            : undefined;

    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} from ${url}`);
        }
        const json: unknown = await response.json();
        if (!isValidStaticGameData(json)) {
            throw new Error(`Invalid static-game-data schema from ${url}`);
        }
        return json;
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}

async function fetchStaticGameDataWithFallback() {
    try {
        return await fetchSingleStaticGameData(
            `${PRIMARY_DATASET_BASE_URL}/static-game-data.json`,
            6000,
        );
    } catch {
        return await fetchSingleStaticGameData(
            `${FALLBACK_DATASET_BASE_URL}/static-game-data.json`,
            10000,
        );
    }
}

// Solid Query keeps query results in a Solid store, which deep-walks plain
// objects with `unwrap` on every update. For the 30-days dataset that takes
// ~600ms, so wrap the dataset in a class instance, which the store skips.
class DatasetRef {
    constructor(readonly value: Dataset) {}
}

class StaticGameDataRef {
    constructor(readonly value: StaticGameData) {}
}

// Module-level so the reference is stable and Solid Query memoizes the result.
const selectDatasetRef = (dataset: Dataset) => new DatasetRef(dataset);
const selectStaticGameDataRef = (data: StaticGameData) =>
    new StaticGameDataRef(data);

function createDatasetQuery(name: DatasetName) {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, name],
        queryFn: () => fetchDataset(name),
        select: selectDatasetRef,
        // Persisted to IndexedDB (see index.tsx): the cached dataset is shown
        // immediately and revalidated in the background on every app load.
        gcTime: Infinity,
        refetchOnWindowFocus: false,
    }));
}

function createStaticGameDataQuery() {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, "static-game-data"],
        queryFn: fetchStaticGameDataWithFallback,
        select: selectStaticGameDataRef,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: 0,
    }));
}

function createDatasetContext() {
    const datasetQuery = createDatasetQuery("current-patch");
    const dataset30DaysQuery = createDatasetQuery("30-days");
    const staticGameDataQuery = createStaticGameDataQuery();

    const dataset = () => datasetQuery.data?.value;
    const dataset30Days = () => dataset30DaysQuery.data?.value;
    const staticGameData = () => staticGameDataQuery.data?.value;

    const isError = () =>
        (datasetQuery.isError && !datasetQuery.data) ||
        (dataset30DaysQuery.isError && !dataset30DaysQuery.data);

    const isLoaded = () =>
        dataset() !== undefined && dataset30Days() !== undefined;

    return {
        dataset,
        dataset30Days,
        staticGameData,
        isLoaded,
        isError,
    };
}

const DatasetContext = createContext<ReturnType<typeof createDatasetContext>>();

export function DatasetProvider(props: { children: JSXElement }) {
    return (
        <DatasetContext.Provider value={createDatasetContext()}>
            {props.children}
        </DatasetContext.Provider>
    );
}

export function useDataset() {
    const useCtx = useContext(DatasetContext);
    if (!useCtx) throw new Error("No DatasetContext found");

    return useCtx;
}
