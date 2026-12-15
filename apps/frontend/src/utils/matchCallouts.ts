import type { TeamDamageProfileSummary } from "@shakedown/core/src/damage-distribution/damage-distribution";

export type MatchCalloutTone =
    | "amber"
    | "sky"
    | "emerald"
    | "orange"
    | "rose"
    | "purple"
    | "neutral";

export type MatchCallout = {
    id: string;
    tone: MatchCalloutTone;
    title: string;
    badge: string;
    buyHint: string;
    champions?: string;
};

export type EnemyRosterMeta = {
    alias: string;
    displayName: string;
};

const HEAVY_HEAL_CHAMPIONS = new Set([
    "Aatrox",
    "Briar",
    "DrMundo",
    "Fiddlesticks",
    "Illaoi",
    "Maokai",
    "Nami",
    "Olaf",
    "Soraka",
    "Swain",
    "Sylas",
    "Vladimir",
    "Warwick",
    "Yuumi",
    "Zac",
]);

const MODERATE_HEAL_CHAMPIONS = new Set([
    "Ambessa",
    "Belveth",
    "Chogath",
    "Darius",
    "Gwen",
    "Hecarim",
    "Irelia",
    "Kayn",
    "Milio",
    "Mordekaiser",
    "Naafiri",
    "Nilah",
    "Renekton",
    "Senna",
    "Seraphine",
    "Sona",
    "Taric",
    "Trundle",
    "Volibear",
    "XinZhao",
    "Zaahen",
]);

const TANK_CHAMPIONS = new Set([
    "Alistar",
    "Amumu",
    "Braum",
    "Chogath",
    "DrMundo",
    "Galio",
    "KSante",
    "Leona",
    "Malphite",
    "Maokai",
    "Nautilus",
    "Nunu",
    "Ornn",
    "Poppy",
    "Rammus",
    "Rell",
    "Sejuani",
    "Shen",
    "Sion",
    "Skarner",
    "TahmKench",
    "Taric",
    "Thresh",
    "Zac",
]);

const FRONTLINE_BRUISERS = new Set([
    "Ambessa",
    "Darius",
    "Garen",
    "Gnar",
    "Gragas",
    "Hecarim",
    "Illaoi",
    "JarvanIV",
    "Mordekaiser",
    "Nasus",
    "Renekton",
    "Sett",
    "Shyvana",
    "Swain",
    "Trundle",
    "Udyr",
    "Urgot",
    "Vi",
    "Volibear",
    "MonkeyKing",
    "Yorick",
]);

const HIGH_CC_CHAMPIONS = new Set([
    "Alistar",
    "Amumu",
    "Annie",
    "Ashe",
    "Bard",
    "Blitzcrank",
    "Braum",
    "Camille",
    "Fiddlesticks",
    "Galio",
    "Gragas",
    "JarvanIV",
    "Kennen",
    "Leona",
    "Lissandra",
    "Lux",
    "Malphite",
    "Malzahar",
    "Maokai",
    "Morgana",
    "Nautilus",
    "Neeko",
    "Ornn",
    "Pantheon",
    "Poppy",
    "Pyke",
    "Rakan",
    "Rammus",
    "Rell",
    "Sejuani",
    "Seraphine",
    "Shen",
    "Sion",
    "Skarner",
    "Syndra",
    "Thresh",
    "TwistedFate",
    "Varus",
    "Veigar",
    "Vi",
    "Zac",
    "Zyra",
]);

function summarizeNames(names: readonly string[], maxVisible = 3) {
    if (names.length === 0) return undefined;
    if (names.length <= maxVisible) return names.join(", ");
    return `${names.slice(0, maxVisible).join(", ")} +${names.length - maxVisible}`;
}

/**
 * Derives high-signal itemization/composition callouts for the active enemy team.
 */
export function buildEnemyMatchCallouts(
    enemies: readonly EnemyRosterMeta[],
    damageSummary: TeamDamageProfileSummary | undefined,
) {
    const callouts: MatchCallout[] = [];

    if (damageSummary && damageSummary.validChampions >= 2) {
        const physPct = Math.round(damageSummary.physicalShare * 100);
        const magicPct = Math.round(damageSummary.magicShare * 100);
        if (damageSummary.warning === "FULL_AD") {
            callouts.push({
                id: "full-ad",
                tone: "amber",
                title: "Full AD Comp",
                badge: `${physPct}% Phys`,
                buyHint: "Armor / Steelcaps high value",
            });
        } else if (damageSummary.warning === "HEAVY_AD") {
            callouts.push({
                id: "heavy-ad",
                tone: "amber",
                title: "Heavy AD Comp",
                badge: `${physPct}% Phys`,
                buyHint: "Armor scales efficiently",
            });
        } else if (damageSummary.warning === "FULL_AP") {
            callouts.push({
                id: "full-ap",
                tone: "sky",
                title: "Full AP Comp",
                badge: `${magicPct}% Magic`,
                buyHint: "Magic Resist / Mercs high value",
            });
        } else if (damageSummary.warning === "HEAVY_AP") {
            callouts.push({
                id: "heavy-ap",
                tone: "sky",
                title: "Heavy AP Comp",
                badge: `${magicPct}% Magic`,
                buyHint: "Magic Resist scales efficiently",
            });
        }
    }

    if (enemies.length >= 2) {
        let healScore = 0;
        const healNames: string[] = [];
        const tankNames: string[] = [];
        let tankCount = 0;
        let juggernautCount = 0;
        const ccNames: string[] = [];

        for (const enemy of enemies) {
            if (HEAVY_HEAL_CHAMPIONS.has(enemy.alias)) {
                healScore += 2;
                healNames.push(enemy.displayName);
            } else if (MODERATE_HEAL_CHAMPIONS.has(enemy.alias)) {
                healScore += 1;
                healNames.push(enemy.displayName);
            }

            if (TANK_CHAMPIONS.has(enemy.alias)) {
                tankCount += 1;
                tankNames.push(enemy.displayName);
            } else if (FRONTLINE_BRUISERS.has(enemy.alias)) {
                juggernautCount += 1;
                tankNames.push(enemy.displayName);
            }

            if (HIGH_CC_CHAMPIONS.has(enemy.alias)) {
                ccNames.push(enemy.displayName);
            }
        }

        if (healScore >= 4) {
            callouts.push({
                id: "high-heal",
                tone: "emerald",
                title: "High Healing",
                badge: "Anti-Heal",
                buyHint: "Grievous Wounds early",
                champions: summarizeNames(healNames),
            });
        }

        if (tankCount >= 2 || (tankCount >= 1 && tankCount + juggernautCount >= 3)) {
            callouts.push({
                id: "tank-heavy",
                tone: "orange",
                title: "Tank Heavy",
                badge: `${tankCount + juggernautCount} Frontline`,
                buyHint: "% Pen / Liandry's / BORK",
                champions: summarizeNames(tankNames),
            });
        } else if (
            enemies.length >= 4 &&
            tankCount === 0 &&
            juggernautCount === 0
        ) {
            callouts.push({
                id: "squishy-comp",
                tone: "rose",
                title: "Squishy Comp",
                badge: "0 Tanks",
                buyHint: "Burst / Lethality / Flat Pen",
            });
        }

        if (ccNames.length >= 3) {
            callouts.push({
                id: "heavy-cc",
                tone: "purple",
                title: "Heavy CC",
                badge: `${ccNames.length} Threats`,
                buyHint: "Merc Treads / Tenacity / QSS",
                champions: summarizeNames(ccNames),
            });
        }
    }

    if (callouts.length === 0 && enemies.length >= 3) {
        callouts.push({
            id: "balanced",
            tone: "neutral",
            title: "Balanced Comp",
            badge: "Mixed",
            buyHint: "Standard itemization path",
        });
    }

    return callouts.slice(0, 4);
}
