import { describe, expect, it, vi } from "vitest";
import { scrapeSiteBrand, toSiteBrand } from "@/lib/adapters/firecrawl";
import { loopyHomepage } from "@/test/fixtures/loopy";

describe("toSiteBrand (Loopy homepage scrape)", () => {
  const brand = toSiteBrand(loopyHomepage(), "https://www.loopycases.com");

  it("extracts identity and logo", () => {
    expect(brand).toMatchObject({
      url: "https://www.loopycases.com/",
      name: "Loopy®Cases",
      title: "LoopyCases® | The Original Finger Grip Case to StoptheDrop®",
      description: expect.stringContaining("Trusted since 2012"),
      logo_url: expect.stringMatching(/^https:\/\/www\.loopycases\.com\/cdn\/shop\/files\/.*logo.*\.png/),
      favicon_url: expect.stringContaining("favicon"),
      color_scheme: "light",
      personality: { tone: "playful", energy: "medium", target_audience: "shoppers" },
    });
    expect(brand.confidence).toBeCloseTo(0.965);
  });

  it("returns colors by role as uppercase hex", () => {
    expect(brand.colors).toEqual(
      expect.arrayContaining([
        { role: "primary", hex: "#8FE8B3" },
        { role: "background", hex: "#FFFFFF" },
        { role: "textPrimary", hex: "#000000" },
      ]),
    );
  });

  it("returns fonts with roles", () => {
    expect(brand.fonts).toEqual([
      { family: "Roboto", role: "body" },
      { family: "Exo2", role: "heading" },
    ]);
  });

  it("keeps homepage text for research", () => {
    expect(brand.homepage_markdown.length).toBeGreaterThan(1000);
  });
});

describe("toSiteBrand fallbacks", () => {
  it("resolves relative logos, drops invalid colors, falls back to typography and metadata", () => {
    const brand = toSiteBrand(
      {
        markdown: "x".repeat(50_000),
        metadata: { url: "https://shop.test/home", title: "Shop", ogImage: "/og.png" } as never,
        branding: {
          logo: "/logo.svg",
          colors: { primary: "#abc", accent: "rgb(1,2,3)", bogus: "#12345" },
          typography: { fontFamilies: { heading: '"Playfair Display", serif', primary: "Inter" } },
          personality: "not an object",
        } as never,
      },
      "https://shop.test",
    );
    expect(brand).toMatchObject({
      url: "https://shop.test/home",
      title: "Shop",
      name: null,
      logo_url: "https://shop.test/logo.svg",
      og_image_url: "https://shop.test/og.png",
      colors: [{ role: "primary", hex: "#ABC" }],
      fonts: [
        { family: "Playfair Display", role: "heading" },
        { family: "Inter", role: "primary" },
      ],
      personality: null,
    });
    expect(brand.homepage_markdown).toHaveLength(40_000);
  });

  it("survives a scrape with no branding at all", () => {
    const brand = toSiteBrand({}, "https://shop.test");
    expect(brand).toMatchObject({ url: "https://shop.test", colors: [], fonts: [], logo_url: null });
  });
});

describe("scrapeSiteBrand", () => {
  it("requests branding + full-page markdown and reports credits", async () => {
    const client = { scrape: vi.fn(async () => loopyHomepage()) };
    const { brand, creditsUsed } = await scrapeSiteBrand("https://www.loopycases.com", { client });
    expect(client.scrape).toHaveBeenCalledWith(
      "https://www.loopycases.com",
      expect.objectContaining({ formats: ["branding", "markdown"], onlyMainContent: false }),
    );
    expect(creditsUsed).toBe(1);
    expect(brand.name).toBe("Loopy®Cases");
  });
});
