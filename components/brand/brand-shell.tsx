"use client";

import { Maximize2Icon, Minimize2Icon } from "lucide-react";
import Link from "next/link";
import { type Pane, type Tab, useBrand } from "@/components/brand/brand-context";
import { AdsPanel } from "@/components/brand/ads-panel";
import { BrandLogoTile } from "@/components/brand/brand-logo";
import { ChatPanel } from "@/components/brand/chat-panel";
import { KitEditor } from "@/components/brand/kit-editor";
import { MemoryPanel } from "@/components/brand/memory-panel";
import { StatusPill } from "@/components/brand/status-pill";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const TAB_LABELS: Record<Tab, string> = {
  kit: "Brand kit",
  ads: "Ads",
  memory: "Memory",
};

/** A row of pills where the active one is solid black, like a segmented control. */
function PillGroup<T extends string>({
  items,
  value,
  onChange,
  label,
  role = "tablist",
  className,
  badge,
}: {
  items: { id: T; label: string }[];
  value: T | null;
  onChange: (id: T) => void;
  label: string;
  role?: "tablist" | "group";
  className?: string;
  badge?: (id: T) => React.ReactNode;
}) {
  return (
    <div role={role} aria-label={label} className={cn("raised flex items-center gap-0.5 rounded-full p-1", className)}>
      {items.map(({ id, label: text }) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            role={role === "tablist" ? "tab" : undefined}
            aria-selected={role === "tablist" ? active : undefined}
            aria-pressed={role === "group" ? active : undefined}
            onClick={() => onChange(id)}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
              active
                ? "bg-foreground text-background shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.2),0_4px_10px_-4px_rgb(0_0_0/0.35)]"
                : "text-foreground/70 hover:bg-foreground/5 hover:text-foreground",
            )}
          >
            {text}
            {badge?.(id)}
          </button>
        );
      })}
    </div>
  );
}

function WorkspaceTabs({ className }: { className?: string }) {
  const { tab, setTab, view, chatFocused, setChatFocused } = useBrand();
  return (
    <PillGroup
      label="Workspace"
      items={(Object.keys(TAB_LABELS) as Tab[]).map((id) => ({ id, label: TAB_LABELS[id] }))}
      value={chatFocused ? null : tab}
      onChange={(t) => {
        setTab(t);
        setChatFocused(false);
      }}
      className={className}
      badge={(t) =>
        t === "kit" && view.brand.status === "needs_review" ? (
          <span className="size-1.5 rounded-full bg-amber-500" aria-label="Needs review" />
        ) : null
      }
    />
  );
}

function TopBar() {
  const { view, chatFocused, setChatFocused, pane, setPane } = useBrand();
  const name = view.brand.name ?? view.brand.domain;
  return (
    <header className="grid h-16 shrink-0 grid-cols-[1fr_auto] items-center gap-3 px-4 lg:grid-cols-[1fr_auto_1fr] lg:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/"
              aria-label="All brands"
              className="raised flex size-9 shrink-0 items-center justify-center rounded-full outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/40"
            >
              <Logo className="size-4.5" />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="bottom">All brands</TooltipContent>
        </Tooltip>
        <BrandLogoTile
          url={view.kit?.logoUrl ?? null}
          tone={view.kit?.logoTone ?? "dark"}
          name={name}
          on="canvas"
          className="h-9 w-24 rounded-full"
          imageClassName="max-h-[50%] max-w-[72%]"
        />
        <div className="hidden min-w-0 flex-col sm:flex">
          <span className="truncate text-[14px] leading-tight font-medium tracking-[-0.01em]">{name}</span>
          <span className="truncate text-[12px] leading-tight text-muted-foreground">{view.brand.domain.replace(/^www\./, "")}</span>
        </div>
        <StatusPill status={view.brand.status} className="hidden md:inline-flex" />
      </div>

      <WorkspaceTabs className="hidden lg:flex" />

      <div className="flex items-center justify-end gap-2">
        <ThemeToggle className="max-sm:hidden" />
        <PillGroup
          role="group"
          label="Show"
          items={[
            { id: "chat", label: "Chat" },
            { id: "workspace", label: "Workspace" },
          ]}
          value={pane}
          onChange={(p: Pane) => setPane(p)}
          className="lg:hidden"
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="hidden text-foreground/70 lg:inline-flex"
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

function Workspace() {
  const { tab } = useBrand();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 justify-center pt-1 pb-2 lg:hidden">
        <WorkspaceTabs />
      </div>
      {/* No scroll anchoring: when the kit replaces its placeholder, stay at the top. */}
      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]">
        {tab === "kit" && <KitEditor />}
        {tab === "ads" && <AdsPanel />}
        {tab === "memory" && <MemoryPanel />}
      </div>
    </div>
  );
}

export function BrandShell() {
  const { chatFocused, pane } = useBrand();

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TopBar />
      <div className="flex min-h-0 flex-1 gap-3 px-2 pb-2 sm:px-3 sm:pb-3">
        <aside
          className={cn(
            "surface min-h-0 min-w-0 flex-col overflow-hidden",
            chatFocused ? "flex flex-1" : "lg:flex lg:w-105 lg:shrink-0",
            !chatFocused && (pane === "chat" ? "flex flex-1 lg:flex-none" : "hidden"),
          )}
        >
          <ChatPanel />
        </aside>
        <main
          className={cn(
            "min-h-0 min-w-0 flex-1",
            chatFocused ? "hidden" : pane === "workspace" ? "block" : "hidden lg:block",
          )}
        >
          <Workspace />
        </main>
      </div>
    </div>
  );
}
