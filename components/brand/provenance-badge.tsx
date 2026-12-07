"use client";

import { GlobeIcon, PencilIcon, SparklesIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { FieldMeta } from "@/lib/kit/model";
import { cn } from "@/lib/utils";

const STYLES = {
  scraped: { label: "From site", icon: GlobeIcon, className: "border-border bg-background text-muted-foreground" },
  inferred: { label: "Inferred", icon: SparklesIcon, className: "border-amber-200 bg-amber-50 text-amber-800" },
  user: { label: "Edited", icon: PencilIcon, className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
} as const;

/** Where a brand kit field came from; hover for the evidence behind it. */
export function ProvenanceBadge({ meta, edited }: { meta: FieldMeta | undefined; edited?: boolean }) {
  const source = edited ? "user" : meta?.source;
  if (!source) return null;
  const style = STYLES[source];
  const Icon = style.icon;
  const evidence = edited ? "Unsaved change" : meta?.evidence;

  const badge = (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[11px] font-medium leading-none",
        style.className,
      )}
    >
      <Icon className="size-3" aria-hidden />
      {style.label}
    </span>
  );
  if (!evidence) return badge;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
          {badge}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" align="end" className="max-w-xs text-pretty">
        {evidence}
      </TooltipContent>
    </Tooltip>
  );
}
