import Link from "next/link";
import { Wordmark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center justify-between px-6 sm:px-8">
        <Wordmark />
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
        <p className="text-[72px] leading-none font-medium tracking-tighter text-muted-foreground/40">404</p>
        <h1 className="mt-5 text-[26px] font-medium tracking-[-0.03em]">This page doesn&apos;t exist</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">The brand may have been removed, or the link is wrong.</p>
        <Button asChild size="lg" className="mt-8">
          <Link href="/">All brands</Link>
        </Button>
      </main>
    </div>
  );
}
