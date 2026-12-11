import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { Icon } from "solid-heroicons";
import { magnifyingGlass, xMark } from "solid-heroicons/solid-mini";
import type { LivePlayerData } from "@draftgap/core/src/cooldowns/types";
import { mapRiotPositionToRole } from "@draftgap/core/src/draft/history";
import type { Role } from "@draftgap/core/src/models/Role";
import { SHORT_ROLE_LABELS } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { ClientState, useLolClient } from "../../../contexts/LolClientContext";
import { useUser } from "../../../contexts/UserContext";
import { championName } from "../../../utils/i18n";
import { resolveDatasetChampionKey } from "../../../utils/loadingRoleSync";
import { cn } from "../../../utils/style";
import { ChampionBuildsView } from "./ChampionBuildsView";

type AllyChampSelectPick = {
    slotIndex: number;
    champId: string;
    alias: string;
    displayName: string;
    role: Role | null;
    hovered: boolean;
    isSelf: boolean;
};

function matchesActiveRiotId(
    player: LivePlayerData,
    activeRiotId: string | null,
) {
    const cleanTarget = activeRiotId?.trim().toLowerCase() ?? "";
    if (!cleanTarget) return false;
    const cleanPlayer = player.riotId.trim().toLowerCase();
    if (cleanPlayer && cleanPlayer === cleanTarget) return true;
    const tName = cleanTarget.split("#")[0];
    const pName = cleanPlayer.split("#")[0];
    return Boolean(tName && pName && tName === pName);
}

export function ChampSelectBuildsView() {
    const { dataset, staticGameData, itemBuilds } = useDataset();
    const {
        allyTeam,
        buildTarget,
        selectBuildAlly,
        selectBuildLookup,
        clearBuildLookup,
        autoSelfChampionKey,
        buildRoleOverrides,
        setBuildRoleOverride,
        setInspectedBuildTarget,
    } = useDraft();
    const { clientState, champSelectSession } = useLolClient();
    const { snapshot } = useLiveGame();
    const { config } = useUser();

    const [searchQuery, setSearchQuery] = createSignal("");
    const [searchOpen, setSearchOpen] = createSignal(false);

    const lookupChampId = () => buildTarget().lookupChampionKey ?? null;

    const localSlotIndex = createMemo(() => {
        if (clientState() !== ClientState.InChampSelect) return -1;
        return champSelectSession.myTeam.findIndex(
            (m) => m.cellId === champSelectSession.localPlayerCellId,
        );
    });

    const selfChampKeyFromSnapshot = createMemo(() => {
        const snap = snapshot();
        const currDataset = dataset();
        if (snap.phase === "not_in_game" || !currDataset) return undefined;
        const selfPlayer = snap.players.find((p) =>
            matchesActiveRiotId(p, snap.activePlayerRiotId),
        );
        return selfPlayer
            ? resolveDatasetChampionKey(selfPlayer, currDataset.championData)
            : undefined;
    });

    const ddragonVersion = () =>
        staticGameData()?.ddragonVersion ??
        itemBuilds()?.ddragonVersion ??
        dataset()?.version ??
        "";

    const allyPicks = createMemo<AllyChampSelectPick[]>(() => {
        const currDataset = dataset();
        const staticData = staticGameData();
        if (!currDataset) return [];

        const localIdx = localSlotIndex();
        const snapSelfChamp = selfChampKeyFromSnapshot();
        const snap = snapshot();

        const picks: AllyChampSelectPick[] = [];
        for (let i = 0; i < allyTeam.length; i++) {
            const pick = allyTeam[i];
            if (!pick?.championKey) continue;
            const champ = currDataset.championData[pick.championKey];
            if (!champ) continue;
            const staticChamp = staticData?.champions[pick.championKey];
            const liveMatch = snap.players.find(
                (p) =>
                    resolveDatasetChampionKey(p, currDataset.championData) ===
                    pick.championKey,
            );

            picks.push({
                slotIndex: i,
                champId: pick.championKey,
                alias: staticChamp?.alias ?? champ.id,
                displayName: championName(champ, config),
                role:
                    pick.role ??
                    pick.lcuRole ??
                    (liveMatch
                        ? mapRiotPositionToRole(liveMatch.position)
                        : null) ??
                    null,
                hovered: pick.hovered,
                isSelf:
                    localIdx === i ||
                    (snapSelfChamp !== undefined &&
                        snapSelfChamp === pick.championKey) ||
                    (localIdx === -1 &&
                        snapSelfChamp === undefined &&
                        autoSelfChampionKey() !== undefined &&
                        autoSelfChampionKey() === pick.championKey),
            });
        }

        return picks;
    });

    const activeAllyPick = createMemo(() => {
        const list = allyPicks();
        if (list.length === 0) return undefined;
        const target = buildTarget();
        if (target.mode === "manual" && target.championKey) {
            const matched = list.find((p) => p.champId === target.championKey);
            if (matched) return matched;
        }
        return list.find((p) => p.isSelf) ?? list[0];
    });

    const allChampionsSorted = createMemo(() => {
        const currDataset = dataset();
        if (!currDataset) return [];
        const staticData = staticGameData();
        return Object.values(currDataset.championData)
            .map((champ) => ({
                champId: champ.key,
                alias: staticData?.champions[champ.key]?.alias ?? champ.id,
                displayName: championName(champ, config),
            }))
            .sort((a, b) => a.displayName.localeCompare(b.displayName));
    });

    const filteredLookupChampions = createMemo(() => {
        const q = searchQuery().trim().toLowerCase();
        const all = allChampionsSorted();
        if (!q) return all.slice(0, 24);
        return all
            .filter(
                (c) =>
                    c.displayName.toLowerCase().includes(q) ||
                    c.alias.toLowerCase().includes(q),
            )
            .slice(0, 24);
    });

    const displayedTarget = createMemo(() => {
        const lookupId = lookupChampId();
        const currDataset = dataset();
        const staticData = staticGameData();
        if (lookupId && currDataset?.championData[lookupId]) {
            const champ = currDataset.championData[lookupId]!;
            const staticChamp = staticData?.champions[lookupId];
            return {
                overrideKey: `lookup:${lookupId}`,
                champId: lookupId,
                alias: staticChamp?.alias ?? champ.id,
                displayName: championName(champ, config),
                defaultRole: null as Role | null,
                isSelf: false,
            };
        }

        const ally = activeAllyPick();
        if (ally) {
            return {
                overrideKey: `slot:${ally.slotIndex}:${ally.champId}`,
                champId: ally.champId,
                alias: ally.alias,
                displayName: ally.displayName,
                defaultRole: ally.role,
                isSelf: ally.isSelf,
            };
        }

        return undefined;
    });

    const requestedRole = createMemo<Role | null>(() => {
        const target = displayedTarget();
        if (!target) return null;
        return buildRoleOverrides()[target.champId] ?? target.defaultRole;
    });

    createEffect(() => {
        const target = displayedTarget();
        if (!target) {
            setInspectedBuildTarget(undefined);
            return;
        }
        setInspectedBuildTarget({
            championKey: target.champId,
            role: requestedRole(),
        });
    });

    onCleanup(() => {
        setInspectedBuildTarget(undefined);
    });

    const setTargetRoleOverride = (role: Role) => {
        const target = displayedTarget();
        if (!target) return;
        setBuildRoleOverride(target.champId, role);
    };

    const selectChampionLookup = (champId: string) => {
        selectBuildLookup(champId);
        setSearchQuery("");
        setSearchOpen(false);
    };

    const renderChampionLookupDropdown = () => (
        <div class="relative min-w-0">
            <div class="flex items-center gap-1.5 rounded-md bg-neutral-900 border border-white/15 px-2.5 py-1 focus-within:border-blue-400/60">
                <Icon
                    path={magnifyingGlass}
                    class="w-4 h-4 text-neutral-400 shrink-0"
                />
                <input
                    type="text"
                    value={searchQuery()}
                    placeholder="Look up champion..."
                    onFocus={() => setSearchOpen(true)}
                    onInput={(e) => {
                        setSearchQuery(e.currentTarget.value);
                        setSearchOpen(true);
                    }}
                    class="bg-transparent text-xs font-body text-neutral-100 placeholder:text-neutral-500 focus:outline-none w-36 sm:w-44 min-w-0"
                />
                <Show when={searchQuery() || lookupChampId()}>
                    <button
                        type="button"
                        aria-label="Clear champion lookup"
                        onClick={() => {
                            setSearchQuery("");
                            clearBuildLookup();
                            setSearchOpen(false);
                        }}
                        class="text-neutral-400 hover:text-neutral-200"
                    >
                        <Icon path={xMark} class="w-3.5 h-3.5" />
                    </button>
                </Show>
            </div>

            <Show when={searchOpen() && filteredLookupChampions().length > 0}>
                <div class="mt-1.5 absolute right-0 z-30 w-64 sm:w-72 max-h-72 overflow-y-auto rounded-lg bg-[#16171b] border border-white/15 shadow-2xl p-1.5 flex flex-col gap-0.5">
                    <For each={filteredLookupChampions()}>
                        {(champ) => (
                            <button
                                type="button"
                                onClick={() =>
                                    selectChampionLookup(champ.champId)
                                }
                                class="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-neutral-800 text-left transition"
                            >
                                <Show when={ddragonVersion()}>
                                    <img
                                        src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${champ.alias}.png`}
                                        alt={champ.displayName}
                                        loading="lazy"
                                        class="w-6 h-6 rounded border border-white/10 shrink-0"
                                    />
                                </Show>
                                <span class="text-xs font-body text-neutral-100 truncate">
                                    {champ.displayName}
                                </span>
                            </button>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );

    return (
        <div
            class="flex flex-col gap-3 max-w-6xl mx-auto pb-6 min-w-0"
            onClick={(e) => {
                if (
                    !(e.target as HTMLElement).closest(
                        "[data-champ-lookup-root]",
                    )
                ) {
                    setSearchOpen(false);
                }
            }}
        >
            {/* Top Ally Switcher + Universal Champion Lookup */}
            <div class="rounded-lg bg-[#131418] border border-white/10 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                <div class="flex items-center gap-2 flex-wrap min-w-0">
                    <span class="text-xs font-semibold uppercase tracking-wider text-neutral-400 shrink-0">
                        Ally Team
                    </span>
                    <Show
                        when={allyPicks().length > 0}
                        fallback={
                            <span class="text-xs font-body text-neutral-500">
                                Pick an ally champion or look one up &rarr;
                            </span>
                        }
                    >
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <For each={allyPicks()}>
                                {(pick) => {
                                    const isSelected = () =>
                                        lookupChampId() === null &&
                                        activeAllyPick()?.slotIndex ===
                                            pick.slotIndex;
                                    return (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                selectBuildAlly(pick.champId);
                                            }}
                                            class={cn(
                                                "flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-md border transition bg-neutral-900/90",
                                                isSelected()
                                                    ? "border-blue-400 ring-1 ring-blue-400/50 text-neutral-100"
                                                    : pick.isSelf
                                                      ? "border-blue-400/40 text-neutral-200 hover:border-blue-400/70"
                                                      : "border-white/10 text-neutral-300 hover:border-white/25",
                                            )}
                                        >
                                            <Show when={ddragonVersion()}>
                                                <img
                                                    src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${pick.alias}.png`}
                                                    alt={pick.displayName}
                                                    loading="lazy"
                                                    class="w-7 h-7 rounded object-cover scale-[1.08] shrink-0"
                                                />
                                            </Show>
                                            <div class="text-left leading-tight">
                                                <div class="flex items-center gap-1">
                                                    <span class="text-xs font-semibold">
                                                        {pick.displayName}
                                                    </span>
                                                    <Show when={pick.isSelf}>
                                                        <span class="text-[9px] font-bold uppercase px-1 rounded bg-blue-500/20 text-blue-300">
                                                            YOU
                                                        </span>
                                                    </Show>
                                                </div>
                                                <div class="text-[10px] font-body text-neutral-400">
                                                    {pick.role !== null
                                                        ? SHORT_ROLE_LABELS[
                                                              pick.role
                                                          ]
                                                        : "FLEX"}
                                                    {pick.hovered
                                                        ? " · Hover"
                                                        : ""}
                                                </div>
                                            </div>
                                        </button>
                                    );
                                }}
                            </For>
                        </div>
                    </Show>
                </div>

                <div data-champ-lookup-root class="shrink-0">
                    {renderChampionLookupDropdown()}
                </div>
            </div>

            <Show
                when={displayedTarget()}
                fallback={
                    <div class="rounded-lg bg-[#131418] border border-white/10 p-6 flex flex-col gap-4">
                        <div class="text-center">
                            <h2 class="text-xl font-semibold uppercase tracking-wide text-neutral-100">
                                Champion Builds &amp; Runes
                            </h2>
                            <p class="mt-1 text-xs font-body text-neutral-400">
                                Pick a champion in Draft or click one below to
                                inspect runes, summoner spells, starters, boots
                                &amp; up to 5 core build paths.
                            </p>
                        </div>

                        <div class="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-8 gap-2">
                            <For each={filteredLookupChampions()}>
                                {(champ) => (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            selectChampionLookup(champ.champId)
                                        }
                                        class="flex flex-col items-center gap-1.5 p-2 rounded-md bg-neutral-900/90 border border-white/10 hover:border-blue-400/60 hover:bg-neutral-800/80 transition"
                                    >
                                        <Show when={ddragonVersion()}>
                                            <img
                                                src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${champ.alias}.png`}
                                                alt={champ.displayName}
                                                loading="lazy"
                                                class="w-10 h-10 rounded border border-white/15 object-cover scale-[1.08]"
                                            />
                                        </Show>
                                        <span class="text-[11px] font-body text-neutral-200 truncate w-full text-center">
                                            {champ.displayName}
                                        </span>
                                    </button>
                                )}
                            </For>
                        </div>
                    </div>
                }
            >
                {(target) => (
                    <ChampionBuildsView
                        mode="champ_select"
                        champId={target().champId}
                        champAlias={target().alias}
                        champName={target().displayName}
                        requestedRole={requestedRole()}
                        onSelectRole={setTargetRoleOverride}
                        isSelf={target().isSelf}
                        resetKey={target().overrideKey}
                    />
                )}
            </Show>
        </div>
    );
}
