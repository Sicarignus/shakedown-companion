/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { RunePageEntry, SummonerPairEntry } from "@shakedown/core/src/builds/types";
import {
    buildSyntheticEquippedRunePage,
    findMatchingRunePageIndex,
    findMatchingSummonerIndex,
} from "./liveBuildMatch";

const SAMPLE_PAGES: RunePageEntry[] = [
    {
        primaryStyleId: 8100,
        subStyleId: 8200,
        primaryPerks: [8112, 8143, 8138, 8106],
        secondaryPerks: [8226, 8236],
        statShards: [5008, 5008, 5001],
        games: 1200,
        pickrate: 0.65,
        winrate: 0.52,
    },
    {
        primaryStyleId: 8200,
        subStyleId: 8300,
        primaryPerks: [8230, 8226, 8210, 8236],
        secondaryPerks: [8304, 8347],
        statShards: [5005, 5008, 5001],
        games: 400,
        pickrate: 0.25,
        winrate: 0.54,
    },
];

const SAMPLE_SUMMONERS: SummonerPairEntry[] = [
    { spellIds: ["4", "14"], games: 900, pickrate: 0.6, winrate: 0.52 },
    { spellIds: ["4", "12"], games: 400, pickrate: 0.3, winrate: 0.53 },
];

describe("liveBuildMatch", () => {
    test("matches recommended rune page regardless of secondary perk order", () => {
        const idx = findMatchingRunePageIndex(
            {
                keystoneId: 8230,
                primaryStyleId: 8200,
                subStyleId: 8300,
                generalRuneIds: [8230, 8226, 8210, 8236, 8347, 8304],
                statShardIds: [5005, 5008, 5001],
            },
            SAMPLE_PAGES,
            undefined,
        );
        expect(idx).toBe(1);
    });

    test("returns -1 for off-meta keystone or shard divergence and builds synthetic page", () => {
        const offMeta = {
            keystoneId: 8008,
            primaryStyleId: 8000,
            subStyleId: 8200,
            generalRuneIds: [8008, 9111, 9104, 8299, 8226, 8236],
            statShardIds: [5005, 5008, 5011],
        };
        expect(
            findMatchingRunePageIndex(offMeta, SAMPLE_PAGES, undefined),
        ).toBe(-1);

        const synth = buildSyntheticEquippedRunePage(offMeta, undefined);
        expect(synth).not.toBeNull();
        expect(synth!.primaryStyleId).toBe(8000);
        expect(synth!.subStyleId).toBe(8200);
        expect(synth!.primaryPerks).toEqual([8008, 9111, 9104, 8299]);
        expect(synth!.secondaryPerks).toEqual([8226, 8236]);
        expect(synth!.statShards).toEqual([5005, 5008, 5011]);
    });

    test("matches summoner spells even when Flash/TP slots are swapped (D vs F)", () => {
        expect(findMatchingSummonerIndex([12, 4], SAMPLE_SUMMONERS)).toBe(1);
        expect(findMatchingSummonerIndex([4, 3], SAMPLE_SUMMONERS)).toBe(-1);
    });
});
