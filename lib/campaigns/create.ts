import "server-only";
import { type LanguageModel, Output, generateText } from "ai";
import { storeRemoteImage } from "@/lib/adapters/storage";
import { gatewayCostUsd, gatewayGenerationId } from "@/lib/ai/cost";
import { models } from "@/lib/ai/models";
import {
  type Approach,
  type PlanProduct,
  PLAN_SYSTEM,
  buildPlanPrompt,
  matchConcepts,
  planSchema,
  planSlots,
} from "@/lib/campaigns/plan";
import type { ProductImage, ProductVariant } from "@/lib/catalog";
import { pickButtonColor, pickHeadlineFont } from "@/lib/creative/brand-style";
import { TEMPLATE_ID, TEMPLATE_VERSION } from "@/lib/creative/compose";
import { AD_HEIGHT, AD_WIDTH } from "@/lib/creative/frame";
import { extendPrompt, scenePrompt } from "@/lib/creative/prompts";
import { pickVariant, realPhoto, sceneReferences } from "@/lib/creative/references";
import type { FetchLike } from "@/lib/http";
import { runJob } from "@/lib/jobs";
import type { KitColor, KitFont } from "@/lib/kit/model";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

export type CreateCampaignInput = {
  brandId: string;
  chatId?: string | null;
  name: string;
  angle: string;
  brief: string;
  productIds: string[];
};

export type CreatedAd = {
  adId: string;
  versionId: string;
  productTitle: string;
  approach: Approach;
  headline: string;
  cta: string;
};

export type CreateCampaignResult = { campaignId: string; name: string; ads: CreatedAd[] };

type Deps = {
  db?: Db;
  /** Downloads store photos (tests pass a fake). */
  fetch?: FetchLike;
  /** Overrides models.copy (tests pass a mock). */
  model?: LanguageModel;
  /** Starts the renders once the campaign is saved; the chat tool schedules them with after(). */
  startRenders: (versionIds: string[]) => void;
};

async function activeRules(db: Db, brandId: string) {
  const { data, error } = await db.from("brand_memory").select("id, rule").eq("brand_id", brandId).eq("active", true);
  if (error) throw error;
  return data;
}

/**
 * Creates a campaign and its 3 ads: plans concepts and copy (copy model),
 * copies the reference photos into Storage, and saves each ad with a queued
 * first version whose snapshot (prompt, references, copy, kit) is final.
 * Rendering then happens in the background (startRenders).
 */
export async function createCampaign(input: CreateCampaignInput, { db = supabaseAdmin(), fetch, model, startRenders }: Deps) {
  const { data: brand, error: brandError } = await db
    .from("brands")
    .select("id, name, domain, current_kit_id")
    .eq("id", input.brandId)
    .single();
  if (brandError) throw brandError;
  if (!brand.current_kit_id) throw new Error("The brand has no brand kit yet. Research the store first.");

  const [{ data: kit, error: kitError }, { data: rows, error: productError }] = await Promise.all([
    db.from("brand_kits").select("*").eq("id", brand.current_kit_id).single(),
    db
      .from("products")
      .select("id, title, product_type, description, price_min_cents, currency, images, variants")
      .eq("brand_id", input.brandId)
      .is("archived_at", null)
      .in("id", input.productIds),
  ]);
  if (kitError) throw kitError;
  if (productError) throw productError;
  const products: PlanProduct[] = input.productIds
    .map((id) => rows.find((r) => r.id === id))
    .filter((r) => r !== undefined)
    .map((r) => ({
      id: r.id,
      title: r.title,
      productType: r.product_type,
      description: r.description,
      priceMinCents: r.price_min_cents,
      currency: r.currency,
      images: r.images as ProductImage[],
      variants: r.variants as ProductVariant[],
    }));
  if (products.length !== input.productIds.length) throw new Error("Some products were not found in this store's catalog.");

  const { data: campaign, error: campaignError } = await db
    .from("campaigns")
    .insert({
      brand_id: input.brandId,
      chat_id: input.chatId ?? null,
      name: input.name,
      angle: input.angle,
      brief: input.brief,
      status: "planning",
    })
    .select("id, name")
    .single();
  if (campaignError) throw campaignError;

  try {
    const { error: linkError } = await db
      .from("campaign_products")
      .insert(products.map((p, position) => ({ campaign_id: campaign.id, product_id: p.id, position })));
    if (linkError) throw linkError;

    const rules = await activeRules(db, input.brandId);
    const slots = planSlots(products);
    const copyModel = model ?? models.copy;
    const brandName = brand.name ?? brand.domain;

    const concepts = await runJob(
      {
        brandId: input.brandId,
        campaignId: campaign.id,
        kind: "ad_copy",
        model: typeof copyModel === "string" ? copyModel : copyModel.modelId,
        input: { angle: input.angle, brief: input.brief, slots } as Json,
      },
      async () => {
        const result = await generateText({
          model: copyModel,
          system: PLAN_SYSTEM,
          prompt: buildPlanPrompt({
            brandName,
            kit: {
              voice: kit.voice ?? "",
              valueProp: kit.value_prop ?? "",
              audience: kit.audience ?? "",
              toneTags: kit.tone_tags,
            },
            angle: input.angle,
            brief: input.brief,
            products,
            slots,
            rules: rules.map((r) => r.rule),
          }),
          output: Output.object({ schema: planSchema }),
        });
        return {
          result: matchConcepts(slots, result.output.ads),
          output: { ads: result.output.ads, generation_id: gatewayGenerationId(result.providerMetadata as never) } as Json,
          costUsd: gatewayCostUsd(result.providerMetadata as never),
          model: result.response.modelId,
        };
      },
      { db },
    );

    const colors = kit.colors as KitColor[];
    const fonts = kit.fonts as KitFont[];
    const layout = { buttonColor: pickButtonColor(colors), fontFamily: pickHeadlineFont(fonts) };
    const brandCues = [kit.tone_tags.slice(0, 4).join(", "), kit.audience].filter(Boolean).join("; for ");

    const ads: CreatedAd[] = [];
    for (const [position, slot] of slots.entries()) {
      const concept = concepts[position];
      const product = products.find((p) => p.id === slot.productId)!;
      const variant = pickVariant(product, concept.variantId);

      const refs = slot.approach === "scene" ? sceneReferences(product, variant) : [realPhoto(product)!];
      const refAssets = await Promise.all(
        refs.map((img) =>
          storeRemoteImage({ brandId: input.brandId, productId: product.id, kind: "product_image", sourceUrl: img.src }, { db, fetch }),
        ),
      );

      const prompt =
        slot.approach === "scene"
          ? scenePrompt({
              brandName,
              productTitle: product.title,
              variantTitle: variant?.title ?? null,
              productType: product.productType,
              scene: concept.scene,
              brandCues,
              rules: rules.map((r) => r.rule),
              hasLifestyleReference: refAssets.length > 1,
            })
          : extendPrompt(rules.map((r) => r.rule));

      const { data: ad, error: adError } = await db
        .from("ads")
        .insert({
          campaign_id: campaign.id,
          product_id: product.id,
          variant_external_id: variant?.id ?? null,
          position,
          concept: { hook: concept.hook, scene: concept.scene, approach: slot.approach },
          status: "draft",
        })
        .select("id")
        .single();
      if (adError) throw adError;

      const variantImage = variant?.image_id ? product.images.find((i) => i.id === variant.image_id) : undefined;
      const { data: version, error: versionError } = await db.rpc("create_ad_version", {
        p_ad_id: ad.id,
        p_version: {
          origin: "generate",
          kit_id: kit.id,
          variant: variant
            ? {
                id: variant.id,
                title: variant.title,
                price_cents: variant.price_cents,
                compare_at_cents: variant.compare_at_cents,
                image_url: variantImage?.src ?? null,
              }
            : null,
          format: "9:16",
          width: AD_WIDTH,
          height: AD_HEIGHT,
          template_id: TEMPLATE_ID,
          template_version: TEMPLATE_VERSION,
          copy: {
            headline: concept.headline,
            cta: concept.cta,
            price_cents: variant?.price_cents ?? product.priceMinCents,
            compare_at_cents: variant?.compare_at_cents ?? null,
            currency: product.currency,
          },
          layout: { approach: slot.approach, ...layout },
          model: slot.approach === "scene" ? models.image : models.imageExtend,
          prompt,
          input_asset_ids: refAssets.map((a) => a.id),
          memory_ids: rules.map((r) => r.id),
          status: "queued",
        } as Json,
      });
      if (versionError) throw versionError;

      ads.push({
        adId: ad.id,
        versionId: version.id,
        productTitle: product.title,
        approach: slot.approach,
        headline: concept.headline,
        cta: concept.cta,
      });
    }

    const { error: statusError } = await db.from("campaigns").update({ status: "generating" }).eq("id", campaign.id);
    if (statusError) throw statusError;
    startRenders(ads.map((a) => a.versionId));
    return { campaignId: campaign.id, name: campaign.name, ads } satisfies CreateCampaignResult;
  } catch (error) {
    await db.from("campaigns").update({ status: "failed" }).eq("id", campaign.id);
    throw error;
  }
}
