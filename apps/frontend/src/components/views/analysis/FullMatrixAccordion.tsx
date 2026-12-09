import { For, Show, createMemo, createSignal } from "solid-js";
import { Icon } from "solid-heroicons";
import { chevronDown, chevronUp } from "solid-heroicons/solid";
import type {
    AnalyzeDuoResult,
    AnalyzeMatchupResult,
    DraftResult,
} from "@draftgap/core/src/draft/analysis";
import {
    formatSignedDelta,
    ratingToDeltaScore,
} from "@draftgap/core/src/draft/analysis-view";
import { SHORT_ROLE_LABELS } from "@draftgap/core/src/models/Role";
import { Team } from "@draftgap/core/src/models/Team";
import { useDataset } from "../../../contexts/DatasetContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { useUser } from "../../../contexts/UserContext";
import { championName } from "../../../utils/i18n";
import { getDeltaClass } from "../../../utils/rating";
import { cn } from "../../../utils/style";
import { ButtonGroup } from "../../common/ButtonGroup";
import { Dialog } from "../../common/Dialog";
import { HoverBadge } from "../../common/HoverBadge";
import { WinrateDecompositionDialog } from "../../dialogs/WinrateDecompositionDialog";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";

type Props = {
    analysis: DraftResult | undefined;
    onClickChampion?: (team: Team, championKey: string) => void;
};

type MatchupFilterMode = "all" | "lane" | "cross";

type ModalPayload = {
    games: number;
    wins: number;
    rating: number;
};

function DeltaBar(props: { delta: number; maxAbs: number }) {
    const pct = () =>
        props.maxAbs > 0
            ? Math.min(100, (Math.abs(props.delta) / props.maxAbs) * 100)
            : 0;
    const isNeutral = () => Math.abs(props.delta) <= 0.1;

    return (
        <div class="w-16 sm:w-24 h-2 rounded-full bg-neutral-900 border border-white/10 overflow-hidden shrink-0">
            <div
                class={cn(
                    "h-full rounded-full transition-all duration-200",
                    isNeutral()
                        ? "bg-neutral-500"
                        : props.delta > 0
                          ? "bg-blue-500"
                          : "bg-red-500",
                )}
                style={{ width: `${pct()}%` }}
            />
        </div>
    );
}

export function FullMatrixAccordion(props: Props) {
    const { dataset } = useDataset();
    const { config } = useUser();
    const { isAllyHovered } = useDraftAnalysis();

    const [expanded, setExpanded] = createSignal(false);
    const [matchupFilter, setMatchupFilter] =
        createSignal<MatchupFilterMode>("all");
    const [modalOpen, setModalOpen] = createSignal(false);
    const [chosenResult, setChosenResult] = createSignal<ModalPayload>();

    const champName = (key: string) => {
        const champ = dataset()?.championData[key];
        return champ ? championName(champ, config) : key;
    };

    const allMatchups = createMemo(() => {
        const raw = props.analysis?.matchupRating.matchupResults ?? [];
        return [...raw]
            .map((m) => ({
                ...m,
                delta: ratingToDeltaScore(m.rating),
                isDirect: m.roleA === m.roleB,
            }))
            .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    });

    const filteredMatchups = createMemo(() => {
        const mode = matchupFilter();
        const items = allMatchups();
        if (mode === "lane") return items.filter((m) => m.isDirect);
        if (mode === "cross") return items.filter((m) => !m.isDirect);
        return items;
    });

    const maxMatchupAbs = createMemo(() =>
        Math.max(
            0.25,
            ...filteredMatchups().map((m) => Math.abs(m.delta)),
        ),
    );

    const sortDuosByMagnitude = (duos: readonly AnalyzeDuoResult[]) =>
        [...duos]
            .map((d) => ({
                ...d,
                delta: ratingToDeltaScore(d.rating),
            }))
            .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

    const allyDuos = createMemo(() =>
        sortDuosByMagnitude(props.analysis?.allyDuoRating.duoResults ?? []),
    );
    const enemyDuos = createMemo(() =>
        sortDuosByMagnitude(props.analysis?.enemyDuoRating.duoResults ?? []),
    );

    const maxDuoAbs = createMemo(() =>
        Math.max(
            0.25,
            ...allyDuos().map((d) => Math.abs(d.delta)),
            ...enemyDuos().map((d) => Math.abs(d.delta)),
        ),
    );

    const totalDuosCount = () => allyDuos().length + enemyDuos().length;

    const openStatsModal = (payload: ModalPayload) => {
        setChosenResult(payload);
        setModalOpen(true);
    };

    const DuoList = (listProps: {
        team: Team;
        title: string;
        items: ReturnType<typeof allyDuos>;
    }) => (
        <div class="rounded-lg border border-white/10 bg-[#141416] overflow-hidden">
            <div class="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10 bg-neutral-900/70">
                <span
                    class={cn(
                        "text-sm uppercase tracking-wider font-semibold",
                        listProps.team === "ally"
                            ? "text-blue-400"
                            : "text-red-400",
                    )}
                >
                    {listProps.title} ({listProps.items.length})
                </span>
                <span class="text-[11px] font-body text-neutral-500">
                    Sorted by |impact|
                </span>
            </div>

            <Show
                when={listProps.items.length > 0}
                fallback={
                    <div class="px-4 py-6 text-center text-xs font-body text-neutral-500">
                        Pick 2+ champions to view duo synergies.
                    </div>
                }
            >
                <div class="divide-y divide-white/[0.06]">
                    <For each={listProps.items}>
                        {(duo) => (
                            <div
                                class={cn(
                                    "flex items-center justify-between gap-2 px-3.5 py-2 hover:bg-white/[0.03] transition-colors",
                                    listProps.team === "ally" &&
                                        (isAllyHovered(
                                            duo.championKeyA,
                                            duo.roleA,
                                        ) ||
                                            isAllyHovered(
                                                duo.championKeyB,
                                                duo.roleB,
                                            )) &&
                                        "bg-amber-500/5",
                                )}
                            >
                                <div class="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                                    <button
                                        type="button"
                                        class="flex items-center gap-1.5 hover:text-neutral-100 text-neutral-200 transition"
                                        onClick={() =>
                                            props.onClickChampion?.(
                                                listProps.team,
                                                duo.championKeyA,
                                            )
                                        }
                                    >
                                        <RoleIcon
                                            role={duo.roleA}
                                            class="w-3.5 h-3.5 opacity-75 shrink-0"
                                        />
                                        <ChampionIcon
                                            championKey={duo.championKeyA}
                                            size={24}
                                            class="shrink-0"
                                        />
                                        <span class="text-sm uppercase">
                                            {champName(duo.championKeyA)}
                                        </span>
                                    </button>
                                    <span class="text-xs font-body text-neutral-500">
                                        +
                                    </span>
                                    <button
                                        type="button"
                                        class="flex items-center gap-1.5 hover:text-neutral-100 text-neutral-200 transition"
                                        onClick={() =>
                                            props.onClickChampion?.(
                                                listProps.team,
                                                duo.championKeyB,
                                            )
                                        }
                                    >
                                        <RoleIcon
                                            role={duo.roleB}
                                            class="w-3.5 h-3.5 opacity-75 shrink-0"
                                        />
                                        <ChampionIcon
                                            championKey={duo.championKeyB}
                                            size={24}
                                            class="shrink-0"
                                        />
                                        <span class="text-sm uppercase">
                                            {champName(duo.championKeyB)}
                                        </span>
                                    </button>
                                </div>

                                <div class="flex items-center gap-2.5 shrink-0">
                                    <DeltaBar
                                        delta={duo.delta}
                                        maxAbs={maxDuoAbs()}
                                    />
                                    <button
                                        type="button"
                                        class={cn(
                                            "w-16 text-right text-sm font-body font-semibold tabular-nums hover:underline",
                                            getDeltaClass(duo.delta, 0.15),
                                        )}
                                        onClick={() => openStatsModal(duo)}
                                    >
                                        {formatSignedDelta(duo.delta)}
                                    </button>
                                </div>
                            </div>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );

    return (
        <section class="rounded-xl border border-neutral-700/80 bg-primary overflow-hidden">
            <button
                type="button"
                aria-expanded={expanded()}
                class="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.03] transition-colors"
                onClick={() => setExpanded((v) => !v)}
            >
                <div class="flex flex-wrap items-center gap-2.5">
                    <span class="text-lg uppercase tracking-wide text-neutral-100">
                        {expanded() ? "Hide Full Matrix" : "Show Full Matrix"} — All{" "}
                        {allMatchups().length} Matchups & {totalDuosCount()} Duos
                    </span>
                    <span class="text-xs font-body text-neutral-400">
                        Sorted by largest |impact| first
                    </span>
                </div>
                <Icon
                    path={expanded() ? chevronUp : chevronDown}
                    class="w-5 h-5 text-neutral-400 shrink-0"
                />
            </button>

            <Show when={expanded()}>
                <div class="border-t border-white/10 p-4 flex flex-col gap-5">
                    {/* Matchups Matrix */}
                    <div class="rounded-lg border border-white/10 bg-[#141416] overflow-hidden">
                        <div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/10 bg-neutral-900/70">
                            <span class="text-sm uppercase tracking-wider font-semibold text-neutral-200">
                                Matchups ({filteredMatchups().length})
                            </span>
                            <ButtonGroup
                                options={[
                                    {
                                        label: `All (${allMatchups().length})`,
                                        value: "all" as MatchupFilterMode,
                                    },
                                    {
                                        label: "Lane 1v1",
                                        value: "lane" as MatchupFilterMode,
                                    },
                                    {
                                        label: "Cross-Role",
                                        value: "cross" as MatchupFilterMode,
                                    },
                                ]}
                                size="sm"
                                selected={matchupFilter()}
                                onChange={setMatchupFilter}
                            />
                        </div>

                        <Show
                            when={filteredMatchups().length > 0}
                            fallback={
                                <div class="px-4 py-6 text-center text-xs font-body text-neutral-500">
                                    No matchups in this filter view.
                                </div>
                            }
                        >
                            <div class="divide-y divide-white/[0.06]">
                                <For each={filteredMatchups()}>
                                    {(m: AnalyzeMatchupResult & { delta: number; isDirect: boolean }) => (
                                        <div
                                            class={cn(
                                                "flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3.5 py-2 hover:bg-white/[0.03] transition-colors",
                                                isAllyHovered(
                                                    m.championKeyA,
                                                    m.roleA,
                                                ) && "bg-amber-500/5",
                                            )}
                                        >
                                            <div class="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                                                <button
                                                    type="button"
                                                    class="flex items-center gap-1.5 text-neutral-100 hover:text-blue-300 transition"
                                                    onClick={() =>
                                                        props.onClickChampion?.(
                                                            "ally",
                                                            m.championKeyA,
                                                        )
                                                    }
                                                >
                                                    <RoleIcon
                                                        role={m.roleA}
                                                        class="w-3.5 h-3.5 opacity-80 shrink-0"
                                                    />
                                                    <ChampionIcon
                                                        championKey={
                                                            m.championKeyA
                                                        }
                                                        size={24}
                                                        class="shrink-0"
                                                    />
                                                    <span class="text-sm uppercase">
                                                        {champName(
                                                            m.championKeyA,
                                                        )}
                                                    </span>
                                                </button>
                                                <Show
                                                    when={isAllyHovered(
                                                        m.championKeyA,
                                                        m.roleA,
                                                    )}
                                                >
                                                    <HoverBadge compact />
                                                </Show>
                                                <span class="text-[11px] font-body text-neutral-500">
                                                    vs
                                                </span>
                                                <button
                                                    type="button"
                                                    class="flex items-center gap-1.5 text-neutral-200 hover:text-red-300 transition"
                                                    onClick={() =>
                                                        props.onClickChampion?.(
                                                            "opponent",
                                                            m.championKeyB,
                                                        )
                                                    }
                                                >
                                                    <RoleIcon
                                                        role={m.roleB}
                                                        class="w-3.5 h-3.5 opacity-80 shrink-0"
                                                    />
                                                    <ChampionIcon
                                                        championKey={
                                                            m.championKeyB
                                                        }
                                                        size={24}
                                                        class="shrink-0"
                                                    />
                                                    <span class="text-sm uppercase">
                                                        {champName(
                                                            m.championKeyB,
                                                        )}
                                                    </span>
                                                </button>
                                                <span
                                                    class={cn(
                                                        "px-1.5 py-0.5 rounded text-[10px] font-body uppercase border",
                                                        m.isDirect
                                                            ? "bg-blue-500/10 border-blue-400/30 text-blue-300"
                                                            : "bg-neutral-800 border-white/10 text-neutral-400",
                                                    )}
                                                >
                                                    {m.isDirect
                                                        ? `Lane ${SHORT_ROLE_LABELS[m.roleA]}`
                                                        : `${SHORT_ROLE_LABELS[m.roleA]} vs ${SHORT_ROLE_LABELS[m.roleB]}`}
                                                </span>
                                            </div>

                                            <div class="flex items-center gap-2.5 ml-auto shrink-0">
                                                <DeltaBar
                                                    delta={m.delta}
                                                    maxAbs={maxMatchupAbs()}
                                                />
                                                <button
                                                    type="button"
                                                    class={cn(
                                                        "w-16 text-right text-sm font-body font-semibold tabular-nums hover:underline",
                                                        getDeltaClass(
                                                            m.delta,
                                                            0.15,
                                                        ),
                                                    )}
                                                    onClick={() =>
                                                        openStatsModal(m)
                                                    }
                                                >
                                                    {formatSignedDelta(m.delta)}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </For>
                            </div>
                        </Show>
                    </div>

                    {/* Ally Duos & Enemy Duos */}
                    <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
                        <DuoList
                            team="ally"
                            title="Ally Duos"
                            items={allyDuos()}
                        />
                        <DuoList
                            team="opponent"
                            title="Enemy Duos"
                            items={enemyDuos()}
                        />
                    </div>
                </div>
            </Show>

            <Show when={chosenResult() !== undefined}>
                <Dialog open={modalOpen()} onOpenChange={setModalOpen}>
                    <WinrateDecompositionDialog data={chosenResult()!} />
                </Dialog>
            </Show>
        </section>
    );
}
