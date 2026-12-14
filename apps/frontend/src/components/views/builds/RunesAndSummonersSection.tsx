import {
    For,
    type JSXElement,
    Show,
    createEffect,
    createMemo,
    createSignal,
    on,
} from "solid-js";
import type {
    RunePageEntry,
    StaticGameData,
    StaticStatShard,
    SummonerPairEntry,
} from "@draftgap/core/src/builds/types";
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

type Props = {
    expanded: boolean;
    onExpandedChange: (expanded: boolean) => void;
    runePages: readonly RunePageEntry[];
    summoners: readonly SummonerPairEntry[];
    selectedPageIdx: number;
    onSelectPage: (idx: number) => void;
    selectedSummonerIdx: number;
    onSelectSummoner: (idx: number) => void;
    staticGameData: StaticGameData | undefined;
    used30DayData?: boolean;
    isInGame?: boolean;
};

export function RunesAndSummonersSection(props: Props) {
    const visiblePages = createMemo(() => props.runePages.slice(0, 4));
    const visibleSummoners = createMemo(() => props.summoners.slice(0, 3));
    const selectedPage = () =>
        visiblePages()[props.selectedPageIdx] ?? visiblePages()[0];
    const selectedSummoner = () =>
        visibleSummoners()[props.selectedSummonerIdx] ?? visibleSummoners()[0];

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

    const selectedKeystone = () =>
        findRuneMeta(props.staticGameData, selectedPage()?.primaryPerks[0]);
    const selectedSubTree = () => {
        const subId = selectedPage()?.subStyleId;
        return subId !== undefined
            ? props.staticGameData?.runeTrees?.[String(subId)]
            : undefined;
    };

    return (
        <Show when={hasContent()}>
            <div
                class={cn(
                    "rounded-xl bg-[#101218] border border-white/[0.06] min-w-0",
                    !props.expanded && "h-full flex items-center",
                )}
            >
                <Show
                    when={props.expanded}
                    fallback={
                        /* Collapsed In-Game Summary Chip synced to user selection */
                        <div class="w-full px-3.5 py-3 flex items-center justify-between gap-3 flex-wrap min-w-0">
                            <div class="flex flex-col gap-1.5 min-w-0">
                                <div class="flex items-center gap-2">
                                    <span class="text-xs font-medium text-zinc-400">
                                        Runes &amp; Spells
                                    </span>
                                    <Show when={props.isInGame}>
                                        <span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#171A23] border border-white/[0.06] text-zinc-400 leading-none">
                                            Recommended
                                        </span>
                                    </Show>
                                </div>
                                <div class="flex items-center gap-3 flex-wrap min-w-0">
                                    <Show when={selectedPage()}>
                                        {(page) => (
                                            <div class="flex items-center gap-2 min-w-0">
                                                <div class="relative flex items-center shrink-0">
                                                    <DdragonAssetIcon
                                                        src={
                                                            selectedKeystone()
                                                                ?.icon
                                                                ? `https://ddragon.leagueoflegends.com/cdn/img/${selectedKeystone()!.icon}`
                                                                : ""
                                                        }
                                                        alt={
                                                            selectedKeystone()
                                                                ?.name ??
                                                            "Keystone"
                                                        }
                                                        richContent={() =>
                                                            renderRuneRichTooltip(
                                                                selectedKeystone()
                                                                    ?.id,
                                                                selectedKeystone()
                                                                    ?.name ??
                                                                    "Primary Keystone",
                                                                selectedKeystone()
                                                                    ?.icon ??
                                                                    "",
                                                                undefined,
                                                                undefined,
                                                                "K",
                                                            )
                                                        }
                                                        fallbackLabel="K"
                                                        sizeClass="w-8 h-8 rounded-full border border-amber-400/50 bg-[#090A0E]"
                                                    />
                                                    <Show
                                                        when={selectedSubTree()}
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
                                                                sizeClass="w-4 h-4 rounded-full border border-white/20 bg-[#090A0E] -ml-1.5 mt-4 p-0.5"
                                                            />
                                                        )}
                                                    </Show>
                                                </div>
                                                <div class="text-xs leading-tight tabular-nums">
                                                    <div
                                                        class={cn(
                                                            "font-semibold",
                                                            getWinrateClass(
                                                                page().winrate,
                                                            ),
                                                        )}
                                                    >
                                                        {formatPct(
                                                            page().winrate,
                                                        )}
                                                    </div>
                                                    <div class="text-[11px] text-zinc-400">
                                                        {formatPct(
                                                            page().pickrate,
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </Show>

                                    <Show
                                        when={
                                            selectedPage() && selectedSummoner()
                                        }
                                    >
                                        <span class="w-px h-6 bg-white/[0.08] shrink-0" />
                                    </Show>

                                    <Show when={selectedSummoner()}>
                                        {(sum) => (
                                            <div class="flex items-center gap-2 min-w-0">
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
                                                                        meta()
                                                                            ?.icon
                                                                            ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${meta()!.icon}`
                                                                            : ""
                                                                    }
                                                                    alt={
                                                                        meta()
                                                                            ?.name ??
                                                                        spellId
                                                                    }
                                                                    tooltipText={
                                                                        meta()
                                                                            ?.name ??
                                                                        `Spell ${spellId}`
                                                                    }
                                                                    fallbackLabel="S"
                                                                    sizeClass="w-7 h-7 rounded-md border border-white/[0.11] bg-[#090A0E]"
                                                                />
                                                            );
                                                        }}
                                                    </For>
                                                </div>
                                                <div class="text-xs leading-tight tabular-nums">
                                                    <div
                                                        class={cn(
                                                            "font-semibold",
                                                            getWinrateClass(
                                                                sum().winrate,
                                                            ),
                                                        )}
                                                    >
                                                        {formatPct(
                                                            sum().winrate,
                                                        )}
                                                    </div>
                                                    <div class="text-[11px] text-zinc-400">
                                                        {formatPct(
                                                            sum().pickrate,
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </Show>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={() => props.onExpandedChange(true)}
                                class="h-7 px-2.5 rounded-md bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors shrink-0 ml-auto"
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
                        <Show when={visibleSummoners().length > 0}>
                            <div class="flex flex-col gap-1.5 min-w-0">
                                <span class="text-xs font-medium text-zinc-400">
                                    Summoner Spells
                                </span>
                                <div class="flex flex-wrap gap-2 min-w-0">
                                    <For each={visibleSummoners()}>
                                        {(pair, idx) => {
                                            const isSelected = () =>
                                                props.selectedSummonerIdx ===
                                                idx();
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        props.onSelectSummoner(
                                                            idx(),
                                                        )
                                                    }
                                                    class={cn(
                                                        "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 min-w-0 text-left transition-colors",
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
                                                                        spellMetaById(
                                                                            spellId,
                                                                        );
                                                                return (
                                                                    <DdragonAssetIcon
                                                                        src={
                                                                            meta()
                                                                                ?.icon
                                                                                ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${meta()!.icon}`
                                                                                : ""
                                                                        }
                                                                        alt={
                                                                            meta()
                                                                                ?.name ??
                                                                            spellId
                                                                        }
                                                                        tooltipText={
                                                                            meta()
                                                                                ?.name ??
                                                                            `Spell ${spellId}`
                                                                        }
                                                                        fallbackLabel="S"
                                                                        sizeClass="w-7 h-7 rounded-md border border-white/[0.11] bg-[#090A0E]"
                                                                    />
                                                                );
                                                            }}
                                                        </For>
                                                    </div>
                                                    <div class="leading-tight tabular-nums">
                                                        <div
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
                                                        </div>
                                                        <div class="text-[11px] text-zinc-400">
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
                        <Show when={visiblePages().length > 0}>
                            <div class="flex flex-col gap-2.5 min-w-0">
                                <span class="text-xs font-medium text-zinc-400">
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
                                                props.selectedPageIdx === idx();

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
                                                        <div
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
