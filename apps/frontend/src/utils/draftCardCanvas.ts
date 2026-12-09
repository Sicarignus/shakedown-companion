import type { ScoreBreakdown } from "@draftgap/core/src/draft/analysis";
import { formatSignedDelta } from "@draftgap/core/src/draft/analysis-view";
import type {
    DraftHistoryEntry,
    DraftHistoryResult,
    DraftHistorySlot,
} from "@draftgap/core/src/draft/history";
import {
    ROLES,
    Role,
    SHORT_ROLE_LABELS,
    alignTeamToCanonicalSlots,
} from "@draftgap/core/src/models/Role";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import type { DraftGapConfig } from "@draftgap/core/src/models/user/Config";
import { copyPngToClipboard, savePngFile } from "../api/lcu-api";
import { championName } from "./i18n";
import { formatPatch } from "./strings";
import { createErrorToast, createSuccessToast } from "./toast";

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
};

const CARD_WIDTH = 960;
const CARD_HEIGHT = 540;
const CARD_SCALE = 2;

const bitmapCache = new Map<string, Promise<ImageBitmap | null>>();

function loadChampionBitmap(
    version: string,
    championId: string,
): Promise<ImageBitmap | null> {
    const cacheKey = `${version}:${championId}`;
    const cached = bitmapCache.get(cacheKey);
    if (cached) return cached;

    const promise = (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        try {
            const url = `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${championId}.png`;
            const res = await fetch(url, {
                mode: "cors",
                signal: controller.signal,
            });
            if (!res.ok) return null;
            const blob = await res.blob();
            return await createImageBitmap(blob);
        } catch {
            return null;
        } finally {
            clearTimeout(timer);
        }
    })();

    bitmapCache.set(cacheKey, promise);
    return promise;
}

function scoreColorHex(draftScore: number) {
    if (draftScore < 45) return "#ff4e50";
    if (draftScore < 48.5) return "#fcb1b2";
    if (draftScore < 51.5) return "#fafafa";
    if (draftScore < 53) return "#7ea4f4";
    if (draftScore < 55) return "#3273fa";
    return "#ff9b00";
}

function deltaColorHex(value: number) {
    if (value >= 0.05) return "#60a5fa";
    if (value <= -0.05) return "#f87171";
    return "#d4d4d8";
}

function buildCanonicalCardRows(slots: readonly DraftHistorySlot[]) {
    const { lanes, overflow } = alignTeamToCanonicalSlots(slots);
    const rows: (DraftHistorySlot | undefined)[] = lanes.map((c) => c?.item);
    if (overflow.length > 0) {
        const lastKnownIdx = rows.reduce(
            (max, s, idx) => (s ? idx : max),
            -1,
        );
        const emptyIndices = ROLES.filter((i) => !rows[i]).sort((a, b) => {
            const aAfter = a > lastKnownIdx ? 0 : 1;
            const bAfter = b > lastKnownIdx ? 0 : 1;
            if (aAfter !== bAfter) return aAfter - bAfter;
            return a - b;
        });
        for (let i = 0; i < overflow.length && i < emptyIndices.length; i++) {
            rows[emptyIndices[i]!] = overflow[i]!.item;
        }
    }
    return rows;
}

function drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.closePath();
}

function drawPortrait(
    ctx: CanvasRenderingContext2D,
    bitmap: ImageBitmap | null,
    label: string,
    x: number,
    y: number,
    size: number,
    radius: number,
    borderColor: string,
    dimmed = false,
) {
    ctx.save();
    drawRoundedRect(ctx, x, y, size, size, radius);
    ctx.fillStyle = "#141417";
    ctx.fill();
    ctx.clip();

    if (bitmap) {
        if (dimmed) ctx.globalAlpha = 0.5;
        const inset = bitmap.width * 0.045;
        ctx.drawImage(
            bitmap,
            inset,
            inset,
            bitmap.width - inset * 2,
            bitmap.height - inset * 2,
            x,
            y,
            size,
            size,
        );
        ctx.globalAlpha = 1;
    } else {
        const initials = label
            .replace(/[^a-zA-Z0-9 ]/g, "")
            .split(" ")
            .filter(Boolean)
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase() ?? "")
            .join("") || "?";

        ctx.fillStyle = "#26262a";
        ctx.fillRect(x, y, size, size);
        ctx.fillStyle = "#d4d4d8";
        ctx.font = `700 ${Math.round(size * 0.36)}px "Oswald", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(initials, x + size / 2, y + size / 2 + 1);
    }
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, x, y, size, size, radius);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.restore();
}

function formatCardDate(iso: string) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function uint8ToBase64(bytes: Uint8Array | Uint8ClampedArray) {
    const chunkSize = 0x4000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
        chunks.push(
            String.fromCharCode(...bytes.subarray(i, i + chunkSize)),
        );
    }
    return btoa(chunks.join(""));
}

async function renderDraftCardCanvas(
    input: DraftCardRenderInput,
    dataset: Dataset,
    config: DraftGapConfig,
) {
    try {
        await document.fonts?.ready;
    } catch {
        // Ignore font readiness issues cleanly
    }

    const keysToLoad = new Set<string>();
    for (const s of [...input.allyTeam, ...input.opponentTeam]) {
        if (s.championKey) keysToLoad.add(s.championKey);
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
            const bmp = await loadChampionBitmap(dataset.version, champ.id);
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

    // Background with subtle atmospheric vignette
    ctx.fillStyle = "#101010";
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

    const glow = ctx.createRadialGradient(
        CARD_WIDTH * 0.5,
        0,
        20,
        CARD_WIDTH * 0.5,
        0,
        520,
    );
    glow.addColorStop(0, "rgba(59, 130, 246, 0.14)");
    glow.addColorStop(1, "rgba(16, 16, 16, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

    // Outer card frame
    drawRoundedRect(ctx, 16, 16, CARD_WIDTH - 32, CARD_HEIGHT - 32, 12);
    ctx.fillStyle = "#151517";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Header band
    const padX = 36;
    ctx.fillStyle = "#f4f4f4";
    ctx.font = '700 30px "Oswald", sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("SHAKEDOWN", padX, 30);

    // Metadata subtitle
    const patchLabel = `PATCH ${formatPatch(input.patch)}`;
    const dateLabel = formatCardDate(input.createdAt);
    ctx.fillStyle = "#a1a1aa";
    ctx.font = '600 12px "OpenSans", sans-serif';
    ctx.fillText(`${patchLabel}   •   ${dateLabel}`, padX, 66);

    // Optional Result pill
    if (input.result === "win" || input.result === "loss" || input.result === "pending") {
        const resultLabel = input.result.toUpperCase();
        const pillColors =
            input.result === "win"
                ? { bg: "rgba(34, 197, 94, 0.18)", border: "#22c55e", text: "#86efac" }
                : input.result === "loss"
                  ? { bg: "rgba(239, 68, 68, 0.18)", border: "#ef4444", text: "#fca5a5" }
                  : { bg: "rgba(245, 158, 11, 0.18)", border: "#f59e0b", text: "#fde68a" };

        const badgeX = 204;
        const badgeY = 35;
        const badgeW = resultLabel === "PENDING" ? 68 : 52;
        const badgeH = 22;
        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 5);
        ctx.fillStyle = pillColors.bg;
        ctx.fill();
        ctx.strokeStyle = pillColors.border;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = pillColors.text;
        ctx.font = '700 12px "OpenSans", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(resultLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);
    }

    // Header right: Draft Score + Signed Delta + Breakdown
    const rightX = CARD_WIDTH - padX;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#a1a1aa";
    ctx.font = '600 11px "OpenSans", sans-serif';
    ctx.fillText("ALLY DRAFT SCORE", rightX, 28);

    const scoreDeltaText = formatSignedDelta(input.draftScore - 50, 2);
    ctx.font = '700 16px "OpenSans", sans-serif';
    const deltaBadgeW = ctx.measureText(scoreDeltaText).width + 14;
    const deltaBadgeX = rightX - deltaBadgeW;
    const deltaBadgeY = 48;

    drawRoundedRect(ctx, deltaBadgeX, deltaBadgeY, deltaBadgeW, 24, 5);
    ctx.fillStyle = "#1e1e22";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = deltaColorHex(input.draftScore - 50);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
        scoreDeltaText,
        deltaBadgeX + deltaBadgeW / 2,
        deltaBadgeY + 12.5,
    );

    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillStyle = scoreColorHex(input.draftScore);
    ctx.font = '700 32px "Oswald", sans-serif';
    ctx.fillText(`${input.draftScore.toFixed(2)}%`, deltaBadgeX - 10, 42);

    // Compact signed breakdown pills row (e.g. Base +1.4 · MU -0.6 · Duo +4.4)
    const breakdownItems = [
        { label: "Base", value: input.breakdown.base },
        { label: "MU", value: input.breakdown.matchups },
        { label: "Duo", value: input.breakdown.synergy },
        ...(Math.abs(input.breakdown.blindPick) >= 0.05
            ? [{ label: "Blind", value: input.breakdown.blindPick }]
            : []),
    ];
    let chipCursorX = rightX;
    ctx.font = '600 11px "OpenSans", sans-serif';
    for (let i = breakdownItems.length - 1; i >= 0; i--) {
        const item = breakdownItems[i]!;
        const text = `${item.label} ${formatSignedDelta(item.value, 1)}`;
        const tw = ctx.measureText(text).width + 14;
        const chipX = chipCursorX - tw;
        const chipY = 82;

        drawRoundedRect(ctx, chipX, chipY, tw, 20, 4);
        ctx.fillStyle = "#1e1e22";
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = deltaColorHex(item.value);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, chipX + tw / 2, chipY + 10.5);
        chipCursorX = chipX - 6;
    }

    // Divider line below header
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.beginPath();
    ctx.moveTo(padX, 114);
    ctx.lineTo(CARD_WIDTH - padX, 114);
    ctx.stroke();

    // Two 5-player team columns ordered canonically (TOP -> JGL -> MID -> BOT -> SUP)
    const allyRows = buildCanonicalCardRows(input.allyTeam);
    const enemyRows = buildCanonicalCardRows(input.opponentTeam);

    const colGap = 24;
    const colWidth = (CARD_WIDTH - padX * 2 - colGap) / 2;
    const teams: {
        title: string;
        accent: string;
        x: number;
        slots: (DraftHistorySlot | undefined)[];
        alignRight: boolean;
    }[] = [
        {
            title: "ALLY TEAM",
            accent: "#3b82f6",
            x: padX,
            slots: allyRows,
            alignRight: false,
        },
        {
            title: "OPPONENT TEAM",
            accent: "#ef4444",
            x: padX + colWidth + colGap,
            slots: enemyRows,
            alignRight: true,
        },
    ];

    const startY = 128;
    const rowHeight = 56;
    const rowGap = 6;

    for (const team of teams) {
        ctx.textAlign = team.alignRight ? "right" : "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = team.accent;
        ctx.font = '700 15px "Oswald", sans-serif';
        ctx.fillText(
            team.title,
            team.alignRight ? team.x + colWidth : team.x,
            startY,
        );

        for (let i = 0; i < 5; i++) {
            const slot = team.slots[i];
            const rowY = startY + 24 + i * (rowHeight + rowGap);

            drawRoundedRect(ctx, team.x, rowY, colWidth, rowHeight, 8);
            ctx.fillStyle = "#19191c";
            ctx.fill();
            ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
            ctx.lineWidth = 1;
            ctx.stroke();

            // Team side accent bar
            drawRoundedRect(
                ctx,
                team.alignRight ? team.x + colWidth - 3 : team.x,
                rowY + 8,
                3,
                rowHeight - 16,
                1.5,
            );
            ctx.fillStyle = slot ? team.accent : "rgba(255, 255, 255, 0.1)";
            ctx.fill();

            if (!slot) {
                const laneFallback = SHORT_ROLE_LABELS[i as Role] ?? "EMPTY";
                ctx.fillStyle = "#52525b";
                ctx.font = '600 14px "Oswald", sans-serif';
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(
                    `— ${laneFallback} —`,
                    team.x + colWidth / 2,
                    rowY + rowHeight / 2,
                );
                continue;
            }

            const champ = dataset.championData[slot.championKey];
            const name = champ ? championName(champ, config) : slot.championKey;
            const bmp = bitmapByKey.get(slot.championKey) ?? null;

            const iconSize = 42;
            const iconX = team.alignRight
                ? team.x + colWidth - 14 - iconSize
                : team.x + 14;
            const iconY = rowY + (rowHeight - iconSize) / 2;

            drawPortrait(
                ctx,
                bmp,
                name,
                iconX,
                iconY,
                iconSize,
                6,
                "rgba(255, 255, 255, 0.16)",
            );

            // Role pill
            const roleLabel =
                slot.role !== undefined ? SHORT_ROLE_LABELS[slot.role] : "FLEX";
            const pillW = 42;
            const pillH = 22;
            const pillX = team.alignRight
                ? team.x + 14
                : team.x + colWidth - 14 - pillW;
            const pillY = rowY + (rowHeight - pillH) / 2;

            drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4);
            ctx.fillStyle = "#242429";
            ctx.fill();
            ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.fillStyle = slot.role !== undefined ? "#d4d4d8" : "#71717a";
            ctx.font = '700 11px "OpenSans", sans-serif';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(roleLabel, pillX + pillW / 2, pillY + pillH / 2 + 0.5);

            // Champion Name
            const textX = team.alignRight ? iconX - 14 : iconX + iconSize + 14;
            ctx.fillStyle = "#f4f4f5";
            ctx.font = '600 19px "Oswald", sans-serif';
            ctx.textAlign = team.alignRight ? "right" : "left";
            ctx.textBaseline = "middle";
            ctx.fillText(name.toUpperCase(), textX, rowY + rowHeight / 2 + 1);
        }
    }

    // Bottom Bans Strip
    const bansBarY = 468;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.beginPath();
    ctx.moveTo(padX, bansBarY - 10);
    ctx.lineTo(CARD_WIDTH - padX, bansBarY - 10);
    ctx.stroke();

    const drawBanGroup = (
        bans: (string | null)[],
        label: string,
        x: number,
        alignRight: boolean,
    ) => {
        const iconSize = 30;
        const iconGap = 6;
        const totalIconsW = 5 * iconSize + 4 * iconGap;

        ctx.fillStyle = "#a1a1aa";
        ctx.font = '600 12px "Oswald", sans-serif';
        ctx.textBaseline = "middle";

        if (alignRight) {
            ctx.textAlign = "right";
            ctx.fillText(
                label,
                x + colWidth - totalIconsW - 10,
                bansBarY + iconSize / 2 + 1,
            );
        } else {
            ctx.textAlign = "left";
            ctx.fillText(label, x, bansBarY + iconSize / 2 + 1);
        }

        const iconsStartX = alignRight
            ? x + colWidth - totalIconsW
            : x + 78;

        for (let i = 0; i < 5; i++) {
            const key = bans[i];
            const bx = iconsStartX + i * (iconSize + iconGap);
            const by = bansBarY;

            if (!key) {
                drawRoundedRect(ctx, bx, by, iconSize, iconSize, 4);
                ctx.fillStyle = "#19191c";
                ctx.fill();
                ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
                ctx.lineWidth = 1;
                ctx.stroke();
                continue;
            }

            const champ = dataset.championData[key];
            const name = champ ? championName(champ, config) : key;
            const bmp = bitmapByKey.get(key) ?? null;

            drawPortrait(
                ctx,
                bmp,
                name,
                bx,
                by,
                iconSize,
                4,
                "rgba(239, 68, 68, 0.45)",
                true,
            );

            // Subtle ban slash
            ctx.save();
            ctx.strokeStyle = "rgba(239, 68, 68, 0.75)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(bx + 4, by + iconSize - 4);
            ctx.lineTo(bx + iconSize - 4, by + 4);
            ctx.stroke();
            ctx.restore();
        }
    };

    drawBanGroup(input.allyBans, "ALLY BANS", padX, false);
    drawBanGroup(
        input.opponentBans,
        "ENEMY BANS",
        padX + colWidth + colGap,
        true,
    );

    const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) {
        throw new Error("Failed to encode draft card as PNG");
    }

    return { canvas, ctx, blob };
}

export async function copyDraftCardPng(
    input: DraftCardRenderInput,
    dataset: Dataset,
    config: DraftGapConfig,
    isDesktop: boolean,
) {
    try {
        const { canvas, ctx, blob } = await renderDraftCardCanvas(
            input,
            dataset,
            config,
        );

        if (isDesktop) {
            const pngBytes = new Uint8Array(await blob.arrayBuffer());
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            await copyPngToClipboard(
                uint8ToBase64(pngBytes),
                uint8ToBase64(imageData.data),
                canvas.width,
                canvas.height,
            );
            createSuccessToast(
                "PNG Copied",
                "Discord-ready draft card copied to clipboard.",
            );
            return;
        }

        if (
            typeof navigator === "undefined" ||
            !navigator.clipboard?.write ||
            typeof ClipboardItem === "undefined"
        ) {
            throw new Error("Image clipboard is unavailable in this browser");
        }

        await navigator.clipboard.write([
            new ClipboardItem({ "image/png": blob }),
        ]);
        createSuccessToast(
            "PNG Copied",
            "Discord-ready draft card copied to clipboard.",
        );
    } catch (err) {
        console.error("Failed to copy draft card PNG:", err);
        createErrorToast(
            "Copy PNG Failed",
            err instanceof Error
                ? err.message
                : "Could not copy PNG image to clipboard.",
        );
    }
}

export async function saveDraftCardPng(
    input: DraftCardRenderInput,
    dataset: Dataset,
    config: DraftGapConfig,
    isDesktop: boolean,
) {
    try {
        const { blob } = await renderDraftCardCanvas(input, dataset, config);
        const dateTag = input.createdAt.slice(0, 10) || "draft";
        const patchTag = formatPatch(input.patch).replace(/[^0-9.]/g, "");
        const defaultFilename = `shakedown-draft-${patchTag || "lol"}-${dateTag}.png`;

        if (isDesktop) {
            const pngBytes = new Uint8Array(await blob.arrayBuffer());
            const savedPath = await savePngFile(
                uint8ToBase64(pngBytes),
                defaultFilename,
            );
            if (savedPath) {
                createSuccessToast(
                    "PNG Saved",
                    `Saved draft card to ${savedPath}.`,
                );
            }
            return;
        }

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = defaultFilename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        createSuccessToast("PNG Saved", `Downloaded ${defaultFilename}.`);
    } catch (err) {
        console.error("Failed to save draft card PNG:", err);
        createErrorToast(
            "Save PNG Failed",
            err instanceof Error ? err.message : "Could not save PNG file.",
        );
    }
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
