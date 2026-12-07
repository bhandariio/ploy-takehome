import type { KitColor, KitFont } from "@/lib/kit/model";
import { normalizeHex } from "@/lib/kit/model";

const NEUTRALS = new Set(["#FFFFFF", "#000000"]);

/**
 * The button color: the kit's primary, then accent, then the first color that
 * is not plain white or black (sites often list those as background/text).
 */
export function pickButtonColor(colors: KitColor[]): string {
  const valid = colors.map((c) => ({ ...c, hex: normalizeHex(c.hex) })).filter((c): c is KitColor => !!c.hex);
  const byRole = (role: string) => valid.find((c) => c.role.toLowerCase() === role);
  return (byRole("primary") ?? byRole("accent") ?? valid.find((c) => !NEUTRALS.has(c.hex)) ?? valid[0])?.hex ?? "#111111";
}

/** The headline font: the kit's heading font, else its first font. */
export function pickHeadlineFont(fonts: KitFont[]): string | null {
  return (fonts.find((f) => f.role?.toLowerCase() === "heading") ?? fonts[0])?.family ?? null;
}
