import { Component, Show, createMemo } from "solid-js";
import type { Team } from "@shakedown/core/src/models/Team";
import { winrateToRating } from "@shakedown/core/src/rating/ratings";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLolClient } from "../../../contexts/LolClientContext";
import {
    estimateAramTeamWinrate,
    resolveAramChampionStats,
} from "../../../utils/aramBench";
import { getRatingClass } from "../../../utils/rating";
import { cn } from "../../../utils/style";
import { AllyChampSelectSidebarShell } from "../../draft/AllyChampSelectSidebarShell";

type Props = {
    team?: Team;
    showBans?: boolean;
    previewChampionKey: string | undefined;
    onSelectAlly: (championKey: string, isSelf: boolean) => void;
    collapsed?: boolean;
};

export const AramTeamSidebar: Component<Props> = (props) => {
    const { dataset, aramDataset, aramDataset30Days } = useDataset();
    const { allyTeam, opponentTeam, autoSelfChampionKey } = useDraft();
    const { localPlayerSlotIndex } = useLolClient();

    const teamSide = () => props.team ?? "ally";
    const teamPicks = () =>
        teamSide() === "opponent" ? opponentTeam : allyTeam;

    const champKeys = createMemo(() =>
        teamPicks().map((slot) => slot.championKey),
    );

    const teamEstimate = createMemo(() =>
        estimateAramTeamWinrate(
            champKeys(),
            aramDataset(),
            aramDataset30Days(),
        ),
    );

    const teamBalance = () => teamEstimate().teamBalance;

    const slots = createMemo(() => {
        const primary = aramDataset();
        const fallback30 = aramDataset30Days();
        const srChamps = dataset()?.championData;
        const localIdx = localPlayerSlotIndex();
        const selfKey = autoSelfChampionKey();
        const isAlly = teamSide() === "ally";

        return teamPicks().map((pick, index) => {
            const key = pick.championKey;
            if (!key) {
                return { index, championKey: undefined as string | undefined };
            }
            const resolved = resolveAramChampionStats(key, primary, fallback30);
            const srChamp = srChamps?.[key];
            const isSelf =
                isAlly &&
                (localIdx === index ||
                    (localIdx === -1 &&
                        selfKey !== undefined &&
                        selfKey === key));

            return {
                index,
                championKey: key,
                name: resolved?.stats.name ?? srChamp?.name ?? key,
                winrate: resolved?.stats.winrate,
                used30DayData: resolved?.used30DayData ?? false,
                breakdown: resolved?.breakdown,
                isSelf,
            };
        });
    });

    const estWinrate = () => teamEstimate().estimatedWinrate;
    const estRating = () =>
        teamEstimate().validChampions > 0 ? winrateToRating(estWinrate()) : 0;

    return (
        <AllyChampSelectSidebarShell
            team={teamSide()}
            accentTone="sky"
            heroValue={teamEstimate().validChampions > 0 ? estWinrate() : 0.5}
            heroRating={estRating()}
            heroLabel="Est. Winrate"
            heroFormatFn={(value) => `${(value * 100).toFixed(1)}%`}
            heroTooltip={() => {
                const penalty = teamEstimate().skewPenalty;
                const skewText =
                    penalty > 0
                        ? ` (includes -${(penalty * 100).toFixed(1)}% heavy ${
                              teamBalance().neededType === "magic" ? "AD" : "AP"
                          } damage skew penalty)`
                        : "";
                return `Calibrated ARAM ${
                    teamSide() === "opponent" ? "opponent" : "ally"
                } winrate estimate centered around patch average${skewText}.`;
            }}
            damageBalance={{
                physicalPct: teamBalance().physicalPct,
                magicPct: teamBalance().magicPct,
                truePct: teamBalance().truePct,
                hasData: teamBalance().validChampions > 0,
            }}
            slots={slots()}
            previewChampionKey={props.previewChampionKey}
            onSelectAlly={props.onSelectAlly}
            banRowTeam={props.showBans ? teamSide() : undefined}
            collapsed={props.collapsed}
            renderSlotMeta={(index) => {
                const slot = () => slots()[index];
                return (
                    <div class="flex items-center gap-1.5 min-w-0">
                        <Show when={slot()?.winrate !== undefined}>
                            <span
                                class={cn(
                                    "text-[11px] font-semibold tabular-nums leading-none",
                                    getRatingClass(
                                        winrateToRating(slot()!.winrate!),
                                    ),
                                )}
                            >
                                {(slot()!.winrate! * 100).toFixed(1)}%
                            </span>
                        </Show>
                        <Show when={slot()?.breakdown}>
                            {(bd) => (
                                <span
                                    class={cn(
                                        "text-[10px] font-medium leading-none",
                                        bd().dominantType === "physical"
                                            ? "text-amber-300"
                                            : bd().dominantType === "magic"
                                              ? "text-indigo-300"
                                              : "text-zinc-400",
                                    )}
                                >
                                    {bd().dominantType === "physical"
                                        ? "AD"
                                        : bd().dominantType === "magic"
                                          ? "AP"
                                          : "Mix"}
                                </span>
                            )}
                        </Show>
                        <Show when={slot()?.used30DayData}>
                            <span class="text-[9px] text-amber-300/80 leading-none">
                                30D
                            </span>
                        </Show>
                    </div>
                );
            }}
        />
    );
};
