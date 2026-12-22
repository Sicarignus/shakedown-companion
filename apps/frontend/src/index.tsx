/* @refresh reload */
import { ErrorBoundary } from "solid-js";
import { render } from "solid-js/web";

import "./index.css";
import App from "./App";
import { DraftProvider } from "./contexts/DraftContext";
import { LolClientProvider } from "./contexts/LolClientContext";
import { LiveGameProvider } from "./contexts/LiveGameContext";
import { UpdaterProvider } from "./contexts/UpdaterContext";
import { TooltipProvider } from "./contexts/TooltipContext";
import { Toaster } from "solid-toast";
import { setupMobileVH } from "./utils/mobile";
import { QueryClient } from "@tanstack/solid-query";
import {
    PersistQueryClientProvider,
    PersistedClient,
} from "@tanstack/solid-query-persist-client";
import { del, get, set } from "idb-keyval";
import { DraftViewProvider } from "./contexts/DraftViewContext";
import { GameModeProvider } from "./contexts/GameModeContext";
import { UserProvider } from "./contexts/UserContext";
import { DraftSuggestionsProvider } from "./contexts/DraftSuggestionsContext";
import { DraftHistoryProvider } from "./contexts/DraftHistoryContext";
import { DraftAnalysisProvider } from "./contexts/DraftAnalysisContext";
import { DatasetProvider } from "./contexts/DatasetContext";
import { DraftFiltersProvider } from "./contexts/DraftFiltersContext";

setupMobileVH();

const queryClient = new QueryClient();

// IndexedDB instead of localStorage, the datasets are too large for it.
const persister = {
    persistClient: (client: PersistedClient) =>
        set("query-cache", client).catch((err) => {
            console.warn("[cache] Failed to persist query cache:", err);
        }),
    restoreClient: () =>
        get<PersistedClient>("query-cache").catch((err) => {
            console.warn("[cache] Failed to restore query cache:", err);
            return undefined;
        }),
    removeClient: () =>
        del("query-cache").catch((err) => {
            console.warn("[cache] Failed to clear query cache:", err);
        }),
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
                    <div class="h-screen bg-[#090A0E] text-gray-100 flex flex-col items-center justify-center p-6 gap-4 text-center">
                        <h1 class="text-xl font-semibold text-rose-400">
                            Shakedown UI Error
                        </h1>
                        <p class="text-sm text-zinc-300 max-w-lg break-words bg-[#101218] border border-white/[0.11] rounded-lg p-3">
                            {err instanceof Error
                                ? `${err.name}: ${err.message}`
                                : String(err)}
                        </p>
                        <button
                            type="button"
                            class="px-4 py-2 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.11] text-sm font-medium text-gray-100 transition"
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
                                <GameModeProvider>
                                    <DraftFiltersProvider>
                                        <DraftProvider>
                                            <DraftAnalysisProvider>
                                                <DraftSuggestionsProvider>
                                                    <DraftHistoryProvider>
                                                        <LolClientProvider>
                                                                    <LiveGameProvider>
                                                                        <UpdaterProvider>
                                                                            <App />
                                                                            <Toaster
                                                                                position="bottom-right"
                                                                                toastOptions={{
                                                                                    duration:
                                                                                        Infinity,
                                                                                }}
                                                                            />
                                                                        </UpdaterProvider>
                                                                    </LiveGameProvider>
                                                        </LolClientProvider>
                                                    </DraftHistoryProvider>
                                                </DraftSuggestionsProvider>
                                            </DraftAnalysisProvider>
                                        </DraftProvider>
                                    </DraftFiltersProvider>
                                </GameModeProvider>
                            </DraftViewProvider>
                        </TooltipProvider>
                    </DatasetProvider>
                </UserProvider>
            </ErrorBoundary>
        </PersistQueryClientProvider>
    ),
    document.getElementById("root") as HTMLElement,
);
