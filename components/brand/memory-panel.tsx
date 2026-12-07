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
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50",
        checked ? "bg-foreground" : "bg-muted-foreground/30",
      )}
    >
      <span
        className={cn(
          "inline-block size-4 rounded-full bg-background shadow-sm transition-transform",
          checked ? "translate-x-[18px]" : "translate-x-0.5",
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
    <li className={cn("space-y-2 px-4 py-3.5", !rule.active && "bg-muted/40")}>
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
              <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} autoFocus disabled={pending} className="text-[14px]" />
              <Button type="submit" size="sm" disabled={pending || !text.trim() || text.trim() === rule.rule}>
                Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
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
            <p className={cn("text-[14px] leading-snug", !rule.active && "text-muted-foreground line-through decoration-muted-foreground/40")}>
              {rule.rule}
            </p>
          )}
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {rule.sourceFeedback ? <>Learned from &ldquo;{rule.sourceFeedback}&rdquo;</> : "Added by you"}
            {" · "}
            {new Date(rule.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {pending && <Spinner className="mr-1 size-3.5 text-muted-foreground" />}
          {!editing && (
            <Button variant="ghost" size="icon-sm" aria-label="Edit rule" disabled={pending} onClick={() => setEditing(true)}>
              <PencilIcon />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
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
      {error && <p className="text-[12px] text-red-600">{error}</p>}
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
          className="h-9 bg-background text-[14px]"
        />
        <Button type="submit" variant="outline" className="h-9" disabled={pending || !text.trim()}>
          {pending ? <Spinner className="size-3.5" /> : <PlusIcon />}
          Add
        </Button>
      </div>
      {error && <p className="text-[12px] text-red-600">{error}</p>}
    </form>
  );
}

/** Brand memory: lasting preferences learned from feedback, applied to every new generation. */
export function MemoryPanel() {
  const { view } = useBrand();
  const rules = view.memory;
  const active = rules.filter((r) => r.active).length;

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">Brand memory</h2>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Lasting preferences from your feedback. Every new ad and regenerated picture follows the rules that are on.
        </p>
      </div>

      <AddRule />

      {rules.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-10 text-center">
          <span className="flex size-10 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground">
            <BrainIcon className="size-4.5" />
          </span>
          <p className="max-w-sm text-[13px] leading-relaxed text-muted-foreground">
            Nothing learned yet. Give feedback on an ad, like &ldquo;less busy backgrounds&rdquo;, and Ploy keeps the lasting part here.
          </p>
        </div>
      ) : (
        <section className="space-y-2">
          <p className="px-1 text-[12px] font-medium tracking-wider text-muted-foreground uppercase">
            {active} of {rules.length} on
          </p>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-background">
            {rules.map((r) => (
              <RuleRow key={`${r.id}:${r.rule}`} rule={r} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
