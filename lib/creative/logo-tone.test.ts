import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { logoTone } from "@/lib/creative/logo-tone";

const svg = (body: string) => new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60">${body}</svg>`);

describe("logoTone", () => {
  it("reads a white wordmark on transparency as light ink", async () => {
    expect(await logoTone(svg(`<rect x="10" y="10" width="180" height="40" fill="#fff"/>`))).toBe("light");
  });

  it("reads a black wordmark as dark ink", async () => {
    expect(await logoTone(svg(`<rect x="10" y="10" width="180" height="40" fill="#111"/>`))).toBe("dark");
  });

  it("tells a logo with its own opaque background apart", async () => {
    const png = await sharp({ create: { width: 200, height: 60, channels: 4, background: "#ffffff" } }).png().toBuffer();
    expect(await logoTone(png)).toBe("opaque");
  });

  it("treats bytes it can't read as opaque, so they are shown as they are", async () => {
    expect(await logoTone(new TextEncoder().encode("not an image"))).toBe("opaque");
  });
});
