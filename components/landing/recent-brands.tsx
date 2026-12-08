"use client";

import { ArrowUpRightIcon, Loader2Icon } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { loadMoreBrands } from "@/app/actions";
import { BrandLogoTile } from "@/components/brand/brand-logo";
import { StatusPill } from "@/components/brand/status-pill";
import { Button } from "@/components/ui/button";
import type { BrandPage, BrandSummary } from "@/lib/brands/view";

/** The landing page's recent brands: the first page comes from the server, "Load more" fetches the rest. */
export function RecentBrandsList({ initial }: { initial: BrandPage }) {
  const [more, setMore] = useState<BrandSummary[]>([]);
  const [hasMore, setHasMore] = useState(initial.hasMore);
  const [loading, startLoading] = useTransition();
  const [failed, setFailed] = useState(false);

  // A brand opened in another tab can shift pages between loads: show each brand once.
  const brands = [...initial.brands, ...more.filter((b) => !initial.brands.some((i) => i.id === b.id))];

  const loadMore = () =>
    startLoading(async () => {
      setFailed(false);
      try {
        const page = await loadMoreBrands(initial.brands.length + more.length);
        setMore((prev) => [...prev, ...page.brands.filter((b) => !prev.some((p) => p.id === b.id))]);
        setHasMore(page.hasMore);
      } catch {
        setFailed(true);
      }
    });

  return (
    <div className="surface p-2">
      <ul className="space-y-0.5">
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
      {hasMore && (
        <div className="flex flex-col items-center gap-1 border-t border-border/60 pt-2 mt-1.5">
          <Button variant="ghost" size="sm" onClick={loadMore} disabled={loading} className="w-full rounded-xl">
            {loading && <Loader2Icon className="animate-spin" />}
            {loading ? "Loading" : "Load more"}
          </Button>
          {failed && <p className="pb-1 text-[12px] text-muted-foreground">Couldn&apos;t load more brands. Try again.</p>}
        </div>
      )}
    </div>
  );
}
