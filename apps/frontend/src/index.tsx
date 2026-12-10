/* @refresh reload */
import { ErrorBoundary } from "solid-js";
import { render } from "solid-js/web";

import "./index.css";
import App from "./App";
import { DraftProvider } from "./contexts/DraftContext";
import { LolClientProvider } from "./contexts/LolClientContext";
import { LiveGameProvider } from "./contexts/LiveGameContext";
import { TooltipProvider } from "./contexts/TooltipContext";
import { Toaster } from "solid-toast";
import { setupMobileVH } from "./utils/mobile";
import { QueryClient } from "@tanstack/solid-query";
import {
    PersistQueryClientProvider,
    PersistedClient,
} from "@tanstack/solid-query-persist-client";
import { del, get, set } from "idb-keyval";
import { BuildProvider } from "./contexts/BuildContext";
import { DraftViewProvider } from "./contexts/DraftViewContext";
import { UserProvider } from "./contexts/UserContext";
import { DraftSuggestionsProvider } from "./contexts/DraftSuggestionsContext";
import { DraftHistoryProvider } from "./contexts/DraftHistoryContext";
import { DraftAnalysisProvider } from "./contexts/DraftAnalysisContext";
import { DatasetProvider } from "./contexts/DatasetContext";
import { DraftFiltersProvider } from "./contexts/DraftFiltersContext";
import { ExtraDraftAnalysisProvider } from "./contexts/ExtraDraftAnalysisContext";

setupMobileVH();

const queryClient = new QueryClient();

// IndexedDB instead of localStorage, the datasets are too large for it.
const persister = {
    persistClient: (client: PersistedClient) => set("query-cache", client),
    restoreClient: () => get<PersistedClient>("query-cache"),
    removeClient: () => del("query-cache"),
};

render(
    () => (
        <PersistQueryClientProvider
            client={queryClient}
            persistOptions={{
                persister,
                dehydrateOptions: {
                    shouldDehydrateQuery: (query) =>
                        query.queryKey[0] === "dataset" &&
                        query.state.status === "success",
                },
            }}
        >
            <ErrorBoundary
                fallback={(err, reset) => (
                    <div class="h-screen bg-[#101010] text-neutral-100 flex flex-col items-center justify-center p-6 gap-4 text-center">
                        <h1 class="text-3xl uppercase font-semibold text-red-400">
                            Shakedown UI Error
                        </h1>
                        <p class="font-body text-sm text-neutral-300 max-w-lg break-words bg-neutral-900 border border-white/10 rounded p-3">
                            {err instanceof Error
                                ? `${err.name}: ${err.message}`
                                : String(err)}
                        </p>
                        <button
                            type="button"
                            class="px-4 py-2 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/15 uppercase text-sm font-semibold"
                            onClick={reset}
                        >
                            Recover UI
                        </button>
                    </div>
                )}
            >
                <UserProvider>
                    <DatasetProvider>
                        <TooltipProvider>
                            <DraftViewProvider>
                                <DraftFiltersProvider>
                                    <DraftProvider>
                                        <DraftAnalysisProvider>
                                            <ExtraDraftAnalysisProvider>
                                                <DraftSuggestionsProvider>
                                                    <DraftHistoryProvider>
                                                        <BuildProvider>
                                                            <LolClientProvider>
                                                                <LiveGameProvider>
                                                                    <App />
                                                                    <Toaster
                                                                        position="bottom-right"
                                                                        toastOptions={{
                                                                            duration:
                                                                                Infinity,
                                                                        }}
                                                                    />
                                                                </LiveGameProvider>
                                                            </LolClientProvider>
                                                        </BuildProvider>
                                                    </DraftHistoryProvider>
                                                </DraftSuggestionsProvider>
                                            </ExtraDraftAnalysisProvider>
                                        </DraftAnalysisProvider>
                                    </DraftProvider>
                                </DraftFiltersProvider>
                            </DraftViewProvider>
                        </TooltipProvider>
                    </DatasetProvider>
                </UserProvider>
            </ErrorBoundary>
        </PersistQueryClientProvider>
    ),
    document.getElementById("root") as HTMLElement,
);
