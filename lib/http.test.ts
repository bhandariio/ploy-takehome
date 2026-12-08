import { describe, expect, it, vi } from "vitest";
import { HttpError, USER_AGENT, fetchJson, fetchWithRetry } from "@/lib/http";
import { fakeFetch, html, json } from "@/test/fake-fetch";

const noSleep = vi.fn(async () => {});

describe("fetchWithRetry", () => {
  it("sends an honest user agent", async () => {
    const fetch = fakeFetch(() => json({}));
    await fetchWithRetry("https://shop.test/x", { fetch, sleep: noSleep });
    const headers = new Headers(fetch.mock.calls[0][1]?.headers);
    expect(headers.get("user-agent")).toBe(USER_AGENT);
  });

  it("retries 429 and 5xx, honoring Retry-After", async () => {
    const responses = [
      new Response("", { status: 429, headers: { "retry-after": "2" } }),
      new Response("", { status: 503 }),
      json({ ok: true }),
    ];
    const fetch = fakeFetch(() => responses.shift());
    const sleep = vi.fn(async (_ms: number) => {});
    const res = await fetchWithRetry("https://shop.test/x", { fetch, sleep });
    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([2000, 1000]);
  });

  it("caps the wait between attempts at maxDelayMs", async () => {
    const responses = [new Response("", { status: 429, headers: { "retry-after": "60" } }), json({ ok: true })];
    const fetch = fakeFetch(() => responses.shift());
    const sleep = vi.fn(async (_ms: number) => {});
    await fetchWithRetry("https://shop.test/x", { fetch, sleep, maxDelayMs: 2000 });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([2000]);
  });

  it("returns the last response once retries run out", async () => {
    const fetch = fakeFetch(() => new Response("", { status: 500 }));
    const res = await fetchWithRetry("https://shop.test/x", { fetch, sleep: noSleep, retries: 2 });
    expect(res.status).toBe(500);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not retry client errors", async () => {
    const fetch = fakeFetch(() => new Response("", { status: 404 }));
    await fetchWithRetry("https://shop.test/x", { fetch, sleep: noSleep });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retries network errors, then throws HttpError", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(fetchWithRetry("https://shop.test/x", { fetch, sleep: noSleep, retries: 1 })).rejects.toThrow(
      HttpError,
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("fetchJson", () => {
  it("names bot protection when a site serves a challenge page", async () => {
    const fetch = fakeFetch(() => html("<title>Verifying your connection...</title>", 403));
    await expect(fetchJson("https://shop.test/products.json", { fetch, sleep: noSleep })).rejects.toThrow(
      /bot protection \(HTTP 403\)/,
    );
  });

  it("rejects a 200 that is not JSON", async () => {
    const fetch = fakeFetch(() => html("<html></html>"));
    await expect(fetchJson("https://shop.test/products.json", { fetch })).rejects.toThrow(/did not return JSON/);
  });
});
