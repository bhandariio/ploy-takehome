import type { ProductImage, ProductVariant } from "@/lib/catalog";

/**
 * Which store photos to send the image model. Shopify stores attach a clean
 * packshot to each variant ("featured image"); every other product image is
 * treated as a lifestyle photo (people, scenes). Verified on Loopy: 29
 * variants -> 22 packshots, images[0] is a lifestyle shot.
 */

export type ProductPhotos = { images: ProductImage[]; variants: ProductVariant[] };

export function variantPackshot(product: ProductPhotos, variant: ProductVariant | null): ProductImage | null {
  if (variant?.image_id) {
    const own = product.images.find((i) => i.id === variant.image_id);
    if (own) return own;
  }
  return null;
}

/** Images that are not any variant's packshot. */
export function lifestylePhotos(product: ProductPhotos): ProductImage[] {
  const packshotIds = new Set(product.variants.map((v) => v.image_id).filter((id): id is string => !!id));
  return product.images.filter((i) => !i.id || !packshotIds.has(i.id));
}

/**
 * The variant an ad features: the one asked for if it is in stock, otherwise
 * the first in-stock variant that has its own packshot, otherwise the first.
 */
export function pickVariant(product: ProductPhotos, preferredId?: string | null): ProductVariant | null {
  const inStock = product.variants.filter((v) => v.available);
  return (
    inStock.find((v) => v.id === preferredId) ??
    inStock.find((v) => v.image_id && product.images.some((i) => i.id === v.image_id)) ??
    inStock[0] ??
    product.variants[0] ??
    null
  );
}

/**
 * References for a scene ad: the variant's packshot (what to reproduce) and
 * one lifestyle photo (how it is held and lit). Falls back to the first image.
 */
export function sceneReferences(product: ProductPhotos, variant: ProductVariant | null): ProductImage[] {
  const packshot = variantPackshot(product, variant) ?? product.images[0] ?? null;
  const lifestyle = lifestylePhotos(product).find((i) => i.src !== packshot?.src) ?? null;
  return [packshot, lifestyle].filter((i): i is ProductImage => i !== null);
}

/** The store photo a real-photo ad is built on, if the product has one. */
export function realPhoto(product: ProductPhotos): ProductImage | null {
  return lifestylePhotos(product)[0] ?? null;
}
