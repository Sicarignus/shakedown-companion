import {
    Component,
    For,
    Show,
    createEffect,
    createMemo,
    createSignal,
    on,
} from "solid-js";
import {
    LOW_SAMPLE_PATCH_GAMES_THRESHOLD,
    resolveRoleBuild,
} from "@shakedown/core/src/builds";
import type { ItemBuildsDataset } from "@shakedown/core/src/builds/types";
import { ROLES, Role, SHORT_ROLE_LABELS } from "@shakedown/core/src/models/Role";
import { ratingToWinrate, winrateToRating } from "@shakedown/core/src/rating/ratings";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLolClient } from "../../../contexts/LolClientContext";
import { useUser } from "../../../contexts/UserContext";
import { tooltip } from "../../../directives/tooltip";
import { useMedia } from "../../../hooks/useMedia";
import { createBuildCardRenderInput } from "../../../utils/buildCardInput";
import {
    copyBuildCardPng,
    saveBuildCardPng,
} from "../../../utils/buildCardCanvas";
import { buildSelectionIdentityKey } from "../../../utils/buildSelection";
import { getRatingClass } from "../../../utils/rating";
import { createSrAllRandomBenchMemo } from "../../../utils/srAllRandomBench";
import { cn } from "../../../utils/style";
import { CopyPngButton, SavePngButton } from "../../common/PngActionButtons";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { ChampionBuildsView } from "../builds/ChampionBuildsView";
// eslint-disable-next-line
tooltip;

function formatSignedDeltaPct(delta: number) {
    const pct = delta * 100;
    if (Math.abs(pct) < 0.05) return "±0.0%";
    return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function getDeltaColorClass(delta: number | null) {
    if (delta === null) return "text-zinc-500";
    const pct = delta * 100;
    if (pct >= 0.05) return "text-emerald-400";
    if (pct <= -0.05) return "text-rose-400";
    return "text-zinc-400";
}

function formatCompactGames(games: number) {
    if (games >= 1000) {
        return `${(games / 1000).toFixed(1)}k`;
    }
    return String(Math.max(0, Math.round(games)));
}

function resolveAvailableBuildRoles(
    builds: ItemBuildsDataset["builds"],
    champId: string,
) {
    const champRoles = builds[champId];
    if (!champRoles) return [] as Role[];
    return ROLES.filter((r) => Boolean(champRoles[String(r)]));
}

/**
 * Hybrid Champ-Select view for Custom Summoner's Rift All Random:
 * horizontal Bench-Bar in exact LCU client order with live SR Draft Score counterfactual
 * deltas above the full SR build (auto-synced to own champion & solved role with Role Switcher).
 */
export const SrAllRandomView: Component = () => {
    const { config } = useUser();
    const {
        dataset,
        dataset30Days,
        staticGameData,
        itemBuilds,
        isItemBuildsLoading,
        isStaticGameDataError,
        retrySrBuilds,
        retryStaticGameData,
    } = useDataset();
    const {
        allyTeam,
        buildTarget,
        selectBuildLookup,
        clearBuildLookup,
        autoSelfChampionKey,
        buildRoleOverrides,
        setBuildRoleOverride,
        buildSelection,
        syncBuildSelectionIdentity,
        selectBuildRunePage,
        selectBuildSummoner,
        selectBuildSkillMax,
    } = useDraft();
    const { champSelectSession, localPlayerSlotIndex } = useLolClient();
    const { isDesktop, isMobileLayout } = useMedia();

    const [pngBusy, setPngBusy] = createSignal(false);
    const selectedRunePage = () => buildSelection().selectedRunePage;
    const selectedSummoner = () => buildSelection().selectedSummoner;
    const selectedSkillMaxIndex = () => buildSelection().selectedSkillMaxIndex;

    const memoizedBenchEval = createSrAllRandomBenchMemo();

    const allySignature = createMemo(() =>
        allyTeam.map((p) => `${p.championKey ?? ""}:${p.role ?? ""}`).join("|"),
    );

    const benchChampions = createMemo(() => {
        if (champSelectSession.benchChampions?.length) {
            return champSelectSession.benchChampions;
        }
        return (champSelectSession.benchChampionIds ?? [])
            .filter((id) => id > 0)
            .map((championId) => ({ championId, isPriority: false }));
    });

    const benchSignature = createMemo(() =>
        benchChampions()
            .map((b) => `${b.championId}:${b.isPriority ? 1 : 0}`)
            .join(","),
    );

    const selfChampionKey = createMemo(() => {
        const localIdx = localPlayerSlotIndex();
        if (localIdx >= 0 && localIdx < allyTeam.length) {
            const key = allyTeam[localIdx]?.championKey;
            if (key) return key;
        }
        return autoSelfChampionKey();
    });

    // Clear any manual preview (bench/ally) whenever the local player's champion changes via swap/reroll.
    createEffect(
        on(
            selfChampionKey,
            () => {
                clearBuildLookup();
            },
            { defer: true },
        ),
    );

    const previewChampionKey = () => buildTarget().lookupChampionKey;

    const benchEvaluation = createMemo(() => {
        allySignature();
        benchSignature();
        return memoizedBenchEval({
            allySlots: allyTeam,
            benchChampions: benchChampions(),
            localPlayerSlotIndex: localPlayerSlotIndex(),
            dataset: dataset(),
            dataset30Days: dataset30Days(),
            staticGameData: staticGameData(),
            minPickratePct: config.minPickratePct,
        });
    });

    const activeChampionKey = createMemo(() => {
        const preview = previewChampionKey();
        if (preview) return preview;
        return selfChampionKey();
    });

    const isManualPreview = createMemo(
        () =>
            previewChampionKey() !== undefined &&
            previewChampionKey() !== selfChampionKey(),
    );

    const availableRoles = createMemo(() => {
        const champId = activeChampionKey();
        const builds = itemBuilds()?.builds;
        if (!champId || !builds) return [] as Role[];
        return resolveAvailableBuildRoles(builds, champId);
    });

    const solverSuggestedRole = createMemo<Role | null>(() => {
        const champId = activeChampionKey();
        if (!champId) return null;

        const evalData = benchEvaluation();
        const benchMatch = evalData.entries.find(
            (e) => e.championKey === champId,
        );
        if (benchMatch?.swappedRole !== undefined) {
            return benchMatch.swappedRole;
        }

        const allyIdx = allyTeam.findIndex((p) => p.championKey === champId);
        if (allyIdx >= 0) {
            const allySolved = evalData.teamEvaluation.assignedRoles[allyIdx];
            if (allySolved !== undefined) return allySolved;
        }

        return null;
    });

    const requestedRole = createMemo<Role | null>(() => {
        const champId = activeChampionKey();
        if (!champId) return null;
        return (
            buildRoleOverrides()[champId] ??
            solverSuggestedRole() ??
            availableRoles()[0] ??
            null
        );
    });

    const resolvedBuild = createMemo(() => {
        const champId = activeChampionKey();
        const builds = itemBuilds()?.builds;
        if (!champId || !builds) return null;
        return resolveRoleBuild(builds, champId, requestedRole(), {
            use30DayStabilize: true,
        });
    });

    const displayedRole = createMemo<Role | null>(() => {
        const res = resolvedBuild();
        if (res) {
            const parsed = Number(res.role) as Role;
            if (ROLES.includes(parsed)) return parsed;
        }
        const req = requestedRole();
        if (req !== null) return req;
        return availableRoles()[0] ?? null;
    });

    const srAllRandomIdentityKey = createMemo(() =>
        buildSelectionIdentityKey(
            "sr",
            activeChampionKey(),
            displayedRole(),
        ),
    );

    // Sync persistent selection identity when champion or displayed role changes.
    createEffect(() => {
        syncBuildSelectionIdentity(srAllRandomIdentityKey());
    });

    const activeChampionMeta = createMemo(() => {
        const key = activeChampionKey();
        if (!key) return undefined;
        const srChamp =
            dataset()?.championData[key] ?? dataset30Days()?.championData[key];
        const staticChamp = staticGameData()?.champions[key];
        const role = displayedRole();
        const roleWinrate = (() => {
            if (!srChamp || role === null) return undefined;
            const st = srChamp.statsByRole[role];
            if (st && st.games > 0) return st.wins / st.games;
            return undefined;
        })();

        return {
            champId: key,
            name: srChamp?.name ?? staticChamp?.name ?? key,
            alias: staticChamp?.alias ?? srChamp?.id ?? key,
            winrate: roleWinrate,
        };
    });

    const ddragonVersion = () =>
        staticGameData()?.ddragonVersion ??
        itemBuilds()?.ddragonVersion ??
        dataset()?.version ??
        "";

    const buildCardExportInput = () => {
        const meta = activeChampionMeta();
        const res = resolvedBuild();
        const staticData = staticGameData();
        const activePatch = dataset()?.version ?? ddragonVersion();
        if (!meta || !res || !activePatch) return undefined;

        const r = displayedRole();
        const fallbackOrders = staticData?.skillOrders[meta.champId];
        const fallbackSkillOrder =
            (r !== null ? fallbackOrders?.[String(r)] : undefined) ??
            (fallbackOrders
                ? Object.values(fallbackOrders).find(Boolean)
                : undefined);

        return createBuildCardRenderInput({
            champId: meta.champId,
            champAlias: meta.alias,
            champName: meta.name,
            role: r,
            patch: activePatch,
            ddragonVersion: ddragonVersion(),
            resolvedBuild: res,
            staticGameData: staticData,
            selectedRunePage: selectedRunePage(),
            selectedSummoner: selectedSummoner(),
            selectedSkillMaxIndex: selectedSkillMaxIndex(),
            fallbackSkillOrder,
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

    const mobileAllySummary = createMemo(() => {
        const srChamps = dataset()?.championData;
        const fullChamps = dataset30Days()?.championData;
        const localIdx = localPlayerSlotIndex();
        const selfKey = autoSelfChampionKey();
        const roles = benchEvaluation().teamEvaluation.assignedRoles;

        return allyTeam
            .map((pick, i) => {
                if (!pick.championKey) return null;
                const champ =
                    srChamps?.[pick.championKey] ??
                    fullChamps?.[pick.championKey];
                const isSelf =
                    localIdx === i ||
                    (localIdx === -1 && selfKey === pick.championKey);
                return {
                    championKey: pick.championKey,
                    name: champ?.name ?? pick.championKey,
                    role: roles[i],
                    isSelf,
                };
            })
            .filter(
                (entry): entry is NonNullable<typeof entry> => entry !== null,
            );
    });

    const draftScoreRating = () => {
        const ev = benchEvaluation().teamEvaluation;
        return ev.validChampions > 0 ? ev.totalRating : 0;
    };

    return (
        <div class="flex-1 min-h-0 h-full overflow-y-auto px-4 lg:px-5 py-3.5">
            <div class="max-w-[1220px] mx-auto w-full space-y-3.5">
                {/* Mobile (< 1180px) compact Ally strip fallback */}
                <Show when={isMobileLayout()}>
                    <div class="rounded-xl bg-[#101218] border border-white/[0.06] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-2">
                            <span class="text-xs font-medium text-blue-400">
                                Draft Score
                            </span>
                            <span
                                class={cn(
                                    "text-sm font-semibold tabular-nums",
                                    getRatingClass(draftScoreRating()),
                                )}
                            >
                                {(
                                    (benchEvaluation().teamEvaluation
                                        .validChampions > 0
                                        ? ratingToWinrate(draftScoreRating())
                                        : 0.5) * 100
                                ).toFixed(2)}
                            </span>
                        </div>
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <For each={mobileAllySummary()}>
                                {(ally) => (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            ally.isSelf
                                                ? clearBuildLookup()
                                                : selectBuildLookup(
                                                      ally.championKey,
                                                  )
                                        }
                                        class={cn(
                                            "inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs",
                                            ally.isSelf
                                                ? "bg-[#121D2E] border-blue-500/45 text-blue-100"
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
                                        <Show when={ally.role !== undefined}>
                                            <RoleIcon
                                                role={ally.role!}
                                                class="w-3 h-3 text-blue-300 shrink-0"
                                            />
                                        </Show>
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
                            <span class="px-1.5 py-0.5 rounded bg-[#142033] border border-blue-500/35 text-[10px] font-medium text-blue-200 leading-none">
                                ALL RANDOM
                            </span>
                            <span class="text-xs font-semibold text-zinc-100 uppercase tracking-wider">
                                Bench
                            </span>
                            <span class="text-[11px] text-zinc-400 tabular-nums">
                                {benchEvaluation().entries.length} available
                            </span>
                        </div>

                        <span class="text-[11px] text-zinc-500">
                            Client order · SR Draft Score swap delta
                        </span>
                    </div>

                    <Show
                        when={
                            champSelectSession.benchEnabled &&
                            benchEvaluation().entries.length > 0
                        }
                        fallback={
                            <div class="rounded-lg bg-[#0C0E14] border border-dashed border-white/[0.06] px-3 py-3 text-xs text-zinc-400 text-center">
                                {champSelectSession.benchEnabled
                                    ? "Bench is currently empty — rerolled or swapped champions appear here in exact client order."
                                    : "Bench is unavailable in this custom All Random lobby."}
                            </div>
                        }
                    >
                        <div class="flex items-stretch gap-2 overflow-x-auto pb-1">
                            <For each={benchEvaluation().entries}>
                                {(entry) => {
                                    const isPreviewed = () =>
                                        previewChampionKey() ===
                                        entry.championKey;
                                    return (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                selectBuildLookup(
                                                    entry.championKey,
                                                )
                                            }
                                            class={cn(
                                                "min-w-[148px] max-w-[186px] shrink-0 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer flex flex-col justify-between gap-1.5",
                                                isPreviewed()
                                                    ? "bg-[#142033] border-blue-500/60"
                                                    : entry.isBestPick
                                                      ? "bg-[#0F1B19] hover:bg-[#152421] border-emerald-400/40"
                                                      : "bg-[#0C0E14] hover:bg-[#171A23] border-white/[0.08] hover:border-white/[0.16]",
                                            )}
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () => {
                                                    if (
                                                        entry.delta === null ||
                                                        entry.swappedWinrate ===
                                                            null
                                                    ) {
                                                        return `Preview ${entry.name} SR build`;
                                                    }
                                                    return `${entry.name}: ${formatSignedDeltaPct(entry.delta)} SR Draft Score (${(entry.swappedWinrate * 100).toFixed(2)} after swap)`;
                                                },
                                            }}
                                        >
                                            <div class="flex items-center justify-between gap-2 min-w-0">
                                                <div class="flex items-center gap-2 min-w-0">
                                                    <ChampionIcon
                                                        championKey={
                                                            entry.championKey
                                                        }
                                                        size={26}
                                                        class="rounded shrink-0"
                                                    />
                                                    <span class="text-xs font-medium text-zinc-100 truncate">
                                                        {entry.name}
                                                    </span>
                                                </div>
                                                <Show
                                                    when={entry.delta !== null}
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
                                                <div class="flex items-center gap-1.5 text-zinc-400 min-w-0">
                                                    <Show
                                                        when={
                                                            entry.swappedRole !==
                                                            undefined
                                                        }
                                                    >
                                                        <span class="inline-flex items-center gap-0.5 text-blue-300 font-medium shrink-0">
                                                            <RoleIcon
                                                                role={
                                                                    entry.swappedRole!
                                                                }
                                                                class="w-3 h-3"
                                                            />
                                                            {
                                                                SHORT_ROLE_LABELS[
                                                                    entry
                                                                        .swappedRole!
                                                                ]
                                                            }
                                                        </span>
                                                    </Show>
                                                    <Show
                                                        when={
                                                            entry.championWinrate !==
                                                            undefined
                                                        }
                                                    >
                                                        <span>
                                                            {(
                                                                entry.championWinrate! *
                                                                100
                                                            ).toFixed(1)}
                                                            %
                                                        </span>
                                                    </Show>
                                                </div>
                                                <Show when={entry.isBestPick}>
                                                    <span class="px-1 py-px rounded bg-emerald-500/15 border border-emerald-400/35 text-[9px] font-semibold text-emerald-300 leading-none shrink-0">
                                                        Best
                                                    </span>
                                                </Show>
                                            </div>
                                        </button>
                                    );
                                }}
                            </For>
                        </div>
                    </Show>
                </section>

                {/* Live SR Build (oder Preview) direkt unter der Bench-Bar */}
                <Show
                    when={activeChampionMeta()}
                    fallback={
                        <div class="rounded-xl bg-[#101218] border border-white/[0.06] p-8 text-center">
                            <p class="text-sm font-semibold text-zinc-200">
                                Waiting for Champion Assignment
                            </p>
                            <p class="mt-1 text-xs text-zinc-400">
                                Your SR build, optimal role, and runes will
                                appear here as soon as champions are assigned.
                            </p>
                        </div>
                    }
                >
                    {(meta) => (
                        <div class="space-y-3 min-w-0">
                            <Show when={isManualPreview()}>
                                <div class="rounded-lg bg-[#142033] border border-blue-500/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                    <div class="flex items-center gap-2 text-xs text-blue-100">
                                        <span class="w-2 h-2 rounded-full bg-blue-400 shrink-0" />
                                        <span>
                                            Previewing{" "}
                                            <span class="font-semibold">
                                                {meta().name}
                                            </span>
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => clearBuildLookup()}
                                        class="h-7 px-2.5 rounded-md bg-[#101218] hover:bg-[#171A23] border border-white/[0.1] text-xs font-medium text-blue-200 transition-colors"
                                    >
                                        Reset to You
                                    </button>
                                </div>
                            </Show>

                            <div class="rounded-xl bg-[#101218] border border-white/[0.06] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                                <div class="flex items-center gap-2.5 min-w-0">
                                    <ChampionIcon
                                        championKey={meta().champId}
                                        size={32}
                                        class="rounded-md shrink-0"
                                    />
                                    <div class="flex items-center gap-2 flex-wrap min-w-0">
                                        <h2 class="text-sm font-semibold text-zinc-100 truncate">
                                            {meta().name}
                                        </h2>
                                        <Show when={meta().winrate !== undefined}>
                                            <span
                                                class={cn(
                                                    "text-xs font-semibold tabular-nums leading-none",
                                                    getRatingClass(
                                                        winrateToRating(
                                                            meta().winrate!,
                                                        ),
                                                    ),
                                                )}
                                            >
                                                {(meta().winrate! * 100).toFixed(
                                                    1,
                                                )}
                                                % WR
                                            </span>
                                        </Show>
                                    </div>
                                </div>

                                <div class="flex items-center gap-1.5 ml-auto shrink-0 flex-wrap">
                                    {/* SR Role Switcher */}
                                    <Show
                                        when={availableRoles().length > 1}
                                        fallback={
                                            <Show when={displayedRole() !== null}>
                                                <span class="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-[#171A23] border border-white/[0.08] text-xs font-medium text-blue-300 shrink-0">
                                                    <RoleIcon
                                                        role={displayedRole()!}
                                                        class="w-3.5 h-3.5"
                                                    />
                                                    {
                                                        SHORT_ROLE_LABELS[
                                                            displayedRole()!
                                                        ]
                                                    }
                                                </span>
                                            </Show>
                                        }
                                    >
                                        <select
                                            aria-label="Select build role"
                                            value={
                                                displayedRole() !== null
                                                    ? String(displayedRole())
                                                    : ""
                                            }
                                            onChange={(e) => {
                                                const val = Number(
                                                    e.currentTarget.value,
                                                ) as Role;
                                                if (ROLES.includes(val)) {
                                                    setBuildRoleOverride(
                                                        meta().champId,
                                                        val,
                                                    );
                                                }
                                            }}
                                            class="h-8 rounded-lg bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.11] px-2.5 text-xs font-medium text-blue-300 focus:outline-none cursor-pointer shrink-0"
                                        >
                                            <For each={availableRoles()}>
                                                {(r) => (
                                                    <option
                                                        value={String(r)}
                                                        selected={
                                                            displayedRole() ===
                                                            r
                                                        }
                                                    >
                                                        {SHORT_ROLE_LABELS[r]}
                                                    </option>
                                                )}
                                            </For>
                                        </select>
                                    </Show>

                                    <Show when={resolvedBuild()}>
                                        {(res) => (
                                            <>
                                                <span
                                                    class="text-xs text-zinc-400 tabular-nums px-1 whitespace-nowrap cursor-default"
                                                    // @ts-ignore
                                                    use:tooltip={{
                                                        content: () =>
                                                            `${res().snapshot.games.toLocaleString()} matches analyzed`,
                                                    }}
                                                >
                                                    {formatCompactGames(
                                                        res().snapshot.games,
                                                    )}{" "}
                                                    games
                                                </span>
                                                <Show when={res().used30DayData}>
                                                    <span
                                                        class="px-2 py-1 rounded-md text-[11px] font-medium text-amber-300/85 bg-amber-400/10 border border-amber-400/20 leading-none whitespace-nowrap cursor-default"
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            content: () =>
                                                                `30D Data fallback active (current patch < ${LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString()} games).`,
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
                                displayedRole={displayedRole()}
                                resolvedBuild={resolvedBuild()}
                                selectedRunePage={selectedRunePage()}
                                onSelectRunePage={selectBuildRunePage}
                                selectedSummoner={selectedSummoner()}
                                onSelectSummoner={selectBuildSummoner}
                                selectedSkillMaxIndex={selectedSkillMaxIndex()}
                                onSelectSkillMaxIndex={selectBuildSkillMax}
                                isAram={false}
                                disableStaticSkillFallback={false}
                                buildsDatasetAvailable={Boolean(itemBuilds())}
                                buildsLoading={isItemBuildsLoading()}
                                onRetryBuilds={retrySrBuilds}
                                staticDataError={isStaticGameDataError()}
                                onRetryStaticData={retryStaticGameData}
                            />
                        </div>
                    )}
                </Show>
            </div>
        </div>
    );
};
