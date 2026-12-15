import type { LiveGameSnapshot } from "../api/live-api";
import type { AppGameMode, LcuModeMeta, ManualGameMode } from "../types/Aram";

export type LiveModeInput = Pick<
    LiveGameSnapshot,
    "phase" | "gameMode" | "mapNumber" | "detectedMode"
>;

export type ModeResolutionInputs = {
    lcuModeMeta?: LcuModeMeta | null;
    liveSnapshot?: LiveModeInput | null;
    manualMode: ManualGameMode;
};

export type ResolvedGameModeState = {
    detectedMode: AppGameMode | null;
    effectiveMode: AppGameMode;
    source: "lcu" | "live" | "manual";
    isLocked: boolean;
    queueId: number | null;
    rawGameMode: string | null;
    mapId: number | null;
    isCustomGame: boolean;
};

function isValidAppGameMode(value: unknown): value is AppGameMode {
    return value === "sr" || value === "aram" || value === "unsupported";
}

/**
 * Resolves the automatically detected game mode using strict authority priority:
 * 1. LCU gameflow `modeMeta.resolvedMode` (authoritative; e.g. queueId 2400 Mayhem beats Live "ARAM")
 * 2. Live Client API `detectedMode` (only when LCU has no resolved mode and phase !== "not_in_game")
 * 3. `null` when idle / outside an active match
 */
export function resolveDetectedGameMode(params: {
    lcuModeMeta?: LcuModeMeta | null;
    liveSnapshot?: LiveModeInput | null;
}): AppGameMode | null {
    const lcuResolved = params.lcuModeMeta?.resolvedMode;
    if (isValidAppGameMode(lcuResolved)) {
        return lcuResolved;
    }

    const snap = params.liveSnapshot;
    if (snap && snap.phase !== "not_in_game" && isValidAppGameMode(snap.detectedMode)) {
        return snap.detectedMode;
    }

    return null;
}

/**
 * Resolves the active app mode state across LCU, Live Client API, and manual toggle fallback.
 */
export function resolveGameModeState(
    inputs: ModeResolutionInputs,
): ResolvedGameModeState {
    const lcuResolved = inputs.lcuModeMeta?.resolvedMode;
    if (isValidAppGameMode(lcuResolved)) {
        return {
            detectedMode: lcuResolved,
            effectiveMode: lcuResolved,
            source: "lcu",
            isLocked: true,
            queueId: inputs.lcuModeMeta?.queueId ?? null,
            rawGameMode: inputs.lcuModeMeta?.rawGameMode ?? null,
            mapId: inputs.lcuModeMeta?.mapId ?? null,
            isCustomGame: Boolean(inputs.lcuModeMeta?.isCustomGame),
        };
    }

    const snap = inputs.liveSnapshot;
    if (snap && snap.phase !== "not_in_game" && isValidAppGameMode(snap.detectedMode)) {
        return {
            detectedMode: snap.detectedMode,
            effectiveMode: snap.detectedMode,
            source: "live",
            isLocked: true,
            queueId: inputs.lcuModeMeta?.queueId ?? null,
            rawGameMode:
                snap.gameMode ?? inputs.lcuModeMeta?.rawGameMode ?? null,
            mapId: snap.mapNumber ?? inputs.lcuModeMeta?.mapId ?? null,
            isCustomGame: Boolean(inputs.lcuModeMeta?.isCustomGame),
        };
    }

    return {
        detectedMode: null,
        effectiveMode: inputs.manualMode,
        source: "manual",
        isLocked: false,
        queueId: inputs.lcuModeMeta?.queueId ?? null,
        rawGameMode: inputs.lcuModeMeta?.rawGameMode ?? null,
        mapId: inputs.lcuModeMeta?.mapId ?? null,
        isCustomGame: Boolean(inputs.lcuModeMeta?.isCustomGame),
    };
}

/**
 * Formats a concise human-readable label for unsupported queues/modes.
 */
export function formatUnsupportedModeLabel(details: {
    rawGameMode?: string | null;
    queueId?: number | null;
}): string | undefined {
    const parts: string[] = [];
    const raw = details.rawGameMode?.trim();
    if (raw) {
        const pretty: Record<string, string> = {
            KIWI: "ARAM: Mayhem",
            CHERRY: "Arena",
            SWIFTPLAY: "Swiftplay",
            URF: "URF",
            ARURF: "ARURF",
            BRAWL: "Brawl",
            TFT: "Teamfight Tactics",
            ULTBOOK: "Ultimate Spellbook",
            ONEFORALL: "One For All",
        };
        parts.push(pretty[raw.toUpperCase()] ?? raw);
    }
    if (
        details.queueId !== null &&
        details.queueId !== undefined &&
        details.queueId > 0
    ) {
        if (details.queueId === 2400 && !raw) {
            parts.push("ARAM: Mayhem");
        }
        parts.push(`Queue ${details.queueId}`);
    }
    return parts.length > 0 ? parts.join(" · ") : undefined;
}
