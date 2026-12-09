import {
    JSXElement,
    batch,
    createContext,
    createSignal,
    useContext,
} from "solid-js";
import { Role } from "@draftgap/core/src/models/Role";

export function createDraftFiltersContext() {
    const [search, setSearch] = createSignal("");
    const [roleFilter, _setRoleFilter] = createSignal<Role>();
    const [isRoleFilterAuto, setIsRoleFilterAuto] = createSignal(false);

    const [favouriteFilter, setFavouriteFilter] = createSignal(false);
    const [showOffMeta, setShowOffMeta] = createSignal(false);

    function setRoleFilter(role: Role | undefined, { auto = false } = {}) {
        batch(() => {
            _setRoleFilter(role);
            setIsRoleFilterAuto(role !== undefined && auto);
        });
    }

    function resetDraftFilters() {
        batch(() => {
            setSearch("");
            _setRoleFilter(undefined);
            setIsRoleFilterAuto(false);
            setFavouriteFilter(false);
            setShowOffMeta(false);
        });
    }

    return {
        search,
        setSearch,
        roleFilter,
        setRoleFilter,
        isRoleFilterAuto,
        favouriteFilter,
        setFavouriteFilter,
        showOffMeta,
        setShowOffMeta,
        resetDraftFilters,
    };
}

export const DraftFiltersContext =
    createContext<ReturnType<typeof createDraftFiltersContext>>(undefined);

export function DraftFiltersProvider(props: { children: JSXElement }) {
    const ctx = createDraftFiltersContext();

    return (
        <DraftFiltersContext.Provider value={ctx}>
            {props.children}
        </DraftFiltersContext.Provider>
    );
}

export function useDraftFilters() {
    const useCtx = useContext(DraftFiltersContext);
    if (!useCtx) throw new Error("No DraftFiltersContext found");

    return useCtx;
}
