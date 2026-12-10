import { mapRiotPositionToRole } from "../draft/history";
import { inferSpellRanks } from "./inferSpellRanks";
import type {
    CalculatedSpellCooldown,
    EnemyCooldownStatus,
    LiveGameSnapshot,
    LivePlayerData,
    LiveTeam,
    SpectatorPlayerRunes,
    SpellSlot,
    StaticChampionData,
    StaticGameData,
} from "./types";

const PERK_ABILITY_HASTE_SHARD = 5007;
const PERK_TRANSCENDENCE = 8210;
const PERK_LEGEND_HASTE = 9105;
const PERK_ULTIMATE_HUNTER = 8106;

const RAW_CHAMPION_PREFIX = /^game_character_displayname_/i;
const LEVEL_1_ULT_CHAMPIONS = new Set(["43", "60", "76", "77", "126"]); // Karma, Elise, Nidalee, Udyr, Jayce

function normalizeIdentifier(value: string | undefined) {
    return value?.trim().toLowerCase() ?? "";
}

function normalizeAlphaNumeric(value: string | undefined) {
    return normalizeIdentifier(value).replace(/[^a-z0-9]/g, "");
}

function extractGameName(riotIdOrName: string | undefined) {
    if (!riotIdOrName) return "";
    const hashIdx = riotIdOrName.indexOf("#");
    const base = hashIdx >= 0 ? riotIdOrName.slice(0, hashIdx) : riotIdOrName;
    return base.trim().toLowerCase();
}

function matchesPlayerName(
    eventName: string | undefined,
    player: LivePlayerData,
) {
    const eventNorm = normalizeIdentifier(eventName);
    if (!eventNorm) return false;

    const playerNorm = normalizeIdentifier(player.riotId);
    if (playerNorm && eventNorm === playerNorm) {
        return true;
    }

    const eventGame = extractGameName(eventName);
    const playerGame = extractGameName(player.riotId);
    return Boolean(eventGame && playerGame && eventGame === playerGame);
}

function resolveChampion(
    player: LivePlayerData,
    champions: Record<string, StaticChampionData>,
) {
    const strippedRaw = player.rawChampionName
        .replace(RAW_CHAMPION_PREFIX, "")
        .trim();

    const candidateValues = [strippedRaw, player.championName].filter(Boolean);
    const allChampions = Object.values(champions);

    for (const candidate of candidateValues) {
        const lower = candidate.toLowerCase();
        const exact = allChampions.find(
            (c) =>
                c.alias.toLowerCase() === lower ||
                c.name.toLowerCase() === lower,
        );
        if (exact) return exact;
    }

    for (const candidate of candidateValues) {
        const compact = normalizeAlphaNumeric(candidate);
        if (!compact) continue;
        const fuzzy = allChampions.find(
            (c) =>
                normalizeAlphaNumeric(c.alias) === compact ||
                normalizeAlphaNumeric(c.name) === compact,
        );
        if (fuzzy) return fuzzy;
    }

    return undefined;
}

function teamToSpectatorTeamId(team: LiveTeam) {
    return team === "ORDER" ? 100 : 200;
}

function findPlayerRunes(
    player: LivePlayerData,
    championId: string,
    spectatorRunes: SpectatorPlayerRunes[] | null,
) {
    if (!spectatorRunes || spectatorRunes.length === 0) return undefined;

    const numericChampId = Number(championId);
    const expectedTeamId = teamToSpectatorTeamId(player.team);

    if (Number.isFinite(numericChampId)) {
        const byChampAndTeam = spectatorRunes.find(
            (r) =>
                r.championId === numericChampId && r.teamId === expectedTeamId,
        );
        if (byChampAndTeam) return byChampAndTeam;
    }

    const playerRiotNorm = normalizeIdentifier(player.riotId);
    if (playerRiotNorm) {
        const byRiotId = spectatorRunes.find(
            (r) =>
                r.riotId !== undefined &&
                (normalizeIdentifier(r.riotId) === playerRiotNorm ||
                    extractGameName(r.riotId) ===
                        extractGameName(player.riotId)),
        );
        if (byRiotId) return byRiotId;
    }

    if (Number.isFinite(numericChampId)) {
        const matchesByChamp = spectatorRunes.filter(
            (r) => r.championId === numericChampId,
        );
        if (matchesByChamp.length === 1) return matchesByChamp[0];
    }

    return undefined;
}

function countEnemyHextechDrakes(
    snapshot: LiveGameSnapshot,
    enemies: readonly LivePlayerData[],
) {
    let count = 0;
    for (const event of snapshot.events) {
        if (
            event.eventName === "DragonKill" &&
            event.dragonType?.toLowerCase() === "hextech" &&
            enemies.some((enemy) =>
                matchesPlayerName(event.killerName, enemy),
            )
        ) {
            count++;
        }
    }
    return count;
}

function countUniqueEnemyTakedowns(
    snapshot: LiveGameSnapshot,
    player: LivePlayerData,
) {
    const victims = new Set<string>();

    for (const event of snapshot.events) {
        if (event.eventName !== "ChampionKill") continue;
        const participated =
            matchesPlayerName(event.killerName, player) ||
            (event.assisters ?? []).some((a) => matchesPlayerName(a, player));
        if (!participated || !event.victimName) continue;

        const victimKey =
            extractGameName(event.victimName) ||
            normalizeIdentifier(event.victimName);
        if (victimKey) {
            victims.add(victimKey);
        }
    }

    return Math.min(5, victims.size);
}

function computeLegendHasteStacks(player: LivePlayerData) {
    return Math.min(
        10,
        Math.max(
            0,
            Math.floor(
                player.kills + player.assists + player.creepScore / 25,
            ),
        ),
    );
}

function resolveActivePlayerTeam(snapshot: LiveGameSnapshot) {
    if (snapshot.activePlayerTeam) return snapshot.activePlayerTeam;
    if (!snapshot.activePlayerRiotId) return null;

    const match = snapshot.players.find((p) =>
        matchesPlayerName(snapshot.activePlayerRiotId ?? undefined, p),
    );
    return match?.team ?? null;
}

export function calculateEnemyCooldowns(
    snapshot: LiveGameSnapshot,
    staticData: StaticGameData,
    manualRankOverrides?: Record<string, Partial<Record<SpellSlot, number>>>,
) {
    if (snapshot.phase === "not_in_game") {
        return [] as EnemyCooldownStatus[];
    }

    const activeTeam = resolveActivePlayerTeam(snapshot);
    if (!activeTeam) {
        return [] as EnemyCooldownStatus[];
    }

    const rawEnemies = snapshot.players
        .map((player, originalIndex) => ({
            player,
            role: mapRiotPositionToRole(player.position) ?? null,
            originalIndex,
        }))
        .filter(({ player }) => player.team !== activeTeam)
        .sort((a, b) => {
            const roleA = a.role ?? 99;
            const roleB = b.role ?? 99;
            if (roleA !== roleB) return roleA - roleB;
            return a.originalIndex - b.originalIndex;
        });

    const enemyPlayers = rawEnemies.map((e) => e.player);
    const enemyHextechDrakes = countEnemyHextechDrakes(snapshot, enemyPlayers);

    const results: EnemyCooldownStatus[] = [];

    for (const { player, role } of rawEnemies) {
        const champion = resolveChampion(player, staticData.champions);
        if (!champion) continue;

        const level = Math.min(
            18,
            Math.max(1, Math.floor(Number.isFinite(player.level) ? player.level : 1)),
        );
        const runes = findPlayerRunes(
            player,
            champion.id,
            snapshot.spectatorRunes,
        );
        const perkIds = runes?.perkIds ?? [];
        const hasRuneData = runes !== undefined;

        let globalAh = enemyHextechDrakes * 5;
        let basicAh = 0;
        let ultimateAh = 0;

        for (const itemId of player.itemIds) {
            const item = staticData.items[String(itemId)];
            if (!item) continue;
            globalAh += item.abilityHaste;
            basicAh += item.basicAbilityHaste;
            ultimateAh += item.ultimateHaste;
        }

        if (perkIds.includes(PERK_ABILITY_HASTE_SHARD)) {
            globalAh += 8;
        }
        if (perkIds.includes(PERK_TRANSCENDENCE)) {
            if (level >= 8) {
                globalAh += 10;
            } else if (level >= 5) {
                globalAh += 5;
            }
        }
        if (perkIds.includes(PERK_LEGEND_HASTE)) {
            basicAh += computeLegendHasteStacks(player) * 1.5;
        }
        if (perkIds.includes(PERK_ULTIMATE_HUNTER)) {
            const uniqueTakedowns = countUniqueEnemyTakedowns(snapshot, player);
            ultimateAh += 6 + 5 * uniqueTakedowns;
        }

        const overrides =
            manualRankOverrides?.[player.riotId] ??
            manualRankOverrides?.[champion.id] ??
            manualRankOverrides?.[champion.alias];
        const ranks = inferSpellRanks(
            champion,
            role,
            level,
            staticData.skillOrders,
            overrides,
        );

        const spells: CalculatedSpellCooldown[] = champion.spells.map(
            (spell) => {
                const rank = ranks[spell.slot];
                const isChargeSpell = Boolean(spell.isChargeSpell);
                const hasLevel1Ultimate =
                    LEVEL_1_ULT_CHAMPIONS.has(champion.id) ||
                    spell.maxrank === 1 ||
                    spell.maxrank === 4 ||
                    spell.maxrank === 6;
                const isUnlearned =
                    spell.slot === "R" && rank <= 0 && !hasLevel1Ultimate;
                const cooldownSource =
                    isChargeSpell && spell.rechargeTime?.length
                        ? spell.rechargeTime
                        : spell.cooldown;

                if (cooldownSource.length === 0) {
                    return {
                        slot: spell.slot,
                        id: spell.id,
                        name: spell.name,
                        icon: spell.icon,
                        rank,
                        maxrank: spell.maxrank,
                        baseCooldown: null,
                        effectiveCooldown: null,
                        isChargeSpell,
                        isUnlearned,
                    };
                }

                // Always display at least Rank 1 scaled cooldown even when
                // basic spells (Lv 1-2) or R (pre-6) sit at rank 0.
                const effectiveRank = Math.max(1, rank);
                const baseCd =
                    cooldownSource[
                        Math.min(effectiveRank - 1, cooldownSource.length - 1)
                    ] ?? 0;
                const totalPoolAh =
                    spell.slot === "R"
                        ? globalAh + ultimateAh
                        : globalAh + basicAh;
                const effectiveCd =
                    baseCd * (100 / (100 + Math.max(0, totalPoolAh)));

                return {
                    slot: spell.slot,
                    id: spell.id,
                    name: spell.name,
                    icon: spell.icon,
                    rank,
                    maxrank: spell.maxrank,
                    baseCooldown: baseCd,
                    effectiveCooldown: effectiveCd,
                    isChargeSpell,
                    isUnlearned,
                };
            },
        );

        results.push({
            riotId: player.riotId,
            championId: champion.id,
            championAlias: champion.alias,
            championName: champion.name,
            role,
            level,
            haste: {
                global: globalAh,
                basic: basicAh,
                ultimate: ultimateAh,
            },
            hasRuneData,
            spells,
        });
    }

    return results;
}
