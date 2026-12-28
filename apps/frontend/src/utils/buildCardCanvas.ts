import {
    analyzeSkillOrder,
    resolveActiveSkillOrderView,
} from "@shakedown/core/src/builds";
import type {
    ResolvedRoleBuild,
    RunePageEntry,
    StaticGameData,
    StaticRuneSlotEntry,
} from "@shakedown/core/src/builds/types";
import { Role, SHORT_ROLE_LABELS } from "@shakedown/core/src/models/Role";
import { orderSrAramCoreBuilds } from "./coreBuildSort";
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

export type BuildCardRenderInput = {
    champId: string;
    champAlias: string;
    champName: string;
    role: Role | null;
    modeLabel?: string;
    patch: string;
    ddragonVersion: string;
    resolvedBuild: ResolvedRoleBuild;
    staticGameData: StaticGameData | undefined;
    selectedRunePageIdx: number;
    selectedSummonerIdx: number;
    selectedSkillMaxIdx?: number;
    customRunePage?: RunePageEntry;
    isEquippedRunePage?: boolean;
    customSummonerSpellIds?: readonly string[];
    isEquippedSummonerPair?: boolean;
    fallbackSkillOrder?: readonly string[];
};

const CARD_WIDTH = 940;
const CARD_HEIGHT = 500;
const CARD_SCALE = 2;

const FONT_SANS = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
const FONT_BRAND = '"Oswald", Inter, system-ui, sans-serif';

const SHARD_ICON_FALLBACK: Record<number, string> = {
    5001: "perk-images/StatMods/StatModsHealthPlusIcon.png",
    5005: "perk-images/StatMods/StatModsAttackSpeedIcon.png",
    5007: "perk-images/StatMods/StatModsCDRScalingIcon.png",
    5008: "perk-images/StatMods/StatModsAdaptiveForceIcon.png",
    5010: "perk-images/StatMods/StatModsMovementSpeedIcon.png",
    5011: "perk-images/StatMods/StatModsHealthScalingIcon.png",
    5013: "perk-images/StatMods/StatModsTenacityIcon.png",
};

const SKILL_PALETTE: Record<
    string,
    { bg: string; border: string; text: string }
> = {
    Q: {
        bg: "rgba(14, 165, 233, 0.16)",
        border: "rgba(56, 189, 248, 0.5)",
        text: "#7DD3FC",
    },
    W: {
        bg: "rgba(16, 185, 129, 0.16)",
        border: "rgba(52, 211, 153, 0.5)",
        text: "#6EE7B7",
    },
    E: {
        bg: "rgba(245, 158, 11, 0.16)",
        border: "rgba(251, 191, 36, 0.5)",
        text: "#FCD34D",
    },
    R: {
        bg: "rgba(139, 92, 246, 0.2)",
        border: "rgba(167, 139, 250, 0.55)",
        text: "#C4B5FD",
    },
};

function formatCompactGames(games: number) {
    if (games >= 1000) {
        return `${(games / 1000).toFixed(1)}k`;
    }
    return String(Math.max(0, Math.round(games)));
}

function formatPct(val: number) {
    return `${(val * 100).toFixed(1)}%`;
}

function wrColorHex(winrate: number) {
    if (winrate >= 0.53) return "#34D399";
    if (winrate >= 0.51) return "#60A5FA";
    if (winrate < 0.48) return "#FB7185";
    return "#E4E4E7";
}

function findRuneEntry(
    staticGameData: StaticGameData | undefined,
    runeId: number | undefined,
): StaticRuneSlotEntry | undefined {
    if (runeId === undefined || !staticGameData?.runeTrees) return undefined;
    for (const tree of Object.values(staticGameData.runeTrees)) {
        for (const slot of tree.slots) {
            const match = slot.find((r) => r.id === runeId);
            if (match) return match;
        }
    }
    return undefined;
}

async function renderBuildCardCanvas(input: BuildCardRenderInput) {
    try {
        await document.fonts?.ready;
    } catch {
        // Ignore font readiness issues cleanly
    }

    const snap = input.resolvedBuild.snapshot;
    const staticData = input.staticGameData;
    const ddVer = input.ddragonVersion;
    const itemMeta = staticData?.itemMeta ?? {};

    const runePages = snap.runePages.slice(0, 4);
    const activeRunePage =
        input.customRunePage ??
        runePages[input.selectedRunePageIdx] ??
        runePages[0];
    const summoners = snap.summoners.slice(0, 3);
    const activeSummoner =
        summoners[input.selectedSummonerIdx] ?? summoners[0];
    const secondarySummoner = summoners.find(
        (s) => s !== activeSummoner,
    );

    type CardSummonerBox = {
        spellIds: readonly string[];
        winrate?: number;
        pickrate?: number;
        isEquipped?: boolean;
        isPrimary: boolean;
    };

    const displayedSums: CardSummonerBox[] = input.customSummonerSpellIds?.length
        ? [
              {
                  spellIds: input.customSummonerSpellIds,
                  isEquipped: true,
                  isPrimary: true,
              },
              ...(summoners[0]
                  ? [
                        {
                            spellIds: summoners[0].spellIds,
                            winrate: summoners[0].winrate,
                            pickrate: summoners[0].pickrate,
                            isPrimary: false,
                        },
                    ]
                  : []),
          ]
        : [
              ...(activeSummoner
                  ? [
                        {
                            spellIds: activeSummoner.spellIds,
                            winrate: activeSummoner.winrate,
                            pickrate: activeSummoner.pickrate,
                            isEquipped: input.isEquippedSummonerPair,
                            isPrimary: true,
                        },
                    ]
                  : []),
              ...(secondarySummoner
                  ? [
                        {
                            spellIds: secondarySummoner.spellIds,
                            winrate: secondarySummoner.winrate,
                            pickrate: secondarySummoner.pickrate,
                            isPrimary: false,
                        },
                    ]
                  : []),
          ];

    const starters = snap.starters.slice(0, 2);
    const boots = snap.boots.slice(0, 2);
    const supportUpgrades = (snap.supportUpgrades ?? []).slice(0, 2);
    const rankedCores = orderSrAramCoreBuilds(snap.coreBuilds, 3);
    const coreBuilds = rankedCores.map((r) => r.entry);
    const situational = snap.situational.slice(0, 6);

    const urlsToLoad = new Set<string>();
    const champUrl = ddVer
        ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/champion/${input.champAlias}.png`
        : "";
    if (champUrl) urlsToLoad.add(champUrl);

    const itemUrl = (itemId: string) => {
        const icon = itemMeta[itemId]?.icon ?? `${itemId}.png`;
        return ddVer
            ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/item/${icon}`
            : "";
    };
    const spellUrl = (spellId: string) => {
        const icon = staticData?.summonerSpells?.[spellId]?.icon;
        return ddVer && icon
            ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/spell/${icon}`
            : "";
    };
    const runeIconUrl = (iconPath: string | undefined) =>
        iconPath ? `https://ddragon.leagueoflegends.com/cdn/img/${iconPath}` : "";

    for (const st of starters) {
        for (const id of st.itemIds) urlsToLoad.add(itemUrl(id));
    }
    for (const b of boots) urlsToLoad.add(itemUrl(b.itemId));
    for (const sup of supportUpgrades) urlsToLoad.add(itemUrl(sup.itemId));
    for (const c of coreBuilds) {
        for (const id of c.itemIds) urlsToLoad.add(itemUrl(id));
    }
    for (const sit of situational) urlsToLoad.add(itemUrl(sit.itemId));

    for (const box of displayedSums) {
        for (const sid of box.spellIds) urlsToLoad.add(spellUrl(sid));
    }

    if (activeRunePage) {
        const priTree = staticData?.runeTrees?.[String(activeRunePage.primaryStyleId)];
        const subTree = staticData?.runeTrees?.[String(activeRunePage.subStyleId)];
        if (priTree?.icon) urlsToLoad.add(runeIconUrl(priTree.icon));
        if (subTree?.icon) urlsToLoad.add(runeIconUrl(subTree.icon));
        for (const rid of [
            ...activeRunePage.primaryPerks,
            ...activeRunePage.secondaryPerks,
        ]) {
            const meta =
                staticData?.runeMeta?.[String(rid)] ??
                findRuneEntry(staticData, rid);
            if (meta?.icon) urlsToLoad.add(runeIconUrl(meta.icon));
        }
        for (const sid of activeRunePage.statShards) {
            const icon =
                staticData?.statShards?.[String(sid)]?.icon ??
                SHARD_ICON_FALLBACK[sid];
            if (icon) urlsToLoad.add(runeIconUrl(icon));
        }
    }

    const bitmapByUrl = new Map<string, ImageBitmap | null>();
    await Promise.all(
        [...urlsToLoad]
            .filter(Boolean)
            .map(async (u) => {
                bitmapByUrl.set(u, await loadRemoteBitmap(u));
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

    // Background Canvas
    ctx.fillStyle = "#090A0E";
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

    const padX = 24;

    // 1. Header
    const portraitY = 18;
    const champBmp = champUrl ? (bitmapByUrl.get(champUrl) ?? null) : null;
    drawBitmapTile(
        ctx,
        champBmp,
        input.champName,
        padX,
        portraitY,
        44,
        9,
        { borderColor: "rgba(255, 255, 255, 0.14)" },
    );

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#F4F4F5";
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillText(input.champName, padX + 56, 33);

    let metaX = padX + 56;
    const metaY = 54;

    const pillLabel =
        input.role !== null
            ? SHORT_ROLE_LABELS[input.role]
            : input.modeLabel;
    if (pillLabel) {
        ctx.font = `600 10.5px ${FONT_SANS}`;
        const rw = ctx.measureText(pillLabel).width + 12;
        fillStrokeRoundedRect(
            ctx,
            metaX,
            metaY - 9,
            rw,
            18,
            4,
            input.role !== null ? "#171A23" : "#142033",
            input.role !== null
                ? "rgba(255, 255, 255, 0.1)"
                : "rgba(56, 189, 248, 0.35)",
        );
        ctx.fillStyle = input.role !== null ? "#93C5FD" : "#BAE6FD";
        ctx.textAlign = "center";
        ctx.fillText(pillLabel, metaX + rw / 2, metaY + 0.5);
        metaX += rw + 10;
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `500 11.5px ${FONT_SANS}`;
    const patchStr = `Patch ${formatPatch(input.patch)} · ${formatCompactGames(snap.games)} games`;
    ctx.fillText(patchStr, metaX, metaY + 0.5);
    metaX += ctx.measureText(patchStr).width + 10;

    if (input.resolvedBuild.used30DayData) {
        const bText = "30D Data";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        const bw = ctx.measureText(bText).width + 12;
        fillStrokeRoundedRect(
            ctx,
            metaX,
            metaY - 9,
            bw,
            18,
            4,
            "rgba(251, 191, 36, 0.1)",
            "rgba(251, 191, 36, 0.25)",
        );
        ctx.fillStyle = "#FCD34D";
        ctx.textAlign = "center";
        ctx.fillText(bText, metaX + bw / 2, metaY + 0.5);
    }

    // Branding Right
    ctx.textAlign = "right";
    ctx.fillStyle = "#E4E4E7";
    ctx.font = `600 19px ${FONT_BRAND}`;
    ctx.fillText("SHAKEDOWN", CARD_WIDTH - padX, 31);
    ctx.fillStyle = "#71717A";
    ctx.font = `500 11px ${FONT_SANS}`;
    ctx.fillText("Build & Runes", CARD_WIDTH - padX, 50);

    // 2. Two-Column Layout (Left ~42% = 376px, Right ~58% = 504px)
    const colGap = 12;
    const leftX = padX;
    const leftW = 376;
    const rightX = leftX + leftW + colGap;
    const rightW = CARD_WIDTH - padX - rightX;

    // LEFT COLUMN
    // 2a. Selected Rune Page Card
    const runeY = 76;
    const runeH = 190;
    fillStrokeRoundedRect(
        ctx,
        leftX,
        runeY,
        leftW,
        runeH,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Runes", leftX + 14, runeY + 18);

    if (activeRunePage) {
        const priTree =
            staticData?.runeTrees?.[String(activeRunePage.primaryStyleId)];
        const subTree =
            staticData?.runeTrees?.[String(activeRunePage.subStyleId)];

        if (input.customRunePage) {
            const bText = "Equipped";
            ctx.font = `600 10px ${FONT_SANS}`;
            const bw = ctx.measureText(bText).width + 12;
            fillStrokeRoundedRect(
                ctx,
                leftX + leftW - 14 - bw,
                runeY + 9,
                bw,
                18,
                4,
                "rgba(16, 185, 129, 0.12)",
                "rgba(16, 185, 129, 0.35)",
            );
            ctx.fillStyle = "#6EE7B7";
            ctx.textAlign = "center";
            ctx.fillText(bText, leftX + leftW - 14 - bw / 2, runeY + 18.5);
        } else {
            const wrText = formatPct(activeRunePage.winrate);
            const prText = ` · ${formatPct(activeRunePage.pickrate)}`;

            ctx.textAlign = "right";
            ctx.fillStyle = "#71717A";
            ctx.font = `500 11px ${FONT_SANS}`;
            ctx.fillText(prText, leftX + leftW - 14, runeY + 18);
            const prW = ctx.measureText(prText).width;
            ctx.fillStyle = wrColorHex(activeRunePage.winrate);
            ctx.font = `600 11.5px ${FONT_SANS}`;
            ctx.fillText(wrText, leftX + leftW - 14 - prW, runeY + 18);
            const wrW = ctx.measureText(wrText).width;

            if (input.isEquippedRunePage) {
                const bText = "Equipped";
                ctx.font = `600 9.5px ${FONT_SANS}`;
                const bw = ctx.measureText(bText).width + 10;
                const bx = leftX + leftW - 14 - prW - wrW - bw - 8;
                fillStrokeRoundedRect(
                    ctx,
                    bx,
                    runeY + 10,
                    bw,
                    16,
                    4,
                    "rgba(16, 185, 129, 0.12)",
                    "rgba(16, 185, 129, 0.35)",
                );
                ctx.fillStyle = "#6EE7B7";
                ctx.textAlign = "center";
                ctx.fillText(bText, bx + bw / 2, runeY + 18.5);
            }
        }

        // Keystone Hero + Name
        const ksId = activeRunePage.primaryPerks[0];
        const ksMeta =
            (ksId !== undefined ? staticData?.runeMeta?.[String(ksId)] : undefined) ??
            findRuneEntry(staticData, ksId);
        const ksBmp = ksMeta?.icon
            ? (bitmapByUrl.get(runeIconUrl(ksMeta.icon)) ?? null)
            : null;
        drawBitmapTile(ctx, ksBmp, ksMeta?.name ?? "K", leftX + 14, runeY + 34, 40, 20, {
            borderColor: "rgba(251, 191, 36, 0.7)",
            borderWidth: 1.5,
            cropInset: 0.02,
        });

        ctx.textAlign = "left";
        ctx.fillStyle = "#F4F4F5";
        ctx.font = `600 13px ${FONT_SANS}`;
        drawTruncatedText(
            ctx,
            ksMeta?.name ?? "Keystone",
            leftX + 64,
            runeY + 46,
            leftW - 82,
        );
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `500 11px ${FONT_SANS}`;
        drawTruncatedText(
            ctx,
            `${priTree?.name ?? "Primary"} · ${subTree?.name ?? "Secondary"}`,
            leftX + 64,
            runeY + 63,
            leftW - 82,
        );

        // Primary 3 sub-runes row
        const subY = runeY + 88;
        ctx.fillStyle = "#A1A1AA";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        ctx.fillText("Primary", leftX + 14, subY + 14);
        activeRunePage.primaryPerks.slice(1, 4).forEach((rid, idx) => {
            const rm =
                staticData?.runeMeta?.[String(rid)] ??
                findRuneEntry(staticData, rid);
            const bmp = rm?.icon
                ? (bitmapByUrl.get(runeIconUrl(rm.icon)) ?? null)
                : null;
            drawBitmapTile(
                ctx,
                bmp,
                rm?.name ?? "R",
                leftX + 78 + idx * 34,
                subY,
                28,
                14,
                { borderColor: "rgba(251, 191, 36, 0.45)", cropInset: 0.02 },
            );
        });

        // Secondary tree + 2 sub-runes
        const secY = runeY + 124;
        ctx.fillStyle = "#A1A1AA";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        ctx.fillText("Secondary", leftX + 14, secY + 14);
        if (subTree?.icon) {
            const tbmp = bitmapByUrl.get(runeIconUrl(subTree.icon)) ?? null;
            drawBitmapTile(
                ctx,
                tbmp,
                subTree.name,
                leftX + 78,
                secY + 2,
                24,
                12,
                { borderColor: "rgba(56, 189, 248, 0.45)", cropInset: 0.02 },
            );
        }
        activeRunePage.secondaryPerks.slice(0, 2).forEach((rid, idx) => {
            const rm =
                staticData?.runeMeta?.[String(rid)] ??
                findRuneEntry(staticData, rid);
            const bmp = rm?.icon
                ? (bitmapByUrl.get(runeIconUrl(rm.icon)) ?? null)
                : null;
            drawBitmapTile(
                ctx,
                bmp,
                rm?.name ?? "S",
                leftX + 112 + idx * 34,
                secY,
                28,
                14,
                { borderColor: "rgba(56, 189, 248, 0.5)", cropInset: 0.02 },
            );
        });

        // Stat Shards
        const shY = runeY + 160;
        ctx.fillStyle = "#A1A1AA";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        ctx.fillText("Shards", leftX + 14, shY + 11);
        activeRunePage.statShards.slice(0, 3).forEach((sid, idx) => {
            const iconPath =
                staticData?.statShards?.[String(sid)]?.icon ??
                SHARD_ICON_FALLBACK[sid];
            const bmp = iconPath
                ? (bitmapByUrl.get(runeIconUrl(iconPath)) ?? null)
                : null;
            drawBitmapTile(
                ctx,
                bmp,
                "+",
                leftX + 78 + idx * 28,
                shY,
                22,
                11,
                { borderColor: "rgba(255, 255, 255, 0.14)", cropInset: 0.02 },
            );
        });
    } else {
        ctx.fillStyle = "#71717A";
        ctx.font = `500 12px ${FONT_SANS}`;
        ctx.fillText("No rune page data available", leftX + 14, runeY + 46);
    }

    // 2b. Summoner Spells Card
    const sumY = 276;
    const sumH = 72;
    fillStrokeRoundedRect(
        ctx,
        leftX,
        sumY,
        leftW,
        sumH,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Summoner Spells", leftX + 14, sumY + 18);

    displayedSums.forEach((pair, idx) => {
        const boxX = leftX + 14 + idx * 176;
        const boxY = sumY + 32;
        fillStrokeRoundedRect(
            ctx,
            boxX,
            boxY,
            168,
            30,
            7,
            pair.isPrimary ? "#171A23" : "#0C0E14",
            pair.isEquipped
                ? "rgba(52, 211, 153, 0.4)"
                : pair.isPrimary
                  ? "rgba(59, 130, 246, 0.35)"
                  : "rgba(255, 255, 255, 0.06)",
        );
        pair.spellIds.forEach((sid, sIdx) => {
            const url = spellUrl(sid);
            const bmp = url ? (bitmapByUrl.get(url) ?? null) : null;
            drawBitmapTile(ctx, bmp, "S", boxX + 5 + sIdx * 24, boxY + 4, 22, 5);
        });
        ctx.textAlign = "left";
        if (pair.winrate !== undefined && pair.pickrate !== undefined) {
            ctx.fillStyle = wrColorHex(pair.winrate);
            ctx.font = `600 11px ${FONT_SANS}`;
            ctx.fillText(formatPct(pair.winrate), boxX + 56, boxY + 15.5);
            ctx.fillStyle = "#9CA3AF";
            ctx.font = `500 10.5px ${FONT_SANS}`;
            ctx.fillText(
                pair.isEquipped ? "Equipped" : formatPct(pair.pickrate),
                boxX + 102,
                boxY + 15.5,
            );
        } else {
            ctx.fillStyle = "#6EE7B7";
            ctx.font = `600 10.5px ${FONT_SANS}`;
            ctx.fillText("Equipped", boxX + 56, boxY + 15.5);
            ctx.fillStyle = "#71717A";
            ctx.font = `500 10px ${FONT_SANS}`;
            ctx.fillText("Match", boxX + 112, boxY + 15.5);
        }
    });

    // 2c. Skill Order & Lv 1-11 Strip Card
    const skillY = 358;
    const skillH = 122;
    fillStrokeRoundedRect(
        ctx,
        leftX,
        skillY,
        leftW,
        skillH,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );

    const skillView = resolveActiveSkillOrderView({
        earlySkillOrder: snap.earlySkillOrder,
        skillMaxOrders: snap.skillMaxOrders,
        selectedIndex: input.selectedSkillMaxIdx,
        fallbackOrder: input.fallbackSkillOrder,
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

    if (skillAnalysis.anomalies[0]) {
        const badgeText = skillAnalysis.anomalies[0].badgeLabel.replace(
            /\bMAX\b/g,
            "Max",
        );
        ctx.font = `600 10.5px ${FONT_SANS}`;
        const bw = ctx.measureText(badgeText).width + 14;
        const bx = leftX + leftW - 14 - bw;
        fillStrokeRoundedRect(
            ctx,
            bx,
            skillY + 10,
            bw,
            20,
            5,
            "rgba(251, 191, 36, 0.15)",
            "rgba(251, 191, 36, 0.4)",
        );
        ctx.fillStyle = "#FDE68A";
        ctx.textAlign = "center";
        ctx.fillText(badgeText, bx + bw / 2, skillY + 20.5);
    }

    // Lv 1-11 Strip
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
            const isPivot = pivotSet.has(lvl);
            const pal = SKILL_PALETTE[slot] ?? SKILL_PALETTE.Q!;

            fillStrokeRoundedRect(
                ctx,
                tx,
                stripY,
                tileW,
                tileH,
                6,
                pal.bg,
                isPivot ? "#FBBF24" : pal.border,
                isPivot ? 1.8 : 1,
            );
            ctx.textAlign = "center";
            ctx.fillStyle = "#A1A1AA";
            ctx.font = `500 8.5px ${FONT_SANS}`;
            ctx.fillText(String(lvl), tx + tileW / 2, stripY + 10);
            ctx.fillStyle = pal.text;
            ctx.font = `700 12px ${FONT_SANS}`;
            ctx.fillText(slot, tx + tileW / 2, stripY + 23.5);
        }
    }

    // Alt Max summary if present
    const primaryWr = snap.skillMaxOrders?.[0]?.winrate ?? 0;
    const altMax = snap.skillMaxOrders
        ?.slice(1)
        .find((a) => a.pickrate >= 0.05 && a.games >= 100);
    if (altMax) {
        const gain = altMax.winrate - primaryWr;
        const altStr = `Alt Max: ${altMax.order.join(" > ")}  ·  ${formatPct(altMax.winrate)} WR (${formatPct(altMax.pickrate)} PR${gain >= 0.01 ? ` · +${(gain * 100).toFixed(1)}%` : ""})`;
        ctx.textAlign = "left";
        ctx.fillStyle = gain >= 0.01 ? "#34D399" : "#9CA3AF";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        drawTruncatedText(ctx, altStr, leftX + 14, skillY + 101, leftW - 28);
    }

    // RIGHT COLUMN
    // 3a. Starter & Boots (+ optional Support Upgrade)
    const row1Y = 76;
    const row1H = 104;
    const hasSupport = supportUpgrades.length > 0;
    const smallCols = hasSupport ? 3 : 2;
    const smallGap = 10;
    const smallW = (rightW - smallGap * (smallCols - 1)) / smallCols;

    // Starters
    fillStrokeRoundedRect(
        ctx,
        rightX,
        row1Y,
        smallW,
        row1H,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Starter", rightX + 12, row1Y + 18);

    starters.forEach((st, idx) => {
        const sy = row1Y + 34 + idx * 32;
        const uniqueIds = [...new Set(st.itemIds)].slice(0, 3);
        uniqueIds.forEach((id, iIdx) => {
            const url = itemUrl(id);
            const bmp = url ? (bitmapByUrl.get(url) ?? null) : null;
            drawBitmapTile(
                ctx,
                bmp,
                itemMeta[id]?.name ?? id,
                rightX + 12 + iIdx * 28,
                sy,
                25,
                5,
            );
        });
        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(st.winrate);
        ctx.font = `600 11px ${FONT_SANS}`;
        ctx.fillText(formatPct(st.winrate), rightX + smallW - 12, sy + 8);
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `500 10px ${FONT_SANS}`;
        ctx.fillText(formatPct(st.pickrate), rightX + smallW - 12, sy + 20);
    });

    // Boots
    const bootsX = rightX + smallW + smallGap;
    fillStrokeRoundedRect(
        ctx,
        bootsX,
        row1Y,
        smallW,
        row1H,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Boots", bootsX + 12, row1Y + 18);

    boots.forEach((b, idx) => {
        const by = row1Y + 34 + idx * 32;
        const url = itemUrl(b.itemId);
        const bmp = url ? (bitmapByUrl.get(url) ?? null) : null;
        const name = itemMeta[b.itemId]?.name ?? `Boots ${b.itemId}`;
        drawBitmapTile(ctx, bmp, name, bootsX + 12, by, 25, 5);

        ctx.textAlign = "left";
        ctx.fillStyle = "#E4E4E7";
        ctx.font = `500 11px ${FONT_SANS}`;
        drawTruncatedText(ctx, name, bootsX + 43, by + 12.5, smallW - 96);

        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(b.winrate);
        ctx.font = `600 11px ${FONT_SANS}`;
        ctx.fillText(formatPct(b.winrate), bootsX + smallW - 12, by + 8);
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `500 10px ${FONT_SANS}`;
        ctx.fillText(formatPct(b.pickrate), bootsX + smallW - 12, by + 20);
    });

    // Support Upgrade (if present)
    if (hasSupport) {
        const supX = bootsX + smallW + smallGap;
        fillStrokeRoundedRect(
            ctx,
            supX,
            row1Y,
            smallW,
            row1H,
            12,
            "#101218",
            "rgba(255, 255, 255, 0.08)",
        );
        ctx.textAlign = "left";
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `600 11.5px ${FONT_SANS}`;
        ctx.fillText("Support", supX + 12, row1Y + 18);

        supportUpgrades.forEach((sup, idx) => {
            const sy = row1Y + 34 + idx * 32;
            const url = itemUrl(sup.itemId);
            const bmp = url ? (bitmapByUrl.get(url) ?? null) : null;
            const name = itemMeta[sup.itemId]?.name ?? sup.itemId;
            drawBitmapTile(ctx, bmp, name, supX + 12, sy, 25, 5);
            ctx.textAlign = "left";
            ctx.fillStyle = "#E4E4E7";
            ctx.font = `500 11px ${FONT_SANS}`;
            drawTruncatedText(ctx, name, supX + 43, sy + 12.5, smallW - 96);
            ctx.textAlign = "right";
            ctx.fillStyle = wrColorHex(sup.winrate);
            ctx.font = `600 11px ${FONT_SANS}`;
            ctx.fillText(formatPct(sup.winrate), supX + smallW - 12, sy + 8);
            ctx.fillStyle = "#9CA3AF";
            ctx.font = `500 10px ${FONT_SANS}`;
            ctx.fillText(formatPct(sup.pickrate), supX + smallW - 12, sy + 20);
        });
    }

    // 3b. Core Builds Card
    const coreY = 190;
    const coreH = 176;
    fillStrokeRoundedRect(
        ctx,
        rightX,
        coreY,
        rightW,
        coreH,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Core Build Paths", rightX + 14, coreY + 18);

    rankedCores.forEach((ranked, idx) => {
        const core = ranked.entry;
        const cy = coreY + 34 + idx * 45;
        if (idx > 0) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
            ctx.beginPath();
            ctx.moveTo(rightX + 14, cy - 3);
            ctx.lineTo(rightX + rightW - 14, cy - 3);
            ctx.stroke();
        }

        let tag = `#${ranked.rankNumber}`;
        let tagStyle = {
            bg: "#171A23",
            border: "rgba(255, 255, 255, 0.08)",
            text: "#A1A1AA",
        };
        if (ranked.badge === "popular_best_wr") {
            tag = "Popular · Best WR";
            tagStyle = {
                bg: "rgba(16, 185, 129, 0.12)",
                border: "rgba(16, 185, 129, 0.28)",
                text: "#34D399",
            };
        } else if (ranked.badge === "popular") {
            tag = "Popular";
            tagStyle = {
                bg: "rgba(59, 130, 246, 0.12)",
                border: "rgba(59, 130, 246, 0.28)",
                text: "#93C5FD",
            };
        } else if (ranked.badge === "best_wr") {
            tag = "Best WR";
            tagStyle = {
                bg: "rgba(16, 185, 129, 0.12)",
                border: "rgba(16, 185, 129, 0.28)",
                text: "#34D399",
            };
        }

        const pillW = ranked.badge === "popular_best_wr" ? 102 : 74;
        fillStrokeRoundedRect(
            ctx,
            rightX + 14,
            cy + 9,
            pillW,
            22,
            6,
            tagStyle.bg,
            tagStyle.border,
        );
        ctx.fillStyle = tagStyle.text;
        ctx.font = `600 10px ${FONT_SANS}`;
        ctx.textAlign = "center";
        ctx.fillText(tag, rightX + 14 + pillW / 2, cy + 20.5);

        core.itemIds.forEach((id, iIdx) => {
            const ix = rightX + 14 + pillW + 14 + iIdx * 54;
            if (iIdx > 0) {
                ctx.fillStyle = "#52525B";
                ctx.font = `500 12px ${FONT_SANS}`;
                ctx.fillText("→", ix - 9, cy + 20);
            }
            const url = itemUrl(id);
            const bmp = url ? (bitmapByUrl.get(url) ?? null) : null;
            drawBitmapTile(
                ctx,
                bmp,
                itemMeta[id]?.name ?? id,
                ix,
                cy + 2,
                36,
                7,
            );
        });

        ctx.textAlign = "right";
        ctx.fillStyle = wrColorHex(core.winrate);
        ctx.font = `600 13px ${FONT_SANS}`;
        ctx.fillText(formatPct(core.winrate), rightX + rightW - 14, cy + 14);
        ctx.fillStyle = "#9CA3AF";
        ctx.font = `500 11px ${FONT_SANS}`;
        ctx.fillText(
            `${formatPct(core.pickrate)} PR · ${formatCompactGames(core.games)}`,
            rightX + rightW - 14,
            cy + 29,
        );
    });

    // 3c. Situational (4th / 5th) Card
    const sitY = 376;
    const sitH = 104;
    fillStrokeRoundedRect(
        ctx,
        rightX,
        sitY,
        rightW,
        sitH,
        12,
        "#101218",
        "rgba(255, 255, 255, 0.08)",
    );
    ctx.textAlign = "left";
    ctx.fillStyle = "#9CA3AF";
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillText("Situational (4th / 5th)", rightX + 14, sitY + 18);

    const sitCols = 3;
    const sitGap = 8;
    const sitTileW = (rightW - 28 - sitGap * (sitCols - 1)) / sitCols;
    const sitTileH = 30;
    situational.forEach((item, idx) => {
        const col = idx % sitCols;
        const row = Math.floor(idx / sitCols);
        const tx = rightX + 14 + col * (sitTileW + sitGap);
        const ty = sitY + 32 + row * (sitTileH + 6);

        fillStrokeRoundedRect(
            ctx,
            tx,
            ty,
            sitTileW,
            sitTileH,
            6,
            "#0C0E14",
            "rgba(255, 255, 255, 0.06)",
        );
        const url = itemUrl(item.itemId);
        const bmp = url ? (bitmapByUrl.get(url) ?? null) : null;
        const name = itemMeta[item.itemId]?.name ?? `Item ${item.itemId}`;
        drawBitmapTile(ctx, bmp, name, tx + 3, ty + 3, 24, 5);

        ctx.textAlign = "left";
        ctx.fillStyle = "#E4E4E7";
        ctx.font = `500 10.5px ${FONT_SANS}`;
        drawTruncatedText(ctx, name, tx + 32, ty + 10.5, sitTileW - 38);

        ctx.fillStyle = wrColorHex(item.winrate);
        ctx.font = `600 10px ${FONT_SANS}`;
        const wStr = formatPct(item.winrate);
        ctx.fillText(wStr, tx + 32, ty + 22);
        const wWidth = ctx.measureText(wStr).width;
        ctx.fillStyle = "#71717A";
        ctx.font = `500 10px ${FONT_SANS}`;
        ctx.fillText(` · ${formatPct(item.pickrate)}`, tx + 32 + wWidth, ty + 22);
    });

    const blob = await encodeCanvasPngBlob(canvas);
    return { canvas, ctx, blob };
}

export async function copyBuildCardPng(
    input: BuildCardRenderInput,
    isDesktop: boolean,
): Promise<boolean> {
    try {
        const { canvas, ctx, blob } = await renderBuildCardCanvas(input);
        return await copyRenderedCanvasPng(
            canvas,
            ctx,
            blob,
            isDesktop,
            `Discord-ready ${input.champName} build card copied to clipboard.`,
        );
    } catch (err) {
        console.error("Failed to copy build card PNG:", err);
        return false;
    }
}

export async function saveBuildCardPng(
    input: BuildCardRenderInput,
    isDesktop: boolean,
): Promise<void> {
    const { blob } = await renderBuildCardCanvas(input);
    const patchTag = formatPatch(input.patch).replace(/[^0-9.]/g, "");
    const safeChamp = input.champAlias.toLowerCase().replace(/[^a-z0-9]/g, "");
    const defaultFilename = `shakedown-${safeChamp || "build"}-${patchTag || "lol"}.png`;
    await saveRenderedCanvasPng(
        blob,
        defaultFilename,
        isDesktop,
        `${input.champName} build card`,
    );
}
