import { z } from "zod";

/**
 * The brand kit as the user edits it: shared by the kit editor (browser) and
 * confirmKit (server). Pure, no I/O.
 */

export type KitColor = { role: string; hex: string };
export type KitFont = { family: string; role: string | null };

export type FieldSource = "scraped" | "inferred" | "user";
export type FieldMeta = { source: FieldSource; evidence: string | null; confidence: number | null };

/** Editable fields, in the order the editor shows them. */
export const KIT_FIELDS = ["logo", "colors", "fonts", "voice", "value_prop", "audience", "tone_tags"] as const;
export type KitField = (typeof KIT_FIELDS)[number];
export type KitFieldMeta = Partial<Record<KitField, FieldMeta>>;

export const KIT_FIELD_LABELS: Record<KitField, string> = {
  logo: "Logo",
  colors: "Colors",
  fonts: "Fonts",
  voice: "Voice",
  value_prop: "Value proposition",
  audience: "Audience",
  tone_tags: "Tone",
};

export type KitValues = {
  logo_asset_id: string | null;
  colors: KitColor[];
  fonts: KitFont[];
  voice: string;
  value_prop: string;
  audience: string;
  tone_tags: string[];
};

export type KitChange = { field: KitField; summary: string };

const HEX = /^#[0-9A-F]{6}$/;

/** "#8fe8b3" / "8FE8B3" / "#abc" -> "#8FE8B3"; null if not a color. */
export function normalizeHex(input: string): string | null {
  let s = input.trim().replace(/^#/, "").toUpperCase();
  if (/^[0-9A-F]{3}$/.test(s)) s = s.replace(/./g, (c) => c + c);
  if (/^[0-9A-F]{8}$/.test(s)) s = s.slice(0, 6); // drop alpha
  return HEX.test(`#${s}`) ? `#${s}` : null;
}

const text = (max: number) => z.string().trim().min(1, "Required").max(max);

/** What the browser may send to confirmKit. Values are normalized on parse. */
export const kitValuesSchema = z.object({
  logo_asset_id: z.uuid().nullable(),
  colors: z
    .array(
      z.object({
        role: z.string().trim().min(1).max(40),
        hex: z.string().transform((v, ctx) => {
          const hex = normalizeHex(v);
          if (!hex) ctx.addIssue({ code: "custom", message: `"${v}" is not a hex color` });
          return hex ?? v;
        }),
      }),
    )
    .min(1, "Add at least one color")
    .max(12),
  fonts: z
    .array(z.object({ family: z.string().trim().min(1).max(80), role: z.string().trim().max(40).nullable() }))
    .max(6),
  voice: text(600),
  value_prop: text(400),
  audience: text(400),
  tone_tags: z
    .array(z.string().trim().toLowerCase().min(1).max(30))
    .max(8)
    .transform((tags) => [...new Set(tags)]),
});

// Compared field by field, never as JSON text: Postgres jsonb does not keep
// key order, so {role, hex} comes back as {hex, role}.
const sameColors = (a: KitColor[], b: KitColor[]) =>
  a.length === b.length && a.every((c, i) => c.role === b[i].role && c.hex === b[i].hex);
const sameFonts = (a: KitFont[], b: KitFont[]) =>
  a.length === b.length && a.every((f, i) => f.family === b[i].family && (f.role ?? null) === (b[i].role ?? null));
const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i]);

function quote(s: string, max = 80): string {
  const t = s.length > max ? `${s.slice(0, max - 1)}…` : s;
  return `"${t}"`;
}

/** Field-level changes from `base` to `next`, as short human-readable summaries. */
export function diffKit(base: KitValues, next: KitValues): KitChange[] {
  const changes: KitChange[] = [];
  if (base.logo_asset_id !== next.logo_asset_id) {
    changes.push({ field: "logo", summary: next.logo_asset_id ? "Replaced the logo" : "Removed the logo" });
  }
  if (!sameColors(base.colors, next.colors)) {
    changes.push({ field: "colors", summary: `Colors set to ${next.colors.map((c) => `${c.role} ${c.hex}`).join(", ")}` });
  }
  if (!sameFonts(base.fonts, next.fonts)) {
    changes.push({
      field: "fonts",
      summary: `Fonts set to ${next.fonts.map((f) => (f.role ? `${f.family} (${f.role})` : f.family)).join(", ") || "none"}`,
    });
  }
  for (const field of ["voice", "value_prop", "audience"] as const) {
    if (base[field].trim() !== next[field].trim()) {
      changes.push({ field, summary: `${KIT_FIELD_LABELS[field]} changed to ${quote(next[field].trim())}` });
    }
  }
  if (!sameTags(base.tone_tags, next.tone_tags)) {
    changes.push({ field: "tone_tags", summary: `Tone set to ${next.tone_tags.join(", ")}` });
  }
  return changes;
}

/** Marks every changed field as the user's, keeping provenance for the rest. */
export function markUserFields(meta: KitFieldMeta, changes: KitChange[]): KitFieldMeta {
  const next: KitFieldMeta = { ...meta };
  for (const { field } of changes) next[field] = { source: "user", evidence: "Edited in the brand kit", confidence: null };
  return next;
}

/**
 * One swatch per distinct color, with every role it plays. Sites often reuse
 * one color for primary, accent and link; the editor shows it once.
 */
export function groupColors(colors: KitColor[]): { hex: string; roles: string[] }[] {
  const byHex = new Map<string, string[]>();
  for (const c of colors) byHex.set(c.hex, [...(byHex.get(c.hex) ?? []), c.role]);
  return [...byHex].map(([hex, roles]) => ({ hex, roles }));
}

/** Firecrawl reports CSS family names ("Exo2"); Google Fonts names them "Exo 2". */
export function googleFontName(family: string): string {
  return family.replace(/([a-z])(\d)/g, "$1 $2").trim();
}

/** "textPrimary" -> "Text primary" */
export function roleLabel(role: string): string {
  const words = role.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Black or white text, whichever reads better on `hex` (WCAG relative luminance). */
export function readableOn(hex: string): "#000000" | "#FFFFFF" {
  const n = normalizeHex(hex);
  if (!n) return "#000000";
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.179 ? "#000000" : "#FFFFFF";
}
