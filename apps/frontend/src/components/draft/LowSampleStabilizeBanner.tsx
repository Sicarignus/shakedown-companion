import { For, Show, createMemo } from "solid-js";
import { Icon } from "solid-heroicons";
import { exclamationTriangle, xMark } from "solid-heroicons/solid-mini";
import { ROLES, SHORT_ROLE_LABELS, type Role } from "@draftgap/core/src/models/Role";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { getVisibleChampionKey, useDraft } from "../../contexts/DraftContext";
import { useDraftView } from "../../contexts/DraftViewContext";
import { useUser } from "../../contexts/UserContext";
import { tooltip } from "../../directives/tooltip";
import { championName } from "../../utils/i18n";
import {
    LOW_SAMPLE_PATCH_GAMES_THRESHOLD,
    getLowPatchSampleStabilizeInfo,
} from "../../utils/stabilize";
// eslint-disable-next-line
tooltip;

type LowSamplePickEntry = {
    championKey: string;
    name: string;
    role: Role;
    currentPatchGames: number;
    thirtyDaysGames: number;
};

function resolveBestGamesRole(
    championKey: string,
    currDataset: Dataset,
    fullDataset: Dataset | undefined,
): Role {
    const currChamp = currDataset.championData[championKey];
    const fullChamp = fullDataset?.championData[championKey];
    return ROLES.reduce<Role>((best, role) => {
        const bestGames =
            (currChamp?.statsByRole[best]?.games ?? 0) > 0
                ? currChamp!.statsByRole[best].games
                : (fullChamp?.statsByRole[best]?.games ?? 0);
        const roleGames =
            (currChamp?.statsByRole[role]?.games ?? 0) > 0
                ? currChamp!.statsByRole[role].games
                : (fullChamp?.statsByRole[role]?.games ?? 0);
        return roleGames > bestGames ? role : best;
    }, ROLES[0]);
}

function formatGamesLabel(count: number) {
    return `${count.toLocaleString()} ${count === 1 ? "game" : "games"}`;
}

export function LowSampleStabilizeBanner() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const {
        allyTeam,
        opponentTeam,
        inspectedBuildTarget,
        lowSampleBannerDismissed,
        setLowSampleBannerDismissed,
    } = useDraft();
    const { allyTeamComp, opponentTeamComp, analyzeHovers } =
        useDraftAnalysis();
    const { currentDraftView } = useDraftView();
    const { config, setConfig } = useUser();

    const lowSamplePicks = createMemo<LowSamplePickEntry[]>(() => {
        if (!isLoaded() || config.blend30DaysBase || lowSampleBannerDismissed()) {
            return [];
        }

        const currDataset = dataset()!;
        const fullDataset = dataset30Days()!;
        const entries = new Map<string, LowSamplePickEntry>();

        const maybeAddEntry = (championKey: string, role: Role) => {
            const info = getLowPatchSampleStabilizeInfo(
                currDataset,
                fullDataset,
                championKey,
                role,
                true,
            );
            if (!info) return;
            const champ = currDataset.championData[championKey];
            if (!champ) return;
            const dedupKey = `${championKey}:${role}`;
            if (entries.has(dedupKey)) return;

            entries.set(dedupKey, {
                championKey,
                name: championName(champ, config),
                role,
                currentPatchGames: info.currentPatchGames,
                thirtyDaysGames: info.thirtyDaysGames,
            });
        };

        const teams = [
            { team: "ally" as const, picks: allyTeam, comp: allyTeamComp() },
            {
                team: "opponent" as const,
                picks: opponentTeam,
                comp: opponentTeamComp(),
            },
        ];

        for (const { team, picks, comp } of teams) {
            for (const pick of picks) {
                const key = getVisibleChampionKey(pick, analyzeHovers(), team);
                if (!key) continue;
                const compRole = [...comp.entries()].find(
                    ([, value]) => value === key,
                )?.[0];
                const role =
                    pick.role ??
                    compRole ??
                    resolveBestGamesRole(key, currDataset, fullDataset);
                maybeAddEntry(key, role);
            }
        }

        if (currentDraftView().type === "builds") {
            const inspected = inspectedBuildTarget();
            if (inspected) {
                const role =
                    inspected.role ??
                    resolveBestGamesRole(
                        inspected.championKey,
                        currDataset,
                        fullDataset,
                    );
                maybeAddEntry(inspected.championKey, role);
            }
        }

        return [...entries.values()].sort(
            (a, b) => a.currentPatchGames - b.currentPatchGames,
        );
    });

    const summaryText = () => {
        const list = lowSamplePicks();
        if (list.length === 0) return "";
        if (list.length === 1) {
            const p = list[0]!;
            return `Low current-patch sample on ${p.name} (${formatGamesLabel(p.currentPatchGames)}) — enable 30D Stabilize for more reliable stats.`;
        }
        if (list.length === 2) {
            const [a, b] = list;
            return `Low current-patch sample on ${a!.name} (${a!.currentPatchGames.toLocaleString()}) and ${b!.name} (${b!.currentPatchGames.toLocaleString()}) — enable 30D Stabilize for more reliable stats.`;
        }
        const [a, b] = list;
        return `Low current-patch sample on ${list.length} picks (${a!.name} ${a!.currentPatchGames.toLocaleString()}, ${b!.name} ${b!.currentPatchGames.toLocaleString()}, +${list.length - 2} more) — enable 30D Stabilize for more reliable stats.`;
    };

    return (
        <Show when={lowSamplePicks().length > 0}>
            <div class="px-4 xl:px-8 pt-2.5 shrink-0">
                <div class="rounded-md border border-amber-400/45 bg-amber-500/12 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-body">
                    <div
                        class="flex items-center gap-2 min-w-0 flex-1 text-amber-100 cursor-default"
                        // @ts-ignore
                        use:tooltip={{
                            placement: "bottom",
                            content: () => (
                                <div class="flex flex-col gap-1 text-xs font-body max-w-xs">
                                    <span class="font-semibold text-amber-200">
                                        Low Current-Patch Sample (&lt;{" "}
                                        {LOW_SAMPLE_PATCH_GAMES_THRESHOLD.toLocaleString()}{" "}
                                        games)
                                    </span>
                                    <For each={lowSamplePicks()}>
                                        {(item) => (
                                            <div class="flex items-center justify-between gap-3 text-neutral-200 tabular-nums">
                                                <span>
                                                    {item.name} (
                                                    {SHORT_ROLE_LABELS[item.role]}
                                                    )
                                                </span>
                                                <span class="text-amber-300">
                                                    {item.currentPatchGames.toLocaleString()}{" "}
                                                    /{" "}
                                                    {item.thirtyDaysGames.toLocaleString()}{" "}
                                                    30D
                                                </span>
                                            </div>
                                        )}
                                    </For>
                                </div>
                            ),
                        }}
                    >
                        <Icon
                            path={exclamationTriangle}
                            class="w-4 h-4 text-amber-300 shrink-0"
                        />
                        <span class="truncate">{summaryText()}</span>
                    </div>

                    <div class="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => setConfig({ blend30DaysBase: true })}
                            class="px-2.5 py-1 rounded bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/60 text-amber-100 font-semibold uppercase tracking-wide text-[11px] leading-none transition"
                        >
                            Enable 30D Stabilize
                        </button>
                        <button
                            type="button"
                            aria-label="Dismiss 30D stabilize banner"
                            onClick={() => setLowSampleBannerDismissed(true)}
                            class="p-1 rounded text-amber-200/75 hover:text-amber-50 hover:bg-amber-500/20 transition"
                            // @ts-ignore
                            use:tooltip={{
                                content: "Hide notice for this session",
                            }}
                        >
                            <Icon path={xMark} class="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            </div>
        </Show>
    );
}
