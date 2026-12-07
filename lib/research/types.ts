import type { LanguageModel } from "ai";
import type { ScrapeClient } from "@/lib/adapters/firecrawl";
import type { FetchLike } from "@/lib/http";
import type { Db } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

export type Brand = Database["public"]["Tables"]["brands"]["Row"];
export type BrandKit = Database["public"]["Tables"]["brand_kits"]["Row"];
export type BrandStatus = "pending" | "ingesting" | "researching" | "needs_review" | "ready" | "failed";

/** External dependencies, injectable for tests. Defaults are the real services. */
export type ResearchDeps = {
  db?: Db;
  /** Store JSON and image downloads. */
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  firecrawl?: ScrapeClient;
  /** Overrides models.research. */
  model?: LanguageModel;
};

export class UnsupportedStoreError extends Error {
  constructor(readonly url: string) {
    super(`${url} is not a Shopify store. Only Shopify stores are supported right now.`);
    this.name = "UnsupportedStoreError";
  }
}
