import { Icon } from "solid-heroicons";
import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import {
    getVisibleChampionKey,
    useDraft,
} from "../../contexts/DraftContext";
import { RoleIcon } from "../icons/roles/RoleIcon";
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuTrigger,
} from "../common/ContextMenu";
import {
    lockClosed,
    lockOpen,
    trash,
} from "solid-heroicons/solid-mini";
import { displayNameByRole, Role, ROLES } from "@shakedown/core/src/models/Role";
import type { ChampionData } from "@shakedown/core/src/models/dataset/ChampionData";
import { Team } from "@shakedown/core/src/models/Team";
import { formatPercentage } from "../../utils/rating";
import { tooltip } from "../../directives/tooltip";
import { useTooltip } from "../../contexts/TooltipContext";
import {
    ScoreBreakdownTooltip,
    getSlotScoreBreakdown,
} from "../common/ScoreBreakdownTooltip";
import { useUser } from "../../contexts/UserContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftView } from "../../contexts/DraftViewContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useGameMode } from "../../contexts/GameModeContext";
import { useMastery } from "../../contexts/MasteryContext";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuIcon,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "../common/DropdownMenu";
import { Stabilized30DBadge } from "../common/Stabilized30DBadge";
import { getLowPatchSampleStabilizeInfo } from "../../utils/stabilize";
import { cn } from "../../utils/style";
// eslint-disable-next-line
tooltip;

const shortNameByRole: Record<Role, string> = {
    [Role.Top]: "TOP",
    [Role.Jungle]: "JGL",
    [Role.Middle]: "MID",
    [Role.Bottom]: "BOT",
    [Role.Support]: "SUP",
};

type Props = {
    team: Team;
    index: number;
};

type MenuProps = Props & {
    onSelectRoleDone?: () => void;
};

function getChampionTotalGames(champ: ChampionData | undefined): number {
    if (!champ) return 0;
    return ROLES.reduce<number>(
        (sum, r) => sum + champ.statsByRole[r].games,
        0,
    );
}

function getChampionDatasetRoleShares(
    currChamp: ChampionData | undefined,
    fullChamp: ChampionData | undefined,
): ReadonlyMap<Role, number> | undefined {
    const currGames = getChampionTotalGames(currChamp);
    const source = currGames >= 200 || !fullChamp ? currChamp : fullChamp;
    const totalGames =
        source === currChamp ? currGames : getChampionTotalGames(source);
    if (!source || totalGames <= 0) return undefined;

    const shares = new Map<Role, number>();
    for (const role of ROLES) {
        const games = source.statsByRole[role].games;
        if (games > 0) {
            shares.set(role, games / totalGames);
        }
    }
    return shares;
}

function formatRoleSharePercent(prob: number): string {
    if (prob <= 0) return "—";
    if (prob < 0.01) return "<1%";
    return `${Math.round(prob * 100)}%`;
}

function RoleProbabilitySelector(props: {
    showPercentages?: boolean;
    slotProbabilities: ReadonlyMap<Role, number> | undefined;
    activeRole: Role | undefined;
    lockedRole: Role | undefined;
    canUnlock: boolean;
    onSelectRole: (role: Role | undefined) => void;
}) {
    return (
        <div>
            <div class="grid grid-cols-5 gap-1">
                <For each={ROLES}>
                    {(role) => {
                        const prob = () =>
                            props.slotProbabilities?.get(role) ?? 0;
                        const hasGames = () => prob() > 0;
                        const shareLabel = () => formatRoleSharePercent(prob());
                        const isLockedHere = () => props.lockedRole === role;
                        const isActiveHere = () => props.activeRole === role;

                        return (
                            <button
                                type="button"
                                aria-label={
                                    props.showPercentages
                                        ? `${displayNameByRole[role]} ${shareLabel()}`
                                        : displayNameByRole[role]
                                }
                                class={cn(
                                    "flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg border transition-colors",
                                    isLockedHere() || isActiveHere()
                                        ? "bg-white/[0.08] border-white/[0.16] text-zinc-100 hover:bg-white/[0.12]"
                                        : !props.showPercentages || hasGames()
                                          ? "bg-[#101218] border-white/[0.06] text-zinc-300 hover:bg-[#1F2430] hover:border-white/[0.14]"
                                          : "bg-transparent border-transparent text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.05]",
                                )}
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    props.onSelectRole(
                                        isLockedHere() ? undefined : role,
                                    );
                                }}
                            >
                                <RoleIcon role={role} class="h-3.5 w-3.5" />
                                <span class="text-[9.5px] font-medium leading-none">
                                    {shortNameByRole[role]}
                                </span>
                                <Show when={props.showPercentages}>
                                    <span
                                        class={cn(
                                            "text-[10px] tabular-nums leading-none",
                                            hasGames()
                                                ? isActiveHere()
                                                    ? "text-zinc-100 font-semibold"
                                                    : "text-zinc-400"
                                                : "text-zinc-600",
                                        )}
                                    >
                                        {shareLabel()}
                                    </span>
                                </Show>
                            </button>
                        );
                    }}
                </For>
            </div>

            <Show when={props.canUnlock}>
                <button
                    type="button"
                    aria-label="Unlock auto role"
                    class="mt-1.5 w-full flex items-center justify-center gap-1.5 py-1 rounded-md bg-[#101218] hover:bg-[#1F2430] border border-white/[0.06] text-[11px] font-medium text-zinc-300 hover:text-zinc-100 transition-colors"
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        props.onSelectRole(undefined);
                    }}
                >
                    <Icon path={lockOpen} class="w-3 h-3" />
                    <span>Reset to Auto Role</span>
                </button>
            </Show>
        </div>
    );
}

export function PickSlotMenuItems(props: MenuProps) {
    const { allyTeam, opponentTeam, clearSlot, setSlotRole } = useDraft();
    const { dataset, dataset30Days } = useDataset();
    const {
        allyTeamComp,
        opponentTeamComp,
        allyTeamData,
        opponentTeamData,
        analyzeHovers,
    } = useDraftAnalysis();
    const { hidePopover } = useTooltip();

    const teamPicks = () => (props.team === "ally" ? allyTeam : opponentTeam);
    const pick = () => teamPicks()[props.index];

    const champion = () => {
        const currentPick = pick();
        if (!currentPick) return undefined;
        const key = getVisibleChampionKey(
            currentPick,
            analyzeHovers(),
            props.team,
        );
        if (!key) return undefined;
        const teamData =
            props.team === "ally" ? allyTeamData() : opponentTeamData();
        return teamData.get(key);
    };

    const teamComp = () =>
        props.team === "ally" ? allyTeamComp() : opponentTeamComp();

    const activeRole = () => {
        const currentPick = pick();
        if (currentPick?.role !== undefined) return currentPick.role;
        const c = champion();
        if (!c) return undefined;
        const compRole = [...(teamComp()?.entries() ?? [])].find(
            (e) => e[1] === c.key,
        )?.[0];
        if (compRole !== undefined) return compRole;
        return ROLES.reduce((best, r) =>
            c.statsByRole[r].games > c.statsByRole[best].games ? r : best,
        );
    };

    const datasetRoleShares = createMemo(() => {
        const c = champion();
        if (!c) return undefined;
        return getChampionDatasetRoleShares(
            dataset()?.championData[c.key] ?? c,
            dataset30Days()?.championData[c.key],
        );
    });

    const isManuallyOverridden = () =>
        Boolean(pick()?.roleOverridden) && pick()?.role !== undefined;

    const canUnlockRole = () =>
        pick()?.role !== undefined &&
        (pick()?.lcuRole === undefined || Boolean(pick()?.roleOverridden));

    return (
        <>
            <Show when={champion()}>
                {(champ) => (
                    <>
                        <div class="px-2 pt-1 pb-1.5 flex items-center justify-between gap-2 border-b border-white/[0.06]">
                            <span class="text-xs font-medium text-zinc-100 truncate">
                                {champ().name}
                            </span>
                            <Show when={activeRole() !== undefined}>
                                <span class="inline-flex items-center gap-1 text-[10.5px] font-medium text-zinc-400 tabular-nums shrink-0">
                                    {shortNameByRole[activeRole()!]}
                                    <Show when={isManuallyOverridden()}>
                                        <Icon
                                            path={lockClosed}
                                            class="w-2.5 h-2.5 text-zinc-300"
                                        />
                                    </Show>
                                </span>
                            </Show>
                        </div>

                        <div class="px-0.5 py-1.5">
                            <RoleProbabilitySelector
                                showPercentages={props.team === "opponent"}
                                slotProbabilities={datasetRoleShares()}
                                activeRole={activeRole()}
                                lockedRole={
                                    isManuallyOverridden()
                                        ? pick()?.role
                                        : undefined
                                }
                                canUnlock={canUnlockRole()}
                                onSelectRole={(role) => {
                                    hidePopover();
                                    setSlotRole(props.team, props.index, role);
                                    props.onSelectRoleDone?.();
                                }}
                            />
                        </div>

                        <DropdownMenuSeparator />
                    </>
                )}
            </Show>
            <DropdownMenuGroup>
                <DropdownMenuItem
                    disabled={!champion()}
                    onSelect={() => {
                        hidePopover();
                        clearSlot(props.team, props.index, {
                            selectSlot: true,
                        });
                    }}
                >
                    <DropdownMenuIcon path={trash} />
                    <span>Remove Pick</span>
                    <DropdownMenuShortcut>R</DropdownMenuShortcut>
                </DropdownMenuItem>
            </DropdownMenuGroup>
        </>
    );
}

export function Pick(props: Props) {
    const { config } = useUser();
    const { dataset, dataset30Days } = useDataset();
    const { effectiveMode, isSrAllRandomMode } = useGameMode();
    const { liveSrAllySlots } = useMastery();
    const { allyTeam, opponentTeam, selection, select, clearSlot, setSlotRole } =
        useDraft();

    const {
        allyTeamComp,
        opponentTeamComp,
        allyTeamData,
        opponentTeamData,
        allySlotRoleProbabilities,
        opponentSlotRoleProbabilities,
        allyDraftAnalysis,
        opponentDraftAnalysis,
        allyLiveDraftAnalysis,
        opponentLiveDraftAnalysis,
        setAnalysisPick,
        analyzeHovers,
    } = useDraftAnalysis();
    const { currentDraftView } = useDraftView();
    const { hidePopover } = useTooltip();

    const [rolePickerOpen, setRolePickerOpen] = createSignal(false);

    const picks = () => (props.team === "ally" ? allyTeam : opponentTeam);
    const championData = () =>
        props.team === "ally" ? allyTeamData() : opponentTeamData();
    const teamComp = () =>
        props.team === "ally" ? allyTeamComp() : opponentTeamComp();

    const pick = () => picks()[props.index];
    const teamCompRole = () =>
        [...(teamComp()?.entries() ?? [])].find(
            (e) => e[1] === pick()?.championKey,
        )?.[0];

    const isSelected = () =>
        selection.type === "pick" &&
        selection.team === props.team &&
        selection.index === props.index;

    const liveAllySlot = () =>
        props.team === "ally" &&
        effectiveMode() === "sr" &&
        !isSrAllRandomMode() &&
        liveSrAllySlots().length > 0
            ? liveSrAllySlots()[props.index] ?? null
            : null;
    const livePlayerName = () => liveAllySlot()?.playerName?.trim() || null;
    const liveFullRiotId = () => liveAllySlot()?.riotId?.trim() || null;
    const isLiveLocalPlayer = () => Boolean(liveAllySlot()?.isLocalPlayer);

    const champion = () => {
        const currentPick = pick();
        if (!currentPick) return undefined;
        const key = getVisibleChampionKey(
            currentPick,
            analyzeHovers(),
            props.team,
        );
        return key ? championData().get(key) : undefined;
    };

    const isHovered = () =>
        props.team === "ally" && Boolean(pick()?.hovered) && Boolean(champion());

    const activeRole = () => {
        const currentPick = pick();
        if (currentPick?.role !== undefined) return currentPick.role;
        const compRole = teamCompRole();
        if (compRole !== undefined) return compRole;
        const c = champion();
        if (!c) return undefined;
        return ROLES.reduce((best, r) =>
            c.statsByRole[r].games > c.statsByRole[best].games ? r : best,
        );
    };

    const slotProbabilities = () => {
        const bySlot = (
            props.team === "ally"
                ? allySlotRoleProbabilities()
                : opponentSlotRoleProbabilities()
        )[props.index];
        return bySlot ?? champion()?.probabilityByRole;
    };

    const roleProbabilityEntries = createMemo(() => {
        const map = slotProbabilities();
        if (!map || map.size === 0) return [];
        return [...map.entries()].sort((a, b) => b[1] - a[1]);
    });

    const isLcuFixedOnly = () =>
        pick()?.lcuRole !== undefined &&
        !pick()?.roleOverridden &&
        roleProbabilityEntries().length <= 1;

    const isManuallyLocked = () =>
        Boolean(pick()?.roleOverridden) && pick()?.role !== undefined;

    const visibleOpponentAutoPills = createMemo(() => {
        const entries = roleProbabilityEntries();
        if (entries.length === 0) return [];
        const [first, second] = entries;
        return second && second[1] >= 0.1 ? [first!, second] : [first!];
    });

    const datasetRoleShares = createMemo(() => {
        const c = champion();
        if (!c) return undefined;
        return getChampionDatasetRoleShares(
            dataset()?.championData[c.key] ?? c,
            dataset30Days()?.championData[c.key],
        );
    });

    const roleStats = () => {
        const role = activeRole();
        const c = champion();
        if (role === undefined || !c) return undefined;
        const currStats = c.statsByRole[role];
        if (currStats && currStats.games > 0) return currStats;
        const fullStats =
            dataset30Days()?.championData[c.key]?.statsByRole[role];
        return fullStats && fullStats.games > 0 ? fullStats : undefined;
    };

    const individualWinrate = () => {
        const stats = roleStats();
        if (!stats || stats.games <= 0) return undefined;
        return stats.wins / stats.games;
    };

    const slotAnalysis = createMemo(() => {
        const c = champion();
        const isAnalysisView = currentDraftView().type === "analysis";
        const analysis =
            props.team === "ally"
                ? isAnalysisView
                    ? allyDraftAnalysis()
                    : allyLiveDraftAnalysis()
                : isAnalysisView
                  ? opponentDraftAnalysis()
                  : opponentLiveDraftAnalysis();
        if (!c || !analysis) return undefined;
        return getSlotScoreBreakdown(analysis, c.key, individualWinrate());
    });

    const splashId = () => {
        const c = champion();
        if (!c) return "";
        return c.id === "Fiddlesticks" ? "FiddleSticks" : c.id;
    };

    const displayName = () => champion()?.name ?? "";

    const stabilizeInfo = () =>
        getLowPatchSampleStabilizeInfo(
            dataset(),
            dataset30Days(),
            champion()?.key,
            activeRole(),
            config.blend30DaysBase,
        );

    const roleTooltipContent = () => {
        if (props.team === "opponent") return null;
        const role = activeRole();
        if (role === undefined) return "";
        if (isLcuFixedOnly()) {
            return `${displayNameByRole[role]} (LCU assigned — click to override)`;
        }
        return "Choose any lane (including off-roles) or unlock";
    };

    const keyDownListener = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.altKey || e.metaKey) {
            return;
        }

        const target = e.target as HTMLElement | null;
        if (
            target &&
            (target.tagName === "INPUT" ||
                target.tagName === "TEXTAREA" ||
                target.isContentEditable)
        ) {
            return;
        }

        const key = e.key.toLowerCase();
        if (
            key === "r" ||
            e.key === "Backspace" ||
            e.key === "Delete"
        ) {
            e.preventDefault();
            hidePopover();
            setRolePickerOpen(false);
            clearSlot(props.team, props.index, { selectSlot: true });
        } else if (key === "f") {
            const c = champion();
            if (!c) return;
            setAnalysisPick({
                team: props.team,
                championKey: c.key,
            });
        }
    };

    onCleanup(() => {
        document.removeEventListener("keydown", keyDownListener);
    });

    function onMouseEnter() {
        document.addEventListener("keydown", keyDownListener);
    }

    function onMouseLeave() {
        document.removeEventListener("keydown", keyDownListener);
    }

    return (
        <ContextMenu>
            <ContextMenuTrigger
                as="div"
                class={cn(
                    "group relative min-h-[86px] shrink-0 rounded-lg bg-[#101218] border border-white/[0.06] hover:bg-[#171A23] hover:border-white/[0.11] transition-colors duration-150 overflow-hidden cursor-pointer flex flex-col justify-center px-2.5 py-2 gap-2",
                    isSelected() &&
                        (props.team === "ally"
                            ? "bg-[#1F2430]! border-blue-500/40!"
                            : "bg-[#1F2430]! border-red-500/40!"),
                    isHovered() &&
                        "border-dashed border-amber-400/50 bg-amber-400/[0.04]",
                )}
                onClick={() => select(props.team, props.index)}
                onMouseEnter={onMouseEnter}
                onMouseLeave={onMouseLeave}
            >
                <Show
                    when={champion()}
                    fallback={
                        <div class="flex items-center gap-2.5 w-full min-w-0 py-1">
                            <div class="w-10 h-10 rounded-md bg-[#171A23] border border-white/[0.06] flex items-center justify-center text-xs font-medium text-zinc-500 tabular-nums shrink-0">
                                {props.index + 1}
                            </div>
                            <Show
                                when={livePlayerName()}
                                fallback={
                                    <span class="text-[13.5px] font-medium text-zinc-500 truncate">
                                        Pick {props.index + 1}
                                    </span>
                                }
                            >
                                {(name) => (
                                    <span
                                        class={cn(
                                            "text-[13px] font-medium truncate min-w-0",
                                            isLiveLocalPlayer()
                                                ? "text-zinc-200"
                                                : "text-zinc-400",
                                        )}
                                        // @ts-ignore
                                        use:tooltip={{
                                            content: () => (
                                                <>
                                                    {liveFullRiotId() ?? name()}{" "}
                                                    · Pick {props.index + 1}
                                                </>
                                            ),
                                        }}
                                    >
                                        {name()}
                                    </span>
                                )}
                            </Show>
                        </div>
                    }
                >
                    <>
                        {/* Dimmed Splash Art on the right edge */}
                        <div
                            class={cn(
                                "pointer-events-none absolute inset-y-0 right-0 w-4/5 transition-opacity duration-150",
                                isHovered() ? "opacity-15" : "opacity-25",
                            )}
                            style={{
                                "background-image": `url(https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${splashId()}_0.jpg)`,
                                "background-position": "center 20%",
                                "background-size": "cover",
                                "mask-image":
                                    "linear-gradient(to left, rgba(0,0,0,1) 10%, rgba(0,0,0,0) 95%)",
                                "-webkit-mask-image":
                                    "linear-gradient(to left, rgba(0,0,0,1) 10%, rgba(0,0,0,0) 95%)",
                            }}
                        />

                        {/* Hover-only Remove Trash Button */}
                        <button
                            type="button"
                            aria-label="Remove pick"
                            class="absolute top-1.5 right-1.5 z-30 p-1 rounded-md bg-[#171A23]/95 hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-400/40 text-zinc-400 hover:text-rose-300 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                hidePopover();
                                setRolePickerOpen(false);
                                clearSlot(props.team, props.index, {
                                    selectSlot: true,
                                });
                            }}
                            // @ts-ignore
                            use:tooltip={{
                                content: () => <>Remove pick (R)</>,
                            }}
                        >
                            <Icon path={trash} class="w-3.5 h-3.5" />
                        </button>

                        {/* Optional Live SR Ally Header */}
                        <Show when={livePlayerName()}>
                            {(name) => (
                                <div
                                    class="relative z-10 flex items-center gap-1.5 min-w-0 -mb-0.5 text-[10.5px] leading-none group-hover:pr-5"
                                    // @ts-ignore
                                    use:tooltip={{
                                        content: () => (
                                            <>
                                                {liveFullRiotId() ?? name()} ·
                                                Pick {props.index + 1}
                                            </>
                                        ),
                                    }}
                                >
                                    <span class="shrink-0 font-medium text-zinc-500 tabular-nums">
                                        P{props.index + 1}
                                    </span>
                                    <span
                                        class={cn(
                                            "truncate min-w-0",
                                            isLiveLocalPlayer()
                                                ? "font-medium text-zinc-200"
                                                : "text-zinc-400/90",
                                        )}
                                    >
                                        {name()}
                                    </span>
                                </div>
                            )}
                        </Show>

                        {/* Top Row: Portrait + Name + Base WR */}
                        <div class="relative z-10 flex items-center gap-2.5 min-w-0">
                            <div
                                class={cn(
                                    "w-10 h-10 rounded-md overflow-hidden border border-white/[0.1] bg-[#171A23] shrink-0",
                                    isHovered() && "opacity-65",
                                )}
                            >
                                <img
                                    src={`https://ddragon.leagueoflegends.com/cdn/${
                                        dataset()!.version
                                    }/img/champion/${champion()!.id}.png`}
                                    alt={displayName()}
                                    class="w-full h-full object-cover scale-110"
                                />
                            </div>

                            <div class="flex-1 min-w-0 flex flex-col justify-center gap-1">
                                <div class="flex items-center gap-1 min-w-0 group-hover:pr-5">
                                    <span
                                        class={cn(
                                            "text-[14px] font-medium leading-tight truncate min-w-0",
                                            isHovered()
                                                ? "text-amber-200/90"
                                                : "text-gray-100",
                                        )}
                                    >
                                        {displayName()}
                                    </span>
                                    <Show when={isHovered()}>
                                        <span
                                            class="shrink-0 px-1 py-0.5 rounded text-[9px] font-medium leading-none text-amber-300/85 bg-amber-400/10 border border-amber-400/20"
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () => (
                                                    <>
                                                        Hovered only (not yet
                                                        locked in). Kept open in
                                                        draft suggestions.
                                                    </>
                                                ),
                                            }}
                                        >
                                            Hover
                                        </span>
                                    </Show>
                                </div>

                                <div class="flex items-center gap-1 min-w-0">
                                    <Show when={individualWinrate() !== undefined}>
                                        <span
                                            class="text-[11.5px] text-zinc-400 tabular-nums leading-none truncate"
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () => (
                                                    <Show
                                                        when={slotAnalysis()}
                                                        fallback={
                                                            <Show
                                                                when={
                                                                    individualWinrate() !==
                                                                    undefined
                                                                }
                                                            >
                                                                Observed
                                                                winrate in{" "}
                                                                {activeRole() !==
                                                                undefined
                                                                    ? displayNameByRole[
                                                                          activeRole()!
                                                                      ]
                                                                    : ""}
                                                                :{" "}
                                                                {formatPercentage(
                                                                    individualWinrate() ??
                                                                        0.5,
                                                                    2,
                                                                )}
                                                                % (
                                                                {Math.round(
                                                                    roleStats()
                                                                        ?.games ??
                                                                        0,
                                                                ).toLocaleString()}{" "}
                                                                games)
                                                                {isHovered()
                                                                    ? " · Hovered (not locked)"
                                                                    : ""}
                                                            </Show>
                                                        }
                                                    >
                                                        {(slot) => (
                                                            <ScoreBreakdownTooltip
                                                                draftScore={
                                                                    slot()
                                                                        .draftScore
                                                                }
                                                                observedWinrate={individualWinrate()}
                                                                breakdown={
                                                                    slot()
                                                                        .breakdown
                                                                }
                                                                subtitle={`${displayName()}${
                                                                    activeRole() !==
                                                                    undefined
                                                                        ? ` (${
                                                                              displayNameByRole[
                                                                                  activeRole()!
                                                                              ]
                                                                          })`
                                                                        : ""
                                                                } · ${Math.round(
                                                                    roleStats()
                                                                        ?.games ??
                                                                        0,
                                                                ).toLocaleString()} games${
                                                                    isHovered()
                                                                        ? " · Hovered (not locked)"
                                                                        : ""
                                                                }`}
                                                            />
                                                        )}
                                                    </Show>
                                                ),
                                            }}
                                        >
                                            {formatPercentage(
                                                individualWinrate() ?? 0.5,
                                                1,
                                            )}
                                            %
                                        </span>
                                    </Show>
                                    <Show when={stabilizeInfo()}>
                                        {(info) => (
                                            <Stabilized30DBadge
                                                compact
                                                info={info()}
                                            />
                                        )}
                                    </Show>
                                </div>
                            </div>
                        </div>

                        {/* Bottom Strip: Assigned Role (Ally & Locked Opponent) or Plausible Auto Role-% Pills (Opponent) + 5-Lane Switcher */}
                        <div
                            class={cn(
                                "relative z-10 flex items-center gap-1 min-w-0",
                                props.team === "opponent"
                                    ? "flex-nowrap"
                                    : "flex-wrap",
                            )}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <Show
                                when={
                                    props.team === "opponent" &&
                                    !isManuallyLocked() &&
                                    !isLcuFixedOnly() &&
                                    visibleOpponentAutoPills().length > 0
                                }
                                fallback={
                                    <Show when={activeRole() !== undefined}>
                                        <div
                                            class="shrink-0"
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () =>
                                                    rolePickerOpen()
                                                        ? null
                                                        : roleTooltipContent(),
                                            }}
                                        >
                                            <DropdownMenu
                                                placement={
                                                    props.team === "opponent"
                                                        ? "bottom-end"
                                                        : "bottom-start"
                                                }
                                                open={rolePickerOpen()}
                                                onOpenChange={setRolePickerOpen}
                                            >
                                                <DropdownMenuTrigger
                                                    as="button"
                                                    type="button"
                                                    aria-label={`Change role (${displayNameByRole[activeRole()!]})`}
                                                    class="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium leading-none transition-colors shrink-0 bg-white/[0.08] border-white/[0.16] text-zinc-100 hover:bg-white/[0.14] hover:border-white/[0.24]"
                                                    onClick={(e: MouseEvent) => {
                                                        e.stopPropagation();
                                                        hidePopover();
                                                    }}
                                                >
                                                    <RoleIcon
                                                        role={activeRole()!}
                                                        class="h-3 w-3 shrink-0"
                                                    />
                                                    <span>
                                                        {
                                                            shortNameByRole[
                                                                activeRole()!
                                                            ]
                                                        }
                                                    </span>
                                                    <Show
                                                        when={
                                                            isManuallyLocked() ||
                                                            isLcuFixedOnly()
                                                        }
                                                    >
                                                        <Icon
                                                            path={lockClosed}
                                                            class="w-2.5 h-2.5 text-zinc-300"
                                                        />
                                                    </Show>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent class="min-w-0 w-[236px] p-1.5">
                                                    <RoleProbabilitySelector
                                                        showPercentages={
                                                            props.team ===
                                                            "opponent"
                                                        }
                                                        slotProbabilities={datasetRoleShares()}
                                                        activeRole={activeRole()}
                                                        lockedRole={
                                                            isManuallyLocked()
                                                                ? pick()?.role
                                                                : undefined
                                                        }
                                                        canUnlock={
                                                            pick()?.role !==
                                                                undefined &&
                                                            (pick()?.lcuRole ===
                                                                undefined ||
                                                                Boolean(
                                                                    pick()
                                                                        ?.roleOverridden,
                                                                ))
                                                        }
                                                        onSelectRole={(role) => {
                                                            hidePopover();
                                                            setSlotRole(
                                                                props.team,
                                                                props.index,
                                                                role,
                                                            );
                                                            setRolePickerOpen(
                                                                false,
                                                            );
                                                        }}
                                                    />
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </div>
                                    </Show>
                                }
                            >
                                <For each={visibleOpponentAutoPills()}>
                                    {([role, prob]) => {
                                        const shortRole = shortNameByRole[role];
                                        const isActivePill = () =>
                                            activeRole() === role;
                                        return (
                                            <button
                                                type="button"
                                                aria-label={`Lock ${displayNameByRole[role]} (${Math.round(prob * 100)}%)`}
                                                class={cn(
                                                    "inline-flex items-center gap-0.5 min-[1440px]:gap-1 px-1 min-[1440px]:px-1.5 py-0.5 rounded border text-[10px] min-[1440px]:text-[11px] font-medium leading-none tabular-nums whitespace-nowrap transition-colors shrink-0",
                                                    isActivePill()
                                                        ? "bg-white/[0.08] border-white/[0.16] text-zinc-100 hover:bg-white/[0.12]"
                                                        : "bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.07]",
                                                )}
                                                onClick={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    hidePopover();
                                                    setSlotRole(
                                                        props.team,
                                                        props.index,
                                                        role,
                                                    );
                                                }}
                                            >
                                                <RoleIcon
                                                    role={role}
                                                    class="h-2.5 w-2.5 shrink-0"
                                                />
                                                <span>{shortRole}</span>
                                                <span
                                                    class={
                                                        isActivePill()
                                                            ? "text-zinc-300"
                                                            : "text-zinc-500"
                                                    }
                                                >
                                                    {Math.round(prob * 100)}%
                                                </span>
                                            </button>
                                        );
                                    }}
                                </For>

                                <Show when={activeRole() !== undefined}>
                                    <div
                                        class="ml-auto shrink-0"
                                        // @ts-ignore
                                        use:tooltip={{
                                            content: () =>
                                                rolePickerOpen()
                                                    ? null
                                                    : roleTooltipContent(),
                                        }}
                                    >
                                        <DropdownMenu
                                            placement="bottom-end"
                                            open={rolePickerOpen()}
                                            onOpenChange={setRolePickerOpen}
                                        >
                                            <DropdownMenuTrigger
                                                as="button"
                                                type="button"
                                                aria-label="Choose any role"
                                                class="inline-flex items-center justify-center h-[19px] px-1 rounded bg-[#171A23] hover:bg-[#1F2430] border border-white/[0.08] hover:border-white/[0.16] text-zinc-400 hover:text-zinc-200 transition-colors"
                                                onClick={(e: MouseEvent) => {
                                                    e.stopPropagation();
                                                    hidePopover();
                                                }}
                                            >
                                                <RoleIcon
                                                    role={activeRole()!}
                                                    class="h-3 w-3 shrink-0"
                                                />
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent class="min-w-0 w-[236px] p-1.5">
                                                <RoleProbabilitySelector
                                                    showPercentages
                                                    slotProbabilities={datasetRoleShares()}
                                                    activeRole={activeRole()}
                                                    lockedRole={
                                                        isManuallyLocked()
                                                            ? pick()?.role
                                                            : undefined
                                                    }
                                                    canUnlock={
                                                        pick()?.role !==
                                                            undefined &&
                                                        (pick()?.lcuRole ===
                                                            undefined ||
                                                            Boolean(
                                                                pick()
                                                                    ?.roleOverridden,
                                                            ))
                                                    }
                                                    onSelectRole={(role) => {
                                                        hidePopover();
                                                        setSlotRole(
                                                            props.team,
                                                            props.index,
                                                            role,
                                                        );
                                                        setRolePickerOpen(false);
                                                    }}
                                                />
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    </div>
                                </Show>
                            </Show>
                        </div>
                    </>
                </Show>

                <Show when={isSelected()}>
                    <div
                        class={cn(
                            "absolute top-0 bottom-0 w-[2px] pointer-events-none z-20",
                            props.team === "ally"
                                ? "left-0 bg-blue-500"
                                : "right-0 bg-red-500",
                        )}
                    />
                </Show>
            </ContextMenuTrigger>
            <ContextMenuContent class="w-[236px] p-1.5">
                <PickSlotMenuItems team={props.team} index={props.index} />
            </ContextMenuContent>
        </ContextMenu>
    );
}
