import { copyPngToClipboard, savePngFile } from "../api/lcu-api";
import { createErrorToast, createSuccessToast } from "./toast";

const urlBitmapCache = new Map<string, Promise<ImageBitmap | null>>();

export function loadRemoteBitmap(url: string): Promise<ImageBitmap | null> {
    if (!url) return Promise.resolve(null);
    const cached = urlBitmapCache.get(url);
    if (cached) return cached;

    const promise = (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        try {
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

    urlBitmapCache.set(url, promise);
    return promise;
}

export function drawRoundedRectPath(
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

export function fillStrokeRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string,
    stroke?: string,
    lineWidth = 1,
) {
    drawRoundedRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
    }
}

export function drawBitmapTile(
    ctx: CanvasRenderingContext2D,
    bitmap: ImageBitmap | null,
    fallbackLabel: string,
    x: number,
    y: number,
    size: number,
    radius: number,
    options?: {
        borderColor?: string;
        borderWidth?: number;
        cropInset?: number;
        alpha?: number;
        bgColor?: string;
    },
) {
    const borderColor = options?.borderColor ?? "rgba(255, 255, 255, 0.1)";
    const borderWidth = options?.borderWidth ?? 1;
    const cropInset = options?.cropInset ?? 0.04;
    const alpha = options?.alpha ?? 1;
    const bgColor = options?.bgColor ?? "#090A0E";

    ctx.save();
    drawRoundedRectPath(ctx, x, y, size, size, radius);
    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.clip();

    if (bitmap) {
        ctx.globalAlpha = alpha;
        const insetW = bitmap.width * cropInset;
        const insetH = bitmap.height * cropInset;
        ctx.drawImage(
            bitmap,
            insetW,
            insetH,
            bitmap.width - insetW * 2,
            bitmap.height - insetH * 2,
            x,
            y,
            size,
            size,
        );
        ctx.globalAlpha = 1;
    } else {
        const initials =
            fallbackLabel
                .replace(/[^a-zA-Z0-9 ]/g, "")
                .split(" ")
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part[0]?.toUpperCase() ?? "")
                .join("") || "?";

        ctx.fillStyle = "#171A23";
        ctx.fillRect(x, y, size, size);
        ctx.fillStyle = "#A1A1AA";
        ctx.font = `600 ${Math.max(10, Math.round(size * 0.36))}px Inter, "Segoe UI", system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(initials, x + size / 2, y + size / 2 + 0.5);
    }
    ctx.restore();

    if (borderWidth > 0) {
        ctx.save();
        drawRoundedRectPath(ctx, x, y, size, size, radius);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = borderWidth;
        ctx.stroke();
        ctx.restore();
    }
}

export function drawTruncatedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
) {
    if (maxWidth <= 4) return;
    if (ctx.measureText(text).width <= maxWidth) {
        ctx.fillText(text, x, y);
        return;
    }
    const ellipsis = "…";
    let end = text.length;
    while (end > 0 && ctx.measureText(text.slice(0, end) + ellipsis).width > maxWidth) {
        end -= 1;
    }
    ctx.fillText(text.slice(0, Math.max(0, end)) + ellipsis, x, y);
}

export function uint8ToBase64(bytes: Uint8Array | Uint8ClampedArray) {
    const chunkSize = 0x4000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
        chunks.push(
            String.fromCharCode(...bytes.subarray(i, i + chunkSize)),
        );
    }
    return btoa(chunks.join(""));
}

export async function encodeCanvasPngBlob(canvas: HTMLCanvasElement) {
    const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) {
        throw new Error("Failed to encode card as PNG");
    }
    return blob;
}

export async function copyRenderedCanvasPng(
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    blob: Blob,
    isDesktop: boolean,
    successDetail: string,
): Promise<boolean> {
    try {
        if (isDesktop) {
            const pngBytes = new Uint8Array(await blob.arrayBuffer());
            const imageData = ctx.getImageData(
                0,
                0,
                canvas.width,
                canvas.height,
            );
            await copyPngToClipboard(
                uint8ToBase64(pngBytes),
                uint8ToBase64(imageData.data),
                canvas.width,
                canvas.height,
            );
            createSuccessToast("PNG Copied", successDetail);
            return true;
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
        createSuccessToast("PNG Copied", successDetail);
        return true;
    } catch (err) {
        console.error("Failed to copy PNG:", err);
        createErrorToast(
            "Copy PNG Failed",
            err instanceof Error
                ? err.message
                : "Could not copy PNG image to clipboard.",
        );
        return false;
    }
}

export async function saveRenderedCanvasPng(
    blob: Blob,
    defaultFilename: string,
    isDesktop: boolean,
    label: string,
): Promise<void> {
    try {
        if (isDesktop) {
            const pngBytes = new Uint8Array(await blob.arrayBuffer());
            const savedPath = await savePngFile(
                uint8ToBase64(pngBytes),
                defaultFilename,
            );
            if (savedPath) {
                createSuccessToast(
                    "PNG Saved",
                    `Saved ${label} to ${savedPath}.`,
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
        console.error("Failed to save PNG:", err);
        createErrorToast(
            "Save PNG Failed",
            err instanceof Error ? err.message : "Could not save PNG file.",
        );
    }
}
