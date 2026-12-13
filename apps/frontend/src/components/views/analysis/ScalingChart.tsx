import type { ChartConfiguration } from "chart.js";
import {
    MAX_ANCHORED_WINRATE_PCT,
    MIN_ANCHORED_WINRATE_PCT,
    SmoothedScalingCurve,
    formatSignedDelta,
} from "@draftgap/core/src/draft/analysis-view";
import { SHORT_ROLE_LABELS } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { championName } from "../../../utils/i18n";
import { Chart } from "../../common/Chart";

type Props = {
    curve: SmoothedScalingCurve;
    compact?: boolean;
};

export function ScalingChart(props: Props) {
    const { dataset } = useDataset();
    const { config } = useUser();

    const champLabel = (key: string) => {
        const champ = dataset()?.championData[key];
        return champ ? championName(champ, config) : key;
    };

    const yBounds = () => {
        const values = props.curve.points.map((p) => p.anchoredWinratePct);
        const rawMin = values.length > 0 ? Math.min(...values) : 50;
        const rawMax = values.length > 0 ? Math.max(...values) : 50;

        // Include 50% reference line across typical and strong early/late swings
        const includeMidline = rawMin <= 65 && rawMax >= 35;
        const baseMin = includeMidline ? Math.min(rawMin, 50) : rawMin;
        const baseMax = includeMidline ? Math.max(rawMax, 50) : rawMax;

        const min = Math.max(
            Math.max(20, MIN_ANCHORED_WINRATE_PCT - 2),
            Math.floor(baseMin - 2),
        );
        const max = Math.min(
            Math.min(80, MAX_ANCHORED_WINRATE_PCT + 2),
            Math.ceil(baseMax + 2),
        );

        if (max - min < 6) {
            const center = (min + max) / 2;
            return {
                min: Math.max(MIN_ANCHORED_WINRATE_PCT, Math.floor(center - 3)),
                max: Math.min(MAX_ANCHORED_WINRATE_PCT, Math.ceil(center + 3)),
            };
        }

        return { min, max };
    };

    return (
        <Chart
            chart={
                {
                    type: "line",
                    data: {
                        labels: props.curve.points.map((p) => p.label),
                        datasets: [
                            {
                                label: "Anchored Win Chance",
                                data: props.curve.points.map(
                                    (p) =>
                                        Math.round(p.anchoredWinratePct * 100) /
                                        100,
                                ),
                                borderColor: "#3b82f6",
                                borderWidth: props.compact ? 2.5 : 3,
                                pointRadius: props.compact ? 3 : 4.5,
                                pointHoverRadius: props.compact ? 5 : 6.5,
                                pointBackgroundColor: props.curve.points.map(
                                    (p) =>
                                        p.anchoredWinratePct >= 50
                                            ? "#60a5fa"
                                            : "#f87171",
                                ),
                                pointBorderColor: "#111114",
                                pointBorderWidth: 1.5,
                                tension: 0.25,
                                fill: {
                                    target: { value: 50 },
                                    above: "rgba(59, 130, 246, 0.22)",
                                    below: "rgba(239, 68, 68, 0.22)",
                                },
                                segment: {
                                    borderColor(ctx) {
                                        const avg =
                                            ((ctx.p0.parsed.y ?? 50) +
                                                (ctx.p1.parsed.y ?? 50)) /
                                            2;
                                        return avg >= 50
                                            ? "#3b82f6"
                                            : "#ef4444";
                                    },
                                },
                            },
                        ],
                    },
                    options: {
                        layout: {
                            padding: {
                                top: 8,
                                right: 10,
                                bottom: 2,
                                left: 2,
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
                                backgroundColor: "#1f1f23",
                                borderColor: "rgba(255, 255, 255, 0.14)",
                                borderWidth: 1,
                                titleFont: {
                                    family: "OpenSans, sans-serif",
                                    size: 12,
                                    weight: "bold",
                                },
                                bodyFont: {
                                    family: "OpenSans, sans-serif",
                                    size: 11,
                                },
                                callbacks: {
                                    title(items) {
                                        const idx = items[0]?.dataIndex ?? 0;
                                        const point = props.curve.points[idx];
                                        if (!point) return "";
                                        return `${point.label} min · ${point.anchoredWinratePct.toFixed(1)}% (${formatSignedDelta(point.allyAdvantageDeltaPct, 1)}% vs 50%)`;
                                    },
                                    label(context) {
                                        const point =
                                            props.curve.points[
                                                context.dataIndex
                                            ];
                                        if (!point) return [];

                                        const lines = [
                                            `Draft Score Anchor: ${props.curve.actualDraftScorePct.toFixed(2)}% · Tempo Shift: ${formatSignedDelta(point.tempoShiftPct, 1)}%`,
                                        ];

                                        const topAlly = [...point.allyDrivers]
                                            .sort(
                                                (a, b) =>
                                                    Math.abs(b.shapeDeltaPct) -
                                                    Math.abs(a.shapeDeltaPct),
                                            )
                                            .slice(0, 3);
                                        if (topAlly.length > 0) {
                                            lines.push("");
                                            lines.push(
                                                `Ally tempo (${formatSignedDelta(point.allyTempoShiftPct, 1)}%):`,
                                            );
                                            for (const d of topAlly) {
                                                lines.push(
                                                    `  ${SHORT_ROLE_LABELS[d.role]} ${champLabel(d.championKey)}: ${formatSignedDelta(d.shapeDeltaPct, 1)}%`,
                                                );
                                            }
                                        }

                                        const topEnemy = [...point.enemyDrivers]
                                            .sort(
                                                (a, b) =>
                                                    Math.abs(b.shapeDeltaPct) -
                                                    Math.abs(a.shapeDeltaPct),
                                            )
                                            .slice(0, 3);
                                        if (topEnemy.length > 0) {
                                            lines.push(
                                                `Enemy tempo (${formatSignedDelta(point.enemyTempoShiftPct, 1)}%):`,
                                            );
                                            for (const d of topEnemy) {
                                                lines.push(
                                                    `  ${SHORT_ROLE_LABELS[d.role]} ${champLabel(d.championKey)}: ${formatSignedDelta(d.shapeDeltaPct, 1)}%`,
                                                );
                                            }
                                        }

                                        return lines;
                                    },
                                },
                            },
                        },
                        scales: {
                            x: {
                                ticks: {
                                    color: "#a1a1aa",
                                    font: {
                                        family: "OpenSans, sans-serif",
                                        size: props.compact ? 10 : 11,
                                    },
                                },
                                grid: {
                                    color: "rgba(255, 255, 255, 0.05)",
                                },
                            },
                            y: {
                                min: yBounds().min,
                                max: yBounds().max,
                                ticks: {
                                    color: "#a1a1aa",
                                    font: {
                                        family: "OpenSans, sans-serif",
                                        size: props.compact ? 10 : 11,
                                    },
                                    callback(value) {
                                        const num = Number(value);
                                        if (!Number.isFinite(num)) return "";
                                        return `${num.toFixed(0)}%`;
                                    },
                                },
                                grid: {
                                    color(info) {
                                        if (info.tick.value === 50) {
                                            return "rgba(255, 255, 255, 0.4)";
                                        }
                                        return "rgba(255, 255, 255, 0.06)";
                                    },
                                    lineWidth(info) {
                                        return info.tick.value === 50 ? 1.5 : 1;
                                    },
                                },
                            },
                        },
                    },
                } as ChartConfiguration
            }
        />
    );
}
