"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { publicAssetUrl } from "@/lib/adapters/storage";
import { detectShopifyStore, storeOrigin } from "@/lib/adapters/shopify";
import { type ProductCardView, productCards } from "@/lib/campaigns/products";
import { startRendersAfterResponse } from "@/lib/campaigns/render";
import { AdReviewError, type ReviseResult, approveAdVersion, reviseAd } from "@/lib/campaigns/revise";
import { type LogoTone } from "@/lib/creative/logo-tone";
import { BRAND_LIST_TAG, type BrandPage, listBrands, storedLogoTone } from "@/lib/brands/view";
import { errorMessage } from "@/lib/errors";
import { addRule, deleteRule, updateRule } from "@/lib/memory/rules";
import { getOrCreateBrandChat } from "@/lib/chat/store";
import { HttpError } from "@/lib/http";
import { KitConflictError, confirmKit, uploadLogo } from "@/lib/kit/confirm";
import { type KitChange, kitValuesSchema } from "@/lib/kit/model";
import { createBrand, findBrandByStore, findBrandByUrl, recordBrandOpened } from "@/lib/research";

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
    // A store we already know opens without contacting it, even while the store is slow or rate-limiting us.
    const known = await findBrandByUrl(url);
    if (known) {
      brandId = known.id;
    } else {
      // Someone is waiting on this: one quick retry, not the background jobs' long backoff.
      const store = await detectShopifyStore(url, { retries: 1, maxDelayMs: 2_000 });
      if (!store) {
        return { error: "That doesn't look like a Shopify store. Only Shopify stores are supported for now.", url };
      }
      const existing = await findBrandByStore(store); // typed under another hostname
      if (existing) {
        brandId = existing.id;
      } else {
        brandId = (await createBrand(url, { store })).brand.id;
        updateTag(BRAND_LIST_TAG);
      }
    }
    await getOrCreateBrandChat(brandId);
  } catch (error) {
    console.error("[startBrand]", error);
    if (error instanceof HttpError) {
      // A 429 page is bot protection; a 429 from the JSON API is a rate limit that passes.
      const blocked = error.status === 403 || (error.status === 429 && error.message.includes("bot protection"));
      return {
        error: blocked
          ? "That store blocks automated visitors, so Ploy can't read it. Try another store."
          : error.status === 429
            ? "That store asked us to slow down. Try again in a minute."
            : "We couldn't reach that store. Check the address and try again.",
        url,
      };
    }
    return { error: "Something went wrong on our side. Try again in a moment.", url };
  }
  redirect(`/brands/${brandId}`);
}

/**
 * Called when a brand page opens. Expiring the tag (not stale-while-revalidate)
 * also drops the home page the browser kept, so going back shows the new order.
 */
export async function markBrandOpened(brandId: string): Promise<void> {
  if (!z.uuid().safeParse(brandId).success) return;
  try {
    await recordBrandOpened(brandId);
    updateTag(BRAND_LIST_TAG);
  } catch (error) {
    console.error("[markBrandOpened]", error); // ordering only: never worth an error on screen
  }
}

/** Landing page "Load more": the next page of recent brands. */
export async function loadMoreBrands(offset: number): Promise<BrandPage> {
  if (!Number.isInteger(offset) || offset < 0 || offset > 10_000) return { brands: [], hasMore: false };
  return listBrands({ offset });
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
    updateTag(BRAND_LIST_TAG); // the brand is now ready and may have a new logo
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

export type UploadLogoResponse = { ok: true; assetId: string; url: string; tone: LogoTone } | { ok: false; error: string };

export async function uploadBrandLogo(formData: FormData): Promise<UploadLogoResponse> {
  const brandId = z.uuid().safeParse(formData.get("brandId"));
  const file = formData.get("file");
  if (!brandId.success || !(file instanceof File)) return { ok: false, error: "Choose an image to upload." };
  try {
    const asset = await uploadLogo({ brand: { id: brandId.data }, file });
    return { ok: true, assetId: asset.id, url: publicAssetUrl(asset.storage_path), tone: await storedLogoTone(asset.storage_path) };
  } catch (error) {
    console.error("[uploadBrandLogo]", error);
    const message = error instanceof Error ? error.message : "";
    return { ok: false, error: /5 MB|PNG|supported image/.test(message) ? message : "Couldn't upload that image." };
  }
}

export type ReviseAdResponse = { ok: true; result: ReviseResult } | { ok: false; error: string };

const reviseSchema = z.object({
  adId: z.uuid(),
  mode: z.enum(["regenerate", "edit_copy"]),
  feedback: z.string().max(1000).optional(),
  headline: z.string().max(70).optional(),
  cta: z.string().max(30).optional(),
});

/** Ads tab: a new version from feedback (regenerate) or new text (edit_copy). */
export async function reviseAdAction(input: unknown): Promise<ReviseAdResponse> {
  const parsed = reviseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Some fields are invalid." };
  try {
    const result = await reviseAd({ ...parsed.data, source: "user" }, { startRenders: startRendersAfterResponse });
    return { ok: true, result };
  } catch (error) {
    if (error instanceof AdReviewError || error instanceof z.ZodError) {
      return { ok: false, error: error instanceof z.ZodError ? (error.issues[0]?.message ?? "Invalid text.") : error.message };
    }
    console.error("[reviseAdAction]", error);
    return { ok: false, error: "Couldn't start the new version. Try again." };
  }
}

export async function approveAdAction(versionId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!z.uuid().safeParse(versionId).success) return { ok: false, error: "Invalid ad." };
  try {
    await approveAdVersion(versionId);
    return { ok: true };
  } catch (error) {
    if (error instanceof AdReviewError) return { ok: false, error: error.message };
    console.error("[approveAdAction]", error);
    return { ok: false, error: "Couldn't approve the ad. Try again." };
  }
}

export type MemoryActionResponse = { ok: true } | { ok: false; error: string };

const memorySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), brandId: z.uuid(), rule: z.string() }),
  z.object({ action: z.literal("update"), brandId: z.uuid(), ruleId: z.uuid(), rule: z.string().optional(), active: z.boolean().optional() }),
  z.object({ action: z.literal("delete"), brandId: z.uuid(), ruleId: z.uuid() }),
]);

/** Memory tab: add, edit, switch on/off and delete brand rules. */
export async function memoryAction(input: unknown): Promise<MemoryActionResponse> {
  const parsed = memorySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const m = parsed.data;
  try {
    if (m.action === "add") await addRule(m.brandId, m.rule);
    else if (m.action === "update") await updateRule(m.brandId, m.ruleId, { rule: m.rule, active: m.active });
    else await deleteRule(m.brandId, m.ruleId);
    return { ok: true };
  } catch (error) {
    const message = errorMessage(error);
    if (/empty|200 characters|not found/.test(message)) return { ok: false, error: message };
    console.error("[memoryAction]", error);
    return { ok: false, error: "Couldn't save that. Try again." };
  }
}
