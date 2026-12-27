import { describe, expect, it } from "bun:test";
import {
    buildAramItemBuildsDataset,
    extractAramChampionFromQwik,
    getAramDataset,
    normalizeDamageProfile,
} from "./aram";
import { filterChampionsForCli, parseCliOptions } from "./index";
import { extractQwikData, type QwikLolalyticsData } from "./lolalytics/qwik";
import type { RiotChampion, RiotItem, RiotRunePath, RiotSummonerSpell } from "./riot";

const mockAramItems: Record<string, RiotItem> = {
    "1001": {
        name: "Boots",
        gold: { total: 300 },
        tags: ["Boots"],
        maps: { "11": true, "12": true },
    },
    "2003": {
        name: "Health Potion",
        gold: { total: 50 },
        maps: { "11": true, "12": true },
    },
    "3112": {
        name: "Guardian's Orb",
        gold: { total: 950 },
        tags: ["Health", "SpellDamage", "ManaRegen", "Lane"],
        maps: { "11": true, "12": true },
    },
    "2051": {
        name: "Guardian's Horn",
        gold: { total: 950 },
        tags: ["Health", "HealthRegen", "Lane"],
        maps: { "11": true, "12": true },
    },
    "3070": {
        name: "Tear of the Goddess",
        gold: { total: 400 },
        maps: { "11": true, "12": true },
    },
    "3865": {
        name: "World Atlas",
        gold: { total: 400 },
        tags: ["GoldPer", "Lane"],
        maps: { "11": true, "12": false },
    },
    "3869": {
        name: "Celestial Opposition",
        gold: { total: 400 },
        from: ["3867"],
        tags: ["GoldPer", "Lane"],
        maps: { "11": true, "12": false },
    },
    "3041": {
        name: "Mejai's Soulstealer",
        gold: { total: 1500 },
        maps: { "11": true, "12": false },
    },
    "3020": {
        name: "Sorcerer's Shoes",
        gold: { total: 1100 },
        tags: ["Boots"],
        maps: { "11": true, "12": true },
    },
    "3008": {
        name: "Gluttonous Greaves",
        gold: { total: 1100 },
        tags: ["Boots"],
        maps: { "11": true, "12": true },
    },
    "3010": {
        name: "Symbiotic Soles",
        gold: { total: 900 },
        tags: ["Boots"],
        maps: { "11": true, "12": false },
    },
    "223006": {
        name: "Arena Greaves",
        gold: { total: 500 },
        tags: ["Boots"],
        maps: { "11": false, "12": false, "30": true },
    },
    "6655": {
        name: "Luden's Companion",
        gold: { total: 2750 },
        maps: { "11": true, "12": true },
    },
    "4646": {
        name: "Stormsurge",
        gold: { total: 2800 },
        maps: { "11": true, "12": true },
    },
    "4645": {
        name: "Shadowflame",
        gold: { total: 3200 },
        maps: { "11": true, "12": true },
    },
    "3089": {
        name: "Rabadon's Deathcap",
        gold: { total: 3500 },
        maps: { "11": true, "12": true },
    },
    "3157": {
        name: "Zhonya's Hourglass",
        gold: { total: 3250 },
        maps: { "11": true, "12": true },
    },
    "6697": {
        name: "Hubris (SR)",
        gold: { total: 2800 },
        maps: { "11": true, "12": false },
    },
    "126697": {
        name: "Hubris",
        gold: { total: 2950 },
        maps: { "11": false, "12": true },
    },
    "6692": {
        name: "Eclipse",
        gold: { total: 2900 },
        maps: { "11": true, "12": true },
    },
    "6610": {
        name: "Sundered Sky",
        gold: { total: 3100 },
        maps: { "11": true, "12": true },
    },
};

const mockRunes: RiotRunePath[] = [
    {
        id: 8200,
        key: "Sorcery",
        name: "Sorcery",
        icon: "sorcery.png",
        slots: [
            {
                runes: [
                    {
                        id: 8229,
                        key: "ArcaneComet",
                        name: "Arcane Comet",
                        icon: "comet.png",
                        shortDesc: "",
                        longDesc: "",
                    },
                ],
            },
            {
                runes: [
                    {
                        id: 8226,
                        key: "ManaflowBand",
                        name: "Manaflow Band",
                        icon: "manaflow.png",
                        shortDesc: "",
                        longDesc: "",
                    },
                ],
            },
            {
                runes: [
                    {
                        id: 8210,
                        key: "Transcendence",
                        name: "Transcendence",
                        icon: "transcendence.png",
                        shortDesc: "",
                        longDesc: "",
                    },
                ],
            },
            {
                runes: [
                    {
                        id: 8237,
                        key: "Scorch",
                        name: "Scorch",
                        icon: "scorch.png",
                        shortDesc: "",
                        longDesc: "",
                    },
                ],
            },
        ],
    },
    {
        id: 8000,
        key: "Precision",
        name: "Precision",
        icon: "precision.png",
        slots: [
            {
                runes: [
                    {
                        id: 8021,
                        key: "FleetFootwork",
                        name: "Fleet Footwork",
                        icon: "fleet.png",
                        shortDesc: "",
                        longDesc: "",
                    },
                ],
            },
            {
                runes: [
                    {
                        id: 8009,
                        key: "PresenceOfMind",
                        name: "Presence of Mind",
                        icon: "pom.png",
                        shortDesc: "",
                        longDesc: "",
                    },
                ],
            },
            {
                runes: [
                    {
                        id: 9105,
                        key: "LegendHaste",
                        name: "Legend: Haste",
                        icon: "haste.png",
                        shortDesc: "",
                        longDesc: "",
                    },
                ],
            },
            {
                runes: [
                    {
                        id: 8014,
                        key: "CoupDeGrace",
                        name: "Coup de Grace",
                        icon: "coup.png",
                        shortDesc: "",
                        longDesc: "",
                    },
                ],
            },
        ],
    },
];

const mockSpells: Record<string, RiotSummonerSpell> = {
    SummonerFlash: {
        id: "SummonerFlash",
        key: "4",
        name: "Flash",
        modes: ["CLASSIC", "ARAM"],
    },
    SummonerMana: {
        id: "SummonerMana",
        key: "13",
        name: "Clarity",
        modes: ["ARAM", "KIWI"],
    },
    SummonerSnowball: {
        id: "SummonerSnowball",
        key: "32",
        name: "Mark",
        modes: ["ARAM", "KIWI"],
    },
    SummonerBarrier_Jade: {
        id: "SummonerBarrier_Jade",
        key: "721",
        name: "Jade Barrier",
        modes: ["JADE"],
    },
};

function makeChampion(id: string, key: string, name = id): RiotChampion {
    return {
        id,
        key,
        name,
        i18n: { zh_CN: { name } },
    };
}

function makeAramQwikMock(
    overrides: Partial<QwikLolalyticsData> = {},
): QwikLolalyticsData {
    return {
        analysed: 2000,
        avgWr: 51.9,
        n: 2000,
        header: {
            patch: "16.24",
            defaultLane: "middle",
            cid: 99,
            lane: "middle",
            queue: 450,
            counters: { strong: [], weak: [] },
            wr: 53.35,
            avgWr: 51.92,
            avgWrDelta: 1.43,
            pr: 2.1,
            n: 2000,
            br: 0,
            rank: 1,
            rankTotal: 170,
            tier: "A-",
            topWin: 55,
            topElo: "Challenger",
            damage: {
                physical: 1250.64,
                magic: 27512.53,
                true: 1328.75,
            },
        },
        startSet: [
            ["3112_3070_2003", 55.2, 42.0, 840],
            ["2051_2003", 52.0, 12.0, 240],
            ["3865_2003", 48.0, 1.0, 20], // SR-only World Atlas should be filtered out
        ],
        boots: [
            [3020, 53.1, 74.0, 1480],
            [3008, 56.0, 10.0, 200],
            [3010, 50.0, 8.0, 160], // SR-only boots filtered out
            [223006, 55.0, 6.0, 120], // Arena-only boots filtered out
        ],
        supportItem: [[3869, 52.0, 30.0, 600]],
        builtBootSet3: [
            ["6655_3020_4646", 54.5, 22.0, 440],
            ["6655_4646_4645", 55.0, 15.0, 300],
            ["126697_3008_6692", 57.2, 6.0, 120],
        ],
        item1: [
            [6655, 53.8, 65.0, 1300],
            [126697, 56.0, 18.0, 360],
            [6697, 50.0, 8.0, 160], // SR-only Hubris excluded on Map 12
            [3041, 70.0, 5.0, 100], // Mejai's excluded
        ],
        item2: [
            [4646, 53.2, 48.0, 960],
            [6692, 54.0, 16.0, 320],
        ],
        item3: [
            [4645, 52.5, 36.0, 720],
            [3089, 56.1, 24.0, 480],
            [6610, 55.2, 12.0, 240],
        ],
        item4: [[3157, 54.0, 20.0, 400]],
        item5: [[3089, 57.0, 15.0, 300]],
        popularItem: [[3157, 54.0, 20.0, 400]],
        spells: [
            ["4_32", 54.8, 52.0, 1040],
            ["4_13", 52.1, 30.0, 600],
            ["4_721", 60.0, 5.0, 100], // JADE spell must be excluded
        ],
        skillOrder: [
            ["EQW", 53.6, 85.8, 1716],
            ["QEW", 47.5, 7.3, 146],
        ],
        skill6: [[123334, 53.8, 79.1, 1582]],
        skill10: [[1233343131, 53.2, 68.0, 1360]],
        skill15: [[123334313141122, 53.1, 61.4, 1228]],
        runes: {
            stats: {
                "8229": [[80, 53.5, 1600]],
                "8226": [[80, 53.5, 1600]],
                "8210": [[80, 53.5, 1600]],
                "8237": [[80, 53.5, 1600]],
                "8009": [
                    [5, 50, 100],
                    [75, 54.0, 1500],
                ],
                "9105": [
                    [5, 50, 100],
                    [70, 53.8, 1400],
                ],
                "5008": [[90, 53.4, 1800]],
                "5008f": [[90, 53.4, 1800]],
                "5001": [[90, 53.4, 1800]],
            },
        },
        summary: {
            pick: {
                skillpriority: { id: "EQW", n: 1716, wr: 53.6 },
                skillorder: { id: 123334313141122, n: 1228, wr: 53.1 },
                sums: { ids: [4, 32], n: 1040, wr: 54.8 },
                runes: {
                    wr: 53.8,
                    n: 1400,
                    page: { pri: 8200, sec: 8000 },
                    set: {
                        pri: [8229, 8226, 8210, 8237],
                        sec: [8009, 9105],
                        mod: [5008, 5008, 5001],
                    },
                },
                items: {
                    start: { n: 840, wr: 55.2, set: [3112, 3070, 2003], setUnique: [], count: [] },
                    core: { set: [6655, 4646, 4645], wr: 54, n: 400 },
                    item4: [],
                    item5: [],
                    item6: [],
                },
            },
            win: {
                skillpriority: { id: "EQW", n: 1716, wr: 53.6 },
                skillorder: { id: 123334313141122, n: 1228, wr: 53.1 },
                sums: { ids: [4, 32], n: 1040, wr: 54.8 },
                runes: {
                    wr: 53.8,
                    n: 1400,
                    page: { pri: 8200, sec: 8000 },
                    set: {
                        pri: [8229, 8226, 8210, 8237],
                        sec: [8009, 9105],
                        mod: [5008, 5008, 5001],
                    },
                },
                items: {
                    start: { n: 840, wr: 55.2, set: [3112, 3070, 2003], setUnique: [], count: [] },
                    core: { set: [6655, 4646, 4645], wr: 54, n: 400 },
                    item4: [],
                    item5: [],
                    item6: [],
                },
            },
        },
        ...overrides,
    } as unknown as QwikLolalyticsData;
}

describe("ARAM dataset & build extraction", () => {
    it("extracts Qwik root payload without enemy key only when requireEnemy=false", () => {
        const qwikHtml = `<script type="qwik/json">${JSON.stringify({
            objs: [
                { analysed: "1", avgWr: "2", header: "3" },
                1200,
                51.5,
                { n: "1", wr: "2" },
            ],
        })}</script>`;

        expect(() => extractQwikData(qwikHtml, { requireEnemy: true })).toThrow();
        const parsed = extractQwikData(qwikHtml, { requireEnemy: false });
        expect(parsed.analysed).toBe(1200);
        expect(parsed.header.wr).toBe(51.5);
    });

    it("extracts ARAM stats with uncalibrated winrate, SR-scale damageProfile, Map-12 items, Snowball 32, and no supportUpgrades", () => {
        const lux = makeChampion("Lux", "99");
        const qwik = makeAramQwikMock();

        const extracted = extractAramChampionFromQwik(lux, qwik, {
            items: mockAramItems,
            runes: mockRunes,
            summonerSpells: mockSpells,
        });

        expect(extracted).toBeDefined();
        expect(extracted!.stats).toEqual({
            id: "Lux",
            key: "99",
            name: "Lux",
            i18n: { zh_CN: { name: "Lux" } },
            games: 2000,
            wins: 1067,
            winrate: 0.5335,
            pickrate: 0.021,
            tier: "A-",
            damageProfile: {
                physical: 1250.64,
                magic: 27512.53,
                true: 1328.75,
            },
        });

        const snap = extracted!.buildSnapshot!;
        expect(snap.supportUpgrades).toBeUndefined();
        expect(snap.starters.map((s) => s.itemIds)).toEqual([
            ["3112", "3070", "2003"],
            ["2051", "2003"],
        ]);
        expect(snap.boots.map((b) => b.itemId)).toEqual(["3020", "3008"]);
        expect(snap.coreBuilds.length).toBeGreaterThan(0);
        const allCoreIds = snap.coreBuilds.flatMap((c) => c.itemIds);
        expect(allCoreIds).toContain("126697");
        expect(allCoreIds).not.toContain("6697");
        expect(allCoreIds).not.toContain("3041");
        expect(snap.summoners.map((s) => s.spellIds)).toEqual([
            ["4", "32"],
            ["4", "13"],
        ]);
        expect(snap.runePages[0]?.primaryPerks[0]).toBe(8229);
        expect(snap.skillMaxOrders?.[0]?.order).toEqual(["E", "Q", "W"]);
    });

    it("handles missing skill6/skill10/skill15 gracefully without dropping the champion", () => {
        const aphelios = makeChampion("Aphelios", "523");
        const qwik = makeAramQwikMock({
            skill6: undefined,
            skill10: undefined,
            skill15: undefined,
            summary: {
                pick: {
                    skillpriority: { id: "QWE", n: 400, wr: 52.5 },
                    sums: { ids: [4, 6], n: 300, wr: 53.0 },
                },
            } as unknown as QwikLolalyticsData["summary"],
        });

        const extracted = extractAramChampionFromQwik(aphelios, qwik, {
            items: mockAramItems,
            runes: mockRunes,
            summonerSpells: mockSpells,
        });

        expect(extracted).toBeDefined();
        expect(extracted!.stats.games).toBe(2000);
        expect(extracted!.buildSnapshot?.earlySkillOrder).toBeUndefined();
        expect(extracted!.buildSnapshot?.coreBuilds.length).toBeGreaterThan(0);
    });

    it("preserves raw uncalibrated ARAM WR (no removeRankBias), version='30' for 30-days, and 30D build stabilization", async () => {
        const lux = makeChampion("Lux", "99");
        const aatrox = makeChampion("Aatrox", "266");

        const lowSamplePatch = makeAramQwikMock({
            header: {
                ...makeAramQwikMock().header,
                n: 200, // < 1000 triggers 30D stabilization
                wr: 58.0,
            },
        });
        const full30Day = makeAramQwikMock({
            header: {
                ...makeAramQwikMock().header,
                patch: "30",
                n: 12000,
                wr: 54.0,
            },
        });

        const currentRes = await getAramDataset({
            version: "16.24.1",
            champions: [lux, aatrox],
            runes: mockRunes,
            items: mockAramItems,
            summonerSpells: mockSpells,
            fetcher: async (_patch, champId) => {
                if (champId === "Lux") return lowSamplePatch;
                throw new Error("Transient fetch error");
            },
        });

        expect(currentRes.dataset.mode).toBe("aram");
        expect(currentRes.dataset.version).toBe("16.24.1");
        // Winrate must remain exact observed 0.58 (not shifted toward 0.50 by removeRankBias)
        expect(currentRes.dataset.championData["99"]?.winrate).toBe(0.58);
        expect(currentRes.dataset.avgWinrate).toBe(0.58);
        expect(currentRes.dataset.championData["266"]).toBeUndefined();

        const thirtyRes = await getAramDataset({
            version: "30",
            champions: [lux],
            runes: mockRunes,
            items: mockAramItems,
            summonerSpells: mockSpells,
            fetcher: async () => full30Day,
        });

        expect(thirtyRes.dataset.version).toBe("30");
        const builds = buildAramItemBuildsDataset({
            ddragonVersion: "16.24.1",
            currentSnapshots: currentRes.snapshots,
            thirtyDaySnapshots: thirtyRes.snapshots,
        });
        expect(builds.mode).toBe("aram");
        expect(builds.builds["99"]?.currentPatch?.games).toBe(200);
        expect(builds.builds["99"]?.thirtyDays?.games).toBe(12000);
    });

    it("normalizes damageProfile defensively without changing SR raw scale", () => {
        expect(
            normalizeDamageProfile({
                physical: 30650.49,
                magic: 2483.74,
                true: 1254.17,
            }),
        ).toEqual({
            physical: 30650.49,
            magic: 2483.74,
            true: 1254.17,
        });
        expect(normalizeDamageProfile({ physical: -5, magic: Number.NaN })).toEqual({
            physical: 0,
            magic: 0,
            true: 0,
        });
    });

    it("parses --aram-only, --limit, and --champions CLI options", () => {
        const cli = parseCliOptions([
            "--aram-only",
            "--limit=3",
            "--champions=Aatrox,Lux,Aphelios",
        ]);
        expect(cli).toEqual({
            aramOnly: true,
            arenaOnly: false,
            dryRun: false,
            limit: 3,
            champions: ["aatrox", "lux", "aphelios"],
        });

        const all = [
            makeChampion("Lux", "99"),
            makeChampion("Garen", "86"),
            makeChampion("Aatrox", "266"),
            makeChampion("Aphelios", "523"),
        ];
        expect(filterChampionsForCli(all, cli).map((c) => c.id)).toEqual([
            "Lux",
            "Aatrox",
            "Aphelios",
        ]);
    });
});
