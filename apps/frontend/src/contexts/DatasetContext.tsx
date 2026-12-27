import type {
    AramDataset,
    AramItemBuildsDataset,
} from "../types/Aram";
import type {
    ArenaDataset,
    ArenaItemBuildsDataset,
    ArenaStaticData,
} from "../types/Arena";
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
    fetchDatasetWithFallback,
} from "@shakedown/core/src/dataset/dataset-loader";
import {
    AUX_QUERY_RETRY_COUNT,
    DATASET_STALE_TIME_MS,
    auxQueryRetryDelay,
    fetchAuxJsonWithFallback,
} from "../utils/auxDatasetFetch";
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

function isValidArenaDataset(data: unknown): data is ArenaDataset {
    if (!data || typeof data !== "object") return false;
    const candidate = data as Partial<ArenaDataset>;
    if (
        typeof candidate.version !== "string" ||
        candidate.version.trim() === "" ||
        typeof candidate.date !== "string" ||
        Number.isNaN(Date.parse(candidate.date)) ||
        !candidate.championData ||
        typeof candidate.championData !== "object"
    ) {
        return false;
    }
    return Object.values(candidate.championData).some(
        (champ) => typeof champ?.games === "number" && champ.games > 0,
    );
}

function isValidArenaItemBuildsDataset(
    data: unknown,
): data is ArenaItemBuildsDataset {
    if (!data || typeof data !== "object") return false;
    const candidate = data as Partial<ArenaItemBuildsDataset>;
    return (
        typeof candidate.ddragonVersion === "string" &&
        candidate.ddragonVersion.trim() !== "" &&
        Boolean(candidate.builds && typeof candidate.builds === "object")
    );
}

function isValidArenaStaticData(data: unknown): data is ArenaStaticData {
    if (!data || typeof data !== "object") return false;
    const candidate = data as Partial<ArenaStaticData>;
    return (
        typeof candidate.ddragonVersion === "string" &&
        candidate.ddragonVersion.trim() !== "" &&
        Boolean(candidate.augments && typeof candidate.augments === "object") &&
        Boolean(candidate.items && typeof candidate.items === "object")
    );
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

class ArenaDatasetRef {
    constructor(readonly value: ArenaDataset) {}
}

class ArenaItemBuildsRef {
    constructor(readonly value: ArenaItemBuildsDataset) {}
}

class ArenaStaticDataRef {
    constructor(readonly value: ArenaStaticData) {}
}

function normalizeSnapshot(raw: unknown): RoleBuildSnapshot | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const obj = raw as Partial<RoleBuildSnapshot>;
    if (typeof obj.games !== "number" || obj.games <= 0) return undefined;
    const isValidSkillSeq = (
        value: unknown,
    ): value is Array<"Q" | "W" | "E" | "R"> =>
        Array.isArray(value) &&
        value.length >= 6 &&
        value.every(
            (slot) =>
                slot === "Q" || slot === "W" || slot === "E" || slot === "R",
        );
    const earlySkillOrder = isValidSkillSeq(obj.earlySkillOrder)
        ? obj.earlySkillOrder
        : undefined;
    const skillMaxOrders: SkillMaxOrderEntry[] | undefined = Array.isArray(
        obj.skillMaxOrders,
    )
        ? obj.skillMaxOrders
              .filter(
                  (entry): entry is SkillMaxOrderEntry =>
                      Boolean(entry) &&
                      typeof entry === "object" &&
                      Array.isArray(entry.order) &&
                      entry.order.length >= 2 &&
                      typeof entry.games === "number" &&
                      typeof entry.pickrate === "number" &&
                      typeof entry.winrate === "number",
              )
              .map((entry) =>
                  isValidSkillSeq(entry.earlySkillOrder)
                      ? entry
                      : {
                            order: entry.order,
                            games: entry.games,
                            pickrate: entry.pickrate,
                            winrate: entry.winrate,
                        },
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
const selectArenaDatasetRef = (dataset: ArenaDataset) =>
    new ArenaDatasetRef(dataset);
const selectArenaItemBuildsRef = (data: ArenaItemBuildsDataset) =>
    new ArenaItemBuildsRef(data);
const selectArenaStaticDataRef = (data: ArenaStaticData) =>
    new ArenaStaticDataRef(data);

function createDatasetQuery(name: DatasetName) {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, name],
        queryFn: () => fetchDataset(name),
        select: selectDatasetRef,
        // Persisted to IndexedDB (see index.tsx): reuse cached dataset within
        // staleTime instead of re-downloading ~60 MB on every restart.
        staleTime: DATASET_STALE_TIME_MS,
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
        staleTime: DATASET_STALE_TIME_MS,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: AUX_QUERY_RETRY_COUNT,
        retryDelay: auxQueryRetryDelay,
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
        staleTime: DATASET_STALE_TIME_MS,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: AUX_QUERY_RETRY_COUNT,
        retryDelay: auxQueryRetryDelay,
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
        staleTime: DATASET_STALE_TIME_MS,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: AUX_QUERY_RETRY_COUNT,
        retryDelay: auxQueryRetryDelay,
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
        staleTime: DATASET_STALE_TIME_MS,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: AUX_QUERY_RETRY_COUNT,
        retryDelay: auxQueryRetryDelay,
    }));
}

function createArenaDatasetQuery(
    keySuffix: "current-patch" | "30-days",
    filename: "arena-dataset.json" | "arena-dataset-30-days.json",
) {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, "arena", keySuffix, "v1"],
        queryFn: () => fetchAuxJsonWithFallback(filename, isValidArenaDataset),
        select: selectArenaDatasetRef,
        staleTime: DATASET_STALE_TIME_MS,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: AUX_QUERY_RETRY_COUNT,
        retryDelay: auxQueryRetryDelay,
    }));
}

function createArenaItemBuildsQuery() {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, "arena-item-builds", "v1"],
        queryFn: () =>
            fetchAuxJsonWithFallback(
                "arena-item-builds.json",
                isValidArenaItemBuildsDataset,
            ),
        select: selectArenaItemBuildsRef,
        staleTime: DATASET_STALE_TIME_MS,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: AUX_QUERY_RETRY_COUNT,
        retryDelay: auxQueryRetryDelay,
    }));
}

function createArenaStaticDataQuery() {
    return createQuery(() => ({
        queryKey: ["dataset", DATASET_VERSION, "arena-static-data", "v1"],
        queryFn: () =>
            fetchAuxJsonWithFallback(
                "arena-static-data.json",
                isValidArenaStaticData,
            ),
        select: selectArenaStaticDataRef,
        staleTime: DATASET_STALE_TIME_MS,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        retry: AUX_QUERY_RETRY_COUNT,
        retryDelay: auxQueryRetryDelay,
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
    const arenaDatasetQuery = createArenaDatasetQuery(
        "current-patch",
        "arena-dataset.json",
    );
    const arenaDataset30DaysQuery = createArenaDatasetQuery(
        "30-days",
        "arena-dataset-30-days.json",
    );
    const arenaItemBuildsQuery = createArenaItemBuildsQuery();
    const arenaStaticDataQuery = createArenaStaticDataQuery();

    const dataset = () => datasetQuery.data?.value;
    const dataset30Days = () => dataset30DaysQuery.data?.value;
    const staticGameData = () => staticGameDataQuery.data?.value;
    const itemBuilds = () => itemBuildsQuery.data?.value;
    const aramDataset = () => aramDatasetQuery.data?.value;
    const aramDataset30Days = () => aramDataset30DaysQuery.data?.value;
    const aramItemBuilds = () => aramItemBuildsQuery.data?.value;
    const arenaDataset = () => arenaDatasetQuery.data?.value;
    const arenaDataset30Days = () => arenaDataset30DaysQuery.data?.value;
    const arenaItemBuilds = () => arenaItemBuildsQuery.data?.value;
    const arenaStaticData = () => arenaStaticDataQuery.data?.value;

    const isError = () =>
        (datasetQuery.isError && !datasetQuery.data) ||
        (dataset30DaysQuery.isError && !dataset30DaysQuery.data);

    const isLoaded = () =>
        dataset() !== undefined && dataset30Days() !== undefined;

    const isItemBuildsLoading = () =>
        !itemBuildsQuery.data &&
        (itemBuildsQuery.isPending || itemBuildsQuery.isFetching);

    const isItemBuildsError = () =>
        !itemBuildsQuery.data &&
        itemBuildsQuery.isError &&
        !itemBuildsQuery.isFetching;

    const isStaticGameDataLoading = () =>
        !staticGameDataQuery.data &&
        (staticGameDataQuery.isPending || staticGameDataQuery.isFetching);

    const isStaticGameDataError = () =>
        !staticGameDataQuery.data &&
        staticGameDataQuery.isError &&
        !staticGameDataQuery.isFetching;

    const isAramError = () =>
        (!aramDatasetQuery.data &&
            aramDatasetQuery.isError &&
            !aramDatasetQuery.isFetching) ||
        (!aramDataset30DaysQuery.data &&
            aramDataset30DaysQuery.isError &&
            !aramDataset30DaysQuery.isFetching) ||
        (!aramItemBuildsQuery.data &&
            aramItemBuildsQuery.isError &&
            !aramItemBuildsQuery.isFetching);

    const isAramLoading = () =>
        (!aramDatasetQuery.data &&
            (aramDatasetQuery.isPending || aramDatasetQuery.isFetching)) ||
        (!aramDataset30DaysQuery.data &&
            (aramDataset30DaysQuery.isPending ||
                aramDataset30DaysQuery.isFetching)) ||
        (!aramItemBuildsQuery.data &&
            (aramItemBuildsQuery.isPending || aramItemBuildsQuery.isFetching));

    const retryStaticGameData = () => {
        void staticGameDataQuery.refetch();
    };

    const retrySrBuilds = () => {
        if (!itemBuildsQuery.data) {
            void itemBuildsQuery.refetch();
        }
        if (!staticGameDataQuery.data) {
            void staticGameDataQuery.refetch();
        }
    };

    const retryAramDatasets = () => {
        if (!aramDatasetQuery.data) {
            void aramDatasetQuery.refetch();
        }
        if (!aramDataset30DaysQuery.data) {
            void aramDataset30DaysQuery.refetch();
        }
        if (!aramItemBuildsQuery.data) {
            void aramItemBuildsQuery.refetch();
        }
        if (!staticGameDataQuery.data) {
            void staticGameDataQuery.refetch();
        }
    };

    const isArenaError = () =>
        (!arenaDatasetQuery.data &&
            arenaDatasetQuery.isError &&
            !arenaDatasetQuery.isFetching) ||
        (!arenaDataset30DaysQuery.data &&
            arenaDataset30DaysQuery.isError &&
            !arenaDataset30DaysQuery.isFetching) ||
        (!arenaItemBuildsQuery.data &&
            arenaItemBuildsQuery.isError &&
            !arenaItemBuildsQuery.isFetching) ||
        (!arenaStaticDataQuery.data &&
            arenaStaticDataQuery.isError &&
            !arenaStaticDataQuery.isFetching);

    const isArenaLoading = () =>
        (!arenaDatasetQuery.data &&
            (arenaDatasetQuery.isPending || arenaDatasetQuery.isFetching)) ||
        (!arenaDataset30DaysQuery.data &&
            (arenaDataset30DaysQuery.isPending ||
                arenaDataset30DaysQuery.isFetching)) ||
        (!arenaItemBuildsQuery.data &&
            (arenaItemBuildsQuery.isPending ||
                arenaItemBuildsQuery.isFetching)) ||
        (!arenaStaticDataQuery.data &&
            (arenaStaticDataQuery.isPending ||
                arenaStaticDataQuery.isFetching));

    const retryArenaDatasets = () => {
        if (!arenaDatasetQuery.data) void arenaDatasetQuery.refetch();
        if (!arenaDataset30DaysQuery.data) void arenaDataset30DaysQuery.refetch();
        if (!arenaItemBuildsQuery.data) void arenaItemBuildsQuery.refetch();
        if (!arenaStaticDataQuery.data) void arenaStaticDataQuery.refetch();
        if (!staticGameDataQuery.data) void staticGameDataQuery.refetch();
    };

    return {
        dataset,
        dataset30Days,
        staticGameData,
        itemBuilds,
        isLoaded,
        isError,
        isItemBuildsLoading,
        isItemBuildsError,
        isStaticGameDataLoading,
        isStaticGameDataError,
        retrySrBuilds,
        retryStaticGameData,
        aramDataset,
        aramDataset30Days,
        aramItemBuilds,
        isAramLoading,
        isAramError,
        retryAramDatasets,
        arenaDataset,
        arenaDataset30Days,
        arenaItemBuilds,
        arenaStaticData,
        isArenaLoading,
        isArenaError,
        retryArenaDatasets,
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
