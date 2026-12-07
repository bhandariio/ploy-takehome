"use client";

import { CheckIcon, XIcon } from "lucide-react";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Spinner } from "@/components/ui/spinner";
import { RESEARCH_STEPS, type ResearchToolOutput, type StepStatus } from "@/lib/agent/schemas";
import { cn } from "@/lib/utils";

function StepIcon({ status }: { status: StepStatus }) {
  if (status === "done") {
    return (
      <span className="flex size-4 items-center justify-center rounded-full bg-foreground text-background">
        <CheckIcon className="size-2.5" strokeWidth={3} />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="flex size-4 items-center justify-center rounded-full bg-red-500 text-white">
        <XIcon className="size-2.5" strokeWidth={3} />
      </span>
    );
  }
  if (status === "running") return <Spinner className="size-4 text-muted-foreground" />;
  return <span className="size-4 rounded-full border border-dashed border-muted-foreground/40" />;
}

/** Live checklist for the researchStore tool, from its streamed outputs. */
export function ResearchProgress({ output, domain }: { output: ResearchToolOutput | undefined; domain: string }) {
  const status = output?.status ?? "running";
  const steps = output?.steps ?? RESEARCH_STEPS.map((s) => ({ id: s.id, status: "pending" as const, detail: null }));

  return (
    <div className="w-full overflow-hidden rounded-xl border border-border bg-background">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <p className="text-[13px] font-medium">
          {status === "running" && <Shimmer as="span" duration={1.6}>{`Researching ${domain}`}</Shimmer>}
          {status === "done" && (output?.status === "done" && output.alreadyResearched ? "Brand kit on file" : "Research complete")}
          {status === "failed" && "Research failed"}
        </p>
        {output?.status === "done" && (
          <span className="font-mono text-[11px] text-muted-foreground">kit v{output.summary.kitVersion}</span>
        )}
      </div>

      <ol className="space-y-2.5 px-4 py-3">
        {RESEARCH_STEPS.map((step) => {
          const state = steps.find((s) => s.id === step.id);
          const stepStatus = state?.status ?? "pending";
          return (
            <li key={step.id} className="flex items-center gap-3 text-[13px]">
              <StepIcon status={stepStatus} />
              <span className={cn("flex-1", stepStatus === "pending" ? "text-muted-foreground" : "text-foreground")}>
                {step.label}
              </span>
              {state?.detail && stepStatus === "done" && (
                <span className="font-mono text-[11px] text-muted-foreground">{state.detail}</span>
              )}
            </li>
          );
        })}
      </ol>

      {output?.status === "done" && !output.alreadyResearched && (
        <div className="border-t border-border bg-muted/40 px-4 py-2.5 text-[12px] text-muted-foreground">
          {[
            `${output.summary.productCount} products`,
            output.summary.onSaleCount ? `${output.summary.onSaleCount} on sale` : null,
            output.summary.priceRange,
          ]
            .filter(Boolean)
            .join("  ·  ")}
        </div>
      )}
      {output?.status === "failed" && (
        <p className="border-t border-border bg-red-50 px-4 py-2.5 text-[12px] text-red-700">{output.error}</p>
      )}
    </div>
  );
}
