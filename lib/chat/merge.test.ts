import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { UNANSWERED_PAUSE, closeOpenPauses, mergeIncomingMessage } from "@/lib/chat/merge";

const PAUSES = ["reviewBrandKit"];

const pausedAssistant = (): UIMessage => ({
  id: "msg_a",
  role: "assistant",
  parts: [
    { type: "text", text: "Here is what I found." },
    {
      type: "tool-researchStore",
      toolCallId: "call_research",
      state: "output-available",
      input: {},
      output: { status: "done" },
    },
    {
      type: "tool-reviewBrandKit",
      toolCallId: "call_review",
      state: "input-available",
      input: { checkItems: [] },
    },
  ] as UIMessage["parts"],
});

describe("mergeIncomingMessage", () => {
  it("keeps only text parts of a user message", () => {
    const merged = mergeIncomingMessage(
      {
        id: "u1",
        role: "user",
        parts: [
          { type: "text", text: "Hi" },
          { type: "file", mediaType: "image/png", url: "data:," },
        ],
      } as UIMessage,
      undefined,
      PAUSES,
    );
    expect(merged).toEqual({ id: "u1", role: "user", parts: [{ type: "text", text: "Hi" }] });
  });

  it("rejects empty user messages and unknown or system messages", () => {
    expect(mergeIncomingMessage({ id: "u", role: "user", parts: [{ type: "text", text: "  " }] }, undefined, PAUSES)).toBeNull();
    expect(mergeIncomingMessage(pausedAssistant(), undefined, PAUSES)).toBeNull();
    expect(mergeIncomingMessage({ id: "s", role: "system", parts: [] }, undefined, PAUSES)).toBeNull();
  });

  it("takes the answer to an open pause and nothing else from the browser", () => {
    const stored = pausedAssistant();
    const incoming = structuredClone(stored);
    incoming.parts[0] = { type: "text", text: "I was tampered with." };
    incoming.parts[1] = { ...(incoming.parts[1] as object), output: { status: "forged" } } as UIMessage["parts"][number];
    incoming.parts[2] = {
      ...(incoming.parts[2] as object),
      state: "output-available",
      output: { decision: "confirmed", kitId: "k", kitVersion: 2, changes: [] },
    } as UIMessage["parts"][number];

    const merged = mergeIncomingMessage(incoming, stored, PAUSES)!;
    expect(merged.parts[0]).toEqual(stored.parts[0]);
    expect(merged.parts[1]).toEqual(stored.parts[1]);
    expect(merged.parts[2]).toMatchObject({
      state: "output-available",
      output: { decision: "confirmed", kitVersion: 2 },
    });
  });

  it("does not let the browser answer a server tool", () => {
    const stored = pausedAssistant();
    (stored.parts[1] as { state: string }).state = "input-available";
    const incoming = structuredClone(stored);
    incoming.parts[1] = { ...(incoming.parts[1] as object), state: "output-available", output: "x" } as UIMessage["parts"][number];
    expect(mergeIncomingMessage(incoming, stored, PAUSES)!.parts[1]).toMatchObject({ state: "input-available" });
  });
});

describe("closeOpenPauses", () => {
  it("closes an unanswered pause so every tool call has a result", () => {
    const closed = closeOpenPauses(pausedAssistant(), PAUSES)!;
    expect(closed.parts[2]).toMatchObject({ state: "output-error", errorText: UNANSWERED_PAUSE });
    expect(closed.parts[1]).toEqual(pausedAssistant().parts[1]);
  });
  it("returns null when nothing is open", () => {
    expect(closeOpenPauses({ id: "a", role: "assistant", parts: [{ type: "text", text: "Hi" }] }, PAUSES)).toBeNull();
  });
});
