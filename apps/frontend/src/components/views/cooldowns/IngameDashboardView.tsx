import { AllyBuildsPanel } from "./AllyBuildsPanel";
import { EnemyCooldownsPanel } from "./EnemyCooldownsPanel";

export default function IngameDashboardView() {
    return (
        <div class="h-full min-h-0 flex flex-col min-[1100px]:grid min-[1100px]:grid-cols-[54fr_46fr] gap-2.5 sm:gap-3.5 p-2.5 sm:p-3.5 overflow-y-auto overflow-x-hidden min-[1100px]:overflow-hidden">
            <EnemyCooldownsPanel />
            <AllyBuildsPanel />
        </div>
    );
}
