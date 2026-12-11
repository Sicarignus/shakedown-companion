import { useLiveGame } from "../../../contexts/LiveGameContext";
import { cn } from "../../../utils/style";
import { AllyBuildsPanel } from "./AllyBuildsPanel";
import { EnemyCooldownsPanel } from "./EnemyCooldownsPanel";
import { MatchBriefCard } from "./MatchBriefCard";

export default function IngameDashboardView() {
    const { compactCooldowns } = useLiveGame();

    return (
        <div
            class={cn(
                "h-full min-h-0 flex flex-col min-[1100px]:grid gap-2.5 sm:gap-3.5 p-2.5 sm:p-3.5 overflow-y-auto overflow-x-hidden min-[1100px]:overflow-hidden",
                compactCooldowns()
                    ? "min-[1100px]:grid-cols-[44fr_56fr]"
                    : "min-[1100px]:grid-cols-[54fr_46fr]",
            )}
        >
            <div class="flex flex-col gap-2.5 sm:gap-3 min-w-0 min-h-0 min-[1100px]:overflow-y-auto">
                <EnemyCooldownsPanel />
                <MatchBriefCard />
            </div>
            <AllyBuildsPanel />
        </div>
    );
}
