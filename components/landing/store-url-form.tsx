"use client";

import { ArrowRightIcon, GlobeIcon } from "lucide-react";
import { useActionState, useRef } from "react";
import { type StartBrandState, startBrand } from "@/app/actions";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

const EXAMPLE = "loopycases.com";

export function StoreUrlForm() {
  const [state, action, pending] = useActionState<StartBrandState, FormData>(startBrand, { error: null, url: "" });
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);

  return (
    <div className="w-full space-y-3">
      <form ref={form} action={action} className="relative">
        <GlobeIcon className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          ref={input}
          name="url"
          type="text"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={state.url}
          placeholder="yourstore.com"
          aria-label="Store URL"
          aria-invalid={!!state.error}
          aria-describedby={state.error ? "store-url-error" : undefined}
          disabled={pending}
          className={cn(
            "h-14 w-full rounded-2xl border bg-background pr-36 pl-11 text-[15px] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.12)] outline-none transition-shadow placeholder:text-muted-foreground/70 focus-visible:ring-4 focus-visible:ring-ring/20 disabled:opacity-70",
            state.error ? "border-red-300" : "border-border",
          )}
        />
        <button
          type="submit"
          disabled={pending}
          className="absolute top-2 right-2 inline-flex h-10 items-center gap-2 rounded-xl bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-70"
        >
          {pending ? <Spinner className="size-4" /> : null}
          {pending ? "Checking store" : "Start"}
          {!pending && <ArrowRightIcon className="size-4" />}
        </button>
      </form>

      <div className="flex min-h-5 items-center justify-between gap-4 px-1 text-[13px]">
        {state.error ? (
          <p id="store-url-error" role="alert" className="text-red-600">
            {state.error}
          </p>
        ) : (
          <p className="text-muted-foreground">
            Try{" "}
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (input.current) input.current.value = EXAMPLE;
                form.current?.requestSubmit();
              }}
              className="font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
            >
              {EXAMPLE}
            </button>
          </p>
        )}
        {!state.error && <p className="hidden shrink-0 text-muted-foreground sm:block">Shopify stores</p>}
      </div>
    </div>
  );
}
