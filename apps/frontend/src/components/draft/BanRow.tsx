import { For, Show, createSignal } from "solid-js";
import { Icon } from "solid-heroicons";
import { noSymbol, trash } from "solid-heroicons/solid-mini";
import { Team } from "@shakedown/core/src/models/Team";
import { useDraft } from "../../contexts/DraftContext";
import { useDataset } from "../../contexts/DatasetContext";
import { tooltip } from "../../directives/tooltip";
import { cn } from "../../utils/style";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuIcon,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "../common/DropdownMenu";
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuTrigger,
} from "../common/ContextMenu";
// eslint-disable-next-line
tooltip;

type Props = {
    team: Team;
    class?: string;
    slotClass?: string;
};

export function BanRow(props: Props) {
    return (
        <div class={cn("flex items-center gap-1", props.class)}>
            <For each={[0, 1, 2, 3, 4]}>
                {(index) => (
                    <BanSlot
                        team={props.team}
                        index={index}
                        slotClass={props.slotClass}
                    />
                )}
            </For>
        </div>
    );
}

function BanSlot(props: { team: Team; index: number; slotClass?: string }) {
    const { bans, selection, select, resetBan } = useDraft();
    const { dataset, aramDataset, arenaDataset, staticGameData } = useDataset();
    const [menuOpen, setMenuOpen] = createSignal(false);

    const championKey = () => bans[props.team][props.index];
    const champion = () => {
        const key = championKey();
        if (!key) return undefined;
        const srChamp = dataset()?.championData[key];
        if (srChamp) return { name: srChamp.name, id: srChamp.id };
        const aramChamp = aramDataset()?.championData[key];
        if (aramChamp) return { name: aramChamp.name, id: aramChamp.id };
        const arenaChamp = arenaDataset()?.championData[key];
        if (arenaChamp) return { name: arenaChamp.name, id: arenaChamp.id };
        const stChamp = staticGameData()?.champions[key];
        return stChamp ? { name: stChamp.name, id: stChamp.alias } : undefined;
    };
    const ddragonVersion = () =>
        staticGameData()?.ddragonVersion ??
        dataset()?.version ??
        aramDataset()?.version ??
        arenaDataset()?.version ??
        "";

    const isSelected = () =>
        selection.type === "ban" &&
        selection.team === props.team &&
        selection.index === props.index;

    return (
        <ContextMenu>
            <ContextMenuTrigger
                as="div"
                class={cn("w-7 h-7 shrink-0", props.slotClass)}
                disabled={!champion()}
            >
                <DropdownMenu
                    open={menuOpen()}
                    onOpenChange={(open) =>
                        setMenuOpen(open && championKey() !== undefined)
                    }
                >
                    <DropdownMenuTrigger
                        as="div"
                        role="button"
                        aria-label={
                            champion()
                                ? `Ban ${props.index + 1}: ${champion()!.name}`
                                : `Ban ${props.index + 1}`
                        }
                        class={cn(
                            "relative w-full h-full rounded-md overflow-hidden border border-white/[0.08] bg-[#171A23] hover:border-white/[0.18] transition-colors duration-150",
                            isSelected() &&
                                (props.team === "ally"
                                    ? "border-blue-500/70! bg-[#1F2430]"
                                    : "border-red-500/70! bg-[#1F2430]"),
                        )}
                        onClick={() => {
                            if (!championKey()) {
                                select(props.team, props.index, {
                                    type: "ban",
                                });
                            }
                        }}
                    >
                        <div
                            class="relative w-full h-full flex items-center justify-center"
                            // @ts-ignore
                            use:tooltip={{
                                content: () =>
                                    menuOpen()
                                        ? null
                                        : champion()
                                          ? `Ban: ${champion()!.name}`
                                          : `Ban ${props.index + 1}`,
                            }}
                        >
                            <Show
                                when={champion() && ddragonVersion()}
                                fallback={
                                    <Icon
                                        path={noSymbol}
                                        class={cn(
                                            "w-3.5 h-3.5 text-zinc-600",
                                            isSelected() && "text-zinc-300!",
                                        )}
                                    />
                                }
                            >
                                <img
                                    src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${champion()!.id}.png`}
                                    alt={champion()!.name}
                                    class="absolute inset-0 w-full h-full object-cover scale-110 opacity-75"
                                    style={{ filter: "grayscale(1)" }}
                                />
                                <div
                                    class="absolute inset-0"
                                    style={{
                                        background:
                                            "linear-gradient(to top right, transparent calc(50% - 0.75px), rgba(239, 68, 68, 0.7) calc(50% - 0.75px), rgba(239, 68, 68, 0.7) calc(50% + 0.75px), transparent calc(50% + 0.75px))",
                                    }}
                                />
                            </Show>
                        </div>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                        <Show when={champion()}>
                            <DropdownMenuLabel>
                                {champion()!.name}
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                        </Show>
                        <DropdownMenuItem
                            onSelect={() => resetBan(props.team, props.index)}
                        >
                            <DropdownMenuIcon path={trash} />
                            <span>Remove ban</span>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </ContextMenuTrigger>
            <ContextMenuContent>
                <Show when={champion()}>
                    <DropdownMenuLabel>{champion()!.name}</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                </Show>
                <DropdownMenuItem
                    onSelect={() => resetBan(props.team, props.index)}
                >
                    <DropdownMenuIcon path={trash} />
                    <span>Remove ban</span>
                </DropdownMenuItem>
            </ContextMenuContent>
        </ContextMenu>
    );
}
