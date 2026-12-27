import {
    analyzeSkillOrder,
    resolveActiveSkillOrderView,
} from "@shakedown/core/src/builds";
import type {
    ArenaStaticData,
    ResolvedArenaBuild,
} from "../types/Arena";
import {
    copyRenderedCanvasPng,
    drawBitmapTile,
    drawTruncatedText,
    encodeCanvasPngBlob,
    fillStrokeRoundedRect,
    loadRemoteBitmap,
    saveRenderedCanvasPng,
} from "./pngExport";
import { formatPatch } from "./strings";

export type ArenaBuildCardRenderInput = {
    champId: string;
    champAlias: string;
    champName: string;
    patch: string;
    ddragonVersion: string;
    tier?: string;
    baseWinrate: number;
    firstPlaceRate?: number;
    avgPlacement?: number;
    resolvedBuild: ResolvedArenaBuild;
    arenaStaticData: ArenaStaticData | undefined;
    selectedSkillMaxIdx?: number;
};

const CARD_WIDTH = 940;
const CARD_HEIGHT = 500;
const CARD_SCALE = 2;
const FONT_SANS = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
const FONT_BRAND = '"Oswald", Inter, system-ui, sans-serif';

const RARITY_COLORS: Record<string, { bg: string; border: string; text: string }> = {
    prismatic: {
        bg: "rgba(139, 92, 246, 0.16)",
        border: "rgba(167, 139, 250, 0.45)",
        text: "#DDD6FE",
    },
    gold: {
        bg: "rgba(245, 158, 11, 0.14)",
        border: "rgba(251, 191, 36, 0.4)",
        text: "#FDE68A",
    },
    silver: {
        bg: "rgba(161, 161, 170, 0.12)",
        border: "rgba(161, 161, 170, 0.3)",
        text: "#E4E4E7",
    },
};

const SKILL_PALETTE: Record<string, { bg: string; border: string; text: string }> = {
    Q: { bg: "rgba(14, 165, 233, 0.16)", border: "rgba(56, 189, 248, 0.5)", text: "#7DD3FC" },
    W: { bg: "rgba(16, 185, 129, 0.16)", border: "rgba(52, 211, 153, 0.5)", text: "#6EE7B7" },
    E: { bg: "rgba(245, 158, 11, 0.16)", border: "rgba(251, 191, 36, 0.5)", text: "#FCD34D" },
    R: { bg: "rgba(139, 92, 246, 0.2)", border: "rgba(167, 139, 250, 0.55)", text: "#C4B5FD" },
};

function formatCompactGames(games: number) {
    return games >= 1000 ? `${(games / 1000).toFixed(1)}k` : String(Math.max(0, Math.round(games)));
}

function formatPct(val: number) {
    return `${(val * 100).toFixed(1)}%`;
}

function wrColorHex(winrate: number) {
    if (winrate >= 0.58) return "#34D399";
    if (winrate >= 0.53) return "#60A5FA";
    if (winrate < 0.48) return "#FB7185";
    return "#E4E4E7";
}

async function renderArenaBuildCardCanvas(input: ArenaBuildCardRenderInput) {
    try {
        await document.fonts?.ready;
    } catch {
        // Ignore font readiness issues cleanly
    }

    const snap = input.resolvedBuild.snapshot;
    const staticItems = input.arenaStaticData?.items ?? {};
    const staticAugs = input.arenaStaticData?.augments ?? {};
    const ddVer = input.ddragonVersion;

    const topAugments = [...snap.augments]
        .filter((a) => a.id > 0 && a.games >= 15)
        .sort((a, b) => b.winrate - a.winrate || b.games - a.games)
        .slice(0, 6);
    const topPrismatics = [...snap.prismatics]
        .filter((p) => p.games >= 15)
        .sort((a, b) => b.winrate - a.winrate || b.games - a.games)
        .slice(0, 4);
    const starters = snap.starters.slice(0, 2);
    const boots = snap.boots.slice(0, 2);
    const coreBuilds = snap.coreBuilds.slice(0, 3);
    const situational = snap.situational.slice(0, 6);

    const itemUrl = (itemId: string) => {
        const meta = staticItems[itemId];
        if (meta?.iconUrl) return meta.iconUrl;
        const icon = meta?.icon ?? `${itemId}.png`;
        return ddVer
            ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/item/${icon}`
            : "";
    };
    const champUrl = ddVer
        ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/champion/${input.champAlias}.png`
        : "";

    const urls = new Set<string>();
    if (champUrl) urls.add(champUrl);
    for (const a of topAugments) {
        const url = staticAugs[String(a.id)]?.iconUrl;
        if (url) urls.add(url);
    }
    for (const p of topPrismatics) urls.add(itemUrl(p.itemId));
    for (const st of starters) st.itemIds.forEach((id) => urls.add(itemUrl(id)));
    for (const b of boots) urls.add(itemUrl(b.itemId));
    for (const c of coreBuilds) c.itemIds.forEach((id) => urls.add(itemUrl(id)));
    for (const s of situational) urls.add(itemUrl(s.itemId));

    const bitmapByUrl = new Map<string, ImageBitmap | null>();
    await Promise.all(
        [...urls].filter(Boolean).map(async (u) => {
            bitmapByUrl.set(u, await loadRemoteBitmap(u));
        }),
    );

    const canvas = document.createElement("canvas");
    canvas.width = CARD_WIDTH * CARD_SCALE;
    canvas.height = CARD_HEIGHT * CARD_SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not initialize 2D canvas context");
    ctx.scale(CARD_SCALE, CARD_SCALE);

    ctx.fillStyle = "#090A0E";
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

    const padX = 24;
    drawBitmapTile(ctx, champUrl ? (bitmapByUrl.get(champUrl) ?? null) : null, input.champName, padX, 18, 44, 9, {
        borderColor: "rgba(255, 255, 255, 0.14)",
    });

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#F4F4F5";
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillText(input.champName, padX + 56, 33);

    let metaX = padX + 56;
    const metaY = 54;
    const modeLabel = "ARENA";
    ctx.font = `600 10.5px ${FONT_SANS}`;
    const mw = ctx.measureText(modeLabel).width + 12;
    fillStrokeRoundedRect(ctx, metaX, metaY - 9, mw, 18, 4, "#1E152B", "rgba(167, 139, 250, 0.4)");
    ctx.fillStyle = "#DDD6FE";
    ctx.textAlign = "center";
    ctx.fillText(modeLabel, metaX + mw / 2, metaY + 0.5);
    metaX += mw + 10;

    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `500 11.5px ${FONT_SANS}`;
    const metaParts = [
        `Patch ${formatPatch(input.patch)}`,
        `${formatCompactGames(snap.games)} games`,
        `Top-3 ${formatPct(input.baseWinrate)}`,
    ];
    if (input.avgPlacement !== undefined) {
        metaParts.push(`Avg #${input.avgPlacement.toFixed(2)}`);
    }
    const metaStr = metaParts.join(" · ");
    ctx.fillText(metaStr, metaX, metaY + 0.5);
    metaX += ctx.measureText(metaStr).width + 10;

    if (input.resolvedBuild.used30DayData) {
        const bText = "30D Data";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        const bw = ctx.measureText(bText).width + 12;
        fillStrokeRoundedRect(ctx, metaX, metaY - 9, bw, 18, 4, "rgba(251, 191, 36, 0.1)", "rgba(251, 191, 36, 0.25)");
        ctx.fillStyle = "#FCD34D";
        ctx.textAlign = "center";
        ctx.fillText(bText, metaX + bw / 2, metaY + 0.5);
    }

    ctx.textAlign = "right";
    ctx.fillStyle = "#E4E4E7";
    ctx.font = `600 19px ${FONT_BRAND}`;
    ctx.fillText("SHAKEDOWN", CARD_WIDTH - padX, 31);
    ctx.fillStyle = "#71717A";
    ctx.font = `500 11px ${FONT_SANS}`;
    ctx.fillText("Arena Build & Augments", CARD_WIDTH - padX, 50);

    const colGap = 12;
    const leftX = padX;
    const leftW = 376;
    const rightX = leftX + leftW + colGap;
    const rightW = CARD_WIDTH - padX - rightX;

    // LEFT: Top Augments
    const augY = 76;
    const augH = 266;
    fillStrokeRoundedRect(ctx, leftX, augY, leftW, augH, 12, "#101218", "rgba(255, 255, 255, 0.08)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Top Augments", leftX + 14, augY + 18);

    topAugments.forEach((aug, idx) => {
        const meta = staticAugs[String(aug.id)];
        const name = meta?.name ?? `Augment ${aug.id}`;
        const rarity = meta?.rarity ?? "silver";
        const pal = RARITY_COLORS[rarity] ?? RARITY_COLORS.silver!;
        const ry = augY + 34 + idx * 37;
        fillStrokeRoundedRect(ctx, leftX + 12, ry, leftW - 24, 32, 7, pal.bg, pal.border);
        const bmp = meta?.iconUrl ? (bitmapByUrl.get(meta.iconUrl) ?? null) : null;
        drawBitmapTile(ctx, bmp, name, leftX + 16, ry + 3, 26, 5, { borderColor: pal.border });
        ctx.textAlign = "left";
        ctx.fillStyle = "#F4F4F5";
        ctx.font = `600 11.5px ${FONT_SANS}`;
        drawTruncatedText(ctx, name, leftX + 50, ry + 16, leftW - 148);
        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(aug.winrate);
        ctx.font = `600 11.5px ${FONT_SANS}`;
        ctx.fillText(formatPct(aug.winrate), leftX + leftW - 20, ry + 11);
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `500 9.5px ${FONT_SANS}`;
        ctx.fillText(`${formatPct(aug.pickrate)} PR`, leftX + leftW - 20, ry + 23);
    });

    // LEFT BOTTOM: Skill Order
    const skillY = 352;
    const skillH = 128;
    fillStrokeRoundedRect(ctx, leftX, skillY, leftW, skillH, 12, "#101218", "rgba(255, 255, 255, 0.08)");
    const skillView = resolveActiveSkillOrderView({
        earlySkillOrder: snap.earlySkillOrder,
        skillMaxOrders: snap.skillMaxOrders,
        selectedIndex: input.selectedSkillMaxIdx ?? 0,
    });
    const maxOrder = skillView.activeOrder ?? [];
    const earlySkills = skillView.activeSequence ?? [];
    const skillAnalysis = analyzeSkillOrder(earlySkills);
    const pivotSet = new Set<number>();
    for (const a of skillAnalysis.anomalies) {
        for (const lvl of a.pivotLevels) pivotSet.add(lvl);
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Skill Order", leftX + 14, skillY + 20);
    let sx = leftX + 92;
    maxOrder.forEach((slot, idx) => {
        if (idx > 0) {
            ctx.fillStyle = "#71717A";
            ctx.font = `500 11px ${FONT_SANS}`;
            ctx.fillText(">", sx + 1, skillY + 20);
            sx += 13;
        }
        const pal = SKILL_PALETTE[slot] ?? SKILL_PALETTE.Q!;
        fillStrokeRoundedRect(ctx, sx, skillY + 10, 20, 20, 5, pal.bg, pal.border);
        ctx.fillStyle = pal.text;
        ctx.font = `700 11px ${FONT_SANS}`;
        ctx.textAlign = "center";
        ctx.fillText(slot, sx + 10, skillY + 20.5);
        ctx.textAlign = "left";
        sx += 24;
    });

    if (earlySkills.length > 0) {
        const count = Math.min(11, earlySkills.length);
        const tileW = 28;
        const tileH = 34;
        const gap = Math.floor((leftW - 28 - count * tileW) / Math.max(1, count - 1));
        const stripY = skillY + 48;
        for (let i = 0; i < count; i++) {
            const lvl = i + 1;
            const slot = earlySkills[i]!;
            const tx = leftX + 14 + i * (tileW + gap);
            const pal = SKILL_PALETTE[slot] ?? SKILL_PALETTE.Q!;
            fillStrokeRoundedRect(ctx, tx, stripY, tileW, tileH, 6, pal.bg, pivotSet.has(lvl) ? "#FBBF24" : pal.border, pivotSet.has(lvl) ? 1.8 : 1);
            ctx.textAlign = "center";
            ctx.fillStyle = "#A1A1AA";
            ctx.font = `500 8.5px ${FONT_SANS}`;
            ctx.fillText(String(lvl), tx + tileW / 2, stripY + 10);
            ctx.fillStyle = pal.text;
            ctx.font = `700 12px ${FONT_SANS}`;
            ctx.fillText(slot, tx + tileW / 2, stripY + 23.5);
        }
    }

    // RIGHT: Prismatics
    const prisY = 76;
    const prisH = 104;
    fillStrokeRoundedRect(ctx, rightX, prisY, rightW, prisH, 12, "#101218", "rgba(167, 139, 250, 0.25)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#DDD6FE";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Top Prismatic Items", rightX + 14, prisY + 18);

    const prisGap = 8;
    const prisTileW = (rightW - 28 - prisGap) / 2;
    topPrismatics.forEach((p, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const tx = rightX + 14 + col * (prisTileW + prisGap);
        const ty = prisY + 32 + row * 34;
        fillStrokeRoundedRect(ctx, tx, ty, prisTileW, 29, 6, "#171422", "rgba(167, 139, 250, 0.2)");
        const url = itemUrl(p.itemId);
        const name = staticItems[p.itemId]?.name ?? p.itemId;
        drawBitmapTile(ctx, url ? (bitmapByUrl.get(url) ?? null) : null, name, tx + 3, ty + 2.5, 24, 5);
        ctx.textAlign = "left";
        ctx.fillStyle = "#F4F4F5";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        drawTruncatedText(ctx, name, tx + 32, ty + 14.5, prisTileW - 92);
        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(p.winrate);
        ctx.font = `600 10.5px ${FONT_SANS}`;
        ctx.fillText(formatPct(p.winrate), tx + prisTileW - 8, ty + 14.5);
    });

    // RIGHT: Starter & Boots
    const sbY = 190;
    const sbH = 96;
    const sbGap = 10;
    const sbW = (rightW - sbGap) / 2;

    fillStrokeRoundedRect(ctx, rightX, sbY, sbW, sbH, 12, "#101218", "rgba(255, 255, 255, 0.08)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Starter", rightX + 12, sbY + 18);
    starters.forEach((st, idx) => {
        const sy = sbY + 32 + idx * 30;
        const id = st.itemIds[0]!;
        const url = itemUrl(id);
        const name = staticItems[id]?.name ?? id;
        drawBitmapTile(ctx, url ? (bitmapByUrl.get(url) ?? null) : null, name, rightX + 12, sy, 24, 5);
        ctx.textAlign = "left";
        ctx.fillStyle = "#E4E4E7";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        drawTruncatedText(ctx, name, rightX + 42, sy + 12, sbW - 98);
        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(st.winrate);
        ctx.font = `600 10.5px ${FONT_SANS}`;
        ctx.fillText(formatPct(st.winrate), rightX + sbW - 12, sy + 12);
    });

    const bootsX = rightX + sbW + sbGap;
    fillStrokeRoundedRect(ctx, bootsX, sbY, sbW, sbH, 12, "#101218", "rgba(255, 255, 255, 0.08)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Boots", bootsX + 12, sbY + 18);
    boots.forEach((b, idx) => {
        const by = sbY + 32 + idx * 30;
        const url = itemUrl(b.itemId);
        const name = staticItems[b.itemId]?.name ?? b.itemId;
        drawBitmapTile(ctx, url ? (bitmapByUrl.get(url) ?? null) : null, name, bootsX + 12, by, 24, 5);
        ctx.textAlign = "left";
        ctx.fillStyle = "#E4E4E7";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        drawTruncatedText(ctx, name, bootsX + 42, by + 12, sbW - 98);
        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(b.winrate);
        ctx.font = `600 10.5px ${FONT_SANS}`;
        ctx.fillText(formatPct(b.winrate), bootsX + sbW - 12, by + 12);
    });

    // RIGHT: Core Builds
    const coreY = 296;
    const coreH = 184;
    fillStrokeRoundedRect(ctx, rightX, coreY, rightW, coreH, 12, "#101218", "rgba(255, 255, 255, 0.08)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Core Build Paths", rightX + 14, coreY + 18);

    const row0Wr = coreBuilds[0]?.winrate ?? 0;
    coreBuilds.forEach((core, idx) => {
        const cy = coreY + 34 + idx * 46;
        if (idx > 0) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
            ctx.beginPath();
            ctx.moveTo(rightX + 14, cy - 3);
            ctx.lineTo(rightX + rightW - 14, cy - 3);
            ctx.stroke();
        }
        const tag =
            idx === 0
                ? "Popular"
                : core.label === "HIGHEST_WR" && core.winrate > row0Wr
                  ? "Best WR"
                  : `#${idx + 1}`;
        const tagColor =
            idx === 0
                ? { bg: "rgba(139, 92, 246, 0.14)", border: "rgba(167, 139, 250, 0.35)", text: "#DDD6FE" }
                : tag === "Best WR"
                  ? { bg: "rgba(16, 185, 129, 0.12)", border: "rgba(16, 185, 129, 0.28)", text: "#34D399" }
                  : { bg: "#171A23", border: "rgba(255, 255, 255, 0.08)", text: "#A1A1AA" };
        fillStrokeRoundedRect(ctx, rightX + 14, cy + 9, 74, 22, 6, tagColor.bg, tagColor.border);
        ctx.fillStyle = tagColor.text;
        ctx.font = `600 10.5px ${FONT_SANS}`;
        ctx.textAlign = "center";
        ctx.fillText(tag, rightX + 51, cy + 20.5);

        core.itemIds.forEach((id, iIdx) => {
            const ix = rightX + 104 + iIdx * 54;
            if (iIdx > 0) {
                ctx.fillStyle = "#52525B";
                ctx.font = `500 12px ${FONT_SANS}`;
                ctx.fillText("→", ix - 9, cy + 20);
            }
            const url = itemUrl(id);
            drawBitmapTile(ctx, url ? (bitmapByUrl.get(url) ?? null) : null, staticItems[id]?.name ?? id, ix, cy + 2, 36, 7);
        });

        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(core.winrate);
        ctx.font = `600 13px ${FONT_SANS}`;
        ctx.fillText(formatPct(core.winrate), rightX + rightW - 14, cy + 14);
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `500 11px ${FONT_SANS}`;
        ctx.fillText(`${formatPct(core.pickrate)} PR · ${formatCompactGames(core.games)}`, rightX + rightW - 14, cy + 29);
    });

    const blob = await encodeCanvasPngBlob(canvas);
    return { canvas, ctx, blob };
}

export async function copyArenaBuildCardPng(
    input: ArenaBuildCardRenderInput,
    isDesktop: boolean,
): Promise<boolean> {
    try {
        const { canvas, ctx, blob } = await renderArenaBuildCardCanvas(input);
        return await copyRenderedCanvasPng(
            canvas,
            ctx,
            blob,
            isDesktop,
            `Discord-ready ${input.champName} Arena build card copied to clipboard.`,
        );
    } catch (err) {
        console.error("Failed to copy Arena build card PNG:", err);
        return false;
    }
}

export async function saveArenaBuildCardPng(
    input: ArenaBuildCardRenderInput,
    isDesktop: boolean,
): Promise<void> {
    const { blob } = await renderArenaBuildCardCanvas(input);
    const patchTag = formatPatch(input.patch).replace(/[^0-9.]/g, "");
    const safeChamp = input.champAlias.toLowerCase().replace(/[^a-z0-9]/g, "");
    await saveRenderedCanvasPng(
        blob,
        `shakedown-arena-${safeChamp || "build"}-${patchTag || "lol"}.png`,
        isDesktop,
        `${input.champName} Arena build card`,
    );
}
