import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { BrandProvider } from "@/components/brand/brand-context";
import { BrandShell } from "@/components/brand/brand-shell";
import { Logo } from "@/components/logo";
import type { AgentUIMessage } from "@/lib/agent/tools";
import { getBrandView } from "@/lib/brands/view";
import { getOrCreateBrandChat, loadMessages } from "@/lib/chat/store";

// Server Actions on this page (Retry) start renders with after(), which runs
// within this limit; an image takes 15 to 40 seconds.
export const maxDuration = 300;

export default function BrandPage({ params }: PageProps<"/brands/[brandId]">) {
  return (
    <Suspense fallback={<BrandSkeleton />}>
      <BrandLoader params={params} />
    </Suspense>
  );
}

async function BrandLoader({ params }: Pick<PageProps<"/brands/[brandId]">, "params">) {
  const { brandId } = await params;
  if (!z.uuid().safeParse(brandId).success) notFound();

  const [view, chat] = await Promise.all([getBrandView(brandId), getOrCreateBrandChat(brandId).catch(() => null)]);
  if (!view || !chat) notFound();
  const messages = await loadMessages<AgentUIMessage>(chat.id);

  return (
    <BrandProvider view={view} chatId={chat.id} initialMessages={messages}>
      <BrandShell />
    </BrandProvider>
  );
}

function BrandSkeleton() {
  return (
    <div className="flex h-dvh flex-col">
      <div className="flex h-12 items-center gap-3 border-b border-border px-4">
        <Logo className="size-5" />
        <div className="h-4 w-28 animate-pulse rounded bg-muted" />
      </div>
      <div className="flex flex-1">
        <div className="hidden w-[420px] border-r border-border lg:block" />
        <div className="flex-1 bg-zinc-50/70" />
      </div>
    </div>
  );
}
