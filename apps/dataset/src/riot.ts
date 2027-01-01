export async function getVersions() {
    const res = await fetch(
        "https://ddragon.leagueoflegends.com/api/versions.json",
    );
    const json = (await res.json()) as string[];

    return json;
}

export type RiotChampion = {
    id: string;
    key: string;
    name: string;
    i18n: Record<string, { name: string }>;
};

export async function getChampions(version: string, locale = "en_US") {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/champion.json`,
    );
    const json = (await res.json()) as { data: Record<string, RiotChampion> };

    return Object.values(json.data)
        .filter((v) => !v.id.startsWith("Jade_"))
        .map((v) => ({
            id: v.id,
            key: v.key,
            name: v.name,
        }));
}

export type RiotChampionSpell = {
    id: string;
    name: string;
    description?: string;
    cooldownBurn?: string;
    costBurn?: string;
    rangeBurn?: string;
    maxrank: number;
    cooldown: number[];
    image: {
        full: string;
    };
};

export type RiotChampionPassive = {
    name: string;
    description?: string;
    image?: {
        full: string;
    };
};

export type RiotChampionFull = {
    id: string;
    key: string;
    name: string;
    passive?: RiotChampionPassive;
    spells: RiotChampionSpell[];
};

export async function getChampionsFull(version: string, locale = "en_US") {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/championFull.json`,
    );
    if (!res.ok) {
        throw new Error(
            `Failed to fetch championFull.json (${res.status} ${res.statusText})`,
        );
    }
    const json = (await res.json()) as {
        data: Record<string, RiotChampionFull>;
    };

    return Object.values(json.data).filter((v) => !v.id.startsWith("Jade_"));
}

export type RiotRunePath = {
    id: number;
    key: string;
    icon: string;
    name: string;
    slots: [RiotRuneSlot, RiotRuneSlot, RiotRuneSlot, RiotRuneSlot];
};

export type RiotRuneSlot = {
    runes: RiotRune[];
};

export type RiotRune = {
    id: number;
    key: string;
    icon: string;
    name: string;
    shortDesc: string;
    longDesc: string;
};

export async function getRunes(version: string) {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/runesReforged.json`,
    );
    const json = (await res.json()) as RiotRunePath[];

    return json;
}

export type RiotItem = {
    name: string;
    description?: string;
    plaintext?: string;
    from?: string[];
    into?: string[];
    tags?: string[];
    maps?: Record<string, boolean>;
    requiredAlly?: string;
    image?: {
        full: string;
    };
    gold: {
        base?: number;
        total: number;
    };
};

export async function getItems(version: string) {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/item.json`,
    );
    const json = (await res.json()) as { data: Record<string, RiotItem> };

    return json.data;
}

export type RiotSummonerSpell = {
    id?: string;
    name: string;
    key: string;
    description?: string;
    cooldownBurn?: string;
    modes?: string[];
    image?: {
        full: string;
    };
};

export async function getSummonerSpells(version: string) {
    const res = await fetch(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/summoner.json`,
    );
    const json = (await res.json()) as {
        data: Record<string, RiotSummonerSpell>;
    };

    return json.data;
}
