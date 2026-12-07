import "server-only";
import type { UIMessage } from "ai";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

/**
 * Chats and their UI messages. Messages are keyed by (chat_id, id) with the
 * AI SDK's own message ids, so saving the same message twice (a retried
 * request, a tool result added to an existing assistant message) updates it
 * in place instead of duplicating it. `seq` keeps insertion order.
 */

export type Chat = { id: string; brand_id: string; title: string | null };

/** The brand's most recent chat, created on first use. */
export async function getOrCreateBrandChat(brandId: string, { db = supabaseAdmin() }: { db?: Db } = {}): Promise<Chat> {
  const { data: existing, error } = await db
    .from("chats")
    .select("id, brand_id, title")
    .eq("brand_id", brandId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (existing) return existing;

  const { data: created, error: insertError } = await db
    .from("chats")
    .insert({ brand_id: brandId })
    .select("id, brand_id, title")
    .single();
  if (insertError) throw insertError;
  return created;
}

export async function getChat(chatId: string, { db = supabaseAdmin() }: { db?: Db } = {}): Promise<Chat | null> {
  const { data, error } = await db.from("chats").select("id, brand_id, title").eq("id", chatId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function loadMessages<M extends UIMessage = UIMessage>(
  chatId: string,
  { db = supabaseAdmin() }: { db?: Db } = {},
): Promise<M[]> {
  const { data, error } = await db
    .from("messages")
    .select("id, role, parts, metadata")
    .eq("chat_id", chatId)
    .order("seq", { ascending: true });
  if (error) throw error;
  return data.map(
    (row) =>
      ({
        id: row.id,
        role: row.role,
        parts: row.parts,
        ...(row.metadata != null && { metadata: row.metadata }),
      }) as M,
  );
}

/** Inserts new messages and updates existing ones, in the given order. */
export async function saveMessages(
  chatId: string,
  messages: UIMessage[],
  { db = supabaseAdmin() }: { db?: Db } = {},
): Promise<void> {
  if (messages.length === 0) return;
  const rows = messages.map((m) => ({
    chat_id: chatId,
    id: m.id,
    role: m.role,
    parts: m.parts as unknown as NonNullable<Json>,
    metadata: (m.metadata ?? null) as Json,
  }));
  // One row at a time so `seq` (assigned on insert) follows message order.
  for (const row of rows) {
    const { error } = await db.from("messages").upsert(row, { onConflict: "chat_id,id" });
    if (error) throw error;
  }
  const { error } = await db.from("chats").update({ updated_at: new Date().toISOString() }).eq("id", chatId);
  if (error) throw error;
}
