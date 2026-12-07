import type { UIMessage } from "ai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getOrCreateBrandChat, loadMessages, saveMessages } from "@/lib/chat/store";
import { createTestBrand, localDb } from "@/test/db";

const db = localDb();
let brandId: string;
let cleanup: () => Promise<void>;
beforeAll(async () => ({ brand: { id: brandId }, cleanup } = await createTestBrand(db)));
afterAll(() => cleanup());

const text = (id: string, role: "user" | "assistant", t: string): UIMessage => ({ id, role, parts: [{ type: "text", text: t }] });

describe("chat store", () => {
  it("creates one chat per brand and reuses it", async () => {
    const first = await getOrCreateBrandChat(brandId, { db });
    const second = await getOrCreateBrandChat(brandId, { db });
    expect(second.id).toBe(first.id);
    expect(first.brand_id).toBe(brandId);
  });

  it("keeps messages in the order they were saved", async () => {
    const chat = await getOrCreateBrandChat(brandId, { db });
    await saveMessages(chat.id, [text("u1", "user", "Research loopycases.com"), text("a1", "assistant", "On it.")], { db });
    await saveMessages(chat.id, [text("u2", "user", "Thanks")], { db });
    expect((await loadMessages(chat.id, { db })).map((m) => m.id)).toEqual(["u1", "a1", "u2"]);
  });

  it("updates a message saved twice in place instead of duplicating it", async () => {
    const chat = await getOrCreateBrandChat(brandId, { db });
    await saveMessages(chat.id, [text("a1", "assistant", "On it. Done.")], { db });
    const messages = await loadMessages(chat.id, { db });
    expect(messages.map((m) => m.id)).toEqual(["u1", "a1", "u2"]);
    expect(messages[1].parts).toEqual([{ type: "text", text: "On it. Done." }]);
  });
});
