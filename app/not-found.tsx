import Link from "next/link";
import { Wordmark } from "@/components/logo";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center px-6">
        <Wordmark />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 pb-24 text-center">
        <p className="font-mono text-[12px] text-muted-foreground">404</p>
        <h1 className="text-xl font-semibold tracking-tight">This page doesn&apos;t exist</h1>
        <p className="text-[14px] leading-relaxed text-muted-foreground">The brand may have been removed, or the link is wrong.</p>
        <Link
          href="/"
          className="mt-3 inline-flex h-9 items-center rounded-lg bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90"
        >
          All brands
        </Link>
      </main>
    </div>
  );
}
