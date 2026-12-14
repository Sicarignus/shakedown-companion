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
import { displayNameByRole, Role, ROLES } from "@draftgap/core/src/models/Role";
import { Team } from "@draftgap/core/src/models/Team";
import { formatPercentage } from "../../utils/rating";
import { tooltip } from "../../directives/tooltip";
import { useTooltip } from "../../contexts/TooltipContext";
import {
    ScoreBreakdownTooltip,
    getSlotScoreBreakdown,
} from "../common/ScoreBreakdownTooltip";
import { useUser } from "../../contexts/UserContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDataset } from "../../contexts/DatasetContext";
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

export function PickSlotMenuItems(props: Props) {
    const { dataset } = useDataset();
    const { allyTeam, opponentTeam, clearSlot, setSlotRole } = useDraft();
    const { analyzeHovers } = useDraftAnalysis();
    const { hidePopover } = useTooltip();

    const teamPicks = () => (props.team === "ally" ? allyTeam : opponentTeam);

    const champion = () => {
        const pick = teamPicks()[props.index];
        if (!pick) return undefined;
        const key = getVisibleChampionKey(pick, analyzeHovers(), props.team);
        return key ? dataset()?.championData[key] : undefined;
    };

    return (
        <>
            <Show when={champion()}>
                <div class="flex items-center justify-around gap-0.5 px-1 py-1">
                    <For each={ROLES}>
                        {(role) => {
                            const isLockedHere = () =>
                                teamPicks()[props.index]?.role === role;
                            return (
                                <button
                                    type="button"
                                    aria-label={displayNameByRole[role]}
                                    class={cn(
                                        "p-1.5 rounded-md transition-colors",
                                        isLockedHere()
                                            ? "bg-[#1F2430] text-gray-100 ring-1 ring-white/[0.12]"
                                            : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]",
                                    )}
                                    onClick={() =>
                                        setSlotRole(
                                            props.team,
                                            props.index,
                                            isLockedHere() ? undefined : role,
                                        )
                                    }
                                >
                                    <RoleIcon role={role} class="h-4 w-4" />
                                </button>
                            );
                        }}
                    </For>
                </div>
                <DropdownMenuSeparator />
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
        setAnalysisPick,
        analyzeHovers,
    } = useDraftAnalysis();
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

    const activeRoleProbability = () => {
        const role = activeRole();
        if (role === undefined) return undefined;
        return slotProbabilities()?.get(role);
    };

    const showFlexPercent = () => {
        if (isLcuFixedOnly() || isManuallyLocked()) return false;
        if (roleProbabilityEntries().length <= 1) return false;
        const prob = activeRoleProbability();
        return prob !== undefined && prob < 0.85;
    };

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
        const analysis =
            props.team === "ally"
                ? allyDraftAnalysis()
                : opponentDraftAnalysis();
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
        const role = activeRole();
        if (role === undefined) return "";
        if (isLcuFixedOnly()) {
            return `${displayNameByRole[role]} (LCU assigned — click to override)`;
        }
        if (isManuallyLocked()) {
            return `${displayNameByRole[role]} (Locked — click to change or unlock)`;
        }
        const entries = roleProbabilityEntries();
        if (entries.length > 1) {
            const summary = entries
                .slice(0, 3)
                .map(
                    ([r, prob]) =>
                        `${shortNameByRole[r]} ${Math.round(prob * 100)}%`,
                )
                .join(" · ");
            return `${summary} — Click to lock role`;
        }
        return `${displayNameByRole[role]} — Click to change role`;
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
                    "group relative h-[76px] shrink-0 rounded-lg bg-[#101218] border border-white/[0.06] hover:bg-[#171A23] hover:border-white/[0.11] transition-colors duration-150 overflow-hidden cursor-pointer flex items-center px-2 gap-2",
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
                        <div class="flex items-center gap-2.5 w-full min-w-0">
                            <div class="w-[38px] h-[38px] rounded-md bg-[#171A23] border border-white/[0.06] flex items-center justify-center text-xs font-medium text-zinc-500 tabular-nums shrink-0">
                                {props.index + 1}
                            </div>
                            <span class="text-[13px] font-medium text-zinc-500 truncate">
                                Pick {props.index + 1}
                            </span>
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

                        {/* Left: 38x38 Rounded Champion Portrait */}
                        <div
                            class={cn(
                                "relative z-10 w-[38px] h-[38px] rounded-md overflow-hidden border border-white/[0.1] bg-[#171A23] shrink-0",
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

                        {/* Middle/Right: Name + Base WR + Clickable Role Pill */}
                        <div class="relative z-10 flex-1 min-w-0 flex flex-col justify-center gap-1">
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
                                                    Hovered only (not yet locked
                                                    in). Kept open in draft
                                                    suggestions.
                                                </>
                                            ),
                                        }}
                                    >
                                        Hover
                                    </span>
                                </Show>
                            </div>

                            <div class="flex items-center justify-between gap-1 min-w-0">
                                <div class="flex items-center gap-1 min-w-0">
                                    <Show when={individualWinrate() !== undefined}>
                                        <span
                                            class="text-[12px] text-zinc-400 tabular-nums leading-none truncate"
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

                                {/* Right-aligned Clickable Role Pill */}
                                <Show when={activeRole() !== undefined}>
                                    <div
                                        class="shrink-0"
                                        onClick={(e) => e.stopPropagation()}
                                        // @ts-ignore
                                        use:tooltip={{
                                            content: () =>
                                                rolePickerOpen()
                                                    ? null
                                                    : roleTooltipContent(),
                                        }}
                                    >
                                        <DropdownMenu
                                            open={rolePickerOpen()}
                                            onOpenChange={setRolePickerOpen}
                                        >
                                            <DropdownMenuTrigger
                                                as="button"
                                                type="button"
                                                aria-label={`Change role (${displayNameByRole[activeRole()!]})`}
                                                class={cn(
                                                    "inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[11px] font-medium leading-none tabular-nums transition-colors",
                                                    isManuallyLocked()
                                                        ? "bg-[#1F2430] border-white/[0.16] text-gray-100"
                                                        : "bg-[#171A23] hover:bg-[#1F2430] border-white/[0.08] text-zinc-300 hover:text-gray-100",
                                                )}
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
                                                <Show when={showFlexPercent()}>
                                                    <span class="text-zinc-400">
                                                        {Math.round(
                                                            (activeRoleProbability() ??
                                                                0) * 100,
                                                        )}
                                                        %
                                                    </span>
                                                </Show>
                                                <Show
                                                    when={
                                                        isManuallyLocked() ||
                                                        isLcuFixedOnly()
                                                    }
                                                >
                                                    <Icon
                                                        path={lockClosed}
                                                        class="w-2.5 h-2.5 text-zinc-400"
                                                    />
                                                </Show>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent class="min-w-0 p-1">
                                                <div class="flex items-center gap-0.5">
                                                    <For each={ROLES}>
                                                        {(role) => {
                                                            const isLockedHere =
                                                                () =>
                                                                    pick()
                                                                        ?.role ===
                                                                    role;
                                                            const isActiveHere =
                                                                () =>
                                                                    activeRole() ===
                                                                    role;
                                                            return (
                                                                <button
                                                                    type="button"
                                                                    aria-label={
                                                                        displayNameByRole[
                                                                            role
                                                                        ]
                                                                    }
                                                                    class={cn(
                                                                        "p-1.5 rounded-md transition-colors",
                                                                        isLockedHere()
                                                                            ? "bg-[#1F2430] ring-1 ring-white/[0.16] text-gray-100"
                                                                            : isActiveHere()
                                                                              ? "bg-white/[0.06] text-zinc-200"
                                                                              : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]",
                                                                    )}
                                                                    onClick={(
                                                                        e,
                                                                    ) => {
                                                                        e.preventDefault();
                                                                        e.stopPropagation();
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
                                                                >
                                                                    <RoleIcon
                                                                        role={
                                                                            role
                                                                        }
                                                                        class="h-4 w-4"
                                                                    />
                                                                </button>
                                                            );
                                                        }}
                                                    </For>
                                                    <Show
                                                        when={
                                                            pick()?.role !==
                                                                undefined &&
                                                            (pick()?.lcuRole ===
                                                                undefined ||
                                                                pick()
                                                                    ?.roleOverridden)
                                                        }
                                                    >
                                                        <button
                                                            type="button"
                                                            aria-label="Unlock auto role"
                                                            class="p-1.5 ml-0.5 rounded-md text-zinc-400 hover:text-gray-100 hover:bg-white/[0.06] transition-colors"
                                                            onClick={(e) => {
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                hidePopover();
                                                                setSlotRole(
                                                                    props.team,
                                                                    props.index,
                                                                    undefined,
                                                                );
                                                                setRolePickerOpen(
                                                                    false,
                                                                );
                                                            }}
                                                            // @ts-ignore
                                                            use:tooltip={{
                                                                content: () =>
                                                                    "Unlock manual lane override",
                                                            }}
                                                        >
                                                            <Icon
                                                                path={lockOpen}
                                                                class="w-3.5 h-3.5"
                                                            />
                                                        </button>
                                                    </Show>
                                                </div>
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    </div>
                                </Show>
                            </div>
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
            <ContextMenuContent>
                <PickSlotMenuItems team={props.team} index={props.index} />
            </ContextMenuContent>
        </ContextMenu>
    );
}
