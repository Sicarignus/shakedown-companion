import { Show } from "solid-js";
import { overflowEllipsis } from "../../utils/strings";
import { ChampionIcon } from "../icons/ChampionIcon";
import { useDataset } from "../../contexts/DatasetContext";

interface Props {
    championKey: string;
    nameMaxLength?: number;
    hideName?: boolean;
}

export default function ChampionCell(props: Props) {
    const { dataset } = useDataset();

    const championData = () => dataset()!.championData[props.championKey];
    const name = () => championData().name;

    return (
        <div class="flex items-center gap-2.5">
            <ChampionIcon championKey={props.championKey} size={34} />
            <Show when={!props.hideName}>
                <span class="text-sm font-medium text-gray-100 truncate">
                    {props.nameMaxLength
                        ? overflowEllipsis(name(), props.nameMaxLength)
                        : name()}
                </span>
            </Show>
        </div>
    );
}
