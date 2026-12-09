import { createMemo, createSignal, For, Show } from "solid-js";
import { displayNameByRole, Role, ROLES } from "@draftgap/core/src/models/Role";
import {
    getRoleTierAvgWinrates,
    getRoleTotals,
} from "@draftgap/core/src/draft/calibration";
import {
    GLOBAL_LOGIT_TEMPERATURE,
    computeEffectiveBaseLogit,
    getChampionMatchPickratePct,
    logitToCalibratedRating,
} from "@draftgap/core/src/draft/scoring";
import { logit, sigmoid } from "@draftgap/core/src/rating/ratings";
import {
    CustomCurveConfig,
    metaFocusParams,
    MetaFocus,
    MetaFocusParams,
    resolveMetaFocusParams,
} from "@draftgap/core/src/risk/risk-level";
import { useDataset } from "../../contexts/DatasetContext";
import { useUser } from "../../contexts/UserContext";
import { championName } from "../../utils/i18n";
import { formatPercentage, getRatingClass } from "../../utils/rating";
import { RoleIcon } from "../icons/roles/RoleIcon";
import { cn } from "../../utils/style";

const MAX_PR = 24;
const MIN_WR = 0.47;
const MAX_WR = 0.56;

const W = 420;
const H = 200;
const PAD_L = 38;
const PAD_R = 14;
const PAD_T = 12;
const PAD_B = 26;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;

const PR_SAMPLES = [
    0.35, 0.6, 0.9, 1.25, 1.6, 2.0, 2.5, 3.0, 4.0, 5.5, 7.5, 10.0, 13.0, 16.5,
    20.0, 24.0,
];

function toX(pr: number) {
    return PAD_L + (Math.min(MAX_PR, Math.max(0, pr)) / MAX_PR) * PLOT_W;
}

function toY(wr: number) {
    const clamped = Math.min(MAX_WR, Math.max(MIN_WR, wr));
    return PAD_T + ((MAX_WR - clamped) / (MAX_WR - MIN_WR)) * PLOT_H;
}

function solveWinrateForScore(
    targetScore: number,
    prPct: number,
    roleTotalGames: number,
    tierAvgWinrate: number,
    params: MetaFocusParams,
) {
    const targetLogit = logit(targetScore) / GLOBAL_LOGIT_TEMPERATURE;
    const games = Math.max(200, (prPct / 200) * roleTotalGames);
    let lo = 0.4;
    let hi = 0.68;

    for (let i = 0; i < 22; i++) {
        const mid = (lo + hi) * 0.5;
        const baseLogit = computeEffectiveBaseLogit(
            games * mid,
            games,
            games * mid,
            games,
            prPct,
            params,
            false,
            tierAvgWinrate,
            0,
        );
        if (baseLogit < targetLogit) {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    return (lo + hi) * 0.5;
}

function colorForScore(score: number) {
    if (score >= 0.52) return "#3273fa";
    if (score >= 0.508) return "#7ea4f4";
    if (score >= 0.495) return "#e5e5e5";
    return "#fcb1b2";
}

type SliderSpec = {
    key: keyof CustomCurveConfig;
    label: string;
    hint: string;
    min: number;
    max: number;
    step: number;
    format: (v: number) => string;
};

const SLIDERS: SliderSpec[] = [
    {
        key: "pickrateRefPct",
        label: "Pickrate Trust Center",
        hint: "Pickrate (%) where positive winrate reaches 50% confidence",
        min: 0.5,
        max: 4.0,
        step: 0.05,
        format: (v) => `${v.toFixed(2)}%`,
    },
    {
        key: "pickrateExponent",
        label: "Curve Steepness",
        hint: "Higher = sharper drop-off below Trust Center; lower = broader curve",
        min: 0.8,
        max: 3.0,
        step: 0.05,
        format: (v) => v.toFixed(2),
    },
    {
        key: "lowPickratePenalty",
        label: "OTP Inflation Bias",
        hint: "Smooth log-odds bias subtracted at low effective PR to counter OTP inflation",
        min: 0,
        max: 15,
        step: 0.25,
        format: (v) => `-${v.toFixed(2)} Elo`,
    },
    {
        key: "metaPresenceBonus",
        label: "Meta Presence Bonus",
        hint: "Smooth sigmoid-gated bonus for high effective PR + bans (near 0 below ~48.6% WR)",
        min: 0,
        max: 5,
        step: 0.1,
        format: (v) => `+${v.toFixed(1)}`,
    },
    {
        key: "interactionDamping",
        label: "5v5 Interaction Damping",
        hint: "Full 5v5 matchup + synergy damping (automatically 100% on 1v1 counterpicks)",
        min: 0.5,
        max: 1.0,
        step: 0.02,
        format: (v) => `${(v * 100).toFixed(0)}%`,
    },
    {
        key: "blindPickRiskWeight",
        label: "Blind-Pick Risk Weight",
        hint: "CVaR counter risk applied while direct lane opponent is unpicked (drops to 0 on lock)",
        min: 0,
        max: 1.0,
        step: 0.05,
        format: (v) => `${(v * 100).toFixed(0)}%`,
    },
];

type ChampPoint = {
    key: string;
    name: string;
    wr: number;
    pr: number;
    score: number;
    rating: number;
};

export function CurveTuner() {
    const { config, setConfig } = useUser();
    const { dataset, dataset30Days } = useDataset();
    const [previewRole, setPreviewRole] = createSignal<Role>(Role.Middle);
    const [hoveredKey, setHoveredKey] = createSignal<string | undefined>();

    const activeParams = createMemo(() =>
        resolveMetaFocusParams(config.metaFocus, config.customCurve),
    );

    const roleTotalGames = createMemo(() => {
        const ds = dataset();
        if (!ds) return 1_000_000;
        return Math.max(100_000, getRoleTotals(ds)[previewRole()]);
    });

    const roleTierAvg = createMemo(() => {
        const ds = dataset();
        if (!ds) return 0.5;
        return getRoleTierAvgWinrates(ds)[previewRole()];
    });

    const roleChampions = createMemo<ChampPoint[]>(() => {
        const ds = dataset();
        const fullDs = dataset30Days();
        if (!ds) return [];

        const role = previewRole();
        const params = activeParams();
        const tierAvg = roleTierAvg();
        const roleTotals = getRoleTotals(ds);
        const fullRoleTotals = fullDs ? getRoleTotals(fullDs) : roleTotals;
        const points: ChampPoint[] = [];

        for (const [key, champ] of Object.entries(ds.championData)) {
            const st = champ.statsByRole[role];
            const fullSt = fullDs?.championData[key]?.statsByRole[role];
            if (!st || st.games < 200) continue;

            const pr =
                roleTotals[role] > 0 && st.games > 0
                    ? getChampionMatchPickratePct(st.games, roleTotals[role])
                    : fullSt
                      ? getChampionMatchPickratePct(
                            fullSt.games,
                            fullRoleTotals[role],
                        )
                      : 0;
            const wr = st.wins / st.games;
            const baseLogit = computeEffectiveBaseLogit(
                st.wins,
                st.games,
                fullSt?.wins ?? 0,
                fullSt?.games ?? 0,
                pr,
                params,
                config.blend30DaysBase,
                tierAvg,
                st.banRate ?? 0,
            );
            const rating = logitToCalibratedRating(baseLogit);
            points.push({
                key,
                name: championName(champ, config),
                wr,
                pr,
                rating,
                score: sigmoid(baseLogit * GLOBAL_LOGIT_TEMPERATURE),
            });
        }

        return points.sort((a, b) => b.score - a.score);
    });

    const plottedChampions = createMemo(() => {
        const all = roleChampions();
        const selected = new Map<string, ChampPoint>();

        for (const p of all.slice(0, 12)) selected.set(p.key, p);
        const byPr = [...all].sort((a, b) => b.pr - a.pr);
        for (const p of byPr.slice(0, 6)) selected.set(p.key, p);
        const negativeHighPr = byPr.find((p) => p.wr < 0.5 && p.pr >= 5);
        if (negativeHighPr) selected.set(negativeHighPr.key, negativeHighPr);

        return [...selected.values()];
    });

    const contours = createMemo(() => {
        const params = activeParams();
        const total = roleTotalGames();
        const tierAvg = roleTierAvg();
        const levels = [
            { target: 0.5, label: "50.0", stroke: "#737373", dash: "3 3" },
            { target: 0.51, label: "51.0", stroke: "#60a5fa", dash: "" },
            { target: 0.52, label: "52.0", stroke: "#3b82f6", dash: "" },
        ];

        return levels.map((lvl) => {
            const pts = PR_SAMPLES.map((pr) => {
                const wr = solveWinrateForScore(
                    lvl.target,
                    pr,
                    total,
                    tierAvg,
                    params,
                );
                return { pr, wr };
            }).filter((p) => p.wr >= MIN_WR - 0.01 && p.wr <= MAX_WR + 0.02);

            const path = pts
                .map(
                    (p, idx) =>
                        `${idx === 0 ? "M" : "L"}${toX(p.pr).toFixed(1)},${toY(p.wr).toFixed(1)}`,
                )
                .join(" ");

            const last = pts[pts.length - 1];
            return { ...lvl, path, last };
        });
    });

    const hoveredChampion = createMemo(() => {
        const key = hoveredKey();
        return key
            ? roleChampions().find((c) => c.key === key)
            : roleChampions()[0];
    });

    function updateSlider(key: keyof CustomCurveConfig, value: number) {
        const base =
            config.metaFocus === "custom"
                ? config.customCurve
                : {
                      pickrateRefPct:
                          metaFocusParams[config.metaFocus].pickrateRefPct,
                      pickrateExponent:
                          metaFocusParams[config.metaFocus].pickrateExponent,
                      lowPickratePenalty:
                          metaFocusParams[config.metaFocus].lowPickratePenalty,
                      metaPresenceBonus:
                          metaFocusParams[config.metaFocus].metaPresenceBonus,
                      interactionDamping:
                          metaFocusParams[config.metaFocus].interactionDamping,
                      blindPickRiskWeight:
                          metaFocusParams[config.metaFocus].blindPickRiskWeight,
                  };

        setConfig({
            metaFocus: "custom",
            customCurve: {
                ...base,
                [key]: value,
            },
        });
    }

    function seedPreset(preset: Exclude<MetaFocus, "custom">) {
        const p = metaFocusParams[preset];
        setConfig({
            metaFocus: "custom",
            customCurve: {
                pickrateRefPct: p.pickrateRefPct,
                pickrateExponent: p.pickrateExponent,
                lowPickratePenalty: p.lowPickratePenalty,
                metaPresenceBonus: p.metaPresenceBonus,
                interactionDamping: p.interactionDamping,
                blindPickRiskWeight: p.blindPickRiskWeight,
            },
        });
    }

    return (
        <div class="rounded-md border border-white/10 bg-[#121212] p-3 mt-2 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-1">
                    <For each={ROLES}>
                        {(role) => (
                            <button
                                type="button"
                                aria-label={displayNameByRole[role]}
                                class={cn(
                                    "p-1 rounded border transition",
                                    previewRole() === role
                                        ? "bg-neutral-700 border-white/25 text-white"
                                        : "bg-primary border-neutral-800 text-neutral-500 hover:text-neutral-200",
                                )}
                                onClick={() => setPreviewRole(role)}
                            >
                                <RoleIcon role={role} class="h-4 w-4" />
                            </button>
                        )}
                    </For>
                </div>
                <div class="flex items-center gap-1 text-xs">
                    <span class="text-neutral-500 uppercase mr-1">Seed:</span>
                    <For each={["meta", "balanced", "pocket"] as const}>
                        {(preset) => (
                            <button
                                type="button"
                                class="px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 uppercase border border-white/10 transition"
                                onClick={() => seedPreset(preset)}
                            >
                                {preset}
                            </button>
                        )}
                    </For>
                </div>
            </div>

            <div class="rounded bg-black/40 border border-white/5 p-2">
                <div class="flex items-center justify-between text-xs font-body mb-1 min-h-4">
                    <Show when={hoveredChampion()}>
                        {(champ) => (
                            <div class="flex items-center gap-2">
                                <span class="font-semibold text-neutral-100">
                                    {champ().name}
                                </span>
                                <span class="text-neutral-400 tabular-nums">
                                    {formatPercentage(champ().wr, 2)}% WR ·{" "}
                                    {champ().pr.toFixed(2)}% PR
                                </span>
                                <span
                                    class={`font-semibold tabular-nums ${getRatingClass(
                                        champ().rating,
                                    )}`}
                                >
                                    Score {(champ().score * 100).toFixed(2)}
                                </span>
                            </div>
                        )}
                    </Show>
                    <span class="text-neutral-500 uppercase tracking-wide">
                        Iso-Score Curves
                    </span>
                </div>

                <svg
                    viewBox={`0 0 ${W} ${H}`}
                    class="w-full h-auto select-none"
                >
                    <For each={[0.48, 0.5, 0.52, 0.54, 0.56]}>
                        {(wr) => (
                            <>
                                <line
                                    x1={PAD_L}
                                    x2={W - PAD_R}
                                    y1={toY(wr)}
                                    y2={toY(wr)}
                                    stroke={
                                        wr === 0.5 ? "#525252" : "#262626"
                                    }
                                    stroke-width={1}
                                />
                                <text
                                    x={PAD_L - 5}
                                    y={toY(wr) + 3}
                                    text-anchor="end"
                                    fill="#737373"
                                    font-size="9"
                                >
                                    {(wr * 100).toFixed(0)}%
                                </text>
                            </>
                        )}
                    </For>
                    <Show when={Math.abs(roleTierAvg() - 0.5) > 0.0015}>
                        <line
                            x1={PAD_L}
                            x2={W - PAD_R}
                            y1={toY(roleTierAvg())}
                            y2={toY(roleTierAvg())}
                            stroke="#a855f7"
                            stroke-width={1}
                            stroke-dasharray="2 3"
                            opacity={0.7}
                        />
                    </Show>
                    <For each={[0, 4, 8, 12, 16, 20, 24]}>
                        {(pr) => (
                            <>
                                <line
                                    x1={toX(pr)}
                                    x2={toX(pr)}
                                    y1={PAD_T}
                                    y2={H - PAD_B}
                                    stroke="#262626"
                                    stroke-width={1}
                                />
                                <text
                                    x={toX(pr)}
                                    y={H - 8}
                                    text-anchor="middle"
                                    fill="#737373"
                                    font-size="9"
                                >
                                    {pr}%
                                </text>
                            </>
                        )}
                    </For>

                    <For each={contours()}>
                        {(c) => (
                            <Show when={c.path.length > 0}>
                                <path
                                    d={c.path}
                                    fill="none"
                                    stroke={c.stroke}
                                    stroke-width={1.75}
                                    stroke-dasharray={c.dash || undefined}
                                    opacity={0.85}
                                />
                                <Show when={c.last}>
                                    <text
                                        x={Math.min(
                                            W - PAD_R - 2,
                                            toX(c.last!.pr) - 2,
                                        )}
                                        y={Math.max(
                                            PAD_T + 9,
                                            toY(c.last!.wr) - 4,
                                        )}
                                        text-anchor="end"
                                        fill={c.stroke}
                                        font-size="9"
                                        font-weight="600"
                                    >
                                        {c.label}
                                    </text>
                                </Show>
                            </Show>
                        )}
                    </For>

                    <For each={plottedChampions()}>
                        {(p, idx) => {
                            const isTopLabel = () =>
                                idx() < 3 ||
                                hoveredKey() === p.key ||
                                (p.wr < 0.5 && p.pr >= 5);
                            return (
                                <g
                                    class="cursor-pointer"
                                    onMouseEnter={() => setHoveredKey(p.key)}
                                >
                                    <circle
                                        cx={toX(p.pr)}
                                        cy={toY(p.wr)}
                                        r={hoveredKey() === p.key ? 5 : 3.5}
                                        fill={colorForScore(p.score)}
                                        stroke="#121212"
                                        stroke-width={1.2}
                                    />
                                    <Show when={isTopLabel()}>
                                        <text
                                            x={toX(p.pr)}
                                            y={toY(p.wr) - 6}
                                            text-anchor="middle"
                                            fill="#e5e5e5"
                                            font-size="8.5"
                                        >
                                            {p.name}
                                        </text>
                                    </Show>
                                </g>
                            );
                        }}
                    </For>
                </svg>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                <For each={SLIDERS}>
                    {(spec) => {
                        const value = () => activeParams()[spec.key];
                        return (
                            <label class="flex flex-col gap-0.5">
                                <div class="flex items-center justify-between text-xs uppercase">
                                    <span class="text-neutral-200">
                                        {spec.label}
                                    </span>
                                    <span class="font-body text-neutral-300 tabular-nums font-semibold">
                                        {spec.format(value())}
                                    </span>
                                </div>
                                <input
                                    type="range"
                                    min={spec.min}
                                    max={spec.max}
                                    step={spec.step}
                                    value={value()}
                                    onInput={(e) =>
                                        updateSlider(
                                            spec.key,
                                            parseFloat(e.currentTarget.value),
                                        )
                                    }
                                    class="w-full accent-blue-500 h-1.5 bg-neutral-700 rounded-lg cursor-pointer"
                                />
                                <span class="text-[11px] font-body text-neutral-500 leading-tight">
                                    {spec.hint}
                                </span>
                            </label>
                        );
                    }}
                </For>
            </div>

            <div class="border-t border-white/10 pt-2">
                <div class="text-[11px] uppercase text-neutral-500 mb-1">
                    Top {displayNameByRole[previewRole()]} Preview (Base Score)
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-xs font-body">
                    <For each={roleChampions().slice(0, 6)}>
                        {(c, i) => (
                            <div class="flex items-center justify-between rounded bg-black/35 px-2 py-1 border border-white/5">
                                <span class="truncate text-neutral-200">
                                    {i() + 1}. {c.name}
                                </span>
                                <span
                                    class={`ml-1 tabular-nums font-semibold ${getRatingClass(
                                        c.rating,
                                    )}`}
                                >
                                    {(c.score * 100).toFixed(2)}
                                </span>
                            </div>
                        )}
                    </For>
                </div>
            </div>
        </div>
    );
}
