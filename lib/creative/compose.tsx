import "server-only";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { AD_HEIGHT, AD_WIDTH } from "@/lib/creative/frame";
import { loadAdFont } from "@/lib/creative/fonts";
import type { LogoTone } from "@/lib/creative/logo-tone";
import { formatPrice } from "@/lib/images";
import { readableOn } from "@/lib/kit/model";

/**
 * Draws the ad's text in code, on top of the generated image: the headline,
 * price and button are always spelled right, use the brand's font and color,
 * and editing copy never needs a new image.
 *
 * Layout keeps text inside the 9:16 safe zone (Reels/Stories/TikTok cover
 * ~250px at the top and ~380px at the bottom with their own UI).
 */

export const TEMPLATE_ID = "portrait-headline-cta";
export const TEMPLATE_VERSION = 1;

export type AdCopy = {
  headline: string;
  cta: string;
  priceCents: number | null;
  compareAtCents: number | null;
  currency: string | null;
};

export type AdBrand = {
  /** Kit font for the headline (heading role first); falls back to Inter. */
  fontFamily: string | null;
  buttonColor: string;
  /** A light-ink logo sits straight on the dark top gradient; others get a white pill. */
  logo: { dataUrl: string; width: number; height: number; tone: LogoTone } | null;
};

const SAFE_TOP = 250;
const SAFE_BOTTOM = 380;
const LOGO_HEIGHT = 40;

/**
 * Two lines at most, so the headline ends above the product (scene prompts
 * center the product slightly below the middle of the frame).
 */
export function headlineSize(text: string): number {
  if (text.length <= 18) return 92;
  if (text.length <= 28) return 84;
  if (text.length <= 40) return 74;
  return 62; // over target: still two lines
}

function AdLayout({ background, copy, brand, fontFamily }: { background: string; copy: AdCopy; brand: AdBrand; fontFamily: string }) {
  const price = formatPrice(copy.priceCents, copy.currency);
  const was = copy.compareAtCents ? formatPrice(copy.compareAtCents, copy.currency) : null;
  const logoWidth = brand.logo ? Math.round((brand.logo.width / brand.logo.height) * LOGO_HEIGHT) : 0;

  return (
    <div style={{ width: AD_WIDTH, height: AD_HEIGHT, display: "flex", position: "relative", fontFamily }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- rendered by Satori, not the browser */}
      <img src={background} width={AD_WIDTH} height={AD_HEIGHT} alt="" style={{ position: "absolute", top: 0, left: 0 }} />
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: AD_WIDTH,
          height: 860,
          backgroundImage: "linear-gradient(180deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.28) 55%, rgba(0,0,0,0) 100%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          width: AD_WIDTH,
          height: 720,
          backgroundImage: "linear-gradient(0deg, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.18) 55%, rgba(0,0,0,0) 100%)",
        }}
      />

      <div
        style={{
          position: "absolute",
          top: SAFE_TOP,
          left: 90,
          width: AD_WIDTH - 180,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        {brand.logo && (
          <div
            style={{
              display: "flex",
              padding: "14px 28px",
              borderRadius: 999,
              backgroundColor: brand.logo.tone === "light" ? "transparent" : "rgba(255,255,255,0.94)",
              marginBottom: 28,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- rendered by Satori, not the browser */}
            <img src={brand.logo.dataUrl} width={logoWidth} height={LOGO_HEIGHT} alt="" />
          </div>
        )}
        <div
          style={{
            display: "flex",
            textAlign: "center",
            justifyContent: "center",
            color: "#FFFFFF",
            fontSize: headlineSize(copy.headline),
            fontWeight: 700,
            lineHeight: 1.04,
            letterSpacing: -2,
            textWrap: "balance",
            textShadow: "0 2px 28px rgba(0,0,0,0.35)",
          }}
        >
          {copy.headline}
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          bottom: SAFE_BOTTOM,
          left: 0,
          width: AD_WIDTH,
          display: "flex",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            display: "flex",
            padding: "34px 76px",
            borderRadius: 999,
            backgroundColor: brand.buttonColor,
            color: readableOn(brand.buttonColor),
            fontSize: 46,
            fontWeight: 700,
            letterSpacing: -0.5,
            alignItems: "center",
            boxShadow: "0 12px 40px rgba(0,0,0,0.25)",
          }}
        >
          <span>{copy.cta}</span>
          {price && (
            <span style={{ display: "flex", alignItems: "center", marginLeft: 28, paddingLeft: 28, borderLeft: `2px solid ${readableOn(brand.buttonColor)}33` }}>
              {price}
              {was && <span style={{ marginLeft: 14, fontSize: 36, opacity: 0.6, textDecoration: "line-through" }}>{was}</span>}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Background image (any format) + copy + brand -> final 1080x1920 JPEG. */
export async function composeAd(input: { background: Uint8Array; copy: AdCopy; brand: AdBrand }) {
  // One family at one weight: all ad text is bold, and mixing weights could
  // pair the brand font with a fallback under a different name.
  const bold = await loadAdFont(input.brand.fontFamily, 700);
  const background = `data:image/jpeg;base64,${Buffer.from(
    await sharp(input.background).resize(AD_WIDTH, AD_HEIGHT, { fit: "cover" }).jpeg({ quality: 90 }).toBuffer(),
  ).toString("base64")}`;

  const png = await new ImageResponse(
    <AdLayout background={background} copy={input.copy} brand={input.brand} fontFamily={bold.family} />,
    {
      width: AD_WIDTH,
      height: AD_HEIGHT,
      fonts: [{ name: bold.family, data: bold.data, weight: 700, style: "normal" }],
    },
  ).arrayBuffer();

  const jpeg = await sharp(Buffer.from(png)).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  return { bytes: new Uint8Array(jpeg), fontFamily: bold.family };
}
