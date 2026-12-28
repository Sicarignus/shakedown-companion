import {
    Component,
    For,
    Show,
    createEffect,
    createMemo,
    createSignal,
    on,
} from "solid-js";
import { Icon } from "solid-heroicons";
import { lockClosed, magnifyingGlass, xMark } from "solid-heroicons/solid-mini";
import { LOW_SAMPLE_PATCH_GAMES_THRESHOLD } from "@shakedown/core/src/builds";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { ClientState, useLolClient } from "../../../contexts/LolClientContext";
import { useUser } from "../../../contexts/UserContext";
import { tooltip } from "../../../directives/tooltip";
import { useMedia } from "../../../hooks/useMedia";
import {
    applyUnownedPlacement,
    isChampionUnowned,
} from "../../../utils/unowned";
import {
    type ChampionDamageBreakdown,
    evaluateAramBenchDeltas,
    listSortedAramChampions,
    resolveAramBuild,
    resolveAramChampionStats,
} from "../../../utils/aramBench";
import { createBuildCardRenderInput } from "../../../utils/buildCardInput";
import {
    copyBuildCardPng,
    saveBuildCardPng,
} from "../../../utils/buildCardCanvas";
import { buildSelectionIdentityKey } from "../../../utils/buildSelection";
import { championMatchesSearch } from "../../../utils/search";
import { cn } from "../../../utils/style";
import { CopyPngButton, SavePngButton } from "../../common/PngActionButtons";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { LoadingIcon } from "../../icons/LoadingIcon";
import { ChampionBuildsView } from "../builds/ChampionBuildsView";
// eslint-disable-next-line
tooltip;

function formatPct(value: number, decimals = 1) {
    return `${(value * 100).toFixed(decimals)}%`;
}

function formatCompactGames(games: number) {
    if (games >= 1000) {
        return `${(games / 1000).toFixed(1)}k`;
    }
    return String(Math.max(0, Math.round(games)));
}

function formatSignedDeltaPct(delta: number) {
    const pct = delta * 100;
    if (Math.abs(pct) < 0.05) return "±0.0%";
    return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function getAramWinrateColor(winrate: number) {
    if (winrate >= 0.53) return "text-emerald-400";
    if (winrate >= 0.51) return "text-blue-400";
    if (winrate < 0.48) return "text-rose-400";
    return "text-zinc-200";
}

function getDeltaColorClass(delta: number | null) {
    if (delta === null) return "text-zinc-500";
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
    if (upper === "A" || upper === "S-") {
        return "bg-sky-500/15 border-sky-400/35 text-sky-300";
    }
    return "bg-[#171A23] border-white/[0.08] text-zinc-400";
}

function getDamageLabel(breakdown: ChampionDamageBreakdown) {
    if (breakdown.rawTotal <= 0) return "—";
    if (breakdown.dominantType === "physical") {
        return `AD ${Math.round(breakdown.physicalShare * 100)}%`;
    }
    if (breakdown.dominantType === "magic") {
        return `AP ${Math.round(breakdown.magicShare * 100)}%`;
    }
    if (breakdown.dominantType === "true") {
        return `True ${Math.round(breakdown.trueShare * 100)}%`;
    }
    return "Mix";
}

function getDamageBadgeClass(breakdown: ChampionDamageBreakdown) {
    if (breakdown.dominantType === "physical") {
        return "text-amber-300 border-amber-400/25 bg-amber-500/10";
    }
    if (breakdown.dominantType === "magic") {
        return "text-indigo-300 border-indigo-400/25 bg-indigo-500/10";
    }
    return "text-zinc-300 border-white/[0.08] bg-[#171A23]";
}

export const AramDraftView: Component = () => {
    const {
        dataset,
        staticGameData,
        aramDataset,
        aramDataset30Days,
        aramItemBuilds,
        isAramLoading,
        isAramError,
        isStaticGameDataError,
        retryAramDatasets,
        retryStaticGameData,
    } = useDataset();
    const { isDesktop, isMobileLayout } = useMedia();
    const { config } = useUser();
    const {
        allyTeam,
        ownedChampions,
        autoSelfChampionKey,
        buildTarget,
        selectBuildLookup,
        clearBuildLookup,
        resetBuildState,
        buildSelection,
        syncBuildSelectionIdentity,
        selectBuildRunePage,
        selectBuildSummoner,
        selectBuildSkillMax,
    } = useDraft();
    const {
        clientState,
        benchEnabled,
        benchChampions,
        localPlayerSlotIndex,
    } = useLolClient();

    const [searchQuery, setSearchQuery] = createSignal("");
    const [pngBusy, setPngBusy] = createSignal(false);
    const selectedRunePage = () => buildSelection().selectedRunePage;
    const selectedSummoner = () => buildSelection().selectedSummoner;
    const selectedSkillMaxIndex = () => buildSelection().selectedSkillMaxIndex;

    const allyChampKeys = createMemo(() =>
        allyTeam.map((slot) => slot.championKey),
    );
    const hasAllyLobby = createMemo(
        () =>
            clientState() === ClientState.InChampSelect ||
            allyTeam.some((p) => p.championKey !== undefined),
    );

    const selfChampionKey = createMemo(() => {
        const idx = localPlayerSlotIndex();
        if (idx >= 0 && allyTeam[idx]?.championKey) {
            return allyTeam[idx]!.championKey;
        }
        return (
            autoSelfChampionKey() ??
            allyTeam.find((p) => p.championKey !== undefined)?.championKey
        );
    });

    // Auto-sync on Pick/Roll/Swap: whenever own champion changes in Champ Select,
    // immediately clear any manual ally/bench preview and snap to the new own champion.
    createEffect(
        on(
            () => (hasAllyLobby() ? selfChampionKey() : undefined),
            () => {
                if (!hasAllyLobby()) return;
                clearBuildLookup();
            },
            { defer: true },
        ),
    );

    const effectiveLocalSlotIndex = createMemo(() => {
        const idx = localPlayerSlotIndex();
        if (idx >= 0) return idx;
        const selfKey = selfChampionKey();
        if (!selfKey) return -1;
        return allyTeam.findIndex((p) => p.championKey === selfKey);
    });

    const benchEvaluation = createMemo(() =>
        evaluateAramBenchDeltas({
            benchChampions: benchChampions(),
            allyChampKeys: allyChampKeys(),
            localPlayerSlotIndex: effectiveLocalSlotIndex(),
            aramDataset: aramDataset(),
            aramDataset30Days: aramDataset30Days(),
        }),
    );

    const allSortedChampions = createMemo(() =>
        listSortedAramChampions(aramDataset(), aramDataset30Days()),
    );

    const filteredChampions = createMemo(() => {
        const query = searchQuery().trim();
        const all = allSortedChampions();
        const matched = query
            ? all.filter((champ) =>
                  championMatchesSearch(
                      { name: champ.name, id: champ.id },
                      query,
                  ),
              )
            : all;
        return applyUnownedPlacement(
            matched,
            ownedChampions(),
            config.unownedPlacement,
        );
    });

    const hasAnyAramStats = () =>
        Object.keys(aramDataset()?.championData ?? {}).length > 0 ||
        Object.keys(aramDataset30Days()?.championData ?? {}).length > 0;

    const previewChampionKey = createMemo(() => buildTarget().lookupChampionKey);

    const activeChampionKey = createMemo(() => {
        if (hasAllyLobby()) {
            const preview = previewChampionKey();
            if (preview) return preview;
            return selfChampionKey();
        }
        const lookup = previewChampionKey();
        if (
            lookup &&
            (aramDataset()?.championData[lookup] ||
                aramDataset30Days()?.championData[lookup] ||
                aramItemBuilds()?.builds[lookup] ||
                dataset()?.championData[lookup])
        ) {
            return lookup;
        }
        return allSortedChampions()[0]?.championKey;
    });

    const isManualPreviewInLobby = createMemo(
        () =>
            hasAllyLobby() &&
            previewChampionKey() !== undefined &&
            previewChampionKey() !== selfChampionKey(),
    );

    const aramIdentityKey = createMemo(() =>
        buildSelectionIdentityKey("aram", activeChampionKey(), null),
    );

    // Sync persistent selection identity whenever displayed champion changes.
    createEffect(() => {
        syncBuildSelectionIdentity(aramIdentityKey());
    });

    const activeChampionMeta = createMemo(() => {
        const key = activeChampionKey();
        if (!key) return undefined;
        const resolved = resolveAramChampionStats(
            key,
            aramDataset(),
            aramDataset30Days(),
        );
        const staticChamp = staticGameData()?.champions[key];
        const srChamp = dataset()?.championData[key];
        const name = resolved?.stats.name ?? srChamp?.name ?? key;
        const alias = staticChamp?.alias ?? resolved?.stats.id ?? srChamp?.id ?? key;
        return {
            champId: key,
            name,
            alias,
            tier: resolved?.stats.tier,
            winrate: resolved?.stats.winrate,
            used30DayStats: resolved?.used30DayData ?? false,
        };
    });

    const resolvedBuild = createMemo(() => {
        const key = activeChampionKey();
        if (!key) return null;
        return resolveAramBuild(aramItemBuilds()?.builds, key, {
            use30DayStabilize: true,
        });
    });

    const ddragonVersion = () =>
        staticGameData()?.ddragonVersion ??
        aramItemBuilds()?.ddragonVersion ??
        aramDataset()?.version ??
        dataset()?.version ??
        "";

    const buildCardExportInput = () => {
        const meta = activeChampionMeta();
        const res = resolvedBuild();
        const activePatch =
            aramDataset()?.version ?? dataset()?.version ?? ddragonVersion();
        if (!meta || !res || !activePatch) return undefined;

        return createBuildCardRenderInput({
            champId: meta.champId,
            champAlias: meta.alias,
            champName: meta.name,
            role: null,
            modeLabel: "ARAM",
            patch: activePatch,
            ddragonVersion: ddragonVersion(),
            resolvedBuild: res,
            staticGameData: staticGameData(),
            selectedRunePage: selectedRunePage(),
            selectedSummoner: selectedSummoner(),
            selectedSkillMaxIndex: selectedSkillMaxIndex(),
            fallbackSkillOrder: undefined,
        });
    };

    const handleCopyBuildPng = async (): Promise<boolean> => {
        const input = buildCardExportInput();
        if (!input) return false;
        setPngBusy(true);
        try {
            return await copyBuildCardPng(input, isDesktop);
        } finally {
            setPngBusy(false);
        }
    };

    const handleSaveBuildPng = async () => {
        const input = buildCardExportInput();
        if (!input) return;
        setPngBusy(true);
        try {
            await saveBuildCardPng(input, isDesktop);
        } finally {
            setPngBusy(false);
        }
    };

    const renderBuildHeaderAndContent = () => (
        <Show
            when={activeChampionMeta()}
            fallback={
                <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-8 text-center">
                    <p class="text-sm font-semibold text-zinc-200">
                        Select a Champion
                    </p>
                    <p class="mt-1 text-xs text-zinc-400">
                        Pick any champion to view ARAM runes, Snowball/spells,
                        starters, and core item paths.
                    </p>
                </div>
            }
        >
            {(meta) => (
                <div class="space-y-3 min-w-0">
                    {/* Preview Chip (Zustand A when inspecting Ally or Bench pick) */}
                    <Show when={isManualPreviewInLobby()}>
                        <div class="rounded-lg bg-[#142033] border border-sky-400/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                            <div class="flex items-center gap-2 text-xs text-sky-100">
                                <span class="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
                                <span>
                                    Previewing{" "}
                                    <span class="font-semibold">
                                        {meta().name}
                                    </span>
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => resetBuildState()}
                                class="h-7 px-2.5 rounded-md bg-[#101218] hover:bg-[#171A23] border border-white/[0.1] text-xs font-medium text-sky-200 transition-colors"
                            >
                                Reset to You
                            </button>
                        </div>
                    </Show>

                    {/* Compact Build Context Header */}
                    <div class="rounded-xl bg-[#101218] border border-white/[0.06] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                        <div class="flex items-center gap-2.5 min-w-0">
                            <ChampionIcon
                                championKey={meta().champId}
                                size={32}
                                class="rounded-md shrink-0"
                            />
                            <div class="min-w-0">
                                <div class="flex items-center gap-2 flex-wrap">
                                    <h2 class="text-sm font-semibold text-zinc-100 truncate">
                                        {meta().name}
                                    </h2>
                                    <span class="px-1.5 py-0.5 rounded bg-[#142033] border border-sky-400/35 text-[10px] font-medium text-sky-200 leading-none">
                                        ARAM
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
                                    <Show when={meta().winrate !== undefined}>
                                        <span
                                            class={cn(
                                                "text-xs font-semibold tabular-nums leading-none",
                                                getAramWinrateColor(
                                                    meta().winrate!,
                                                ),
                                            )}
                                        >
                                            {formatPct(meta().winrate!)} WR
                                        </span>
                                    </Show>
                                </div>
                            </div>
                        </div>

                        <div class="flex items-center gap-1.5 ml-auto shrink-0">
                            <Show when={resolvedBuild()}>
                                {(res) => (
                                    <>
                                        <span
                                            class="text-xs text-zinc-400 tabular-nums px-1 whitespace-nowrap cursor-default"
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () =>
                                                    `${res().snapshot.games.toLocaleString()} ARAM matches analyzed`,
                                            }}
                                        >
                                            {formatCompactGames(
                                                res().snapshot.games,
                                            )}{" "}
                                            games
                                        </span>

                                        <Show when={res().used30DayData}>
                                            <span
                                                data-tooltip-delay="100"
                                                class="px-2 py-1 rounded-md text-[11px] font-medium text-amber-300/85 bg-amber-400/10 border border-amber-400/20 leading-none whitespace-nowrap cursor-default"
                                                // @ts-ignore
                                                use:tooltip={{
                                                    placement: "top",
                                                    content: () => (
                                                        <span class="block max-w-xs text-xs text-zinc-100 leading-snug">
                                                            30D Data fallback
                                                            active (current
                                                            patch &lt;{" "}
                                                            {LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString()}{" "}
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
                                onCopy={() => handleCopyBuildPng()}
                                disabled={!resolvedBuild() || pngBusy()}
                            />
                            <SavePngButton
                                onSave={() => handleSaveBuildPng()}
                                disabled={!resolvedBuild() || pngBusy()}
                            />
                        </div>
                    </div>

                    <ChampionBuildsView
                        mode="champ_select"
                        champId={meta().champId}
                        displayedRole={null}
                        resolvedBuild={resolvedBuild()}
                        selectedRunePage={selectedRunePage()}
                        onSelectRunePage={selectBuildRunePage}
                        selectedSummoner={selectedSummoner()}
                        onSelectSummoner={selectBuildSummoner}
                        selectedSkillMaxIndex={selectedSkillMaxIndex()}
                        onSelectSkillMaxIndex={selectBuildSkillMax}
                        isAram={true}
                        disableStaticSkillFallback={true}
                        buildsDatasetAvailable={Boolean(aramItemBuilds())}
                        buildsLoading={isAramLoading()}
                        onRetryBuilds={retryAramDatasets}
                        staticDataError={isStaticGameDataError()}
                        onRetryStaticData={retryStaticGameData}
                    />
                </div>
            )}
        </Show>
    );

    const mobileAllySummary = createMemo(() => {
        const primary = aramDataset();
        const fallback30 = aramDataset30Days();
        const srChamps = dataset()?.championData;
        const selfKey = selfChampionKey();

        return allyTeam
            .map((pick, index) => {
                if (!pick.championKey) return undefined;
                const key = pick.championKey;
                const resolved = resolveAramChampionStats(
                    key,
                    primary,
                    fallback30,
                );
                return {
                    index,
                    championKey: key,
                    name: resolved?.stats.name ?? srChamps?.[key]?.name ?? key,
                    isSelf:
                        localPlayerSlotIndex() === index ||
                        (localPlayerSlotIndex() === -1 && selfKey === key),
                };
            })
            .filter((p): p is NonNullable<typeof p> => p !== undefined);
    });

    return (
        <Show
            when={hasAllyLobby()}
            fallback={
                /* Zustand C: Manueller ARAM-Modus — Split-View (WR-Liste links, volles ARAM-Build rechts) */
                <Show
                    when={hasAnyAramStats() || aramItemBuilds()}
                    fallback={
                        <div class="flex-1 min-h-full flex items-center justify-center p-6">
                            <Show
                                when={isAramLoading()}
                                fallback={
                                    <div class="bg-[#101218] border border-white/[0.06] rounded-xl px-6 py-10 text-center max-w-lg w-full">
                                        <div class="text-sm font-semibold text-zinc-200">
                                            ARAM Dataset Unavailable
                                        </div>
                                        <p class="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                                            {isAramError()
                                                ? "Could not load Classic ARAM dataset files right now. Summoner's Rift remains unaffected."
                                                : "Classic ARAM statistics have not loaded yet."}
                                        </p>
                                    </div>
                                }
                            >
                                <div class="flex flex-col items-center gap-3 text-zinc-400">
                                    <LoadingIcon class="animate-spin h-8 w-8" />
                                    <span class="text-xs font-medium">
                                        Loading Classic ARAM data…
                                    </span>
                                </div>
                            </Show>
                        </div>
                    }
                >
                    <div class="flex-1 min-h-0 h-full flex flex-col lg:flex-row overflow-hidden">
                        {/* Linke Spalte: Durchsuchbare, nach ARAM-WR sortierte Champion-Liste */}
                        <aside class="w-full lg:w-[310px] xl:w-[340px] shrink-0 bg-[#101218] border-b lg:border-b-0 lg:border-r border-white/[0.06] flex flex-col max-h-[290px] lg:max-h-none lg:h-full overflow-hidden">
                            <div class="p-3 border-b border-white/[0.06] space-y-2.5 shrink-0">
                                <div class="flex items-center justify-between gap-2">
                                    <div class="flex items-center gap-2">
                                        <span class="px-1.5 py-0.5 rounded bg-[#142033] border border-sky-400/35 text-[10px] font-medium text-sky-200 leading-none">
                                            ARAM
                                        </span>
                                        <h2 class="text-xs font-semibold text-zinc-100 uppercase tracking-wider">
                                            Tier List
                                        </h2>
                                    </div>
                                    <span class="text-[11px] text-zinc-500 tabular-nums">
                                        {filteredChampions().length} champs
                                    </span>
                                </div>

                                <div class="flex items-center gap-2 h-8 rounded-lg bg-[#171A23] border border-white/[0.1] focus-within:border-sky-400/50 px-2.5 transition-colors">
                                    <Icon
                                        path={magnifyingGlass}
                                        class="w-3.5 h-3.5 text-zinc-400 shrink-0"
                                    />
                                    <input
                                        type="text"
                                        value={searchQuery()}
                                        placeholder="Search ARAM champion…"
                                        onInput={(e) =>
                                            setSearchQuery(
                                                e.currentTarget.value,
                                            )
                                        }
                                        class="bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none flex-1 min-w-0"
                                    />
                                    <Show when={searchQuery().length > 0}>
                                        <button
                                            type="button"
                                            aria-label="Clear champion search"
                                            onClick={() => setSearchQuery("")}
                                            class="p-0.5 rounded text-zinc-400 hover:text-zinc-100 transition shrink-0"
                                        >
                                            <Icon
                                                path={xMark}
                                                class="w-3.5 h-3.5"
                                            />
                                        </button>
                                    </Show>
                                </div>
                            </div>

                            <div class="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.04]">
                                <Show
                                    when={filteredChampions().length > 0}
                                    fallback={
                                        <div class="p-6 text-center space-y-2">
                                            <p class="text-xs text-zinc-400">
                                                No champions matching &ldquo;
                                                {searchQuery().trim()}&rdquo;.
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setSearchQuery("")
                                                }
                                                class="px-2.5 py-1 rounded bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] text-xs text-zinc-200"
                                            >
                                                Clear Search
                                            </button>
                                        </div>
                                    }
                                >
                                    <For each={filteredChampions()}>
                                        {(champ, idx) => {
                                            const isSelected = () =>
                                                activeChampionKey() ===
                                                champ.championKey;
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        selectBuildLookup(
                                                            champ.championKey,
                                                        )
                                                    }
                                                    class={cn(
                                                        "w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer",
                                                        isSelected()
                                                            ? "bg-[#142033] border-l-2 border-l-sky-400"
                                                            : "hover:bg-[#171A23]",
                                                        champ.isUnowned &&
                                                            "opacity-50",
                                                    )}
                                                    // @ts-ignore
                                                    use:tooltip={{
                                                        content: () =>
                                                            champ.isUnowned
                                                                ? `${champ.name} — Not owned`
                                                                : `Preview ${champ.name} ARAM build`,
                                                    }}
                                                >
                                                    <span class="w-5 text-[11px] text-zinc-500 tabular-nums shrink-0">
                                                        {idx() + 1}
                                                    </span>
                                                    <div class="relative shrink-0">
                                                        <ChampionIcon
                                                            championKey={
                                                                champ.championKey
                                                            }
                                                            size={28}
                                                            class={cn(
                                                                "rounded shrink-0",
                                                                champ.isUnowned &&
                                                                    "grayscale",
                                                            )}
                                                        />
                                                        <Show
                                                            when={
                                                                champ.isUnowned
                                                            }
                                                        >
                                                            <span class="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-sm bg-[#090A0E] border border-white/[0.15] flex items-center justify-center text-zinc-300">
                                                                <Icon
                                                                    path={
                                                                        lockClosed
                                                                    }
                                                                    class="w-2.5 h-2.5"
                                                                />
                                                            </span>
                                                        </Show>
                                                    </div>
                                                    <div class="min-w-0 flex-1">
                                                        <div class="flex items-center gap-1.5 min-w-0">
                                                            <span class="text-xs font-medium text-zinc-100 truncate">
                                                                {champ.name}
                                                            </span>
                                                            <Show
                                                                when={
                                                                    champ.tier
                                                                }
                                                            >
                                                                <span
                                                                    class={cn(
                                                                        "px-1 py-0.5 rounded border text-[9px] font-semibold leading-none shrink-0",
                                                                        getTierBadgeClasses(
                                                                            champ.tier,
                                                                        ),
                                                                    )}
                                                                >
                                                                    {champ.tier}
                                                                </span>
                                                            </Show>
                                                        </div>
                                                        <div class="flex items-center gap-2 mt-0.5 text-[10px] text-zinc-400 tabular-nums">
                                                            <span>
                                                                {formatPct(
                                                                    champ.pickrate,
                                                                )}{" "}
                                                                PR
                                                            </span>
                                                            <span
                                                                class={cn(
                                                                    "px-1 py-px rounded border text-[9px] leading-none",
                                                                    getDamageBadgeClass(
                                                                        champ.breakdown,
                                                                    ),
                                                                )}
                                                            >
                                                                {getDamageLabel(
                                                                    champ.breakdown,
                                                                )}
                                                            </span>
                                                            <Show
                                                                when={
                                                                    champ.used30DayData
                                                                }
                                                            >
                                                                <span class="text-amber-300/80">
                                                                    30D
                                                                </span>
                                                            </Show>
                                                        </div>
                                                    </div>
                                                    <span
                                                        class={cn(
                                                            "text-xs font-semibold tabular-nums shrink-0",
                                                            getAramWinrateColor(
                                                                champ.winrate,
                                                            ),
                                                        )}
                                                    >
                                                        {formatPct(
                                                            champ.winrate,
                                                        )}
                                                    </span>
                                                </button>
                                            );
                                        }}
                                    </For>
                                </Show>
                            </div>
                        </aside>

                        {/* Rechter Hauptbereich: Volles ARAM-Build des gewählten Champions */}
                        <div class="flex-1 min-w-0 h-full overflow-y-auto px-4 lg:px-5 py-4">
                            <div class="max-w-[1160px] mx-auto w-full">
                                {renderBuildHeaderAndContent()}
                            </div>
                        </div>
                    </div>
                </Show>
            }
        >
            {/* Zustand A: ARAM Champ Select (Obere Bench-Bar in exakter Client-Reihenfolge + Live-Build darunter) */}
            <div class="h-full overflow-y-auto px-4 lg:px-5 py-3.5">
                <div class="max-w-[1220px] mx-auto w-full space-y-3.5">
                    {/* Mobile (< 1180px) compact Ally strip fallback */}
                    <Show when={isMobileLayout()}>
                        <div class="rounded-xl bg-[#101218] border border-white/[0.06] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                            <div class="flex items-center gap-2">
                                <span class="text-xs font-medium text-sky-400">
                                    Est. WR
                                </span>
                                <span
                                    class={cn(
                                        "text-sm font-semibold tabular-nums",
                                        getAramWinrateColor(
                                            benchEvaluation().teamEstimate
                                                .estimatedWinrate,
                                        ),
                                    )}
                                >
                                    {formatPct(
                                        benchEvaluation().teamEstimate
                                            .estimatedWinrate,
                                    )}
                                </span>
                            </div>
                            <div class="flex items-center gap-1.5 flex-wrap">
                                <For each={mobileAllySummary()}>
                                    {(ally) => (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (ally.isSelf) {
                                                    resetBuildState();
                                                } else {
                                                    selectBuildLookup(
                                                        ally.championKey,
                                                    );
                                                }
                                            }}
                                            class={cn(
                                                "inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs",
                                                ally.isSelf
                                                    ? "bg-[#121D2E] border-sky-400/45 text-sky-100"
                                                    : "bg-[#0C0E14] border-white/[0.08] text-zinc-200",
                                            )}
                                        >
                                            <ChampionIcon
                                                championKey={ally.championKey}
                                                size={20}
                                                class="rounded shrink-0"
                                            />
                                            <span class="truncate max-w-[76px]">
                                                {ally.name}
                                            </span>
                                        </button>
                                    )}
                                </For>
                            </div>
                        </div>
                    </Show>

                    {/* Obere Bench-Bar in exakter LCU Client-Reihenfolge */}
                    <section class="rounded-xl bg-[#101218] border border-white/[0.06] p-3 space-y-2.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="flex items-center gap-2">
                                <span class="text-xs font-semibold text-zinc-100 uppercase tracking-wider">
                                    Bench
                                </span>
                                <span class="text-[11px] text-zinc-400 tabular-nums">
                                    {benchEvaluation().entries.length} available
                                </span>
                                <Show
                                    when={
                                        benchEvaluation().teamEstimate
                                            .teamBalance.skewLabel
                                    }
                                >
                                    {(label) => (
                                        <span
                                            class={cn(
                                                "px-1.5 py-0.5 rounded border text-[10px] font-medium leading-none",
                                                benchEvaluation().teamEstimate
                                                    .teamBalance.neededType ===
                                                    "magic"
                                                    ? "bg-indigo-500/15 border-indigo-400/35 text-indigo-300"
                                                    : "bg-amber-500/15 border-amber-400/35 text-amber-300",
                                            )}
                                        >
                                            {label()}
                                        </span>
                                    )}
                                </Show>
                            </div>

                            <span class="text-[11px] text-zinc-500">
                                Client order · Swap impact vs. Est. Team WR
                            </span>
                        </div>

                        <Show
                            when={
                                benchEnabled() &&
                                benchEvaluation().entries.length > 0
                            }
                            fallback={
                                <div class="rounded-lg bg-[#0C0E14] border border-dashed border-white/[0.06] px-3 py-3 text-xs text-zinc-400 text-center">
                                    Bench is currently empty — rerolled or
                                    swapped champions appear here in exact
                                    client order.
                                </div>
                            }
                        >
                            <div class="flex items-stretch gap-2 overflow-x-auto pb-1">
                                <For each={benchEvaluation().entries}>
                                    {(entry) => {
                                        const isPreviewed = () =>
                                            previewChampionKey() ===
                                            entry.championKey;
                                        const isUnowned = () =>
                                            isChampionUnowned(
                                                entry.championKey,
                                                ownedChampions(),
                                            );
                                        return (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    selectBuildLookup(
                                                        entry.championKey,
                                                    )
                                                }
                                                class={cn(
                                                    "min-w-[144px] max-w-[180px] shrink-0 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer flex flex-col justify-between gap-1.5",
                                                    isPreviewed()
                                                        ? "bg-[#142033] border-sky-400/60"
                                                        : entry.isBestPick &&
                                                            !isUnowned()
                                                          ? "bg-[#0F1B19] hover:bg-[#152421] border-emerald-400/40"
                                                          : "bg-[#0C0E14] hover:bg-[#171A23] border-white/[0.08] hover:border-white/[0.16]",
                                                    isUnowned() &&
                                                        "grayscale opacity-45",
                                                )}
                                                // @ts-ignore
                                                use:tooltip={{
                                                    content: () => {
                                                        const unownedPrefix =
                                                            isUnowned()
                                                                ? "Not owned · "
                                                                : "";
                                                        if (
                                                            entry.delta ===
                                                                null ||
                                                            entry.swappedTeamWinrate ===
                                                                null
                                                        ) {
                                                            return `${unownedPrefix}Preview ${entry.name} ARAM build`;
                                                        }
                                                        return `${unownedPrefix}${entry.name}: ${formatSignedDeltaPct(entry.delta)} team WR (${formatPct(entry.swappedTeamWinrate)} Est. WR after swap)`;
                                                    },
                                                }}
                                            >
                                                <div class="flex items-center justify-between gap-2 min-w-0">
                                                    <div class="flex items-center gap-2 min-w-0">
                                                        <div class="relative shrink-0">
                                                            <ChampionIcon
                                                                championKey={
                                                                    entry.championKey
                                                                }
                                                                size={26}
                                                                class="rounded shrink-0"
                                                            />
                                                            <Show
                                                                when={isUnowned()}
                                                            >
                                                                <span class="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-sm bg-[#090A0E] border border-white/[0.2] flex items-center justify-center text-zinc-200">
                                                                    <Icon
                                                                        path={
                                                                            lockClosed
                                                                        }
                                                                        class="w-2.5 h-2.5"
                                                                    />
                                                                </span>
                                                            </Show>
                                                        </div>
                                                        <span class="text-xs font-medium text-zinc-100 truncate">
                                                            {entry.name}
                                                        </span>
                                                    </div>
                                                    <Show
                                                        when={
                                                            entry.delta !== null
                                                        }
                                                        fallback={
                                                            <span class="text-xs text-zinc-500 tabular-nums shrink-0">
                                                                —
                                                            </span>
                                                        }
                                                    >
                                                        <span
                                                            class={cn(
                                                                "text-xs font-bold tabular-nums shrink-0",
                                                                getDeltaColorClass(
                                                                    entry.delta,
                                                                ),
                                                            )}
                                                        >
                                                            {formatSignedDeltaPct(
                                                                entry.delta!,
                                                            )}
                                                        </span>
                                                    </Show>
                                                </div>

                                                <div class="flex items-center justify-between gap-1.5 text-[10px] tabular-nums">
                                                    <span class="text-zinc-400">
                                                        <Show
                                                            when={entry.hasStats}
                                                            fallback="No stats"
                                                        >
                                                            {formatPct(
                                                                entry.winrate,
                                                            )}{" "}
                                                            WR
                                                        </Show>
                                                    </span>
                                                    <div class="flex items-center gap-1 shrink-0">
                                                        <Show
                                                            when={
                                                                entry.balanceTag
                                                            }
                                                        >
                                                            {(tag) => (
                                                                <span
                                                                    class={cn(
                                                                        "px-1 py-px rounded border text-[9px] font-semibold leading-none",
                                                                        tag() ===
                                                                            "+AP"
                                                                            ? "bg-indigo-500/15 border-indigo-400/35 text-indigo-300"
                                                                            : "bg-amber-500/15 border-amber-400/35 text-amber-300",
                                                                    )}
                                                                >
                                                                    {tag()}
                                                                </span>
                                                            )}
                                                        </Show>
                                                        <Show
                                                            when={
                                                                entry.isBestPick
                                                            }
                                                        >
                                                            <span class="px-1 py-px rounded bg-emerald-500/15 border border-emerald-400/35 text-[9px] font-semibold text-emerald-300 leading-none">
                                                                Best
                                                            </span>
                                                        </Show>
                                                    </div>
                                                </div>
                                            </button>
                                        );
                                    }}
                                </For>
                            </div>
                        </Show>
                    </section>

                    {/* Live-Build (oder Preview) direkt unter der Bench-Bar */}
                    {renderBuildHeaderAndContent()}
                </div>
            </div>
        </Show>
    );
};
