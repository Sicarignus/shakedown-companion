import { createEffect, onCleanup, onMount } from "solid-js";
import ChartJs, {
    type ChartData,
    type ChartOptions,
    type ChartType,
    type Plugin,
} from "chart.js/auto";
import { cn } from "../../utils/style";

ChartJs.defaults.backgroundColor = "#3B82F6";
ChartJs.defaults.borderColor = "rgba(255, 255, 255, 0.06)";
ChartJs.defaults.color = "#9CA3AF";
ChartJs.defaults.font.family =
    'Inter, "Segoe UI Variable", system-ui, -apple-system, sans-serif';
ChartJs.defaults.font.size = 12;

export type Props<T extends ChartType = ChartType> = {
    type: T;
    data: ChartData<T>;
    options?: ChartOptions<T>;
    plugins?: Plugin<T>[];
    class?: string;
};

export function Chart<T extends ChartType = ChartType>(props: Props<T>) {
    let canvasEl: HTMLCanvasElement | undefined;
    let instance: ChartJs<T> | undefined;

    onMount(() => {
        if (!canvasEl) return;
        instance = new ChartJs(canvasEl, {
            type: props.type,
            data: props.data,
            options: props.options,
            plugins: props.plugins,
        });
    });

    createEffect(() => {
        const nextData = props.data;
        const nextOptions = props.options;
        if (!instance) return;
        instance.data = nextData;
        if (nextOptions) {
            instance.options = nextOptions;
        }
        instance.update("none");
    });

    onCleanup(() => {
        instance?.destroy();
        instance = undefined;
    });

    return (
        <div class={cn("relative w-full h-full", props.class)}>
            <canvas ref={canvasEl} />
        </div>
    );
}
