import { ComponentProps, For, Show } from "solid-js";
import { useDraft } from "../../contexts/DraftContext";
import { displayNameByRole, ROLES } from "@draftgap/core/src/models/Role";
import { RoleIcon } from "../icons/roles/RoleIcon";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { cn } from "../../utils/style";
import { tooltip } from "../../directives/tooltip";
// eslint-disable-next-line
tooltip;

export function RoleFilter(props: ComponentProps<"span">) {
    const { selection } = useDraft();
    const { roleFilter, setRoleFilter } = useDraftFilters();
    const { getLockedRoles, roleFilterTeam } = useDraftAnalysis();

    const lockedRoles = () =>
        (roleFilterTeam() && getLockedRoles(roleFilterTeam()!)) ?? new Set();

    return (
        <span
            {...props}
            class={cn("isolate inline-flex rounded-md shadow-xs", props.class)}
        >
            <For each={ROLES}>
                {(role, i) => {
                    const isLocked = () => lockedRoles().has(role);
                    const isActive = () => roleFilter() === role;
                    return (
                        <button
                            type="button"
                            class="w-full text-lg relative inline-flex justify-center items-center border border-neutral-700 bg-primary px-1 sm:px-3 py-1 font-medium hover:enabled:bg-neutral-800 focus:z-10 disabled:text-neutral-700 transition-colors"
                            classList={{
                                "rounded-r-md": i() === ROLES.length - 1,
                                "rounded-l-md": i() === 0,
                                "-ml-px": i() !== 0,
                                "text-neutral-300": !isLocked() && !isActive(),
                                "text-neutral-500 bg-neutral-900/70":
                                    isLocked() && !isActive(),
                                "text-white bg-neutral-700!": isActive(),
                            }}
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
                                        ? `${displayNameByRole[role]} (Locked — click to inspect)`
                                        : `${displayNameByRole[role]} (Open)`,
                            }}
                        >
                            <RoleIcon role={role} class="h-7" />
                            <Show when={isLocked()}>
                                <span class="absolute bottom-1 right-1.5 h-1.5 w-1.5 rounded-full bg-neutral-500" />
                            </Show>
                        </button>
                    );
                }}
            </For>
        </span>
    );
}
