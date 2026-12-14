import { Icon } from "solid-heroicons";
import { magnifyingGlass, xMark } from "solid-heroicons/outline";
import { onCleanup, onMount, Show } from "solid-js";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { useUser } from "../../contexts/UserContext";

export function focusSearch() {
    document.getElementById("draftTableSearch")?.focus();
}

export function Search() {
    const { search, setSearch } = useDraftFilters();
    const { setConfig } = useUser();

    // eslint-disable-next-line prefer-const -- solid js ref
    let inputEl: HTMLInputElement | undefined = undefined;

    function onInput(e: Event) {
        const input = e.currentTarget as HTMLInputElement;
        setSearch(input.value);
        if (input.value === "DANGEROUSLY_ENABLE_BETA_FEATURES") {
            setConfig((config) => ({ ...config, enableBetaFeatures: true }));
            setSearch("");
        }
        if (input.value === "DANGEROUSLY_DISABLE_BETA_FEATURES") {
            setConfig((config) => ({ ...config, enableBetaFeatures: false }));
            setSearch("");
        }
    }

    onMount(() => {
        if (!inputEl) return;
        const el = inputEl as HTMLInputElement;

        const onControlF = (e: KeyboardEvent) => {
            if (e.ctrlKey && (e.key === "f" || e.key === "k")) {
                e.preventDefault();
                el.focus();
                return;
            }
            if (
                e.key === "/" &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey
            ) {
                const target = e.target as HTMLElement | null;
                if (
                    target &&
                    (target.tagName === "INPUT" ||
                        target.tagName === "TEXTAREA" ||
                        target.isContentEditable)
                ) {
                    return;
                }
                e.preventDefault();
                el.focus();
            }
        };
        window.addEventListener("keydown", onControlF);

        const onTabOrEnter = (e: KeyboardEvent) => {
            if (e.key === "Tab" || e.key === "Enter") {
                e.preventDefault();
                const firstTableRow = document.querySelector(
                    "table tbody tr, [data-draft-row]",
                );
                if (firstTableRow) {
                    (firstTableRow as HTMLElement).focus();
                }
            }
        };

        el.addEventListener("keydown", onTabOrEnter);
        onCleanup(() => {
            el.removeEventListener("keydown", onTabOrEnter);
            window.removeEventListener("keydown", onControlF);
        });
    });

    return (
        <div class="flex rounded-lg flex-1 min-w-0">
            <div class="relative flex grow items-center h-9 rounded-lg border border-white/[0.11] focus-within:border-white/25 bg-[#171A23] px-2.5 gap-2 transition-colors">
                <Icon
                    path={magnifyingGlass}
                    class="h-4 w-4 text-zinc-400 shrink-0 pointer-events-none"
                    aria-hidden="true"
                />
                <input
                    ref={inputEl}
                    id="draftTableSearch"
                    class="text-sm bg-transparent placeholder:text-zinc-500 text-gray-100 focus:outline-none flex-1 min-w-0"
                    placeholder="Search champion…"
                    value={search()}
                    onInput={onInput}
                />
                <Show
                    when={search().length > 0}
                    fallback={
                        <kbd class="hidden sm:inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded bg-[#1F2430] border border-white/[0.08] text-[11px] font-medium text-zinc-400 leading-none select-none pointer-events-none shrink-0">
                            /
                        </kbd>
                    }
                >
                    <button
                        type="button"
                        aria-label="Clear search"
                        class="flex items-center justify-center text-zinc-400 hover:text-zinc-200 shrink-0"
                        onClick={() => setSearch("")}
                    >
                        <Icon
                            path={xMark}
                            class="h-4 w-4"
                            aria-hidden="true"
                        />
                    </button>
                </Show>
            </div>
        </div>
    );
}
