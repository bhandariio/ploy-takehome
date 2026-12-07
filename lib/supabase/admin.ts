import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

export type Db = SupabaseClient<Database>;

let client: Db | undefined;

/**
 * Server-only Supabase client using the secret key. Bypasses RLS, so it must
 * never be imported from a Client Component. All writes (brand kits,
 * campaigns, ads, storage uploads) go through this client.
 */
export function supabaseAdmin(): Db {
  if (client) return client;
  const env = serverEnv();
  client = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
