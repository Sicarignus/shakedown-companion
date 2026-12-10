import { For, Show, createEffect, createMemo, createSignal, on } from "solid-js";
import { Icon } from "solid-heroicons";
import { check } from "solid-heroicons/solid-mini";
import {
    evaluateItemRecipe,
    isItemOwned,
    resolveRoleBuild,
} from "@draftgap/core/src/builds/itemBuilds";
import type {
    CoreBuildEntry,
    ItemBuildsDataset,
    StaticItemMeta,
} from "@draftgap/core/src/builds/types";
import type {
    LivePlayerData,
    StaticSpellData,
} from "@draftgap/core/src/cooldowns/types";
import { mapRiotPositionToRole } from "@draftgap/core/src/draft/history";
import {
    ROLES,
    Role,
    SHORT_ROLE_LABELS,
} from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { useUser } from "../../../contexts/UserContext";
import { tooltip } from "../../../directives/tooltip";
import { championName } from "../../../utils/i18n";
import { resolveDatasetChampionKey } from "../../../utils/loadingRoleSync";
import { cn } from "../../../utils/style";
import { RoleIcon } from "../../icons/roles/RoleIcon";
// eslint-disable-next-line
tooltip;

type ResolvedAllyPlayer = {
    allyKey: string;
    player: LivePlayerData;
    champId: string;
    alias: string;
    displayName: string;
    detectedRole: Role | null;
    isSelf: boolean;
};

type GroupedItemCount = {
    itemId: string;
    count: number;
};

type BuildPathComponentSlot = {
    itemId: string;
    goldTotal: number;
    checked: boolean;
};

type CoreBuildDisplayBadge = {
    text: string;
    classes: string;
};

function normalizeIdentifier(value: string | null | undefined) {
    return value?.trim().toLowerCase() ?? "";
}

function extractGameName(riotId: string | null | undefined) {
    const clean = normalizeIdentifier(riotId);
    const idx = clean.indexOf("#");
    return idx >= 0 ? clean.slice(0, idx) : clean;
}

function matchesActivePlayer(
    player: LivePlayerData,
    activeRiotId: string | null,
) {
    const targetFull = normalizeIdentifier(activeRiotId);
    if (!targetFull) return false;
    const playerFull = normalizeIdentifier(player.riotId);
    if (playerFull && playerFull === targetFull) return true;
    const targetName = extractGameName(activeRiotId);
    const playerName = extractGameName(player.riotId);
    return Boolean(targetName && playerName && targetName === playerName);
}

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

function groupStarterItemIds(itemIds: readonly string[]) {
    const grouped: GroupedItemCount[] = [];
    const indexById = new Map<string, number>();

    for (const id of itemIds) {
        const existingIdx = indexById.get(id);
        if (existingIdx !== undefined) {
            grouped[existingIdx]!.count += 1;
        } else {
            indexById.set(id, grouped.length);
            grouped.push({ itemId: id, count: 1 });
        }
    }

    return grouped;
}

function computeHonestCoreBadges(
    coreBuilds: readonly CoreBuildEntry[],
): CoreBuildDisplayBadge[] {
    if (coreBuilds.length === 0) return [];
    const row0Wr = coreBuilds[0]!.winrate;
    const maxOtherWr = coreBuilds
        .slice(1)
        .reduce((best, b) => Math.max(best, b.winrate), -1);
    const row0IsBestWr = row0Wr >= maxOtherWr;

    const bestAltIdx = row0IsBestWr
        ? -1
        : coreBuilds.reduce(
              (bestIdx, b, i) =>
                  i > 0 &&
                  (bestIdx === -1 || b.winrate > coreBuilds[bestIdx]!.winrate)
                      ? i
                      : bestIdx,
              -1,
          );

    let altCounter = 0;
    return coreBuilds.map((entry, idx) => {
        if (idx === 0) {
            if (row0IsBestWr) {
                return {
                    text: "POPULAR · BEST WR",
                    classes:
                        "bg-emerald-500/15 border-emerald-400/40 text-emerald-300",
                };
            }
            return {
                text: "POPULAR",
                classes: "bg-blue-500/15 border-blue-400/35 text-blue-300",
            };
        }

        if (!row0IsBestWr && idx === bestAltIdx && entry.winrate > row0Wr) {
            return {
                text: "HIGHEST WR",
                classes:
                    "bg-emerald-500/15 border-emerald-400/35 text-emerald-300",
            };
        }

        altCounter++;
        return {
            text: `ALT #${altCounter}`,
            classes: "bg-neutral-800 border-white/10 text-neutral-300",
        };
    });
}

function expandDirectBuildPathComponents(
    targetItemId: string,
    inventoryIds: readonly number[],
    itemMeta: Record<string, StaticItemMeta>,
) {
    const recipe = evaluateItemRecipe(targetItemId, inventoryIds, itemMeta);
    const directFrom = itemMeta[targetItemId]?.from ?? [];

    if (directFrom.length === 0) {
        return {
            owned: recipe.owned,
            slots: [] as BuildPathComponentSlot[],
        };
    }

    const remainingOwnedByComp = new Map<string, number>();
    if (!recipe.owned) {
        for (const comp of recipe.components) {
            remainingOwnedByComp.set(comp.itemId, comp.ownedCount);
        }
    }

    const slots: BuildPathComponentSlot[] = directFrom.map((compId) => {
        const availableOwned = remainingOwnedByComp.get(compId) ?? 0;
        const checked = !recipe.owned && availableOwned > 0;
        if (checked) {
            remainingOwnedByComp.set(compId, availableOwned - 1);
        }
        return {
            itemId: compId,
            goldTotal: itemMeta[compId]?.goldTotal ?? 0,
            checked,
        };
    });

    return {
        owned: recipe.owned,
        slots,
    };
}

function ItemRecipeTooltipContent(props: {
    itemId: string;
    inventoryIds: readonly number[];
    itemMeta: Record<string, StaticItemMeta>;
    ddragonVersion: string;
}) {
    const meta = () => props.itemMeta[props.itemId];
    const recipe = createMemo(() =>
        evaluateItemRecipe(props.itemId, props.inventoryIds, props.itemMeta),
    );
    const totalGold = () => meta()?.goldTotal ?? 0;
    const itemName = () => meta()?.name ?? `Item ${props.itemId}`;
    const iconFile = () => meta()?.icon ?? `${props.itemId}.png`;

    return (
        <div class="flex flex-col gap-1.5 min-w-[195px] max-w-[265px] text-xs font-body">
            <div class="flex items-center justify-between gap-3 border-b border-white/10 pb-1.5">
                <div class="flex items-center gap-1.5 min-w-0">
                    <img
                        src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/item/${iconFile()}`}
                        alt={itemName()}
                        class="w-5 h-5 rounded border border-white/15 shrink-0"
                    />
                    <span class="font-semibold text-neutral-100 truncate">
                        {itemName()}
                    </span>
                </div>
                <Show when={totalGold() > 0}>
                    <span class="font-semibold tabular-nums text-amber-300 shrink-0">
                        {totalGold().toLocaleString()}g
                    </span>
                </Show>
            </div>

            <Show
                when={!recipe().owned}
                fallback={
                    <div class="flex items-center justify-between gap-2 py-0.5">
                        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 font-semibold">
                            <Icon path={check} class="w-3.5 h-3.5" />
                            <span>Owned</span>
                        </span>
                    </div>
                }
            >
                <Show when={recipe().components.length > 0}>
                    <div class="flex flex-col gap-1">
                        <For each={recipe().components}>
                            {(comp) => {
                                const fullyOwned = () =>
                                    comp.ownedCount >= comp.requiredCount;
                                const partialOwned = () =>
                                    comp.ownedCount > 0 &&
                                    comp.ownedCount < comp.requiredCount;
                                return (
                                    <div
                                        class={cn(
                                            "flex items-center justify-between gap-2.5",
                                            fullyOwned()
                                                ? "text-emerald-300"
                                                : "text-neutral-300",
                                        )}
                                    >
                                        <div class="flex items-center gap-1.5 min-w-0">
                                            <img
                                                src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/item/${comp.icon}`}
                                                alt={comp.name}
                                                class={cn(
                                                    "w-4 h-4 rounded border shrink-0",
                                                    fullyOwned()
                                                        ? "border-emerald-400/70"
                                                        : "border-white/15",
                                                )}
                                            />
                                            <span
                                                class={cn(
                                                    "truncate",
                                                    fullyOwned() &&
                                                        "line-through opacity-80",
                                                )}
                                            >
                                                {comp.name}
                                            </span>
                                            <Show when={comp.requiredCount > 1}>
                                                <span
                                                    class={cn(
                                                        "px-1 rounded text-[10px] font-semibold tabular-nums shrink-0",
                                                        fullyOwned()
                                                            ? "bg-emerald-500/20 text-emerald-300"
                                                            : partialOwned()
                                                              ? "bg-amber-500/20 text-amber-300"
                                                              : "bg-neutral-700 text-neutral-300",
                                                    )}
                                                >
                                                    {comp.ownedCount}/
                                                    {comp.requiredCount}
                                                </span>
                                            </Show>
                                        </div>
                                        <div class="flex items-center gap-1 shrink-0 tabular-nums">
                                            <Show when={fullyOwned()}>
                                                <Icon
                                                    path={check}
                                                    class="w-3 h-3 text-emerald-400"
                                                />
                                            </Show>
                                            <span class="text-neutral-400">
                                                {comp.goldTotal}g
                                            </span>
                                        </div>
                                    </div>
                                );
                            }}
                        </For>
                    </div>
                </Show>

                <Show when={totalGold() > 0}>
                    <div
                        class={cn(
                            "flex items-center justify-between gap-3 pt-1",
                            recipe().components.length > 0 &&
                                "border-t border-white/10 mt-0.5",
                        )}
                    >
                        <span class="text-neutral-400">Remaining</span>
                        <span class="font-semibold tabular-nums text-amber-300">
                            {recipe().remainingGold.toLocaleString()}g left
                        </span>
                    </div>
                </Show>
            </Show>
        </div>
    );
}

function BuildItemIcon(props: {
    itemId: string;
    inventoryIds: readonly number[];
    itemMeta: Record<string, StaticItemMeta>;
    ddragonVersion: string;
    sizeClass?: string;
    stackCount?: number;
    forceChecked?: boolean;
    accentBorder?: boolean;
}) {
    const owned = createMemo(
        () =>
            props.forceChecked ??
            isItemOwned(props.itemId, props.inventoryIds, props.itemMeta),
    );
    const meta = () => props.itemMeta[props.itemId];
    const iconFile = () => meta()?.icon ?? `${props.itemId}.png`;
    const itemName = () => meta()?.name ?? `Item ${props.itemId}`;
    const hasStackBadge = () => (props.stackCount ?? 1) > 1;

    return (
        <div
            data-tooltip-delay="100"
            class={cn(
                "relative rounded overflow-hidden bg-neutral-950 border shrink-0 transition",
                props.sizeClass ?? "w-9 h-9",
                owned()
                    ? "border-emerald-400 ring-1 ring-emerald-400/75"
                    : props.accentBorder
                      ? "border-amber-400/55 ring-1 ring-amber-400/20 hover:border-amber-300"
                      : "border-white/15 hover:border-white/35",
            )}
            // @ts-ignore
            use:tooltip={{
                placement: "top",
                content: () => (
                    <ItemRecipeTooltipContent
                        itemId={props.itemId}
                        inventoryIds={props.inventoryIds}
                        itemMeta={props.itemMeta}
                        ddragonVersion={props.ddragonVersion}
                    />
                ),
            }}
        >
            <img
                src={`https://ddragon.leagueoflegends.com/cdn/${props.ddragonVersion}/img/item/${iconFile()}`}
                alt={itemName()}
                loading="lazy"
                class="w-full h-full object-cover"
            />
            <Show when={hasStackBadge()}>
                <span class="absolute bottom-0 right-0 px-1 py-0 text-[10px] font-bold leading-tight bg-black/85 text-neutral-100 rounded-tl tabular-nums">
                    {props.stackCount}
                </span>
            </Show>
            <Show when={owned()}>
                <span
                    class={cn(
                        "absolute w-3.5 h-3.5 bg-emerald-500 text-neutral-950 flex items-center justify-center shadow",
                        hasStackBadge()
                            ? "top-0 right-0 rounded-bl"
                            : "bottom-0 right-0 rounded-tl",
                    )}
                >
                    <Icon path={check} class="w-2.5 h-2.5" />
                </span>
            </Show>
        </div>
    );
}

function resolveAvailableBuildRoles(
    builds: ItemBuildsDataset["builds"],
    champId: string,
) {
    const champRoles = builds[champId];
    if (!champRoles) return [] as Role[];
    return ROLES.filter((r) => Boolean(champRoles[String(r)]));
}

function resolveDisplayedRole(
    builds: ItemBuildsDataset["builds"],
    champId: string,
    requestedRole: Role | null,
): Role | null {
    const champRoles = builds[champId];
    if (!champRoles) return requestedRole;
    if (requestedRole !== null && champRoles[String(requestedRole)]) {
        return requestedRole;
    }

    let bestRole: Role | null = requestedRole;
    let bestGames = -1;
    for (const r of ROLES) {
        const entry = champRoles[String(r)];
        if (entry && entry.games > bestGames) {
            bestGames = entry.games;
            bestRole = r;
        }
    }
    return bestRole;
}

function CoreBuildPathStrip(props: {
    selectedCore: CoreBuildEntry;
    topStarter: { itemIds: string[] } | undefined;
    topBootItemId: string | undefined;
    inventoryIds: readonly number[];
    itemMeta: Record<string, StaticItemMeta>;
    ddragonVersion: string;
}) {
    const item1 = () => props.selectedCore.itemIds[0];
    const item2 = () => props.selectedCore.itemIds[1];

    const groupedStarter = createMemo(() =>
        props.topStarter ? groupStarterItemIds(props.topStarter.itemIds) : [],
    );
    const starterGold = createMemo(() => {
        const meta = props.itemMeta;
        return (props.topStarter?.itemIds ?? []).reduce(
            (sum, id) => sum + (meta[id]?.goldTotal ?? 0),
            0,
        );
    });

    const item1Path = createMemo(() =>
        expandDirectBuildPathComponents(
            item1(),
            props.inventoryIds,
            props.itemMeta,
        ),
    );
    const item2Path = createMemo(() =>
        expandDirectBuildPathComponents(
            item2(),
            props.inventoryIds,
            props.itemMeta,
        ),
    );

    return (
        <div class="flex flex-col gap-1.5 min-w-0">
            <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                Core Build Path
            </span>
            <div class="rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-2 flex flex-wrap items-center gap-x-1.5 gap-y-2 min-w-0">
                <Show when={groupedStarter().length > 0}>
                    <div class="flex flex-col items-center gap-0.5 shrink-0">
                        <div class="flex items-center gap-1">
                            <For each={groupedStarter()}>
                                {(s) => (
                                    <BuildItemIcon
                                        itemId={s.itemId}
                                        stackCount={s.count}
                                        inventoryIds={props.inventoryIds}
                                        itemMeta={props.itemMeta}
                                        ddragonVersion={props.ddragonVersion}
                                        sizeClass="w-7 h-7"
                                    />
                                )}
                            </For>
                        </div>
                        <span class="text-[10px] font-body text-neutral-400 tabular-nums leading-none">
                            {starterGold()}g
                        </span>
                    </div>
                    <span class="text-neutral-500 text-xs font-semibold px-0.5 select-none">
                        &rarr;
                    </span>
                </Show>

                <Show when={item1Path().slots.length > 0}>
                    <div class="flex items-center gap-1 flex-wrap">
                        <For each={item1Path().slots}>
                            {(slot) => (
                                <div class="flex flex-col items-center gap-0.5 shrink-0">
                                    <BuildItemIcon
                                        itemId={slot.itemId}
                                        forceChecked={slot.checked}
                                        inventoryIds={props.inventoryIds}
                                        itemMeta={props.itemMeta}
                                        ddragonVersion={props.ddragonVersion}
                                        sizeClass="w-7 h-7"
                                    />
                                    <span class="text-[10px] font-body text-neutral-400 tabular-nums leading-none">
                                        {slot.goldTotal}g
                                    </span>
                                </div>
                            )}
                        </For>
                    </div>
                    <span class="text-neutral-500 text-xs font-semibold px-0.5 select-none">
                        &rarr;
                    </span>
                </Show>

                <div class="flex flex-col items-center gap-0.5 shrink-0">
                    <BuildItemIcon
                        itemId={item1()}
                        accentBorder
                        inventoryIds={props.inventoryIds}
                        itemMeta={props.itemMeta}
                        ddragonVersion={props.ddragonVersion}
                        sizeClass="w-8 h-8"
                    />
                    <span class="text-[10px] font-semibold text-amber-300 tabular-nums leading-none">
                        {props.itemMeta[item1()]?.goldTotal ?? 0}g
                    </span>
                </div>

                <Show when={props.topBootItemId}>
                    {(bootId) => (
                        <>
                            <span class="text-neutral-500 text-xs font-semibold px-0.5 select-none">
                                &rarr;
                            </span>
                            <div class="flex flex-col items-center gap-0.5 shrink-0">
                                <BuildItemIcon
                                    itemId={bootId()}
                                    inventoryIds={props.inventoryIds}
                                    itemMeta={props.itemMeta}
                                    ddragonVersion={props.ddragonVersion}
                                    sizeClass="w-7 h-7"
                                />
                                <span class="text-[10px] font-body text-neutral-400 tabular-nums leading-none">
                                    {props.itemMeta[bootId()]?.goldTotal ?? 0}g
                                </span>
                            </div>
                        </>
                    )}
                </Show>

                <Show when={item2Path().slots.length > 0}>
                    <span class="text-neutral-500 text-xs font-semibold px-0.5 select-none">
                        &rarr;
                    </span>
                    <div class="flex items-center gap-1 flex-wrap">
                        <For each={item2Path().slots}>
                            {(slot) => (
                                <div class="flex flex-col items-center gap-0.5 shrink-0">
                                    <BuildItemIcon
                                        itemId={slot.itemId}
                                        forceChecked={slot.checked}
                                        inventoryIds={props.inventoryIds}
                                        itemMeta={props.itemMeta}
                                        ddragonVersion={props.ddragonVersion}
                                        sizeClass="w-7 h-7"
                                    />
                                    <span class="text-[10px] font-body text-neutral-400 tabular-nums leading-none">
                                        {slot.goldTotal}g
                                    </span>
                                </div>
                            )}
                        </For>
                    </div>
                </Show>

                <span class="text-neutral-500 text-xs font-semibold px-0.5 select-none">
                    &rarr;
                </span>
                <div class="flex flex-col items-center gap-0.5 shrink-0">
                    <BuildItemIcon
                        itemId={item2()}
                        accentBorder
                        inventoryIds={props.inventoryIds}
                        itemMeta={props.itemMeta}
                        ddragonVersion={props.ddragonVersion}
                        sizeClass="w-8 h-8"
                    />
                    <span class="text-[10px] font-semibold text-amber-300 tabular-nums leading-none">
                        {props.itemMeta[item2()]?.goldTotal ?? 0}g
                    </span>
                </div>
            </div>
        </div>
    );
}

export function AllyBuildsPanel() {
    const { dataset, staticGameData, itemBuilds } = useDataset();
    const { allyTeam } = useDraft();
    const { config } = useUser();
    const {
        snapshot,
        selectedAllyKey,
        setSelectedAllyKey,
        allyRoleOverrides,
        setAllyRoleOverride,
    } = useLiveGame();

    const [selectedCoreIdx, setSelectedCoreIdx] = createSignal(0);

    const allyPlayers = createMemo<ResolvedAllyPlayer[]>(() => {
        const snap = snapshot();
        const currDataset = dataset();
        const staticData = staticGameData();
        if (!snap.activePlayerTeam || !currDataset) return [];

        const rawAllies = snap.players.filter(
            (p) => p.team === snap.activePlayerTeam,
        );

        const resolved = rawAllies
            .map((player) => {
                const champKey = resolveDatasetChampionKey(
                    player,
                    currDataset.championData,
                );
                if (!champKey) return undefined;

                const champData = currDataset.championData[champKey];
                const staticChamp = staticData?.champions[champKey];
                const draftMatch = allyTeam.find(
                    (slot) => slot.championKey === champKey,
                );
                const detectedRole =
                    mapRiotPositionToRole(player.position) ??
                    draftMatch?.role ??
                    null;

                const allyKey = player.riotId.trim() || champKey;
                return {
                    allyKey,
                    player,
                    champId: champKey,
                    alias: staticChamp?.alias ?? champData?.id ?? player.championName,
                    displayName: champData
                        ? championName(champData, config)
                        : player.championName,
                    detectedRole,
                    isSelf: matchesActivePlayer(player, snap.activePlayerRiotId),
                };
            })
            .filter((x): x is ResolvedAllyPlayer => x !== undefined);

        resolved.sort(
            (a, b) => (a.detectedRole ?? 99) - (b.detectedRole ?? 99),
        );
        return resolved;
    });

    const selectedAlly = createMemo(() => {
        const list = allyPlayers();
        if (list.length === 0) return undefined;
        const explicitKey = selectedAllyKey();
        if (explicitKey) {
            const matched = list.find((a) => a.allyKey === explicitKey);
            if (matched) return matched;
        }
        return list.find((a) => a.isSelf) ?? list[0];
    });

    const ddragonVersion = () =>
        staticGameData()?.ddragonVersion ??
        itemBuilds()?.ddragonVersion ??
        dataset()?.version ??
        "";

    const itemMeta = () => staticGameData()?.itemMeta ?? {};

    const requestedRole = createMemo(() => {
        const ally = selectedAlly();
        if (!ally) return null;
        return allyRoleOverrides()[ally.allyKey] ?? ally.detectedRole;
    });

    const roleBuild = createMemo(() => {
        const ally = selectedAlly();
        const builds = itemBuilds()?.builds;
        if (!ally || !builds) return undefined;
        return resolveRoleBuild(builds, ally.champId, requestedRole());
    });

    const displayedRole = createMemo(() => {
        const ally = selectedAlly();
        const builds = itemBuilds()?.builds;
        if (!ally) return null;
        if (!builds) return requestedRole();
        return resolveDisplayedRole(builds, ally.champId, requestedRole());
    });

    const availableRoles = createMemo(() => {
        const ally = selectedAlly();
        const builds = itemBuilds()?.builds;
        if (!ally || !builds) return [] as Role[];
        return resolveAvailableBuildRoles(builds, ally.champId);
    });

    const skillOrder = createMemo(() => {
        const ally = selectedAlly();
        const staticData = staticGameData();
        if (!ally || !staticData) return undefined;
        const orders = staticData.skillOrders[ally.champId];
        if (!orders) return undefined;
        const r = displayedRole();
        if (r !== null && orders[String(r)]) {
            return orders[String(r)];
        }
        return Object.values(orders).find(Boolean);
    });

    const selectedChampSpellsBySlot = createMemo(() => {
        const ally = selectedAlly();
        const staticData = staticGameData();
        const map = new Map<string, StaticSpellData>();
        if (!ally || !staticData) return map;
        const champ = staticData.champions[ally.champId];
        for (const spell of champ?.spells ?? []) {
            map.set(spell.slot, spell);
        }
        return map;
    });

    createEffect(
        on(
            [() => selectedAlly()?.allyKey, displayedRole],
            () => {
                setSelectedCoreIdx(0);
            },
        ),
    );

    return (
        <section class="flex flex-col min-w-0 min-h-0 bg-[#131418] border border-white/10 rounded-lg p-3 sm:p-3.5 min-[1100px]:overflow-y-auto">
            <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-white/10 shrink-0 min-w-0">
                <div class="flex items-center gap-2 min-w-0">
                    <span class="w-1 h-5 rounded-full bg-blue-400/85 shrink-0" />
                    <Show when={selectedAlly()}>
                        {(ally) => (
                            <div class="flex items-center gap-2 min-w-0 flex-wrap">
                                <h2 class="text-base sm:text-lg font-semibold uppercase tracking-wide text-neutral-100 truncate">
                                    {ally().displayName}
                                </h2>
                                <Show
                                    when={availableRoles().length > 1}
                                    fallback={
                                        <Show when={displayedRole() !== null}>
                                            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-800 border border-white/10 text-[11px] font-semibold uppercase text-blue-300 shrink-0">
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
                                                setAllyRoleOverride(
                                                    ally().allyKey,
                                                    val,
                                                );
                                            }
                                        }}
                                        class="rounded bg-neutral-800 hover:bg-neutral-700 border border-white/15 px-2 py-0.5 text-[11px] font-semibold uppercase text-blue-300 focus:outline-none cursor-pointer shrink-0"
                                    >
                                        <For each={availableRoles()}>
                                            {(r) => (
                                                <option
                                                    value={String(r)}
                                                    selected={
                                                        displayedRole() === r
                                                    }
                                                >
                                                    {SHORT_ROLE_LABELS[r]}
                                                </option>
                                            )}
                                        </For>
                                    </select>
                                </Show>
                                <Show when={ally().isSelf}>
                                    <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase bg-blue-500/15 border border-blue-400/35 text-blue-300 shrink-0">
                                        YOU
                                    </span>
                                </Show>
                                <Show when={roleBuild()}>
                                    {(b) => (
                                        <span class="text-xs font-body text-neutral-400 tabular-nums">
                                            {formatCompactGames(b().games)}{" "}
                                            games &middot;{" "}
                                            {b().source === "30-days"
                                                ? "30d"
                                                : "Patch"}
                                        </span>
                                    )}
                                </Show>
                            </div>
                        )}
                    </Show>
                </div>

                <div class="flex items-center gap-1.5 shrink-0">
                    <For each={allyPlayers()}>
                        {(ally) => {
                            const isSelected = () =>
                                selectedAlly()?.allyKey === ally.allyKey;
                            return (
                                <button
                                    type="button"
                                    title={ally.displayName}
                                    onClick={() =>
                                        setSelectedAllyKey(ally.allyKey)
                                    }
                                    class={cn(
                                        "relative w-9 h-9 xl:w-10 xl:h-10 rounded-md overflow-hidden border transition bg-neutral-950",
                                        isSelected()
                                            ? "border-blue-400 ring-2 ring-blue-400/45 scale-105"
                                            : ally.isSelf
                                              ? "border-blue-400/50 opacity-85 hover:opacity-100"
                                              : "border-white/15 opacity-60 hover:opacity-95",
                                    )}
                                >
                                    <img
                                        src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${ally.alias}.png`}
                                        alt={ally.displayName}
                                        loading="lazy"
                                        class="w-full h-full object-cover scale-[1.11]"
                                    />
                                </button>
                            );
                        }}
                    </For>
                </div>
            </div>

            <Show
                when={itemBuilds()}
                fallback={
                    <div class="flex-1 flex items-center justify-center p-4">
                        <div class="max-w-sm text-center rounded-md bg-[#16171b] border border-white/10 p-4">
                            <p class="text-sm font-semibold uppercase text-neutral-200">
                                Item Builds Unavailable
                            </p>
                            <p class="mt-1 text-xs font-body text-neutral-400">
                                Could not load item build statistics right now.
                            </p>
                        </div>
                    </div>
                }
            >
                <Show
                    when={roleBuild()}
                    fallback={
                        <div class="flex-1 flex items-center justify-center p-4">
                            <p class="text-xs font-body text-neutral-400">
                                No build statistics available for this
                                champion.
                            </p>
                        </div>
                    }
                >
                    {(build) => {
                        const inventoryIds = () =>
                            selectedAlly()?.player.itemIds ?? [];
                        const badges = createMemo(() =>
                            computeHonestCoreBadges(build().coreBuilds),
                        );
                        const activeCore = () =>
                            build().coreBuilds[selectedCoreIdx()] ??
                            build().coreBuilds[0];

                        return (
                            <div class="flex flex-col gap-3 min-w-0">
                                <Show when={skillOrder()}>
                                    {(order) => (
                                        <div class="flex items-center justify-between gap-2 rounded-md bg-neutral-900/90 border border-white/10 px-3 py-1.5 min-w-0">
                                            <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400 shrink-0">
                                                Skill Priority
                                            </span>
                                            <div class="flex items-center gap-1.5">
                                                <For each={order()}>
                                                    {(slot, idx) => {
                                                        const spell = () =>
                                                            selectedChampSpellsBySlot().get(
                                                                slot,
                                                            );
                                                        return (
                                                            <>
                                                                <Show
                                                                    when={
                                                                        idx() >
                                                                        0
                                                                    }
                                                                >
                                                                    <span class="text-neutral-500 text-xs font-semibold select-none">
                                                                        &rarr;
                                                                    </span>
                                                                </Show>
                                                                <Show
                                                                    when={spell()}
                                                                    fallback={
                                                                        <span class="w-7 h-7 rounded border border-white/15 bg-neutral-800 flex items-center justify-center text-xs font-bold text-neutral-100">
                                                                            {
                                                                                slot
                                                                            }
                                                                        </span>
                                                                    }
                                                                >
                                                                    {(s) => (
                                                                        <div
                                                                            title={`${s().name} (${slot})`}
                                                                            class="relative w-7 h-7 xl:w-8 xl:h-8 rounded overflow-hidden border border-white/15 bg-neutral-950 shrink-0"
                                                                        >
                                                                            <img
                                                                                src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/spell/${s().icon}`}
                                                                                alt={
                                                                                    s()
                                                                                        .name
                                                                                }
                                                                                loading="lazy"
                                                                                class="w-full h-full object-cover"
                                                                            />
                                                                            <span class="absolute bottom-0 right-0 px-1 py-0 text-[9px] font-bold leading-tight bg-black/85 text-neutral-100 rounded-tl">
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
                                    )}
                                </Show>

                                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div class="rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-2 flex flex-col gap-1.5 min-w-0">
                                        <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                                            Starter Items
                                        </span>
                                        <Show
                                            when={build().starters.length > 0}
                                            fallback={
                                                <span class="text-xs text-neutral-500">
                                                    —
                                                </span>
                                            }
                                        >
                                            <div class="flex flex-col gap-1.5">
                                                <For
                                                    each={build().starters.slice(
                                                        0,
                                                        2,
                                                    )}
                                                >
                                                    {(starter) => {
                                                        const grouped = () =>
                                                            groupStarterItemIds(
                                                                starter.itemIds,
                                                            );
                                                        return (
                                                            <div class="flex items-center justify-between gap-2 min-w-0">
                                                                <div class="flex items-center gap-1 flex-wrap min-w-0">
                                                                    <For
                                                                        each={grouped()}
                                                                    >
                                                                        {(
                                                                            item,
                                                                        ) => (
                                                                            <BuildItemIcon
                                                                                itemId={
                                                                                    item.itemId
                                                                                }
                                                                                stackCount={
                                                                                    item.count
                                                                                }
                                                                                inventoryIds={inventoryIds()}
                                                                                itemMeta={itemMeta()}
                                                                                ddragonVersion={ddragonVersion()}
                                                                                sizeClass="w-8 h-8 xl:w-9 xl:h-9"
                                                                            />
                                                                        )}
                                                                    </For>
                                                                </div>
                                                                <div class="text-right tabular-nums leading-tight shrink-0">
                                                                    <div
                                                                        class={cn(
                                                                            "text-xs font-bold",
                                                                            getWinrateClass(
                                                                                starter.winrate,
                                                                            ),
                                                                        )}
                                                                    >
                                                                        {formatPct(
                                                                            starter.winrate,
                                                                        )}
                                                                    </div>
                                                                    <div class="text-[11px] font-body text-neutral-400">
                                                                        {formatPct(
                                                                            starter.pickrate,
                                                                        )}{" "}
                                                                        (
                                                                        {formatCompactGames(
                                                                            starter.games,
                                                                        )}
                                                                        )
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    }}
                                                </For>
                                            </div>
                                        </Show>
                                    </div>

                                    <div class="rounded-md bg-neutral-900/90 border border-white/10 px-2.5 py-2 flex flex-col gap-1.5 min-w-0">
                                        <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                                            Boots
                                        </span>
                                        <Show
                                            when={build().boots.length > 0}
                                            fallback={
                                                <span class="text-xs text-neutral-500">
                                                    —
                                                </span>
                                            }
                                        >
                                            <div class="flex flex-col gap-1.5">
                                                <For
                                                    each={build().boots.slice(
                                                        0,
                                                        3,
                                                    )}
                                                >
                                                    {(boot) => (
                                                        <div class="flex items-center justify-between gap-2 min-w-0">
                                                            <div class="flex items-center gap-2 min-w-0">
                                                                <BuildItemIcon
                                                                    itemId={
                                                                        boot.itemId
                                                                    }
                                                                    inventoryIds={inventoryIds()}
                                                                    itemMeta={itemMeta()}
                                                                    ddragonVersion={ddragonVersion()}
                                                                    sizeClass="w-8 h-8 xl:w-9 xl:h-9"
                                                                />
                                                                <span class="text-xs font-body text-neutral-300 truncate">
                                                                    {itemMeta()[
                                                                        boot
                                                                            .itemId
                                                                    ]?.name ??
                                                                        `Boots ${boot.itemId}`}
                                                                </span>
                                                            </div>
                                                            <div class="text-right tabular-nums leading-tight shrink-0">
                                                                <div
                                                                    class={cn(
                                                                        "text-xs font-bold",
                                                                        getWinrateClass(
                                                                            boot.winrate,
                                                                        ),
                                                                    )}
                                                                >
                                                                    {formatPct(
                                                                        boot.winrate,
                                                                    )}
                                                                </div>
                                                                <div class="text-[11px] font-body text-neutral-400">
                                                                    {formatPct(
                                                                        boot.pickrate,
                                                                    )}{" "}
                                                                    (
                                                                    {formatCompactGames(
                                                                        boot.games,
                                                                    )}
                                                                    )
                                                                </div>
                                                            </div>
                                                        </div>
                                                    )}
                                                </For>
                                            </div>
                                        </Show>
                                    </div>
                                </div>

                                <div class="flex flex-col gap-1.5 min-w-0">
                                    <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                                        Core Builds
                                    </span>
                                    <div class="flex flex-col gap-1.5">
                                        <For each={build().coreBuilds}>
                                            {(core, idx) => {
                                                const isSelected = () =>
                                                    selectedCoreIdx() === idx();
                                                const badge = () =>
                                                    badges()[idx()] ?? {
                                                        text: "CORE",
                                                        classes:
                                                            "bg-neutral-800 border-white/10 text-neutral-300",
                                                    };

                                                return (
                                                    <div
                                                        role="button"
                                                        tabindex={0}
                                                        onClick={() =>
                                                            setSelectedCoreIdx(
                                                                idx(),
                                                            )
                                                        }
                                                        onKeyDown={(e) => {
                                                            if (
                                                                e.key ===
                                                                    "Enter" ||
                                                                e.key === " "
                                                            ) {
                                                                e.preventDefault();
                                                                setSelectedCoreIdx(
                                                                    idx(),
                                                                );
                                                            }
                                                        }}
                                                        class={cn(
                                                            "flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border min-w-0 cursor-pointer transition",
                                                            isSelected()
                                                                ? "bg-blue-500/[0.07] border-blue-400/55 ring-1 ring-blue-400/25"
                                                                : "bg-neutral-900/90 border-white/10 hover:border-white/25",
                                                        )}
                                                    >
                                                        <div class="flex items-center gap-2 min-w-0">
                                                            <span
                                                                class={cn(
                                                                    "min-w-[88px] sm:min-w-[104px] text-center px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide border shrink-0 whitespace-nowrap",
                                                                    badge()
                                                                        .classes,
                                                                )}
                                                            >
                                                                {badge().text}
                                                            </span>

                                                            <div class="flex items-center gap-1 sm:gap-1.5 min-w-0">
                                                                <For
                                                                    each={
                                                                        core.itemIds
                                                                    }
                                                                >
                                                                    {(
                                                                        itemId,
                                                                        itemIdx,
                                                                    ) => (
                                                                        <>
                                                                            <Show
                                                                                when={
                                                                                    itemIdx() >
                                                                                    0
                                                                                }
                                                                            >
                                                                                <span class="text-neutral-500 text-xs font-semibold select-none">
                                                                                    &rarr;
                                                                                </span>
                                                                            </Show>
                                                                            <BuildItemIcon
                                                                                itemId={
                                                                                    itemId
                                                                                }
                                                                                inventoryIds={inventoryIds()}
                                                                                itemMeta={itemMeta()}
                                                                                ddragonVersion={ddragonVersion()}
                                                                                sizeClass="w-[clamp(34px,2.8vw,42px)] h-[clamp(34px,2.8vw,42px)]"
                                                                            />
                                                                        </>
                                                                    )}
                                                                </For>
                                                            </div>
                                                        </div>

                                                        <div class="flex items-center gap-3 shrink-0 tabular-nums">
                                                            <div class="text-right leading-tight">
                                                                <div class="text-xs font-body text-neutral-300">
                                                                    {formatPct(
                                                                        core.pickrate,
                                                                    )}
                                                                </div>
                                                                <div class="text-[11px] font-body text-neutral-500">
                                                                    (
                                                                    {formatCompactGames(
                                                                        core.games,
                                                                    )}
                                                                    )
                                                                </div>
                                                            </div>
                                                            <div
                                                                class={cn(
                                                                    "text-sm font-bold min-w-[48px] text-right",
                                                                    getWinrateClass(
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

                                <Show when={activeCore()}>
                                    {(core) => (
                                        <CoreBuildPathStrip
                                            selectedCore={core()}
                                            topStarter={build().starters[0]}
                                            topBootItemId={
                                                build().boots[0]?.itemId
                                            }
                                            inventoryIds={inventoryIds()}
                                            itemMeta={itemMeta()}
                                            ddragonVersion={ddragonVersion()}
                                        />
                                    )}
                                </Show>

                                <Show when={build().situational.length > 0}>
                                    <div class="flex flex-col gap-1.5 min-w-0">
                                        <span class="text-xs uppercase tracking-wider font-semibold text-neutral-400">
                                            Situational (4th / 5th)
                                        </span>
                                        <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
                                            <For
                                                each={build().situational.slice(
                                                    0,
                                                    6,
                                                )}
                                            >
                                                {(item) => (
                                                    <div class="flex flex-col items-center p-2 rounded-md bg-neutral-900/80 border border-white/10 min-w-0">
                                                        <BuildItemIcon
                                                            itemId={item.itemId}
                                                            inventoryIds={inventoryIds()}
                                                            itemMeta={itemMeta()}
                                                            ddragonVersion={ddragonVersion()}
                                                            sizeClass="w-[clamp(34px,2.8vw,42px)] h-[clamp(34px,2.8vw,42px)]"
                                                        />
                                                        <div class="text-[11px] leading-tight text-center tabular-nums mt-1.5 w-full truncate">
                                                            <div
                                                                class={cn(
                                                                    "font-bold",
                                                                    getWinrateClass(
                                                                        item.winrate,
                                                                    ),
                                                                )}
                                                            >
                                                                {formatPct(
                                                                    item.winrate,
                                                                )}
                                                            </div>
                                                            <div class="text-neutral-400 truncate">
                                                                {formatPct(
                                                                    item.pickrate,
                                                                )}{" "}
                                                                (
                                                                {formatCompactGames(
                                                                    item.games,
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
                            </div>
                        );
                    }}
                </Show>
            </Show>
        </section>
    );
}
