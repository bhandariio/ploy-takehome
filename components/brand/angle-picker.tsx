"use client";

import { CheckIcon, SparklesIcon } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { getProductCards } from "@/app/actions";
import { useBrand } from "@/components/brand/brand-context";
import { Button } from "@/components/ui/button";
import type { PickAngleInput, PickAngleOutput } from "@/lib/agent/schemas";
import type { ProductCardView } from "@/lib/campaigns/products";
import { UNANSWERED_PAUSE } from "@/lib/chat/merge";
import { shopifyImageLoader } from "@/lib/images";
import { cn } from "@/lib/utils";

type PartialAngle = { title?: string; pitch?: string; productIds?: readonly (string | undefined)[] };

type Props =
  | {
      state: "input-streaming" | "input-available";
      toolCallId: string;
      input: { angles?: readonly (PartialAngle | undefined)[] } | PickAngleInput | undefined;
      superseded: boolean;
    }
  | { state: "output-available"; output: PickAngleOutput }
  | { state: "output-error"; errorText: string };

function useProductCards(brandId: string, ids: string[]) {
  const key = ids.join(",");
  const [cards, setCards] = useState<{ key: string; cards: ProductCardView[] }>({ key: "", cards: [] });
  useEffect(() => {
    if (!key) return;
    let live = true;
    void getProductCards(brandId, key.split(",")).then((result) => {
      if (live) setCards({ key, cards: result });
    });
    return () => {
      live = false;
    };
  }, [brandId, key]);
  return cards.key === key ? cards.cards : [];
}

function ProductThumb({ card }: { card: ProductCardView | undefined }) {
  return (
    <div className="relative size-14 shrink-0 overflow-hidden rounded-md bg-muted ring-1 ring-black/5">
      {card?.imageUrl && <Image src={card.imageUrl} alt={card.title} fill sizes="56px" loader={shopifyImageLoader} className="object-cover" />}
    </div>
  );
}

/** The agent's second pause, in the chat: pick a campaign angle. */
export function AnglePicker(props: Props) {
  const { view, answerAngle } = useBrand();
  const [selected, setSelected] = useState<number | null>(null);
  const [brief, setBrief] = useState("");

  const angles =
    props.state === "input-streaming" || props.state === "input-available"
      ? (props.input?.angles ?? []).filter((a): a is PartialAngle => !!a?.title)
      : [];
  const allIds = [...new Set(angles.flatMap((a) => (a.productIds ?? []).filter((id): id is string => !!id)))];
  const cards = useProductCards(view.brand.id, props.state === "input-available" ? allIds : []);

  if (props.state === "output-available") {
    return (
      <div className="flex items-center gap-2.5 rounded-xl border border-border bg-background px-4 py-3 text-[13px]">
        <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
          <CheckIcon className="size-2.5" strokeWidth={3} />
        </span>
        <span className="font-medium">{props.output.title}</span>
        <span className="truncate text-muted-foreground">
          {props.output.productIds.length} {props.output.productIds.length === 1 ? "product" : "products"}
        </span>
      </div>
    );
  }
  if (props.state === "output-error" || props.superseded) {
    return (
      <p className="rounded-xl border border-dashed border-border px-4 py-2.5 text-[12px] text-muted-foreground">
        {props.state === "output-error" && props.errorText !== UNANSWERED_PAUSE ? props.errorText : "Angle choice set aside while you chatted."}
      </p>
    );
  }

  const ready = props.state === "input-available";
  const chosen = selected !== null ? angles[selected] : null;

  const submit = () => {
    if (!chosen?.title || props.state !== "input-available") return;
    const productIds = (chosen.productIds ?? []).filter((id): id is string => !!id);
    answerAngle(props.toolCallId, {
      title: chosen.title,
      brief: brief.trim() || chosen.pitch || chosen.title,
      productIds,
    });
  };

  return (
    <div className="w-full overflow-hidden rounded-xl border border-border bg-background">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <SparklesIcon className="size-3.5 text-muted-foreground" />
        <p className="text-[13px] font-medium">Pick an angle for your next campaign</p>
      </div>

      <div role="radiogroup" aria-label="Campaign angles" className="space-y-2 p-3">
        {angles.map((angle, i) => {
          const ids = (angle.productIds ?? []).filter((id): id is string => !!id);
          const active = selected === i;
          return (
            <button
              key={`${angle.title}-${i}`}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={!ready}
              onClick={() => setSelected(i)}
              className={cn(
                "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                active ? "border-foreground bg-muted/40" : "border-border hover:bg-muted/40",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                  active ? "border-foreground bg-foreground text-background" : "border-muted-foreground/40",
                )}
              >
                {active && <CheckIcon className="size-2.5" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1 space-y-2">
                <span className="block text-[13px] font-medium">{angle.title}</span>
                {angle.pitch && <span className="block text-[12px] leading-relaxed text-pretty text-muted-foreground">{angle.pitch}</span>}
                {ids.length > 0 && (
                  <span className="flex gap-2 pt-0.5">
                    {ids.map((id) => (
                      <ProductThumb key={id} card={cards.find((c) => c.id === id)} />
                    ))}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {ready && (
        <div className="space-y-2.5 border-t border-border bg-muted/30 p-3">
          <textarea
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            placeholder={chosen ? "Optional: adjust the brief in your own words" : "Choose an angle above"}
            disabled={!chosen}
            rows={2}
            aria-label="Adjust the brief"
            className="field-sizing-content min-h-[2lh] w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-60"
          />
          <div className="flex justify-end">
            <Button size="sm" onClick={submit} disabled={!chosen}>
              <SparklesIcon />
              Create 3 ads
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
