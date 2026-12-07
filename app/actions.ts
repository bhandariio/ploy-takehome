"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { publicAssetUrl } from "@/lib/adapters/storage";
import { detectShopifyStore, storeOrigin } from "@/lib/adapters/shopify";
import { type ProductCardView, productCards } from "@/lib/campaigns/products";
import { startRendersAfterResponse } from "@/lib/campaigns/render";
import { getOrCreateBrandChat } from "@/lib/chat/store";
import { HttpError } from "@/lib/http";
import { KitConflictError, confirmKit, uploadLogo } from "@/lib/kit/confirm";
import { type KitChange, kitValuesSchema } from "@/lib/kit/model";
import { createBrand, findBrandByStore } from "@/lib/research";

export type StartBrandState = { error: string | null; url: string };

/** Landing form: a store URL opens its brand, creating it (and its chat) the first time. */
export async function startBrand(_prev: StartBrandState, formData: FormData): Promise<StartBrandState> {
  const url = String(formData.get("url") ?? "").trim();
  if (!url) return { error: "Paste your store's URL.", url };
  try {
    storeOrigin(url);
  } catch {
    return { error: "That doesn't look like a web address.", url };
  }

  let brandId: string;
  try {
    const store = await detectShopifyStore(url);
    if (!store) {
      return { error: "That doesn't look like a Shopify store. Only Shopify stores are supported for now.", url };
    }
    const existing = await findBrandByStore(store);
    brandId = existing ? existing.id : (await createBrand(url, { store })).brand.id;
    await getOrCreateBrandChat(brandId);
  } catch (error) {
    console.error("[startBrand]", error);
    if (error instanceof HttpError) {
      return { error: "We couldn't reach that store. Check the address and try again.", url };
    }
    return { error: "Something went wrong on our side. Try again in a moment.", url };
  }
  redirect(`/brands/${brandId}`);
}

export type ConfirmKitResponse =
  | { ok: true; kitId: string; kitVersion: number; changes: KitChange[] }
  | { ok: false; error: string; conflict?: boolean };

const confirmSchema = z.object({ brandId: z.uuid(), baseKitId: z.uuid(), values: kitValuesSchema });

export async function confirmBrandKit(input: unknown): Promise<ConfirmKitResponse> {
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Some fields are invalid." };
  try {
    const { kit, changes } = await confirmKit(parsed.data);
    return { ok: true, kitId: kit.id, kitVersion: kit.version, changes };
  } catch (error) {
    if (error instanceof KitConflictError) return { ok: false, error: error.message, conflict: true };
    console.error("[confirmBrandKit]", error);
    return { ok: false, error: "Couldn't save the brand kit. Try again." };
  }
}

/** Product cards for the angle picker (ids come from the agent's pickAngle call). */
export async function getProductCards(brandId: string, productIds: string[]): Promise<ProductCardView[]> {
  const parsed = z.object({ brandId: z.uuid(), productIds: z.array(z.uuid()).max(12) }).safeParse({ brandId, productIds });
  if (!parsed.success) return [];
  return productCards(parsed.data.brandId, parsed.data.productIds);
}

/** Re-runs a failed (or timed-out) render in the background. */
export async function retryAdVersion(versionId: string): Promise<{ ok: boolean }> {
  if (!z.uuid().safeParse(versionId).success) return { ok: false };
  startRendersAfterResponse([versionId]);
  return { ok: true };
}

export type UploadLogoResponse = { ok: true; assetId: string; url: string } | { ok: false; error: string };

export async function uploadBrandLogo(formData: FormData): Promise<UploadLogoResponse> {
  const brandId = z.uuid().safeParse(formData.get("brandId"));
  const file = formData.get("file");
  if (!brandId.success || !(file instanceof File)) return { ok: false, error: "Choose an image to upload." };
  try {
    const asset = await uploadLogo({ brand: { id: brandId.data }, file });
    return { ok: true, assetId: asset.id, url: publicAssetUrl(asset.storage_path) };
  } catch (error) {
    console.error("[uploadBrandLogo]", error);
    const message = error instanceof Error ? error.message : "";
    return { ok: false, error: /5 MB|PNG|supported image/.test(message) ? message : "Couldn't upload that image." };
  }
}
