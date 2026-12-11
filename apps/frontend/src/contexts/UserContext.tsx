import {
    JSXElement,
    createContext,
    createEffect,
    createSignal,
    useContext,
} from "solid-js";
import { createStore } from "solid-js/store";
import { Role } from "@draftgap/core/src/models/Role";
import { DraftGapConfig } from "@draftgap/core/src/models/user/Config";
import {
    DEFAULT_CUSTOM_CURVE,
    normalizeCustomCurve,
    normalizeMetaFocus,
} from "@draftgap/core/src/risk/risk-level";

type FavouritePick = `${string}:${Role}`;

const CURRENT_CONFIG_VERSION = 3;
const VALID_MIN_PICKRATES = new Set([0, 0.5, 1, 2]);
const DEFAULT_MIN_PICKRATE_PCT = 1;

const DEFAULT_CONFIG: DraftGapConfig = {
    // DRAFT CONFIG
    configVersion: CURRENT_CONFIG_VERSION,
    metaFocus: "balanced",
    customCurve: { ...DEFAULT_CUSTOM_CURVE },
    blend30DaysBase: false,
    minPickratePct: DEFAULT_MIN_PICKRATE_PCT,
    analyzeHovers: true,

    // UI
    showFavouritesAtTop: true,
    unownedPlacement: "bottom",
    showAdvancedWinrates: false,
    language: "en_US",

    // MISC
    enableBetaFeatures: false,

    // LOL CLIENT
    disableLeagueClientIntegration: false,
};

const FAVOURITE_PICKS_KEY = "draftgap-favourite-picks";
const CONFIG_KEY = "draftgap-config";

function normalizeMinPickratePct(rawValue: unknown, savedVersion: number) {
    // Gracefully migrate legacy "auto", -1 sentinel, missing/undefined,
    // or v1 default 0 to the explicit 1% default.
    if (
        rawValue === "auto" ||
        rawValue === -1 ||
        rawValue === undefined ||
        rawValue === null
    ) {
        return DEFAULT_MIN_PICKRATE_PCT;
    }

    if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
        if (savedVersion < 2 && rawValue === 0) {
            return DEFAULT_MIN_PICKRATE_PCT;
        }
        if (VALID_MIN_PICKRATES.has(rawValue)) {
            return rawValue;
        }
    }

    return DEFAULT_MIN_PICKRATE_PCT;
}

function createConfig() {
    const partialInitialConfig = JSON.parse(
        localStorage.getItem(CONFIG_KEY) || "{}",
    );

    const cleanedInitialConfig = { ...partialInitialConfig };
    delete cleanedInitialConfig.banPlacement;
    delete cleanedInitialConfig.defaultStatsSite;

    const savedVersion =
        typeof partialInitialConfig.configVersion === "number"
            ? partialInitialConfig.configVersion
            : 1;
    const migratedMinPickrate = normalizeMinPickratePct(
        partialInitialConfig.minPickratePct,
        savedVersion,
    );

    const [config, setConfig] = createStore<DraftGapConfig>({
        ...DEFAULT_CONFIG,
        ...cleanedInitialConfig,
        configVersion: CURRENT_CONFIG_VERSION,
        metaFocus: normalizeMetaFocus(partialInitialConfig.metaFocus),
        customCurve: normalizeCustomCurve(partialInitialConfig.customCurve),
        blend30DaysBase:
            typeof partialInitialConfig.blend30DaysBase === "boolean"
                ? partialInitialConfig.blend30DaysBase
                : DEFAULT_CONFIG.blend30DaysBase,
        showFavouritesAtTop:
            typeof partialInitialConfig.showFavouritesAtTop === "boolean"
                ? partialInitialConfig.showFavouritesAtTop
                : DEFAULT_CONFIG.showFavouritesAtTop,
        minPickratePct: migratedMinPickrate,
    });
    createEffect(() => {
        localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    });

    return [config, setConfig] as const;
}

function createFavouritePicks() {
    const favouriteInitial = localStorage.getItem(FAVOURITE_PICKS_KEY);
    const favouriteInitialParsed = JSON.parse(favouriteInitial || "[]");

    const [favouritePicks, setFavouritePicks] = createSignal<
        Set<FavouritePick>
    >(new Set(favouriteInitialParsed));
    createEffect(() => {
        localStorage.setItem(
            "draftgap-favourite-picks",
            JSON.stringify([...favouritePicks()]),
        );
    });

    return [favouritePicks, setFavouritePicks] as const;
}

function createUserContext() {
    const [config, setConfig] = createConfig();
    const [favouritePicks, setFavouritePicks] = createFavouritePicks();

    function setFavourite(championKey: string, role: Role, value: boolean) {
        const favouritePick: FavouritePick = `${championKey}:${role}`;
        const newFavourites = new Set(favouritePicks());

        if (value) {
            newFavourites.add(favouritePick);
        } else {
            newFavourites.delete(favouritePick);
        }

        setFavouritePicks(newFavourites);
    }

    const isFavourite = (championKey: string, role: Role) => {
        const favouritePick: FavouritePick = `${championKey}:${role}`;

        return favouritePicks().has(favouritePick);
    };

    return {
        config,
        setConfig,
        favouritePicks,
        setFavourite,
        isFavourite,
    };
}

const UserContext =
    createContext<ReturnType<typeof createUserContext>>(undefined);

export function UserProvider(props: { children: JSXElement }) {
    const ctx = createUserContext();

    return (
        <UserContext.Provider value={ctx}>
            {props.children}
        </UserContext.Provider>
    );
}

export function useUser() {
    const useCtx = useContext(UserContext);
    if (!useCtx) throw new Error("No UserContext found");

    return useCtx;
}
