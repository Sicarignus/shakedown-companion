import { ChampionData } from "@draftgap/core/src/models/dataset/ChampionData";

function normalizeSearch(str: string) {
    return str.replaceAll(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

export function championMatchesSearch(champion: ChampionData, search: string) {
    const str = normalizeSearch(search);
    return normalizeSearch(champion.name).includes(str);
}
