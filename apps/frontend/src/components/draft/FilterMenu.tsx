import { Icon } from "solid-heroicons";
import { funnel } from "solid-heroicons/solid";
import { ButtonGroup, ButtonGroupOption } from "../common/ButtonGroup";
import { InfoTooltip } from "../common/InfoTooltip";
import { Popover, PopoverContent, PopoverTrigger } from "../common/Popover";
import { useUser } from "../../contexts/UserContext";
import { buttonVariants } from "../common/Button";
import { cn } from "../../utils/style";

const MIN_PICKRATE_OPTIONS: ButtonGroupOption<number>[] = [
    { value: 0, label: "All" },
    { value: 0.5, label: "0.5%" },
    { value: 1, label: "1%" },
    { value: 2, label: "2%" },
];

export function FilterMenu() {
    const { config, setConfig } = useUser();

    return (
        <Popover>
            <PopoverTrigger
                class={cn(buttonVariants({ variant: "transparent" }), "px-1")}
            >
                <Icon path={funnel} class="w-6 text-neutral-300" />
            </PopoverTrigger>
            <PopoverContent>
                <span class="text-2xl uppercase block mb-1 leading-none">
                    Filters
                </span>
                <div class="flex items-center gap-1.5 mb-1">
                    <span class="text-lg uppercase block">
                        Minimum pickrate
                    </span>
                    <InfoTooltip content="Hides off-meta picks below this match pickrate in the selected role (defaults to 1%). Searching by champion name always shows matching picks." />
                </div>
                <ButtonGroup
                    options={MIN_PICKRATE_OPTIONS}
                    selected={config.minPickratePct}
                    onChange={(value: number) =>
                        setConfig({
                            minPickratePct: value,
                        })
                    }
                />
            </PopoverContent>
        </Popover>
    );
}
