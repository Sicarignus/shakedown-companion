import { For, Show, createEffect, createMemo } from "solid-js";
import type { LivePlayerData } from "@draftgap/core/src/cooldowns/types";
import { mapRiotPositionToRole } from "@draftgap/core/src/draft/history";
import type { Role } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLiveGame } from "../../../contexts/LiveGameContext";
import { useUser } from "../../../contexts/UserContext";
import { championName } from "../../../utils/i18n";
import { resolveDatasetChampionKey } from "../../../utils/loadingRoleSync";
import { cn } from "../../../utils/style";
import { ChampionBuildsView } from "./ChampionBuildsView";

type ResolvedAllyPlayer = {
    allyKey: string;
    player: LivePlayerData;
    champId: string;
    alias: string;
    displayName: string;
    detectedRole: Role | null;
    isSelf: boolean;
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

export function AllyBuildsPanel() {
    const { dataset, staticGameData, itemBuilds } = useDataset();
    const {
        allyTeam,
        buildTarget,
        selectBuildAlly,
        autoSelfChampionKey,
        setAutoSelfChampionKey,
        buildRoleOverrides,
        setBuildRoleOverride,
    } = useDraft();
    const { config } = useUser();
    const { snapshot } = useLiveGame();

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
                    alias:
                        staticChamp?.alias ??
                        champData?.id ??
                        player.championName,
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

    createEffect(() => {
        const selfMember = allyPlayers().find((a) => a.isSelf);
        if (selfMember && autoSelfChampionKey() !== selfMember.champId) {
            setAutoSelfChampionKey(selfMember.champId);
        }
    });

    const selectedAlly = createMemo(() => {
        const list = allyPlayers();
        if (list.length === 0) return undefined;
        const target = buildTarget();
        if (target.mode === "manual" && target.championKey) {
            const matched = list.find((a) => a.champId === target.championKey);
            if (matched) return matched;
        }
        const rememberedSelf = autoSelfChampionKey();
        return (
            list.find((a) => a.isSelf) ??
            (rememberedSelf
                ? list.find((a) => a.champId === rememberedSelf)
                : undefined) ??
            list[0]
        );
    });

    const ddragonVersion = () =>
        staticGameData()?.ddragonVersion ??
        itemBuilds()?.ddragonVersion ??
        dataset()?.version ??
        "";

    const requestedRole = createMemo(() => {
        const ally = selectedAlly();
        if (!ally) return null;
        return buildRoleOverrides()[ally.champId] ?? ally.detectedRole;
    });

    return (
        <Show
            when={selectedAlly()}
            fallback={
                <section class="flex flex-col items-center justify-center min-w-0 min-h-0 bg-[#131418] border border-white/10 rounded-lg p-6">
                    <p class="text-xs font-body text-neutral-400">
                        Waiting for ally team data from the active match.
                    </p>
                </section>
            }
        >
            {(ally) => (
                <ChampionBuildsView
                    mode="in_game"
                    champId={ally().champId}
                    champAlias={ally().alias}
                    champName={ally().displayName}
                    requestedRole={requestedRole()}
                    onSelectRole={(role) =>
                        setBuildRoleOverride(ally().champId, role)
                    }
                    isSelf={ally().isSelf}
                    inventoryIds={ally().player.itemIds}
                    resetKey={ally().champId}
                    headerRightSlot={
                        <div class="flex items-center gap-1.5 shrink-0">
                            <For each={allyPlayers()}>
                                {(member) => {
                                    const isSelected = () =>
                                        selectedAlly()?.champId ===
                                        member.champId;
                                    return (
                                        <button
                                            type="button"
                                            title={member.displayName}
                                            onClick={() =>
                                                selectBuildAlly(member.champId)
                                            }
                                            class={cn(
                                                "relative w-8 h-8 xl:w-9 xl:h-9 rounded-md overflow-hidden border transition bg-neutral-950",
                                                isSelected()
                                                    ? "border-blue-400 ring-2 ring-blue-400/45 scale-105"
                                                    : member.isSelf
                                                      ? "border-blue-400/50 opacity-85 hover:opacity-100"
                                                      : "border-white/15 opacity-60 hover:opacity-95",
                                            )}
                                        >
                                            <img
                                                src={`https://ddragon.leagueoflegends.com/cdn/${ddragonVersion()}/img/champion/${member.alias}.png`}
                                                alt={member.displayName}
                                                loading="lazy"
                                                class="w-full h-full object-cover scale-[1.11]"
                                            />
                                        </button>
                                    );
                                }}
                            </For>
                        </div>
                    }
                />
            )}
        </Show>
    );
}
