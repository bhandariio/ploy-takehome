import Image from "next/image";
import type { LogoTone } from "@/lib/creative/logo-tone";
import { cn } from "@/lib/utils";

/**
 * A brand's logo on a tile it shows up on. Light mode: white wordmarks get a
 * dark tile, everything else a light one. Dark mode: tiles are dark glass and
 * dark-ink logos are inverted (the hue turned back) so they read as light
 * ink. Logos with their own background are always shown as they are.
 */
export function BrandLogoTile({
  url,
  tone,
  name,
  on = "card",
  className,
  imageClassName,
}: {
  url: string | null;
  tone: LogoTone;
  name: string;
  /** What the tile sits on: a card (muted tile) or the canvas (raised tile). */
  on?: "card" | "canvas";
  className?: string;
  imageClassName?: string;
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-xl",
        on === "canvas" ? "raised" : "bg-muted",
        url && tone === "light" && (on === "canvas" ? "bg-neutral-900 dark:bg-(--raised-bg)" : "bg-neutral-900 dark:bg-muted"),
        className,
      )}
    >
      {url ? (
        <Image
          src={url}
          alt=""
          width={120}
          height={40}
          unoptimized
          className={cn(
            "h-auto max-h-[55%] w-auto max-w-[78%] object-contain",
            tone === "dark" && "dark:hue-rotate-180 dark:invert",
            imageClassName,
          )}
        />
      ) : (
        <span className="text-[15px] font-semibold text-muted-foreground uppercase">{name.replace(/^www\./, "").charAt(0)}</span>
      )}
    </span>
  );
}
