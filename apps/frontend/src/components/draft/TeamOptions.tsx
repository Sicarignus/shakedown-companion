import { Icon } from "solid-heroicons";
import { ellipsisVertical } from "solid-heroicons/outline";
import { trash } from "solid-heroicons/solid-mini";
import { useDraft } from "../../contexts/DraftContext";
import { Team } from "@shakedown/core/src/models/Team";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuIcon,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "../common/DropdownMenu";
import { cn } from "../../utils/style";
import { capitalize } from "../../utils/strings";
import { buttonVariants } from "../common/Button";
import { ContextMenuContent } from "../common/ContextMenu";

type Props = {
    team: Team;
    class?: string;
};
export function TeamOptions(props: Props) {
    return (
        <div class={cn("absolute right-1 top-1.5", props.class)}>
            <DropdownMenu>
                <DropdownMenuTrigger
                    class={cn(
                        buttonVariants({ variant: "transparent" }),
                        "p-1 h-6 w-6",
                    )}
                >
                    <Icon path={ellipsisVertical} class="h-4 w-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                    <TeamOptionsItems team={props.team} />
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}

export function TeamOptionsContextMenuContent(props: { team: Team }) {
    return (
        <ContextMenuContent>
            <TeamOptionsItems team={props.team} />
        </ContextMenuContent>
    );
}

function TeamOptionsItems(props: { team: Team }) {
    const { resetTeam } = useDraft();

    return (
        <>
            <DropdownMenuLabel>
                {capitalize(props.team)} team
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => resetTeam(props.team)}>
                    <DropdownMenuIcon path={trash} />
                    <span>Reset team</span>
                </DropdownMenuItem>
            </DropdownMenuGroup>
        </>
    );
}
