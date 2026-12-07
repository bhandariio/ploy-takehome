import "server-only";
import { googleFontName } from "@/lib/kit/model";

/**
 * Fonts for drawing ad text. Satori takes TTF/OTF/WOFF (not WOFF2); Google
 * Fonts serves TTF when the request carries no browser User-Agent. Commercial
 * brand fonts (e.g. Allbirds' "Geograph") are not on Google Fonts, so text
 * falls back to Inter, and the version records which font was actually used.
 */

export type LoadedFont = { family: string; data: ArrayBuffer; weight: 400 | 700 };

export const FALLBACK_FAMILY = "Inter";

const cache = new Map<string, Promise<ArrayBuffer | null>>();

async function fetchTtf(family: string, weight: number | null): Promise<ArrayBuffer | null> {
  const query = `${encodeURIComponent(family).replace(/%20/g, "+")}${weight ? `:wght@${weight}` : ""}`;
  const css = await fetch(`https://fonts.googleapis.com/css2?family=${query}`, { signal: AbortSignal.timeout(8000) });
  if (!css.ok) return null;
  const url = /src: url\((https:[^)]+)\) format\('(?:truetype|opentype)'\)/.exec(await css.text())?.[1];
  if (!url) return null;
  const font = await fetch(url, { signal: AbortSignal.timeout(8000) });
  return font.ok ? font.arrayBuffer() : null;
}

function loadOnce(family: string, weight: number | null): Promise<ArrayBuffer | null> {
  const key = `${family}@${weight ?? "default"}`;
  let p = cache.get(key);
  if (!p) {
    p = fetchTtf(family, weight).catch(() => null);
    cache.set(key, p);
  }
  return p;
}

/** The brand's font at the requested weight if Google has it, else Inter. */
export async function loadAdFont(family: string | null | undefined, weight: 400 | 700): Promise<LoadedFont> {
  if (family) {
    const name = googleFontName(family);
    const exact = await loadOnce(name, weight);
    if (exact) return { family: name, data: exact, weight };
    const any = await loadOnce(name, null); // family exists but not at this weight
    if (any) return { family: name, data: any, weight };
  }
  const fallback = await loadOnce(FALLBACK_FAMILY, weight);
  if (!fallback) throw new Error("Could not load any font for ad text");
  return { family: FALLBACK_FAMILY, data: fallback, weight };
}
