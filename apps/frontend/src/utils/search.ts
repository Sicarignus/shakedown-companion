import { ChampionData } from "@shakedown/core/src/models/dataset/ChampionData";

function normalizeSearch(str: string) {
    return str.replaceAll(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

export function championMatchesSearch(
    champion: Pick<ChampionData, "name"> & { id?: string },
    search: string,
) {
    const str = normalizeSearch(search);
    if (!str) return true;
    return (
        normalizeSearch(champion.name).includes(str) ||
        (champion.id ? normalizeSearch(champion.id).includes(str) : false)
    );
}
