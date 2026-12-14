import { JSXElement, createContext, createSignal, useContext } from "solid-js";

type DraftView = {
    type: "draft" | "analysis" | "history" | "builds";
};

function createDraftViewContext() {
    const [currentDraftView, setCurrentDraftView] = createSignal<DraftView>({
        type: "draft",
    });
    const [showTeamsInGame, setShowTeamsInGame] = createSignal(false);

    const toggleShowTeamsInGame = () => setShowTeamsInGame((v) => !v);

    return {
        currentDraftView,
        setCurrentDraftView,
        showTeamsInGame,
        setShowTeamsInGame,
        toggleShowTeamsInGame,
    };
}

const DraftViewContext =
    createContext<ReturnType<typeof createDraftViewContext>>();

export function DraftViewProvider(props: { children: JSXElement }) {
    const ctx = createDraftViewContext();

    return (
        <DraftViewContext.Provider value={ctx}>
            {props.children}
        </DraftViewContext.Provider>
    );
}

export const useDraftView = () => {
    const useCtx = useContext(DraftViewContext);
    if (!useCtx) throw new Error("No DraftViewContext found");

    return useCtx;
};
