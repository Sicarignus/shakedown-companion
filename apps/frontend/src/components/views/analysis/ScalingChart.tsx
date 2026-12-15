import { createMemo } from "solid-js";
import type {
    ChartData,
    ChartOptions,
    Plugin,
    ScriptableContext,
} from "chart.js";
import type { SmoothedScalingCurve } from "@shakedown/core/src/draft/analysis-view";
import { Chart } from "../../common/Chart";

type Props = {
    curve: SmoothedScalingCurve;
    compact?: boolean;
};

const DEFAULT_BUCKET_LABELS = [
    "0-20m",
    "20-25m",
    "25-30m",
    "30-35m",
    "35+m",
];

const INTER_FONT_FAMILY =
    'Inter, "Segoe UI Variable", system-ui, -apple-system, sans-serif';

const dashedFiftyPlugin: Plugin<"line"> = {
    id: "obsidianDashedFiftyLine",
    beforeDatasetsDraw(chart) {
        const yScale = chart.scales.y;
        const area = chart.chartArea;
        if (!yScale || !area) return;

        const y = yScale.getPixelForValue(50);
        if (!Number.isFinite(y) || y < area.top || y > area.bottom) return;

        const ctx = chart.ctx;
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
        ctx.moveTo(area.left, y);
        ctx.lineTo(area.right, y);
        ctx.stroke();
        ctx.restore();
    },
};

export function ScalingChart(props: Props) {
    const labels = createMemo(() =>
        props.curve.points.map(
            (p, idx) =>
                (p as { label?: string; timeLabel?: string }).label ??
                (p as { label?: string; timeLabel?: string }).timeLabel ??
                DEFAULT_BUCKET_LABELS[idx] ??
                `T${idx + 1}`,
        ),
    );

    const values = createMemo(() =>
        props.curve.points.map((p) => Number(p.anchoredWinratePct.toFixed(2))),
    );

    const yBounds = createMemo(() => {
        const vals = values();
        const maxDeviation = Math.max(
            props.compact ? 4 : 5,
            ...vals.map((v) => Math.abs(v - 50)),
        );
        const step = Math.ceil((maxDeviation + 1.5) / 2) * 2;
        return {
            min: Math.max(25, 50 - step),
            max: Math.min(75, 50 + step),
        };
    });

    const data = createMemo<ChartData<"line">>(() => ({
        labels: labels(),
        datasets: [
            {
                label: "Ally Winrate",
                data: values(),
                borderWidth: props.compact ? 2 : 2.25,
                tension: 0.35,
                fill: {
                    target: { value: 50 },
                    above: "rgba(59, 130, 246, 0.16)",
                    below: "rgba(239, 68, 68, 0.16)",
                },
                borderColor: (ctx: ScriptableContext<"line">) => {
                    const { chart } = ctx;
                    const { chartArea, scales } = chart;
                    if (!chartArea || !scales.y) return "#60A5FA";

                    const y50 = scales.y.getPixelForValue(50);
                    const totalHeight = chartArea.bottom - chartArea.top;
                    if (totalHeight <= 0) return "#60A5FA";

                    const stop = Math.max(
                        0,
                        Math.min(1, (y50 - chartArea.top) / totalHeight),
                    );
                    const gradient = chart.ctx.createLinearGradient(
                        0,
                        chartArea.top,
                        0,
                        chartArea.bottom,
                    );
                    gradient.addColorStop(0, "#60A5FA");
                    gradient.addColorStop(stop, "#60A5FA");
                    gradient.addColorStop(stop, "#F87171");
                    gradient.addColorStop(1, "#F87171");
                    return gradient;
                },
                pointRadius: props.compact ? 2 : 3.5,
                pointHoverRadius: props.compact ? 4 : 5.5,
                pointBackgroundColor: (ctx: ScriptableContext<"line">) => {
                    const v = ctx.parsed?.y ?? 50;
                    return v >= 50 ? "#60A5FA" : "#F87171";
                },
                pointBorderColor: "#101218",
                pointBorderWidth: 1.5,
            },
        ],
    }));

    const options = createMemo<ChartOptions<"line">>(() => {
        const bounds = yBounds();
        return {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: "index",
                intersect: false,
            },
            plugins: {
                legend: {
                    display: false,
                },
                tooltip: {
                    backgroundColor: "#171A23",
                    borderColor: "rgba(255, 255, 255, 0.11)",
                    borderWidth: 1,
                    titleColor: "#F4F4F5",
                    bodyColor: "#E4E4E7",
                    titleFont: {
                        family: INTER_FONT_FAMILY,
                        size: 12,
                        weight: 600,
                    },
                    bodyFont: {
                        family: INTER_FONT_FAMILY,
                        size: 12,
                    },
                    padding: 10,
                    cornerRadius: 8,
                    displayColors: false,
                    callbacks: {
                        label: (item) => {
                            const val = Number(item.parsed.y ?? 50);
                            const delta = val - 50;
                            const sign = delta >= 0 ? "+" : "";
                            return `Ally ${val.toFixed(2)}% (${sign}${delta.toFixed(2)}%)`;
                        },
                    },
                },
            },
            scales: {
                x: {
                    grid: {
                        display: false,
                    },
                    border: {
                        display: false,
                    },
                    ticks: {
                        color: "#71717A",
                        font: {
                            family: INTER_FONT_FAMILY,
                            size: props.compact ? 10 : 11.5,
                        },
                        padding: props.compact ? 2 : 6,
                    },
                },
                y: {
                    min: bounds.min,
                    max: bounds.max,
                    border: {
                        display: false,
                    },
                    grid: {
                        color: "rgba(255, 255, 255, 0.05)",
                    },
                    ticks: {
                        color: "#71717A",
                        maxTicksLimit: props.compact ? 3 : 5,
                        font: {
                            family: INTER_FONT_FAMILY,
                            size: props.compact ? 10 : 11.5,
                        },
                        padding: props.compact ? 4 : 8,
                        callback: (value) => `${Number(value).toFixed(0)}%`,
                    },
                },
            },
        };
    });

    return (
        <Chart
            type="line"
            data={data()}
            options={options()}
            plugins={[dashedFiftyPlugin]}
        />
    );
}
