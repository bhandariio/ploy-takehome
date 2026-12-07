import { type ImageModel, generateImage } from "ai";
import { IMAGE_SIZE, models } from "@/lib/ai/models";
import { gatewayCostUsd, gatewayGenerationId } from "@/lib/ai/cost";

/** Image generation through the Vercel AI Gateway. */

export type GenerateImageInput = {
  prompt: string;
  /** Real product photos to place into the scene (sent as image inputs). */
  referenceImages?: Uint8Array[];
  size?: `${number}x${number}`;
  /** Defaults to models.image; tests pass a mock. */
  model?: ImageModel;
  abortSignal?: AbortSignal;
};

export type GeneratedImage = {
  bytes: Uint8Array;
  mediaType: string;
  modelId: string;
  costUsd: number | null;
  generationId: string | null;
  usage: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  warnings: unknown[];
};

export async function generateAdImage(input: GenerateImageInput): Promise<GeneratedImage> {
  const { prompt, referenceImages = [], size = IMAGE_SIZE, model = models.image, abortSignal } = input;

  const result = await generateImage({
    model,
    prompt: referenceImages.length > 0 ? { text: prompt, images: referenceImages } : prompt,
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
