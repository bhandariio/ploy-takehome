import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { StatusPill } from "@/components/brand/status-pill";
import { StoreUrlForm } from "@/components/landing/store-url-form";
import { Wordmark } from "@/components/logo";
import { listBrands } from "@/lib/brands/view";

export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center px-6">
        <Wordmark />
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-6 pt-[14vh] pb-16">
        <div className="space-y-4">
          <h1 className="text-[40px] leading-[1.05] font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
            Turn a store into ads you&apos;d actually run.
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
    <section className="mt-16 space-y-3">
      <h2 className="px-1 text-[12px] font-medium tracking-wider text-muted-foreground uppercase">Recent</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
        {brands.map((b) => (
          <li key={b.id}>
            <Link
              href={`/brands/${b.id}`}
              className="flex items-center gap-4 px-4 py-3.5 transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
            >
              <span className="flex h-8 w-16 shrink-0 items-center sm:w-20">
                {b.logoUrl ? (
                  <Image src={b.logoUrl} alt="" width={80} height={32} unoptimized className="max-h-7 w-auto object-contain" />
                ) : (
                  <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-[13px] font-semibold uppercase">
                    {(b.name ?? b.domain).replace(/^www\./, "").charAt(0)}
                  </span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{b.name ?? b.domain}</span>
                <span className="block truncate text-[12px] text-muted-foreground">{b.domain.replace(/^www\./, "")}</span>
                {/* On narrow screens the status sits under the domain so the name keeps its width. */}
                <StatusPill status={b.status} className="mt-1.5 sm:hidden" />
              </span>
              <StatusPill status={b.status} className="hidden sm:inline-flex" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
