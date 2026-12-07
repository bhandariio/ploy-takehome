import { cn } from "@/lib/utils";
import type { BrandStatus } from "@/lib/research/types";

const STATUS: Record<BrandStatus, { label: string; dot: string; pulse?: boolean }> = {
  pending: { label: "New", dot: "bg-zinc-400" },
  ingesting: { label: "Researching", dot: "bg-sky-500", pulse: true },
  researching: { label: "Researching", dot: "bg-sky-500", pulse: true },
  needs_review: { label: "Needs review", dot: "bg-amber-500" },
  ready: { label: "Ready", dot: "bg-emerald-500" },
  failed: { label: "Research failed", dot: "bg-red-500" },
};

export function StatusPill({ status, className }: { status: BrandStatus; className?: string }) {
  const s = STATUS[status];
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground",
        className,
      )}
    >
      <span className="relative flex size-1.5">
        {s.pulse && <span className={cn("absolute inline-flex size-full animate-ping rounded-full opacity-60", s.dot)} />}
        <span className={cn("relative inline-flex size-1.5 rounded-full", s.dot)} />
      </span>
      {s.label}
    </span>
  );
}
