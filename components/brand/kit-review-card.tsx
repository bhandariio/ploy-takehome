"use client";

import { ArrowRightIcon, CheckIcon } from "lucide-react";
import Image from "next/image";
import { useBrand } from "@/components/brand/brand-context";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ReviewBrandKitInput, ReviewBrandKitOutput } from "@/lib/agent/schemas";
import { UNANSWERED_PAUSE } from "@/lib/chat/merge";
import { groupColors } from "@/lib/kit/model";

type Props =
  | {
      state: "input-streaming" | "input-available";
      toolCallId: string;
      /** Partial while the model is still writing the tool call. */
      input: { summary?: string; checkItems?: readonly (string | undefined)[] } | ReviewBrandKitInput | undefined;
      /** The conversation moved on without an answer (the user typed instead). */
      superseded?: boolean;
    }
  | { state: "output-available"; output: ReviewBrandKitOutput }
  | { state: "output-error"; errorText: string };

function Check() {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
      <CheckIcon className="size-2.5" strokeWidth={3} />
    </span>
  );
}

/** The agent's first pause, shown in the chat: review the brand kit. */
export function KitReviewCard(props: Props) {
  const { view, setTab, pendingReview, draft, draftChanges, confirmKit, confirming, confirmError } = useBrand();

  if (props.state === "output-available") {
    const { output } = props;
    const n = output.changes.length;
    return (
      <div className="flex items-center gap-2.5 rounded-xl border border-border bg-background px-4 py-3 text-[13px]">
        <Check />
        <span className="font-medium">Brand kit confirmed</span>
        <span className="text-muted-foreground">
          {output.decision === "edited" ? `v${output.kitVersion}, ${n} ${n === 1 ? "change" : "changes"}` : `v${output.kitVersion}`}
        </span>
      </div>
    );
  }

  if (props.state === "output-error" || (props.state === "input-available" && props.superseded)) {
    if (props.state !== "output-error" || props.errorText === UNANSWERED_PAUSE) {
      return (
        <p className="rounded-xl border border-dashed border-border px-4 py-2.5 text-[12px] text-muted-foreground">
          Kit review set aside while you chatted.
        </p>
      );
    }
    return <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{props.errorText}</p>;
  }

  const kit = view.kit;
  const checkItems = (props.input?.checkItems ?? []).filter((item): item is string => !!item?.trim());
  const summary = props.input?.summary?.trim();
  const isOpen = props.state === "input-available" && pendingReview?.toolCallId === props.toolCallId;
  const unsaved = draftChanges.length;

  return (
    <div className="w-full overflow-hidden rounded-xl border border-border bg-background">
      <div className="space-y-3.5 px-4 pt-3.5 pb-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-medium">Your brand kit is ready for review</p>
          {kit && <span className="font-mono text-[11px] text-muted-foreground">v{kit.version}</span>}
        </div>

        {summary && <p className="text-[13px] leading-relaxed text-pretty text-foreground/90">{summary}</p>}

        {kit && draft && (
          <button
            type="button"
            onClick={() => setTab("kit")}
            className="flex w-full items-center gap-4 rounded-lg bg-muted/60 px-3 py-2.5 text-left transition-colors hover:bg-muted"
          >
            <span className="flex h-7 w-24 shrink-0 items-center">
              {draft.logoUrl ? (
                <Image src={draft.logoUrl} alt="Logo" width={96} height={28} unoptimized className="max-h-7 w-auto object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground">No logo</span>
              )}
            </span>
            <span className="flex -space-x-1">
              {groupColors(draft.values.colors)
                .slice(0, 5)
                .map((c) => (
                  <span
                    key={c.hex}
                    className="size-5 rounded-full border-2 border-muted ring-1 ring-black/5"
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
            </span>
            <span className="min-w-0 flex-1 truncate text-right text-[12px] text-muted-foreground">
              {draft.values.tone_tags.slice(0, 3).join(" · ")}
            </span>
          </button>
        )}

        {checkItems.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Worth a look</p>
            <ul className="space-y-1.5">
              {checkItems.map((item) => (
                <li key={item} className="flex gap-2.5 text-[13px] leading-snug">
                  <span className="mt-[6px] size-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span className="text-pretty">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {isOpen && confirmError && <p className="text-[12px] text-red-600">{confirmError}</p>}
      </div>

      {isOpen && (
        <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/30 px-3 py-2.5">
          <Button variant="ghost" size="sm" onClick={() => setTab("kit")} disabled={!kit}>
            Review and edit
            <ArrowRightIcon />
          </Button>
          <Button size="sm" onClick={confirmKit} disabled={!kit || confirming}>
            {confirming ? <Spinner className="size-3.5" /> : <CheckIcon />}
            {unsaved > 0 ? `Save ${unsaved} ${unsaved === 1 ? "change" : "changes"}` : "Looks good"}
          </Button>
        </div>
      )}
    </div>
  );
}
