"use client";

import {
  AlertCircleIcon,
  BrainIcon,
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  ImageIcon,
  ImagesIcon,
  PencilIcon,
  RotateCcwIcon,
  SparklesIcon,
} from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useState, useTransition } from "react";
import { approveAdAction, retryAdVersion, reviseAdAction } from "@/app/actions";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { useBrand } from "@/components/brand/brand-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { AdView, CampaignView, VersionView } from "@/lib/campaigns/view";
import { cn } from "@/lib/utils";

const POLL_MS = 2500;

const isPending = (c: CampaignView) =>
  c.status === "planning" || c.ads.some((a) => !a.version || a.version.status === "queued" || a.version.status === "generating");

/** The campaign, refreshed every few seconds while any ad is still rendering. */
function useCampaign(campaignId: string | null, dataVersion: string) {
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
  }, [campaignId, tick, dataVersion]);

  return { ...(state.id === campaignId ? state : { data: null, error: null }), refresh };
}

const isRendering = (v: VersionView | null) => v?.status === "queued" || v?.status === "generating";
/** The newest version with a finished image. */
const lastReady = (ad: AdView) => ad.history.find((v) => v.status === "ready" && v.finalUrl) ?? null;

function ApprovedBadge() {
  return (
    <span className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-600 pr-3 pl-2.5 text-[12px] font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_4px_12px_-4px_rgb(5_150_105/0.6)]">
      <CheckIcon className="size-3" strokeWidth={3} />
      Approved
    </span>
  );
}

function AdCard({ ad, onOpen, onRetried }: { ad: AdView; onOpen: () => void; onRetried: () => void }) {
  const [retrying, startRetry] = useTransition();
  const v = ad.version;
  const status = v?.status ?? "queued";
  const shown = lastReady(ad);
  const approved = !!v && ad.approvedVersionId === v.id;

  const retry = () =>
    v &&
    startRetry(async () => {
      await retryAdVersion(v.id);
      onRetried();
    });

  return (
    <figure className="space-y-3">
      <div className="relative aspect-9/16 overflow-hidden rounded-[1.25rem] bg-foreground/5 shadow-[0_0_0_1px_var(--hairline),0_16px_36px_-20px_rgb(0_0_0/0.35)]">
        {shown?.finalUrl ? (
          <button type="button" onClick={onOpen} className="group relative block size-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
            <Image
              src={shown.finalUrl}
              alt={shown.headline}
              fill
              unoptimized
              loading="eager"
              sizes="(min-width: 1024px) 260px, 45vw"
              className={cn(
                "object-cover transition duration-500 ease-out group-hover:scale-[1.03]",
                isRendering(v) && "scale-[1.01] opacity-50 blur-[2px]",
              )}
            />
          </button>
        ) : status === "failed" ? (
          <div className="flex size-full flex-col items-center justify-center gap-3 p-5 text-center">
            <AlertCircleIcon className="size-5 text-destructive" />
            <p className="text-[12px] leading-relaxed text-pretty text-muted-foreground">{v?.error ?? "This ad didn't render."}</p>
            <Button variant="outline" size="sm" disabled={retrying || !v} onClick={retry}>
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

        {shown && isRendering(v) && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded-full bg-background/90 px-3.5 py-2 text-[12px] font-medium shadow-[0_0_0_1px_var(--hairline),0_8px_20px_-8px_rgb(0_0_0/0.3)] backdrop-blur">
              <Shimmer as="span" duration={1.6}>{`Making v${v!.number}`}</Shimmer>
            </span>
          </div>
        )}
        {shown && status === "failed" && (
          <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 rounded-full bg-background/95 py-1 pr-1 pl-3.5 text-[12px] shadow-[0_0_0_1px_var(--hairline),0_8px_20px_-8px_rgb(0_0_0/0.3)] backdrop-blur">
            <span className="truncate text-destructive">v{v!.number} didn&apos;t render</span>
            <Button variant="ghost" size="sm" className="shrink-0" disabled={retrying} onClick={retry}>
              <RotateCcwIcon />
              Retry
            </Button>
          </div>
        )}
      </div>
      <figcaption className="space-y-0.5 px-1">
        <p className="truncate text-[14px] font-medium tracking-[-0.01em]">{v?.headline || ad.product.title}</p>
        <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <span className="truncate">{ad.product.title}</span>
          <span aria-hidden>·</span>
          <span className="shrink-0">{ad.approach === "photo" ? "Real photo" : "Scene"}</span>
          {v && (
            <span
              className={cn(
                "ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-px text-[11px] font-medium tabular-nums",
                approved ? "tone-success" : "bg-foreground/5",
              )}
              title={approved ? "Approved" : undefined}
            >
              {approved && <CheckIcon className="size-3" strokeWidth={3} aria-label="Approved" />}v{v.number}
            </span>
          )}
        </p>
      </figcaption>
    </figure>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="leading-relaxed text-pretty">{children}</dd>
    </div>
  );
}

const ORIGIN_LABEL: Record<VersionView["origin"], string> = {
  generate: "First version",
  regenerate: "New picture",
  edit: "New text",
  manual: "Manual",
};

/** Approve, edit the text, or ask for a new picture from feedback. */
function ReviewActions({ ad, version, onChanged }: { ad: AdView; version: VersionView; onChanged: () => void }) {
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<"idle" | "text">("idle");
  const [headline, setHeadline] = useState(version.headline);
  const [cta, setCta] = useState(version.cta);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const approved = ad.approvedVersionId === version.id;

  const run = (action: () => Promise<{ ok: true; note?: string | null } | { ok: false; error: string }>) =>
    startTransition(async () => {
      setError(null);
      setNotice(null);
      const result = await action();
      if (!result.ok) return setError(result.error);
      setNotice(result.note ?? null);
      setMode("idle");
      setFeedback("");
      onChanged();
    });

  const revise = (input: { mode: "regenerate" | "edit_copy"; feedback?: string; headline?: string; cta?: string }) =>
    run(async () => {
      const r = await reviseAdAction({ adId: ad.id, ...input });
      return r.ok ? { ok: true, note: r.result.savedRule ? `Saved to brand memory: "${r.result.savedRule}"` : null } : r;
    });

  if (mode === "text") {
    const changed = headline.trim() !== version.headline || cta.trim() !== version.cta;
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) revise({ mode: "edit_copy", headline: headline.trim(), cta: cta.trim() });
        }}
      >
        <label className="block space-y-1">
          <span className="text-[12px] font-medium">Headline</span>
          <Input value={headline} onChange={(e) => setHeadline(e.target.value)} maxLength={70} disabled={pending} />
        </label>
        <label className="block space-y-1">
          <span className="text-[12px] font-medium">Button</span>
          <Input value={cta} onChange={(e) => setCta(e.target.value)} maxLength={30} disabled={pending} />
        </label>
        {error && <p className="text-[12px] text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setMode("idle")}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={pending || !changed || !headline.trim() || !cta.trim()}>
            {pending && <Spinner className="size-3.5" />}
            Save text
          </Button>
        </div>
        <p className="text-[12px] text-muted-foreground">Keeps the picture and redraws the text as a new version.</p>
      </form>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {approved ? (
          <span className="inline-flex h-9 items-center gap-1.5 rounded-full tone-success px-4 text-[13px] font-medium">
            <CheckIcon className="size-3.5" strokeWidth={3} />
            Approved
          </span>
        ) : (
          <Button disabled={pending} onClick={() => run(() => approveAdAction(version.id))}>
            <CheckIcon />
            Approve
          </Button>
        )}
        <Button variant="outline" disabled={pending} onClick={() => setMode("text")}>
          <PencilIcon />
          Edit text
        </Button>
      </div>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (feedback.trim()) revise({ mode: "regenerate", feedback: feedback.trim() });
        }}
      >
        <label htmlFor={`feedback-${ad.id}`} className="text-[12px] font-medium">
          Ask for a new picture
        </label>
        <Textarea
          id={`feedback-${ad.id}`}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="What should change? e.g. a less busy background"
          maxLength={1000}
          disabled={pending}
          className="min-h-16 text-[13px]"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-[12px] text-muted-foreground">Lasting preferences are saved to brand memory.</p>
          <Button type="submit" variant="outline" size="sm" disabled={pending || !feedback.trim()}>
            {pending ? <Spinner className="size-3.5" /> : <SparklesIcon />}
            Regenerate
          </Button>
        </div>
      </form>

      {error && <p className="text-[12px] text-destructive">{error}</p>}
      {notice && (
        <p className="flex items-start gap-2 rounded-2xl bg-muted px-3.5 py-2.5 text-[12px] leading-relaxed">
          <BrainIcon className="mt-0.5 size-3.5 shrink-0" />
          {notice}
        </p>
      )}
    </div>
  );
}

function AdDetail({ ad, onClose, onChanged }: { ad: AdView | null; onClose: () => void; onChanged: () => void }) {
  const readyVersions = ad?.history.filter((v) => v.status === "ready" && v.finalUrl) ?? [];
  const [pickedId, setPickedId] = useState<string | null>(null);
  // Default to the newest finished version; a pick only applies while it exists.
  const shown = readyVersions.find((v) => v.id === pickedId) ?? readyVersions[0] ?? null;
  const latest = ad?.version ?? null;
  const isLatest = !!shown && shown.id === latest?.id;

  return (
    <Dialog
      open={!!ad}
      onOpenChange={(open) => {
        if (!open) {
          setPickedId(null);
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[92dvh] max-w-[min(94vw,880px)] gap-0 overflow-hidden p-0 sm:max-w-220">
        {ad && shown?.finalUrl && (
          <div className="grid max-h-[92dvh] max-md:overflow-y-auto md:grid-cols-[minmax(0,360px)_1fr]">
            <div className="flex flex-col bg-muted">
              {/* On phones the ad is shown whole but shorter, so the details are a short scroll away. */}
              <div className="relative aspect-9/16 w-full max-md:h-[58dvh] max-md:w-auto max-md:self-center">
                <Image src={shown.finalUrl} alt={shown.headline} fill unoptimized sizes="360px" className="object-cover" />
                {ad.approvedVersionId === shown.id && (
                  <div className="absolute top-3 left-3">
                    <ApprovedBadge />
                  </div>
                )}
              </div>
              {readyVersions.length > 1 && (
                <div className="flex gap-2 overflow-x-auto bg-muted px-3 py-3" role="tablist" aria-label="Versions">
                  {[...readyVersions].reverse().map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      role="tab"
                      aria-selected={v.id === shown.id}
                      onClick={() => setPickedId(v.id)}
                      className={cn(
                        "relative h-16 w-9 shrink-0 overflow-hidden rounded-lg outline-none transition focus-visible:ring-2 focus-visible:ring-ring/50",
                        v.id === shown.id ? "ring-2 ring-foreground ring-offset-2 ring-offset-muted" : "opacity-60 hover:opacity-100",
                      )}
                    >
                      <Image src={v.finalUrl!} alt={`Version ${v.number}`} fill unoptimized sizes="36px" className="object-cover" />
                      <span className="absolute inset-x-0 bottom-0 bg-black/60 text-center font-mono text-[9px] text-white">v{v.number}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex min-h-0 flex-col gap-6 p-6 sm:p-7 md:overflow-y-auto">
              <div className="space-y-1.5 pr-10">
                <DialogTitle className="text-[24px] leading-[1.15] font-medium tracking-[-0.03em] text-balance">{shown.headline}</DialogTitle>
                <DialogDescription className="text-[13px] leading-relaxed">
                  <span className="block">
                    {ad.product.title}
                    {shown.variantTitle ? ` · ${shown.variantTitle}` : ""}
                  </span>
                  <span className="block">
                    Version {shown.number} · {ORIGIN_LABEL[shown.origin]}
                  </span>
                </DialogDescription>
              </div>

              <dl className="space-y-4 text-[14px]">
                {shown.feedback && <Field label="Made from your feedback">&ldquo;{shown.feedback}&rdquo;</Field>}
                {ad.hook && shown.origin === "generate" && <Field label="Idea">{ad.hook}</Field>}
                <Field label="Button">{shown.cta}</Field>
                {shown.rules.length > 0 && (
                  <Field label="Brand memory applied">
                    <ul className="space-y-1">
                      {shown.rules.map((r) => (
                        <li key={r} className="flex gap-2">
                          <BrainIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                          {r}
                        </li>
                      ))}
                    </ul>
                  </Field>
                )}
                <Field label="Made with">
                  <span className="text-muted-foreground">
                    {ad.approach === "photo" ? "The store's own photo, extended to 9:16" : "A generated scene with the real product"}
                    {shown.model ? ` · ${shown.model}` : ""}
                  </span>
                </Field>
              </dl>

              <div className="mt-auto space-y-4 border-t border-border pt-5">
                {isRendering(latest) ? (
                  <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <Spinner className="size-3.5" />
                    Making v{latest!.number}. It replaces this one when it&apos;s ready.
                  </p>
                ) : isLatest ? (
                  <ReviewActions key={shown.id} ad={ad} version={shown} onChanged={onChanged} />
                ) : (
                  <p className="text-[13px] text-muted-foreground">
                    An earlier version.{" "}
                    <button type="button" className="font-medium text-foreground underline underline-offset-4" onClick={() => setPickedId(null)}>
                      Show the latest
                    </button>
                  </p>
                )}
                <Button variant="ghost" size="sm" className="-ml-2.5" asChild>
                  <a href={shown.finalUrl} target="_blank" rel="noreferrer">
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
  const { view, campaignId, setCampaignId, dataVersion } = useBrand();
  const { data, error, refresh } = useCampaign(campaignId, dataVersion);
  const [openAdId, setOpenAdId] = useState<string | null>(null);

  if (!campaignId) {
    return (
      <div className="flex h-full items-center justify-center px-8 pb-16">
        <div className="max-w-sm space-y-3 text-center">
          <span className="raised mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl text-muted-foreground">
            <ImagesIcon className="size-5" />
          </span>
          <h2 className="text-[22px] font-medium tracking-[-0.03em]">No ads yet</h2>
          <p className="text-[14px] leading-relaxed text-pretty text-muted-foreground">
            Once the brand kit is confirmed, Ploy proposes campaign angles. Pick one and your 9:16 ads appear here.
          </p>
        </div>
      </div>
    );
  }

  const openAd = data?.ads.find((a) => a.id === openAdId) ?? null;
  const rendering = data ? data.ads.filter((a) => isRendering(a.version)).length : 0;
  const approved = data ? data.ads.filter((a) => a.version && a.approvedVersionId === a.version.id).length : 0;

  return (
    <div className="mx-auto w-full max-w-220 px-3 pt-4 pb-10 sm:px-6 sm:pt-6">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4 px-1">
        <div className="min-w-0 space-y-1.5">
          <h2 className="text-[28px] leading-[1.1] font-medium tracking-[-0.04em] text-balance sm:text-[34px]">{data?.name ?? view.campaigns.find((c) => c.id === campaignId)?.name ?? "Campaign"}</h2>
          <p className="text-[14px] text-muted-foreground">
            {data?.status === "planning"
              ? "Planning the ads"
              : rendering > 0
                ? `Rendering ${rendering} of ${data?.ads.length ?? 3} ads`
                : data
                  ? [
                      data.angle && data.angle !== data.name ? data.angle : null,
                      approved === data.ads.length && approved > 0 ? "All ads approved" : `${data.ads.length} ads${approved ? `, ${approved} approved` : ""}`,
                      new Date(data.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : " "}
          </p>
        </div>
        {view.campaigns.length > 1 && (
          <div className="relative">
            <select
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              aria-label="Campaign"
              className="raised h-9 max-w-60 cursor-pointer appearance-none truncate rounded-full pr-9 pl-4 text-[13px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
            >
              {view.campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          </div>
        )}
      </div>

      {error ? (
        <p className="tone-danger rounded-2xl px-4 py-3 text-[13px]">{error}</p>
      ) : data?.status === "failed" && data.ads.length === 0 ? (
        <p className="tone-danger rounded-2xl px-4 py-3 text-[13px]">
          Planning this campaign failed. Ask Ploy to try again in the chat.
        </p>
      ) : (
        <div className={cn("grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-x-5 lg:grid-cols-3", !data && "opacity-60")}>
          {(data?.ads ?? []).map((ad) => (
            <AdCard key={ad.id} ad={ad} onOpen={() => setOpenAdId(ad.id)} onRetried={refresh} />
          ))}
          {!data &&
            [0, 1, 2].map((i) => <div key={i} className="aspect-9/16 animate-pulse rounded-[1.25rem] bg-foreground/5" />)}
        </div>
      )}

      <AdDetail ad={openAd} onClose={() => setOpenAdId(null)} onChanged={refresh} />
    </div>
  );
}
