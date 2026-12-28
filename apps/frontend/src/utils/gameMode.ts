import type { LiveGameSnapshot } from "../api/live-api";
import type { AppGameMode, LcuModeMeta, ManualGameMode } from "../types/Aram";

export type LiveModeInput = Pick<
    LiveGameSnapshot,
    "phase" | "gameMode" | "mapNumber" | "detectedMode"
>;

export function areLcuModeMetasEqual(
    prev: LcuModeMeta | null | undefined,
    next: LcuModeMeta | null | undefined,
): boolean {
    if (prev === next) return true;
    if (!prev || !next) return false;
    return (
        prev.queueId === next.queueId &&
        prev.rawGameMode === next.rawGameMode &&
        prev.mapId === next.mapId &&
        prev.isCustomGame === next.isCustomGame &&
        (prev.pickType ?? null) === (next.pickType ?? null) &&
        prev.resolvedMode === next.resolvedMode
    );
}

export function areLiveModeInputsEqual(
    prev: LiveModeInput | null | undefined,
    next: LiveModeInput | null | undefined,
): boolean {
    if (prev === next) return true;
    if (!prev || !next) return false;
    return (
        prev.phase === next.phase &&
        (prev.gameMode ?? null) === (next.gameMode ?? null) &&
        (prev.mapNumber ?? null) === (next.mapNumber ?? null) &&
        (prev.detectedMode ?? null) === (next.detectedMode ?? null)
    );
}

export function areResolvedGameModeStatesEqual(
    prev: ResolvedGameModeState,
    next: ResolvedGameModeState,
): boolean {
    return (
        prev.detectedMode === next.detectedMode &&
        prev.effectiveMode === next.effectiveMode &&
        prev.source === next.source &&
        prev.isLocked === next.isLocked &&
        prev.queueId === next.queueId &&
        prev.rawGameMode === next.rawGameMode &&
        prev.mapId === next.mapId &&
        prev.isCustomGame === next.isCustomGame &&
        prev.pickType === next.pickType
    );
}

export type ModeResolutionInputs = {
    lcuModeMeta?: LcuModeMeta | null;
    liveSnapshot?: LiveModeInput | null;
    manualMode: ManualGameMode;
    integrationDisabled?: boolean;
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
    pickType: string | null;
};

const ARAM_MANUAL_PICK_TYPES = new Set([
    "BLIND_PICK",
    "DRAFT_MODE",
    "TOURNAMENT_DRAFT",
]);

export function isSrAllRandomModeResolved(params: {
    effectiveMode: AppGameMode;
    pickType: string | null;
    isCustomGame: boolean;
    champSelectBenchEnabled: boolean;
}): boolean {
    if (params.effectiveMode !== "sr") return false;
    return (
        params.pickType === "ALL_RANDOM" ||
        (params.isCustomGame && params.champSelectBenchEnabled)
    );
}

/**
 * Returns true when an active LCU/live Custom ARAM session uses a manual pick format
 * (`BLIND_PICK`, `DRAFT_MODE`, `TOURNAMENT_DRAFT`). Always returns false when idle/manual.
 */
export function isAramManualPickModeResolved(params: {
    effectiveMode: AppGameMode;
    detectedMode: AppGameMode | null;
    pickType: string | null;
}): boolean {
    if (params.effectiveMode !== "aram" || params.detectedMode !== "aram") {
        return false;
    }
    return Boolean(
        params.pickType && ARAM_MANUAL_PICK_TYPES.has(params.pickType),
    );
}

export const ARENA_QUEUE_IDS = new Set([1700, 1710, 1750]);

const EXPLICIT_UNSUPPORTED_QUEUE_IDS = new Set([
    480, 490, 900, 1020, 1300, 1400, 1900, 2300, 2400,
]);

function isExplicitUnsupportedQueueId(qid: number): boolean {
    if (EXPLICIT_UNSUPPORTED_QUEUE_IDS.has(qid)) return true;
    if (qid >= 830 && qid <= 899) return true;
    if (qid >= 1090 && qid <= 1220) return true;
    return false;
}

/**
 * Classifies Arena queue IDs (`1700`, `1710`, `1750`) and future `CHERRY` queues
 * (e.g. `1760`) safely as `"arena"` while keeping explicitly blocked non-Arena queues rejected.
 */
export function isArenaQueueOrMode(params: {
    queueId?: number | null;
    rawGameMode?: string | null;
}): boolean {
    const qid =
        params.queueId !== null &&
        params.queueId !== undefined &&
        params.queueId > 0
            ? params.queueId
            : null;
    if (qid !== null && isExplicitUnsupportedQueueId(qid)) {
        return false;
    }
    if (qid !== null && ARENA_QUEUE_IDS.has(qid)) {
        return true;
    }
    const norm = params.rawGameMode?.trim().toUpperCase();
    return norm === "CHERRY";
}

function isValidAppGameMode(value: unknown): value is AppGameMode {
    return (
        value === "sr" ||
        value === "aram" ||
        value === "arena" ||
        value === "unsupported"
    );
}

/**
 * Resolves the automatically detected game mode using strict authority priority:
 * 1. LCU gameflow `modeMeta.resolvedMode` (authoritative; e.g. queueId 2400 Mayhem beats Live "ARAM")
 *    — plus Arena allowlist parity for `1700`/`1710`/`1750` and `CHERRY` queues.
 * 2. Live Client API `detectedMode` (only when LCU has no resolved mode and phase !== "not_in_game")
 * 3. `null` when idle / outside an active match
 */
export function resolveDetectedGameMode(params: {
    lcuModeMeta?: LcuModeMeta | null;
    liveSnapshot?: LiveModeInput | null;
}): AppGameMode | null {
    const lcuMeta = params.lcuModeMeta;
    const lcuResolved = lcuMeta?.resolvedMode;
    if (isValidAppGameMode(lcuResolved)) {
        if (
            lcuResolved === "unsupported" &&
            isArenaQueueOrMode({
                queueId: lcuMeta?.queueId,
                rawGameMode: lcuMeta?.rawGameMode,
            })
        ) {
            return "arena";
        }
        return lcuResolved;
    }

    if (
        lcuMeta &&
        isArenaQueueOrMode({
            queueId: lcuMeta.queueId,
            rawGameMode: lcuMeta.rawGameMode,
        })
    ) {
        return "arena";
    }

    const snap = params.liveSnapshot;
    if (snap && snap.phase !== "not_in_game") {
        if (isValidAppGameMode(snap.detectedMode)) {
            if (
                snap.detectedMode === "unsupported" &&
                isArenaQueueOrMode({ rawGameMode: snap.gameMode })
            ) {
                return "arena";
            }
            return snap.detectedMode;
        }
        if (isArenaQueueOrMode({ rawGameMode: snap.gameMode })) {
            return "arena";
        }
    }

    return null;
}

/**
 * Resolves the active app mode state across LCU, Live Client API, and manual toggle fallback.
 */
export function resolveGameModeState(
    inputs: ModeResolutionInputs,
): ResolvedGameModeState {
    if (inputs.integrationDisabled) {
        return {
            detectedMode: null,
            effectiveMode: inputs.manualMode,
            source: "manual",
            isLocked: false,
            queueId: null,
            rawGameMode: null,
            mapId: null,
            isCustomGame: false,
            pickType: null,
        };
    }

    const pickType = inputs.lcuModeMeta?.pickType?.trim() || null;

    const lcuMeta = inputs.lcuModeMeta;
    const lcuResolved = lcuMeta?.resolvedMode;
    if (isValidAppGameMode(lcuResolved)) {
        const effective: AppGameMode =
            lcuResolved === "unsupported" &&
            isArenaQueueOrMode({
                queueId: lcuMeta?.queueId,
                rawGameMode: lcuMeta?.rawGameMode,
            })
                ? "arena"
                : lcuResolved;
        return {
            detectedMode: effective,
            effectiveMode: effective,
            source: "lcu",
            isLocked: true,
            queueId: lcuMeta?.queueId ?? null,
            rawGameMode: lcuMeta?.rawGameMode ?? null,
            mapId: lcuMeta?.mapId ?? null,
            isCustomGame: Boolean(lcuMeta?.isCustomGame),
            pickType,
        };
    }

    if (
        lcuMeta &&
        isArenaQueueOrMode({
            queueId: lcuMeta.queueId,
            rawGameMode: lcuMeta.rawGameMode,
        })
    ) {
        return {
            detectedMode: "arena",
            effectiveMode: "arena",
            source: "lcu",
            isLocked: true,
            queueId: lcuMeta.queueId ?? null,
            rawGameMode: lcuMeta.rawGameMode ?? null,
            mapId: lcuMeta.mapId ?? null,
            isCustomGame: Boolean(lcuMeta.isCustomGame),
            pickType,
        };
    }

    const snap = inputs.liveSnapshot;
    if (snap && snap.phase !== "not_in_game") {
        const liveResolved: AppGameMode | null = isValidAppGameMode(
            snap.detectedMode,
        )
            ? snap.detectedMode === "unsupported" &&
              isArenaQueueOrMode({ rawGameMode: snap.gameMode })
                ? "arena"
                : snap.detectedMode
            : isArenaQueueOrMode({ rawGameMode: snap.gameMode })
              ? "arena"
              : null;

        if (liveResolved) {
            return {
                detectedMode: liveResolved,
                effectiveMode: liveResolved,
                source: "live",
                isLocked: true,
                queueId: lcuMeta?.queueId ?? null,
                rawGameMode: snap.gameMode ?? lcuMeta?.rawGameMode ?? null,
                mapId: snap.mapNumber ?? lcuMeta?.mapId ?? null,
                isCustomGame: Boolean(lcuMeta?.isCustomGame),
                pickType,
            };
        }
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
        pickType,
    };
}

const PRETTY_UNSUPPORTED_MODES: Record<string, string> = {
    KIWI: "ARAM: Mayhem",
    SWIFTPLAY: "Swiftplay",
    URF: "URF",
    ARURF: "ARURF",
    BRAWL: "Brawl",
    TFT: "Teamfight Tactics",
    ULTBOOK: "Ultimate Spellbook",
    ONEFORALL: "One For All",
};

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
        parts.push(PRETTY_UNSUPPORTED_MODES[raw.toUpperCase()] ?? raw);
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

/**
 * Formats an unsupported mode debug badge showing both `rawGameMode`, `queueId`, and `mapId`
 * so Riot queue/mode changes remain immediately diagnosable.
 */
export function formatUnsupportedDebugBadge(details: {
    rawGameMode?: string | null;
    queueId?: number | null;
    mapId?: number | null;
}): string | undefined {
    const parts: string[] = [];
    const raw = details.rawGameMode?.trim();
    const upperRaw = raw?.toUpperCase();

    if (upperRaw) {
        const pretty = PRETTY_UNSUPPORTED_MODES[upperRaw];
        if (pretty && pretty.toUpperCase() !== upperRaw) {
            parts.push(`${pretty} (${upperRaw})`);
        } else {
            parts.push(raw!);
        }
    } else if (details.queueId === 2400) {
        parts.push("ARAM: Mayhem");
    }

    if (
        details.queueId !== null &&
        details.queueId !== undefined &&
        details.queueId !== 0
    ) {
        parts.push(`Queue ${details.queueId}`);
    }

    if (
        details.mapId !== null &&
        details.mapId !== undefined &&
        details.mapId > 0
    ) {
        parts.push(`Map ${details.mapId}`);
    }

    return parts.length > 0 ? parts.join(" · ") : undefined;
}
