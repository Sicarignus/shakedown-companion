/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { ChampionData } from "@shakedown/core/src/models/dataset/ChampionData";
import type { LiveGameSnapshot } from "../api/live-api";
import {
    areLiveRunesEqual,
    areNumberArraysEqual,
    extractActivePlayerSummonerSpellIds,
    hasActionableLiveRuneIdentity,
    normalizeActivePlayerRunes,
    resolveSnapshotInventoryIds,
} from "./liveBuildMatch";

const SAMPLE_CHAMPS = {
    "222": { id: "Jinx", name: "Jinx", key: "222" },
} as unknown as Record<string, ChampionData>;

function makeSnapshot(
    overrides: Partial<LiveGameSnapshot> = {},
): LiveGameSnapshot {
    return {
        phase: "in_game",
        gameTime: 1.5,
        activePlayerTeam: "ORDER",
        activePlayerRiotId: "Hero#EUW",
        activePlayerRunes: null,
        players: [
            {
                riotId: "Hero#EUW",
                championName: "Jinx",
                rawChampionName: "game_character_displayname_Jinx",
                team: "ORDER",
                position: "BOTTOM",
                level: 1,
                itemIds: [],
                kills: 0,
                assists: 0,
                creepScore: 0,
                summonerSpellIds: null,
                runes: null,
            },
        ],
        events: [{ eventName: "GameStart", eventTime: 0.1 }],
        ...overrides,
    };
}

describe("live build reactivity", () => {
    test("detects delayed full runes after null/partial polls without blocking hydration", () => {
        const snapEmpty = makeSnapshot();
        const r0 = normalizeActivePlayerRunes(snapEmpty);
        expect(r0).toBeNull();
        expect(hasActionableLiveRuneIdentity(r0)).toBe(false);

        const snapPartial = makeSnapshot({
            gameTime: 2.0,
            activePlayerRunes: {
                keystoneId: null,
                primaryStyleId: 8000,
                subStyleId: 8200,
                generalRuneIds: [],
                statShardIds: [5005, 5008, 5001],
            },
        });
        const rPartial = normalizeActivePlayerRunes(snapPartial);
        expect(rPartial).not.toBeNull();
        expect(hasActionableLiveRuneIdentity(rPartial)).toBe(false);
        expect(areLiveRunesEqual(r0, rPartial)).toBe(false);

        const snapFull = makeSnapshot({
            gameTime: 4.5,
            activePlayerRunes: {
                keystoneId: 8008,
                primaryStyleId: 8000,
                subStyleId: 8200,
                generalRuneIds: [8008, 9111, 9104, 8299, 8233, 8236],
                statShardIds: [5005, 5008, 5001],
            },
        });
        const rFull = normalizeActivePlayerRunes(snapFull);
        expect(hasActionableLiveRuneIdentity(rFull)).toBe(true);
        expect(areLiveRunesEqual(rPartial, rFull)).toBe(false);

        // Identical polling tick later (gameTime/CS changes only) stays equal
        const rFullPoll2 = normalizeActivePlayerRunes(
            makeSnapshot({
                gameTime: 180.0,
                activePlayerRunes: { ...snapFull.activePlayerRunes! },
            }),
        );
        expect(areLiveRunesEqual(rFull, rFullPoll2)).toBe(true);
    });

    test("detects summoner spell & owned item updates for unchanged champion across polls", () => {
        const snapStart = makeSnapshot();
        const inv0 = resolveSnapshotInventoryIds({
            champId: "222",
            isSelf: true,
            snap: snapStart,
            championData: SAMPLE_CHAMPS,
        });
        const spells0 = extractActivePlayerSummonerSpellIds(snapStart);
        expect(inv0).toEqual([]);
        expect(spells0).toBeNull();

        const snapBought = makeSnapshot({
            gameTime: 30,
            players: [
                {
                    ...snapStart.players[0]!,
                    itemIds: [1055, 2003],
                    summonerSpellIds: [4, 21],
                },
            ],
        });
        const inv1 = resolveSnapshotInventoryIds({
            champId: "222",
            isSelf: true,
            snap: snapBought,
            championData: SAMPLE_CHAMPS,
        });
        const spells1 = extractActivePlayerSummonerSpellIds(snapBought);
        expect(inv1).toEqual([1055, 2003]);
        expect(spells1).toEqual([4, 21]);
        expect(areNumberArraysEqual(inv0, inv1)).toBe(false);
        expect(areNumberArraysEqual(spells0, spells1)).toBe(false);

        const snapUpgraded = makeSnapshot({
            gameTime: 240,
            players: [
                {
                    ...snapStart.players[0]!,
                    itemIds: [1055, 3006],
                    summonerSpellIds: [4, 21],
                },
            ],
        });
        const inv2 = resolveSnapshotInventoryIds({
            champId: "222",
            isSelf: true,
            snap: snapUpgraded,
            championData: SAMPLE_CHAMPS,
        });
        const spells2 = extractActivePlayerSummonerSpellIds(snapUpgraded);
        expect(inv2).toEqual([1055, 3006]);
        expect(areNumberArraysEqual(inv1, inv2)).toBe(false);
        expect(areNumberArraysEqual(spells1, spells2)).toBe(true);
    });
});
