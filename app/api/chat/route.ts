import {
  TypeValidationError,
  consumeStream,
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
} from "ai";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { buildSystemPrompt } from "@/lib/agent/prompt";
import { PAUSE_TOOLS } from "@/lib/agent/schemas";
import { type AgentUIMessage, createTools } from "@/lib/agent/tools";
import { models } from "@/lib/ai/models";
import { BRAND_LIST_TAG, getBrandView, toAgentState } from "@/lib/brands/view";
import { listRecentAds } from "@/lib/campaigns/view";
import { closeOpenPauses, mergeIncomingMessage } from "@/lib/chat/merge";
import { getChat, loadMessages, saveMessages } from "@/lib/chat/store";

// Research alone takes 20 to 40 seconds; leave room for the agent's turns around it.
export const maxDuration = 300;

const requestSchema = z.object({
  id: z.uuid(),
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.enum(["user", "assistant"]),
    parts: z.array(z.record(z.string(), z.unknown())).max(200),
    metadata: z.unknown().optional(),
  }),
});

const generateMessageId = createIdGenerator({ prefix: "msg", size: 16 });

function errorText(error: unknown): string {
  console.error("[chat] stream error:", error);
  return "Something went wrong on our side. Try sending your message again.";
}

/**
 * The saved conversation. A page reloaded mid-turn polls this: the turn keeps
 * running on the server (consumeStream) and its reply lands here when done.
 */
export async function GET(req: Request) {
  const chatId = z.uuid().safeParse(new URL(req.url).searchParams.get("id"));
  if (!chatId.success) return Response.json({ error: "Invalid chat id" }, { status: 400 });
  const chat = await getChat(chatId.data);
  if (!chat) return Response.json({ error: "Chat not found" }, { status: 404 });
  const messages = await loadMessages<AgentUIMessage>(chat.id);
  return Response.json({ messages }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const parsed = requestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const { id: chatId } = parsed.data;
  const incoming = parsed.data.message as unknown as AgentUIMessage;

  const chat = await getChat(chatId);
  if (!chat) return Response.json({ error: "Chat not found" }, { status: 404 });

  const [view, history, ads] = await Promise.all([
    getBrandView(chat.brand_id),
    loadMessages<AgentUIMessage>(chatId),
    listRecentAds(chat.brand_id),
  ]);
  if (!view) return Response.json({ error: "Brand not found" }, { status: 404 });

  const storedIndex = history.findIndex((m) => m.id === incoming.id);
  const merged = mergeIncomingMessage(incoming, storedIndex >= 0 ? history[storedIndex] : undefined, PAUSE_TOOLS);
  if (!merged) return Response.json({ error: "Message rejected" }, { status: 400 });

  // A known id replaces its stored version in place (e.g. a pause that was answered).
  let messages = storedIndex >= 0 ? history.map((m, i) => (i === storedIndex ? merged : m)) : [...history, merged];
  const toSave: AgentUIMessage[] = [merged];

  // The user typed while a pause was open: close it so every tool call has a result.
  if (merged.role === "user" && storedIndex < 0) {
    const previous = history.at(-1);
    const closed = previous ? closeOpenPauses(previous, PAUSE_TOOLS) : null;
    if (closed) {
      messages = [...history.slice(0, -1), closed, merged];
      toSave.unshift(closed);
    }
  }

  const tools = createTools({
    brandId: chat.brand_id,
    chatId,
    // Expired at once (not stale-while-revalidate), so home never shows an old status.
    // Next.js applies revalidations made while the response streams when it closes.
    onBrandChanged: () => revalidateTag(BRAND_LIST_TAG, { expire: 0 }),
  });
  let validated: AgentUIMessage[];
  try {
    validated = await validateUIMessages<AgentUIMessage>({ messages, tools });
  } catch (error) {
    if (error instanceof TypeValidationError) return Response.json({ error: "Invalid message" }, { status: 400 });
    throw error;
  }

  // Saved before the model runs, so a failed turn never loses what the user said.
  await saveMessages(chatId, toSave);

  const result = streamText({
    model: models.chat,
    system: buildSystemPrompt(toAgentState(view, ads)),
    messages: await convertToModelMessages(validated),
    tools,
    stopWhen: isStepCount(8),
  });

  return createUIMessageStreamResponse({
    // The server reads the whole stream itself, so the turn finishes and onEnd
    // saves the reply even if the browser reloads or closes mid-turn. (Draining
    // only the model stream, result.consumeStream(), does not: the UI message
    // stream that saves the reply is cancelled with the request.)
    consumeSseStream: consumeStream,
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: validated,
      generateMessageId,
      onError: errorText,
      // Tool errors reach the UI exactly as the model saw them. Redacting them
      // would make the saved history differ from what the model received, and
      // Anthropic models with preserved thinking reject that history on the
      // next turn. Our tools' errors are written for people anyway.
      redactToolErrors: false,
      onEnd: async ({ responseMessage }) => {
        try {
          await saveMessages(chatId, [responseMessage]);
        } catch (error) {
          console.error(`[chat] could not save the response for chat ${chatId}:`, error);
        }
      },
    }),
  });
}
