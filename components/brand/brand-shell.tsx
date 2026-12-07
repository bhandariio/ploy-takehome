"use client";

import { BrainIcon, ImagesIcon, Maximize2Icon, Minimize2Icon, PaletteIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { type Tab, useBrand } from "@/components/brand/brand-context";
import { ChatPanel } from "@/components/brand/chat-panel";
import { KitEditor } from "@/components/brand/kit-editor";
import { StatusPill } from "@/components/brand/status-pill";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const TAB_META: Record<Tab, { label: string; icon: typeof PaletteIcon }> = {
  kit: { label: "Brand kit", icon: PaletteIcon },
  ads: { label: "Ads", icon: ImagesIcon },
  memory: { label: "Memory", icon: BrainIcon },
};

function TopBar({ mobilePane, setMobilePane }: { mobilePane: "chat" | "workspace"; setMobilePane: (p: "chat" | "workspace") => void }) {
  const { view, chatFocused, setChatFocused } = useBrand();
  const name = view.brand.name ?? view.brand.domain;
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
      <Link href="/" aria-label="All brands" className="rounded-md p-1 -m-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
        <Logo className="size-5" />
      </Link>
      <span className="text-border" aria-hidden>
        /
      </span>
      <div className="flex min-w-0 items-center gap-2.5">
        {view.kit?.logoUrl ? (
          <Image src={view.kit.logoUrl} alt={name} width={120} height={20} unoptimized className="h-5 w-auto max-w-[120px] object-contain" />
        ) : (
          <span className="truncate text-[13px] font-medium">{name}</span>
        )}
        <StatusPill status={view.brand.status} className="hidden sm:inline-flex" />
      </div>

      <div className="ml-auto flex items-center gap-1">
        <div className="flex rounded-lg bg-muted p-0.5 lg:hidden">
          {(["chat", "workspace"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setMobilePane(p)}
              className={cn(
                "h-7 rounded-md px-3 text-[12px] font-medium capitalize transition-colors",
                mobilePane === p ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {p}
            </button>
          ))}
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden text-muted-foreground lg:inline-flex"
              onClick={() => setChatFocused(!chatFocused)}
              aria-label={chatFocused ? "Show workspace" : "Focus chat"}
            >
              {chatFocused ? <Minimize2Icon /> : <Maximize2Icon />}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{chatFocused ? "Show workspace" : "Focus chat"}</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}

function WorkspaceTabs() {
  const { tab, setTab, view } = useBrand();
  return (
    <div role="tablist" aria-label="Workspace" className="flex h-11 shrink-0 items-center gap-1 border-b border-border bg-background px-4">
      {(Object.keys(TAB_META) as Tab[]).map((t) => {
        const { label, icon: Icon } = TAB_META[t];
        const active = tab === t;
        return (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => setTab(t)}
            className={cn(
              "relative flex h-11 items-center gap-1.5 px-2.5 text-[13px] font-medium transition-colors outline-none focus-visible:text-foreground",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" />
            {label}
            {t === "kit" && view.brand.status === "needs_review" && <span className="size-1.5 rounded-full bg-amber-500" aria-label="Needs review" />}
            {active && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-foreground" />}
          </button>
        );
      })}
    </div>
  );
}

function EmptyTab({ icon: Icon, title, body }: { icon: typeof PaletteIcon; title: string; body: string }) {
  return (
    <div className="flex h-full items-center justify-center px-8">
      <div className="max-w-sm space-y-3 text-center">
        <span className="mx-auto flex size-10 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground">
          <Icon className="size-4.5" />
        </span>
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
        <p className="text-[13px] leading-relaxed text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

function Workspace() {
  const { tab } = useBrand();
  return (
    <div className="flex h-full min-h-0 flex-col bg-zinc-50/70">
      <WorkspaceTabs />
      {/* No scroll anchoring: when the kit replaces its placeholder, stay at the top. */}
      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]">
        {tab === "kit" && <KitEditor />}
        {tab === "ads" && (
          <EmptyTab
            icon={ImagesIcon}
            title="No ads yet"
            body="Once the brand kit is confirmed, Ploy proposes campaign angles. Pick one and your 9:16 ads appear here."
          />
        )}
        {tab === "memory" && (
          <EmptyTab
            icon={BrainIcon}
            title="Nothing learned yet"
            body="When you give feedback on ads, Ploy keeps the lasting preferences here and uses them in every new generation."
          />
        )}
      </div>
    </div>
  );
}

export function BrandShell() {
  const { chatFocused } = useBrand();
  const [mobilePane, setMobilePane] = useState<"chat" | "workspace">("chat");

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TopBar mobilePane={mobilePane} setMobilePane={setMobilePane} />
      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            "min-h-0 min-w-0 flex-col border-border bg-background",
            chatFocused ? "flex flex-1" : "lg:flex lg:w-[420px] lg:shrink-0 lg:border-r",
            !chatFocused && (mobilePane === "chat" ? "flex flex-1 lg:flex-none" : "hidden"),
          )}
        >
          <ChatPanel />
        </aside>
        <main
          className={cn(
            "min-h-0 min-w-0 flex-1",
            chatFocused ? "hidden" : mobilePane === "workspace" ? "block" : "hidden lg:block",
          )}
        >
          <Workspace />
        </main>
      </div>
    </div>
  );
}
