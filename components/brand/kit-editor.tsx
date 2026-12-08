"use client";

import { CheckIcon, ImageUpIcon, PlusIcon, XIcon } from "lucide-react";
import Image from "next/image";
import { useId, useRef, useState, useTransition } from "react";
import { uploadBrandLogo } from "@/app/actions";
import { useBrand } from "@/components/brand/brand-context";
import { LocalDate } from "@/components/local-date";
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
import type { LogoTone } from "@/lib/creative/logo-tone";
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
    <section className="surface p-5 sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-[17px] leading-tight font-medium tracking-[-0.02em]">{KIT_FIELD_LABELS[field]}</h3>
          {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
        </div>
        <ProvenanceBadge meta={meta[field]} edited={edited} />
      </div>
      {children}
    </section>
  );
}

function LogoField({
  brandId,
  logoUrl,
  logoTone,
  onChange,
}: {
  brandId: string;
  logoUrl: string | null;
  logoTone: LogoTone;
  onChange: (assetId: string, logo: { url: string; tone: LogoTone }) => void;
}) {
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
      if (result.ok) onChange(result.assetId, { url: result.url, tone: result.tone });
      else setError(result.error);
    });
  };

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
      <div
        className={cn(
          "flex h-28 w-full shrink-0 items-center justify-center rounded-2xl p-5 sm:w-60",
          logoUrl && logoTone === "light"
            ? "bg-neutral-900"
            : "bg-[repeating-conic-gradient(#f2f2f2_0_25%,#fafafa_0_50%)] bg-size-[14px_14px] ring-1 ring-foreground/5 ring-inset dark:bg-[repeating-conic-gradient(#c9ccd6_0_25%,#d6d9e1_0_50%)]",
        )}
      >
        {logoUrl ? (
          <Image src={logoUrl} alt="Brand logo" width={224} height={96} unoptimized className="max-h-16 w-auto object-contain" />
        ) : (
          <span className="text-[13px] text-muted-foreground">No logo</span>
        )}
      </div>
      <div className="space-y-2.5">
        <Button variant="outline" size="sm" onClick={() => input.current?.click()} disabled={uploading}>
          {uploading ? <Spinner className="size-3.5" /> : <ImageUpIcon />}
          {uploading ? "Uploading" : "Replace logo"}
        </Button>
        <p className="text-[13px] text-muted-foreground">PNG, SVG, JPG or WebP, up to 5 MB.</p>
        {error && <p className="text-[12px] text-destructive">{error}</p>}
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
          className="group flex w-30 flex-col gap-2.5 rounded-2xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
        >
          <span
            className="flex h-20 w-full items-end rounded-2xl p-2.5 shadow-[0_0_0_1px_var(--hairline-strong),0_6px_16px_-8px_rgb(0_0_0/0.2)] transition-transform duration-200 group-hover:-translate-y-0.5"
            style={{ backgroundColor: hex, color: readableOn(hex) }}
          >
            <span className="font-mono text-[11px] opacity-80">{hex}</span>
          </span>
          <span className="truncate px-0.5 text-[12px] text-muted-foreground" title={roles.map(roleLabel).join(", ")}>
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
            className="size-9 shrink-0 cursor-pointer rounded-xl border border-border bg-transparent p-0.5"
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
              "h-9 w-full rounded-xl border bg-background px-3 font-mono text-[13px] uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              valid ? "border-border" : "border-destructive/50",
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
    <div className="flex items-center gap-4 rounded-2xl bg-muted/60 p-3">
      <span
        className={cn(
          "raised flex size-14 shrink-0 items-center justify-center rounded-xl text-[26px] leading-none transition-opacity",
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
          className="-mx-1.5 w-full rounded-lg bg-transparent px-1.5 py-0.5 text-[17px] font-medium outline-none hover:bg-foreground/5 focus-visible:bg-background focus-visible:ring-1 focus-visible:ring-foreground/10"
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
      className="field-sizing-content min-h-[3lh] w-full resize-none rounded-2xl bg-muted/60 px-4 py-3 text-[14px] leading-relaxed outline-none transition-[background-color,box-shadow] hover:bg-muted focus-visible:bg-background focus-visible:shadow-[0_0_0_1px_var(--hairline-strong),0_0_0_5px_color-mix(in_oklab,var(--foreground)_5%,transparent)]"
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
        <span key={tag} className="raised inline-flex h-8 items-center gap-1 rounded-full pr-1.5 pl-3.5 text-[13px]">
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
        <span className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-foreground/15 pr-1 pl-3 text-[13px]">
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
    <section className="surface p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-[17px] leading-tight font-medium tracking-[-0.02em]">Catalog</h3>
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
      <div className="-mx-5 flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 scrollbar-thin sm:-mx-6 sm:scroll-px-6 sm:px-6">
        {products.map((p) => (
          <figure key={p.id} className="w-32 shrink-0 snap-start space-y-2">
            <div className="relative aspect-4/5 overflow-hidden rounded-2xl bg-muted">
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
            { title: "w-12", body: <div className="h-28 w-60 rounded-2xl bg-muted" /> },
            {
              title: "w-14",
              body: (
                <div className="flex gap-4">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="h-20 w-30 rounded-2xl bg-muted" />
                  ))}
                </div>
              ),
            },
            {
              title: "w-10",
              body: (
                <div className="space-y-2">
                  <div className="h-3 w-full rounded-full bg-muted" />
                  <div className="h-3 w-4/5 rounded-full bg-muted" />
                </div>
              ),
            },
          ].map((s) => (
            <div key={s.title} className="surface animate-pulse space-y-5 p-6">
              <div className={cn("h-3.5 rounded-full bg-muted", s.title)} />
              {s.body}
            </div>
          ))}
        </div>
      )}
      <p className="pt-2 text-center text-[13px] text-muted-foreground">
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
      <div className="mx-auto w-full max-w-220 px-2 pt-4 pb-8 sm:px-6 sm:pt-6">
        <Header title="Brand kit" subtitle="Logo, colors, fonts and voice, researched from the store." />
        <KitPlaceholder status={view.brand.status} />
      </div>
    );
  }

  const values = draft.values;
  const changed = new Set(draftChanges.map((c) => c.field));
  const set = (patch: Partial<KitValues>, logo?: { url: string; tone: LogoTone }) => updateDraft({ ...values, ...patch }, logo);
  const colorGroups = groupColors(values.colors);
  const dirty = draftChanges.length > 0;
  const confirmed = view.brand.status === "ready";

  return (
    <div className="flex min-h-full flex-col">
      <div className="mx-auto w-full max-w-220 flex-1 space-y-3 px-2 pt-4 pb-8 sm:px-6 sm:pt-6">
        <Header
          title="Brand kit"
          subtitle={
            <>
              Version {kit.version} · {kit.createdBy === "user" ? "edited by you" : "from research"} · <LocalDate iso={kit.createdAt} />
            </>
          }
        />

        <Section field="logo" meta={kit.fieldMeta} edited={changed.has("logo")}>
          <LogoField brandId={view.brand.id} logoUrl={draft.logoUrl} logoTone={draft.logoTone} onChange={(assetId, logo) => set({ logo_asset_id: assetId }, logo)} />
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

      <div className="sticky bottom-0 px-2 pb-2 sm:px-6 sm:pb-3">
        <div className="mx-auto flex w-fit max-w-full items-center gap-4 rounded-full bg-background/85 py-1.5 pr-1.5 pl-5 has-[p.max-sm\:hidden]:max-sm:pl-1.5 shadow-[0_0_0_1px_var(--hairline),0_18px_44px_-14px_rgb(0_0_0/0.35)] backdrop-blur-xl">
          <p
            className={cn(
              "min-w-0 truncate text-[13px]",
              confirmError ? "text-destructive" : "text-muted-foreground",
              confirmed && !dirty && !confirmError && "max-sm:hidden",
            )}
          >
            {confirmError ??
              (dirty
                ? `${draftChanges.length} unsaved ${draftChanges.length === 1 ? "change" : "changes"}`
                : confirmed
                  ? "Confirmed. Ploy uses this kit for every ad."
                  : pendingReview
                    ? "Ploy is waiting for your review."
                    : "Review the kit, then confirm it.")}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            {dirty && (
              <Button variant="ghost" size="sm" onClick={discardDraft} disabled={confirming}>
                Discard
              </Button>
            )}
            {confirmed && !dirty ? (
              <span className="inline-flex h-9 items-center gap-1.5 rounded-full tone-success px-4 text-[13px] font-medium">
                <CheckIcon className="size-3.5" strokeWidth={2.5} />
                Confirmed
              </span>
            ) : (
              <Button onClick={confirmKit} disabled={confirming}>
                {confirming ? <Spinner className="size-3.5" /> : <CheckIcon />}
                {confirmed ? "Save changes" : dirty ? "Save and confirm" : "Confirm brand kit"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Header({ title, subtitle }: { title: string; subtitle: React.ReactNode }) {
  return (
    <div className="mb-6 space-y-1.5 px-1">
      <h2 className="text-[28px] leading-none font-medium tracking-[-0.04em] sm:text-[34px]">{title}</h2>
      <p className="text-[14px] text-muted-foreground">{subtitle}</p>
    </div>
  );
}
