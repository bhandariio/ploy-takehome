import { type UIMessage, isToolUIPart } from "ai";

export const UNANSWERED_PAUSE = "The user replied in the chat instead of answering this.";

/**
 * Closes pauses left open when the user types instead of using the pause UI,
 * so the history stays valid for the model (every tool call has a result).
 * Returns null when there was nothing to close.
 */
export function closeOpenPauses<M extends UIMessage>(message: M, pauseTools: readonly string[]): M | null {
  let closed = false;
  const parts = message.parts.map((part) => {
    if (!isToolUIPart(part) || part.state !== "input-available") return part;
    if (!pauseTools.includes(part.type.replace(/^tool-/, ""))) return part;
    closed = true;
    return { ...part, state: "output-error" as const, errorText: UNANSWERED_PAUSE };
  });
  return closed ? ({ ...message, parts } as M) : null;
}

/**
 * The browser sends only the newest message. It is untrusted:
 *
 * - a user message: kept, with text parts only;
 * - an assistant message: must already be stored. Only the answers to open
 *   pauses (tools in `pauseTools`, waiting for the user) are taken from the
 *   browser; every other part comes from the database, so the client cannot
 *   rewrite what the agent said or what a server tool returned.
 *
 * Returns null when the message must be rejected.
 */
export function mergeIncomingMessage<M extends UIMessage>(
  incoming: M,
  stored: M | undefined,
  pauseTools: readonly string[],
): M | null {
  if (incoming.role === "user") {
    const parts = incoming.parts.filter((p) => p.type === "text" && p.text.trim().length > 0);
    if (parts.length === 0) return null;
    return { id: incoming.id, role: "user", parts } as M;
  }

  if (incoming.role !== "assistant" || !stored || stored.role !== "assistant") return null;

  const answers = new Map<string, M["parts"][number]>();
  for (const part of incoming.parts) {
    if (isToolUIPart(part) && (part.state === "output-available" || part.state === "output-error")) {
      answers.set(part.toolCallId, part);
    }
  }

  const parts = stored.parts.map((part) => {
    if (!isToolUIPart(part) || part.state !== "input-available") return part;
    const toolName = part.type.replace(/^tool-/, "");
    if (!pauseTools.includes(toolName)) return part;
    const answer = answers.get(part.toolCallId);
    if (!answer || !isToolUIPart(answer) || answer.type !== part.type) return part;
    return answer.state === "output-available"
      ? { ...part, state: "output-available" as const, output: answer.output }
      : { ...part, state: "output-error" as const, errorText: answer.errorText };
  });

  return { ...stored, parts } as M;
}
