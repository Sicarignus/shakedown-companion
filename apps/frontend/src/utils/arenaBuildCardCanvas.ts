import {
    analyzeSkillOrder,
    resolveActiveSkillOrderView,
} from "@shakedown/core/src/builds";
import type {
    ArenaStaticData,
    ResolvedArenaBuild,
} from "../types/Arena";
import {
    evaluateArenaBoots,
    filterAndSortArenaAugments,
    filterArenaPrismatics,
    selectArenaCoreBuilds,
} from "./arena";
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
const CARD_HEIGHT = 496;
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

    const topAugments = filterAndSortArenaAugments({
        augments: snap.augments,
        augmentMeta: staticAugs,
        baseWinrate: input.baseWinrate,
        sortBy: "winrate",
    }).slice(0, 6);
    const topPrismatics = filterArenaPrismatics({
        prismatics: snap.prismatics,
        itemMeta: staticItems,
        baseWinrate: input.baseWinrate,
        sortBy: "winrate",
    }).slice(0, 6);
    const boots = evaluateArenaBoots({
        boots: snap.boots,
        itemMeta: staticItems,
        fallbackBaseWinrate: input.baseWinrate,
        maxItems: 4,
    });
    const coreBuilds = selectArenaCoreBuilds({
        coreBuilds: snap.coreBuilds,
        itemMeta: staticItems,
        fallbackBaseWinrate: input.baseWinrate,
        maxBuilds: 3,
    });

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
        if (a.iconUrl) urls.add(a.iconUrl);
    }
    for (const p of topPrismatics) urls.add(itemUrl(p.itemId));
    for (const b of boots) urls.add(itemUrl(b.itemId));
    for (const c of coreBuilds) c.itemIds.forEach((id) => urls.add(itemUrl(id)));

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

    if (input.resolvedBuild.source === "blend" || input.resolvedBuild.source === "30-days") {
        const bText = input.resolvedBuild.source === "blend" ? "30D Blend" : "30D";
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

    // LEFT: Top Augments (Bayesian-adjusted)
    const augY = 76;
    const augH = 266;
    fillStrokeRoundedRect(ctx, leftX, augY, leftW, augH, 12, "#101218", "rgba(255, 255, 255, 0.08)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Top Augments (Adj. WR)", leftX + 14, augY + 18);

    topAugments.forEach((aug, idx) => {
        const pal = RARITY_COLORS[aug.rarity] ?? RARITY_COLORS.silver!;
        const ry = augY + 34 + idx * 37;
        fillStrokeRoundedRect(ctx, leftX + 12, ry, leftW - 24, 32, 7, pal.bg, pal.border);
        const bmp = aug.iconUrl ? (bitmapByUrl.get(aug.iconUrl) ?? null) : null;
        drawBitmapTile(ctx, bmp, aug.name, leftX + 16, ry + 3, 26, 5, { borderColor: pal.border });
        ctx.textAlign = "left";
        ctx.fillStyle = "#F4F4F5";
        ctx.font = `600 11.5px ${FONT_SANS}`;
        drawTruncatedText(ctx, aug.name, leftX + 50, ry + 16, leftW - 148);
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
    const skillH = 124;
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
        const stripY = skillY + 46;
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

    // RIGHT TOP: Boots (Arena Round 2, compact — matching SR/ARAM)
    const bootsY = 76;
    const bootsH = 68;
    fillStrokeRoundedRect(ctx, rightX, bootsY, rightW, bootsH, 12, "#101218", "rgba(255, 255, 255, 0.08)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Boots", rightX + 14, bootsY + 17);

    const bootGap = 8;
    const bootCount = Math.max(1, Math.min(4, boots.length));
    const bootTileW = (rightW - 28 - (bootCount - 1) * bootGap) / bootCount;
    boots.slice(0, 4).forEach((b, idx) => {
        const bx = rightX + 14 + idx * (bootTileW + bootGap);
        const by = bootsY + 29;
        fillStrokeRoundedRect(ctx, bx, by, bootTileW, 30, 6, "#151821", "rgba(255, 255, 255, 0.07)");
        const url = itemUrl(b.itemId);
        const name = staticItems[b.itemId]?.name ?? b.itemId;
        drawBitmapTile(ctx, url ? (bitmapByUrl.get(url) ?? null) : null, name, bx + 4, by + 3, 24, 5);
        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(b.winrate);
        ctx.font = `600 10.5px ${FONT_SANS}`;
        ctx.fillText(formatPct(b.winrate), bx + bootTileW - 8, by + 10.5);
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `500 9.5px ${FONT_SANS}`;
        ctx.fillText(formatPct(b.pickrate), bx + bootTileW - 8, by + 22);
    });

    // RIGHT: Prismatics (Arena Round 3, up to 6, 3x2 grid)
    const prisY = 152;
    const prisH = 132;
    fillStrokeRoundedRect(ctx, rightX, prisY, rightW, prisH, 12, "#101218", "rgba(167, 139, 250, 0.25)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#DDD6FE";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Top Prismatic Items", rightX + 14, prisY + 17);

    const prisGap = 8;
    const prisTileW = (rightW - 28 - prisGap) / 2;
    topPrismatics.forEach((p, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const tx = rightX + 14 + col * (prisTileW + prisGap);
        const ty = prisY + 30 + row * 31;
        fillStrokeRoundedRect(ctx, tx, ty, prisTileW, 27, 6, "#171422", "rgba(167, 139, 250, 0.2)");
        const url = itemUrl(p.itemId);
        const name = staticItems[p.itemId]?.name ?? p.itemId;
        drawBitmapTile(ctx, url ? (bitmapByUrl.get(url) ?? null) : null, name, tx + 3, ty + 2, 23, 5);
        ctx.textAlign = "left";
        ctx.fillStyle = "#F4F4F5";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        drawTruncatedText(ctx, name, tx + 30, ty + 13.5, prisTileW - 88);
        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(p.winrate);
        ctx.font = `600 10.5px ${FONT_SANS}`;
        ctx.fillText(formatPct(p.winrate), tx + prisTileW - 8, ty + 13.5);
    });

    // RIGHT BOTTOM: Core Builds (boot-free, anvil-free, sorted strictly descending by PR with natural Best WR)
    const coreY = 292;
    const coreH = 184;
    fillStrokeRoundedRect(ctx, rightX, coreY, rightW, coreH, 12, "#101218", "rgba(255, 255, 255, 0.08)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Core Build Paths", rightX + 14, coreY + 18);

    coreBuilds.forEach((core, idx) => {
        const cy = coreY + 36 + idx * 48;
        if (idx > 0) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
            ctx.beginPath();
            ctx.moveTo(rightX + 14, cy - 4);
            ctx.lineTo(rightX + rightW - 14, cy - 4);
            ctx.stroke();
        }
        const tag =
            core.badge === "popular_best_wr"
                ? "Popular · Best WR"
                : core.badge === "popular"
                  ? "Popular"
                  : core.badge === "best_wr"
                    ? "Best WR"
                    : `#${core.rankNumber}`;
        const tagColor =
            core.badge === "popular_best_wr" || core.badge === "best_wr"
                ? { bg: "rgba(16, 185, 129, 0.12)", border: "rgba(16, 185, 129, 0.28)", text: "#34D399" }
                : core.badge === "popular"
                  ? { bg: "rgba(139, 92, 246, 0.14)", border: "rgba(167, 139, 250, 0.35)", text: "#DDD6FE" }
                  : { bg: "#171A23", border: "rgba(255, 255, 255, 0.08)", text: "#A1A1AA" };
        const pillW = core.badge === "popular_best_wr" ? 102 : 72;
        fillStrokeRoundedRect(ctx, rightX + 14, cy + 8, pillW, 22, 6, tagColor.bg, tagColor.border);
        ctx.fillStyle = tagColor.text;
        ctx.font = `600 10px ${FONT_SANS}`;
        ctx.textAlign = "center";
        ctx.fillText(tag, rightX + 14 + pillW / 2, cy + 19.5);

        core.itemIds.forEach((id, iIdx) => {
            const ix = rightX + 14 + pillW + 14 + iIdx * 52;
            if (iIdx > 0) {
                ctx.fillStyle = "#52525B";
                ctx.font = `500 12px ${FONT_SANS}`;
                ctx.fillText("→", ix - 8, cy + 19);
            }
            const url = itemUrl(id);
            drawBitmapTile(ctx, url ? (bitmapByUrl.get(url) ?? null) : null, staticItems[id]?.name ?? id, ix, cy + 1, 35, 7);
        });

        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(core.winrate);
        ctx.font = `600 13px ${FONT_SANS}`;
        ctx.fillText(formatPct(core.winrate), rightX + rightW - 14, cy + 13);
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `500 11px ${FONT_SANS}`;
        ctx.fillText(`${formatPct(core.pickrate)} PR · ${formatCompactGames(core.games)}`, rightX + rightW - 14, cy + 28);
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
