"use client";

import { CheckIcon, ImageUpIcon, PlusIcon, XIcon } from "lucide-react";
import Image from "next/image";
import { useId, useRef, useState, useTransition } from "react";
import { uploadBrandLogo } from "@/app/actions";
import { useBrand } from "@/components/brand/brand-context";
import { ProvenanceBadge } from "@/components/brand/provenance-badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import type { ProductCard } from "@/lib/brands/view";
import { formatPrice, shopifyImageLoader } from "@/lib/images";
import {
  KIT_FIELD_LABELS,
  type KitField,
  type KitFieldMeta,
  type KitValues,
  googleFontName,
  groupColors,
  normalizeHex,
  readableOn,
  roleLabel,
} from "@/lib/kit/model";
import type { CatalogSummary } from "@/lib/research/kit-draft";
import { useWebFont } from "@/lib/use-web-font";
import { cn } from "@/lib/utils";

function Section({
  field,
  meta,
  edited,
  description,
  children,
}: {
  field: KitField;
  meta: KitFieldMeta;
  edited: boolean;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-background p-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="space-y-0.5">
          <h3 className="text-[13px] font-semibold tracking-tight">{KIT_FIELD_LABELS[field]}</h3>
          {description && <p className="text-[12px] text-muted-foreground">{description}</p>}
        </div>
        <ProvenanceBadge meta={meta[field]} edited={edited} />
      </div>
      {children}
    </section>
  );
}

function LogoField({ brandId, logoUrl, onChange }: { brandId: string; logoUrl: string | null; onChange: (assetId: string, url: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, startUpload] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const upload = (file: File) => {
    setError(null);
    startUpload(async () => {
      const form = new FormData();
      form.set("brandId", brandId);
      form.set("file", file);
      const result = await uploadBrandLogo(form);
      if (result.ok) onChange(result.assetId, result.url);
      else setError(result.error);
    });
  };

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
      <div className="flex h-24 w-full shrink-0 items-center justify-center rounded-lg sm:w-56 border border-border bg-[repeating-conic-gradient(#f4f4f5_0_25%,#fff_0_50%)] bg-[length:16px_16px] p-4">
        {logoUrl ? (
          <Image src={logoUrl} alt="Brand logo" width={224} height={96} unoptimized className="max-h-16 w-auto object-contain" />
        ) : (
          <span className="text-[12px] text-muted-foreground">No logo</span>
        )}
      </div>
      <div className="space-y-2">
        <Button variant="outline" size="sm" onClick={() => input.current?.click()} disabled={uploading}>
          {uploading ? <Spinner className="size-3.5" /> : <ImageUpIcon />}
          {uploading ? "Uploading" : "Replace logo"}
        </Button>
        <p className="text-[12px] text-muted-foreground">PNG, SVG, JPG or WebP, up to 5 MB.</p>
        {error && <p className="text-[12px] text-red-600">{error}</p>}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload(file);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}

function SwatchEditor({ hex, roles, onChange, onRemove, canRemove }: {
  hex: string;
  roles: string[];
  onChange: (hex: string) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const [value, setValue] = useState(hex);
  const valid = normalizeHex(value);
  const inputId = useId();

  return (
    <Popover onOpenChange={(open) => open && setValue(hex)}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="group flex w-28 flex-col gap-2 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span
            className="flex h-16 w-full items-end rounded-lg p-2 ring-1 ring-black/5 transition-transform group-hover:scale-[1.02]"
            style={{ backgroundColor: hex, color: readableOn(hex) }}
          >
            <span className="font-mono text-[11px] opacity-80">{hex}</span>
          </span>
          <span className="truncate text-[12px] text-muted-foreground" title={roles.map(roleLabel).join(", ")}>
            {roles.map(roleLabel).join(", ")}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-3 p-3">
        <label htmlFor={inputId} className="text-[12px] font-medium">
          {roles.map(roleLabel).join(", ")}
        </label>
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label="Pick a color"
            value={valid ?? hex}
            onChange={(e) => setValue(e.target.value.toUpperCase())}
            className="size-9 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
          />
          <input
            id={inputId}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && valid) onChange(valid);
            }}
            spellCheck={false}
            className={cn(
              "h-9 w-full rounded-md border bg-background px-2.5 font-mono text-[13px] uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              valid ? "border-border" : "border-red-300",
            )}
          />
        </div>
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={onRemove} disabled={!canRemove} className="text-muted-foreground">
            Remove
          </Button>
          <Button size="sm" onClick={() => valid && onChange(valid)} disabled={!valid || valid === hex}>
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function FontSpecimen({ family, role, onChange }: { family: string; role: string | null; onChange: (family: string) => void }) {
  const name = googleFontName(family);
  const status = useWebFont(name);
  const fontFamily = status === "ready" ? `"${name}", var(--font-sans)` : "var(--font-sans)";
  return (
    <div className="flex items-center gap-4 rounded-lg border border-border p-3">
      <span
        className={cn(
          "flex size-14 shrink-0 items-center justify-center rounded-md bg-muted text-[28px] leading-none transition-opacity",
          status === "loading" && "opacity-40",
        )}
        style={{ fontFamily }}
      >
        Aa
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <input
          value={family}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`${role ? roleLabel(role) : "Font"} family`}
          style={{ fontFamily }}
          className="-mx-1.5 w-full rounded-md bg-transparent px-1.5 py-0.5 text-[17px] font-medium outline-none hover:bg-muted focus-visible:bg-muted"
        />
        <p className="text-[12px] text-muted-foreground">{role ? `${roleLabel(role)} font` : "Font"}</p>
        {status === "unavailable" && (
          <p className="text-[11px] text-muted-foreground/80">Not on Google Fonts, previewed in a stand-in font</p>
        )}
      </div>
    </div>
  );
}

function TextArea({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      rows={2}
      className="field-sizing-content min-h-[3lh] w-full resize-none rounded-lg border border-transparent bg-muted/50 px-3 py-2.5 text-[14px] leading-relaxed outline-none transition-colors hover:bg-muted focus-visible:border-border focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring/30"
    />
  );
}

function ToneField({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [input, setInput] = useState("");
  const add = () => {
    const tag = input.trim().toLowerCase();
    if (tag && !tags.includes(tag) && tags.length < 8) onChange([...tags, tag]);
    setInput("");
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {tags.map((tag) => (
        <span key={tag} className="inline-flex h-7 items-center gap-1 rounded-full border border-border bg-background pr-1 pl-3 text-[13px]">
          {tag}
          <button
            type="button"
            onClick={() => onChange(tags.filter((t) => t !== tag))}
            aria-label={`Remove ${tag}`}
            className="flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
      {tags.length < 8 && (
        <span className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-border pl-2.5 pr-1 text-[13px]">
          <PlusIcon className="size-3 text-muted-foreground" />
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                add();
              }
            }}
            onBlur={add}
            placeholder="Add tone"
            aria-label="Add a tone"
            className="w-20 bg-transparent outline-none placeholder:text-muted-foreground"
          />
        </span>
      )}
    </div>
  );
}

function CatalogStrip({ catalog, products, currency }: { catalog: CatalogSummary | null; products: ProductCard[]; currency: string | null }) {
  if (products.length === 0) return null;
  const range = catalog?.price_cents
    ? `${formatPrice(catalog.price_cents.min, currency)} to ${formatPrice(catalog.price_cents.max, currency)}`
    : null;
  return (
    <section className="rounded-xl border border-border bg-background p-5">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h3 className="text-[13px] font-semibold tracking-tight">Catalog</h3>
        {catalog && (
          <p className="text-[12px] text-muted-foreground">
            {[
              `${catalog.product_count} products`,
              catalog.product_types[0] && `${catalog.product_types[0].count} ${catalog.product_types[0].type.toLowerCase()}`,
              catalog.on_sale_count ? `${catalog.on_sale_count} on sale` : null,
              range,
            ]
              .filter(Boolean)
              .join("  ·  ")}
          </p>
        )}
      </div>
      <div className="-mx-5 flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:thin]">
        {products.map((p) => (
          <figure key={p.id} className="w-32 shrink-0 snap-start space-y-2">
            <div className="relative aspect-[4/5] overflow-hidden rounded-lg bg-muted">
              {p.imageUrl && (
                <Image src={p.imageUrl} alt={p.title} fill sizes="128px" loader={shopifyImageLoader} className="object-cover" />
              )}
            </div>
            <figcaption className="space-y-0.5">
              <p className="truncate text-[12px] font-medium">{p.title}</p>
              <p className="text-[12px] text-muted-foreground">
                {formatPrice(p.priceCents, p.currency)}
                {p.compareAtCents && (
                  <span className="ml-1.5 line-through opacity-60">{formatPrice(p.compareAtCents, p.currency)}</span>
                )}
              </p>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function KitPlaceholder({ status }: { status: string }) {
  const failed = status === "failed";
  return (
    <div className="space-y-4">
      {!failed && (
        <div className="grid gap-4" aria-hidden>
          {[
            { title: "w-12", body: <div className="h-16 w-56 rounded-lg bg-muted" /> },
            {
              title: "w-14",
              body: (
                <div className="flex gap-4">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="h-16 w-28 rounded-lg bg-muted" />
                  ))}
                </div>
              ),
            },
            {
              title: "w-10",
              body: (
                <div className="space-y-2">
                  <div className="h-3 w-full rounded bg-muted" />
                  <div className="h-3 w-4/5 rounded bg-muted" />
                </div>
              ),
            },
          ].map((s) => (
            <div key={s.title} className="animate-pulse space-y-4 rounded-xl border border-border bg-background p-5">
              <div className={cn("h-3 rounded bg-muted", s.title)} />
              {s.body}
            </div>
          ))}
        </div>
      )}
      <p className="text-center text-[13px] text-muted-foreground">
        {failed
          ? "Research didn't finish. Ask Ploy to try again in the chat."
          : "Ploy is researching the store. The brand kit will appear here in about half a minute."}
      </p>
    </div>
  );
}

export function KitEditor() {
  const { view, draft, updateDraft, discardDraft, draftChanges, confirmKit, confirming, confirmError, pendingReview } = useBrand();
  const kit = view.kit;

  if (!kit || !draft) {
    return (
      <div className="mx-auto w-full max-w-[880px] px-4 py-6 sm:px-8 sm:py-8">
        <Header title="Brand kit" subtitle="Logo, colors, fonts and voice, researched from the store." />
        <KitPlaceholder status={view.brand.status} />
      </div>
    );
  }

  const values = draft.values;
  const changed = new Set(draftChanges.map((c) => c.field));
  const set = (patch: Partial<KitValues>, logoUrl?: string | null) => updateDraft({ ...values, ...patch }, logoUrl);
  const colorGroups = groupColors(values.colors);
  const dirty = draftChanges.length > 0;
  const confirmed = view.brand.status === "ready";

  return (
    <div className="flex min-h-full flex-col">
      <div className="mx-auto w-full max-w-[880px] flex-1 space-y-4 px-4 pt-6 pb-28 sm:px-8 sm:pt-8">
        <Header
          title="Brand kit"
          subtitle={`Version ${kit.version} · ${kit.createdBy === "user" ? "edited by you" : "from research"} · ${new Date(kit.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
        />

        <Section field="logo" meta={kit.fieldMeta} edited={changed.has("logo")}>
          <LogoField brandId={view.brand.id} logoUrl={draft.logoUrl} onChange={(assetId, url) => set({ logo_asset_id: assetId }, url)} />
        </Section>

        <Section field="colors" meta={kit.fieldMeta} edited={changed.has("colors")} description="Click a swatch to change it.">
          <div className="flex flex-wrap gap-4">
            {colorGroups.map((g) => (
              <SwatchEditor
                key={g.hex}
                hex={g.hex}
                roles={g.roles}
                canRemove={colorGroups.length > 1}
                onChange={(hex) => set({ colors: values.colors.map((c) => (c.hex === g.hex ? { ...c, hex } : c)) })}
                onRemove={() => set({ colors: values.colors.filter((c) => c.hex !== g.hex) })}
              />
            ))}
          </div>
        </Section>

        {values.fonts.length > 0 && (
          <Section field="fonts" meta={kit.fieldMeta} edited={changed.has("fonts")}>
            <div className="grid gap-3 sm:grid-cols-2">
              {values.fonts.map((f, i) => (
                <FontSpecimen
                  key={i}
                  family={f.family}
                  role={f.role}
                  onChange={(family) => set({ fonts: values.fonts.map((x, j) => (j === i ? { ...x, family } : x)) })}
                />
              ))}
            </div>
          </Section>
        )}

        {(["voice", "value_prop", "audience"] as const).map((field) => (
          <Section key={field} field={field} meta={kit.fieldMeta} edited={changed.has(field)}>
            <TextArea label={KIT_FIELD_LABELS[field]} value={values[field]} onChange={(v) => set({ [field]: v })} />
          </Section>
        ))}

        <Section field="tone_tags" meta={kit.fieldMeta} edited={changed.has("tone_tags")}>
          <ToneField tags={values.tone_tags} onChange={(tone_tags) => set({ tone_tags })} />
        </Section>

        <CatalogStrip catalog={view.catalog} products={view.products} currency={view.currency} />
      </div>

      <div className="sticky bottom-0 border-t border-border bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex w-full max-w-[880px] items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <p className={cn("text-[13px]", confirmError ? "text-red-600" : "text-muted-foreground")}>
            {confirmError ??
              (dirty
                ? `${draftChanges.length} unsaved ${draftChanges.length === 1 ? "change" : "changes"}`
                : confirmed
                  ? "Confirmed. Ploy uses this kit for every ad."
                  : pendingReview
                    ? "Ploy is waiting for your review."
                    : "Review the kit, then confirm it.")}
          </p>
          <div className="flex items-center gap-2">
            {dirty && (
              <Button variant="ghost" size="sm" onClick={discardDraft} disabled={confirming}>
                Discard
              </Button>
            )}
            <Button size="sm" onClick={confirmKit} disabled={confirming || (confirmed && !dirty)}>
              {confirming ? <Spinner className="size-3.5" /> : <CheckIcon />}
              {confirmed ? (dirty ? "Save changes" : "Confirmed") : dirty ? "Save and confirm" : "Confirm brand kit"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-6 space-y-1">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <p className="text-[13px] text-muted-foreground">{subtitle}</p>
    </div>
  );
}
