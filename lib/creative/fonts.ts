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

/**
 * Definitive answers only: a font, or "Google does not serve this family"
 * (HTTP 4xx). Network errors and 5xx are not cached, so one bad moment does
 * not pin a brand to the fallback font for the life of the server.
 */
const cache = new Map<string, Promise<ArrayBuffer | null>>();

class TransientFontError extends Error {}

type FontFetch = (url: string, init?: RequestInit) => Promise<Response>;

async function fetchTtf(family: string, weight: number | null, fetchImpl: FontFetch): Promise<ArrayBuffer | null> {
  const query = `${encodeURIComponent(family).replace(/%20/g, "+")}${weight ? `:wght@${weight}` : ""}`;
  const css = await fetchImpl(`https://fonts.googleapis.com/css2?family=${query}`, { signal: AbortSignal.timeout(8000) });
  if (css.status >= 500) throw new TransientFontError(`Google Fonts CSS HTTP ${css.status}`);
  if (!css.ok) return null;
  const url = /src: url\((https:[^)]+)\) format\('(?:truetype|opentype)'\)/.exec(await css.text())?.[1];
  if (!url) return null;
  const font = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
  if (!font.ok) throw new TransientFontError(`font file HTTP ${font.status}`);
  return font.arrayBuffer();
}

function loadOnce(family: string, weight: number | null, fetchImpl: FontFetch): Promise<ArrayBuffer | null> {
  const key = `${family}@${weight ?? "default"}`;
  let p = cache.get(key);
  if (!p) {
    p = fetchTtf(family, weight, fetchImpl).catch((e: unknown) => {
      cache.delete(key); // network error, timeout or 5xx: try again next time
      console.warn(`[fonts] ${key} unavailable for now:`, e);
      return null;
    });
    cache.set(key, p);
  }
  return p;
}

/** For tests. */
export function clearFontCache() {
  cache.clear();
}

/** The brand's font at the requested weight if Google has it, else Inter. */
export async function loadAdFont(
  family: string | null | undefined,
  weight: 400 | 700,
  fetchImpl: FontFetch = fetch,
): Promise<LoadedFont> {
  if (family) {
    const name = googleFontName(family);
    const exact = await loadOnce(name, weight, fetchImpl);
    if (exact) return { family: name, data: exact, weight };
    const any = await loadOnce(name, null, fetchImpl); // family exists but not at this weight
    if (any) return { family: name, data: any, weight };
  }
  const fallback = await loadOnce(FALLBACK_FAMILY, weight, fetchImpl);
  if (!fallback) throw new Error("Could not load any font for ad text");
  return { family: FALLBACK_FAMILY, data: fallback, weight };
}
