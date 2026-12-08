import sharp from "sharp";

/**
 * How a logo is drawn, so it gets a backdrop it shows on:
 * - "light": light ink on transparency (a white wordmark for dark headers);
 * - "dark": dark ink on transparency, the usual case;
 * - "opaque": the logo carries its own background (and anything unreadable).
 */
export type LogoTone = "light" | "dark" | "opaque";

/** Mean luminance above which the visible pixels read as light ink. */
const LIGHT_INK = 0.78;
/** Share of opaque pixels above which a logo carries its own background. */
const OWN_BACKGROUND = 0.92;

export async function logoTone(bytes: Uint8Array): Promise<LogoTone> {
  try {
    const { data, info } = await sharp(bytes, { density: 96 })
      .resize(128, 128, { fit: "inside" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let visible = 0;
    let luminance = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      visible++;
      luminance += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    }
    const pixels = info.width * info.height;
    if (visible === 0 || visible / pixels > OWN_BACKGROUND) return "opaque";
    return luminance / visible > LIGHT_INK ? "light" : "dark";
  } catch {
    return "opaque";
  }
}
