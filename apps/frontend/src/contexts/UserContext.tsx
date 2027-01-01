import {
    JSXElement,
    createContext,
    createEffect,
    createSignal,
    useContext,
} from "solid-js";
import { createStore } from "solid-js/store";
import { Role } from "@shakedown/core/src/models/Role";
import { ShakedownConfig } from "@shakedown/core/src/models/user/Config";

type FavouritePick = `${string}:${Role}`;

const CURRENT_CONFIG_VERSION = 6;
const VALID_MIN_PICKRATES = new Set([0, 0.5, 1, 2]);
const DEFAULT_MIN_PICKRATE_PCT = 0.5;

const DEFAULT_CONFIG: ShakedownConfig = {
    // DRAFT CONFIG
    configVersion: CURRENT_CONFIG_VERSION,
    blend30DaysBase: true,
    minPickratePct: DEFAULT_MIN_PICKRATE_PCT,
    analyzeHovers: true,

    // UI
    showFavouritesAtTop: false,
    unownedPlacement: "bottom",
    masteryComfortEnabled: true,
    language: "en_US",

    // MISC
    enableBetaFeatures: false,

    // LOL CLIENT
    disableLeagueClientIntegration: false,
};

const FAVOURITE_PICKS_KEY = "shakedown-favourite-picks";
const CONFIG_KEY = "shakedown-config";
const LEGACY_FAVOURITE_PICKS_KEY = "draftgap-favourite-picks";
const LEGACY_CONFIG_KEY = "draftgap-config";

function readMigratedStorageItem(key: string, legacyKey: string) {
    const current = localStorage.getItem(key);
    if (current !== null) return current;
    const legacy = localStorage.getItem(legacyKey);
    if (legacy !== null) {
        localStorage.setItem(key, legacy);
    }
    return legacy;
}

function normalizeMinPickratePct(rawValue: unknown, savedVersion: number) {
    // Gracefully migrate legacy "auto", -1 sentinel, missing/undefined,
    // or v1 default 0 to the explicit 0.5% default.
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
        readMigratedStorageItem(CONFIG_KEY, LEGACY_CONFIG_KEY) || "{}",
    );

    const cleanedInitialConfig = { ...partialInitialConfig };
    delete cleanedInitialConfig.banPlacement;
    delete cleanedInitialConfig.defaultStatsSite;
    delete cleanedInitialConfig.metaFocus;
    delete cleanedInitialConfig.customCurve;
    delete cleanedInitialConfig.riotApiKey;
    delete cleanedInitialConfig.masteryComfortPreset;
    delete cleanedInitialConfig.showAdvancedWinrates;

    const savedVersion =
        typeof partialInitialConfig.configVersion === "number"
            ? partialInitialConfig.configVersion
            : 1;
    const migratedMinPickrate = normalizeMinPickratePct(
        partialInitialConfig.minPickratePct,
        savedVersion,
    );

    const migratedShowFavouritesAtTop =
        savedVersion < 6
            ? false
            : typeof partialInitialConfig.showFavouritesAtTop === "boolean"
              ? partialInitialConfig.showFavouritesAtTop
              : DEFAULT_CONFIG.showFavouritesAtTop;
    const legacyPreset = partialInitialConfig.masteryComfortPreset;
    const migratedMasteryComfortEnabled =
        typeof partialInitialConfig.masteryComfortEnabled === "boolean"
            ? partialInitialConfig.masteryComfortEnabled
            : legacyPreset === "off"
              ? false
              : legacyPreset === "subtle" ||
                  legacyPreset === "balanced" ||
                  legacyPreset === "strong"
                ? true
                : true;

    const migratedUnownedPlacement: ShakedownConfig["unownedPlacement"] =
        partialInitialConfig.unownedPlacement === "in-place"
            ? "in-place"
            : "bottom";

    const [config, setConfig] = createStore<ShakedownConfig>({
        ...DEFAULT_CONFIG,
        ...cleanedInitialConfig,
        configVersion: CURRENT_CONFIG_VERSION,
        // 30D stabilization and hovered ally analysis are permanently active.
        blend30DaysBase: true,
        analyzeHovers: true,
        language: "en_US",
        showFavouritesAtTop: migratedShowFavouritesAtTop,
        unownedPlacement: migratedUnownedPlacement,
        masteryComfortEnabled: migratedMasteryComfortEnabled,
        minPickratePct: migratedMinPickrate,
    });
    createEffect(() => {
        localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    });

    return [config, setConfig] as const;
}

function createFavouritePicks() {
    const favouriteInitial = readMigratedStorageItem(
        FAVOURITE_PICKS_KEY,
        LEGACY_FAVOURITE_PICKS_KEY,
    );
    const favouriteInitialParsed = JSON.parse(favouriteInitial || "[]");

    const [favouritePicks, setFavouritePicks] = createSignal<
        Set<FavouritePick>
    >(new Set(favouriteInitialParsed));
    createEffect(() => {
        localStorage.setItem(
            FAVOURITE_PICKS_KEY,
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
