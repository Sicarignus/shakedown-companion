/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { PRIMARY_DATASET_BASE_URL } from "@shakedown/core/src/dataset/dataset-loader";
import {
    AUX_MIRROR_DATASET_BASE_URL,
    auxQueryRetryDelay,
    fetchAuxJsonWithFallback,
} from "./auxDatasetFetch";

type DummyPayload = { ok: boolean; kind: string };

const isDummyPayload = (data: unknown): data is DummyPayload =>
    Boolean(
        data &&
            typeof data === "object" &&
            (data as Partial<DummyPayload>).ok === true &&
            typeof (data as Partial<DummyPayload>).kind === "string",
    );

describe("auxDatasetFetch", () => {
    test("uses primary URL when valid without hitting mirror", async () => {
        const requestedUrls: string[] = [];
        const result = await fetchAuxJsonWithFallback(
            "item-builds.json",
            isDummyPayload,
            {
                fetchImpl: (async (input) => {
                    requestedUrls.push(String(input));
                    return new Response(
                        JSON.stringify({ ok: true, kind: "sr" }),
                        { status: 200 },
                    );
                }) as typeof fetch,
            },
        );

        expect(result).toEqual({ ok: true, kind: "sr" });
        expect(requestedUrls).toEqual([
            `${PRIMARY_DATASET_BASE_URL}/item-builds.json`,
        ]);
    });

    test("falls back to jsDelivr mirror with identical filename when primary fails", async () => {
        const requestedUrls: string[] = [];
        const result = await fetchAuxJsonWithFallback(
            "aram-item-builds.json",
            isDummyPayload,
            {
                fetchImpl: (async (input) => {
                    const url = String(input);
                    requestedUrls.push(url);
                    if (url.startsWith(PRIMARY_DATASET_BASE_URL)) {
                        return new Response("timeout", { status: 504 });
                    }
                    return new Response(
                        JSON.stringify({ ok: true, kind: "aram" }),
                        { status: 200 },
                    );
                }) as typeof fetch,
            },
        );

        expect(result).toEqual({ ok: true, kind: "aram" });
        expect(requestedUrls).toEqual([
            `${PRIMARY_DATASET_BASE_URL}/aram-item-builds.json`,
            `${AUX_MIRROR_DATASET_BASE_URL}/aram-item-builds.json`,
        ]);
    });

    test("falls back to mirror on invalid primary schema and throws descriptive error if both fail", async () => {
        const requestedUrls: string[] = [];
        const result = await fetchAuxJsonWithFallback(
            "static-game-data.json",
            isDummyPayload,
            {
                fetchImpl: (async (input) => {
                    const url = String(input);
                    requestedUrls.push(url);
                    if (url.startsWith(PRIMARY_DATASET_BASE_URL)) {
                        return new Response(JSON.stringify({ bad: true }), {
                            status: 200,
                        });
                    }
                    return new Response(
                        JSON.stringify({ ok: true, kind: "static" }),
                        { status: 200 },
                    );
                }) as typeof fetch,
            },
        );
        expect(result).toEqual({ ok: true, kind: "static" });
        expect(requestedUrls.length).toBe(2);

        await expect(
            fetchAuxJsonWithFallback("item-builds.json", isDummyPayload, {
                fetchImpl: (async (input) => {
                    const url = String(input);
                    if (url.startsWith(PRIMARY_DATASET_BASE_URL)) {
                        throw new Error("network down");
                    }
                    return new Response("missing", { status: 503 });
                }) as typeof fetch,
            }),
        ).rejects.toThrow(/primary: network down; mirror: HTTP 503/);
    });

    test("caps exponential retry backoff cleanly", () => {
        expect(auxQueryRetryDelay(0)).toBe(1000);
        expect(auxQueryRetryDelay(1)).toBe(2000);
        expect(auxQueryRetryDelay(2)).toBe(4000);
        expect(auxQueryRetryDelay(3)).toBe(8000);
        expect(auxQueryRetryDelay(4)).toBe(8000);
    });
});
