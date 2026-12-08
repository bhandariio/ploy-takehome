import { Suspense } from "react";
import { RecentBrandsList } from "@/components/landing/recent-brands";
import { StoreUrlForm } from "@/components/landing/store-url-form";
import { Wordmark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { cachedBrandList } from "@/lib/brands/view";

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
  const page = await cachedBrandList();
  if (page.brands.length === 0) return null;
  return (
    <section className="mt-16 space-y-4">
      <h2 className="px-1 text-[20px] font-medium tracking-[-0.02em]">Recent brands</h2>
      <RecentBrandsList initial={page} />
    </section>
  );
}
