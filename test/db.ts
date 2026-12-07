import { createClient } from "@supabase/supabase-js";
import { inject } from "vitest";
import type { Db } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { DEMO_WORKSPACE_ID } from "@/lib/workspace";

/** Secret-key client for the local stack (integration tests only). */
export function localDb(): Db {
  const { url, secretKey } = inject("supabase");
  return createClient<Database>(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Publishable-key client: what a browser gets. */
export function localPublicDb() {
  const { url, publishableKey } = inject("supabase");
  return createClient<Database>(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

const ASSET_KINDS = ["logo", "product_image", "site_image", "background", "render", "upload"];

async function removeBrandFiles(db: Db, brandId: string) {
  for (const kind of ASSET_KINDS) {
    const { data: files } = await db.storage.from("assets").list(`${brandId}/${kind}`);
    if (files?.length) await db.storage.from("assets").remove(files.map((f) => `${brandId}/${kind}/${f.name}`));
  }
}

/** An isolated workspace, so brand domains (e.g. www.loopycases.com) never collide across tests. */
export async function createTestWorkspace(db: Db) {
  const { data, error } = await db.from("workspaces").insert({ name: "test" }).select().single();
  if (error) throw error;
  const cleanup = async () => {
    const { data: brands } = await db.from("brands").select("id").eq("workspace_id", data.id);
    for (const b of brands ?? []) await removeBrandFiles(db, b.id);
    const { error: delError } = await db.from("workspaces").delete().eq("id", data.id);
    if (delError) throw delError;
  };
  return { workspaceId: data.id, cleanup };
}

/** A throwaway brand in the demo workspace; `cleanup` deletes it and its files. */
export async function createTestBrand(db: Db) {
  const domain = `test-${crypto.randomUUID()}.example`;
  const { data, error } = await db
    .from("brands")
    .insert({ workspace_id: DEMO_WORKSPACE_ID, store_url: `https://${domain}`, domain })
    .select()
    .single();
  if (error) throw error;

  const cleanup = async () => {
    await removeBrandFiles(db, data.id);
    const { error: delError } = await db.from("brands").delete().eq("id", data.id);
    if (delError) throw delError;
  };
  return { brand: data, cleanup };
}
