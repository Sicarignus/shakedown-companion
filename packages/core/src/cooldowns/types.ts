import type {
    StaticItemMeta,
    StaticRuneMeta,
    StaticRuneTree,
    StaticStatShard,
    StaticSummonerSpell,
} from "../builds/types";
import type { Role } from "../models/Role";

export type SpellSlot = "Q" | "W" | "E" | "R";
export type AbilitySlot = "P" | SpellSlot;
export type BasicSpellSlot = "Q" | "W" | "E";
export type BasicSkillOrder = [BasicSpellSlot, BasicSpellSlot, BasicSpellSlot];

export type StaticSpellData = {
    slot: SpellSlot;
    id: string;
    name: string;
    icon: string;
    maxrank: number;
    cooldown: number[];
    rechargeTime?: number[];
    isChargeSpell?: boolean;
};

export type StaticAbilityDetail = {
    slot: AbilitySlot;
    name: string;
    icon: string;
    description: string;
    cooldownBurn?: string;
    costBurn?: string;
    rangeBurn?: string;
};

export type StaticChampionAbilityMeta = {
    passive: StaticAbilityDetail;
    spells: StaticAbilityDetail[];
};

export type StaticChampionData = {
    id: string;
    alias: string;
    name: string;
    spells: StaticSpellData[];
};

export type StaticItemHaste = {
    name: string;
    abilityHaste: number;
    basicAbilityHaste: number;
    ultimateHaste: number;
};

export type StaticGameData = {
    ddragonVersion: string;
    updatedAt: string;
    champions: Record<string, StaticChampionData>;
    items: Record<string, StaticItemHaste>;
    skillOrders: Record<string, Partial<Record<string, BasicSkillOrder>>>;
    itemMeta?: Record<string, StaticItemMeta>;
    runeTrees?: Record<string, StaticRuneTree>;
    statShards?: Record<string, StaticStatShard>;
    runeMeta?: Record<string, StaticRuneMeta>;
    summonerSpells?: Record<string, StaticSummonerSpell>;
    abilityMeta?: Record<string, StaticChampionAbilityMeta>;
};

export type LiveGamePhase = "not_in_game" | "loading" | "in_game";
export type LiveTeam = "ORDER" | "CHAOS";

export type LivePlayerData = {
    riotId: string;
    championName: string;
    rawChampionName: string;
    team: LiveTeam;
    position: string;
    level: number;
    itemIds: number[];
    kills: number;
    assists: number;
    creepScore: number;
};

export type LiveGameEvent = {
    eventName: string;
    eventTime: number;
    killerName?: string;
    victimName?: string;
    assisters?: string[];
    dragonType?: string;
};

export type SpectatorPlayerRunes = {
    championId: number;
    teamId: number;
    riotId?: string;
    perkIds: number[];
};

export type LiveGameSnapshot = {
    phase: LiveGamePhase;
    gameTime: number;
    activePlayerTeam: LiveTeam | null;
    activePlayerRiotId: string | null;
    players: LivePlayerData[];
    events: LiveGameEvent[];
    spectatorRunes: SpectatorPlayerRunes[] | null;
};

export type CalculatedSpellCooldown = {
    slot: SpellSlot;
    id: string;
    name: string;
    icon: string;
    rank: number;
    maxrank: number;
    baseCooldown: number | null;
    effectiveCooldown: number | null;
    isChargeSpell: boolean;
    isUnlearned: boolean;
};

export type EnemyHasteSources = {
    itemsGlobal: number;
    hextechDrakes: number;
    hextechDrakeCount: number;
    ahShard: number;
    transcendence: number;
    itemsBasic: number;
    legendHaste: number;
    legendHasteStacks: number;
    itemsUltimate: number;
    ultimateHunter: number;
    ultimateHunterStacks: number;
};

export type EnemyHasteBreakdown = {
    global: number;
    basic: number;
    ultimate: number;
    sources: EnemyHasteSources;
};

export type EnemyCooldownStatus = {
    riotId: string;
    championId: string;
    championAlias: string;
    championName: string;
    role: Role | null;
    level: number;
    haste: EnemyHasteBreakdown;
    hasRuneData: boolean;
    spells: CalculatedSpellCooldown[];
};
