import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

let client: SupabaseClient<Database> | undefined;

/**
 * Browser Supabase client using the publishable key. Subject to RLS; intended
 * for read-only use such as realtime status updates.
 */
export function supabaseBrowser(): SupabaseClient<Database> {
  if (client) return client;
  client = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
  return client;
}
