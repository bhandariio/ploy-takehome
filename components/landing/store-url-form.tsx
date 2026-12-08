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
        <GlobeIcon className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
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
            "h-16 w-full rounded-full bg-background pr-40 pl-12 text-[16px] shadow-[0_0_0_1px_var(--hairline),0_1px_2px_rgb(0_0_0/0.04),0_16px_36px_-18px_rgb(0_0_0/0.22)] outline-none transition-shadow placeholder:text-muted-foreground/60 focus-visible:shadow-[0_0_0_1px_var(--hairline-strong),0_0_0_5px_color-mix(in_oklab,var(--foreground)_5%,transparent),0_16px_36px_-18px_rgb(0_0_0/0.22)] disabled:opacity-70",
            state.error && "shadow-[0_0_0_1px_rgb(239_68_68/0.5),0_16px_36px_-18px_rgb(0_0_0/0.22)]",
          )}
        />
        <button
          type="submit"
          disabled={pending}
          className="absolute top-2 right-2 inline-flex h-12 items-center gap-2 rounded-full bg-foreground px-5 text-[14px] font-medium text-background shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.2),0_6px_14px_-6px_rgb(0_0_0/0.35)] transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] disabled:opacity-70"
        >
          {pending ? <Spinner className="size-4" /> : null}
          {pending ? "Checking store" : "Start"}
          {!pending && <ArrowRightIcon className="size-4" />}
        </button>
      </form>

      <div className="flex min-h-5 items-center justify-between gap-4 px-5 text-[13px]">
        {state.error ? (
          <p id="store-url-error" role="alert" className="text-destructive">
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
