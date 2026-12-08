"use client";

import { BrainIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { memoryAction } from "@/app/actions";
import { useBrand } from "@/components/brand/brand-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { MemoryRuleView } from "@/lib/brands/view";
import { cn } from "@/lib/utils";

type Action =
  | { action: "add"; rule: string }
  | { action: "update"; ruleId: string; rule?: string; active?: boolean }
  | { action: "delete"; ruleId: string };

/** Runs a memory action, then reloads the server data the tab shows. */
function useMemoryAction() {
  const { view } = useBrand();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (input: Action, onDone?: () => void) =>
    startTransition(async () => {
      setError(null);
      const result = await memoryAction({ ...input, brandId: view.brand.id });
      if (!result.ok) return setError(result.error);
      onDone?.();
      router.refresh();
    });
  return { run, pending, error };
}

function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: () => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50",
        checked ? "bg-emerald-500" : "bg-foreground/15",
      )}
    >
      <span
        className={cn(
          "inline-block size-5 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.25)] transition-transform duration-200",
          checked ? "translate-x-4.5" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

function RuleRow({ rule }: { rule: MemoryRuleView }) {
  const { run, pending, error } = useMemoryAction();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(rule.rule);

  return (
    <li className={cn("space-y-2 rounded-2xl px-4 py-4 transition-colors", !rule.active && "bg-muted/60")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          {editing ? (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run({ action: "update", ruleId: rule.id, rule: text }, () => setEditing(false));
              }}
            >
              <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} autoFocus disabled={pending} className="h-9 text-[14px]" />
              <Button type="submit" disabled={pending || !text.trim() || text.trim() === rule.rule}>
                Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  setText(rule.rule);
                  setEditing(false);
                }}
              >
                Cancel
              </Button>
            </form>
          ) : (
            <p className={cn("text-[15px] leading-snug tracking-[-0.01em]", !rule.active && "text-muted-foreground line-through decoration-muted-foreground/40")}>
              {rule.rule}
            </p>
          )}
          <p className="text-[13px] leading-relaxed text-pretty text-muted-foreground">
            {rule.sourceFeedback ? <>Learned from &ldquo;{rule.sourceFeedback}&rdquo;</> : "Added by you"}
            {" · "}
            {new Date(rule.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {pending && <Spinner className="mr-1 size-3.5 text-muted-foreground" />}
          {!editing && (
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Edit rule" disabled={pending} onClick={() => setEditing(true)}>
              <PencilIcon />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-destructive"
            aria-label="Delete rule"
            disabled={pending}
            onClick={() => run({ action: "delete", ruleId: rule.id })}
          >
            <Trash2Icon />
          </Button>
          <Toggle
            checked={rule.active}
            disabled={pending}
            label={rule.active ? "Turn rule off" : "Turn rule on"}
            onChange={() => run({ action: "update", ruleId: rule.id, active: !rule.active })}
          />
        </div>
      </div>
      {error && <p className="text-[12px] text-destructive">{error}</p>}
    </li>
  );
}

function AddRule() {
  const { run, pending, error } = useMemoryAction();
  const [text, setText] = useState("");
  return (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) run({ action: "add", rule: text }, () => setText(""));
      }}
    >
      <div className="flex gap-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a rule, e.g. Never show faces"
          aria-label="New rule"
          maxLength={200}
          disabled={pending}
          className="h-11 rounded-full border-transparent px-5 text-[14px] shadow-[0_0_0_1px_var(--hairline),0_8px_24px_-14px_rgb(0_0_0/0.25)] focus-visible:border-transparent"
        />
        <Button type="submit" size="lg" variant={text.trim() ? "default" : "outline"} className="h-11 max-sm:w-11 max-sm:px-0" disabled={pending || !text.trim()}>
          {pending ? <Spinner className="size-3.5" /> : <PlusIcon />}
          <span className="max-sm:sr-only">Add</span>
        </Button>
      </div>
      {error && <p className="px-5 text-[12px] text-destructive">{error}</p>}
    </form>
  );
}

/** Brand memory: lasting preferences learned from feedback, applied to every new generation. */
export function MemoryPanel() {
  const { view } = useBrand();
  const rules = view.memory;
  const active = rules.filter((r) => r.active).length;

  return (
    <div className="mx-auto w-full max-w-180 space-y-6 px-3 pt-4 pb-10 sm:px-6 sm:pt-6">
      <div className="space-y-1.5 px-1">
        <h2 className="text-[28px] leading-tight font-medium tracking-[-0.04em] sm:text-[34px]">Brand memory</h2>
        <p className="text-[14px] leading-relaxed text-pretty text-muted-foreground">
          Lasting preferences from your feedback. Every new ad and regenerated picture follows the rules that are on.
        </p>
      </div>

      <AddRule />

      {rules.length === 0 ? (
        <div className="surface flex flex-col items-center gap-4 px-6 py-12 text-center">
          <span className="raised flex size-14 items-center justify-center rounded-2xl text-muted-foreground">
            <BrainIcon className="size-5" />
          </span>
          <p className="max-w-sm text-[14px] leading-relaxed text-pretty text-muted-foreground">
            Nothing learned yet. Give feedback on an ad, like &ldquo;less busy backgrounds&rdquo;, and Ploy keeps the lasting part here.
          </p>
        </div>
      ) : (
        <section className="space-y-3">
          <p className="px-2 text-[13px] text-muted-foreground">
            {active} of {rules.length} {rules.length === 1 ? "rule" : "rules"} on
          </p>
          <ul className="surface space-y-1 p-2">
            {rules.map((r) => (
              <RuleRow key={`${r.id}:${r.rule}`} rule={r} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
