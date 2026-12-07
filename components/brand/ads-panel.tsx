"use client";

import { AlertCircleIcon, ExternalLinkIcon, ImageIcon, ImagesIcon, RotateCcwIcon } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useState, useTransition } from "react";
import { retryAdVersion } from "@/app/actions";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { useBrand } from "@/components/brand/brand-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { AdView, CampaignView } from "@/lib/campaigns/view";
import { cn } from "@/lib/utils";

const POLL_MS = 2500;

const isPending = (c: CampaignView) =>
  c.status === "planning" || c.ads.some((a) => !a.version || a.version.status === "queued" || a.version.status === "generating");

/** The campaign, refreshed every few seconds while any ad is still rendering. */
function useCampaign(campaignId: string | null) {
  const [state, setState] = useState<{ id: string | null; data: CampaignView | null; error: string | null }>({
    id: null,
    data: null,
    error: null,
  });
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!campaignId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const res = await fetch(`/api/campaigns/${campaignId}`, { cache: "no-store" });
        if (!live) return;
        if (!res.ok) {
          setState({ id: campaignId, data: null, error: res.status === 404 ? "This campaign no longer exists." : "Couldn't load the ads." });
          return;
        }
        const data = (await res.json()) as CampaignView;
        if (!live) return;
        setState({ id: campaignId, data, error: null });
        if (isPending(data)) timer = setTimeout(load, POLL_MS);
      } catch {
        if (live) timer = setTimeout(load, POLL_MS * 2); // offline for a moment: keep trying
      }
    };
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [campaignId, tick]);

  return { ...(state.id === campaignId ? state : { data: null, error: null }), refresh };
}

function AdCard({ ad, onOpen, onRetried }: { ad: AdView; onOpen: () => void; onRetried: () => void }) {
  const [retrying, startRetry] = useTransition();
  const v = ad.version;
  const status = v?.status ?? "queued";

  return (
    <figure className="space-y-2.5">
      <div className="relative aspect-[9/16] overflow-hidden rounded-xl border border-border bg-muted">
        {status === "ready" && v?.finalUrl ? (
          <button type="button" onClick={onOpen} className="group block size-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
            <Image
              src={v.finalUrl}
              alt={v.headline}
              fill
              unoptimized
              sizes="(min-width: 1024px) 260px, 45vw"
              className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
          </button>
        ) : status === "failed" ? (
          <div className="flex size-full flex-col items-center justify-center gap-3 p-5 text-center">
            <AlertCircleIcon className="size-5 text-red-500" />
            <p className="text-[12px] leading-relaxed text-pretty text-muted-foreground">{v?.error ?? "This ad didn't render."}</p>
            <Button
              variant="outline"
              size="sm"
              disabled={retrying || !v}
              onClick={() =>
                v &&
                startRetry(async () => {
                  await retryAdVersion(v.id);
                  onRetried();
                })
              }
            >
              <RotateCcwIcon />
              Try again
            </Button>
          </div>
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 p-5 text-center motion-safe:animate-pulse">
            <ImageIcon className="size-5 text-muted-foreground/60" />
            <Shimmer as="span" className="text-[12px]" duration={1.6}>
              {status === "generating" ? (ad.approach === "photo" ? "Extending the photo" : "Creating the scene") : "Queued"}
            </Shimmer>
          </div>
        )}
      </div>
      <figcaption className="space-y-0.5 px-0.5">
        <p className="truncate text-[13px] font-medium">{v?.headline || ad.product.title}</p>
        <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <span className="truncate">{ad.product.title}</span>
          <span aria-hidden>·</span>
          <span className="shrink-0">{ad.approach === "photo" ? "Real photo" : "Scene"}</span>
          {v && <span className="ml-auto shrink-0 font-mono text-[11px]">v{v.number}</span>}
        </p>
      </figcaption>
    </figure>
  );
}

function AdDetail({ ad, onClose }: { ad: AdView | null; onClose: () => void }) {
  const v = ad?.version;
  return (
    <Dialog open={!!ad} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[min(92vw,820px)] gap-0 overflow-hidden p-0 sm:max-w-[820px]">
        {ad && v?.finalUrl && (
          <div className="grid md:grid-cols-[minmax(0,360px)_1fr]">
            <div className="relative aspect-[9/16] w-full bg-muted">
              <Image src={v.finalUrl} alt={v.headline} fill unoptimized sizes="360px" className="object-cover" />
            </div>
            <div className="flex flex-col gap-5 p-6">
              <div className="space-y-1">
                <DialogTitle className="text-[17px] leading-snug font-semibold tracking-tight">{v.headline}</DialogTitle>
                <DialogDescription className="text-[13px]">
                  {ad.product.title}
                  {v.variantTitle ? ` · ${v.variantTitle}` : ""}
                </DialogDescription>
              </div>
              <dl className="space-y-3 text-[13px]">
                {ad.hook && (
                  <div className="space-y-0.5">
                    <dt className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">Idea</dt>
                    <dd className="leading-relaxed text-pretty">{ad.hook}</dd>
                  </div>
                )}
                <div className="space-y-0.5">
                  <dt className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">Button</dt>
                  <dd>{v.cta}</dd>
                </div>
                <div className="space-y-0.5">
                  <dt className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">Made with</dt>
                  <dd className="text-muted-foreground">
                    {ad.approach === "photo" ? "The store's own photo, extended to 9:16" : "A generated scene with the real product"}
                    {v.model ? ` · ${v.model}` : ""} · version {v.number}
                  </dd>
                </div>
              </dl>
              <div className="mt-auto flex gap-2">
                <Button variant="outline" size="sm" asChild>
                  <a href={v.finalUrl} target="_blank" rel="noreferrer">
                    <ExternalLinkIcon />
                    Open full size
                  </a>
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function AdsPanel() {
  const { view, campaignId, setCampaignId } = useBrand();
  const { data, error, refresh } = useCampaign(campaignId);
  const [openAdId, setOpenAdId] = useState<string | null>(null);

  if (!campaignId) {
    return (
      <div className="flex h-full items-center justify-center px-8">
        <div className="max-w-sm space-y-3 text-center">
          <span className="mx-auto flex size-10 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground">
            <ImagesIcon className="size-4.5" />
          </span>
          <h2 className="text-[15px] font-semibold tracking-tight">No ads yet</h2>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            Once the brand kit is confirmed, Ploy proposes campaign angles. Pick one and your 9:16 ads appear here.
          </p>
        </div>
      </div>
    );
  }

  const openAd = data?.ads.find((a) => a.id === openAdId) ?? null;
  const rendering = data ? data.ads.filter((a) => a.version?.status === "queued" || a.version?.status === "generating").length : 0;

  return (
    <div className="mx-auto w-full max-w-[880px] px-4 py-6 sm:px-8 sm:py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h2 className="truncate text-xl font-semibold tracking-tight">{data?.name ?? view.campaigns.find((c) => c.id === campaignId)?.name ?? "Campaign"}</h2>
          <p className="text-[13px] text-muted-foreground">
            {data?.status === "planning"
              ? "Planning the ads"
              : rendering > 0
                ? `Rendering ${rendering} of ${data?.ads.length ?? 3} ads`
                : data
                  ? [
                      data.angle && data.angle !== data.name ? data.angle : null,
                      `${data.ads.length} ads`,
                      new Date(data.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : " "}
          </p>
        </div>
        {view.campaigns.length > 1 && (
          <select
            value={campaignId}
            onChange={(e) => setCampaignId(e.target.value)}
            aria-label="Campaign"
            className="h-8 max-w-56 rounded-lg border border-border bg-background px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {view.campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>
      ) : data?.status === "failed" && data.ads.length === 0 ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">
          Planning this campaign failed. Ask Ploy to try again in the chat.
        </p>
      ) : (
        <div className={cn("grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-3", !data && "opacity-60")}>
          {(data?.ads ?? []).map((ad) => (
            <AdCard key={ad.id} ad={ad} onOpen={() => setOpenAdId(ad.id)} onRetried={refresh} />
          ))}
          {!data &&
            [0, 1, 2].map((i) => <div key={i} className="aspect-[9/16] animate-pulse rounded-xl border border-border bg-muted" />)}
        </div>
      )}

      <AdDetail ad={openAd} onClose={() => setOpenAdId(null)} />
    </div>
  );
}
