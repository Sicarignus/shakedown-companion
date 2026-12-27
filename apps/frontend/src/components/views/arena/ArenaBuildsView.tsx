import {
    Component,
    For,
    Show,
    createEffect,
    createMemo,
    createSignal,
    onCleanup,
    onMount,
} from "solid-js";
import { Icon } from "solid-heroicons";
import { check, magnifyingGlass, xMark } from "solid-heroicons/solid-mini";
import {
    analyzeSkillOrder,
    isItemOwned,
    resolveActiveSkillOrderView,
} from "@shakedown/core/src/builds";
import type {
    CoreBuildEntry,
    StaticAbilityDetail,
    StaticSpellData,
} from "@shakedown/core/src/builds/types";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { useLolClient } from "../../../contexts/LolClientContext";
import { tooltip } from "../../../directives/tooltip";
import { useMedia } from "../../../hooks/useMedia";
import type {
    ArenaAugmentFilterRarity,
    ArenaStaticItemMeta,
    ResolvedArenaBuild,
} from "../../../types/Arena";
import {
    ARENA_MIN_PATCH_GAMES,
    filterAndSortArenaAugments,
    filterArenaPrismatics,
    listSortedArenaChampions,
    resolveArenaBuild,
    resolveArenaChampionStats,
    resolveArenaVerifiedTeammateKeys,
} from "../../../utils/arena";
import {
    copyArenaBuildCardPng,
    saveArenaBuildCardPng,
} from "../../../utils/arenaBuildCardCanvas";
import { resolveDatasetChampionKey } from "../../../utils/loadingRoleSync";
import { matchesActiveRiotId } from "../../../utils/matchPhase";
import { championMatchesSearch } from "../../../utils/search";
import { cn } from "../../../utils/style";
import { InfoTooltip } from "../../common/InfoTooltip";
import { CopyPngButton, SavePngButton } from "../../common/PngActionButtons";
import {
    AbilityRichTooltipContent,
    ArenaAugmentRichTooltipContent,
    ItemRichTooltipContent,
} from "../../common/RichGameTooltips";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { LoadingIcon } from "../../icons/LoadingIcon";
// eslint-disable-next-line
tooltip;

const RARITY_CHIPS: ReadonlyArray<{
    value: ArenaAugmentFilterRarity;
    label: string;
    activeClass: string;
}> = [
    {
        value: "all",
        label: "All",
        activeClass: "bg-[#1F2430] border-white/[0.18] text-zinc-100",
    },
    {
        value: "prismatic",
        label: "Prismatic",
        activeClass: "bg-violet-500/18 border-violet-400/50 text-violet-200",
    },
    {
        value: "gold",
        label: "Gold",
        activeClass: "bg-amber-500/16 border-amber-400/45 text-amber-200",
    },
    {
        value: "silver",
        label: "Silver",
        activeClass: "bg-zinc-500/16 border-zinc-400/40 text-zinc-100",
    },
];

const RARITY_CARD_STYLES: Record<string, string> = {
    prismatic:
        "bg-[#171224] border-violet-400/30 hover:border-violet-400/55",
    gold: "bg-[#19150E] border-amber-400/25 hover:border-amber-400/50",
    silver: "bg-[#13151B] border-white/[0.08] hover:border-white/[0.2]",
    event: "bg-[#111722] border-sky-400/25 hover:border-sky-400/50",
};

const RARITY_DOT_STYLES: Record<string, string> = {
    prismatic: "bg-violet-400",
    gold: "bg-amber-400",
    silver: "bg-zinc-400",
    event: "bg-sky-400",
};

const SKILL_CHIP_STYLES: Record<"Q" | "W" | "E" | "R", string> = {
    Q: "bg-sky-500/15 border-sky-400/45 text-sky-200",
    W: "bg-emerald-500/15 border-emerald-400/45 text-emerald-200",
    E: "bg-amber-500/15 border-amber-400/45 text-amber-200",
    R: "bg-violet-500/20 border-violet-400/55 text-violet-200",
};

const SKILL_LETTER_TEXT_COLORS: Record<string, string> = {
    Q: "text-sky-300",
    W: "text-emerald-300",
    E: "text-amber-300",
    R: "text-violet-300",
};

function formatPct(value: number) {
    return `${(value * 100).toFixed(1)}%`;
}

function formatSignedDeltaPct(delta: number) {
    const pct = delta * 100;
    if (Math.abs(pct) < 0.05) return "±0.0%";
    return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function formatCompactGames(games: number) {
    return games >= 1000
        ? `${(games / 1000).toFixed(1)}k`
        : String(Math.max(0, Math.round(games)));
}

function getArenaWrClass(winrate: number) {
    if (winrate >= 0.58) return "text-emerald-400";
    if (winrate >= 0.53) return "text-blue-400";
    if (winrate < 0.48) return "text-rose-400";
    return "text-zinc-200";
}

function getDeltaClass(delta: number) {
    const pct = delta * 100;
    if (pct >= 0.05) return "text-emerald-400";
    if (pct <= -0.05) return "text-rose-400";
    return "text-zinc-400";
}

function getTierBadgeClasses(tier: string | undefined) {
    const upper = tier?.toUpperCase();
    if (upper === "S+" || upper === "OP" || upper === "S") {
        return "bg-emerald-500/15 border-emerald-400/35 text-emerald-300";
    }
    if (upper === "A+" || upper === "A" || upper === "S-") {
        return "bg-violet-500/15 border-violet-400/35 text-violet-200";
    }
    return "bg-[#171A23] border-white/[0.08] text-zinc-400";
}

function AugmentIcon(props: {
    iconUrl: string;
    name: string;
    rarity: string;
}) {
    const [failed, setFailed] = createSignal(false);
    return (
        <Show
            when={props.iconUrl && !failed()}
            fallback={
                <div class="w-8 h-8 rounded-md bg-[#090A0E] border border-white/[0.12] flex items-center justify-center text-[10px] font-bold text-zinc-300 shrink-0">
                    {props.name.slice(0, 2).toUpperCase()}
                </div>
            }
        >
            <img
                src={props.iconUrl}
                alt={props.name}
                loading="lazy"
                onError={() => setFailed(true)}
                class={cn(
                    "w-8 h-8 rounded-md bg-[#090A0E] border object-contain p-0.5 shrink-0",
                    props.rarity === "prismatic"
                        ? "border-violet-400/45"
                        : props.rarity === "gold"
                          ? "border-amber-400/40"
                          : "border-white/[0.12]",
                )}
            />
        </Show>
    );
}

function ArenaItemIcon(props: {
    itemId: string;
    inventoryIds: readonly number[];
    itemMeta: Record<string, ArenaStaticItemMeta>;
    ddragonVersion: string;
    sizeClass?: string;
    isNextTarget?: boolean;
}) {
    const [imgFailed, setImgFailed] = createSignal(false);
    const owned = createMemo(() =>
        props.inventoryIds.length > 0
            ? isItemOwned(props.itemId, props.inventoryIds, props.itemMeta)
            : false,
    );
    const meta = () => props.itemMeta[props.itemId];
    const name = () => meta()?.name ?? `Item ${props.itemId}`;
    const iconSrc = () =>
        meta()?.iconUrl ||
        `https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/item/${meta()?.icon ?? `${props.itemId}.png`}`;

    return (
        <div
            data-tooltip-delay="100"
            class={cn(
                "relative rounded-lg overflow-hidden bg-[#090A0E] border shrink-0 transition",
                props.sizeClass ?? "w-9 h-9",
                owned()
                    ? "border-emerald-400/70 ring-1 ring-emerald-400/70"
                    : props.isNextTarget
                      ? "border-violet-400/60 ring-1 ring-violet-400/60"
                      : "border-white/[0.11] hover:border-white/30",
            )}
            // @ts-ignore
            use:tooltip={{
                variant: "rich",
                placement: "top",
                content: () => (
                    <ItemRichTooltipContent
                        itemId={props.itemId}
                        inventoryIds={props.inventoryIds}
                        itemMeta={props.itemMeta}
                        ddragonVersion={props.ddragonVersion}
                    />
                ),
            }}
        >
            <Show
                when={!imgFailed()}
                fallback={
                    <div class="w-full h-full flex items-center justify-center text-[9px] font-semibold text-zinc-400">
                        {name().slice(0, 2).toUpperCase()}
                    </div>
                }
            >
                <img
                    src={iconSrc()}
                    alt={name()}
                    loading="lazy"
                    onError={() => setImgFailed(true)}
                    class={cn(
                        "w-full h-full object-cover transition-opacity",
                        owned() && "opacity-65",
                    )}
                />
            </Show>
            <Show when={owned()}>
                <span class="absolute bottom-0 right-0 w-3.5 h-3.5 bg-emerald-500 text-neutral-950 flex items-center justify-center rounded-tl shadow">
                    <Icon path={check} class="w-2.5 h-2.5" />
                </span>
            </Show>
        </div>
    );
}

type Props = {
    overrideChampionKey?: string;
    embedded?: boolean;
    showResetToSelf?: boolean;
    onResetToSelf?: () => void;
};

export const ArenaBuildsView: Component<Props> = (props) => {
    const {
        dataset,
        staticGameData,
        arenaDataset,
        arenaDataset30Days,
        arenaItemBuilds,
        arenaStaticData,
        isArenaLoading,
        isArenaError,
        retryArenaDatasets,
    } = useDataset();
    const {
        allyTeam,
        autoSelfChampionKey,
        setAutoSelfChampionKey,
        buildTarget,
        selectBuildAlly,
        selectBuildLookup,
        clearBuildLookup,
        arenaAugmentQuery,
        setArenaAugmentQuery,
        arenaAugmentRarity,
        setArenaAugmentRarity,
        arenaAugmentSort,
        setArenaAugmentSort,
        arenaPrismaticQuery,
        setArenaPrismaticQuery,
    } = useDraft();
    const { snapshot, phase } = useLiveGame();
    const { localPlayerSlotIndex, arenaTrioMeta, gameflowSession } =
        useLolClient();
    const { isDesktop } = useMedia();

    const [lookupQuery, setLookupQuery] = createSignal("");
    const [lookupOpen, setLookupOpen] = createSignal(false);
    const [pngBusy, setPngBusy] = createSignal(false);
    const [showAllAugments, setShowAllAugments] = createSignal(false);
    const [showAllPrismatics, setShowAllPrismatics] = createSignal(false);
    const [skillMaxIndex, setSkillMaxIndex] = createSignal(0);

    let augmentSearchEl: HTMLInputElement | undefined;

    onMount(() => {
        if (props.embedded) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (
                (e.ctrlKey && (e.key === "f" || e.key === "k")) ||
                (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey)
            ) {
                const target = e.target as HTMLElement | null;
                if (
                    target &&
                    e.key === "/" &&
                    (target.tagName === "INPUT" ||
                        target.tagName === "TEXTAREA" ||
                        target.isContentEditable)
                ) {
                    return;
                }
                e.preventDefault();
                augmentSearchEl?.focus();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        onCleanup(() => window.removeEventListener("keydown", onKeyDown));
    });

    const champLookupData = () =>
        arenaDataset()?.championData ??
        arenaDataset30Days()?.championData ??
        dataset()?.championData;

    const selfChampFromLive = createMemo(() => {
        const snap = snapshot();
        const map = champLookupData();
        if (snap.phase === "not_in_game" || !map) return undefined;
        const selfPlayer = snap.players.find((p) =>
            matchesActiveRiotId(p, snap.activePlayerRiotId),
        );
        return selfPlayer ? resolveDatasetChampionKey(selfPlayer, map) : undefined;
    });

    createEffect(() => {
        const selfKey = selfChampFromLive();
        if (selfKey && autoSelfChampionKey() !== selfKey) {
            setAutoSelfChampionKey(selfKey);
        }
    });

    // Strict verified Trio (1..3 players max, NEVER unverified enemies!).
    const verifiedTrio = createMemo(() =>
        resolveArenaVerifiedTeammateKeys({
            snapshot: snapshot(),
            arenaTrio: gameflowSession()?.arenaTrio ?? arenaTrioMeta(),
            champSelectAllyKeys: allyTeam
                .slice(0, 3)
                .map((p) => p.championKey),
            championData: champLookupData(),
            localChampionKey:
                selfChampFromLive() ??
                (localPlayerSlotIndex() >= 0 && localPlayerSlotIndex() < 3
                    ? allyTeam[localPlayerSlotIndex()]?.championKey
                    : undefined) ??
                autoSelfChampionKey(),
        }),
    );

    const trioChips = createMemo(() => {
        const map = champLookupData();
        const primary = arenaDataset();
        const fallback30 = arenaDataset30Days();
        const selfKey = selfChampFromLive() ?? autoSelfChampionKey();
        return verifiedTrio().championKeys.map((key, idx) => {
            const resolved = resolveArenaChampionStats(key, primary, fallback30);
            return {
                champId: key,
                name: resolved?.stats.name ?? map?.[key]?.name ?? key,
                isSelf: selfKey ? key === selfKey : idx === 0,
            };
        });
    });

    const allSortedChampions = createMemo(() =>
        listSortedArenaChampions(arenaDataset(), arenaDataset30Days()),
    );

    const filteredLookupChampions = createMemo(() => {
        const raw = lookupQuery().trim();
        const all = allSortedChampions();
        if (!raw) return all;
        return all.filter((c) =>
            championMatchesSearch({ name: c.name, id: c.id }, raw),
        );
    });

    const activeChampionKey = createMemo(() => {
        if (props.overrideChampionKey) return props.overrideChampionKey;
        const lookup = buildTarget().lookupChampionKey;
        if (lookup) return lookup;
        const target = buildTarget();
        if (
            target.mode === "manual" &&
            target.championKey &&
            verifiedTrio().championKeys.includes(target.championKey)
        ) {
            return target.championKey;
        }
        return (
            verifiedTrio().championKeys[0] ??
            allSortedChampions()[0]?.championKey
        );
    });

    const isViewingSelf = createMemo(() => {
        const key = activeChampionKey();
        const selfKey = selfChampFromLive() ?? verifiedTrio().championKeys[0];
        return Boolean(key && selfKey && key === selfKey);
    });

    // Strict local-player-only live inventory matching (never match enemy playing same champion!).
    const activeInventoryIds = createMemo<number[]>(() => {
        const snap = snapshot();
        const key = activeChampionKey();
        const map = champLookupData();
        if (
            !key ||
            !isViewingSelf() ||
            snap.phase !== "in_game" ||
            !map
        ) {
            return [];
        }
        const selfPlayer = snap.players.find(
            (p) =>
                matchesActiveRiotId(p, snap.activePlayerRiotId) &&
                resolveDatasetChampionKey(p, map) === key,
        );
        return selfPlayer?.itemIds ? [...selfPlayer.itemIds] : [];
    });

    const activeChampStats = createMemo(() => {
        const key = activeChampionKey();
        if (!key) return undefined;
        return resolveArenaChampionStats(
            key,
            arenaDataset(),
            arenaDataset30Days(),
        );
    });

    const activeChampMeta = createMemo(() => {
        const key = activeChampionKey();
        if (!key) return undefined;
        const resolved = activeChampStats();
        const staticChamp = staticGameData()?.champions[key];
        const srChamp = dataset()?.championData[key];
        return {
            champId: key,
            name: resolved?.stats.name ?? srChamp?.name ?? key,
            alias: staticChamp?.alias ?? resolved?.stats.id ?? srChamp?.id ?? key,
            tier: resolved?.stats.tier,
            winrate: resolved?.stats.winrate ?? 0.5,
            firstPlaceRate: resolved?.stats.firstPlaceRate,
            avgPlacement: resolved?.stats.avgPlacement,
            used30DayStats: resolved?.used30DayData ?? false,
        };
    });

    const resolvedBuild = createMemo<ResolvedArenaBuild | null>(() => {
        const key = activeChampionKey();
        if (!key) return null;
        return resolveArenaBuild(arenaItemBuilds()?.builds, key, {
            use30DayStabilize: true,
        });
    });

    const arenaItemMeta = createMemo<Record<string, ArenaStaticItemMeta>>(
        () => ({
            ...(staticGameData()?.itemMeta ?? {}),
            ...(arenaStaticData()?.items ?? {}),
        }),
    );

    const ddragonVersion = () =>
        arenaStaticData()?.ddragonVersion ??
        arenaItemBuilds()?.ddragonVersion ??
        staticGameData()?.ddragonVersion ??
        arenaDataset()?.version ??
        dataset()?.version ??
        "";

    const filteredAugments = createMemo(() => {
        const res = resolvedBuild();
        if (!res) return [];
        return filterAndSortArenaAugments({
            augments: res.snapshot.augments,
            augmentMeta: arenaStaticData()?.augments,
            baseWinrate: activeChampMeta()?.winrate ?? 0.5,
            query: arenaAugmentQuery(),
            rarity: arenaAugmentRarity(),
            sortBy: arenaAugmentSort(),
        });
    });

    const displayedAugments = createMemo(() => {
        const list = filteredAugments();
        const hasSearch = arenaAugmentQuery().trim().length > 0;
        if (hasSearch || showAllAugments()) return list;
        return list.slice(0, 18);
    });

    const filteredPrismatics = createMemo(() => {
        const res = resolvedBuild();
        if (!res) return [];
        return filterArenaPrismatics({
            prismatics: res.snapshot.prismatics,
            itemMeta: arenaItemMeta(),
            query: arenaPrismaticQuery(),
            sortBy: "winrate",
        });
    });

    const displayedPrismatics = createMemo(() => {
        const list = filteredPrismatics();
        const hasSearch = arenaPrismaticQuery().trim().length > 0;
        if (hasSearch || showAllPrismatics()) return list;
        return list.slice(0, 12);
    });

    const selectedChampSpellsBySlot = createMemo(() => {
        const staticData = staticGameData();
        const key = activeChampionKey();
        const map = new Map<string, StaticSpellData>();
        if (!key || !staticData) return map;
        for (const spell of staticData.champions[key]?.spells ?? []) {
            map.set(spell.slot, spell);
        }
        return map;
    });

    const selectedChampAbilityMetaBySlot = createMemo(() => {
        const staticData = staticGameData();
        const key = activeChampionKey();
        const map = new Map<string, StaticAbilityDetail>();
        if (!key || !staticData?.abilityMeta) return map;
        const entry = staticData.abilityMeta[key];
        if (entry?.passive) map.set("P", entry.passive);
        for (const detail of entry?.spells ?? []) map.set(detail.slot, detail);
        return map;
    });

    const handleCopyPng = async () => {
        const meta = activeChampMeta();
        const res = resolvedBuild();
        const patch =
            arenaDataset()?.version ?? dataset()?.version ?? ddragonVersion();
        if (!meta || !res || !patch) return false;
        setPngBusy(true);
        try {
            return await copyArenaBuildCardPng(
                {
                    champId: meta.champId,
                    champAlias: meta.alias,
                    champName: meta.name,
                    patch,
                    ddragonVersion: ddragonVersion(),
                    tier: meta.tier,
                    baseWinrate: meta.winrate,
                    firstPlaceRate: meta.firstPlaceRate,
                    avgPlacement: meta.avgPlacement,
                    resolvedBuild: res,
                    arenaStaticData: arenaStaticData(),
                    selectedSkillMaxIdx: skillMaxIndex(),
                },
                isDesktop,
            );
        } finally {
            setPngBusy(false);
        }
    };

    const handleSavePng = async () => {
        const meta = activeChampMeta();
        const res = resolvedBuild();
        const patch =
            arenaDataset()?.version ?? dataset()?.version ?? ddragonVersion();
        if (!meta || !res || !patch) return;
        setPngBusy(true);
        try {
            await saveArenaBuildCardPng(
                {
                    champId: meta.champId,
                    champAlias: meta.alias,
                    champName: meta.name,
                    patch,
                    ddragonVersion: ddragonVersion(),
                    tier: meta.tier,
                    baseWinrate: meta.winrate,
                    firstPlaceRate: meta.firstPlaceRate,
                    avgPlacement: meta.avgPlacement,
                    resolvedBuild: res,
                    arenaStaticData: arenaStaticData(),
                    selectedSkillMaxIdx: skillMaxIndex(),
                },
                isDesktop,
            );
        } finally {
            setPngBusy(false);
        }
    };

    const renderCoreBadges = (coreBuilds: readonly CoreBuildEntry[]) => {
        if (coreBuilds.length === 0) return [];
        const row0Wr = coreBuilds[0]!.winrate;
        return coreBuilds.map((c, idx) => {
            if (idx === 0) {
                return {
                    text: "Popular",
                    classes:
                        "bg-violet-500/14 border-violet-400/35 text-violet-200",
                };
            }
            if (c.label === "HIGHEST_WR" && c.winrate > row0Wr) {
                return {
                    text: "Best WR",
                    classes:
                        "bg-emerald-500/12 border-emerald-500/25 text-emerald-400",
                };
            }
            return {
                text: `#${idx + 1}`,
                classes:
                    "bg-[#171A23] border-white/[0.08] text-zinc-400 tabular-nums",
            };
        });
    };

    return (
        <div
            class={cn(
                "w-full min-w-0 space-y-3",
                !props.embedded && "mx-auto max-w-[1320px] px-4 lg:px-5 py-3",
            )}
            onClick={(e) => {
                if (
                    !(e.target as HTMLElement).closest(
                        "[data-arena-lookup-root]",
                    )
                ) {
                    setLookupOpen(false);
                }
            }}
        >
            {/* Preview Banner when inspecting another champion inside Champ Select */}
            <Show when={props.showResetToSelf && activeChampMeta()}>
                {(meta) => (
                    <div class="rounded-lg bg-[#1E152B] border border-violet-400/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-2 text-xs text-violet-100">
                            <span class="w-2 h-2 rounded-full bg-violet-400 shrink-0" />
                            <span>
                                Previewing{" "}
                                <span class="font-semibold">{meta().name}</span>
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => props.onResetToSelf?.()}
                            class="h-7 px-2.5 rounded-md bg-[#101218] hover:bg-[#171A23] border border-white/[0.1] text-xs font-medium text-violet-200 transition-colors"
                        >
                            Reset to You
                        </button>
                    </div>
                )}
            </Show>

            {/* Top Verified Trio Switcher & Lookup Bar (standalone Builds tab) */}
            <Show when={!props.embedded}>
                <div class="rounded-xl bg-[#101218] border border-white/[0.06] px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                        <For each={trioChips()}>
                            {(chip) => {
                                const isSelected = () =>
                                    !buildTarget().lookupChampionKey &&
                                    activeChampionKey() === chip.champId;
                                return (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            clearBuildLookup();
                                            selectBuildAlly(chip.champId);
                                        }}
                                        class={cn(
                                            "h-7 inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border transition-colors min-w-0",
                                            isSelected()
                                                ? "bg-[#1E152B] border-violet-400/45 text-zinc-100"
                                                : "bg-[#171A23] border-white/[0.06] text-zinc-300 hover:bg-[#1F2430]",
                                        )}
                                    >
                                        <ChampionIcon
                                            championKey={chip.champId}
                                            size={20}
                                            class="rounded shrink-0"
                                        />
                                        <span class="text-xs font-medium whitespace-nowrap truncate">
                                            {chip.name}
                                        </span>
                                        <Show when={chip.isSelf}>
                                            <span
                                                class="w-1.5 h-1.5 rounded-full bg-violet-400 shrink-0"
                                                title="You"
                                            />
                                        </Show>
                                    </button>
                                );
                            }}
                        </For>
                        <Show
                            when={
                                phase() === "in_game" &&
                                trioChips().length > 0 &&
                                !verifiedTrio().verified
                            }
                        >
                            <span
                                class="text-[10px] text-zinc-500 px-1 cursor-default"
                                // @ts-ignore
                                use:tooltip={{
                                    content:
                                        "Teammates could not be verified unambiguously in this live phase — showing your champion only so enemies never appear as allies.",
                                }}
                            >
                                Solo-verified
                            </span>
                        </Show>
                    </div>

                    <div
                        data-arena-lookup-root
                        class="relative ml-auto shrink-0"
                    >
                        <div class="flex items-center gap-1.5 h-8 rounded-lg bg-[#171A23] border border-white/[0.11] px-2.5 focus-within:border-violet-400/50 transition-colors">
                            <Icon
                                path={magnifyingGlass}
                                class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                            />
                            <input
                                type="text"
                                value={lookupQuery()}
                                placeholder="Look up champion…"
                                onFocus={() => setLookupOpen(true)}
                                onInput={(e) => {
                                    setLookupQuery(e.currentTarget.value);
                                    setLookupOpen(true);
                                }}
                                class="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none w-32 sm:w-40 min-w-0"
                            />
                            <Show
                                when={
                                    lookupQuery() ||
                                    buildTarget().lookupChampionKey
                                }
                            >
                                <button
                                    type="button"
                                    aria-label="Clear champion lookup"
                                    onClick={() => {
                                        setLookupQuery("");
                                        clearBuildLookup();
                                        setLookupOpen(false);
                                    }}
                                    class="text-zinc-400 hover:text-zinc-200"
                                >
                                    <Icon path={xMark} class="w-3.5 h-3.5" />
                                </button>
                            </Show>
                        </div>

                        <Show
                            when={
                                lookupOpen() &&
                                filteredLookupChampions().length > 0
                            }
                        >
                            <div class="mt-1.5 absolute right-0 z-30 w-64 max-h-72 overflow-y-auto rounded-xl bg-[#171A23] border border-white/[0.11] shadow-2xl p-1.5 flex flex-col gap-0.5">
                                <For each={filteredLookupChampions()}>
                                    {(champ) => (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                selectBuildLookup(
                                                    champ.championKey,
                                                );
                                                setLookupQuery("");
                                                setLookupOpen(false);
                                            }}
                                            class="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-[#1F2430] text-left transition-colors"
                                        >
                                            <div class="flex items-center gap-2 min-w-0">
                                                <ChampionIcon
                                                    championKey={
                                                        champ.championKey
                                                    }
                                                    size={22}
                                                    class="rounded shrink-0"
                                                />
                                                <span class="text-xs text-zinc-100 truncate">
                                                    {champ.name}
                                                </span>
                                            </div>
                                            <span
                                                class={cn(
                                                    "text-[11px] font-semibold tabular-nums shrink-0",
                                                    getArenaWrClass(
                                                        champ.winrate,
                                                    ),
                                                )}
                                            >
                                                {formatPct(champ.winrate)}
                                            </span>
                                        </button>
                                    )}
                                </For>
                            </div>
                        </Show>
                    </div>
                </div>
            </Show>

            {/* Dataset Loading / Error Fail-Soft State */}
            <Show
                when={arenaItemBuilds() || resolvedBuild()}
                fallback={
                    <Show
                        when={isArenaLoading()}
                        fallback={
                            <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-8 text-center flex flex-col items-center gap-3">
                                <div>
                                    <p class="text-sm font-semibold text-zinc-200">
                                        Arena Build Data Unavailable
                                    </p>
                                    <p class="mt-1 text-xs text-zinc-400">
                                        {isArenaError()
                                            ? "Could not load Arena datasets right now. Summoner's Rift and ARAM remain unaffected."
                                            : "Select a champion once Arena datasets finish loading."}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => retryArenaDatasets()}
                                    class="px-3.5 py-1.5 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.11] text-xs font-medium text-zinc-100 transition-colors"
                                >
                                    Retry
                                </button>
                            </div>
                        }
                    >
                        <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-8 flex flex-col items-center gap-2 text-zinc-400">
                            <LoadingIcon class="animate-spin h-6 w-6 text-violet-400" />
                            <p class="text-xs">Loading Arena builds…</p>
                        </div>
                    </Show>
                }
            >
                <Show when={activeChampMeta()}>
                    {(meta) => (
                        <>
                            {/* Compact Champion Context Header */}
                            <div class="rounded-xl bg-[#101218] border border-white/[0.06] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                                <div class="flex items-center gap-2.5 min-w-0">
                                    <ChampionIcon
                                        championKey={meta().champId}
                                        size={34}
                                        class="rounded-md shrink-0"
                                    />
                                    <div class="min-w-0">
                                        <div class="flex items-center gap-2 flex-wrap">
                                            <h2 class="text-sm font-semibold text-zinc-100 truncate">
                                                {meta().name}
                                            </h2>
                                            <span class="px-1.5 py-0.5 rounded bg-[#1E152B] border border-violet-400/35 text-[10px] font-medium text-violet-200 leading-none">
                                                ARENA
                                            </span>
                                            <Show when={meta().tier}>
                                                <span
                                                    class={cn(
                                                        "px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none",
                                                        getTierBadgeClasses(
                                                            meta().tier,
                                                        ),
                                                    )}
                                                >
                                                    {meta().tier}
                                                </span>
                                            </Show>
                                            <span
                                                class={cn(
                                                    "text-xs font-semibold tabular-nums leading-none",
                                                    getArenaWrClass(
                                                        meta().winrate,
                                                    ),
                                                )}
                                            >
                                                {formatPct(meta().winrate)} Top-3
                                            </span>
                                            <Show
                                                when={
                                                    meta().firstPlaceRate !==
                                                    undefined
                                                }
                                            >
                                                <span class="text-xs text-zinc-400 tabular-nums leading-none">
                                                    {formatPct(
                                                        meta().firstPlaceRate!,
                                                    )}{" "}
                                                    1st
                                                </span>
                                            </Show>
                                            <Show
                                                when={
                                                    meta().avgPlacement !==
                                                    undefined
                                                }
                                            >
                                                <span class="text-xs text-zinc-400 tabular-nums leading-none">
                                                    Avg #
                                                    {meta().avgPlacement!.toFixed(
                                                        2,
                                                    )}
                                                </span>
                                            </Show>
                                        </div>
                                    </div>
                                </div>

                                <div class="flex items-center gap-1.5 ml-auto shrink-0">
                                    <Show when={resolvedBuild()}>
                                        {(res) => (
                                            <>
                                                <span class="text-xs text-zinc-400 tabular-nums px-1 whitespace-nowrap">
                                                    {formatCompactGames(
                                                        res().snapshot.games,
                                                    )}{" "}
                                                    games
                                                </span>
                                                <Show
                                                    when={res().used30DayData}
                                                >
                                                    <span
                                                        data-tooltip-delay="100"
                                                        class="px-2 py-1 rounded-md text-[11px] font-medium text-amber-300/85 bg-amber-400/10 border border-amber-400/20 leading-none whitespace-nowrap cursor-default"
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            content: () => (
                                                                <span class="block max-w-xs text-xs text-zinc-100 leading-snug">
                                                                    30D Data
                                                                    fallback
                                                                    active
                                                                    (current
                                                                    patch &lt;{" "}
                                                                    {ARENA_MIN_PATCH_GAMES}{" "}
                                                                    games).
                                                                </span>
                                                            ),
                                                        }}
                                                    >
                                                        30D Data
                                                    </span>
                                                </Show>
                                            </>
                                        )}
                                    </Show>
                                    <CopyPngButton
                                        onCopy={() => handleCopyPng()}
                                        disabled={!resolvedBuild() || pngBusy()}
                                    />
                                    <SavePngButton
                                        onSave={() => handleSavePng()}
                                        disabled={!resolvedBuild() || pngBusy()}
                                    />
                                </div>
                            </div>

                            <Show when={resolvedBuild()}>
                                {(res) => (
                                    <div class="space-y-3 min-w-0">
                                        {/* 1. HERO: Augment Blitz-Search */}
                                        <section class="rounded-xl bg-[#101218] border border-white/[0.08] p-3.5 space-y-3">
                                            <div class="flex flex-wrap items-center justify-between gap-2.5">
                                                <div class="flex items-center gap-2">
                                                    <h3 class="text-xs font-semibold text-zinc-100 uppercase tracking-wider">
                                                        Augment Blitz-Search
                                                    </h3>
                                                    <span class="text-[11px] text-zinc-500 tabular-nums">
                                                        {
                                                            filteredAugments()
                                                                .length
                                                        }{" "}
                                                        augments
                                                    </span>
                                                    <InfoTooltip
                                                        placement="right"
                                                        content={
                                                            <div class="max-w-xs text-xs text-zinc-200 leading-snug">
                                                                Type to compare
                                                                your 3 offered
                                                                Augments in 2
                                                                seconds. Press{" "}
                                                                <span class="text-zinc-100 font-medium">
                                                                    /
                                                                </span>{" "}
                                                                or{" "}
                                                                <span class="text-zinc-100 font-medium">
                                                                    Ctrl+K
                                                                </span>{" "}
                                                                to focus.
                                                            </div>
                                                        }
                                                    />
                                                </div>

                                                <div class="flex flex-wrap items-center gap-1.5">
                                                    <For each={RARITY_CHIPS}>
                                                        {(chip) => {
                                                            const active = () =>
                                                                arenaAugmentRarity() ===
                                                                chip.value;
                                                            return (
                                                                <button
                                                                    type="button"
                                                                    aria-pressed={active()}
                                                                    onClick={() =>
                                                                        setArenaAugmentRarity(
                                                                            chip.value,
                                                                        )
                                                                    }
                                                                    class={cn(
                                                                        "h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer",
                                                                        active()
                                                                            ? chip.activeClass
                                                                            : "bg-[#171A23] border-white/[0.06] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]",
                                                                    )}
                                                                >
                                                                    {chip.label}
                                                                </button>
                                                            );
                                                        }}
                                                    </For>

                                                    <div class="h-7 inline-flex items-center p-0.5 rounded-md bg-[#0C0E14] border border-white/[0.06] gap-0.5 ml-1">
                                                        <For
                                                            each={
                                                                [
                                                                    [
                                                                        "winrate",
                                                                        "WR",
                                                                    ],
                                                                    [
                                                                        "delta",
                                                                        "Δ",
                                                                    ],
                                                                    [
                                                                        "pickrate",
                                                                        "PR",
                                                                    ],
                                                                ] as const
                                                            }
                                                        >
                                                            {([val, lbl]) => (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setArenaAugmentSort(
                                                                            val,
                                                                        )
                                                                    }
                                                                    class={cn(
                                                                        "h-[22px] px-2 rounded-[4px] text-[10px] font-semibold transition-colors cursor-pointer",
                                                                        arenaAugmentSort() ===
                                                                            val
                                                                            ? "bg-[#1F2430] text-zinc-100"
                                                                            : "text-zinc-500 hover:text-zinc-300",
                                                                    )}
                                                                >
                                                                    {lbl}
                                                                </button>
                                                            )}
                                                        </For>
                                                    </div>
                                                </div>
                                            </div>

                                            <div class="flex items-center gap-2 h-9 rounded-lg bg-[#171A23] border border-white/[0.11] focus-within:border-violet-400/55 px-3 transition-colors">
                                                <Icon
                                                    path={magnifyingGlass}
                                                    class="w-4 h-4 text-zinc-400 shrink-0"
                                                />
                                                <input
                                                    ref={augmentSearchEl}
                                                    type="text"
                                                    value={arenaAugmentQuery()}
                                                    onInput={(e) =>
                                                        setArenaAugmentQuery(
                                                            e.currentTarget
                                                                .value,
                                                        )
                                                    }
                                                    placeholder="Search Augment name or effect (e.g. Blade Waltz, Goliath, crit)…"
                                                    class="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none flex-1 min-w-0"
                                                />
                                                <Show
                                                    when={
                                                        arenaAugmentQuery()
                                                            .length > 0
                                                    }
                                                >
                                                    <button
                                                        type="button"
                                                        aria-label="Clear augment search"
                                                        onClick={() =>
                                                            setArenaAugmentQuery(
                                                                "",
                                                            )
                                                        }
                                                        class="p-0.5 rounded text-zinc-400 hover:text-zinc-100 transition shrink-0"
                                                    >
                                                        <Icon
                                                            path={xMark}
                                                            class="w-3.5 h-3.5"
                                                        />
                                                    </button>
                                                </Show>
                                            </div>

                                            <Show
                                                when={
                                                    displayedAugments().length >
                                                    0
                                                }
                                                fallback={
                                                    <div class="py-6 text-center text-xs text-zinc-500">
                                                        No matching Augments for
                                                        current filter.
                                                    </div>
                                                }
                                            >
                                                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                                    <For
                                                        each={displayedAugments()}
                                                    >
                                                        {(aug) => (
                                                            <div
                                                                data-tooltip-delay="100"
                                                                class={cn(
                                                                    "rounded-lg border px-2.5 py-2 flex items-center gap-2.5 min-w-0 transition-colors cursor-default",
                                                                    RARITY_CARD_STYLES[
                                                                        aug
                                                                            .rarity
                                                                    ] ??
                                                                        RARITY_CARD_STYLES.silver,
                                                                )}
                                                                // @ts-ignore
                                                                use:tooltip={{
                                                                    variant:
                                                                        "rich",
                                                                    placement:
                                                                        "top",
                                                                    content:
                                                                        () => (
                                                                            <ArenaAugmentRichTooltipContent
                                                                                name={
                                                                                    aug.name
                                                                                }
                                                                                rarity={
                                                                                    aug.rarity
                                                                                }
                                                                                iconUrl={
                                                                                    aug.iconUrl
                                                                                }
                                                                                description={
                                                                                    aug.description
                                                                                }
                                                                                winrate={
                                                                                    aug.winrate
                                                                                }
                                                                                delta={
                                                                                    aug.delta
                                                                                }
                                                                                pickrate={
                                                                                    aug.pickrate
                                                                                }
                                                                                games={
                                                                                    aug.games
                                                                                }
                                                                                slots={
                                                                                    aug.slots
                                                                                }
                                                                            />
                                                                        ),
                                                                }}
                                                            >
                                                                <AugmentIcon
                                                                    iconUrl={
                                                                        aug.iconUrl
                                                                    }
                                                                    name={
                                                                        aug.name
                                                                    }
                                                                    rarity={
                                                                        aug.rarity
                                                                    }
                                                                />
                                                                <div class="min-w-0 flex-1">
                                                                    <div class="flex items-center gap-1.5 min-w-0">
                                                                        <span
                                                                            class={cn(
                                                                                "w-1.5 h-1.5 rounded-full shrink-0",
                                                                                RARITY_DOT_STYLES[
                                                                                    aug
                                                                                        .rarity
                                                                                ] ??
                                                                                    RARITY_DOT_STYLES.silver,
                                                                            )}
                                                                        />
                                                                        <span class="text-xs font-medium text-zinc-100 truncate">
                                                                            {
                                                                                aug.name
                                                                            }
                                                                        </span>
                                                                    </div>
                                                                    <div class="flex items-center gap-1.5 mt-0.5 text-[10px] text-zinc-400 tabular-nums">
                                                                        <span>
                                                                            {formatPct(
                                                                                aug.pickrate,
                                                                            )}{" "}
                                                                            PR
                                                                        </span>
                                                                        <span>
                                                                            ·
                                                                        </span>
                                                                        <span>
                                                                            {formatCompactGames(
                                                                                aug.games,
                                                                            )}
                                                                        </span>
                                                                    </div>
                                                                </div>
                                                                <div class="text-right tabular-nums leading-tight shrink-0">
                                                                    <div
                                                                        class={cn(
                                                                            "text-xs font-semibold",
                                                                            getArenaWrClass(
                                                                                aug.winrate,
                                                                            ),
                                                                        )}
                                                                    >
                                                                        {formatPct(
                                                                            aug.winrate,
                                                                        )}
                                                                    </div>
                                                                    <div
                                                                        class={cn(
                                                                            "text-[10px] font-medium",
                                                                            getDeltaClass(
                                                                                aug.delta,
                                                                            ),
                                                                        )}
                                                                    >
                                                                        {formatSignedDeltaPct(
                                                                            aug.delta,
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </For>
                                                </div>

                                                <Show
                                                    when={
                                                        !arenaAugmentQuery().trim() &&
                                                        filteredAugments()
                                                            .length > 18
                                                    }
                                                >
                                                    <div class="flex justify-center pt-1">
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setShowAllAugments(
                                                                    (v) => !v,
                                                                )
                                                            }
                                                            class="h-7 px-3 rounded-md bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-[11px] font-medium text-zinc-300 transition-colors cursor-pointer"
                                                        >
                                                            {showAllAugments()
                                                                ? "Show Top 18"
                                                                : `Show All (${filteredAugments().length})`}
                                                        </button>
                                                    </div>
                                                </Show>
                                            </Show>
                                        </section>

                                        {/* 2. Prismatic Items (Anvil Decisions) */}
                                        <Show
                                            when={
                                                res().snapshot.prismatics
                                                    .length > 0
                                            }
                                        >
                                            <section class="rounded-xl bg-[#101218] border border-violet-400/18 p-3.5 space-y-2.5">
                                                <div class="flex flex-wrap items-center justify-between gap-2">
                                                    <div class="flex items-center gap-2">
                                                        <h3 class="text-xs font-semibold text-violet-200 uppercase tracking-wider">
                                                            Prismatic Items
                                                        </h3>
                                                        <span class="text-[11px] text-zinc-500 tabular-nums">
                                                            {
                                                                filteredPrismatics()
                                                                    .length
                                                            }{" "}
                                                            items
                                                        </span>
                                                    </div>

                                                    <div class="flex items-center gap-1.5 h-7 rounded-md bg-[#171A23] border border-white/[0.09] focus-within:border-violet-400/50 px-2 transition-colors w-full sm:w-56">
                                                        <Icon
                                                            path={magnifyingGlass}
                                                            class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                                        />
                                                        <input
                                                            type="text"
                                                            value={arenaPrismaticQuery()}
                                                            onInput={(e) =>
                                                                setArenaPrismaticQuery(
                                                                    e
                                                                        .currentTarget
                                                                        .value,
                                                                )
                                                            }
                                                            placeholder="Filter prismatic anvil…"
                                                            class="bg-transparent text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none flex-1 min-w-0"
                                                        />
                                                        <Show
                                                            when={
                                                                arenaPrismaticQuery()
                                                                    .length > 0
                                                            }
                                                        >
                                                            <button
                                                                type="button"
                                                                aria-label="Clear prismatic search"
                                                                onClick={() =>
                                                                    setArenaPrismaticQuery(
                                                                        "",
                                                                    )
                                                                }
                                                                class="text-zinc-400 hover:text-zinc-100"
                                                            >
                                                                <Icon
                                                                    path={xMark}
                                                                    class="w-3 h-3"
                                                                />
                                                            </button>
                                                        </Show>
                                                    </div>
                                                </div>

                                                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                                                    <For
                                                        each={displayedPrismatics()}
                                                    >
                                                        {(item) => {
                                                            const itemName =
                                                                () =>
                                                                    arenaItemMeta()[
                                                                        item
                                                                            .itemId
                                                                    ]?.name ??
                                                                    `Item ${item.itemId}`;
                                                            const delta = () =>
                                                                item.winrate -
                                                                meta().winrate;
                                                            return (
                                                                <div class="rounded-lg bg-[#151220] border border-violet-400/18 hover:border-violet-400/40 px-2.5 py-2 flex items-center gap-2 min-w-0 transition-colors">
                                                                    <ArenaItemIcon
                                                                        itemId={
                                                                            item.itemId
                                                                        }
                                                                        inventoryIds={activeInventoryIds()}
                                                                        itemMeta={arenaItemMeta()}
                                                                        ddragonVersion={ddragonVersion()}
                                                                        sizeClass="w-8 h-8"
                                                                    />
                                                                    <div class="min-w-0 flex-1">
                                                                        <div class="text-xs font-medium text-zinc-100 truncate">
                                                                            {itemName()}
                                                                        </div>
                                                                        <div class="text-[10px] text-zinc-400 tabular-nums">
                                                                            {formatPct(
                                                                                item.pickrate,
                                                                            )}{" "}
                                                                            PR ·{" "}
                                                                            <span
                                                                                class={getDeltaClass(
                                                                                    delta(),
                                                                                )}
                                                                            >
                                                                                {formatSignedDeltaPct(
                                                                                    delta(),
                                                                                )}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                    <span
                                                                        class={cn(
                                                                            "text-xs font-semibold tabular-nums shrink-0",
                                                                            getArenaWrClass(
                                                                                item.winrate,
                                                                            ),
                                                                        )}
                                                                    >
                                                                        {formatPct(
                                                                            item.winrate,
                                                                        )}
                                                                    </span>
                                                                </div>
                                                            );
                                                        }}
                                                    </For>
                                                </div>

                                                <Show
                                                    when={
                                                        !arenaPrismaticQuery().trim() &&
                                                        filteredPrismatics()
                                                            .length > 12
                                                    }
                                                >
                                                    <div class="flex justify-center pt-0.5">
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setShowAllPrismatics(
                                                                    (v) => !v,
                                                                )
                                                            }
                                                            class="h-7 px-3 rounded-md bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-[11px] font-medium text-zinc-300 transition-colors cursor-pointer"
                                                        >
                                                            {showAllPrismatics()
                                                                ? "Show Top 12"
                                                                : `Show All (${filteredPrismatics().length})`}
                                                        </button>
                                                    </div>
                                                </Show>
                                            </section>
                                        </Show>

                                        {/* 3. Core Builds, Starter, Boots, Situational & Skill Order */}
                                        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start min-w-0">
                                            {/* Left: Starter, Boots, Skill Order */}
                                            <div class="lg:col-span-5 space-y-3 min-w-0">
                                                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                                                    <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-3 flex flex-col gap-2 min-w-0">
                                                        <span class="text-xs font-semibold text-zinc-300">
                                                            Starter &amp; Anvils
                                                        </span>
                                                        <Show
                                                            when={
                                                                res().snapshot
                                                                    .starters
                                                                    .length > 0
                                                            }
                                                            fallback={
                                                                <span class="text-xs text-zinc-500">
                                                                    —
                                                                </span>
                                                            }
                                                        >
                                                            <div class="flex flex-col gap-1.5">
                                                                <For
                                                                    each={res().snapshot.starters.slice(
                                                                        0,
                                                                        4,
                                                                    )}
                                                                >
                                                                    {(st) => (
                                                                        <div class="flex items-center justify-between gap-2 min-w-0">
                                                                            <div class="flex items-center gap-2 min-w-0">
                                                                                <ArenaItemIcon
                                                                                    itemId={
                                                                                        st
                                                                                            .itemIds[0]!
                                                                                    }
                                                                                    inventoryIds={activeInventoryIds()}
                                                                                    itemMeta={arenaItemMeta()}
                                                                                    ddragonVersion={ddragonVersion()}
                                                                                    sizeClass="w-8 h-8"
                                                                                />
                                                                                <span class="text-xs text-zinc-200 truncate">
                                                                                    {arenaItemMeta()[
                                                                                        st
                                                                                            .itemIds[0]!
                                                                                    ]
                                                                                        ?.name ??
                                                                                        st
                                                                                            .itemIds[0]}
                                                                                </span>
                                                                            </div>
                                                                            <div class="text-right tabular-nums leading-tight shrink-0">
                                                                                <div
                                                                                    class={cn(
                                                                                        "text-xs font-semibold",
                                                                                        getArenaWrClass(
                                                                                            st.winrate,
                                                                                        ),
                                                                                    )}
                                                                                >
                                                                                    {formatPct(
                                                                                        st.winrate,
                                                                                    )}
                                                                                </div>
                                                                                <div class="text-[10px] text-zinc-400">
                                                                                    {formatPct(
                                                                                        st.pickrate,
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        </div>
                                                                    )}
                                                                </For>
                                                            </div>
                                                        </Show>
                                                    </div>

                                                    <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-3 flex flex-col gap-2 min-w-0">
                                                        <span class="text-xs font-semibold text-zinc-300">
                                                            Boots
                                                        </span>
                                                        <Show
                                                            when={
                                                                res().snapshot
                                                                    .boots
                                                                    .length > 0
                                                            }
                                                            fallback={
                                                                <span class="text-xs text-zinc-500">
                                                                    —
                                                                </span>
                                                            }
                                                        >
                                                            <div class="flex flex-col gap-1.5">
                                                                <For
                                                                    each={res().snapshot.boots.slice(
                                                                        0,
                                                                        4,
                                                                    )}
                                                                >
                                                                    {(boot) => (
                                                                        <div class="flex items-center justify-between gap-2 min-w-0">
                                                                            <div class="flex items-center gap-2 min-w-0">
                                                                                <ArenaItemIcon
                                                                                    itemId={
                                                                                        boot.itemId
                                                                                    }
                                                                                    inventoryIds={activeInventoryIds()}
                                                                                    itemMeta={arenaItemMeta()}
                                                                                    ddragonVersion={ddragonVersion()}
                                                                                    sizeClass="w-8 h-8"
                                                                                />
                                                                                <span class="text-xs text-zinc-200 truncate">
                                                                                    {arenaItemMeta()[
                                                                                        boot
                                                                                            .itemId
                                                                                    ]
                                                                                        ?.name ??
                                                                                        boot.itemId}
                                                                                </span>
                                                                            </div>
                                                                            <div class="text-right tabular-nums leading-tight shrink-0">
                                                                                <div
                                                                                    class={cn(
                                                                                        "text-xs font-semibold",
                                                                                        getArenaWrClass(
                                                                                            boot.winrate,
                                                                                        ),
                                                                                    )}
                                                                                >
                                                                                    {formatPct(
                                                                                        boot.winrate,
                                                                                    )}
                                                                                </div>
                                                                                <div class="text-[10px] text-zinc-400">
                                                                                    {formatPct(
                                                                                        boot.pickrate,
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        </div>
                                                                    )}
                                                                </For>
                                                            </div>
                                                        </Show>
                                                    </div>
                                                </div>

                                                {/* Skill Order (strictly NO SR static fallback) */}
                                                {(() => {
                                                    const skillView =
                                                        createMemo(() =>
                                                            resolveActiveSkillOrderView(
                                                                {
                                                                    earlySkillOrder:
                                                                        res()
                                                                            .snapshot
                                                                            .earlySkillOrder,
                                                                    skillMaxOrders:
                                                                        res()
                                                                            .snapshot
                                                                            .skillMaxOrders,
                                                                    selectedIndex:
                                                                        skillMaxIndex(),
                                                                },
                                                            ),
                                                        );
                                                    const analysis = createMemo(
                                                        () =>
                                                            analyzeSkillOrder(
                                                                skillView()
                                                                    .activeSequence,
                                                            ),
                                                    );
                                                    const pivotLevels =
                                                        createMemo(() => {
                                                            const s =
                                                                new Set<number>();
                                                            for (const a of analysis()
                                                                .anomalies) {
                                                                for (const l of a.pivotLevels) {
                                                                    s.add(l);
                                                                }
                                                            }
                                                            return s;
                                                        });

                                                    return (
                                                        <Show
                                                            when={
                                                                skillView()
                                                                    .activeOrder ||
                                                                (skillView()
                                                                    .activeSequence
                                                                    ?.length ??
                                                                    0) > 0
                                                            }
                                                        >
                                                            <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-3.5 space-y-2.5 min-w-0">
                                                                <div class="flex flex-wrap items-center justify-between gap-2">
                                                                    <div class="flex items-center gap-2">
                                                                        <span class="text-xs font-semibold text-zinc-300">
                                                                            Skill
                                                                            Max
                                                                        </span>
                                                                        <div class="flex items-center gap-1.5">
                                                                            <For
                                                                                each={
                                                                                    skillView()
                                                                                        .activeOrder ??
                                                                                    []
                                                                                }
                                                                            >
                                                                                {(
                                                                                    slot,
                                                                                    idx,
                                                                                ) => {
                                                                                    const spell =
                                                                                        () =>
                                                                                            selectedChampSpellsBySlot().get(
                                                                                                slot,
                                                                                            );
                                                                                    const ability =
                                                                                        () =>
                                                                                            selectedChampAbilityMetaBySlot().get(
                                                                                                slot,
                                                                                            );
                                                                                    const typedSlot =
                                                                                        () =>
                                                                                            (slot ===
                                                                                                "Q" ||
                                                                                            slot ===
                                                                                                "W" ||
                                                                                            slot ===
                                                                                                "E" ||
                                                                                            slot ===
                                                                                                "R"
                                                                                                ? slot
                                                                                                : "Q") as
                                                                                                | "Q"
                                                                                                | "W"
                                                                                                | "E"
                                                                                                | "R";
                                                                                    return (
                                                                                        <>
                                                                                            <Show
                                                                                                when={
                                                                                                    idx() >
                                                                                                    0
                                                                                                }
                                                                                            >
                                                                                                <span class="text-zinc-500 text-xs">
                                                                                                    &rarr;
                                                                                                </span>
                                                                                            </Show>
                                                                                            <Show
                                                                                                when={spell()}
                                                                                                fallback={
                                                                                                    <span class="w-7 h-7 rounded-md border border-white/[0.11] bg-[#171A23] flex items-center justify-center text-xs font-semibold text-zinc-100">
                                                                                                        {
                                                                                                            slot
                                                                                                        }
                                                                                                    </span>
                                                                                                }
                                                                                            >
                                                                                                {(
                                                                                                    s,
                                                                                                ) => (
                                                                                                    <div
                                                                                                        data-tooltip-delay="100"
                                                                                                        class="relative w-7 h-7 rounded-md overflow-hidden border border-white/[0.11] bg-[#090A0E] shrink-0"
                                                                                                        // @ts-ignore
                                                                                                        use:tooltip={{
                                                                                                            variant:
                                                                                                                "rich",
                                                                                                            placement:
                                                                                                                "top",
                                                                                                            content:
                                                                                                                () => (
                                                                                                                    <AbilityRichTooltipContent
                                                                                                                        slot={typedSlot()}
                                                                                                                        name={
                                                                                                                            ability()
                                                                                                                                ?.name ??
                                                                                                                            s()
                                                                                                                                .name
                                                                                                                        }
                                                                                                                        icon={
                                                                                                                            ability()
                                                                                                                                ?.icon ??
                                                                                                                            s()
                                                                                                                                .icon
                                                                                                                        }
                                                                                                                        ddragonVersion={ddragonVersion()}
                                                                                                                        cooldownBurn={
                                                                                                                            ability()
                                                                                                                                ?.cooldownBurn
                                                                                                                        }
                                                                                                                        costBurn={
                                                                                                                            ability()
                                                                                                                                ?.costBurn
                                                                                                                        }
                                                                                                                        rangeBurn={
                                                                                                                            ability()
                                                                                                                                ?.rangeBurn
                                                                                                                        }
                                                                                                                        description={
                                                                                                                            ability()
                                                                                                                                ?.description
                                                                                                                        }
                                                                                                                    />
                                                                                                                ),
                                                                                                        }}
                                                                                                    >
                                                                                                        <img
                                                                                                            src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${s().icon}`}
                                                                                                            alt={
                                                                                                                s()
                                                                                                                    .name
                                                                                                            }
                                                                                                            class="w-full h-full object-cover"
                                                                                                        />
                                                                                                        <span class="absolute bottom-0 right-0 px-1 py-0 text-[9px] font-bold leading-tight bg-black/85 text-zinc-100 rounded-tl">
                                                                                                            {
                                                                                                                slot
                                                                                                            }
                                                                                                        </span>
                                                                                                    </div>
                                                                                                )}
                                                                                            </Show>
                                                                                        </>
                                                                                    );
                                                                                }}
                                                                            </For>
                                                                        </div>
                                                                    </div>
                                                                    <Show
                                                                        when={
                                                                            skillView()
                                                                                .activeStat
                                                                        }
                                                                    >
                                                                        {(
                                                                            stat,
                                                                        ) => (
                                                                            <span class="text-xs tabular-nums text-zinc-400">
                                                                                <span
                                                                                    class={cn(
                                                                                        "font-semibold",
                                                                                        getArenaWrClass(
                                                                                            stat()
                                                                                                .winrate,
                                                                                        ),
                                                                                    )}
                                                                                >
                                                                                    {formatPct(
                                                                                        stat()
                                                                                            .winrate,
                                                                                    )}
                                                                                </span>{" "}
                                                                                (
                                                                                {formatPct(
                                                                                    stat()
                                                                                        .pickrate,
                                                                                )}
                                                                                )
                                                                            </span>
                                                                        )}
                                                                    </Show>
                                                                </div>

                                                                <Show
                                                                    when={
                                                                        (skillView()
                                                                            .activeSequence
                                                                            ?.length ??
                                                                            0) >
                                                                        0
                                                                    }
                                                                >
                                                                    <div class="flex flex-wrap items-center gap-1.5">
                                                                        <For
                                                                            each={
                                                                                skillView()
                                                                                    .activeSequence ??
                                                                                []
                                                                            }
                                                                        >
                                                                            {(
                                                                                slot,
                                                                                idx,
                                                                            ) => {
                                                                                const lvl =
                                                                                    () =>
                                                                                        idx() +
                                                                                        1;
                                                                                return (
                                                                                    <div
                                                                                        class={cn(
                                                                                            "relative w-7 h-7 rounded-md border flex flex-col items-center justify-center leading-none tabular-nums",
                                                                                            SKILL_CHIP_STYLES[
                                                                                                slot
                                                                                            ],
                                                                                            pivotLevels().has(
                                                                                                lvl(),
                                                                                            ) &&
                                                                                                "ring-1 ring-amber-400/70",
                                                                                        )}
                                                                                    >
                                                                                        <span class="text-[8px] text-zinc-400">
                                                                                            {lvl()}
                                                                                        </span>
                                                                                        <span class="text-[11px] font-bold">
                                                                                            {
                                                                                                slot
                                                                                            }
                                                                                        </span>
                                                                                    </div>
                                                                                );
                                                                            }}
                                                                        </For>
                                                                    </div>
                                                                </Show>

                                                                <Show
                                                                    when={
                                                                        (res()
                                                                            .snapshot
                                                                            .skillMaxOrders
                                                                            ?.length ??
                                                                            0) >
                                                                        1
                                                                    }
                                                                >
                                                                    <div class="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/[0.06]">
                                                                        <span class="text-[11px] text-zinc-500">
                                                                            Alt:
                                                                        </span>
                                                                        <For
                                                                            each={
                                                                                res()
                                                                                    .snapshot
                                                                                    .skillMaxOrders
                                                                            }
                                                                        >
                                                                            {(
                                                                                order,
                                                                                idx,
                                                                            ) => (
                                                                                <Show
                                                                                    when={
                                                                                        idx() !==
                                                                                        skillView()
                                                                                            .activeIndex
                                                                                    }
                                                                                >
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() =>
                                                                                            setSkillMaxIndex(
                                                                                                idx(),
                                                                                            )
                                                                                        }
                                                                                        class="px-2 py-0.5 rounded bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-[11px] tabular-nums transition-colors cursor-pointer"
                                                                                    >
                                                                                        <For
                                                                                            each={
                                                                                                order.order
                                                                                            }
                                                                                        >
                                                                                            {(
                                                                                                s,
                                                                                                si,
                                                                                            ) => (
                                                                                                <>
                                                                                                    <Show
                                                                                                        when={
                                                                                                            si() >
                                                                                                            0
                                                                                                        }
                                                                                                    >
                                                                                                        <span class="text-zinc-500 mx-0.5">
                                                                                                            &gt;
                                                                                                        </span>
                                                                                                    </Show>
                                                                                                    <span
                                                                                                        class={
                                                                                                            SKILL_LETTER_TEXT_COLORS[
                                                                                                                s
                                                                                                            ] ??
                                                                                                            "text-zinc-200"
                                                                                                        }
                                                                                                    >
                                                                                                        {
                                                                                                            s
                                                                                                        }
                                                                                                    </span>
                                                                                                </>
                                                                                            )}
                                                                                        </For>{" "}
                                                                                        <span class="text-zinc-400">
                                                                                            {formatPct(
                                                                                                order.winrate,
                                                                                            )}
                                                                                        </span>
                                                                                    </button>
                                                                                </Show>
                                                                            )}
                                                                        </For>
                                                                    </div>
                                                                </Show>
                                                            </div>
                                                        </Show>
                                                    );
                                                })()}
                                            </div>

                                            {/* Right: Core Build Paths & Situational Items */}
                                            <div class="lg:col-span-7 space-y-3 min-w-0">
                                                <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-3.5 space-y-2 min-w-0">
                                                    <div class="flex items-center gap-1.5">
                                                        <h3 class="text-xs font-semibold text-zinc-300">
                                                            Core Build Paths
                                                        </h3>
                                                        <InfoTooltip
                                                            placement="right"
                                                            content={
                                                                <div class="max-w-xs text-xs text-zinc-200 leading-snug">
                                                                    Most common
                                                                    first 3
                                                                    Arena
                                                                    purchases
                                                                    (includes
                                                                    Round-1
                                                                    boots and
                                                                    Anvils when
                                                                    meta).
                                                                </div>
                                                            }
                                                        />
                                                    </div>
                                                    <div class="flex flex-col divide-y divide-white/[0.05]">
                                                        <For
                                                            each={res().snapshot.coreBuilds.slice(
                                                                0,
                                                                5,
                                                            )}
                                                        >
                                                            {(core, idx) => {
                                                                const badges =
                                                                    createMemo(
                                                                        () =>
                                                                            renderCoreBadges(
                                                                                res()
                                                                                    .snapshot
                                                                                    .coreBuilds,
                                                                            ),
                                                                    );
                                                                const badge =
                                                                    () =>
                                                                        badges()[
                                                                            idx()
                                                                        ]!;
                                                                return (
                                                                    <div class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-2 py-2 first:pt-0.5 last:pb-0 min-w-0">
                                                                        <div class="flex items-center gap-3 min-w-0">
                                                                            <span
                                                                                class={cn(
                                                                                    "w-20 text-center px-2 py-0.5 rounded-md text-[11px] font-medium border shrink-0 whitespace-nowrap",
                                                                                    badge()
                                                                                        .classes,
                                                                                )}
                                                                            >
                                                                                {
                                                                                    badge()
                                                                                        .text
                                                                                }
                                                                            </span>
                                                                            <div class="flex items-center gap-1.5 shrink-0">
                                                                                <For
                                                                                    each={
                                                                                        core.itemIds
                                                                                    }
                                                                                >
                                                                                    {(
                                                                                        id,
                                                                                        ii,
                                                                                    ) => (
                                                                                        <>
                                                                                            <Show
                                                                                                when={
                                                                                                    ii() >
                                                                                                    0
                                                                                                }
                                                                                            >
                                                                                                <span class="text-zinc-500 text-xs">
                                                                                                    &rarr;
                                                                                                </span>
                                                                                            </Show>
                                                                                            <ArenaItemIcon
                                                                                                itemId={
                                                                                                    id
                                                                                                }
                                                                                                inventoryIds={activeInventoryIds()}
                                                                                                itemMeta={arenaItemMeta()}
                                                                                                ddragonVersion={ddragonVersion()}
                                                                                                sizeClass="w-9 h-9"
                                                                                            />
                                                                                        </>
                                                                                    )}
                                                                                </For>
                                                                            </div>
                                                                        </div>
                                                                        <div class="flex items-center gap-4 shrink-0 ml-auto tabular-nums">
                                                                            <div class="text-right leading-tight">
                                                                                <div class="text-xs text-zinc-300">
                                                                                    {formatPct(
                                                                                        core.pickrate,
                                                                                    )}{" "}
                                                                                    PR
                                                                                </div>
                                                                                <div class="text-[10px] text-zinc-500">
                                                                                    {formatCompactGames(
                                                                                        core.games,
                                                                                    )}{" "}
                                                                                    games
                                                                                </div>
                                                                            </div>
                                                                            <div
                                                                                class={cn(
                                                                                    "text-sm font-semibold min-w-[50px] text-right",
                                                                                    getArenaWrClass(
                                                                                        core.winrate,
                                                                                    ),
                                                                                )}
                                                                            >
                                                                                {formatPct(
                                                                                    core.winrate,
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            }}
                                                        </For>
                                                    </div>
                                                </div>

                                                <Show
                                                    when={
                                                        res().snapshot
                                                            .situational
                                                            .length > 0
                                                    }
                                                >
                                                    <div class="space-y-2 min-w-0">
                                                        <h3 class="text-xs font-semibold text-zinc-300 px-0.5">
                                                            Situational &amp;
                                                            Late Items
                                                        </h3>
                                                        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                                            <For
                                                                each={res().snapshot.situational.slice(
                                                                    0,
                                                                    6,
                                                                )}
                                                            >
                                                                {(item) => (
                                                                    <div class="bg-[#101218] border border-white/[0.06] rounded-lg px-2.5 py-2 flex items-center gap-2 min-w-0">
                                                                        <ArenaItemIcon
                                                                            itemId={
                                                                                item.itemId
                                                                            }
                                                                            inventoryIds={activeInventoryIds()}
                                                                            itemMeta={arenaItemMeta()}
                                                                            ddragonVersion={ddragonVersion()}
                                                                            sizeClass="w-8 h-8 rounded-md"
                                                                        />
                                                                        <div class="min-w-0 flex-1">
                                                                            <div class="text-xs font-medium text-zinc-100 truncate">
                                                                                {arenaItemMeta()[
                                                                                    item
                                                                                        .itemId
                                                                                ]
                                                                                    ?.name ??
                                                                                    item.itemId}
                                                                            </div>
                                                                            <div class="text-[10.5px] tabular-nums flex items-center gap-1">
                                                                                <span
                                                                                    class={cn(
                                                                                        "font-medium",
                                                                                        getArenaWrClass(
                                                                                            item.winrate,
                                                                                        ),
                                                                                    )}
                                                                                >
                                                                                    {formatPct(
                                                                                        item.winrate,
                                                                                    )}
                                                                                </span>
                                                                                <span class="text-zinc-500">
                                                                                    ·
                                                                                </span>
                                                                                <span class="text-zinc-400">
                                                                                    {formatPct(
                                                                                        item.pickrate,
                                                                                    )}
                                                                                </span>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </For>
                                                        </div>
                                                    </div>
                                                </Show>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </Show>
                        </>
                    )}
                </Show>
            </Show>
        </div>
    );
};
