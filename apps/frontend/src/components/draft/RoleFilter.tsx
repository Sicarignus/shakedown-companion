import { ComponentProps, For, Show } from "solid-js";
import { useDraft } from "../../contexts/DraftContext";
import { displayNameByRole, ROLES } from "@shakedown/core/src/models/Role";
import { RoleIcon } from "../icons/roles/RoleIcon";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { cn } from "../../utils/style";
import { tooltip } from "../../directives/tooltip";
// eslint-disable-next-line
tooltip;

export function RoleFilter(props: ComponentProps<"div">) {
    const { selection } = useDraft();
    const { roleFilter, setRoleFilter } = useDraftFilters();
    const { getLockedRoles, roleFilterTeam } = useDraftAnalysis();

    const lockedRoles = () =>
        (roleFilterTeam() && getLockedRoles(roleFilterTeam()!)) ?? new Set();

    return (
        <div
            {...props}
            class={cn(
                "bg-[#101218] p-1 rounded-lg border border-white/[0.06] inline-flex items-center gap-0.5 h-9 shrink-0",
                props.class,
            )}
        >
            <button
                type="button"
                class={cn(
                    "h-7 px-2.5 rounded-md text-xs font-medium leading-none transition-colors disabled:opacity-40 disabled:pointer-events-none",
                    roleFilter() === undefined
                        ? "bg-[#1F2430] text-gray-100 shadow-xs"
                        : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]",
                )}
                onClick={() => setRoleFilter(undefined)}
                disabled={!selection.team}
                // @ts-ignore
                use:tooltip={{
                    content: () => "All open roles",
                }}
            >
                All
            </button>
            <For each={ROLES}>
                {(role) => {
                    const isLocked = () => lockedRoles().has(role);
                    const isActive = () => roleFilter() === role;
                    return (
                        <button
                            type="button"
                            aria-label={displayNameByRole[role]}
                            class={cn(
                                "relative h-7 w-8 inline-flex justify-center items-center rounded-md transition-colors disabled:opacity-40 disabled:pointer-events-none",
                                isActive()
                                    ? "bg-[#1F2430] text-gray-100 shadow-xs"
                                    : isLocked()
                                      ? "text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.03]"
                                      : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]",
                            )}
                            onClick={() =>
                                isActive()
                                    ? setRoleFilter(undefined)
                                    : setRoleFilter(role)
                            }
                            disabled={!selection.team}
                            // @ts-ignore
                            use:tooltip={{
                                content: () =>
                                    isLocked()
                                        ? `${displayNameByRole[role]} (Occupied — click to inspect)`
                                        : `${displayNameByRole[role]} (Open)`,
                            }}
                        >
                            <RoleIcon
                                role={role}
                                class={cn(
                                    "h-4 w-4",
                                    isLocked() && !isActive() && "opacity-65",
                                )}
                            />
                            <Show when={selection.team}>
                                <span
                                    class={cn(
                                        "absolute bottom-0.5 right-1 h-1 w-1 rounded-full",
                                        isLocked()
                                            ? "bg-zinc-500"
                                            : "bg-emerald-400/75",
                                    )}
                                />
                            </Show>
                        </button>
                    );
                }}
            </For>
        </div>
    );
}
