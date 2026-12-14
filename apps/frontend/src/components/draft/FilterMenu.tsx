import { Show } from "solid-js";
import { Icon } from "solid-heroicons";
import { funnel } from "solid-heroicons/solid";
import { ButtonGroup, ButtonGroupOption } from "../common/ButtonGroup";
import { Popover, PopoverContent, PopoverTrigger } from "../common/Popover";
import { useUser } from "../../contexts/UserContext";

const MIN_PICKRATE_OPTIONS: ButtonGroupOption<number>[] = [
    { value: 0, label: "All" },
    { value: 0.5, label: "0.5%" },
    { value: 1, label: "1%" },
    { value: 2, label: "2%" },
];

export function FilterMenu() {
    const { config, setConfig } = useUser();

    const isFilterActive = () => config.minPickratePct > 0;

    return (
        <Popover placement="bottom-end">
            <PopoverTrigger class="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] hover:border-white/[0.14] text-xs font-medium text-zinc-300 hover:text-gray-100 transition-colors whitespace-nowrap shrink-0">
                <Icon path={funnel} class="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>Filters</span>
                <Show when={isFilterActive()}>
                    <span class="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />
                </Show>
            </PopoverTrigger>
            <PopoverContent class="w-[260px] bg-[#171A23] border border-white/[0.11] rounded-xl shadow-2xl p-3.5 z-50">
                <div class="text-sm font-semibold text-gray-100 leading-none mb-3">
                    Filters
                </div>
                <div class="text-xs font-medium text-zinc-300 mb-1.5">
                    Minimum Pickrate
                </div>
                <ButtonGroup
                    options={MIN_PICKRATE_OPTIONS}
                    selected={config.minPickratePct}
                    onChange={(value: number) =>
                        setConfig({
                            minPickratePct: value,
                        })
                    }
                    size="sm"
                    class="w-full [&>button]:flex-1 [&>button]:justify-center"
                />
                <p class="mt-2 text-[11px] text-zinc-400 leading-snug">
                    Hides niche picks below this match pickrate unless searched.
                </p>
            </PopoverContent>
        </Popover>
    );
}
