import { Component, Show, createMemo } from "solid-js";
import { SHORT_ROLE_LABELS } from "@shakedown/core/src/models/Role";
import { winrateToRating } from "@shakedown/core/src/rating/ratings";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraft } from "../../../contexts/DraftContext";
import { useLolClient } from "../../../contexts/LolClientContext";
import { useUser } from "../../../contexts/UserContext";
import { getRatingClass } from "../../../utils/rating";
import { evaluateSrAllRandomTeam } from "../../../utils/srAllRandomBench";
import { cn } from "../../../utils/style";
import { AllyChampSelectSidebarShell } from "../../draft/AllyChampSelectSidebarShell";
import { RoleIcon } from "../../icons/roles/RoleIcon";

type Props = {
    previewChampionKey: string | undefined;
    onSelectAlly: (championKey: string, isSelf: boolean) => void;
    collapsed?: boolean;
};

export const SrAllRandomSidebar: Component<Props> = (props) => {
    const { config } = useUser();
    const { dataset, dataset30Days } = useDataset();
    const { allyTeam, autoSelfChampionKey } = useDraft();
    const { localPlayerSlotIndex } = useLolClient();

    const allySignature = createMemo(() =>
        allyTeam.map((p) => `${p.championKey ?? ""}:${p.role ?? ""}`).join("|"),
    );

    const teamEval = createMemo(() => {
        allySignature();
        return evaluateSrAllRandomTeam({
            allySlots: allyTeam,
            dataset: dataset(),
            dataset30Days: dataset30Days(),
            minPickratePct: config.minPickratePct,
        });
    });

    const slots = createMemo(() => {
        const currData = dataset()?.championData;
        const fullData = dataset30Days()?.championData;
        const localIdx = localPlayerSlotIndex();
        const selfKey = autoSelfChampionKey();
        const evalResult = teamEval();

        return allyTeam.map((pick, index) => {
            const key = pick.championKey;
            if (!key) {
                return { index, championKey: undefined as string | undefined };
            }
            const champ = currData?.[key] ?? fullData?.[key];
            const isSelf =
                localIdx === index ||
                (localIdx === -1 && selfKey !== undefined && selfKey === key);

            return {
                index,
                championKey: key,
                name: champ?.name ?? key,
                role: evalResult.assignedRoles[index],
                winrate: evalResult.allyChampionWinrates[index],
                isSelf,
            };
        });
    });

    return (
        <AllyChampSelectSidebarShell
            accentTone="blue"
            heroValue={
                teamEval().validChampions > 0
                    ? teamEval().currentWinrate
                    : 0.5
            }
            heroRating={
                teamEval().validChampions > 0 ? teamEval().totalRating : 0
            }
            heroLabel="Draft Score"
            heroFormatFn={(value) => (value * 100).toFixed(2)}
            heroTooltip={() =>
                "Calibrated SR Draft Score for your current ally composition (optimal SR roles solved dynamically)."
            }
            damageBalance={teamEval().damageBalance}
            slots={slots()}
            previewChampionKey={props.previewChampionKey}
            onSelectAlly={props.onSelectAlly}
            collapsed={props.collapsed}
            renderSlotMeta={(index) => {
                const slot = () => slots()[index];
                return (
                    <div class="flex items-center gap-1.5 min-w-0">
                        <Show when={slot()?.role !== undefined}>
                            <span class="inline-flex items-center gap-1 text-[10px] font-medium text-blue-300 leading-none shrink-0">
                                <RoleIcon
                                    role={slot()!.role!}
                                    class="w-3 h-3"
                                />
                                {SHORT_ROLE_LABELS[slot()!.role!]}
                            </span>
                        </Show>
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
                    </div>
                );
            }}
        />
    );
};
