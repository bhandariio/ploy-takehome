import "server-only";
import Firecrawl from "firecrawl";
import { serverEnv } from "@/lib/env";

let client: Firecrawl | undefined;

export function firecrawl(): Firecrawl {
  if (client) return client;
  client = new Firecrawl({ apiKey: serverEnv().FIRECRAWL_API_KEY });
  return client;
}
