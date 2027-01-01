import {
    For,
    type JSXElement,
    Show,
    createEffect,
    createMemo,
    createSignal,
    on,
    onCleanup,
} from "solid-js";
import type {
    RunePageEntry,
    StaticGameData,
    StaticStatShard,
    SummonerPairEntry,
} from "@shakedown/core/src/builds/types";
import type { LiveRunes } from "../../../api/live-api";
import {
    ClientState,
    useLolClient,
} from "../../../contexts/LolClientContext";
import { useUser } from "../../../contexts/UserContext";
import { isTauri } from "@tauri-apps/api/core";
import { tooltip } from "../../../directives/tooltip";
import {
    type BuildSelectionTarget,
    buildSyntheticEquippedRunePage,
    findMatchingRunePageIndex,
    findMatchingSummonerIndex,
} from "../../../utils/liveBuildMatch";
import {
    buildRuneImportPayload,
    getRuneImportErrorMessage,
    importRunePageToClient,
    resolveKeystoneName,
} from "../../../utils/runeImport";
import { cn } from "../../../utils/style";
import { createErrorToast } from "../../../utils/toast";
import {
    RuneRichTooltipContent,
    SummonerSpellRichTooltipContent,
    resolveSummonerSpellTooltipMeta,
} from "../../common/RichGameTooltips";
// eslint-disable-next-line
tooltip;

const SHARD_ROWS: readonly (readonly [number, number, number])[] = [
    [5008, 5005, 5007],
    [5008, 5010, 5001],
    [5011, 5013, 5001],
];

const FALLBACK_SHARDS: Record<number, StaticStatShard> = {
    5001: {
        id: 5001,
        name: "Health Scaling",
        icon: "perk-images/StatMods/StatModsHealthPlusIcon.png",
        description: "+10-180 Health (based on level)",
    },
    5005: {
        id: 5005,
        name: "Attack Speed",
        icon: "perk-images/StatMods/StatModsAttackSpeedIcon.png",
        description: "+10% Attack Speed",
    },
    5007: {
        id: 5007,
        name: "Ability Haste",
        icon: "perk-images/StatMods/StatModsCDRScalingIcon.png",
        description: "+8 Ability Haste",
    },
    5008: {
        id: 5008,
        name: "Adaptive Force",
        icon: "perk-images/StatMods/StatModsAdaptiveForceIcon.png",
        description: "+9 Adaptive Force",
    },
    5010: {
        id: 5010,
        name: "Move Speed",
        icon: "perk-images/StatMods/StatModsMovementSpeedIcon.png",
        description: "+2.5% Move Speed",
    },
    5011: {
        id: 5011,
        name: "Health",
        icon: "perk-images/StatMods/StatModsHealthScalingIcon.png",
        description: "+65 Health",
    },
    5013: {
        id: 5013,
        name: "Tenacity and Slow Resist",
        icon: "perk-images/StatMods/StatModsTenacityIcon.png",
        description: "+15% Tenacity and Slow Resist",
    },
};

function formatCompactGames(games: number) {
    if (games >= 1000) {
        return `${(games / 1000).toFixed(1)}k`;
    }
    return String(Math.max(0, Math.round(games)));
}

function formatPct(value: number) {
    return `${(value * 100).toFixed(1)}%`;
}

function getWinrateClass(winrate: number) {
    if (winrate >= 0.53) return "text-emerald-400";
    if (winrate >= 0.51) return "text-blue-400";
    if (winrate < 0.48) return "text-rose-400";
    return "text-zinc-200";
}

function DdragonAssetIcon(props: {
    src: string;
    alt: string;
    tooltipText?: string;
    richContent?: () => JSXElement;
    sizeClass: string;
    class?: string;
    imgClass?: string;
    fallbackLabel: string;
}) {
    const [failed, setFailed] = createSignal(false);

    createEffect(
        on(
            () => props.src,
            () => {
                setFailed(false);
            },
        ),
    );

    return (
        <div
            data-tooltip-delay="100"
            class={cn(
                "relative overflow-hidden flex items-center justify-center shrink-0",
                props.sizeClass,
                props.class,
            )}
            // @ts-ignore
            use:tooltip={{
                variant: props.richContent ? "rich" : "default",
                placement: "top",
                content: () =>
                    props.richContent ? (
                        props.richContent()
                    ) : (
                        <span class="text-xs font-medium text-zinc-100">
                            {props.tooltipText}
                        </span>
                    ),
            }}
        >
            <Show
                when={!failed() && props.src}
                fallback={
                    <span class="text-[10px] font-semibold uppercase text-zinc-300 leading-none select-none">
                        {props.fallbackLabel}
                    </span>
                }
            >
                <img
                    src={props.src}
                    alt={props.alt}
                    loading="lazy"
                    onError={() => setFailed(true)}
                    class={cn("w-full h-full object-cover", props.imgClass)}
                />
            </Show>
        </div>
    );
}

function findRuneMeta(
    staticGameData: StaticGameData | undefined,
    runeId: number | undefined,
) {
    if (runeId === undefined || !staticGameData?.runeTrees) return undefined;
    for (const tree of Object.values(staticGameData.runeTrees)) {
        for (const slot of tree.slots) {
            const match = slot.find((r) => r.id === runeId);
            if (match) return match;
        }
    }
    return undefined;
}

type ImportStatus = "idle" | "importing" | "success" | "error";

type Props = {
    expanded: boolean;
    onExpandedChange: (expanded: boolean) => void;
    championName?: string;
    runePages: readonly RunePageEntry[];
    summoners: readonly SummonerPairEntry[];
    selectedPage: BuildSelectionTarget;
    onSelectPage: (selection: BuildSelectionTarget) => void;
    selectedSummoner: BuildSelectionTarget;
    onSelectSummoner: (selection: BuildSelectionTarget) => void;
    equippedRunes?: LiveRunes | null;
    equippedSummonerSpellIds?: readonly number[] | null;
    staticGameData: StaticGameData | undefined;
    used30DayData?: boolean;
    isInGame?: boolean;
};

export function RunesAndSummonersSection(props: Props) {
    const isDesktopRuntime = isTauri();
    const { config } = useUser();
    const { clientState, hasCurrentSummoner, currentSummoner } = useLolClient();
    const [importStatus, setImportStatus] = createSignal<ImportStatus>("idle");
    let importResetTimer: ReturnType<typeof setTimeout> | undefined;
    let importRequestSeq = 0;

    const clearImportTimer = () => {
        if (importResetTimer !== undefined) {
            clearTimeout(importResetTimer);
            importResetTimer = undefined;
        }
    };

    onCleanup(() => {
        clearImportTimer();
        importRequestSeq += 1;
    });

    const scheduleImportReset = () => {
        clearImportTimer();
        importResetTimer = setTimeout(() => {
            setImportStatus("idle");
            importResetTimer = undefined;
        }, 1500);
    };

    const visiblePages = createMemo(() => props.runePages.slice(0, 4));
    const visibleSummoners = createMemo(() => props.summoners.slice(0, 3));

    const syntheticEquippedPage = createMemo(() =>
        props.isInGame && props.equippedRunes
            ? buildSyntheticEquippedRunePage(
                  props.equippedRunes,
                  props.staticGameData,
              )
            : null,
    );

    const matchedRunePageIdx = createMemo(() =>
        props.isInGame && props.equippedRunes
            ? findMatchingRunePageIndex(
                  props.equippedRunes,
                  visiblePages(),
                  props.staticGameData,
              )
            : -1,
    );

    const liveEquippedSpellIds = createMemo(() =>
        props.isInGame && props.equippedSummonerSpellIds?.length
            ? props.equippedSummonerSpellIds.map(String)
            : [],
    );

    const matchedSummonerIdx = createMemo(() =>
        props.isInGame && props.equippedSummonerSpellIds?.length
            ? findMatchingSummonerIndex(
                  props.equippedSummonerSpellIds,
                  visibleSummoners(),
              )
            : -1,
    );

    const hasLiveEquippedRunes = () => syntheticEquippedPage() !== null;
    const hasLiveEquippedSpells = () => liveEquippedSpellIds().length > 0;
    const hasAnyEquippedLive = () =>
        Boolean(
            props.isInGame &&
                (hasLiveEquippedRunes() || hasLiveEquippedSpells()),
        );
    const isOffMetaRunes = () =>
        hasLiveEquippedRunes() && matchedRunePageIdx() === -1;
    const isOffMetaSpells = () =>
        hasLiveEquippedSpells() && matchedSummonerIdx() === -1;

    const summonerGridClass = () => {
        const count =
            visibleSummoners().length + (isOffMetaSpells() ? 1 : 0);
        if (count <= 1) return "grid-cols-1";
        if (count === 2) return "grid-cols-1 sm:grid-cols-2";
        if (count === 3) return "grid-cols-1 sm:grid-cols-3";
        return "grid-cols-1 sm:grid-cols-2";
    };

    const selectedPage = () => {
        if (props.selectedPage === "equipped") {
            return syntheticEquippedPage() ?? visiblePages()[0];
        }
        return (
            visiblePages()[props.selectedPage] ??
            visiblePages()[0] ??
            syntheticEquippedPage() ??
            undefined
        );
    };

    const isSelectedPageSyntheticEquipped = () => {
        const synth = syntheticEquippedPage();
        if (!synth) return false;
        if (props.selectedPage === "equipped") return true;
        return visiblePages().length === 0 && selectedPage() === synth;
    };

    const importPayload = createMemo(() => {
        const page = selectedPage();
        if (!page) return null;
        const keystoneName = resolveKeystoneName(page, props.staticGameData);
        return buildRuneImportPayload(
            page,
            props.championName ?? "",
            keystoneName,
        );
    });

    createEffect(
        on(
            () => {
                const p = selectedPage();
                return p
                    ? `${props.championName ?? ""}:${p.primaryStyleId}:${p.subStyleId}:${p.primaryPerks.join(",")}:${p.secondaryPerks.join(",")}:${p.statShards.join(",")}`
                    : "none";
            },
            () => {
                if (
                    importStatus() === "success" ||
                    importStatus() === "error"
                ) {
                    clearImportTimer();
                    setImportStatus("idle");
                }
            },
            { defer: true },
        ),
    );

    const isClientConnected = () =>
        clientState() === ClientState.MainMenu ||
        clientState() === ClientState.InChampSelect;

    const importButtonState = () => {
        if (importStatus() === "importing") {
            return { disabled: true, tooltip: "Importing rune page…" };
        }
        if (config.disableLeagueClientIntegration) {
            return {
                disabled: true,
                tooltip: "League Client integration is disabled",
            };
        }
        if (!isClientConnected()) {
            return {
                disabled: true,
                tooltip: "Open the League Client to import runes",
            };
        }
        if (isSelectedPageSyntheticEquipped()) {
            return {
                disabled: true,
                tooltip: "Already equipped in this match",
            };
        }
        const payload = importPayload();
        if (!payload) {
            return {
                disabled: true,
                tooltip: "Rune page data is incomplete",
            };
        }
        return {
            disabled: false,
            tooltip: `Import "${payload.name}" to League Client`,
        };
    };

    const importButtonLabel = () => {
        if (importStatus() === "importing") return "Importing…";
        if (importStatus() === "success") return "Imported";
        return "Import Runes";
    };

    const importButtonClass = () => {
        if (importStatus() === "success") {
            return "bg-emerald-500/12 border-emerald-400/35 text-emerald-300";
        }
        if (importStatus() === "error") {
            return "bg-rose-500/12 border-rose-400/35 text-rose-300";
        }
        if (importStatus() === "importing") {
            return "bg-white/[0.03] border-white/[0.08] text-zinc-400 cursor-not-allowed";
        }
        if (importButtonState().disabled) {
            return "bg-white/[0.03] border-white/[0.08] text-zinc-500 cursor-not-allowed";
        }
        return "bg-blue-500/10 border-blue-400/30 text-blue-300 hover:bg-blue-500/20 hover:border-blue-400/45 hover:text-blue-200";
    };

    const handleImportRunePage = async (e: MouseEvent) => {
        e.stopPropagation();
        if (importButtonState().disabled) return;
        const payload = importPayload();
        if (!payload) return;

        clearImportTimer();
        setImportStatus("importing");
        const seq = ++importRequestSeq;
        const accountKey =
            hasCurrentSummoner() && currentSummoner.puuid.trim()
                ? currentSummoner.puuid
                : undefined;

        try {
            await importRunePageToClient(payload, accountKey);
            if (seq !== importRequestSeq) return;
            setImportStatus("success");
            scheduleImportReset();
        } catch (err) {
            if (seq !== importRequestSeq) return;
            setImportStatus("error");
            createErrorToast(
                "Rune Import Failed",
                getRuneImportErrorMessage(err),
            );
            scheduleImportReset();
        }
    };

    const selectedSummoner = () => {
        if (props.selectedSummoner === "equipped") {
            return undefined;
        }
        return visibleSummoners()[props.selectedSummoner] ?? visibleSummoners()[0];
    };

    const collapsedRunePage = () =>
        hasLiveEquippedRunes()
            ? {
                  page: syntheticEquippedPage()!,
                  matched:
                      matchedRunePageIdx() >= 0
                          ? visiblePages()[matchedRunePageIdx()]
                          : undefined,
                  isLive: true,
              }
            : selectedPage()
              ? {
                    page: selectedPage()!,
                    matched: selectedPage()!,
                    isLive: false,
                }
              : undefined;

    const ddragonVersion = () => props.staticGameData?.ddragonVersion ?? "";

    const spellMetaById = (spellId: string) =>
        props.staticGameData?.summonerSpells?.[spellId];

    const renderSummonerSpellRichTooltip = (spellId: string) => {
        const resolved = resolveSummonerSpellTooltipMeta(
            spellId,
            spellMetaById(spellId),
        );
        return (
            <SummonerSpellRichTooltipContent
                name={resolved.name}
                icon={resolved.icon}
                ddragonVersion={ddragonVersion()}
                cooldownBurn={resolved.cooldownBurn}
                description={resolved.description}
            />
        );
    };

    const resolveShardMeta = (shardId: number) =>
        props.staticGameData?.statShards?.[String(shardId)] ??
        FALLBACK_SHARDS[shardId];

    const renderRuneRichTooltip = (
        runeId: number | undefined,
        fallbackName: string,
        fallbackIcon = "",
        fallbackTreeName?: string,
        fallbackDesc?: string,
        fallbackLabel?: string,
    ) => {
        const meta =
            runeId !== undefined
                ? props.staticGameData?.runeMeta?.[String(runeId)]
                : undefined;
        return (
            <RuneRichTooltipContent
                icon={meta?.icon ?? fallbackIcon}
                name={meta?.name ?? fallbackName}
                treeName={meta?.treeName ?? fallbackTreeName}
                description={meta?.description ?? fallbackDesc}
                fallbackLabel={fallbackLabel}
            />
        );
    };

    const hasContent = () =>
        visiblePages().length > 0 ||
        visibleSummoners().length > 0 ||
        hasAnyEquippedLive();

    const collapsedKeystone = () =>
        findRuneMeta(
            props.staticGameData,
            collapsedRunePage()?.page.primaryPerks[0],
        );
    const collapsedSubTree = () => {
        const subId = collapsedRunePage()?.page.subStyleId;
        return subId !== undefined
            ? props.staticGameData?.runeTrees?.[String(subId)]
            : undefined;
    };

    const collapsedSpellsInfo = () => {
        if (hasLiveEquippedSpells()) {
            const matched =
                matchedSummonerIdx() >= 0
                    ? visibleSummoners()[matchedSummonerIdx()]
                    : undefined;
            return {
                spellIds: liveEquippedSpellIds(),
                matched,
                isLive: true,
            };
        }
        const sum = selectedSummoner();
        return sum
            ? {
                  spellIds: sum.spellIds,
                  matched: sum,
                  isLive: false,
              }
            : undefined;
    };

    return (
        <Show when={hasContent()}>
            <div class="rounded-xl bg-[#101218] border border-white/[0.06] min-w-0">
                <Show
                    when={props.expanded}
                    fallback={
                        /* Collapsed In-Game Summary Chip (compact single-row) */
                        <div class="w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 flex-wrap xl:flex-nowrap min-w-0">
                            <div class="flex items-center gap-2.5 flex-wrap xl:flex-nowrap min-w-0">
                                <div class="flex items-center gap-1.5 shrink-0">
                                    <span class="text-xs font-medium text-zinc-400 whitespace-nowrap">
                                        Runes &amp; Spells
                                    </span>
                                    <Show when={props.isInGame}>
                                        <Show
                                            when={hasAnyEquippedLive()}
                                            fallback={
                                                <span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#171A23] border border-white/[0.06] text-zinc-400 leading-none">
                                                    Recommended
                                                </span>
                                            }
                                        >
                                            <span class="px-1.5 py-0.5 rounded text-[10px] font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 leading-none">
                                                Equipped
                                            </span>
                                        </Show>
                                    </Show>
                                </div>

                                <div class="flex items-center gap-2.5 min-w-0">
                                    <Show when={collapsedRunePage()}>
                                        {(entry) => (
                                            <div class="flex items-center gap-1.5 min-w-0">
                                                <div class="relative flex items-center shrink-0">
                                                    <DdragonAssetIcon
                                                        src={
                                                            collapsedKeystone()
                                                                ?.icon
                                                                ? `https://ddragon.leagueoflegends.com/cdn/img/${collapsedKeystone()!.icon}`
                                                                : ""
                                                        }
                                                        alt={
                                                            collapsedKeystone()
                                                                ?.name ??
                                                            "Keystone"
                                                        }
                                                        richContent={() =>
                                                            renderRuneRichTooltip(
                                                                collapsedKeystone()
                                                                    ?.id,
                                                                collapsedKeystone()
                                                                    ?.name ??
                                                                    "Primary Keystone",
                                                                collapsedKeystone()
                                                                    ?.icon ??
                                                                    "",
                                                                undefined,
                                                                undefined,
                                                                "K",
                                                            )
                                                        }
                                                        fallbackLabel="K"
                                                        sizeClass="w-7 h-7 rounded-full border border-amber-400/50 bg-[#090A0E]"
                                                    />
                                                    <Show
                                                        when={collapsedSubTree()}
                                                    >
                                                        {(tree) => (
                                                            <DdragonAssetIcon
                                                                src={`https://ddragon.leagueoflegends.com/cdn/img/${tree().icon}`}
                                                                alt={tree().name}
                                                                richContent={() => (
                                                                    <RuneRichTooltipContent
                                                                        icon={
                                                                            tree()
                                                                                .icon
                                                                        }
                                                                        name={`${tree().name} Secondary`}
                                                                        treeName="Secondary Rune Path"
                                                                        fallbackLabel={tree().name.slice(
                                                                            0,
                                                                            1,
                                                                        )}
                                                                    />
                                                                )}
                                                                fallbackLabel={tree().name.slice(
                                                                    0,
                                                                    1,
                                                                )}
                                                                sizeClass="w-3.5 h-3.5 rounded-full border border-white/20 bg-[#090A0E] -ml-1.5 mt-3.5 p-0.5"
                                                            />
                                                        )}
                                                    </Show>
                                                </div>
                                                <Show
                                                    when={entry().matched}
                                                    fallback={
                                                        <div class="text-[11px] leading-tight min-w-0">
                                                            <div class="font-medium text-zinc-200 truncate max-w-[82px]">
                                                                {collapsedKeystone()
                                                                    ?.name ??
                                                                    "Custom"}
                                                            </div>
                                                            <div class="text-[10px] text-emerald-300/80">
                                                                This Match
                                                            </div>
                                                        </div>
                                                    }
                                                >
                                                    {(stats) => (
                                                        <div class="text-[11px] leading-tight tabular-nums whitespace-nowrap">
                                                            <div
                                                                class={cn(
                                                                    "font-semibold",
                                                                    getWinrateClass(
                                                                        stats()
                                                                            .winrate,
                                                                    ),
                                                                )}
                                                            >
                                                                {formatPct(
                                                                    stats()
                                                                        .winrate,
                                                                )}
                                                            </div>
                                                            <div class="text-[10px] text-zinc-400">
                                                                {formatPct(
                                                                    stats()
                                                                        .pickrate,
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                </Show>
                                            </div>
                                        )}
                                    </Show>

                                    <Show
                                        when={
                                            collapsedRunePage() &&
                                            collapsedSpellsInfo()
                                        }
                                    >
                                        <span class="w-px h-5 bg-white/[0.08] shrink-0" />
                                    </Show>

                                    <Show when={collapsedSpellsInfo()}>
                                        {(sumInfo) => (
                                            <div class="flex items-center gap-1.5 min-w-0">
                                                <div class="flex items-center gap-1 shrink-0">
                                                    <For
                                                        each={
                                                            sumInfo().spellIds
                                                        }
                                                    >
                                                        {(spellId) => {
                                                            const meta = () =>
                                                                resolveSummonerSpellTooltipMeta(
                                                                    spellId,
                                                                    spellMetaById(
                                                                        spellId,
                                                                    ),
                                                                );
                                                            return (
                                                                <DdragonAssetIcon
                                                                    src={
                                                                        meta()
                                                                            .icon &&
                                                                        ddragonVersion()
                                                                            ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${meta().icon}`
                                                                            : ""
                                                                    }
                                                                    alt={
                                                                        meta()
                                                                            .name
                                                                    }
                                                                    richContent={() =>
                                                                        renderSummonerSpellRichTooltip(
                                                                            spellId,
                                                                        )
                                                                    }
                                                                    fallbackLabel="S"
                                                                    sizeClass="w-7 h-7 rounded-md border border-white/[0.11] bg-[#090A0E]"
                                                                />
                                                            );
                                                        }}
                                                    </For>
                                                </div>
                                                <Show
                                                    when={sumInfo().matched}
                                                    fallback={
                                                        <div class="text-[11px] leading-tight whitespace-nowrap">
                                                            <div class="font-medium text-emerald-300/90">
                                                                Live
                                                            </div>
                                                            <div class="text-[10px] text-zinc-400">
                                                                This Match
                                                            </div>
                                                        </div>
                                                    }
                                                >
                                                    {(stats) => (
                                                        <div class="text-[11px] leading-tight tabular-nums whitespace-nowrap">
                                                            <div
                                                                class={cn(
                                                                    "font-semibold",
                                                                    getWinrateClass(
                                                                        stats()
                                                                            .winrate,
                                                                    ),
                                                                )}
                                                            >
                                                                {formatPct(
                                                                    stats()
                                                                        .winrate,
                                                                )}
                                                            </div>
                                                            <div class="text-[10px] text-zinc-400">
                                                                {formatPct(
                                                                    stats()
                                                                        .pickrate,
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                </Show>
                                            </div>
                                        )}
                                    </Show>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={() => props.onExpandedChange(true)}
                                class="h-7 px-2.5 rounded-md bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors shrink-0 whitespace-nowrap ml-auto"
                            >
                                Expand &#9662;
                            </button>
                        </div>
                    }
                >
                    <div class="p-4 flex flex-col gap-4 min-w-0">
                        <div class="flex items-center justify-between gap-2 min-w-0">
                            <div class="flex items-center gap-2 min-w-0">
                                <h3 class="text-xs font-semibold text-zinc-300">
                                    Runes &amp; Summoner Spells
                                </h3>
                                <Show when={props.used30DayData}>
                                    <span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-400/10 border border-amber-400/20 text-amber-300/85 leading-none">
                                        30D
                                    </span>
                                </Show>
                                <Show when={hasAnyEquippedLive()}>
                                    <span class="px-1.5 py-0.5 rounded text-[10px] font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 leading-none">
                                        Equipped
                                    </span>
                                </Show>
                            </div>
                            <button
                                type="button"
                                onClick={() => props.onExpandedChange(false)}
                                class="h-7 px-2.5 rounded-md bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs font-medium text-zinc-300 transition-colors shrink-0"
                            >
                                Collapse &#9652;
                            </button>
                        </div>

                        {/* Summoner Spells (selectable) */}
                        <Show
                            when={
                                visibleSummoners().length > 0 ||
                                hasLiveEquippedSpells()
                            }
                        >
                            <div class="flex flex-col gap-1.5 min-w-0">
                                <span class="text-xs font-medium text-zinc-400">
                                    Summoner Spells
                                </span>
                                <div
                                    class={cn(
                                        "grid gap-2 min-w-0",
                                        summonerGridClass(),
                                    )}
                                >
                                    <Show when={isOffMetaSpells()}>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                props.onSelectSummoner(
                                                    "equipped",
                                                )
                                            }
                                            class={cn(
                                                "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 min-w-0 text-left transition-colors",
                                                props.selectedSummoner ===
                                                    "equipped"
                                                    ? "bg-[#1F2430] border-emerald-400/55 ring-1 ring-emerald-400/25"
                                                    : "bg-[#0C0E14] border-emerald-500/25 hover:border-emerald-400/45",
                                            )}
                                        >
                                            <div class="flex items-center gap-1 shrink-0">
                                                <For each={liveEquippedSpellIds()}>
                                                    {(spellId) => {
                                                        const meta = () =>
                                                            resolveSummonerSpellTooltipMeta(
                                                                spellId,
                                                                spellMetaById(
                                                                    spellId,
                                                                ),
                                                            );
                                                        return (
                                                            <DdragonAssetIcon
                                                                src={
                                                                    meta()
                                                                        .icon &&
                                                                    ddragonVersion()
                                                                        ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${meta().icon}`
                                                                        : ""
                                                                }
                                                                alt={
                                                                    meta().name
                                                                }
                                                                richContent={() =>
                                                                    renderSummonerSpellRichTooltip(
                                                                        spellId,
                                                                    )
                                                                }
                                                                fallbackLabel="S"
                                                                sizeClass="w-7 h-7 rounded-md border border-white/[0.11] bg-[#090A0E]"
                                                            />
                                                        );
                                                    }}
                                                </For>
                                            </div>
                                            <div class="leading-tight min-w-0">
                                                <div class="text-[11px] font-medium text-emerald-300 leading-none">
                                                    Equipped
                                                </div>
                                                <div class="text-[10.5px] text-zinc-400 mt-0.5">
                                                    This Match
                                                </div>
                                            </div>
                                        </button>
                                    </Show>

                                    <For each={visibleSummoners()}>
                                        {(pair, idx) => {
                                            const isSelected = () =>
                                                props.selectedSummoner ===
                                                idx();
                                            const isEquippedMatch = () =>
                                                hasLiveEquippedSpells() &&
                                                matchedSummonerIdx() === idx();
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        props.onSelectSummoner(
                                                            idx(),
                                                        )
                                                    }
                                                    class={cn(
                                                        "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 min-w-0 text-left transition-colors",
                                                        isSelected()
                                                            ? "bg-[#1F2430] border-blue-500/45 ring-1 ring-blue-500/25"
                                                            : "bg-[#0C0E14] border-white/[0.06] hover:border-white/[0.14]",
                                                    )}
                                                >
                                                    <div class="flex items-center gap-1 shrink-0">
                                                        <For
                                                            each={pair.spellIds}
                                                        >
                                                            {(spellId) => {
                                                                const meta =
                                                                    () =>
                                                                        resolveSummonerSpellTooltipMeta(
                                                                            spellId,
                                                                            spellMetaById(
                                                                                spellId,
                                                                            ),
                                                                        );
                                                                return (
                                                                    <DdragonAssetIcon
                                                                        src={
                                                                            meta()
                                                                                .icon &&
                                                                            ddragonVersion()
                                                                                ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${meta().icon}`
                                                                                : ""
                                                                        }
                                                                        alt={
                                                                            meta()
                                                                                .name
                                                                        }
                                                                        richContent={() =>
                                                                            renderSummonerSpellRichTooltip(
                                                                                spellId,
                                                                            )
                                                                        }
                                                                        fallbackLabel="S"
                                                                        sizeClass="w-7 h-7 rounded-md border border-white/[0.11] bg-[#090A0E]"
                                                                    />
                                                                );
                                                            }}
                                                        </For>
                                                    </div>
                                                    <div class="leading-tight tabular-nums min-w-0">
                                                        <div class="flex items-center gap-1.5">
                                                            <span
                                                                class={cn(
                                                                    "text-xs font-semibold",
                                                                    getWinrateClass(
                                                                        pair.winrate,
                                                                    ),
                                                                )}
                                                            >
                                                                {formatPct(
                                                                    pair.winrate,
                                                                )}
                                                            </span>
                                                            <Show
                                                                when={isEquippedMatch()}
                                                            >
                                                                <span class="px-1 py-0.5 rounded text-[9.5px] font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 leading-none">
                                                                    Equipped
                                                                </span>
                                                            </Show>
                                                        </div>
                                                        <div class="text-[10.5px] text-zinc-400 whitespace-nowrap">
                                                            {formatPct(
                                                                pair.pickrate,
                                                            )}{" "}
                                                            (
                                                            {formatCompactGames(
                                                                pair.games,
                                                            )}
                                                            )
                                                        </div>
                                                    </div>
                                                </button>
                                            );
                                        }}
                                    </For>
                                </div>
                            </div>
                        </Show>

                        {/* Rune Pages */}
                        <Show
                            when={
                                visiblePages().length > 0 ||
                                syntheticEquippedPage() !== null
                            }
                        >
                            <div class="flex flex-col gap-2.5 min-w-0">
                                <div class="flex items-center justify-between gap-2 min-w-0">
                                    <span class="text-xs font-medium text-zinc-400">
                                        Rune Pages
                                    </span>
                                    <Show when={isDesktopRuntime}>
                                        <span
                                            data-tooltip-delay="120"
                                            class={cn(
                                                "inline-flex shrink-0",
                                                importButtonState().disabled
                                                    ? "cursor-not-allowed"
                                                    : undefined,
                                            )}
                                            // @ts-ignore
                                            use:tooltip={{
                                                placement: "top",
                                                content: () => (
                                                    <span class="text-xs font-medium text-zinc-100">
                                                        {
                                                            importButtonState()
                                                                .tooltip
                                                        }
                                                    </span>
                                                ),
                                            }}
                                        >
                                            <button
                                                type="button"
                                                aria-label={
                                                    importButtonState().tooltip
                                                }
                                                disabled={
                                                    importButtonState().disabled
                                                }
                                                onClick={(e) =>
                                                    void handleImportRunePage(e)
                                                }
                                                class={cn(
                                                    "h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium whitespace-nowrap transition-colors shrink-0 disabled:pointer-events-none",
                                                    importButtonClass(),
                                                )}
                                            >
                                                <Show
                                                    when={
                                                        importStatus() ===
                                                        "importing"
                                                    }
                                                    fallback={
                                                        <Show
                                                            when={
                                                                importStatus() ===
                                                                "success"
                                                            }
                                                            fallback={
                                                                <svg
                                                                    viewBox="0 0 20 20"
                                                                    fill="none"
                                                                    stroke="currentColor"
                                                                    stroke-width="2"
                                                                    stroke-linecap="round"
                                                                    stroke-linejoin="round"
                                                                    class="w-3.5 h-3.5 shrink-0 pointer-events-none"
                                                                    aria-hidden="true"
                                                                >
                                                                    <path d="M10 3.25v8.5" />
                                                                    <path d="M6.5 8.5 10 12l3.5-3.5" />
                                                                    <path d="M3.5 13.5v1.25A1.75 1.75 0 0 0 5.25 16.5h9.5a1.75 1.75 0 0 0 1.75-1.75V13.5" />
                                                                </svg>
                                                            }
                                                        >
                                                            <svg
                                                                viewBox="0 0 20 20"
                                                                fill="none"
                                                                stroke="currentColor"
                                                                stroke-width="2"
                                                                stroke-linecap="round"
                                                                stroke-linejoin="round"
                                                                class="w-3.5 h-3.5 shrink-0 pointer-events-none"
                                                                aria-hidden="true"
                                                            >
                                                                <path d="M4.5 10.5 8.2 14.2 15.5 6.5" />
                                                            </svg>
                                                        </Show>
                                                    }
                                                >
                                                    <svg
                                                        viewBox="0 0 20 20"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        stroke-width="2"
                                                        stroke-linecap="round"
                                                        class="w-3.5 h-3.5 shrink-0 animate-spin pointer-events-none"
                                                        aria-hidden="true"
                                                    >
                                                        <circle
                                                            cx="10"
                                                            cy="10"
                                                            r="6.5"
                                                            class="opacity-25"
                                                        />
                                                        <path d="M10 3.5a6.5 6.5 0 0 1 6.5 6.5" />
                                                    </svg>
                                                </Show>
                                                <span>
                                                    {importButtonLabel()}
                                                </span>
                                            </button>
                                        </span>
                                    </Show>
                                </div>

                                <div class="flex flex-wrap gap-1.5">
                                    <Show
                                        when={
                                            isOffMetaRunes()
                                                ? syntheticEquippedPage()
                                                : null
                                        }
                                    >
                                        {(equippedPage) => {
                                            const ks = () =>
                                                findRuneMeta(
                                                    props.staticGameData,
                                                    equippedPage()
                                                        .primaryPerks[0],
                                                );
                                            const subTree = () =>
                                                props.staticGameData?.runeTrees?.[
                                                    String(
                                                        equippedPage()
                                                            .subStyleId,
                                                    )
                                                ];
                                            const isSelected = () =>
                                                props.selectedPage ===
                                                "equipped";
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        props.onSelectPage(
                                                            "equipped",
                                                        )
                                                    }
                                                    class={cn(
                                                        "flex items-center gap-2 rounded-lg px-2.5 py-1.5 border transition-colors text-left",
                                                        isSelected()
                                                            ? "bg-[#1F2430] border-emerald-400/55 ring-1 ring-emerald-400/25"
                                                            : "bg-[#0C0E14] border-emerald-500/25 hover:border-emerald-400/45",
                                                    )}
                                                >
                                                    <div class="relative flex items-center shrink-0">
                                                        <DdragonAssetIcon
                                                            src={
                                                                ks()?.icon
                                                                    ? `https://ddragon.leagueoflegends.com/cdn/img/${ks()!.icon}`
                                                                    : ""
                                                            }
                                                            alt={
                                                                ks()?.name ??
                                                                "Keystone"
                                                            }
                                                            richContent={() =>
                                                                renderRuneRichTooltip(
                                                                    ks()?.id,
                                                                    ks()?.name ??
                                                                        "Keystone",
                                                                    ks()?.icon ??
                                                                        "",
                                                                    undefined,
                                                                    undefined,
                                                                    "K",
                                                                )
                                                            }
                                                            fallbackLabel="K"
                                                            sizeClass="w-7 h-7 rounded-full border border-emerald-400/55 bg-[#090A0E]"
                                                        />
                                                        <Show when={subTree()}>
                                                            {(tree) => (
                                                                <DdragonAssetIcon
                                                                    src={`https://ddragon.leagueoflegends.com/cdn/img/${tree().icon}`}
                                                                    alt={
                                                                        tree()
                                                                            .name
                                                                    }
                                                                    richContent={() => (
                                                                        <RuneRichTooltipContent
                                                                            icon={
                                                                                tree()
                                                                                    .icon
                                                                            }
                                                                            name={`${tree().name} Secondary`}
                                                                            treeName="Secondary Rune Path"
                                                                            fallbackLabel={tree().name.slice(
                                                                                0,
                                                                                1,
                                                                            )}
                                                                        />
                                                                    )}
                                                                    fallbackLabel={tree().name.slice(
                                                                        0,
                                                                        1,
                                                                    )}
                                                                    sizeClass="w-4 h-4 rounded-full border border-white/25 bg-[#090A0E] -ml-1.5 mt-3 p-0.5"
                                                                />
                                                            )}
                                                        </Show>
                                                    </div>
                                                    <div class="leading-tight">
                                                        <div class="text-[11px] font-medium text-emerald-300 leading-none">
                                                            Equipped
                                                        </div>
                                                        <div class="text-[10.5px] text-zinc-400 mt-0.5">
                                                            This Match
                                                        </div>
                                                    </div>
                                                </button>
                                            );
                                        }}
                                    </Show>

                                    <For each={visiblePages()}>
                                        {(page, idx) => {
                                            const ks = () =>
                                                findRuneMeta(
                                                    props.staticGameData,
                                                    page.primaryPerks[0],
                                                );
                                            const subTree = () =>
                                                props.staticGameData?.runeTrees?.[
                                                    String(page.subStyleId)
                                                ];
                                            const isSelected = () =>
                                                props.selectedPage === idx();
                                            const isEquippedMatch = () =>
                                                hasLiveEquippedRunes() &&
                                                matchedRunePageIdx() === idx();

                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        props.onSelectPage(
                                                            idx(),
                                                        )
                                                    }
                                                    class={cn(
                                                        "flex items-center gap-2 rounded-lg px-2.5 py-1.5 border transition-colors text-left",
                                                        isSelected()
                                                            ? "bg-[#1F2430] border-blue-500/45 ring-1 ring-blue-500/25"
                                                            : "bg-[#0C0E14] border-white/[0.06] hover:border-white/[0.14]",
                                                    )}
                                                >
                                                    <div class="relative flex items-center shrink-0">
                                                        <DdragonAssetIcon
                                                            src={
                                                                ks()?.icon
                                                                    ? `https://ddragon.leagueoflegends.com/cdn/img/${ks()!.icon}`
                                                                    : ""
                                                            }
                                                            alt={
                                                                ks()?.name ??
                                                                "Keystone"
                                                            }
                                                            richContent={() =>
                                                                renderRuneRichTooltip(
                                                                    ks()?.id,
                                                                    ks()?.name ??
                                                                        "Keystone",
                                                                    ks()?.icon ??
                                                                        "",
                                                                    undefined,
                                                                    undefined,
                                                                    "K",
                                                                )
                                                            }
                                                            fallbackLabel="K"
                                                            sizeClass="w-7 h-7 rounded-full border border-amber-400/45 bg-[#090A0E]"
                                                        />
                                                        <Show when={subTree()}>
                                                            {(tree) => (
                                                                <DdragonAssetIcon
                                                                    src={`https://ddragon.leagueoflegends.com/cdn/img/${tree().icon}`}
                                                                    alt={
                                                                        tree()
                                                                            .name
                                                                    }
                                                                    richContent={() => (
                                                                        <RuneRichTooltipContent
                                                                            icon={
                                                                                tree()
                                                                                    .icon
                                                                            }
                                                                            name={`${tree().name} Secondary`}
                                                                            treeName="Secondary Rune Path"
                                                                            fallbackLabel={tree().name.slice(
                                                                                0,
                                                                                1,
                                                                            )}
                                                                        />
                                                                    )}
                                                                    fallbackLabel={tree().name.slice(
                                                                        0,
                                                                        1,
                                                                    )}
                                                                    sizeClass="w-4 h-4 rounded-full border border-white/25 bg-[#090A0E] -ml-1.5 mt-3 p-0.5"
                                                                />
                                                            )}
                                                        </Show>
                                                    </div>
                                                    <div class="leading-tight tabular-nums">
                                                        <div class="flex items-center gap-1.5">
                                                            <span
                                                                class={cn(
                                                                    "text-xs font-semibold",
                                                                    getWinrateClass(
                                                                        page.winrate,
                                                                    ),
                                                                )}
                                                            >
                                                                {formatPct(
                                                                    page.winrate,
                                                                )}
                                                            </span>
                                                            <Show
                                                                when={isEquippedMatch()}
                                                            >
                                                                <span class="px-1 py-0.5 rounded text-[9.5px] font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 leading-none">
                                                                    Equipped
                                                                </span>
                                                            </Show>
                                                        </div>
                                                        <div class="text-[11px] text-zinc-400">
                                                            {formatPct(
                                                                page.pickrate,
                                                            )}
                                                        </div>
                                                    </div>
                                                </button>
                                            );
                                        }}
                                    </For>
                                </div>

                                <Show when={selectedPage()}>
                                    {(page) => {
                                        const primaryTree = () =>
                                            props.staticGameData?.runeTrees?.[
                                                String(page().primaryStyleId)
                                            ];
                                        const secondaryTree = () =>
                                            props.staticGameData?.runeTrees?.[
                                                String(page().subStyleId)
                                            ];
                                        const activePriSet = createMemo(
                                            () => new Set(page().primaryPerks),
                                        );
                                        const activeSecSet = createMemo(
                                            () =>
                                                new Set(page().secondaryPerks),
                                        );

                                        return (
                                            <div class="grid grid-cols-1 sm:grid-cols-[1.2fr_1fr_0.9fr] gap-3 rounded-lg bg-[#0C0E14] border border-white/[0.06] p-3 min-w-0">
                                                {/* Primary Tree */}
                                                <Show when={primaryTree()}>
                                                    {(tree) => (
                                                        <div class="flex flex-col items-center gap-2 min-w-0">
                                                            <div class="flex items-center gap-1.5 text-xs font-medium text-amber-300">
                                                                <DdragonAssetIcon
                                                                    src={`https://ddragon.leagueoflegends.com/cdn/img/${tree().icon}`}
                                                                    alt={
                                                                        tree()
                                                                            .name
                                                                    }
                                                                    richContent={() => (
                                                                        <RuneRichTooltipContent
                                                                            icon={
                                                                                tree()
                                                                                    .icon
                                                                            }
                                                                            name={
                                                                                tree()
                                                                                    .name
                                                                            }
                                                                            treeName="Primary Rune Path"
                                                                            fallbackLabel={tree().name.slice(
                                                                                0,
                                                                                1,
                                                                            )}
                                                                        />
                                                                    )}
                                                                    fallbackLabel={tree().name.slice(
                                                                        0,
                                                                        1,
                                                                    )}
                                                                    sizeClass="w-4 h-4"
                                                                />
                                                                <span class="truncate">
                                                                    {tree().name}
                                                                </span>
                                                            </div>
                                                            <For
                                                                each={
                                                                    tree().slots
                                                                }
                                                            >
                                                                {(
                                                                    slotRunes,
                                                                    slotIdx,
                                                                ) => (
                                                                    <div class="flex items-center justify-center gap-2">
                                                                        <For
                                                                            each={
                                                                                slotRunes
                                                                            }
                                                                        >
                                                                            {(
                                                                                rune,
                                                                            ) => {
                                                                                const isActive =
                                                                                    () =>
                                                                                        activePriSet().has(
                                                                                            rune.id,
                                                                                        );
                                                                                const isKeystoneRow =
                                                                                    () =>
                                                                                        slotIdx() ===
                                                                                        0;
                                                                                return (
                                                                                    <DdragonAssetIcon
                                                                                        src={`https://ddragon.leagueoflegends.com/cdn/img/${rune.icon}`}
                                                                                        alt={
                                                                                            rune.name
                                                                                        }
                                                                                        richContent={() =>
                                                                                            renderRuneRichTooltip(
                                                                                                rune.id,
                                                                                                rune.name,
                                                                                                rune.icon,
                                                                                                tree()
                                                                                                    .name,
                                                                                                undefined,
                                                                                                rune.name.slice(
                                                                                                    0,
                                                                                                    1,
                                                                                                ),
                                                                                            )
                                                                                        }
                                                                                        fallbackLabel={rune.name.slice(
                                                                                            0,
                                                                                            1,
                                                                                        )}
                                                                                        sizeClass={
                                                                                            isKeystoneRow()
                                                                                                ? "w-8 h-8"
                                                                                                : "w-7 h-7"
                                                                                        }
                                                                                        class={cn(
                                                                                            "rounded-full bg-[#101218] transition",
                                                                                            isActive()
                                                                                                ? "opacity-100 ring-2 ring-amber-400/85 border border-amber-300/75"
                                                                                                : "opacity-20 grayscale-[40%] border border-white/[0.06]",
                                                                                        )}
                                                                                    />
                                                                                );
                                                                            }}
                                                                        </For>
                                                                    </div>
                                                                )}
                                                            </For>
                                                        </div>
                                                    )}
                                                </Show>

                                                {/* Secondary Tree */}
                                                <Show when={secondaryTree()}>
                                                    {(tree) => (
                                                        <div class="flex flex-col items-center gap-2 min-w-0 sm:border-l sm:border-white/[0.06] sm:pl-2">
                                                            <div class="flex items-center gap-1.5 text-xs font-medium text-sky-300">
                                                                <DdragonAssetIcon
                                                                    src={`https://ddragon.leagueoflegends.com/cdn/img/${tree().icon}`}
                                                                    alt={
                                                                        tree()
                                                                            .name
                                                                    }
                                                                    richContent={() => (
                                                                        <RuneRichTooltipContent
                                                                            icon={
                                                                                tree()
                                                                                    .icon
                                                                            }
                                                                            name={
                                                                                tree()
                                                                                    .name
                                                                            }
                                                                            treeName="Secondary Rune Path"
                                                                            fallbackLabel={tree().name.slice(
                                                                                0,
                                                                                1,
                                                                            )}
                                                                        />
                                                                    )}
                                                                    fallbackLabel={tree().name.slice(
                                                                        0,
                                                                        1,
                                                                    )}
                                                                    sizeClass="w-4 h-4"
                                                                />
                                                                <span class="truncate">
                                                                    {tree().name}
                                                                </span>
                                                            </div>
                                                            <For
                                                                each={tree().slots.slice(
                                                                    1,
                                                                )}
                                                            >
                                                                {(slotRunes) => (
                                                                    <div class="flex items-center justify-center gap-2">
                                                                        <For
                                                                            each={
                                                                                slotRunes
                                                                            }
                                                                        >
                                                                            {(
                                                                                rune,
                                                                            ) => {
                                                                                const isActive =
                                                                                    () =>
                                                                                        activeSecSet().has(
                                                                                            rune.id,
                                                                                        );
                                                                                return (
                                                                                    <DdragonAssetIcon
                                                                                        src={`https://ddragon.leagueoflegends.com/cdn/img/${rune.icon}`}
                                                                                        alt={
                                                                                            rune.name
                                                                                        }
                                                                                        richContent={() =>
                                                                                            renderRuneRichTooltip(
                                                                                                rune.id,
                                                                                                rune.name,
                                                                                                rune.icon,
                                                                                                tree()
                                                                                                    .name,
                                                                                                undefined,
                                                                                                rune.name.slice(
                                                                                                    0,
                                                                                                    1,
                                                                                                ),
                                                                                            )
                                                                                        }
                                                                                        fallbackLabel={rune.name.slice(
                                                                                            0,
                                                                                            1,
                                                                                        )}
                                                                                        sizeClass="w-7 h-7"
                                                                                        class={cn(
                                                                                            "rounded-full bg-[#101218] transition",
                                                                                            isActive()
                                                                                                ? "opacity-100 ring-2 ring-sky-400/85 border border-sky-300/75"
                                                                                                : "opacity-20 grayscale-[40%] border border-white/[0.06]",
                                                                                        )}
                                                                                    />
                                                                                );
                                                                            }}
                                                                        </For>
                                                                    </div>
                                                                )}
                                                            </For>
                                                        </div>
                                                    )}
                                                </Show>

                                                {/* Stat Shards */}
                                                <div class="flex flex-col items-center gap-2 min-w-0 sm:border-l sm:border-white/[0.06] sm:pl-2">
                                                    <span class="text-xs font-medium text-zinc-400">
                                                        Shards
                                                    </span>
                                                    <For each={SHARD_ROWS}>
                                                        {(rowIds, rowIdx) => (
                                                            <div class="flex items-center justify-center gap-2">
                                                                <For
                                                                    each={
                                                                        rowIds
                                                                    }
                                                                >
                                                                    {(
                                                                        shardId,
                                                                    ) => {
                                                                        const shardMeta =
                                                                            () =>
                                                                                resolveShardMeta(
                                                                                    shardId,
                                                                                );
                                                                        const isActive =
                                                                            () =>
                                                                                page()
                                                                                    .statShards[
                                                                                    rowIdx()
                                                                                ] ===
                                                                                shardId;
                                                                        return (
                                                                            <DdragonAssetIcon
                                                                                src={
                                                                                    shardMeta()
                                                                                        ?.icon
                                                                                        ? `https://ddragon.leagueoflegends.com/cdn/img/${shardMeta()!.icon}`
                                                                                        : ""
                                                                                }
                                                                                alt={
                                                                                    shardMeta()
                                                                                        ?.name ??
                                                                                    `Shard ${shardId}`
                                                                                }
                                                                                richContent={() =>
                                                                                    renderRuneRichTooltip(
                                                                                        shardId,
                                                                                        shardMeta()
                                                                                            ?.name ??
                                                                                            `Shard ${shardId}`,
                                                                                        shardMeta()
                                                                                            ?.icon ??
                                                                                            "",
                                                                                        "Stat Shards",
                                                                                        shardMeta()
                                                                                            ?.description ??
                                                                                            FALLBACK_SHARDS[
                                                                                                shardId
                                                                                            ]
                                                                                                ?.description,
                                                                                        "+",
                                                                                    )
                                                                                }
                                                                                fallbackLabel="+"
                                                                                sizeClass="w-6 h-6"
                                                                                class={cn(
                                                                                    "rounded-full bg-[#101218] p-0.5 transition",
                                                                                    isActive()
                                                                                        ? "opacity-100 ring-2 ring-amber-300/85 border border-amber-300/75"
                                                                                        : "opacity-20 grayscale-[40%] border border-white/[0.06]",
                                                                                )}
                                                                            />
                                                                        );
                                                                    }}
                                                                </For>
                                                            </div>
                                                        )}
                                                    </For>
                                                </div>
                                            </div>
                                        );
                                    }}
                                </Show>
                            </div>
                        </Show>
                    </div>
                </Show>
            </div>
        </Show>
    );
}
