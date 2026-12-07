import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearFontCache, loadAdFont } from "@/lib/creative/fonts";

const ttf = new Uint8Array([0, 1, 0, 0]).buffer;
const css = (file: string) =>
  new Response(`@font-face { src: url(https://fonts.gstatic.com/${file}.ttf) format('truetype'); }`, { status: 200 });

beforeEach(() => clearFontCache());

describe("loadAdFont", () => {
  it("retries a family after a transient failure instead of pinning the fallback", async () => {
    let down = true;
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("family=Exo+2")) return down ? new Response("", { status: 503 }) : css("exo2");
      if (url.includes("family=Inter")) return css("inter");
      return new Response(ttf);
    });

    expect((await loadAdFont("Exo2", 700, fetchImpl)).family).toBe("Inter");
    down = false;
    expect((await loadAdFont("Exo2", 700, fetchImpl)).family).toBe("Exo 2");
  });

  it("remembers that Google does not serve a family (HTTP 400)", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("family=Geograph")) return new Response("", { status: 400 });
      if (url.includes("family=Inter")) return css("inter");
      return new Response(ttf);
    });

    expect((await loadAdFont("Geograph", 700, fetchImpl)).family).toBe("Inter");
    const calls = fetchImpl.mock.calls.length;
    expect((await loadAdFont("Geograph", 700, fetchImpl)).family).toBe("Inter");
    expect(fetchImpl.mock.calls.length).toBe(calls); // answered from cache
  });
});
