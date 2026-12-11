import {
    For,
    type JSXElement,
    Show,
    createEffect,
    createMemo,
    createSignal,
    on,
    untrack,
} from "solid-js";
import type {
    RunePageEntry,
    StaticStatShard,
    SummonerPairEntry,
} from "@draftgap/core/src/builds/types";
import type { StaticGameData } from "@draftgap/core/src/cooldowns/types";
import { tooltip } from "../../../directives/tooltip";
import { cn } from "../../../utils/style";
import { RuneRichTooltipContent } from "../../common/RichGameTooltips";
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
    if (winrate >= 0.54) return "text-emerald-300";
    if (winrate >= 0.51) return "text-blue-300";
    if (winrate < 0.48) return "text-red-300";
    return "text-neutral-200";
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
                        <span class="text-xs font-body font-medium text-neutral-100">
                            {props.tooltipText}
                        </span>
                    ),
            }}
        >
            <Show
                when={!failed() && props.src}
                fallback={
                    <span class="text-[10px] font-bold uppercase text-neutral-300 leading-none select-none">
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

type Props = {
    mode: "champ_select" | "in_game";
    runePages: readonly RunePageEntry[];
    summoners: readonly SummonerPairEntry[];
    staticGameData: StaticGameData | undefined;
    resetKey: string;
    used30DayData?: boolean;
};

export function RunesAndSummonersSection(props: Props) {
    const [selectedPageIdx, setSelectedPageIdx] = createSignal(0);
    const [expanded, setExpanded] = createSignal(
        untrack(() => props.mode === "champ_select"),
    );

    createEffect(
        on(
            () => props.resetKey,
            () => {
                setSelectedPageIdx(0);
            },
        ),
    );

    createEffect(
        on(
            () => props.mode,
            (mode) => {
                setExpanded(mode === "champ_select");
            },
        ),
    );

    const visiblePages = createMemo(() => props.runePages.slice(0, 4));
    const visibleSummoners = createMemo(() => props.summoners.slice(0, 3));
    const selectedPage = () =>
        visiblePages()[selectedPageIdx()] ?? visiblePages()[0];

    const ddragonVersion = () => props.staticGameData?.ddragonVersion ?? "";

    const spellMetaById = (spellId: string) =>
        props.staticGameData?.summonerSpells?.[spellId];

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
        visiblePages().length > 0 || visibleSummoners().length > 0;

    const topPage = () => visiblePages()[0];
    const topKeystone = () =>
        findRuneMeta(props.staticGameData, topPage()?.primaryPerks[0]);
    const topSubTree = () => {
        const subId = topPage()?.subStyleId;
        return subId !== undefined
            ? props.staticGameData?.runeTrees?.[String(subId)]
            : undefined;
    };
    const topSummoner = () => visibleSummoners()[0];

    return (
        <Show when={hasContent()}>
            <div class="rounded-md bg-neutral-900/90 border border-white/10 min-w-0">
                <Show
                    when={expanded()}
                    fallback={
                        <div class="px-2.5 py-2 flex items-center justify-between gap-2 flex-wrap min-w-0">
                            <div class="flex items-center gap-3 flex-wrap min-w-0">
                                <Show when={topPage()}>
                                    {(page) => (
                                        <div class="flex items-center gap-1.5 min-w-0">
                                            <DdragonAssetIcon
                                                src={
                                                    topKeystone()?.icon
                                                        ? `https://ddragon.leagueoflegends.com/cdn/img/${topKeystone()!.icon}`
                                                        : ""
                                                }
                                                alt={
                                                    topKeystone()?.name ??
                                                    "Keystone"
                                                }
                                                richContent={() =>
                                                    renderRuneRichTooltip(
                                                        topKeystone()?.id,
                                                        topKeystone()?.name ??
                                                            "Primary Keystone",
                                                        topKeystone()?.icon ?? "",
                                                        undefined,
                                                        undefined,
                                                        "K",
                                                    )
                                                }
                                                fallbackLabel="R"
                                                sizeClass="w-7 h-7 rounded-full border border-amber-400/50 bg-neutral-950"
                                            />
                                            <Show when={topSubTree()}>
                                                {(tree) => (
                                                    <DdragonAssetIcon
                                                        src={`https://ddragon.leagueoflegends.com/cdn/img/${tree().icon}`}
                                                        alt={tree().name}
                                                        richContent={() => (
                                                            <RuneRichTooltipContent
                                                                icon={
                                                                    tree().icon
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
                                                        sizeClass="w-5 h-5 rounded-full border border-white/15 bg-neutral-950 p-0.5"
                                                    />
                                                )}
                                            </Show>
                                            <div class="text-xs leading-tight tabular-nums ml-0.5">
                                                <span
                                                    class={cn(
                                                        "font-bold",
                                                        getWinrateClass(
                                                            page().winrate,
                                                        ),
                                                    )}
                                                >
                                                    {formatPct(page().winrate)}
                                                </span>
                                                <span class="text-neutral-400 ml-1">
                                                    {formatPct(page().pickrate)}
                                                </span>
                                            </div>
                                        </div>
                                    )}
                                </Show>

                                <Show when={topPage() && topSummoner()}>
                                    <span class="w-px h-5 bg-white/10 shrink-0" />
                                </Show>

                                <Show when={topSummoner()}>
                                    {(sum) => (
                                        <div class="flex items-center gap-1.5 min-w-0">
                                            <div class="flex items-center gap-1">
                                                <For each={sum().spellIds}>
                                                    {(spellId) => {
                                                        const meta = () =>
                                                            spellMetaById(
                                                                spellId,
                                                            );
                                                        return (
                                                            <DdragonAssetIcon
                                                                src={
                                                                    meta()?.icon
                                                                        ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${meta()!.icon}`
                                                                        : ""
                                                                }
                                                                alt={
                                                                    meta()?.name ??
                                                                    spellId
                                                                }
                                                                tooltipText={
                                                                    meta()?.name ??
                                                                    `Spell ${spellId}`
                                                                }
                                                                fallbackLabel="S"
                                                                sizeClass="w-6 h-6 rounded border border-white/15 bg-neutral-950"
                                                            />
                                                        );
                                                    }}
                                                </For>
                                            </div>
                                            <div class="text-xs leading-tight tabular-nums">
                                                <span
                                                    class={cn(
                                                        "font-bold",
                                                        getWinrateClass(
                                                            sum().winrate,
                                                        ),
                                                    )}
                                                >
                                                    {formatPct(sum().winrate)}
                                                </span>
                                                <span class="text-neutral-400 ml-1">
                                                    {formatPct(sum().pickrate)}
                                                </span>
                                            </div>
                                        </div>
                                    )}
                                </Show>
                            </div>

                            <button
                                type="button"
                                onClick={() => setExpanded(true)}
                                class="text-xs font-semibold uppercase tracking-wide px-2.5 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/15 text-neutral-200 transition shrink-0"
                            >
                                Runes &amp; Spells &#9662;
                            </button>
                        </div>
                    }
                >
                    <div class="p-3 flex flex-col gap-3 min-w-0">
                        <div class="flex items-center justify-between gap-2 min-w-0">
                            <div class="flex items-center gap-2 min-w-0">
                                <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                                    Runes &amp; Summoner Spells
                                </span>
                                <Show when={props.used30DayData}>
                                    <span class="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-amber-500/20 border border-amber-400/50 text-amber-200 leading-none">
                                        30D
                                    </span>
                                </Show>
                            </div>
                            <button
                                type="button"
                                onClick={() => setExpanded(false)}
                                class="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-white/15 text-neutral-300 transition shrink-0"
                            >
                                Hide &#9652;
                            </button>
                        </div>

                        <Show when={visibleSummoners().length > 0}>
                            <div class="flex flex-col gap-1.5 min-w-0">
                                <span class="text-[11px] uppercase tracking-wider font-semibold text-neutral-500">
                                    Summoner Spells
                                </span>
                                <div
                                    class={cn(
                                        "grid gap-1.5 sm:gap-2 min-w-0",
                                        visibleSummoners().length === 1
                                            ? "grid-cols-1 max-w-[220px]"
                                            : visibleSummoners().length === 2
                                              ? "grid-cols-2"
                                              : "grid-cols-3",
                                    )}
                                >
                                    <For each={visibleSummoners()}>
                                        {(pair) => (
                                            <div class="flex items-center gap-1.5 sm:gap-2 rounded bg-neutral-950/85 border border-white/10 px-1.5 sm:px-2 py-1.5 min-w-0">
                                                <div class="flex items-center gap-1 shrink-0">
                                                    <For each={pair.spellIds}>
                                                        {(spellId) => {
                                                            const meta = () =>
                                                                spellMetaById(
                                                                    spellId,
                                                                );
                                                            return (
                                                                <DdragonAssetIcon
                                                                    src={
                                                                        meta()?.icon
                                                                            ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${meta()!.icon}`
                                                                            : ""
                                                                    }
                                                                    alt={
                                                                        meta()?.name ??
                                                                        spellId
                                                                    }
                                                                    tooltipText={
                                                                        meta()?.name ??
                                                                        `Spell ${spellId}`
                                                                    }
                                                                    fallbackLabel="S"
                                                                    sizeClass="w-6 h-6 sm:w-7 sm:h-7 rounded border border-white/15 bg-neutral-900"
                                                                />
                                                            );
                                                        }}
                                                    </For>
                                                </div>
                                                <div class="leading-tight tabular-nums min-w-0">
                                                    <div
                                                        class={cn(
                                                            "text-[11px] sm:text-xs font-bold whitespace-nowrap",
                                                            getWinrateClass(
                                                                pair.winrate,
                                                            ),
                                                        )}
                                                    >
                                                        {formatPct(
                                                            pair.winrate,
                                                        )}{" "}
                                                        WR
                                                    </div>
                                                    <div class="text-[10px] sm:text-[11px] font-body text-neutral-400 whitespace-nowrap truncate">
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
                                            </div>
                                        )}
                                    </For>
                                </div>
                            </div>
                        </Show>

                        <Show when={visiblePages().length > 0}>
                            <div class="flex flex-col gap-2 min-w-0">
                                <span class="text-[11px] uppercase tracking-wider font-semibold text-neutral-500">
                                    Rune Pages
                                </span>

                                <div class="flex flex-wrap gap-1.5">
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
                                                selectedPageIdx() === idx();

                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setSelectedPageIdx(
                                                            idx(),
                                                        )
                                                    }
                                                    class={cn(
                                                        "flex items-center gap-2 rounded px-2 py-1.5 border transition text-left",
                                                        isSelected()
                                                            ? "bg-blue-500/12 border-blue-400/60 ring-1 ring-blue-400/30"
                                                            : "bg-neutral-950/85 border-white/10 hover:border-white/25",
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
                                                            sizeClass="w-7 h-7 rounded-full border border-amber-400/45 bg-neutral-900"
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
                                                                    sizeClass="w-4 h-4 rounded-full border border-white/25 bg-neutral-950 -ml-1.5 mt-3 p-0.5"
                                                                />
                                                            )}
                                                        </Show>
                                                    </div>
                                                    <div class="leading-tight tabular-nums">
                                                        <div
                                                            class={cn(
                                                                "text-xs font-bold",
                                                                getWinrateClass(
                                                                    page.winrate,
                                                                ),
                                                            )}
                                                        >
                                                            {formatPct(
                                                                page.winrate,
                                                            )}
                                                        </div>
                                                        <div class="text-[10px] font-body text-neutral-400">
                                                            {formatPct(
                                                                page.pickrate,
                                                            )}{" "}
                                                            (
                                                            {formatCompactGames(
                                                                page.games,
                                                            )}
                                                            )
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
                                            () => new Set(page().secondaryPerks),
                                        );

                                        return (
                                            <div class="grid grid-cols-1 sm:grid-cols-[1.2fr_1fr_0.9fr] gap-2.5 rounded bg-neutral-950/75 border border-white/10 p-2.5 min-w-0">
                                                {/* Primary Tree */}
                                                <Show when={primaryTree()}>
                                                    {(tree) => (
                                                        <div class="flex flex-col items-center gap-2 min-w-0">
                                                            <div class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-300">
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
                                                                                            "rounded-full bg-neutral-900 transition",
                                                                                            isActive()
                                                                                                ? "opacity-100 ring-2 ring-amber-400/85 border border-amber-300/80 shadow-[0_0_8px_rgba(251,191,36,0.25)]"
                                                                                                : "opacity-30 grayscale border border-white/10",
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
                                                        <div class="flex flex-col items-center gap-2 min-w-0 sm:border-l sm:border-white/10 sm:pl-2">
                                                            <div class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-sky-300">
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
                                                                                            "rounded-full bg-neutral-900 transition",
                                                                                            isActive()
                                                                                                ? "opacity-100 ring-2 ring-sky-400/85 border border-sky-300/80 shadow-[0_0_8px_rgba(56,189,248,0.22)]"
                                                                                                : "opacity-30 grayscale border border-white/10",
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
                                                <div class="flex flex-col items-center gap-2 min-w-0 sm:border-l sm:border-white/10 sm:pl-2">
                                                    <span class="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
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
                                                                                    "rounded-full bg-neutral-900 p-0.5 transition",
                                                                                    isActive()
                                                                                        ? "opacity-100 ring-2 ring-amber-300/85 border border-amber-300/75"
                                                                                        : "opacity-30 grayscale border border-white/10",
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
