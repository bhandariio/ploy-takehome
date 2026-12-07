import sharp from "sharp";

/** Every ad is a 1080x1920 (9:16) portrait, the size Reels, Stories and TikTok use. */
export const AD_WIDTH = 1080;
export const AD_HEIGHT = 1920;

/**
 * Fits any generated image to the ad frame: centre-crop to 9:16, then resize.
 * gpt-image-2 returns 1024x1536 (2:3): the crop keeps the full height and
 * trims ~8% from each side, where scene prompts keep nothing important.
 */
export async function toPortrait(bytes: Uint8Array): Promise<Uint8Array> {
  const out = await sharp(bytes)
    .rotate()
    .resize(AD_WIDTH, AD_HEIGHT, { fit: "cover", position: "centre", kernel: "lanczos3" })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
  return new Uint8Array(out);
}
