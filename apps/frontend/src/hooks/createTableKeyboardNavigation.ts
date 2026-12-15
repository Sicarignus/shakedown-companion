import { onCleanup, onMount } from "solid-js";
import { Team } from "@shakedown/core/src/models/Team";

export function createTableKeyboardNavigation(
    tableId: string,
    selectTeam: (team: Team) => void,
) {
    onMount(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            const table = document.getElementById(tableId);
            if (!table) return;

            const activeElement = document.activeElement as HTMLElement | null;
            if (
                activeElement?.tagName === "INPUT" &&
                e.key !== "ArrowUp" &&
                e.key !== "ArrowDown"
            ) {
                return;
            }

            const getNavRows = () =>
                Array.from(
                    table.querySelectorAll<HTMLElement>(
                        "tbody tr, [data-draft-row]",
                    ),
                );

            const selectFirstRow = () => {
                getNavRows()[0]?.focus();
            };

            const isRowElement = (el: HTMLElement | null) =>
                Boolean(
                    el &&
                        (el.tagName === "TR" ||
                            el.hasAttribute("data-draft-row")),
                );

            if (e.key === "ArrowLeft" || e.key === "h") {
                e.preventDefault();
                selectTeam("ally");
            } else if (e.key === "ArrowRight" || e.key === "l") {
                e.preventDefault();
                selectTeam("opponent");
            } else if (e.key === "ArrowUp" || e.key === "k") {
                e.preventDefault();
                if (!isRowElement(activeElement)) {
                    selectFirstRow();
                    return;
                }
                const rows = getNavRows();
                const idx = rows.indexOf(activeElement!);
                if (idx > 0) {
                    rows[idx - 1]?.focus();
                }
            } else if (e.key === "ArrowDown" || e.key === "j") {
                e.preventDefault();
                if (!isRowElement(activeElement)) {
                    selectFirstRow();
                    return;
                }
                const rows = getNavRows();
                const idx = rows.indexOf(activeElement!);
                if (idx !== -1 && idx + 1 < rows.length) {
                    rows[idx + 1]?.focus();
                }
            }
        };
        window.addEventListener("keydown", onKeyDown);
        onCleanup(() => {
            window.removeEventListener("keydown", onKeyDown);
        });
    });
}
