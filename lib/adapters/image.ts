import { type ImageModel, type LanguageModel, generateImage, generateText } from "ai";
import sharp from "sharp";
import { IMAGE_SIZE, models } from "@/lib/ai/models";
import { gatewayCostUsd, gatewayGenerationId } from "@/lib/ai/cost";

/** Image generation through the Vercel AI Gateway. */

export type GeneratedImage = {
  bytes: Uint8Array;
  mediaType: string;
  modelId: string;
  costUsd: number | null;
  generationId: string | null;
  usage: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  warnings: unknown[];
};

/**
 * Store photos arrive as JPEG, PNG, WebP, AVIF and even animated GIF (seen on
 * Loopy's packshots). Image models accept only a few formats, so every
 * reference is sent as a flattened, size-capped JPEG.
 */
export async function toReferenceJpeg(bytes: Uint8Array, maxSide = 1536): Promise<Uint8Array> {
  const out = await sharp(bytes, { pages: 1 })
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 92 })
    .toBuffer();
  return new Uint8Array(out);
}

export type GenerateImageInput = {
  prompt: string;
  /** Real product photos to place into the scene (sent as image inputs). */
  referenceImages?: Uint8Array[];
  size?: `${number}x${number}`;
  /** Defaults to models.image; tests pass a mock. */
  model?: ImageModel;
  abortSignal?: AbortSignal;
};

/** A scene with the real product in it (gpt-image-2: 1024x1536, 2:3). */
export async function generateAdImage(input: GenerateImageInput): Promise<GeneratedImage> {
  const { prompt, referenceImages = [], size = IMAGE_SIZE, model = models.image, abortSignal } = input;
  const images = await Promise.all(referenceImages.map((r) => toReferenceJpeg(r)));

  const result = await generateImage({
    model,
    prompt: images.length > 0 ? { text: prompt, images } : prompt,
    size,
    abortSignal,
    // Retries are owned by the job layer, so every paid attempt is recorded.
    maxRetries: 0,
  });

  const pm = result.providerMetadata as Parameters<typeof gatewayCostUsd>[0];
  return {
    bytes: result.image.uint8Array,
    mediaType: result.image.mediaType,
    modelId: result.responses[0]?.modelId ?? (typeof model === "string" ? model : model.modelId),
    costUsd: gatewayCostUsd(pm),
    generationId: gatewayGenerationId(pm),
    usage: {
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
      totalTokens: result.usage?.totalTokens,
    },
    warnings: result.warnings,
  };
}

export type ExtendPhotoInput = {
  photo: Uint8Array;
  prompt: string;
  /** Defaults to models.imageExtend; tests pass a mock. */
  model?: LanguageModel;
  abortSignal?: AbortSignal;
};

/**
 * Extends a real photo to a native 9:16 frame (Gemini image models return
 * images as files from generateText; aspect ratio is a provider option).
 */
export async function extendPhoto(input: ExtendPhotoInput): Promise<GeneratedImage> {
  const { prompt, model = models.imageExtend, abortSignal } = input;
  const photo = await toReferenceJpeg(input.photo, 2048);

  const result = await generateText({
    model,
    abortSignal,
    maxRetries: 0,
    providerOptions: { google: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "9:16", imageSize: "2K" } } },
    messages: [
      {
        role: "user",
        content: [
          { type: "file", mediaType: "image/jpeg", data: photo },
          { type: "text", text: prompt },
        ],
      },
    ],
  });

  const file = result.files.find((f) => f.mediaType.startsWith("image/"));
  if (!file) throw new Error(`${typeof model === "string" ? model : model.modelId} returned no image`);
  const pm = result.providerMetadata as Parameters<typeof gatewayCostUsd>[0];
  return {
    bytes: file.uint8Array,
    mediaType: file.mediaType,
    modelId: result.response.modelId,
    costUsd: gatewayCostUsd(pm),
    generationId: gatewayGenerationId(pm),
    usage: {
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      totalTokens: result.usage.totalTokens,
    },
    warnings: result.warnings ?? [],
  };
}
