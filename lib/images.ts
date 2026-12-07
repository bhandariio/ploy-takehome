import type { ImageLoaderProps } from "next/image";

/**
 * next/image loader for store product photos. Shopify's CDN resizes on the
 * fly from a `width` query parameter, so we ask it for the size the browser
 * needs instead of proxying through the Next.js image optimizer.
 */
export function shopifyImageLoader({ src, width }: ImageLoaderProps): string {
  try {
    const url = new URL(src);
    url.searchParams.set("width", String(width));
    return url.toString();
  } catch {
    return src;
  }
}

export function formatPrice(cents: number | null, currency: string | null): string | null {
  if (cents === null) return null;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency ?? "USD",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
