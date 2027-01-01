import { For, Show, createMemo, createSignal } from "solid-js";
import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "@shakedown/core/src/builds/itemBuilds";
import type { ChampionRoleData } from "@shakedown/core/src/models/dataset/ChampionRoleData";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import type { Role } from "@shakedown/core/src/models/Role";
import { SCALING_BUCKET_META } from "../../utils/scalingCurve";
import { cn } from "../../utils/style";

export const MIN_CURVE_BUCKET_GAMES = 50;

export type ChampionTimePoint = {
    bucketIndex: number;
    shortLabel: string;
    fullLabel: string;
    winratePct: number; // Raw unshrunk WR (0..100)
    games: number;
};

export type ResolvedChampionTimeSeries = {
    points: ChampionTimePoint[];
    used30Day: boolean;
};

function hasValidBucketData(roleData: ChampionRoleData | undefined): boolean {
    const buckets = roleData?.statsByTime?.slice(0, 5) ?? [];
    return buckets.some(
        (b) =>
            Boolean(b) &&
            Number.isFinite(b.games) &&
            Number.isFinite(b.wins) &&
            b.games > 0,
    );
}

function isAdequateCurrentPatchStatsByTime(
    roleData: ChampionRoleData | undefined,
): boolean {
    if (!roleData || roleData.games < LOW_SAMPLE_PATCH_GAMES_THRESHOLD) {
        return false;
    }
    const buckets = roleData.statsByTime?.slice(0, 5) ?? [];
    const nonEmpty = buckets.filter(
        (b) =>
            Boolean(b) &&
            Number.isFinite(b.games) &&
            Number.isFinite(b.wins) &&
            b.games > 0,
    );
    if (nonEmpty.length === 0) return false;
    return nonEmpty.every((b) => b.games >= MIN_CURVE_BUCKET_GAMES);
}

function toRawTimePoints(
    statsByTime: ChampionRoleData["statsByTime"] | undefined,
): ChampionTimePoint[] {
    const points: ChampionTimePoint[] = [];
    const slice = statsByTime?.slice(0, 5) ?? [];
    for (let idx = 0; idx < SCALING_BUCKET_META.length; idx++) {
        const bucket = slice[idx];
        if (
            !bucket ||
            !Number.isFinite(bucket.games) ||
            !Number.isFinite(bucket.wins) ||
            bucket.games <= 0
        ) {
            continue;
        }
        const meta = SCALING_BUCKET_META[idx]!;
        const clampedWins = Math.min(bucket.games, Math.max(0, bucket.wins));
        points.push({
            bucketIndex: idx,
            shortLabel: meta.shortLabel,
            fullLabel: meta.fullLabel,
            winratePct: (clampedWins / bucket.games) * 100,
            games: Math.round(bucket.games),
        });
    }
    return points;
}

/**
 * Resolves raw, unshrunk per-champion SR winrate-by-gametime buckets (Invariant #4).
 * Uses `current-patch` only when role games >= LOW_SAMPLE_PATCH_GAMES_THRESHOLD
 * and every non-empty bucket has >= 50 games; otherwise falls back to `30-days`.
 */
export function resolveChampionTimeBuckets(
    currDataset: Dataset | undefined,
    fullDataset: Dataset | undefined,
    championKey: string,
    role: Role | undefined,
): ResolvedChampionTimeSeries {
    if (role === undefined) {
        return { points: [], used30Day: false };
    }

    const currRole = currDataset?.championData[championKey]?.statsByRole[role];
    const fullRole = fullDataset?.championData[championKey]?.statsByRole[role];

    if (isAdequateCurrentPatchStatsByTime(currRole)) {
        return {
            points: toRawTimePoints(currRole?.statsByTime),
            used30Day: false,
        };
    }

    if (hasValidBucketData(fullRole)) {
        return {
            points: toRawTimePoints(fullRole?.statsByTime),
            used30Day: true,
        };
    }

    if (hasValidBucketData(currRole)) {
        return {
            points: toRawTimePoints(currRole?.statsByTime),
            used30Day: false,
        };
    }

    return { points: [], used30Day: false };
}

function computeMonotoneTangents(pts: readonly { x: number; y: number }[]) {
    const n = pts.length;
    const tangents: number[] = new Array(n).fill(0);
    if (n <= 1) return tangents;

    const slopes: number[] = [];
    for (let i = 0; i < n - 1; i++) {
        const dx = pts[i + 1]!.x - pts[i]!.x;
        slopes.push(dx !== 0 ? (pts[i + 1]!.y - pts[i]!.y) / dx : 0);
    }

    tangents[0] = slopes[0] ?? 0;
    tangents[n - 1] = slopes[n - 2] ?? 0;

    for (let i = 1; i < n - 1; i++) {
        const d0 = slopes[i - 1]!;
        const d1 = slopes[i]!;
        tangents[i] = d0 * d1 <= 0 ? 0 : (d0 + d1) / 2;
    }

    for (let i = 0; i < n - 1; i++) {
        const d = slopes[i]!;
        if (Math.abs(d) < 1e-6) {
            tangents[i] = 0;
            tangents[i + 1] = 0;
            continue;
        }
        const a = tangents[i]! / d;
        const b = tangents[i + 1]! / d;
        const s = a * a + b * b;
        if (s > 9) {
            const t = 3 / Math.sqrt(s);
            tangents[i] = t * a * d;
            tangents[i + 1] = t * b * d;
        }
    }

    return tangents;
}

function buildSmoothLinePath(pts: readonly { x: number; y: number }[]): string {
    if (pts.length === 0) return "";
    if (pts.length === 1) {
        return `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
    }
    const tangents = computeMonotoneTangents(pts);
    let d = `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i]!;
        const p1 = pts[i + 1]!;
        const dx = (p1.x - p0.x) / 3;
        const cp1x = p0.x + dx;
        const cp1y = p0.y + tangents[i]! * dx;
        const cp2x = p1.x - dx;
        const cp2y = p1.y - tangents[i + 1]! * dx;
        d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
    }
    return d;
}

function buildAreaPath(
    pts: readonly { x: number; y: number }[],
    baselineY: number,
): string {
    if (pts.length < 2) return "";
    const line = buildSmoothLinePath(pts);
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    return `${line} L ${last.x.toFixed(2)} ${baselineY.toFixed(2)} L ${first.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;
}

let sparklineIdCounter = 0;

type Props = {
    series: ResolvedChampionTimeSeries;
    class?: string;
};

const SVG_W = 100;
const SVG_H = 100;
const PAD_X_PCT = 8;
const PAD_TOP_PCT = 12;
const PAD_BOTTOM_PCT = 12;

export function ChampionScalingSparkline(props: Props) {
    const clipId = `champ-spark-${++sparklineIdCounter}`;
    const [hoveredBucket, setHoveredBucket] = createSignal<number | null>(null);

    const pointsByBucket = createMemo(() => {
        const map = new Map<number, ChampionTimePoint>();
        for (const p of props.series.points) {
            map.set(p.bucketIndex, p);
        }
        return map;
    });

    const yBounds = createMemo(() => {
        const pts = props.series.points;
        const maxDev = Math.max(
            4,
            ...pts.map((p) => Math.abs(p.winratePct - 50)),
        );
        const halfRange = Math.max(
            6,
            Math.min(50, Math.ceil((maxDev + 1.5) / 2) * 2),
        );
        return {
            min: 50 - halfRange,
            max: 50 + halfRange,
            halfRange,
        };
    });

    const bucketToXPct = (bucketIndex: number) =>
        PAD_X_PCT + (bucketIndex / 4) * (SVG_W - PAD_X_PCT * 2);

    const valToYPct = (winratePct: number) => {
        const { halfRange } = yBounds();
        const plotH = SVG_H - PAD_TOP_PCT - PAD_BOTTOM_PCT;
        const midY = PAD_TOP_PCT + plotH / 2;
        const ratio = Math.max(-1, Math.min(1, (winratePct - 50) / halfRange));
        return midY - ratio * (plotH / 2);
    };

    const coords = createMemo(() =>
        props.series.points.map((pt) => ({
            ...pt,
            x: bucketToXPct(pt.bucketIndex),
            y: valToYPct(pt.winratePct),
        })),
    );

    // Split into contiguous runs when middle buckets are missing so we never fabricate missing segments
    const contiguousRuns = createMemo(() => {
        const all = coords();
        const runs: (typeof all)[] = [];
        for (const pt of all) {
            const lastRun = runs[runs.length - 1];
            const lastPt = lastRun?.[lastRun.length - 1];
            if (lastRun && lastPt && pt.bucketIndex === lastPt.bucketIndex + 1) {
                lastRun.push(pt);
            } else {
                runs.push([pt]);
            }
        }
        return runs;
    });

    const hoveredPoint = createMemo(() => {
        const idx = hoveredBucket();
        if (idx === null) return undefined;
        return coords().find((c) => c.bucketIndex === idx);
    });

    return (
        <div class={cn("flex flex-col gap-1.5 min-w-0", props.class)}>
            <div class="flex items-center justify-between gap-2 min-w-0">
                <div class="flex items-center gap-1.5 min-w-0">
                    <span class="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        Winrate by Gametime
                    </span>
                    <Show when={props.series.used30Day}>
                        <span class="px-1 py-0.5 rounded bg-amber-400/10 border border-amber-400/20 text-[9px] font-medium leading-none text-amber-300/85 shrink-0">
                            30D
                        </span>
                    </Show>
                </div>
                <span class="text-[10px] text-zinc-600 tabular-nums shrink-0">
                    50% ref
                </span>
            </div>

            <Show
                when={props.series.points.length > 0}
                fallback={
                    <div class="h-[68px] flex items-center justify-center text-xs text-zinc-500">
                        No game-length data
                    </div>
                }
            >
                <div class="flex flex-col gap-1 min-w-0">
                    <div
                        class="relative h-[68px] w-full min-w-0 pl-8"
                        onMouseLeave={() => setHoveredBucket(null)}
                    >
                        {/* Crisp Y-axis bounds (HTML to avoid SVG text stretching) */}
                        <div class="absolute left-0 inset-y-0 w-7 text-[9.5px] leading-none text-zinc-500 tabular-nums text-right select-none pointer-events-none">
                            <span
                                class="absolute right-0 -translate-y-1/2"
                                style={{ top: `${PAD_TOP_PCT}%` }}
                            >
                                {Math.round(yBounds().max)}%
                            </span>
                            <span class="absolute right-0 top-1/2 -translate-y-1/2 text-zinc-400">
                                50%
                            </span>
                            <span
                                class="absolute right-0 translate-y-1/2"
                                style={{ bottom: `${PAD_BOTTOM_PCT}%` }}
                            >
                                {Math.round(yBounds().min)}%
                            </span>
                        </div>

                        <div class="relative w-full h-full">
                            {/* Stretched SVG plot layer with non-scaling stroke */}
                            <svg
                                viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                                preserveAspectRatio="none"
                                class="w-full h-full block overflow-visible"
                                aria-hidden="true"
                            >
                                <defs>
                                    <clipPath id={`${clipId}-above`}>
                                        <rect x="0" y="0" width={SVG_W} height="50" />
                                    </clipPath>
                                    <clipPath id={`${clipId}-below`}>
                                        <rect x="0" y="50" width={SVG_W} height="50" />
                                    </clipPath>
                                    <linearGradient
                                        id={`${clipId}-grad-above`}
                                        x1="0"
                                        y1="0"
                                        x2="0"
                                        y2="50"
                                        gradientUnits="userSpaceOnUse"
                                    >
                                        <stop offset="0%" stop-color="#60A5FA" stop-opacity="0.28" />
                                        <stop offset="100%" stop-color="#60A5FA" stop-opacity="0.02" />
                                    </linearGradient>
                                    <linearGradient
                                        id={`${clipId}-grad-below`}
                                        x1="0"
                                        y1="50"
                                        x2="0"
                                        y2="100"
                                        gradientUnits="userSpaceOnUse"
                                    >
                                        <stop offset="0%" stop-color="#F87171" stop-opacity="0.02" />
                                        <stop offset="100%" stop-color="#F87171" stop-opacity="0.28" />
                                    </linearGradient>
                                </defs>

                                {/* Dashed 50% baseline */}
                                <line
                                    x1="0"
                                    y1="50"
                                    x2={SVG_W}
                                    y2="50"
                                    stroke="rgba(255,255,255,0.2)"
                                    stroke-width="1"
                                    stroke-dasharray="3 3"
                                    vector-effect="non-scaling-stroke"
                                />

                                <For each={contiguousRuns()}>
                                    {(run) => {
                                        const linePath = () => buildSmoothLinePath(run);
                                        const areaPath = () => buildAreaPath(run, 50);
                                        return (
                                            <Show when={run.length >= 2}>
                                                <path
                                                    d={areaPath()}
                                                    fill={`url(#${clipId}-grad-above)`}
                                                    clip-path={`url(#${clipId}-above)`}
                                                />
                                                <path
                                                    d={areaPath()}
                                                    fill={`url(#${clipId}-grad-below)`}
                                                    clip-path={`url(#${clipId}-below)`}
                                                />
                                                <path
                                                    d={linePath()}
                                                    fill="none"
                                                    stroke="#60A5FA"
                                                    stroke-width="1.75"
                                                    stroke-linecap="round"
                                                    stroke-linejoin="round"
                                                    vector-effect="non-scaling-stroke"
                                                    clip-path={`url(#${clipId}-above)`}
                                                />
                                                <path
                                                    d={linePath()}
                                                    fill="none"
                                                    stroke="#F87171"
                                                    stroke-width="1.75"
                                                    stroke-linecap="round"
                                                    stroke-linejoin="round"
                                                    vector-effect="non-scaling-stroke"
                                                    clip-path={`url(#${clipId}-below)`}
                                                />
                                            </Show>
                                        );
                                    }}
                                </For>
                            </svg>

                            {/* Vertical hover guide */}
                            <Show when={hoveredPoint()}>
                                {(pt) => (
                                    <div
                                        class="absolute inset-y-0 w-px bg-white/15 pointer-events-none"
                                        style={{ left: `${pt().x}%` }}
                                    />
                                )}
                            </Show>

                            {/* Crisp circular data dots */}
                            <For each={coords()}>
                                {(pt) => {
                                    const isActive = () =>
                                        hoveredBucket() === pt.bucketIndex;
                                    const isAbove = () => pt.winratePct >= 50;
                                    return (
                                        <span
                                            class={cn(
                                                "absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#141720] pointer-events-none transition-transform duration-100",
                                                isAbove()
                                                    ? "bg-blue-400"
                                                    : "bg-rose-400",
                                                isActive()
                                                    ? "w-2.5 h-2.5 ring-2 ring-white/30 z-10"
                                                    : "w-1.5 h-1.5",
                                            )}
                                            style={{
                                                left: `${pt.x}%`,
                                                top: `${pt.y}%`,
                                            }}
                                        />
                                    );
                                }}
                            </For>

                            {/* Interactive 5-bucket hover hit columns */}
                            <div class="absolute inset-0 grid grid-cols-5">
                                <For each={SCALING_BUCKET_META}>
                                    {(_meta, idx) => (
                                        <div
                                            class="h-full cursor-crosshair"
                                            onMouseEnter={() => {
                                                if (pointsByBucket().has(idx())) {
                                                    setHoveredBucket(idx());
                                                } else {
                                                    setHoveredBucket(null);
                                                }
                                            }}
                                        />
                                    )}
                                </For>
                            </div>

                            {/* Floating hover tooltip clamped cleanly inside container */}
                            <Show when={hoveredPoint()}>
                                {(pt) => (
                                    <div
                                        class={cn(
                                            "absolute bottom-full mb-1.5 z-20 pointer-events-none whitespace-nowrap rounded-lg bg-[#171A23] border border-white/[0.11] px-2.5 py-1.5 shadow-xl text-[11px] tabular-nums",
                                            pt().bucketIndex <= 1
                                                ? "left-0"
                                                : pt().bucketIndex >= 3
                                                  ? "right-0"
                                                  : "-translate-x-1/2",
                                        )}
                                        style={
                                            pt().bucketIndex === 2
                                                ? { left: `${pt().x}%` }
                                                : undefined
                                        }
                                    >
                                        <div class="font-medium text-zinc-200 leading-tight">
                                            {pt().fullLabel}
                                        </div>
                                        <div class="flex items-center gap-2 mt-0.5 leading-tight">
                                            <span
                                                class={cn(
                                                    "font-semibold",
                                                    pt().winratePct >= 50
                                                        ? "text-blue-400"
                                                        : "text-rose-400",
                                                )}
                                            >
                                                {pt().winratePct.toFixed(2)}% WR
                                            </span>
                                            <span class="text-zinc-400">
                                                {pt().games.toLocaleString()}{" "}
                                                games
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </Show>
                        </div>
                    </div>

                    {/* X-axis bucket labels */}
                    <div class="relative h-3.5 pl-8">
                        <div class="relative w-full h-full">
                            <For each={SCALING_BUCKET_META}>
                                {(meta, idx) => (
                                    <span
                                        class={cn(
                                            "absolute top-0 -translate-x-1/2 text-[9.5px] leading-none whitespace-nowrap tabular-nums",
                                            hoveredBucket() === idx()
                                                ? "text-zinc-200 font-medium"
                                                : pointsByBucket().has(idx())
                                                  ? "text-zinc-500"
                                                  : "text-zinc-700",
                                        )}
                                        style={{ left: `${bucketToXPct(idx())}%` }}
                                    >
                                        {meta.shortLabel}
                                    </span>
                                )}
                            </For>
                        </div>
                    </div>
                </div>
            </Show>
        </div>
    );
}
