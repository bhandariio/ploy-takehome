import { ArrowUpRightIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { BrandLogoTile } from "@/components/brand/brand-logo";
import { StatusPill } from "@/components/brand/status-pill";
import { StoreUrlForm } from "@/components/landing/store-url-form";
import { Wordmark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { listBrands } from "@/lib/brands/view";

export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center justify-between px-6 sm:px-8">
        <Wordmark />
        <ThemeToggle />
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-5 pt-[11vh] pb-20 sm:px-6">
        <div className="space-y-5">
          <h1 className="text-[42px] leading-[1.02] font-medium tracking-[-0.045em] text-balance sm:text-[60px]">
            Turn a store into ads <span className="text-muted-foreground/70">you&apos;d actually run.</span>
          </h1>
          <p className="max-w-lg text-[16px] leading-relaxed text-pretty text-muted-foreground">
            Paste a Shopify store. Ploy studies the brand and its products, checks its read with you, then makes portrait
            ads around the real product photos.
          </p>
        </div>

        <div className="mt-10">
          <StoreUrlForm />
        </div>

        <Suspense fallback={null}>
          <RecentBrands />
        </Suspense>
      </main>
    </div>
  );
}

async function RecentBrands() {
  const brands = await listBrands();
  if (brands.length === 0) return null;
  return (
    <section className="mt-16 space-y-4">
      <h2 className="px-1 text-[20px] font-medium tracking-[-0.02em]">Recent brands</h2>
      <ul className="surface space-y-0.5 p-2">
        {brands.map((b) => (
          <li key={b.id}>
            <Link
              href={`/brands/${b.id}`}
              className="group flex items-center gap-4 rounded-2xl px-3 py-3 transition-colors outline-none hover:bg-muted/70 focus-visible:bg-muted/70"
            >
              <BrandLogoTile url={b.logoUrl} tone={b.logoTone} name={b.name ?? b.domain} className="h-12 w-20 sm:w-24" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium tracking-[-0.01em]">{b.name ?? b.domain}</span>
                <span className="block truncate text-[13px] text-muted-foreground">{b.domain.replace(/^www\./, "")}</span>
                {/* On narrow screens the status sits under the domain so the name keeps its width. */}
                <StatusPill status={b.status} className="mt-2 sm:hidden" />
              </span>
              <StatusPill status={b.status} className="hidden sm:inline-flex" />
              <ArrowUpRightIcon className="hidden size-4 shrink-0 text-muted-foreground/60 transition-all group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground sm:block" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
