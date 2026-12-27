import {
    analyzeDraft,
    type ScoreBreakdown,
} from "@shakedown/core/src/draft/analysis";
import {
    type LaneBoardRow,
    type SmoothedScalingCurve,
    buildLaneBoardRows,
    computeSmoothedScalingCurve,
    computeTeamDamageForDatasets,
    extractDraftInsights,
    formatSignedDelta,
} from "@shakedown/core/src/draft/analysis-view";
import type {
    DraftHistoryEntry,
    DraftHistoryResult,
    DraftHistorySlot,
} from "@shakedown/core/src/draft/history";
import {
    ROLES,
    Role,
    SHORT_ROLE_LABELS,
    alignTeamToCanonicalSlots,
} from "@shakedown/core/src/models/Role";
import type { Dataset } from "@shakedown/core/src/models/dataset/Dataset";
import {
    copyRenderedCanvasPng,
    drawBitmapTile,
    drawRoundedRectPath,
    drawTruncatedText,
    encodeCanvasPngBlob,
    fillStrokeRoundedRect,
    loadRemoteBitmap,
    saveRenderedCanvasPng,
} from "./pngExport";
import {
    SCALING_BUCKET_SHORT_LABELS,
    type ScalingBadgeTone,
    analyzeScalingCurve,
    formatScalingPhaseLabels,
} from "./scalingCurve";
import { formatPatch } from "./strings";

export type DraftCardRenderInput = {
    createdAt: string;
    patch: string;
    allyTeam: DraftHistorySlot[];
    opponentTeam: DraftHistorySlot[];
    allyBans: (string | null)[];
    opponentBans: (string | null)[];
    draftScore: number;
    breakdown: ScoreBreakdown;
    result: DraftHistoryResult;
    damageBadgeLabel?: string;
    blend30DaysActive?: boolean;
    laneBoardRows?: LaneBoardRow[];
    scalingCurve?: SmoothedScalingCurve;
    dataset30Days?: Dataset;
};

const CARD_WIDTH = 960;
const CARD_HEIGHT = 676;
const CARD_SCALE = 2;

const FONT_SANS = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
const FONT_BRAND = '"Oswald", Inter, system-ui, sans-serif';

function buildTeamCompMap(slots: readonly DraftHistorySlot[]) {
    const { lanes, overflow } = alignTeamToCanonicalSlots(slots);
    const comp = new Map<Role, string>();
    lanes.forEach((cell, idx) => {
        if (cell) {
            comp.set(idx as Role, cell.item.championKey);
        }
    });
    for (const extra of overflow) {
        const openRole = ROLES.find((r) => !comp.has(r));
        if (openRole === undefined) break;
        comp.set(openRole, extra.item.championKey);
    }
    return comp;
}

function computeMonotoneTangents(pts: readonly { x: number; y: number }[]) {
    const n = pts.length;
    const slopes: number[] = [];
    for (let i = 0; i < n - 1; i++) {
        const dx = pts[i + 1]!.x - pts[i]!.x;
        slopes.push(dx !== 0 ? (pts[i + 1]!.y - pts[i]!.y) / dx : 0);
    }
    const tangents: number[] = new Array(n).fill(0);
    if (n === 0) return tangents;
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

function traceSmoothSpline(
    ctx: CanvasRenderingContext2D,
    pts: readonly { x: number; y: number }[],
) {
    if (pts.length === 0) return;
    const tangents = computeMonotoneTangents(pts);
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i]!;
        const p1 = pts[i + 1]!;
        const dx = (p1.x - p0.x) / 3;
        const cp1x = p0.x + dx;
        const cp1y = p0.y + tangents[i]! * dx;
        const cp2x = p1.x - dx;
        const cp2y = p1.y - tangents[i + 1]! * dx;
        ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p1.x, p1.y);
    }
}

function perfColorHex(delta: number, neutralThreshold = 0.05) {
    if (!Number.isFinite(delta) || Math.abs(delta) < neutralThreshold) {
        return "#D4D4D8";
    }
    return delta > 0 ? "#34D399" : "#FB7185";
}

function perfPillColors(delta: number) {
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.05) {
        return {
            bg: "#171A23",
            border: "rgba(255, 255, 255, 0.08)",
            text: "#D4D4D8",
        };
    }
    if (delta > 0) {
        return {
            bg: "rgba(16, 185, 129, 0.12)",
            border: "rgba(16, 185, 129, 0.28)",
            text: "#34D399",
        };
    }
    return {
        bg: "rgba(244, 63, 94, 0.12)",
        border: "rgba(244, 63, 94, 0.28)",
        text: "#FB7185",
    };
}

function resolveComputedCardExtras(
    input: DraftCardRenderInput,
    dataset: Dataset,
) {
    const fullDataset = input.dataset30Days ?? dataset;
    let laneBoardRows = input.laneBoardRows;
    let scalingCurve = input.scalingCurve;
    let damageBadgeLabel = input.damageBadgeLabel;

    if (!laneBoardRows || !scalingCurve || damageBadgeLabel === undefined) {
        const allyComp = buildTeamCompMap(input.allyTeam);
        const enemyComp = buildTeamCompMap(input.opponentTeam);

        if (!laneBoardRows) {
            const allyAnalysis = analyzeDraft(
                dataset,
                fullDataset,
                allyComp,
                enemyComp,
                { blend30DaysBase: true },
            );
            const enemyAnalysis = analyzeDraft(
                dataset,
                fullDataset,
                enemyComp,
                allyComp,
                { blend30DaysBase: true },
            );
            laneBoardRows = buildLaneBoardRows(allyAnalysis, enemyAnalysis);

            if (damageBadgeLabel === undefined) {
                const allyDmg = computeTeamDamageForDatasets(
                    dataset,
                    allyComp,
                    fullDataset,
                );
                const oppDmg = computeTeamDamageForDatasets(
                    dataset,
                    enemyComp,
                    fullDataset,
                );
                const insights = extractDraftInsights({
                    allyDraftAnalysis: allyAnalysis,
                    allyDamage: allyDmg,
                    opponentDamage: oppDmg,
                });
                damageBadgeLabel = insights.damageAlert.isSkewed
                    ? insights.damageAlert.shortBadgeLabel
                    : "";
            }
        }

        if (!scalingCurve) {
            scalingCurve = computeSmoothedScalingCurve(
                allyComp,
                enemyComp,
                fullDataset,
                dataset,
                input.draftScore,
            );
        }
    }

    return {
        laneBoardRows,
        scalingCurve,
        damageBadgeLabel: damageBadgeLabel || undefined,
    };
}

async function renderDraftCardCanvas(
    input: DraftCardRenderInput,
    dataset: Dataset,
) {
    try {
        await document.fonts?.ready;
    } catch {
        // Ignore font readiness issues cleanly
    }

    const { laneBoardRows, scalingCurve, damageBadgeLabel } =
        resolveComputedCardExtras(input, dataset);

    const keysToLoad = new Set<string>();
    for (const s of [...input.allyTeam, ...input.opponentTeam]) {
        if (s.championKey) keysToLoad.add(s.championKey);
    }
    for (const row of laneBoardRows) {
        if (row.ally?.championKey) keysToLoad.add(row.ally.championKey);
        if (row.enemy?.championKey) keysToLoad.add(row.enemy.championKey);
    }
    for (const b of [...input.allyBans, ...input.opponentBans]) {
        if (b) keysToLoad.add(b);
    }

    const bitmapByKey = new Map<string, ImageBitmap | null>();
    await Promise.all(
        [...keysToLoad].map(async (key) => {
            const champ = dataset.championData[key];
            if (!champ) {
                bitmapByKey.set(key, null);
                return;
            }
            const url = `https://ddragon.leagueoflegends.com/cdn/${dataset.version}/img/champion/${champ.id}.png`;
            const bmp = await loadRemoteBitmap(url);
            bitmapByKey.set(key, bmp);
        }),
    );

    const canvas = document.createElement("canvas");
    canvas.width = CARD_WIDTH * CARD_SCALE;
    canvas.height = CARD_HEIGHT * CARD_SCALE;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
        throw new Error("Could not initialize 2D canvas context");
    }

    ctx.scale(CARD_SCALE, CARD_SCALE);

    // Obsidian Canvas Base
    ctx.fillStyle = "#090A0E";
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

    const padX = 24;
    const contentW = CARD_WIDTH - padX * 2;

    // 1. Header
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#F4F4F5";
    ctx.font = `600 22px ${FONT_BRAND}`;
    ctx.fillText("SHAKEDOWN", padX, 34);

    let headerLeftCursor = padX + ctx.measureText("SHAKEDOWN").width + 12;

    if (
        input.result === "win" ||
        input.result === "loss" ||
        input.result === "pending"
    ) {
        const resultLabel =
            input.result === "win"
                ? "Win"
                : input.result === "loss"
                  ? "Loss"
                  : "Pending";
        const colors =
            input.result === "win"
                ? {
                      bg: "rgba(16, 185, 129, 0.14)",
                      border: "rgba(16, 185, 129, 0.35)",
                      text: "#34D399",
                  }
                : input.result === "loss"
                  ? {
                        bg: "rgba(244, 63, 94, 0.14)",
                        border: "rgba(244, 63, 94, 0.35)",
                        text: "#FB7185",
                    }
                  : {
                        bg: "rgba(251, 191, 36, 0.12)",
                        border: "rgba(251, 191, 36, 0.3)",
                        text: "#FCD34D",
                    };
        ctx.font = `600 11.5px ${FONT_SANS}`;
        const pw = ctx.measureText(resultLabel).width + 16;
        fillStrokeRoundedRect(
            ctx,
            headerLeftCursor,
            23,
            pw,
            22,
            6,
            colors.bg,
            colors.border,
        );
        ctx.fillStyle = colors.text;
        ctx.textAlign = "center";
        ctx.fillText(resultLabel, headerLeftCursor + pw / 2, 34.5);
        headerLeftCursor += pw + 10;
    }

    // Header right: Patch + optional 30D Blend badge
    let headerRightCursor = CARD_WIDTH - padX;
    if (input.blend30DaysActive) {
        const blendText = "30D Blend";
        ctx.font = `500 11.5px ${FONT_SANS}`;
        const bw = ctx.measureText(blendText).width + 16;
        const bx = headerRightCursor - bw;
        fillStrokeRoundedRect(
            ctx,
            bx,
            23,
            bw,
            22,
            6,
            "rgba(251, 191, 36, 0.1)",
            "rgba(251, 191, 36, 0.25)",
        );
        ctx.fillStyle = "#FCD34D";
        ctx.textAlign = "center";
        ctx.fillText(blendText, bx + bw / 2, 34.5);
        headerRightCursor = bx - 10;
    }

    ctx.textAlign = "right";
    ctx.fillStyle = "#A1A1AA";
    ctx.font = `500 12px ${FONT_SANS}`;
    ctx.fillText(`Patch ${formatPatch(input.patch)}`, headerRightCursor, 34.5);

    // 2. Verdict Card
    const verdictY = 58;
    const verdictH = 110;
    fillStrokeRoundedRect(
        ctx,
        padX,
        verdictY,
        contentW,
        verdictH,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );

    const allyPct = Math.max(0, Math.min(100, input.draftScore));
    const enemyPct = 100 - allyPct;
    const edge = allyPct - 50;

    // Hero numbers + center Advantage pill
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = "#60A5FA";
    ctx.font = `600 24px ${FONT_SANS}`;
    const allyNumStr = `${allyPct.toFixed(2)}%`;
    ctx.fillText(allyNumStr, padX + 20, verdictY + 34);
    const allyNumW = ctx.measureText(allyNumStr).width;
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `500 12px ${FONT_SANS}`;
    ctx.fillText("Ally", padX + 20 + allyNumW + 8, verdictY + 33);

    // Opponent right
    ctx.textAlign = "right";
    ctx.fillStyle = "#F87171";
    ctx.font = `600 24px ${FONT_SANS}`;
    const enemyNumStr = `${enemyPct.toFixed(2)}%`;
    ctx.fillText(enemyNumStr, padX + contentW - 20, verdictY + 34);
    const enemyNumW = ctx.measureText(enemyNumStr).width;
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `500 12px ${FONT_SANS}`;
    ctx.fillText("Opponent", padX + contentW - 20 - enemyNumW - 8, verdictY + 33);

    // Center Advantage Pill
    const advLabel =
        Math.abs(edge) < 0.2
            ? `Even ${edge >= 0 ? "+" : ""}${edge.toFixed(2)}%`
            : edge > 0
              ? `Ally +${edge.toFixed(2)}%`
              : `Opponent +${Math.abs(edge).toFixed(2)}%`;
    const advStyle =
        Math.abs(edge) < 0.2
            ? {
                  bg: "#171A23",
                  border: "rgba(255, 255, 255, 0.08)",
                  text: "#D4D4D8",
              }
            : edge > 0
              ? {
                    bg: "rgba(59, 130, 246, 0.12)",
                    border: "rgba(59, 130, 246, 0.3)",
                    text: "#93C5FD",
                }
              : {
                    bg: "rgba(239, 68, 68, 0.12)",
                    border: "rgba(239, 68, 68, 0.3)",
                    text: "#FCA5A5",
                };
    ctx.font = `500 12px ${FONT_SANS}`;
    const advW = ctx.measureText(advLabel).width + 20;
    const advX = CARD_WIDTH / 2 - advW / 2;
    fillStrokeRoundedRect(
        ctx,
        advX,
        verdictY + 14,
        advW,
        24,
        6,
        advStyle.bg,
        advStyle.border,
    );
    ctx.fillStyle = advStyle.text;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(advLabel, CARD_WIDTH / 2, verdictY + 26.5);

    // 8px Split Bar with 50% notch
    const barX = padX + 20;
    const barW = contentW - 40;
    const barY = verdictY + 48;
    const barH = 8;
    const clampedSplit = Math.max(0.2, Math.min(0.8, allyPct / 100));
    const allyFillW = barW * clampedSplit;

    ctx.save();
    drawRoundedRectPath(ctx, barX, barY, barW, barH, 4);
    ctx.clip();
    ctx.fillStyle = "#3B82F6";
    ctx.fillRect(barX, barY, allyFillW, barH);
    ctx.fillStyle = "#EF4444";
    ctx.fillRect(barX + allyFillW, barY, barW - allyFillW, barH);
    ctx.restore();

    // 50% Notch
    ctx.fillStyle = "#090A0E";
    ctx.fillRect(barX + barW / 2 - 1.5, barY - 1, 3, barH + 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
    ctx.fillRect(barX + barW / 2 - 0.5, barY, 1, barH);

    // Metrics Strip Divider
    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX + 20, verdictY + 69);
    ctx.lineTo(padX + contentW - 20, verdictY + 69);
    ctx.stroke();

    const verdictMetrics = [
        { label: "Base Strength", val: input.breakdown.base },
        { label: "5v5 Matchups", val: input.breakdown.matchups },
        { label: "Team Synergy", val: input.breakdown.synergy },
        ...(Math.abs(input.breakdown.blindPick) >= 0.05
            ? [{ label: "Blind Risk", val: input.breakdown.blindPick }]
            : []),
    ];

    let metricX = padX + 20;
    const metricY = verdictY + 90;
    verdictMetrics.forEach((m, idx) => {
        if (idx > 0) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
            ctx.beginPath();
            ctx.moveTo(metricX - 10, metricY - 8);
            ctx.lineTo(metricX - 10, metricY + 8);
            ctx.stroke();
        }
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `500 11.5px ${FONT_SANS}`;
        ctx.fillText(m.label, metricX, metricY);
        const lw = ctx.measureText(m.label).width;

        const valStr = formatSignedDelta(m.val);
        ctx.fillStyle = perfColorHex(m.val);
        ctx.font = `600 12.5px ${FONT_SANS}`;
        ctx.fillText(valStr, metricX + lw + 6, metricY);
        const vw = ctx.measureText(valStr).width;
        metricX += lw + vw + 26;
    });

    if (damageBadgeLabel) {
        ctx.font = `500 11px ${FONT_SANS}`;
        const dw = Math.min(260, ctx.measureText(damageBadgeLabel).width + 18);
        const dx = padX + contentW - 20 - dw;
        fillStrokeRoundedRect(
            ctx,
            dx,
            metricY - 11,
            dw,
            22,
            6,
            "rgba(251, 191, 36, 0.1)",
            "rgba(251, 191, 36, 0.22)",
        );
        ctx.fillStyle = "#FCD34D";
        ctx.textAlign = "center";
        drawTruncatedText(ctx, damageBadgeLabel, dx + dw / 2, metricY + 0.5, dw - 12);
    }

    // 3. 5v5 Lane Board Panel
    const boardY = 178;
    const boardH = 322;
    fillStrokeRoundedRect(
        ctx,
        padX,
        boardY,
        contentW,
        boardH,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );

    // Table Header Bar
    const headerH = 32;
    ctx.save();
    drawRoundedRectPath(ctx, padX, boardY, contentW, boardH, 12);
    ctx.clip();
    ctx.fillStyle = "#13161E";
    ctx.fillRect(padX, boardY, contentW, headerH);
    ctx.restore();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
    ctx.beginPath();
    ctx.moveTo(padX, boardY + headerH);
    ctx.lineTo(padX + contentW, boardY + headerH);
    ctx.stroke();

    // Ally Team Header Left
    fillStrokeRoundedRect(ctx, padX + 18, boardY + 10, 4, 12, 2, "#3B82F6");
    ctx.fillStyle = "#E4E4E7";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Ally Team", padX + 28, boardY + headerH / 2 + 0.5);

    // Center Lane 1v1 Header
    ctx.fillStyle = "#9CA3AF";
    ctx.textAlign = "center";
    ctx.fillText("Lane 1v1", CARD_WIDTH / 2, boardY + headerH / 2 + 0.5);

    // Opponent Team Header Right
    fillStrokeRoundedRect(
        ctx,
        padX + contentW - 22,
        boardY + 10,
        4,
        12,
        2,
        "#EF4444",
    );
    ctx.fillStyle = "#E4E4E7";
    ctx.textAlign = "right";
    ctx.fillText("Opponent Team", padX + contentW - 28, boardY + headerH / 2 + 0.5);

    const rowStartY = boardY + headerH;
    const rowH = 58;
    const centerColHalfW = 54;

    for (let i = 0; i < 5; i++) {
        const row = laneBoardRows[i];
        const ry = rowStartY + i * rowH;

        if (i > 0) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
            ctx.beginPath();
            ctx.moveTo(padX + 16, ry);
            ctx.lineTo(padX + contentW - 16, ry);
            ctx.stroke();
        }

        const role = row?.role ?? (i as Role);
        const roleLabel = SHORT_ROLE_LABELS[role] ?? "FLEX";

        // Center Lane 1v1
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `600 10.5px ${FONT_SANS}`;
        ctx.fillText(roleLabel, CARD_WIDTH / 2, ry + 19);

        const lane1v1 = row?.lane1v1;
        let laneStr = "—";
        let laneCol = "#52525B";
        if (lane1v1) {
            if (Math.abs(lane1v1.allyDelta) < 0.05) {
                laneStr = "0.00";
                laneCol = "#9CA3AF";
            } else if (lane1v1.allyDelta > 0) {
                laneStr = `◀ +${lane1v1.allyDelta.toFixed(2)}`;
                laneCol = "#60A5FA";
            } else {
                laneStr = `+${Math.abs(lane1v1.allyDelta).toFixed(2)} ▶`;
                laneCol = "#F87171";
            }
        }
        ctx.fillStyle = laneCol;
        ctx.font = `600 11.5px ${FONT_SANS}`;
        ctx.fillText(laneStr, CARD_WIDTH / 2, ry + 38);

        // Helper to draw side (Ally left, Opponent right)
        const drawSide = (isEnemy: boolean) => {
            const side = isEnemy ? row?.enemy : row?.ally;
            const sideLeft = isEnemy
                ? CARD_WIDTH / 2 + centerColHalfW + 8
                : padX + 18;
            const sideRight = isEnemy
                ? padX + contentW - 18
                : CARD_WIDTH / 2 - centerColHalfW - 8;

            if (!side) {
                const slot = (isEnemy
                    ? buildTeamCompMap(input.opponentTeam)
                    : buildTeamCompMap(input.allyTeam)
                ).get(role);
                if (!slot) {
                    ctx.fillStyle = "#52525B";
                    ctx.font = `500 11.5px ${FONT_SANS}`;
                    ctx.textAlign = isEnemy ? "right" : "left";
                    ctx.textBaseline = "middle";
                    ctx.fillText(
                        `Open ${roleLabel}`,
                        isEnemy ? sideRight : sideLeft,
                        ry + rowH / 2,
                    );
                    return;
                }
            }

            if (!side) return;

            const champ = dataset.championData[side.championKey];
            const name = champ?.name ?? side.championKey;
            const bmp = bitmapByKey.get(side.championKey) ?? null;

            const iconSize = 36;
            const iconY = ry + (rowH - iconSize) / 2;
            const iconX = isEnemy ? sideRight - iconSize : sideLeft;

            drawBitmapTile(ctx, bmp, name, iconX, iconY, iconSize, 7, {
                borderColor: "rgba(255, 255, 255, 0.1)",
            });

            // Impact Pill nearest center (+ = Emerald, - = Soft Rose on BOTH teams!)
            const pillText = formatSignedDelta(side.netDelta);
            const pillStyle = perfPillColors(side.netDelta);
            const pillW = 58;
            const pillH = 24;
            const pillX = isEnemy ? sideLeft : sideRight - pillW;
            const pillY = ry + (rowH - pillH) / 2;

            fillStrokeRoundedRect(
                ctx,
                pillX,
                pillY,
                pillW,
                pillH,
                6,
                pillStyle.bg,
                pillStyle.border,
            );
            ctx.fillStyle = pillStyle.text;
            ctx.font = `600 11.5px ${FONT_SANS}`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2 + 0.5);

            // Champion Name & Base · MU · Duo
            const textAnchorX = isEnemy ? iconX - 10 : iconX + iconSize + 10;
            const availTextW = Math.max(
                80,
                isEnemy
                    ? textAnchorX - (pillX + pillW + 8)
                    : pillX - 8 - textAnchorX,
            );

            ctx.textAlign = isEnemy ? "right" : "left";
            ctx.textBaseline = "middle";
            ctx.fillStyle = "#F4F4F5";
            ctx.font = `500 13px ${FONT_SANS}`;
            drawTruncatedText(ctx, name, textAnchorX, ry + 20, availTextW);

            // Sub-metrics: Base +X · MU +X · Duo +X
            const subParts = [
                { k: "Base ", v: side.baseDelta },
                { k: "MU ", v: side.matchup5v5Delta },
                { k: "Duo ", v: side.duoDelta },
            ];
            ctx.font = `500 10.5px ${FONT_SANS}`;
            if (!isEnemy) {
                let sx = textAnchorX;
                for (let pIdx = 0; pIdx < subParts.length; pIdx++) {
                    const sp = subParts[pIdx]!;
                    if (pIdx > 0) {
                        ctx.fillStyle = "#52525B";
                        ctx.fillText(" · ", sx, ry + 39);
                        sx += ctx.measureText(" · ").width;
                    }
                    ctx.fillStyle = "#9CA3AF";
                    ctx.fillText(sp.k, sx, ry + 39);
                    sx += ctx.measureText(sp.k).width;
                    const vStr = formatSignedDelta(sp.v);
                    ctx.fillStyle = perfColorHex(sp.v);
                    ctx.fillText(vStr, sx, ry + 39);
                    sx += ctx.measureText(vStr).width;
                }
            } else {
                let sx = textAnchorX;
                for (let pIdx = subParts.length - 1; pIdx >= 0; pIdx--) {
                    const sp = subParts[pIdx]!;
                    const vStr = formatSignedDelta(sp.v);
                    ctx.fillStyle = perfColorHex(sp.v);
                    ctx.fillText(vStr, sx, ry + 39);
                    sx -= ctx.measureText(vStr).width;

                    ctx.fillStyle = "#9CA3AF";
                    ctx.fillText(sp.k, sx, ry + 39);
                    sx -= ctx.measureText(sp.k).width;

                    if (pIdx > 0) {
                        ctx.fillStyle = "#52525B";
                        ctx.fillText(" · ", sx, ry + 39);
                        sx -= ctx.measureText(" · ").width;
                    }
                }
            }
        };

        drawSide(false);
        drawSide(true);
    }

    // 4. Power Curve Card (Canvas 2D Line Chart around 50%)
    const curveY = 510;
    const curveH = 146;
    fillStrokeRoundedRect(
        ctx,
        padX,
        curveY,
        contentW,
        curveH,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );

    const tempo = scalingCurve.tempoCallout;
    const scalingSummary = analyzeScalingCurve(scalingCurve);
    const phaseLabels = formatScalingPhaseLabels();
    const hasCurve = scalingCurve.points.some(
        (p) => p.allyValidCount > 0 || p.enemyValidCount > 0,
    );

    const scalingBadgeColors: Record<
        ScalingBadgeTone,
        { bg: string; border: string; text: string }
    > = {
        positive: {
            bg: "rgba(59, 130, 246, 0.14)",
            border: "rgba(96, 165, 250, 0.38)",
            text: "#93C5FD",
        },
        danger: {
            bg: "rgba(244, 63, 94, 0.14)",
            border: "rgba(251, 113, 133, 0.38)",
            text: "#FDA4AF",
        },
        mixed: {
            bg: "rgba(245, 158, 11, 0.14)",
            border: "rgba(251, 191, 36, 0.38)",
            text: "#FCD34D",
        },
        neutral: {
            bg: "#171A23",
            border: "rgba(255, 255, 255, 0.09)",
            text: "#D4D4D8",
        },
    };

    // Header Row (32px)
    const curveHeaderMidY = curveY + 17;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#F3F4F6";
    ctx.font = `600 13px ${FONT_SANS}`;
    ctx.fillText("Power Curve", padX + 18, curveHeaderMidY);
    const titleW = ctx.measureText("Power Curve").width;

    let afterTitleX = padX + 18 + titleW + 10;
    if (hasCurve && scalingSummary.badgeLabel) {
        const badgeText =
            scalingSummary.breakpoints.length === 0 && scalingSummary.peakLabel
                ? `${scalingSummary.badgeLabel} · ${scalingSummary.peakLabel}`
                : scalingSummary.badgeLabel;
        ctx.font = `600 10px ${FONT_SANS}`;
        const bw = ctx.measureText(badgeText).width + 12;
        const bStyle = scalingBadgeColors[scalingSummary.badgeTone];
        fillStrokeRoundedRect(
            ctx,
            afterTitleX,
            curveHeaderMidY - 8.5,
            bw,
            17,
            4,
            bStyle.bg,
            bStyle.border,
        );
        ctx.fillStyle = bStyle.text;
        ctx.textAlign = "center";
        ctx.fillText(badgeText, afterTitleX + bw / 2, curveHeaderMidY + 0.5);
        ctx.textAlign = "left";
        afterTitleX += bw + 10;
    }

    // Right-aligned Early / Mid / Late stats (measure first so headline truncates cleanly)
    let phaseStripLeftX = padX + contentW - 18;
    if (hasCurve) {
        const phases = [
            { label: `${phaseLabels.early} `, val: tempo.earlyDeltaPct },
            { label: `${phaseLabels.mid} `, val: tempo.midDeltaPct },
            { label: `${phaseLabels.late} `, val: tempo.lateDeltaPct },
        ];
        const parts: { text: string; color: string; font: string; width: number }[] = [];
        for (let idx = 0; idx < phases.length; idx++) {
            const ph = phases[idx]!;
            if (idx > 0) {
                const f = `500 12px ${FONT_SANS}`;
                ctx.font = f;
                const sep = " · ";
                parts.push({
                    text: sep,
                    color: "#3F3F46",
                    font: f,
                    width: ctx.measureText(sep).width,
                });
            }
            const labelFont = `500 12px ${FONT_SANS}`;
            ctx.font = labelFont;
            parts.push({
                text: ph.label,
                color: "#9CA3AF",
                font: labelFont,
                width: ctx.measureText(ph.label).width,
            });
            const valFont = `600 12px ${FONT_SANS}`;
            ctx.font = valFont;
            const vStr = `${formatSignedDelta(ph.val, 1)}%`;
            const vColor =
                Math.abs(ph.val) < 0.35
                    ? "#D4D4D8"
                    : ph.val > 0
                      ? "#60A5FA"
                      : "#F87171";
            parts.push({
                text: vStr,
                color: vColor,
                font: valFont,
                width: ctx.measureText(vStr).width,
            });
        }
        const totalStripW = parts.reduce((acc, p) => acc + p.width, 0);
        let sx = padX + contentW - 18 - totalStripW;
        phaseStripLeftX = sx - 16;
        ctx.textAlign = "left";
        for (const part of parts) {
            ctx.font = part.font;
            ctx.fillStyle = part.color;
            ctx.fillText(part.text, sx, curveHeaderMidY);
            sx += part.width;
        }
    }

    if (hasCurve && tempo.headline) {
        const headlineX = afterTitleX;
        const maxHeadlineW = phaseStripLeftX - headlineX;
        if (maxHeadlineW > 70) {
            ctx.textAlign = "left";
            ctx.fillStyle = "#9CA3AF";
            ctx.font = `500 11.5px ${FONT_SANS}`;
            drawTruncatedText(
                ctx,
                tempo.headline,
                headlineX,
                curveHeaderMidY,
                maxHeadlineW,
            );
        }
    }

    // Subtle divider under card header
    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX + 16, curveY + 32);
    ctx.lineTo(padX + contentW - 16, curveY + 32);
    ctx.stroke();

    if (!hasCurve) {
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#71717A";
        ctx.font = `500 12px ${FONT_SANS}`;
        ctx.fillText(
            "Add champions to Ally and Opponent teams to plot the power curve",
            CARD_WIDTH / 2,
            curveY + 32 + (curveH - 32) / 2,
        );
    } else {
        const curvePts = scalingCurve.points.slice(0, 5);
        const vals = curvePts.map((p) => p.anchoredWinratePct);

        const maxDeviation = Math.max(
            4,
            ...vals.map((v) => Math.abs(v - 50)),
        );
        const halfRange = Math.max(
            6,
            Math.min(25, Math.ceil((maxDeviation + 1.5) / 2) * 2),
        );

        const plotLeft = padX + 54;
        const plotRight = padX + contentW - 26;
        const plotTop = curveY + 44;
        const plotBottom = curveY + curveH - 24;
        const y50 = (plotTop + plotBottom) / 2;
        const halfPlotH = (plotBottom - plotTop) / 2;

        const valToY = (val: number) =>
            y50 - ((val - 50) / halfRange) * halfPlotH;

        const xPadding = 34;
        const stepX =
            curvePts.length > 1
                ? (plotRight - plotLeft - xPadding * 2) / (curvePts.length - 1)
                : 0;
        const coords = curvePts.map((p, idx) => ({
            x: plotLeft + xPadding + idx * stepX,
            y: valToY(p.anchoredWinratePct),
            val: p.anchoredWinratePct,
            label: SCALING_BUCKET_SHORT_LABELS[idx] ?? `T${idx + 1}`,
        }));

        // Faint horizontal gridlines (top, upper-mid, lower-mid, bottom)
        ctx.save();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
        ctx.lineWidth = 1;
        for (const frac of [-1, -0.5, 0.5, 1]) {
            const gy = y50 - frac * halfPlotH;
            ctx.beginPath();
            ctx.moveTo(plotLeft, gy);
            ctx.lineTo(plotRight, gy);
            ctx.stroke();
        }
        ctx.restore();

        // Subtle Y-axis labels & 50% baseline label
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#52525B";
        ctx.font = `500 9.5px ${FONT_SANS}`;
        ctx.fillText(`${(50 + halfRange).toFixed(0)}%`, plotLeft - 8, plotTop);
        ctx.fillText(`${(50 - halfRange).toFixed(0)}%`, plotLeft - 8, plotBottom);

        ctx.fillStyle = "#71717A";
        ctx.font = `600 10px ${FONT_SANS}`;
        ctx.fillText("50%", plotLeft - 8, y50);

        // Dashed 50% reference line
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plotLeft, y50);
        ctx.lineTo(plotRight, y50);
        ctx.stroke();
        ctx.restore();

        // Two-color area fill & curve line clipped above / below 50%
        const drawHalf = (isAbove: boolean) => {
            if (coords.length < 2) return;
            ctx.save();
            ctx.beginPath();
            if (isAbove) {
                ctx.rect(
                    plotLeft - 6,
                    plotTop - 10,
                    plotRight - plotLeft + 12,
                    y50 - (plotTop - 10),
                );
            } else {
                ctx.rect(
                    plotLeft - 6,
                    y50,
                    plotRight - plotLeft + 12,
                    plotBottom + 10 - y50,
                );
            }
            ctx.clip();

            // Area Gradient Fill
            const grad = isAbove
                ? ctx.createLinearGradient(0, plotTop, 0, y50)
                : ctx.createLinearGradient(0, y50, 0, plotBottom);
            if (isAbove) {
                grad.addColorStop(0, "rgba(59, 130, 246, 0.30)");
                grad.addColorStop(1, "rgba(59, 130, 246, 0.02)");
            } else {
                grad.addColorStop(0, "rgba(239, 68, 68, 0.02)");
                grad.addColorStop(1, "rgba(239, 68, 68, 0.30)");
            }

            ctx.beginPath();
            ctx.moveTo(coords[0]!.x, y50);
            ctx.lineTo(coords[0]!.x, coords[0]!.y);
            traceSmoothSpline(ctx, coords);
            ctx.lineTo(coords[coords.length - 1]!.x, y50);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();

            // 2px Line Stroke
            ctx.beginPath();
            ctx.moveTo(coords[0]!.x, coords[0]!.y);
            traceSmoothSpline(ctx, coords);
            ctx.strokeStyle = isAbove ? "#3B82F6" : "#EF4444";
            ctx.lineWidth = 2;
            ctx.lineJoin = "round";
            ctx.lineCap = "round";
            ctx.stroke();

            ctx.restore();
        };

        drawHalf(true);
        drawHalf(false);

        // 50% Breakpoint vertical dashed markers + ~XXm tag pills
        for (const bp of scalingSummary.breakpoints) {
            const low = Math.floor(bp.indexPos);
            const high = Math.ceil(bp.indexPos);
            const c0 = coords[Math.max(0, Math.min(coords.length - 1, low))];
            const c1 = coords[Math.max(0, Math.min(coords.length - 1, high))];
            if (!c0 || !c1) continue;
            const frac = bp.indexPos - low;
            const bx = c0.x + frac * (c1.x - c0.x);
            const accent = bp.direction === "up" ? "#60A5FA" : "#F87171";
            const strokeSoft =
                bp.direction === "up"
                    ? "rgba(96, 165, 250, 0.45)"
                    : "rgba(248, 113, 113, 0.45)";

            ctx.save();
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = strokeSoft;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(bx, plotTop);
            ctx.lineTo(bx, plotBottom);
            ctx.stroke();
            ctx.restore();

            ctx.save();
            ctx.beginPath();
            ctx.arc(bx, y50, 3.75, 0, Math.PI * 2);
            ctx.fillStyle = "#101218";
            ctx.fill();
            ctx.lineWidth = 1.75;
            ctx.strokeStyle = accent;
            ctx.stroke();
            ctx.restore();

            ctx.font = `600 9.5px ${FONT_SANS}`;
            const tagW = ctx.measureText(bp.label).width + 9;
            const tagH = 14;
            const tagX = Math.max(
                plotLeft + 2,
                Math.min(plotRight - tagW - 2, bx - tagW / 2),
            );
            const tagY = Math.max(plotTop - 2, y50 - tagH - 6);
            fillStrokeRoundedRect(
                ctx,
                tagX,
                tagY,
                tagW,
                tagH,
                4,
                "rgba(16, 18, 24, 0.94)",
                strokeSoft,
            );
            ctx.fillStyle = accent;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(bp.label, tagX + tagW / 2, tagY + tagH / 2 + 0.5);
        }

        // 5 Data points & X-axis labels
        for (const pt of coords) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
            ctx.fillStyle = pt.val >= 50 ? "#3B82F6" : "#EF4444";
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = "#101218";
            ctx.stroke();
            ctx.restore();

            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = "#9CA3AF";
            ctx.font = `500 10.5px ${FONT_SANS}`;
            ctx.fillText(pt.label, pt.x, plotBottom + 13);
        }
    }

    const blob = await encodeCanvasPngBlob(canvas);
    return { canvas, ctx, blob };
}

export type DraftCardExportOptions = {
    laneBoardRows?: LaneBoardRow[];
    scalingCurve?: SmoothedScalingCurve;
    damageBadgeLabel?: string;
    blend30DaysActive?: boolean;
    dataset30Days?: Dataset;
};

export async function copyDraftCardPng(
    input: DraftCardRenderInput,
    dataset: Dataset,
    isDesktop: boolean,
    options?: DraftCardExportOptions,
): Promise<boolean> {
    const merged: DraftCardRenderInput = { ...input, ...options };
    try {
        const { canvas, ctx, blob } = await renderDraftCardCanvas(
            merged,
            dataset,
        );
        return await copyRenderedCanvasPng(
            canvas,
            ctx,
            blob,
            isDesktop,
            "Discord-ready draft card copied to clipboard.",
        );
    } catch (err) {
        console.error("Failed to prepare draft card PNG:", err);
        return false;
    }
}

export async function saveDraftCardPng(
    input: DraftCardRenderInput,
    dataset: Dataset,
    isDesktop: boolean,
    options?: DraftCardExportOptions,
): Promise<void> {
    const merged: DraftCardRenderInput = { ...input, ...options };
    const { blob } = await renderDraftCardCanvas(merged, dataset);
    const dateTag = merged.createdAt.slice(0, 10) || "draft";
    const patchTag = formatPatch(merged.patch).replace(/[^0-9.]/g, "");
    const defaultFilename = `shakedown-draft-${patchTag || "lol"}-${dateTag}.png`;
    await saveRenderedCanvasPng(blob, defaultFilename, isDesktop, "draft card");
}

export function entryToDraftCardInput(
    entry: DraftHistoryEntry,
): DraftCardRenderInput {
    return {
        createdAt: entry.createdAt,
        patch: entry.patch,
        allyTeam: entry.allyTeam,
        opponentTeam: entry.opponentTeam,
        allyBans: entry.allyBans,
        opponentBans: entry.opponentBans,
        draftScore: entry.draftScore,
        breakdown: entry.breakdown,
        result: entry.result,
    };
}
