import { JSX, Show, splitProps } from "solid-js";
import { useDataset } from "../../contexts/DatasetContext";
import { cn } from "../../utils/style";

export function ChampionIcon(
    props: {
        championKey: string;
        imgClass?: string;
        size: number;
    } & JSX.HTMLAttributes<HTMLDivElement>,
) {
    const [, other] = splitProps(props, ["championKey", "imgClass", "size"]);
    const { dataset, aramDataset, arenaDataset } = useDataset();

    const champ = () =>
        dataset()?.championData[props.championKey] ??
        aramDataset()?.championData[props.championKey] ??
        arenaDataset()?.championData[props.championKey];
    const version = () =>
        dataset()?.version ??
        aramDataset()?.version ??
        arenaDataset()?.version ??
        "";

    return (
        <div
            {...other}
            class={cn("relative overflow-hidden rounded-sm bg-[#171A23]", props.class)}
            style={{
                width: props.size + "px",
                height: props.size + "px",
            }}
        >
            <Show
                when={champ() && version()}
                fallback={
                    <div class="w-full h-full flex items-center justify-center text-[10px] text-zinc-500">
                        ?
                    </div>
                }
            >
                <img
                    src={`https://ddragon.leagueoflegends.com/cdn/${version()}/img/champion/${champ()!.id}.png`}
                    loading="lazy"
                    class={`absolute ${props.imgClass ?? ""}`}
                    alt={champ()!.name}
                    style={{
                        width: props.size * 1.11 + "px",
                        height: props.size * 1.11 + "px",
                        "max-width": props.size * 1.11 + "px",
                        top: -props.size * 0.055 + "px",
                        left: -props.size * 0.055 + "px",
                    }}
                />
            </Show>
        </div>
    );
}
