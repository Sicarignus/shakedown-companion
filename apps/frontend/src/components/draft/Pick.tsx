import { Icon } from "solid-heroicons";
import {
    For,
    Show,
    createEffect,
    createMemo,
    createSignal,
    onCleanup,
} from "solid-js";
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
    arrowTopRightOnSquare,
    chevronUpDown,
    lockClosed,
    lockOpen,
    presentationChartLine,
    trash,
} from "solid-heroicons/solid-mini";
import { displayNameByRole, Role, ROLES } from "@draftgap/core/src/models/Role";
import { Team } from "@draftgap/core/src/models/Team";
import { winrateToRating } from "@draftgap/core/src/rating/ratings";
import { formatPercentage, getRatingClass } from "../../utils/rating";
import { tooltip } from "../../directives/tooltip";
import { useTooltip } from "../../contexts/TooltipContext";
import {
    ScoreBreakdownTooltip,
    getSlotScoreBreakdown,
} from "../common/ScoreBreakdownTooltip";
import { opGgChampionBuildUrl, openExternalUrl } from "../../utils/sites";
import { useUser } from "../../contexts/UserContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDataset } from "../../contexts/DatasetContext";
import { championName } from "../../utils/i18n";
import { useMedia } from "../../hooks/useMedia";
import {
    DropdownMenuGroup,
    DropdownMenuIcon,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
} from "../common/DropdownMenu";
import { buttonVariants } from "../common/Button";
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
    const { config } = useUser();
    const { dataset } = useDataset();
    const { isDesktop } = useMedia();
    const { allyTeam, opponentTeam, clearSlot, setSlotRole } = useDraft();
    const { allyTeamComp, opponentTeamComp, setAnalysisPick, analyzeHovers } =
        useDraftAnalysis();
    const { hidePopover } = useTooltip();

    const teamPicks = () => (props.team === "ally" ? allyTeam : opponentTeam);
    const teamComp = () =>
        props.team === "ally" ? allyTeamComp() : opponentTeamComp();

    const champion = () => {
        const pick = teamPicks()[props.index];
        if (!pick) return undefined;
        const key = getVisibleChampionKey(pick, analyzeHovers(), props.team);
        return key ? dataset()?.championData[key] : undefined;
    };

    const resolvedRole = (): Role | undefined => {
        const pick = teamPicks()[props.index];
        if (!pick) return undefined;
        if (pick.role !== undefined) return pick.role;
        const compRole = [...teamComp().entries()].find(
            ([, value]) => value === pick.championKey,
        )?.[0];
        if (compRole !== undefined) return compRole;
        const c = champion();
        if (!c) return undefined;
        return ROLES.reduce((best, r) =>
            c.statsByRole[r].games > c.statsByRole[best].games ? r : best,
        );
    };

    return (
        <>
            <DropdownMenuLabel>
                {champion()
                    ? championName(champion()!, config)
                    : `Pick ${props.index + 1}`}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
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
                    <span>Reset</span>
                    <DropdownMenuShortcut>R</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem
                    disabled={!champion()}
                    onSelect={() => {
                        const c = champion();
                        if (!c) return;
                        hidePopover();
                        openExternalUrl(
                            opGgChampionBuildUrl(c.id, resolvedRole()),
                            isDesktop,
                        );
                    }}
                >
                    <DropdownMenuIcon path={arrowTopRightOnSquare} />
                    <span>OP.GG</span>
                    <DropdownMenuShortcut>B</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem
                    disabled={!champion()}
                    onSelect={() => {
                        const c = champion();
                        if (!c) return;
                        setAnalysisPick({
                            team: props.team,
                            championKey: c.key,
                        });
                    }}
                >
                    <DropdownMenuIcon path={presentationChartLine} />
                    <span>Analysis</span>
                    <DropdownMenuShortcut>F</DropdownMenuShortcut>
                </DropdownMenuItem>
                <Show when={champion()}>
                    <DropdownMenuSeparator />
                    <div class="flex px-1.5 justify-around gap-0.5">
                        <For each={ROLES}>
                            {(role) => (
                                <button
                                    type="button"
                                    class={cn(
                                        buttonVariants({
                                            variant: "transparent",
                                        }),
                                        "px-1.5 relative",
                                    )}
                                    onClick={() =>
                                        setSlotRole(
                                            props.team,
                                            props.index,
                                            teamPicks()[props.index]?.role ===
                                                role
                                                ? undefined
                                                : role,
                                        )
                                    }
                                >
                                    <RoleIcon
                                        role={role}
                                        class={cn("h-6 w-6 text-neutral-500", {
                                            "text-white":
                                                teamPicks()[props.index]
                                                    ?.role === role,
                                        })}
                                    />
                                    <Show
                                        when={
                                            teamPicks()[props.index]?.role ===
                                            role
                                        }
                                    >
                                        <div class="h-[3px] w-full bg-neutral-50 -bottom-1.5 absolute left-0 rounded-t-full" />
                                    </Show>
                                </button>
                            )}
                        </For>
                    </div>
                </Show>
            </DropdownMenuGroup>
        </>
    );
}

export function Pick(props: Props) {
    const { config } = useUser();
    const { dataset, dataset30Days } = useDataset();
    const { allyTeam, opponentTeam, selection, select, clearSlot, setSlotRole } =
        useDraft();

    const { isDesktop } = useMedia();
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
    let rolePickerRef: HTMLDivElement | undefined;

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

    const splashStyle = () => {
        const c = champion();
        if (!c) return undefined;
        const splashId = c.id === "Fiddlesticks" ? "FiddleSticks" : c.id;
        return {
            "background-image": `linear-gradient(to bottom, rgba(25, 25, 25, 0.8) 0%, rgba(0, 0, 0, 0) 50%, rgba(25, 25, 25, 0.85) 100%), url(https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${splashId}_0.jpg)`,
            "background-position": "center 20%",
            "background-size": "cover",
        };
    };

    const displayName = () => {
        const c = champion();
        return c ? championName(c, config) : "";
    };

    const stabilizeInfo = () =>
        getLowPatchSampleStabilizeInfo(
            dataset(),
            dataset30Days(),
            champion()?.key,
            activeRole(),
            config.blend30DaysBase,
        );

    createEffect(() => {
        if (!champion()) {
            setRolePickerOpen(false);
        }
    });

    createEffect(() => {
        if (!rolePickerOpen()) return;
        const onPointerDown = (e: PointerEvent) => {
            if (
                rolePickerRef &&
                e.target instanceof Node &&
                !rolePickerRef.contains(e.target)
            ) {
                setRolePickerOpen(false);
            }
        };
        window.addEventListener("pointerdown", onPointerDown, true);
        onCleanup(() =>
            window.removeEventListener("pointerdown", onPointerDown, true),
        );
    });

    const keyDownListener = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.altKey || e.metaKey) {
            return;
        }

        if ((e.target as HTMLElement | null)?.tagName === "INPUT") {
            return;
        }

        if (e.key === "b") {
            const c = champion();
            if (!c) return;
            e.preventDefault();
            hidePopover();
            openExternalUrl(
                opGgChampionBuildUrl(c.id, activeRole()),
                isDesktop,
            );
        } else if (
            e.key === "r" ||
            e.key === "Backspace" ||
            e.key === "Delete"
        ) {
            e.preventDefault();
            hidePopover();
            setRolePickerOpen(false);
            clearSlot(props.team, props.index, { selectSlot: true });
        } else if (e.key === "f") {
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
                class="group/pick flex-1 relative border-t border-neutral-700 hover:bg-neutral-800/50 transition-colors duration-150 ease-in-out"
                classList={{
                    "bg-white/5!": isSelected(),
                }}
                onClick={() => select(props.team, props.index)}
                onMouseEnter={onMouseEnter}
                onMouseLeave={onMouseLeave}
            >
                <Show when={!champion()}>
                    <span class="absolute top-2 left-3 uppercase text-2xl leading-none text-neutral-500">
                        PICK {props.index + 1}
                    </span>
                </Show>

                <Show when={champion()}>
                    <>
                        <div
                            class="absolute top-0 bottom-0 left-0 h-full w-full transition-opacity duration-150"
                            classList={{
                                "opacity-60": isHovered(),
                            }}
                            style={splashStyle()}
                        />

                        <Show when={isHovered()}>
                            <div class="pointer-events-none absolute inset-0.5 rounded-xs border-2 border-dashed border-amber-400/75 bg-amber-500/[0.06] z-10" />
                        </Show>

                        {/* Top-Left: Champion Name + Hover Badge + Individual Winrate */}
                        <div class="absolute top-2 left-3 right-20 z-20 flex flex-col items-start">
                            <div class="flex items-center gap-1.5 max-w-full">
                                <span
                                    class="uppercase text-2xl leading-none truncate min-w-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                                    classList={{
                                        "text-amber-100/90": isHovered(),
                                    }}
                                >
                                    {displayName()}
                                </span>
                                <Show when={isHovered()}>
                                    <span
                                        class="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/75 text-amber-200 text-[10px] font-body font-bold uppercase tracking-wider leading-none"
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
                            <Show
                                when={
                                    activeRole() !== undefined &&
                                    (individualWinrate() !== undefined ||
                                        stabilizeInfo() !== undefined)
                                }
                            >
                                <div class="flex items-center gap-1.5 mt-0.5">
                                    <Show when={individualWinrate() !== undefined}>
                                        <span
                                            class={`text-xs font-body font-semibold leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${getRatingClass(
                                                winrateToRating(
                                                    individualWinrate() ?? 0.5,
                                                ),
                                            )}`}
                                            style={{
                                                "font-variant-numeric":
                                                    "tabular-nums",
                                            }}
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
                                                2,
                                            )}
                                            % WR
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
                            </Show>
                        </div>

                        {/* Top-Right: OP.GG Build Link */}
                        <button
                            type="button"
                            class="absolute right-2 top-2 z-20 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/55 hover:bg-neutral-800 border border-white/10 text-[11px] font-semibold uppercase tracking-wide text-neutral-300 hover:text-white transition [@media(hover:hover)]:opacity-60 group-hover/pick:opacity-100"
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                hidePopover();
                                const c = champion();
                                if (!c) return;
                                openExternalUrl(
                                    opGgChampionBuildUrl(c.id, activeRole()),
                                    isDesktop,
                                );
                            }}
                            // @ts-ignore
                            use:tooltip={{
                                content: () => {
                                    const role = activeRole();
                                    return (
                                        <>
                                            Open OP.GG build for {displayName()}
                                            {role !== undefined
                                                ? ` (${displayNameByRole[role]})`
                                                : ""}
                                        </>
                                    );
                                },
                            }}
                        >
                            <span>OP.GG</span>
                            <Icon path={arrowTopRightOnSquare} class="w-3 h-3" />
                        </button>

                        {/* Bottom-Left: Reset Trash Button */}
                        <button
                            type="button"
                            aria-label="Reset pick"
                            class="absolute bottom-2 left-2.5 z-20 inline-flex items-center justify-center p-1.5 rounded bg-black/55 hover:bg-red-950/80 border border-white/10 hover:border-red-400/40 text-neutral-300 hover:text-red-300 transition [@media(hover:hover)]:opacity-60 group-hover/pick:opacity-100"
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
                                content: () => <>Remove champion (R)</>,
                            }}
                        >
                            <Icon path={trash} class="w-4 h-4" />
                        </button>

                        {/* Bottom-Right: Conditional Multi-Role Pills & 5-Role Switcher */}
                        <div
                            ref={rolePickerRef}
                            class="absolute bottom-1.5 left-11 right-2 z-20 flex items-center justify-end gap-1"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <Show
                                when={rolePickerOpen()}
                                fallback={
                                    <div class="flex flex-wrap items-center justify-end gap-1 max-w-full">
                                        <Show
                                            when={!isLcuFixedOnly()}
                                            fallback={
                                                <Show
                                                    when={
                                                        activeRole() !==
                                                        undefined
                                                    }
                                                >
                                                    <span
                                                        class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-700/90 border border-white/35 text-[11px] font-body font-semibold text-white leading-tight"
                                                        // @ts-ignore
                                                        use:tooltip={{
                                                            content: () => {
                                                                const role =
                                                                    activeRole();
                                                                return role !==
                                                                    undefined
                                                                    ? `${displayNameByRole[role]} (LCU assigned)`
                                                                    : "";
                                                            },
                                                        }}
                                                    >
                                                        <RoleIcon
                                                            role={
                                                                activeRole() ??
                                                                Role.Middle
                                                            }
                                                            class="h-3.5 w-3.5"
                                                        />
                                                        <span>
                                                            {
                                                                shortNameByRole[
                                                                    activeRole() ??
                                                                        Role.Middle
                                                                ]
                                                            }
                                                        </span>
                                                        <Icon
                                                            path={lockClosed}
                                                            class="w-3 h-3 text-neutral-200"
                                                        />
                                                    </span>
                                                </Show>
                                            }
                                        >
                                            <For each={roleProbabilityEntries()}>
                                                {([role, prob]) => {
                                                    const shortRole =
                                                        shortNameByRole[role];
                                                    const isActivePill = () =>
                                                        activeRole() === role;
                                                    const isManuallyLocked =
                                                        () =>
                                                            Boolean(
                                                                pick()
                                                                    ?.roleOverridden,
                                                            ) &&
                                                            pick()?.role ===
                                                                role;
                                                    return (
                                                        <button
                                                            type="button"
                                                            aria-label={`${displayNameByRole[role]} ${Math.round(prob * 100)}%`}
                                                            class={cn(
                                                                "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[11px] font-body font-semibold leading-tight tabular-nums transition",
                                                                isManuallyLocked()
                                                                    ? "bg-neutral-700 border-white/75 text-white ring-1 ring-white/30 shadow-xs"
                                                                    : isActivePill()
                                                                      ? "bg-neutral-700/80 border-white/40 text-white shadow-xs"
                                                                      : "bg-black/60 hover:bg-neutral-800 border-white/15 text-neutral-300 hover:text-white",
                                                            )}
                                                            onClick={(e) => {
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                hidePopover();
                                                                if (
                                                                    isManuallyLocked()
                                                                ) {
                                                                    setSlotRole(
                                                                        props.team,
                                                                        props.index,
                                                                        undefined,
                                                                    );
                                                                } else {
                                                                    setSlotRole(
                                                                        props.team,
                                                                        props.index,
                                                                        role,
                                                                    );
                                                                }
                                                            }}
                                                            // @ts-ignore
                                                            use:tooltip={{
                                                                content: () => {
                                                                    if (
                                                                        isManuallyLocked()
                                                                    ) {
                                                                        return `Locked to ${shortRole} — click again to unlock`;
                                                                    }
                                                                    return `Click to lock role to ${shortRole}`;
                                                                },
                                                            }}
                                                        >
                                                            <span>
                                                                {shortRole}
                                                            </span>
                                                            <span
                                                                classList={{
                                                                    "text-white":
                                                                        isActivePill(),
                                                                    "text-neutral-400":
                                                                        !isActivePill(),
                                                                }}
                                                            >
                                                                {Math.round(
                                                                    prob * 100,
                                                                )}
                                                                %
                                                            </span>
                                                            <Show
                                                                when={isManuallyLocked()}
                                                            >
                                                                <Icon
                                                                    path={
                                                                        lockClosed
                                                                    }
                                                                    class="w-2.5 h-2.5 text-neutral-100 ml-0.5"
                                                                />
                                                            </Show>
                                                        </button>
                                                    );
                                                }}
                                            </For>
                                        </Show>
                                        <button
                                            type="button"
                                            aria-label="Open all 5 lanes"
                                            class="inline-flex items-center justify-center p-1 rounded bg-black/55 hover:bg-neutral-800 border border-white/10 text-neutral-300 hover:text-white transition"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                hidePopover();
                                                setRolePickerOpen(true);
                                            }}
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () =>
                                                    "Choose any lane (including off-roles) or unlock",
                                            }}
                                        >
                                            <Icon
                                                path={chevronUpDown}
                                                class="w-3.5 h-3.5"
                                            />
                                        </button>
                                    </div>
                                }
                            >
                                <div class="flex items-center gap-0.5 rounded-md bg-neutral-900/95 border border-white/15 px-1 py-0.5 shadow-xl">
                                    <For each={ROLES}>
                                        {(role) => {
                                            const isLockedHere = () =>
                                                pick()?.role === role;
                                            const isActiveHere = () =>
                                                activeRole() === role;
                                            return (
                                                <button
                                                    type="button"
                                                    aria-label={
                                                        displayNameByRole[role]
                                                    }
                                                    class={cn(
                                                        "p-1 rounded hover:bg-neutral-700 transition",
                                                        isLockedHere() &&
                                                            "bg-neutral-700 ring-1 ring-white/40",
                                                        !isLockedHere() &&
                                                            isActiveHere() &&
                                                            "bg-neutral-800",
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
                                                        setRolePickerOpen(
                                                            false,
                                                        );
                                                    }}
                                                >
                                                    <RoleIcon
                                                        role={role}
                                                        class={cn(
                                                            "h-5 w-5",
                                                            isActiveHere()
                                                                ? "text-white"
                                                                : "text-neutral-400 hover:text-neutral-200",
                                                        )}
                                                    />
                                                </button>
                                            );
                                        }}
                                    </For>
                                    <Show
                                        when={
                                            pick()?.role !== undefined &&
                                            (pick()?.lcuRole === undefined ||
                                                pick()?.roleOverridden)
                                        }
                                    >
                                        <button
                                            type="button"
                                            aria-label="Unlock auto role"
                                            class="p-1 ml-0.5 rounded hover:bg-neutral-700 text-neutral-400 hover:text-white transition"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                hidePopover();
                                                setSlotRole(
                                                    props.team,
                                                    props.index,
                                                    undefined,
                                                );
                                                setRolePickerOpen(false);
                                            }}
                                            // @ts-ignore
                                            use:tooltip={{
                                                content: () =>
                                                    "Unlock manual lane override",
                                            }}
                                        >
                                            <Icon
                                                path={lockOpen}
                                                class="w-4 h-4"
                                            />
                                        </button>
                                    </Show>
                                </div>
                            </Show>
                        </div>
                    </>
                </Show>

                <Show when={isSelected()}>
                    <div
                        class="absolute top-0 bottom-0 w-[2px] bg-white pointer-events-none"
                        classList={{
                            "left-0": props.team === "ally",
                            "right-0": props.team === "opponent",
                        }}
                    />
                </Show>
            </ContextMenuTrigger>
            <ContextMenuContent>
                <PickSlotMenuItems team={props.team} index={props.index} />
            </ContextMenuContent>
        </ContextMenu>
    );
}
