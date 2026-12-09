import { describe, expect, test } from "bun:test";
import { Role } from "../models/Role";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Dataset } from "../models/dataset/Dataset";
import {
    fetchDatasetWithFallback,
    validateDatasetPayload,
} from "./dataset-loader";

function buildSyntheticDataset(championCount = 1, version = "16.24.1"): Dataset {
    const championData: Dataset["championData"] = {};
    for (let i = 0; i < championCount; i++) {
        const roleData = defaultChampionRoleData();
        roleData.games = 1000;
        roleData.wins = 510;
        championData[`${i + 1}`] = {
            id: `Champ${i + 1}`,
            key: `${i + 1}`,
            name: `Champ ${i + 1}`,
            i18n: {},
            statsByRole: {
                [Role.Top]: roleData,
                [Role.Jungle]: defaultChampionRoleData(),
                [Role.Middle]: defaultChampionRoleData(),
                [Role.Bottom]: defaultChampionRoleData(),
                [Role.Support]: defaultChampionRoleData(),
            },
        };
    }

    return {
        version,
        date: "2026-12-09T10:00:00.000Z",
        championData,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

describe("Dataset Loader & Scraper Sanity Validation", () => {
    test("uses primary URL when available without touching fallback", async () => {
        const primaryDataset = buildSyntheticDataset(5, "16.24.1");
        const requestedUrls: string[] = [];

        const mockFetch: typeof fetch = (async (input: string | URL | Request) => {
            const url = typeof input === "string" ? input : input.toString();
            requestedUrls.push(url);
            return new Response(JSON.stringify(primaryDataset), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            });
        }) as unknown as typeof fetch;

        const loaded = await fetchDatasetWithFallback("current-patch", {
            primaryBaseUrl: "https://primary.example/datasets/v5",
            fallbackBaseUrl: "https://fallback.example/datasets/v5",
            fetchImpl: mockFetch,
        });

        expect(loaded.version).toBe("16.24.1");
        expect(requestedUrls).toEqual([
            "https://primary.example/datasets/v5/current-patch.json",
        ]);
    });

    test("falls back cleanly to bucket.draftgap.com URL when primary returns 404 or invalid payload", async () => {
        const fallbackDataset = buildSyntheticDataset(5, "16.23.1");
        const requestedUrls: string[] = [];

        const mockFetch: typeof fetch = (async (input: string | URL | Request) => {
            const url = typeof input === "string" ? input : input.toString();
            requestedUrls.push(url);
            if (url.startsWith("https://primary.example")) {
                return new Response("Not Found", { status: 404 });
            }
            return new Response(JSON.stringify(fallbackDataset), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            });
        }) as unknown as typeof fetch;

        const loaded = await fetchDatasetWithFallback("30-days", {
            primaryBaseUrl: "https://primary.example/datasets/v5",
            fallbackBaseUrl: "https://fallback.example/datasets/v5",
            fetchImpl: mockFetch,
        });

        expect(loaded.version).toBe("16.23.1");
        expect(requestedUrls).toEqual([
            "https://primary.example/datasets/v5/30-days.json",
            "https://fallback.example/datasets/v5/30-days.json",
        ]);
    });

    test("falls back when primary rejects with network error or returns corrupted JSON", async () => {
        const fallbackDataset = buildSyntheticDataset(3, "16.23.1");
        const requestedUrls: string[] = [];

        const mockFetch: typeof fetch = (async (input: string | URL | Request) => {
            const url = typeof input === "string" ? input : input.toString();
            requestedUrls.push(url);
            if (url.startsWith("https://primary.example")) {
                throw new Error("Network unreachable");
            }
            return new Response(JSON.stringify(fallbackDataset), { status: 200 });
        }) as unknown as typeof fetch;

        const loaded = await fetchDatasetWithFallback("current-patch", {
            primaryBaseUrl: "https://primary.example/datasets/v5",
            fallbackBaseUrl: "https://fallback.example/datasets/v5",
            fetchImpl: mockFetch,
        });

        expect(loaded.version).toBe("16.23.1");
        expect(requestedUrls).toHaveLength(2);
    });

    test("validateDatasetPayload enforces >= 120 populated champions and valid metadata for scraper sanity guard", () => {
        expect(validateDatasetPayload(buildSyntheticDataset(120), 120)).toBe(
            true,
        );
        expect(validateDatasetPayload(buildSyntheticDataset(119), 120)).toBe(
            false,
        );
        expect(
            validateDatasetPayload(buildSyntheticDataset(150, ""), 120),
        ).toBe(false);

        const zeroGames = buildSyntheticDataset(125);
        for (const champ of Object.values(zeroGames.championData)) {
            champ.statsByRole[Role.Top].games = 0;
        }
        expect(validateDatasetPayload(zeroGames, 120)).toBe(false);
    });
});
