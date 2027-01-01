import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import { Icon } from "solid-heroicons";
import { xMark } from "solid-heroicons/solid-mini";
import { Role, SHORT_ROLE_LABELS } from "@shakedown/core/src/models/Role";
import { Team } from "@shakedown/core/src/models/Team";
import { ratingToWinrate } from "@shakedown/core/src/rating/ratings";
import {
    getVisibleChampionKey,
    useDraft,
} from "../../contexts/DraftContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftView } from "../../contexts/DraftViewContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useTooltip } from "../../contexts/TooltipContext";
import { tooltip } from "../../directives/tooltip";
import { getRatingClass } from "../../utils/rating";
import { cn } from "../../utils/style";
import { RoleIcon } from "../icons/roles/RoleIcon";
import { CountUp } from "../CountUp";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from "../common/DropdownMenu";
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuTrigger,
} from "../common/ContextMenu";
import { BanRow } from "./BanRow";
import { PickSlotMenuItems } from "./Pick";
import { TeamOptions, TeamOptionsContextMenuContent } from "./TeamOptions";
// eslint-disable-next-line
tooltip;

function CompactPickSlot(props: { team: Team; index: number }) {
    const { allyTeam, opponentTeam, selection, select, clearSlot } = useDraft();
    const {
        allyTeamComp,
        opponentTeamComp,
        allyTeamData,
        opponentTeamData,
        allySlotRoleProbabilities,
        opponentSlotRoleProbabilities,
        setAnalysisPick,
        analyzeHovers,
    } = useDraftAnalysis();
    const { dataset } = useDataset();
    const { hidePopover } = useTooltip();
    const [menuOpen, setMenuOpen] = createSignal(false);

    const pick = () =>
        (props.team === "ally" ? allyTeam : opponentTeam)[props.index];
    const teamComp = () =>
        props.team === "ally" ? allyTeamComp() : opponentTeamComp();
    const teamData = () =>
        props.team === "ally" ? allyTeamData() : opponentTeamData();

    const championKey = () =>
        getVisibleChampionKey(pick(), analyzeHovers(), props.team);
    const champion = () =>
        championKey() ? dataset()?.championData[championKey()!] : undefined;
    const pickData = () =>
        championKey() ? teamData().get(championKey()!) : undefined;
    const role = () =>
        pick()?.role ??
        [...(teamComp()?.entries() ?? [])].find(
            (e) => e[1] === championKey(),
        )?.[0];

    const slotProbabilities = (): ReadonlyMap<Role, number> | undefined => {
        const bySlot = (
            props.team === "ally"
                ? allySlotRoleProbabilities()
                : opponentSlotRoleProbabilities()
        )[props.index];
        return bySlot ?? pickData()?.probabilityByRole;
    };

    const roleProbabilityEntries = createMemo(() => {
        const map = slotProbabilities();
        if (!map || map.size === 0) return [];
        return [...map.entries()].sort((a, b) => b[1] - a[1]);
    });

    const isFlex = () =>
        props.team === "opponent" &&
        roleProbabilityEntries().length > 1 &&
        !pick()?.roleOverridden &&
        pick()?.lcuRole === undefined;

    const compactTooltipText = () => {
        const c = champion();
        if (!c) return `Pick ${props.index + 1}`;
        if (props.team === "ally") {
            const r = role();
            return r !== undefined
                ? `${c.name} · ${SHORT_ROLE_LABELS[r]} — Click to switch lane`
                : `${c.name} — Click to switch lane`;
        }
        const probs = roleProbabilityEntries();
        if (probs.length > 0) {
            const summary = probs
                .slice(0, 3)
                .map(
                    ([r, p]) =>
                        `${SHORT_ROLE_LABELS[r]} ${Math.round(p * 100)}%`,
                )
                .join(" · ");
            return `${c.name} · ${summary} — Click to switch lane`;
        }
        return `${c.name} — Click to switch lane`;
    };

    const isSelected = () =>
        selection.type === "pick" &&
        selection.team === props.team &&
        selection.index === props.index;

    const isHovered = () =>
        props.team === "ally" && Boolean(pick()?.hovered) && Boolean(champion());

    const keyDownListener = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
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
        if (key === "r" || e.key === "Backspace" || e.key === "Delete") {
            e.preventDefault();
            hidePopover();
            setMenuOpen(false);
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

    return (
        <ContextMenu>
            <ContextMenuTrigger
                as="div"
                class="group relative w-8 h-8 shrink-0"
                onMouseEnter={() =>
                    document.addEventListener("keydown", keyDownListener)
                }
                onMouseLeave={() =>
                    document.removeEventListener("keydown", keyDownListener)
                }
            >
                <DropdownMenu
                    open={menuOpen()}
                    onOpenChange={(open) =>
                        setMenuOpen(open && champion() !== undefined)
                    }
                    placement={
                        props.team === "opponent" ? "bottom-end" : "bottom-start"
                    }
                >
                    <DropdownMenuTrigger
                        as="div"
                        role="button"
                        aria-label={
                            champion()
                                ? champion()!.name
                                : `Pick ${props.index + 1}`
                        }
                        class={cn(
                            "relative w-8 h-8 rounded-md overflow-hidden border border-white/[0.08] bg-[#171A23] hover:border-white/[0.16] transition-colors cursor-pointer",
                            isSelected() &&
                                (props.team === "ally"
                                    ? "border-blue-500! ring-1 ring-blue-500/40"
                                    : "border-red-500! ring-1 ring-red-500/40"),
                            isHovered() &&
                                "border-dashed! border-amber-400/60!",
                        )}
                        onClick={() => {
                            if (!champion()) {
                                select(props.team, props.index);
                            }
                        }}
                    >
                        <div
                            class="relative w-full h-full flex items-center justify-center"
                            // @ts-ignore
                            use:tooltip={{
                                content: () =>
                                    menuOpen() ? null : compactTooltipText(),
                            }}
                        >
                            <Show
                                when={champion()}
                                fallback={
                                    <span class="text-zinc-600 text-[11px] font-medium tabular-nums">
                                        {props.index + 1}
                                    </span>
                                }
                            >
                                <img
                                    src={`https://ddragon.leagueoflegends.com/cdn/${
                                        dataset()!.version
                                    }/img/champion/${champion()!.id}.png`}
                                    alt={champion()!.name}
                                    class={cn(
                                        "absolute inset-0 w-full h-full object-cover scale-110",
                                        isHovered() && "opacity-60",
                                    )}
                                />
                                <Show when={isFlex()}>
                                    <span class="absolute top-0.5 left-0.5 w-1.5 h-1.5 rounded-full bg-zinc-200 ring-1 ring-[#090A0E]" />
                                </Show>
                                <Show when={role() !== undefined}>
                                    <div class="absolute bottom-0 right-0 bg-[#090A0E]/90 rounded-tl border-t border-l border-white/[0.1] p-[1px]">
                                        <RoleIcon
                                            role={role()!}
                                            class={cn(
                                                "h-2.5 w-2.5",
                                                pick().role === undefined &&
                                                    "opacity-70",
                                            )}
                                        />
                                    </div>
                                </Show>
                            </Show>
                        </div>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent class="w-[236px] p-1.5">
                        <PickSlotMenuItems
                            team={props.team}
                            index={props.index}
                            onSelectRoleDone={() => setMenuOpen(false)}
                        />
                    </DropdownMenuContent>
                </DropdownMenu>

                <Show when={champion()}>
                    <button
                        type="button"
                        aria-label="Remove pick"
                        class="absolute -top-1 -right-1 z-20 w-3.5 h-3.5 rounded-full bg-[#171A23] hover:bg-rose-500/30 border border-white/[0.15] hover:border-rose-400/50 text-zinc-300 hover:text-rose-200 flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            hidePopover();
                            setMenuOpen(false);
                            clearSlot(props.team, props.index, {
                                selectSlot: true,
                            });
                        }}
                    >
                        <Icon path={xMark} class="w-2.5 h-2.5" />
                    </button>
                </Show>
            </ContextMenuTrigger>
            <ContextMenuContent class="w-[236px] p-1.5">
                <PickSlotMenuItems team={props.team} index={props.index} />
            </ContextMenuContent>
        </ContextMenu>
    );
}

function CompactTeamGroup(props: { team: Team }) {
    const {
        allyDraftAnalysis,
        opponentDraftAnalysis,
        allyLiveDraftAnalysis,
        opponentLiveDraftAnalysis,
    } = useDraftAnalysis();
    const { currentDraftView } = useDraftView();

    const isAnalysisView = () => currentDraftView().type === "analysis";

    const rating = () =>
        props.team === "ally"
            ? (isAnalysisView()
                  ? allyDraftAnalysis()
                  : allyLiveDraftAnalysis()
              )?.totalRating
            : (isAnalysisView()
                  ? opponentDraftAnalysis()
                  : opponentLiveDraftAnalysis()
              )?.totalRating;

    const isAlly = () => props.team === "ally";

    return (
        <div class="relative flex items-center justify-between min-[900px]:justify-start gap-2.5 min-w-0">
            <ContextMenu>
                <ContextMenuTrigger
                    as="div"
                    class="flex items-center gap-2 shrink-0 cursor-default"
                >
                    <span
                        class={cn(
                            "w-0.5 h-7 rounded-full shrink-0",
                            isAlly() ? "bg-blue-500" : "bg-red-500",
                        )}
                    />
                    <div class="flex flex-col leading-tight">
                        <span
                            class={cn(
                                "text-[11px] font-medium leading-none",
                                isAlly() ? "text-blue-400" : "text-red-400",
                            )}
                        >
                            {isAlly() ? "Ally" : "Opponent"}
                        </span>
                        <CountUp
                            value={rating() ? ratingToWinrate(rating()!) : 0.5}
                            formatFn={(value) => (value * 100).toFixed(1)}
                            class={cn(
                                "text-base font-semibold tabular-nums leading-tight mt-0.5 transition-colors duration-500",
                                getRatingClass(rating() ?? 0),
                            )}
                        />
                    </div>
                </ContextMenuTrigger>
                <TeamOptionsContextMenuContent team={props.team} />
            </ContextMenu>

            <div class="flex items-center gap-1.5 shrink-0">
                <For each={[0, 1, 2, 3, 4]}>
                    {(index) => (
                        <CompactPickSlot team={props.team} index={index} />
                    )}
                </For>
            </div>

            <div class="hidden sm:flex items-center gap-1.5 pl-1 border-l border-white/[0.06] shrink-0">
                <BanRow
                    team={props.team}
                    slotClass="w-5 h-5 rounded-sm"
                    class="gap-1"
                />
            </div>

            <TeamOptions
                team={props.team}
                class="static shrink-0 ml-auto min-[900px]:ml-0"
            />
        </div>
    );
}

export function MobileTeamStrip(props: { collapsed?: boolean }) {
    return (
        <div
            aria-hidden={props.collapsed ? true : undefined}
            class={cn(
                "bg-[#101218] overflow-hidden transition-[max-height,opacity] duration-300 ease-out shrink-0",
                props.collapsed
                    ? "max-h-0 opacity-0 border-b-0 pointer-events-none"
                    : "max-h-44 opacity-100 border-b border-white/[0.06]",
            )}
        >
            <div class="flex flex-col min-[900px]:flex-row min-[900px]:items-center min-[900px]:justify-between gap-2 px-3 py-2">
                <CompactTeamGroup team="ally" />
                <div class="hidden min-[900px]:block w-px h-7 bg-white/[0.06] shrink-0" />
                <CompactTeamGroup team="opponent" />
            </div>
        </div>
    );
}
