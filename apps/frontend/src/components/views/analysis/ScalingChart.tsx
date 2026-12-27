import { createMemo } from "solid-js";
import type {
    ChartData,
    ChartOptions,
    Plugin,
    ScriptableContext,
} from "chart.js";
import type { SmoothedScalingCurve } from "@shakedown/core/src/draft/analysis-view";
import {
    SCALING_BUCKET_FULL_LABELS,
    SCALING_BUCKET_SHORT_LABELS,
    type ScalingCurveSummary,
    analyzeScalingCurve,
} from "../../../utils/scalingCurve";
import { Chart } from "../../common/Chart";

type Props = {
    curve: SmoothedScalingCurve;
    compact?: boolean;
};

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
    // Keep latest summary in a mutable ref so the mounted Chart.js plugin stays reactive
    let latestSummary: ScalingCurveSummary = {
        breakpoints: [],
        badgeLabel: "",
        badgeTone: "neutral",
        peakLabel: "",
        bestBucketIndex: 0,
    };
    let latestCompact = false;

    const summary = createMemo(() => {
        const next = analyzeScalingCurve(props.curve);
        latestSummary = next;
        latestCompact = Boolean(props.compact);
        return next;
    });

    const breakpointPlugin: Plugin<"line"> = {
        id: "obsidianScalingBreakpoints",
        afterDatasetsDraw(chart) {
            const { x: xScale, y: yScale } = chart.scales;
            const area = chart.chartArea;
            if (!xScale || !yScale || !area) return;

            const bps = latestSummary.breakpoints;
            if (bps.length === 0) return;

            const y50 = yScale.getPixelForValue(50);
            if (!Number.isFinite(y50) || y50 < area.top || y50 > area.bottom) {
                return;
            }

            const compact = latestCompact;
            const ctx = chart.ctx;
            ctx.save();

            for (const bp of bps) {
                const low = Math.floor(bp.indexPos);
                const high = Math.ceil(bp.indexPos);
                const frac = bp.indexPos - low;
                const x0 = xScale.getPixelForValue(low);
                const x1 = xScale.getPixelForValue(high);
                const x = x0 + frac * (x1 - x0);
                if (!Number.isFinite(x) || x < area.left || x > area.right) {
                    continue;
                }

                const accent = bp.direction === "up" ? "#60A5FA" : "#F87171";
                const strokeSoft =
                    bp.direction === "up"
                        ? "rgba(96, 165, 250, 0.45)"
                        : "rgba(248, 113, 113, 0.45)";

                // Vertical dashed line at 50% crossing
                ctx.save();
                ctx.beginPath();
                ctx.setLineDash([3, 3]);
                ctx.lineWidth = 1;
                ctx.strokeStyle = strokeSoft;
                ctx.moveTo(x, area.top + 1);
                ctx.lineTo(x, area.bottom);
                ctx.stroke();
                ctx.restore();

                // Marker ring directly on 50% baseline
                ctx.beginPath();
                ctx.arc(x, y50, compact ? 3 : 4, 0, Math.PI * 2);
                ctx.fillStyle = "#101218";
                ctx.fill();
                ctx.lineWidth = 1.75;
                ctx.strokeStyle = accent;
                ctx.stroke();

                // Compact ~XXm tag above line (fallback below if close to top edge)
                const fontSize = compact ? 9 : 10;
                ctx.font = `600 ${fontSize}px ${INTER_FONT_FAMILY}`;
                const padX = compact ? 4 : 5;
                const tagH = compact ? 13 : 16;
                const tagW = ctx.measureText(bp.label).width + padX * 2;
                const clampedX = Math.max(
                    area.left + 1,
                    Math.min(area.right - tagW - 1, x - tagW / 2),
                );
                const placeBelow = y50 - area.top < tagH + 10;
                const tagY = placeBelow
                    ? Math.min(area.bottom - tagH - 1, y50 + 6)
                    : Math.max(area.top + 1, y50 - tagH - 7);

                ctx.fillStyle = "rgba(16, 18, 24, 0.92)";
                ctx.strokeStyle = strokeSoft;
                ctx.lineWidth = 1;
                ctx.beginPath();
                const r = 4;
                ctx.moveTo(clampedX + r, tagY);
                ctx.lineTo(clampedX + tagW - r, tagY);
                ctx.quadraticCurveTo(clampedX + tagW, tagY, clampedX + tagW, tagY + r);
                ctx.lineTo(clampedX + tagW, tagY + tagH - r);
                ctx.quadraticCurveTo(
                    clampedX + tagW,
                    tagY + tagH,
                    clampedX + tagW - r,
                    tagY + tagH,
                );
                ctx.lineTo(clampedX + r, tagY + tagH);
                ctx.quadraticCurveTo(clampedX, tagY + tagH, clampedX, tagY + tagH - r);
                ctx.lineTo(clampedX, tagY + r);
                ctx.quadraticCurveTo(clampedX, tagY, clampedX + r, tagY);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = accent;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(bp.label, clampedX + tagW / 2, tagY + tagH / 2 + 0.5);
            }

            ctx.restore();
        },
    };

    const labels = createMemo(() =>
        props.curve.points.map(
            (_p, idx) => SCALING_BUCKET_SHORT_LABELS[idx] ?? `T${idx + 1}`,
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

    const data = createMemo<ChartData<"line">>(() => {
        // Track summary() so latestSummary is always updated before Chart.js redraws
        summary();
        return {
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
        };
    });

    const options = createMemo<ChartOptions<"line">>(() => {
        const bounds = yBounds();
        // Also touch summary() so option refreshes trigger redraw
        summary();
        return {
            responsive: true,
            maintainAspectRatio: false,
            layout: {
                padding: {
                    top: props.compact ? 4 : 8,
                    right: props.compact ? 4 : 6,
                },
            },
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
                        title: (items) => {
                            const idx = items[0]?.dataIndex ?? 0;
                            return (
                                SCALING_BUCKET_FULL_LABELS[idx] ??
                                SCALING_BUCKET_SHORT_LABELS[idx] ??
                                `Bucket ${idx + 1}`
                            );
                        },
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
                        color: props.compact ? "#9CA3AF" : "#A1A1AA",
                        maxRotation: 0,
                        autoSkip: false,
                        font: {
                            family: INTER_FONT_FAMILY,
                            size: props.compact ? 9.5 : 11,
                            weight: 500,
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
                            size: props.compact ? 9.5 : 11,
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
            plugins={[dashedFiftyPlugin, breakpointPlugin]}
        />
    );
}
