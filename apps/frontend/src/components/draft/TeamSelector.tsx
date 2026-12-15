import { For } from "solid-js";
import { getPickedChampionKey, useDraft } from "../../contexts/DraftContext";
import { Team } from "@shakedown/core/src/models/Team";
import { capitalize } from "../../utils/strings";
import { cn } from "../../utils/style";

const TEAMS = ["ally", "opponent"] as const;

export function TeamSelector() {
    const { selection, select, allyTeam, opponentTeam, bans } = useDraft();

    function selectTeam(team: Team) {
        select(team, undefined, { type: selection.type });
    }

    const isTeamFull = (team: Team) =>
        selection.type === "ban"
            ? bans[team].every((ban) => ban !== undefined)
            : (team === "ally" ? allyTeam : opponentTeam).every(
                  (p) => getPickedChampionKey(p) !== undefined,
              );

    return (
        <div class="bg-[#101218] p-1 rounded-lg border border-white/[0.06] inline-flex items-center gap-0.5 h-9 shrink-0">
            <For each={TEAMS}>
                {(team) => {
                    const isActive = () => selection.team === team;
                    return (
                        <button
                            type="button"
                            class={cn(
                                "h-7 px-2.5 rounded-md text-xs font-medium leading-none border transition-colors disabled:pointer-events-none disabled:opacity-40",
                                isActive()
                                    ? team === "ally"
                                        ? "bg-blue-500/15 text-blue-300 border-blue-500/30"
                                        : "bg-red-500/15 text-red-300 border-red-500/30"
                                    : "border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]",
                            )}
                            onClick={() => selectTeam(team)}
                            disabled={isTeamFull(team)}
                        >
                            {capitalize(team)}
                        </button>
                    );
                }}
            </For>
        </div>
    );
}
