import { redactSecrets } from "../config";

export class RiotApiAuthError extends Error {
    readonly status: number;

    constructor(status: number, host: string) {
        super(
            `Riot API authentication failed with HTTP ${status} on ${host}. Check RIOT_API_KEY in tools/validation/.env.`,
        );
        this.name = "RiotApiAuthError";
        this.status = status;
    }
}

export type RateBucketSpec = {
    limit: number;
    windowSec: number;
};

type BucketState = {
    limit: number;
    windowMs: number;
    timestamps: number[];
    cooldownUntilMs: number;
};

type HostLimiterState = {
    appBuckets: Map<number, BucketState>;
    methodBuckets: Map<string, Map<number, BucketState>>;
    blockedUntilMs: number;
    lock: Promise<void>;
};

export type RateLimiterStats = {
    totalRequests: number;
    rateLimit429s: number;
    serverErrors5xx: number;
    proactiveWaits: number;
    proactiveWaitMs: number;
};

export type RateLimiterOptions = {
    fetchImpl?: typeof fetch;
    nowMs?: () => number;
    sleepMs?: (ms: number, signal?: AbortSignal) => Promise<void>;
    maxServerRetries?: number;
    maxRateLimitRetries?: number;
    requestTimeoutMs?: number;
    jitterMs?: number;
    onLog?: (message: string) => void;
};

export function parseRateLimitHeader(
    header: string | null | undefined,
): { value: number; windowSec: number }[] {
    if (!header || header.trim() === "") return [];
    const parsed: { value: number; windowSec: number }[] = [];
    for (const part of header.split(",")) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const [rawVal, rawWin] = trimmed.split(":");
        const value = Number(rawVal);
        const windowSec = Number(rawWin);
        if (
            Number.isFinite(value) &&
            Number.isFinite(windowSec) &&
            value > 0 &&
            windowSec > 0
        ) {
            parsed.push({ value, windowSec });
        }
    }
    return parsed;
}

export function computeSafetyReserve(limit: number): number {
    if (limit >= 100) return 2;
    if (limit >= 10) return 1;
    return 0;
}

async function defaultSleepMs(ms: number, signal?: AbortSignal): Promise<void> {
    if (ms <= 0) return;
    if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
    }
    await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

export class PerHostRateLimiter {
    private readonly hosts = new Map<string, HostLimiterState>();
    private readonly fetchImpl: typeof fetch;
    private readonly nowMs: () => number;
    private readonly sleepMs: (ms: number, signal?: AbortSignal) => Promise<void>;
    private readonly maxServerRetries: number;
    private readonly maxRateLimitRetries: number;
    private readonly requestTimeoutMs: number;
    private readonly jitterMs: number;
    private readonly onLog?: (message: string) => void;

    readonly stats: RateLimiterStats = {
        totalRequests: 0,
        rateLimit429s: 0,
        serverErrors5xx: 0,
        proactiveWaits: 0,
        proactiveWaitMs: 0,
    };

    constructor(options: RateLimiterOptions = {}) {
        this.fetchImpl = options.fetchImpl ?? fetch;
        this.nowMs = options.nowMs ?? (() => Date.now());
        this.sleepMs = options.sleepMs ?? defaultSleepMs;
        this.maxServerRetries = options.maxServerRetries ?? 5;
        this.maxRateLimitRetries = options.maxRateLimitRetries ?? 8;
        this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
        this.jitterMs = options.jitterMs ?? 250;
        this.onLog = options.onLog;
    }

    private getHostState(host: string): HostLimiterState {
        let state = this.hosts.get(host);
        if (!state) {
            state = {
                appBuckets: new Map(),
                methodBuckets: new Map(),
                blockedUntilMs: 0,
                lock: Promise.resolve(),
            };
            this.hosts.set(host, state);
        }
        return state;
    }

    private withHostLock<T>(host: string, fn: (state: HostLimiterState) => Promise<T>): Promise<T> {
        const state = this.getHostState(host);
        const run = state.lock.then(() => fn(state));
        state.lock = run.then(
            () => undefined,
            () => undefined,
        );
        return run;
    }

    private pruneBucket(bucket: BucketState, now: number) {
        const cutoff = now - bucket.windowMs;
        while (bucket.timestamps.length > 0 && bucket.timestamps[0]! <= cutoff) {
            bucket.timestamps.shift();
        }
    }

    private computeBucketWaitMs(bucket: BucketState, now: number): number {
        this.pruneBucket(bucket, now);
        let waitMs = Math.max(0, bucket.cooldownUntilMs - now);

        const reserve = computeSafetyReserve(bucket.limit);
        const effectiveCap = Math.max(1, bucket.limit - reserve);

        if (bucket.timestamps.length >= effectiveCap) {
            const excessIdx = bucket.timestamps.length - effectiveCap;
            const releaseAt = bucket.timestamps[excessIdx]! + bucket.windowMs + 50;
            waitMs = Math.max(waitMs, releaseAt - now);
        }

        return waitMs;
    }

    private async acquireSlot(
        host: string,
        methodKey: string,
        signal?: AbortSignal,
    ): Promise<void> {
        await this.withHostLock(host, async (state) => {
            while (true) {
                if (signal?.aborted) {
                    throw new DOMException("Aborted", "AbortError");
                }
                const now = this.nowMs();
                let waitMs = Math.max(0, state.blockedUntilMs - now);

                for (const bucket of state.appBuckets.values()) {
                    waitMs = Math.max(waitMs, this.computeBucketWaitMs(bucket, now));
                }
                const methodMap = state.methodBuckets.get(methodKey);
                if (methodMap) {
                    for (const bucket of methodMap.values()) {
                        waitMs = Math.max(waitMs, this.computeBucketWaitMs(bucket, now));
                    }
                }

                if (waitMs <= 0) {
                    const stampedNow = this.nowMs();
                    for (const bucket of state.appBuckets.values()) {
                        this.pruneBucket(bucket, stampedNow);
                        bucket.timestamps.push(stampedNow);
                    }
                    if (methodMap) {
                        for (const bucket of methodMap.values()) {
                            this.pruneBucket(bucket, stampedNow);
                            bucket.timestamps.push(stampedNow);
                        }
                    }
                    return;
                }

                this.stats.proactiveWaits++;
                this.stats.proactiveWaitMs += waitMs;
                await this.sleepMs(waitMs, signal);
            }
        });
    }

    private updateBucketsFromHeaders(
        host: string,
        methodKey: string,
        headers: Headers,
    ) {
        const state = this.getHostState(host);
        const now = this.nowMs();

        const syncMap = (
            target: Map<number, BucketState>,
            limitHeader: string | null,
            countHeader: string | null,
        ) => {
            const limits = parseRateLimitHeader(limitHeader);
            const counts = parseRateLimitHeader(countHeader);
            if (limits.length === 0) return;

            for (const { value: limit, windowSec } of limits) {
                const windowMs = windowSec * 1000;
                let bucket = target.get(windowSec);
                if (!bucket) {
                    bucket = {
                        limit,
                        windowMs,
                        timestamps: [],
                        cooldownUntilMs: 0,
                    };
                    target.set(windowSec, bucket);
                } else {
                    bucket.limit = limit;
                    bucket.windowMs = windowMs;
                }

                const matchedCount = counts.find(
                    (c) => c.windowSec === windowSec,
                )?.value;
                if (matchedCount !== undefined) {
                    this.pruneBucket(bucket, now);
                    const reserve = computeSafetyReserve(limit);
                    const effectiveCap = Math.max(1, limit - reserve);

                    // If the server reports more requests in this window than our local
                    // process knows (e.g. immediately after resuming a previous run),
                    // pace conservatively instead of hammering into 429s.
                    if (matchedCount > bucket.timestamps.length) {
                        const missing = matchedCount - bucket.timestamps.length;
                        if (matchedCount >= effectiveCap) {
                            const fallbackWait = Math.min(
                                windowMs,
                                Math.max(1000, Math.ceil(windowMs * 0.25)),
                            );
                            bucket.cooldownUntilMs = Math.max(
                                bucket.cooldownUntilMs,
                                now + fallbackWait,
                            );
                        } else {
                            // Spread synthetic entries gently in the first half of the window
                            for (let i = 0; i < missing; i++) {
                                bucket.timestamps.unshift(
                                    now - Math.floor(windowMs * 0.5),
                                );
                            }
                        }
                    }
                }
            }
        };

        syncMap(
            state.appBuckets,
            headers.get("X-App-Rate-Limit"),
            headers.get("X-App-Rate-Limit-Count"),
        );

        let methodMap = state.methodBuckets.get(methodKey);
        if (!methodMap) {
            methodMap = new Map();
            state.methodBuckets.set(methodKey, methodMap);
        }
        syncMap(
            methodMap,
            headers.get("X-Method-Rate-Limit"),
            headers.get("X-Method-Rate-Limit-Count"),
        );
    }

    async requestJson<T>(
        url: string,
        options: {
            methodKey: string;
            apiKey: string;
            signal?: AbortSignal;
        },
    ): Promise<{ status: number; ok: boolean; data: T | null }> {
        const parsedUrl = new URL(url);
        const host = parsedUrl.host;

        let rateLimitRetries = 0;
        let serverRetries = 0;

        while (true) {
            if (options.signal?.aborted) {
                throw new DOMException("Aborted", "AbortError");
            }

            await this.acquireSlot(host, options.methodKey, options.signal);

            const timeoutController = new AbortController();
            const timeoutTimer =
                this.requestTimeoutMs > 0
                    ? setTimeout(() => timeoutController.abort(), this.requestTimeoutMs)
                    : undefined;

            const onParentAbort = () => timeoutController.abort();
            options.signal?.addEventListener("abort", onParentAbort, { once: true });

            try {
                this.stats.totalRequests++;
                const response = await this.fetchImpl(url, {
                    method: "GET",
                    headers: {
                        "X-Riot-Token": options.apiKey,
                        Accept: "application/json",
                    },
                    signal: timeoutController.signal,
                });

                this.updateBucketsFromHeaders(host, options.methodKey, response.headers);

                if (response.status === 401 || response.status === 403) {
                    throw new RiotApiAuthError(response.status, host);
                }

                if (response.status === 404) {
                    return { status: 404, ok: false, data: null };
                }

                if (response.status === 429) {
                    this.stats.rateLimit429s++;
                    const retryAfterRaw = response.headers.get("Retry-After");
                    const retryAfterSec = retryAfterRaw
                        ? Number.parseInt(retryAfterRaw, 10)
                        : NaN;
                    const baseWaitMs =
                        Number.isFinite(retryAfterSec) && retryAfterSec > 0
                            ? retryAfterSec * 1000
                            : 2000;
                    const waitMs = baseWaitMs + this.jitterMs;

                    const state = this.getHostState(host);
                    state.blockedUntilMs = Math.max(
                        state.blockedUntilMs,
                        this.nowMs() + waitMs,
                    );

                    rateLimitRetries++;
                    if (rateLimitRetries > this.maxRateLimitRetries) {
                        throw new Error(
                            `Exceeded max 429 retries (${this.maxRateLimitRetries}) on ${host} for ${options.methodKey}`,
                        );
                    }
                    this.onLog?.(
                        `[429] ${host} (${options.methodKey}) -> waiting ${waitMs}ms (attempt ${rateLimitRetries}/${this.maxRateLimitRetries})`,
                    );
                    await this.sleepMs(waitMs, options.signal);
                    continue;
                }

                if (response.status >= 500 && response.status < 600) {
                    this.stats.serverErrors5xx++;
                    serverRetries++;
                    if (serverRetries > this.maxServerRetries) {
                        throw new Error(
                            `Riot API HTTP ${response.status} on ${host} (${options.methodKey}) after ${this.maxServerRetries} retries`,
                        );
                    }
                    const backoffMs =
                        Math.min(30_000, 1000 * Math.pow(2, serverRetries - 1)) +
                        this.jitterMs;
                    this.onLog?.(
                        `[${response.status}] ${host} (${options.methodKey}) -> backoff ${backoffMs}ms (retry ${serverRetries}/${this.maxServerRetries})`,
                    );
                    await this.sleepMs(backoffMs, options.signal);
                    continue;
                }

                if (!response.ok) {
                    throw new Error(
                        `Unexpected Riot API HTTP ${response.status} on ${host} (${options.methodKey})`,
                    );
                }

                const data = (await response.json()) as T;
                return { status: response.status, ok: true, data };
            } catch (err) {
                if (err instanceof RiotApiAuthError) {
                    throw err;
                }
                if (options.signal?.aborted) {
                    throw new DOMException("Aborted", "AbortError");
                }

                const isTimeoutOrNetwork =
                    err instanceof Error &&
                    (err.name === "AbortError" ||
                        err.name === "TypeError" ||
                        /network|fetch|timed out|socket|connection|ECONN|ETIMEDOUT/i.test(
                            err.message,
                        ));

                if (!isTimeoutOrNetwork) {
                    const msg =
                        err instanceof Error
                            ? redactSecrets(err.message, options.apiKey)
                            : "Unknown error";
                    throw new Error(msg);
                }

                this.stats.serverErrors5xx++;
                serverRetries++;
                if (serverRetries > this.maxServerRetries) {
                    const msg =
                        err instanceof Error
                            ? redactSecrets(err.message, options.apiKey)
                            : "Network failure";
                    throw new Error(
                        `Riot API network/timeout error on ${host} (${options.methodKey}) after ${this.maxServerRetries} retries: ${msg}`,
                    );
                }

                const backoffMs =
                    Math.min(30_000, 1000 * Math.pow(2, serverRetries - 1)) +
                    this.jitterMs;
                this.onLog?.(
                    `[NET/TIMEOUT] ${host} (${options.methodKey}) -> backoff ${backoffMs}ms (retry ${serverRetries}/${this.maxServerRetries})`,
                );
                await this.sleepMs(backoffMs, options.signal);
            } finally {
                if (timeoutTimer !== undefined) {
                    clearTimeout(timeoutTimer);
                }
                options.signal?.removeEventListener("abort", onParentAbort);
            }
        }
    }
}
