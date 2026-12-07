import { cn } from "@/lib/utils";

/** Ploy's mark: a 9:16 ad frame with its call-to-action bar. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={cn("size-5", className)}>
      <rect x="5" y="1.5" width="10" height="17" rx="2.75" className="fill-foreground" />
      <rect x="7.25" y="13.5" width="5.5" height="2" rx="1" className="fill-background" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-[15px] font-semibold tracking-tight", className)}>
      <Logo />
      Ploy
    </span>
  );
}
