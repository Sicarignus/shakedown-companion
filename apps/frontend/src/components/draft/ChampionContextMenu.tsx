import { Show } from "solid-js";
import {
    noSymbol,
    presentationChartLine,
    star,
    userPlus,
} from "solid-heroicons/solid-mini";
import { Role } from "@shakedown/core/src/models/Role";
import { Team } from "@shakedown/core/src/models/Team";
import { useDraft } from "../../contexts/DraftContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useUser } from "../../contexts/UserContext";
import { ContextMenuContent } from "../common/ContextMenu";
import {
    DropdownMenuGroup,
    DropdownMenuIcon,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
} from "../common/DropdownMenu";

type Props = {
    championKey: string;
    role: Role;
    onAnalysis?: () => void;
    onToggleBreakdown?: () => void;
};

export function ChampionContextMenuContent(props: Props) {
    const { dataset } = useDataset();
    const { isFavourite, setFavourite } = useUser();
    const {
        pickChampion,
        addBan,
        getNextPick,
        getNextBan,
        allyTeam,
        opponentTeam,
        bans,
    } = useDraft();

    const champion = () => dataset()?.championData[props.championKey];

    const isPicked = () =>
        [...allyTeam, ...opponentTeam].some(
            (p) => p.championKey === props.championKey,
        );
    const isBanned = () =>
        [...bans.ally, ...bans.opponent].includes(props.championKey);

    const canPick = (team: Team) => getNextPick(team) !== -1;
    const canBan = (team: Team) => getNextBan(team) !== -1;

    const pickFor = (team: Team) =>
        pickChampion(team, getNextPick(team), props.championKey, props.role);

    const favourite = () => isFavourite(props.championKey, props.role);

    return (
        <ContextMenuContent>
            <Show when={champion()}>
                <DropdownMenuLabel>
                    {champion()!.name}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuItem
                        disabled={!canPick("ally") || isPicked()}
                        onSelect={() => pickFor("ally")}
                    >
                        <DropdownMenuIcon path={userPlus} />
                        <span>Pick for Ally</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabled={!canPick("opponent") || isPicked()}
                        onSelect={() => pickFor("opponent")}
                    >
                        <DropdownMenuIcon path={userPlus} />
                        <span>Pick for Opponent</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabled={!canBan("ally") || isBanned()}
                        onSelect={() => addBan("ally", props.championKey)}
                    >
                        <DropdownMenuIcon path={noSymbol} />
                        <span>Ban for Ally</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabled={!canBan("opponent") || isBanned()}
                        onSelect={() => addBan("opponent", props.championKey)}
                    >
                        <DropdownMenuIcon path={noSymbol} />
                        <span>Ban for Opponent</span>
                    </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuItem
                        onSelect={() =>
                            setFavourite(
                                props.championKey,
                                props.role,
                                !favourite(),
                            )
                        }
                    >
                        <DropdownMenuIcon path={star} />
                        <span>
                            {favourite() ? "Unfavourite" : "Favourite"}
                        </span>
                    </DropdownMenuItem>
                    <Show when={props.onToggleBreakdown || props.onAnalysis}>
                        <DropdownMenuItem
                            onSelect={() =>
                                props.onToggleBreakdown
                                    ? props.onToggleBreakdown()
                                    : props.onAnalysis?.()
                            }
                        >
                            <DropdownMenuIcon path={presentationChartLine} />
                            <span>
                                {props.onToggleBreakdown
                                    ? "Toggle Breakdown"
                                    : "Preview"}
                            </span>
                        </DropdownMenuItem>
                    </Show>
                </DropdownMenuGroup>
            </Show>
        </ContextMenuContent>
    );
}
