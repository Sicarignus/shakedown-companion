import type {
    AramDataset,
    AramItemBuildsDataset,
} from "../types/Aram";
import {
    JSXElement,
    createContext,
    useContext,
} from "solid-js";
import {
    DATASET_VERSION,
    Dataset,
} from "@shakedown/core/src/models/dataset/Dataset";
import type {
    ItemBuildsDataset,
    RoleBuildSnapshot,
    RoleItemBuildData,
    SkillMaxOrderEntry,
    StaticGameData,
} from "@shakedown/core/src/builds/types";
import {
    DatasetName,
    FALLBACK_DATASET_BASE_URL,
    PRIMARY_DATASET_BASE_URL,
    fetchDatasetWithFallback,
} from "@shakedown/core/src/dataset/dataset-loader";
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

function isValidItemBuildsDataset(data: unknown): data is ItemBuildsDataset {
    if (!data || typeof data !== "object") return false;
    const candidate = data as Partial<ItemBuildsDataset>;
    return (
        typeof candidate.ddragonVersion === "string" &&
        candidate.ddragonVersion.trim() !== "" &&
        Boolean(candidate.builds && typeof candidate.builds === "object")
    );
}

function isValidAramDataset(data: unknown): data is AramDataset {
    if (!data || typeof data !== "object") return false;
    const candidate = data as Partial<AramDataset>;
    if (
        typeof candidate.version !== "string" ||
        candidate.version.trim() === ""
    ) {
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
    return Object.values(candidate.championData).some(
        (champ) => typeof champ?.games === "number" && champ.games > 0,
    );
}

function isValidAramItemBuildsDataset(
    data: unknown,
): data is AramItemBuildsDataset {
    if (!data || typeof data !== "object") return false;
    const candidate = data as Partial<AramItemBuildsDataset>;
    return (
        typeof candidate.ddragonVersion === "string" &&
        candidate.ddragonVersion.trim() !== "" &&
        Boolean(candidate.builds && typeof candidate.builds === "object")
    );
}

async function fetchSingleAuxJson<T>(
    url: string,
    timeoutMs: number,
    validate: (data: unknown) => data is T,
) {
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

async function fetchAuxJsonWithFallback<T>(
    filename: string,
    validate: (data: unknown) => data is T,
) {
    try {
        return await fetchSingleAuxJson(
            `${PRIMARY_DATASET_BASE_URL}/${filename}`,
            6000,
            validate,
        );
    } catch {
        return await fetchSingleAuxJson(
            `${FALLBACK_DATASET_BASE_URL}/${filename}`,
            10000,
            validate,
        );
    }
}

// Solid Query keeps query results in a Solid store, which deep-walks plain
// objects with `unwrap` on every update. For large datasets that is expensive,
// so wrap each payload in a class instance, which the store skips.
class DatasetRef {
    constructor(readonly value: Dataset) {}
}

class StaticGameDataRef {
    constructor(readonly value: StaticGameData) {}
}

class ItemBuildsRef {
    constructor(readonly value: ItemBuildsDataset) {}
}

class AramDatasetRef {
    constructor(readonly value: AramDataset) {}
}

class AramItemBuildsRef {
    constructor(readonly value: AramItemBuildsDataset) {}
}

function normalizeSnapshot(raw: unknown): RoleBuildSnapshot | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const obj = raw as Partial<RoleBuildSnapshot>;
    if (typeof obj.games !== "number" || obj.games <= 0) return undefined;
    const earlySkillOrder =
        Array.isArray(obj.earlySkillOrder) &&
        obj.earlySkillOrder.length >= 6 &&
        obj.earlySkillOrder.every(
            (slot) =>
                slot === "Q" || slot === "W" || slot === "E" || slot === "R",
        )
            ? obj.earlySkillOrder
            : undefined;
    const skillMaxOrders: SkillMaxOrderEntry[] | undefined = Array.isArray(
        obj.skillMaxOrders,
    )
        ? obj.skillMaxOrders.filter(
              (entry): entry is SkillMaxOrderEntry =>
                  Boolean(entry) &&
                  typeof entry === "object" &&
                  Array.isArray(entry.order) &&
                  entry.order.length >= 2 &&
                  typeof entry.games === "number" &&
                  typeof entry.pickrate === "number" &&
                  typeof entry.winrate === "number",
          )
        : undefined;
    const supportUpgrades =
        Array.isArray(obj.supportUpgrades) && obj.supportUpgrades.length > 0
            ? obj.supportUpgrades
            : undefined;
    return {
        games: obj.games,
        starters: Array.isArray(obj.starters) ? obj.starters : [],
        boots: Array.isArray(obj.boots) ? obj.boots : [],
        ...(supportUpgrades ? { supportUpgrades } : {}),
        coreBuilds: Array.isArray(obj.coreBuilds) ? obj.coreBuilds : [],
        situational: Array.isArray(obj.situational) ? obj.situational : [],
        ...(earlySkillOrder ? { earlySkillOrder } : {}),
        ...(skillMaxOrders && skillMaxOrders.length > 0
            ? { skillMaxOrders }
            : {}),
        runePages: Array.isArray(obj.runePages) ? obj.runePages : [],
        summoners: Array.isArray(obj.summoners) ? obj.summoners : [],
    };
}

function normalizeRoleBuildEntry(raw: unknown): RoleItemBuildData | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const obj = raw as Record<string, unknown>;

    if ("currentPatch" in obj || "thirtyDays" in obj) {
        const currentPatch = normalizeSnapshot(obj.currentPatch);
        const thirtyDays = normalizeSnapshot(obj.thirtyDays);
        if (!currentPatch && !thirtyDays) return undefined;
        return {
            ...(currentPatch ? { currentPatch } : {}),
            ...(thirtyDays ? { thirtyDays } : {}),
        };
    }

    // Backward-compatible adapter for legacy flat Stage 4 payloads
    const legacySnap = normalizeSnapshot(obj);
    if (!legacySnap) return undefined;
    return obj.source === "30-days"
        ? { thirtyDays: legacySnap }
        : { currentPatch: legacySnap };
}

function normalizeItemBuildsDataset(data: ItemBuildsDataset): ItemBuildsDataset {
    const normalizedBuilds: ItemBuildsDataset["builds"] = {};
    for (const [champId, rawRoles] of Object.entries(data.builds ?? {})) {
        if (!rawRoles || typeof rawRoles !== "object") continue;
        const champOut: Partial<Record<string, RoleItemBuildData>> = {};
        for (const [roleKey, rawEntry] of Object.entries(rawRoles)) {
            const normalized = normalizeRoleBuildEntry(rawEntry);
            if (normalized) {
                champOut[roleKey] = normalized;
            }
        }
        if (Object.keys(champOut).length > 0) {
            normalizedBuilds[champId] = champOut;
        }
    }

    return {
        updatedAt: data.updatedAt,
        ddragonVersion: data.ddragonVersion,
        builds: normalizedBuilds,
    };
}

function normalizeAramItemBuildsDataset(
    data: AramItemBuildsDataset,
): AramItemBuildsDataset {
    const normalizedBuilds: AramItemBuildsDataset["builds"] = {};
    for (const [champId, rawEntry] of Object.entries(data.builds ?? {})) {
        const normalized = normalizeRoleBuildEntry(rawEntry);
        if (normalized) {
            normalizedBuilds[champId] = normalized;
        }
    }

    return {
        updatedAt: data.updatedAt,
        ddragonVersion: data.ddragonVersion,
        mode: "aram",
        builds: normalizedBuilds,
    };
}

// Module-level so the reference is stable and Solid Query memoizes the result.
const selectDatasetRef = (dataset: Dataset) => new DatasetRef(dataset);
const selectStaticGameDataRef = (data: StaticGameData) =>
    new StaticGameDataRef(data);
const selectItemBuildsRef = (data: ItemBuildsDataset) =>
    new ItemBuildsRef(normalizeItemBuildsDataset(data));
const selectAramDatasetRef = (dataset: AramDataset) =>
    new AramDatasetRef(dataset);
const selectAramItemBuildsRef = (data: AramItemBuildsDataset) =>
    new AramItemBuildsRef(normalizeAramItemBuildsDataset(data));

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
        queryKey: ["dataset", DATASET_VERSION, "static-game-data", "v4"],
        queryFn: () =>
            fetchAuxJsonWithFallback(
                "static-game-data.json",
                isValidStaticGameData,
            ),
        select: selectStaticGameDataRef,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: 0,
    }));
}

function createItemBuildsQuery() {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, "item-builds", "v4"],
        queryFn: () =>
            fetchAuxJsonWithFallback(
                "item-builds.json",
                isValidItemBuildsDataset,
            ),
        select: selectItemBuildsRef,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: 0,
    }));
}

function createAramDatasetQuery(
    keySuffix: "current-patch" | "30-days",
    filename: "aram-dataset.json" | "aram-dataset-30-days.json",
) {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, "aram", keySuffix, "v1"],
        queryFn: () =>
            fetchAuxJsonWithFallback(filename, isValidAramDataset),
        select: selectAramDatasetRef,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: 0,
    }));
}

function createAramItemBuildsQuery() {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, "aram-item-builds", "v1"],
        queryFn: () =>
            fetchAuxJsonWithFallback(
                "aram-item-builds.json",
                isValidAramItemBuildsDataset,
            ),
        select: selectAramItemBuildsRef,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: 0,
    }));
}

function createDatasetContext() {
    const datasetQuery = createDatasetQuery("current-patch");
    const dataset30DaysQuery = createDatasetQuery("30-days");
    const staticGameDataQuery = createStaticGameDataQuery();
    const itemBuildsQuery = createItemBuildsQuery();
    const aramDatasetQuery = createAramDatasetQuery(
        "current-patch",
        "aram-dataset.json",
    );
    const aramDataset30DaysQuery = createAramDatasetQuery(
        "30-days",
        "aram-dataset-30-days.json",
    );
    const aramItemBuildsQuery = createAramItemBuildsQuery();

    const dataset = () => datasetQuery.data?.value;
    const dataset30Days = () => dataset30DaysQuery.data?.value;
    const staticGameData = () => staticGameDataQuery.data?.value;
    const itemBuilds = () => itemBuildsQuery.data?.value;
    const aramDataset = () => aramDatasetQuery.data?.value;
    const aramDataset30Days = () => aramDataset30DaysQuery.data?.value;
    const aramItemBuilds = () => aramItemBuildsQuery.data?.value;

    const isError = () =>
        (datasetQuery.isError && !datasetQuery.data) ||
        (dataset30DaysQuery.isError && !dataset30DaysQuery.data);

    const isLoaded = () =>
        dataset() !== undefined && dataset30Days() !== undefined;

    const isAramError = () =>
        (aramDatasetQuery.isError && !aramDatasetQuery.data) ||
        (aramDataset30DaysQuery.isError && !aramDataset30DaysQuery.data) ||
        (aramItemBuildsQuery.isError && !aramItemBuildsQuery.data);

    const isAramLoading = () =>
        (aramDatasetQuery.isPending && !aramDatasetQuery.data) ||
        (aramDataset30DaysQuery.isPending && !aramDataset30DaysQuery.data) ||
        (aramItemBuildsQuery.isPending && !aramItemBuildsQuery.data);

    return {
        dataset,
        dataset30Days,
        staticGameData,
        itemBuilds,
        isLoaded,
        isError,
        aramDataset,
        aramDataset30Days,
        aramItemBuilds,
        isAramLoading,
        isAramError,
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
