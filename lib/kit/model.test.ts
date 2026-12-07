import { describe, expect, it } from "vitest";
import {
  type KitValues,
  diffKit,
  googleFontName,
  groupColors,
  kitValuesSchema,
  markUserFields,
  normalizeHex,
  readableOn,
  roleLabel,
} from "@/lib/kit/model";

const base: KitValues = {
  logo_asset_id: "6f1c2a52-6a2b-4d7e-9d0f-0d6c6f7c2b11",
  colors: [
    { role: "primary", hex: "#8FE8B3" },
    { role: "accent", hex: "#8FE8B3" },
    { role: "background", hex: "#FFFFFF" },
  ],
  fonts: [{ family: "Exo2", role: "heading" }],
  voice: "Chatty and upbeat.",
  value_prop: "A grip case that stops drops.",
  audience: "Style-conscious iPhone owners.",
  tone_tags: ["playful", "cheerful"],
};

describe("normalizeHex", () => {
  it("accepts common spellings and uppercases", () => {
    expect(normalizeHex("#8fe8b3")).toBe("#8FE8B3");
    expect(normalizeHex("8FE8B3")).toBe("#8FE8B3");
    expect(normalizeHex(" #abc ")).toBe("#AABBCC");
    expect(normalizeHex("#8FE8B3CC")).toBe("#8FE8B3");
  });
  it("rejects anything that is not a hex color", () => {
    expect(normalizeHex("green")).toBeNull();
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("")).toBeNull();
  });
});

describe("kitValuesSchema", () => {
  it("normalizes colors and tone tags", () => {
    const parsed = kitValuesSchema.parse({
      ...base,
      colors: [{ role: "primary", hex: "8fe8b3" }],
      tone_tags: ["Playful", "playful ", "Cute"],
    });
    expect(parsed.colors).toEqual([{ role: "primary", hex: "#8FE8B3" }]);
    expect(parsed.tone_tags).toEqual(["playful", "cute"]);
  });
  it("rejects invalid colors, empty text and no colors", () => {
    expect(kitValuesSchema.safeParse({ ...base, colors: [{ role: "primary", hex: "mint" }] }).success).toBe(false);
    expect(kitValuesSchema.safeParse({ ...base, voice: "   " }).success).toBe(false);
    expect(kitValuesSchema.safeParse({ ...base, colors: [] }).success).toBe(false);
  });
});

describe("diffKit", () => {
  it("reports nothing for an unchanged kit", () => {
    expect(diffKit(base, structuredClone(base))).toEqual([]);
  });
  it("ignores key order, which Postgres jsonb does not keep", () => {
    const fromDb = {
      ...base,
      colors: base.colors.map(({ role, hex }) => ({ hex, role })),
      fonts: base.fonts.map(({ family, role }) => ({ role, family })),
    };
    expect(diffKit(fromDb, base)).toEqual([]);
  });
  it("ignores whitespace-only edits to text fields", () => {
    expect(diffKit(base, { ...base, voice: "Chatty and upbeat.  " })).toEqual([]);
  });
  it("summarizes each changed field once", () => {
    const changes = diffKit(base, {
      ...base,
      logo_asset_id: "0b7c6a1e-1111-4d7e-9d0f-0d6c6f7c2b11",
      colors: base.colors.map((c) => (c.hex === "#8FE8B3" ? { ...c, hex: "#111111" } : c)),
      audience: "Busy parents who drop their phones.",
      tone_tags: ["playful"],
    });
    expect(changes.map((c) => c.field)).toEqual(["logo", "colors", "audience", "tone_tags"]);
    expect(changes[0].summary).toBe("Replaced the logo");
    expect(changes[2].summary).toBe('Audience changed to "Busy parents who drop their phones."');
  });
});

describe("markUserFields", () => {
  it("marks changed fields as the user's and keeps the rest", () => {
    const meta = {
      voice: { source: "inferred" as const, evidence: "Emoji-heavy headings.", confidence: null },
      colors: { source: "scraped" as const, evidence: "CSS", confidence: 0.9 },
    };
    const next = markUserFields(meta, [{ field: "voice", summary: "" }]);
    expect(next.voice?.source).toBe("user");
    expect(next.colors).toEqual(meta.colors);
  });
});

describe("display helpers", () => {
  it("groups colors that share a hex", () => {
    expect(groupColors(base.colors)).toEqual([
      { hex: "#8FE8B3", roles: ["primary", "accent"] },
      { hex: "#FFFFFF", roles: ["background"] },
    ]);
  });
  it("maps CSS family names to Google Fonts names", () => {
    expect(googleFontName("Exo2")).toBe("Exo 2");
    expect(googleFontName("Roboto")).toBe("Roboto");
  });
  it("labels camelCase roles", () => {
    expect(roleLabel("textPrimary")).toBe("Text primary");
  });
  it("picks readable text for a background", () => {
    expect(readableOn("#8FE8B3")).toBe("#000000");
    expect(readableOn("#1A1A1A")).toBe("#FFFFFF");
  });
});
