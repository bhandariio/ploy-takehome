"use client";

import { useChat } from "@ai-sdk/react";
import { ArrowRightIcon, BrainIcon, RotateCcwIcon, SearchIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { AnglePicker } from "@/components/brand/angle-picker";
import { useBrand } from "@/components/brand/brand-context";
import { KitReviewCard } from "@/components/brand/kit-review-card";
import { ResearchProgress } from "@/components/brand/research-progress";
import { Button } from "@/components/ui/button";
import type { AgentUIMessage } from "@/lib/agent/tools";
import { cn } from "@/lib/utils";

function AssistantParts({ message, domain, isLatest }: { message: AgentUIMessage; domain: string; isLatest: boolean }) {
  return message.parts.map((part, i) => {
    const key = `${message.id}-${i}`;
    switch (part.type) {
      case "text":
        return part.text.trim() ? <MessageResponse key={key}>{part.text}</MessageResponse> : null;
      case "tool-researchStore":
        if (part.state === "output-error") {
          return (
            <p key={key} className="tone-danger rounded-2xl px-4 py-3 text-[13px]">
              Research stopped: {part.errorText}
            </p>
          );
        }
        return <ResearchProgress key={key} domain={domain} output={part.state === "output-available" ? part.output : undefined} />;
      case "tool-reviewBrandKit":
        if (part.state === "output-available") return <KitReviewCard key={key} state={part.state} output={part.output} />;
        if (part.state === "output-error") return <KitReviewCard key={key} state={part.state} errorText={part.errorText} />;
        if (part.state === "input-streaming" || part.state === "input-available") {
          return (
            <KitReviewCard
              key={key}
              state={part.state}
              toolCallId={part.toolCallId}
              input={part.input}
              superseded={!isLatest}
            />
          );
        }
        return null;
      case "tool-listProducts":
        return (
          <p key={key} className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <SearchIcon className="size-3.5" />
            {part.state === "output-available"
              ? `Looked through ${part.output.total} ${part.input.query ? `"${part.input.query}" ` : ""}products`
              : "Looking through the catalog"}
          </p>
        );
      case "tool-pickAngle":
        if (part.state === "output-available") return <AnglePicker key={key} state={part.state} output={part.output} />;
        if (part.state === "output-error") return <AnglePicker key={key} state={part.state} errorText={part.errorText} />;
        if (part.state === "input-streaming" || part.state === "input-available") {
          return <AnglePicker key={key} state={part.state} toolCallId={part.toolCallId} input={part.input} superseded={!isLatest} />;
        }
        return null;
      case "tool-createCampaign":
        return <CampaignCard key={key} part={part} />;
      case "tool-reviseAd":
        return <RevisionCard key={key} part={part} />;
      default:
        return null;
    }
  });
}

/** A reviseAd call: which ad is changing, and any rule saved to brand memory. */
function RevisionCard({ part }: { part: Extract<AgentUIMessage["parts"][number], { type: "tool-reviseAd" }> }) {
  const { openTab, setCampaignId } = useBrand();
  if (part.state === "output-error") {
    return (
      <p className="tone-danger rounded-2xl px-4 py-3 text-[13px]">
        Couldn&apos;t change the ad: {part.errorText}
      </p>
    );
  }
  if (part.state !== "output-available") {
    return (
      <Shimmer as="p" className="text-[13px]" duration={1.6}>
        {part.input?.mode === "edit_copy" ? "Rewriting the ad" : "Starting a new picture"}
      </Shimmer>
    );
  }
  const { output } = part;
  return (
    <div className="w-full overflow-hidden raised rounded-2xl">
      <button
        type="button"
        onClick={() => {
          setCampaignId(output.campaignId);
          openTab("ads");
        }}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[13px] transition-colors hover:bg-muted/50"
      >
        <span>
          <span className="font-medium">Ad updated to v{output.version}</span>
          <span className="text-muted-foreground">{output.mode === "edit_copy" ? " · new text, same picture" : " · new picture"}</span>
        </span>
        <ArrowRightIcon className="size-3.5 text-muted-foreground" />
      </button>
      {output.savedRule && (
        <p className="flex items-start gap-2 border-t border-border bg-muted/40 px-4 py-2.5 text-[12px] leading-relaxed">
          <BrainIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <span>
            Saved to brand memory: <span className="font-medium">{output.savedRule}</span>
          </span>
        </p>
      )}
    </div>
  );
}

function CampaignCard({ part }: { part: Extract<AgentUIMessage["parts"][number], { type: "tool-createCampaign" }> }) {
  const { openTab, setCampaignId } = useBrand();
  if (part.state === "output-error") {
    return (
      <p className="tone-danger rounded-2xl px-4 py-3 text-[13px]">
        Couldn&apos;t create the campaign: {part.errorText}
      </p>
    );
  }
  if (part.state !== "output-available") {
    return (
      <div className="raised rounded-2xl px-4 py-3">
        <Shimmer as="span" className="text-[13px]" duration={1.6}>
          Planning 3 ads
        </Shimmer>
      </div>
    );
  }
  const { output } = part;
  return (
    <div className="w-full overflow-hidden raised rounded-2xl">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <p className="truncate text-[13px] font-medium">{output.name}</p>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setCampaignId(output.campaignId);
            openTab("ads");
          }}
        >
          View ads
          <ArrowRightIcon />
        </Button>
      </div>
      <ol className="space-y-2 px-4 py-3">
        {output.ads.map((ad, i) => (
          <li key={ad.adId} className="flex gap-3 text-[13px]">
            <span className="w-4 shrink-0 text-[12px] leading-5 text-muted-foreground tabular-nums">{i + 1}</span>
            <span className="min-w-0">
              <span className="block font-medium">{ad.headline}</span>
              <span className="block text-[12px] text-muted-foreground">
                {ad.productTitle} · {ad.approach === "photo" ? "Real photo" : "Scene"}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** True when the agent is working but nothing visible has arrived yet. */
function isThinking(status: string, messages: AgentUIMessage[]): boolean {
  if (status === "submitted") return true;
  if (status !== "streaming") return false;
  const last = messages.at(-1);
  return last?.role === "assistant" && !last.parts.some((p) => (p.type === "text" ? p.text.trim() : p.type.startsWith("tool-")));
}

const REPLY_POLL_MS = 2500;
const REPLY_WAIT_MS = 120_000;

/**
 * A reply that was still being written when the page loaded (a reload during
 * research, a closed tab). The server finishes the turn regardless, so poll
 * the saved conversation until the reply appears, then show it.
 */
function useInterruptedReply(chatId: string, active: boolean, onReply: (messages: AgentUIMessage[]) => void) {
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const started = Date.now();
    const tick = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`/api/chat?id=${chatId}`, { cache: "no-store" });
        if (res.ok) {
          const { messages } = (await res.json()) as { messages: AgentUIMessage[] };
          if (!cancelled && messages.at(-1)?.role === "assistant") return onReply(messages);
        }
      } catch {
        // offline for a moment: keep waiting
      }
      if (Date.now() - started > REPLY_WAIT_MS) return void (cancelled || setGaveUp(true));
      setTimeout(tick, REPLY_POLL_MS);
    };
    void tick();
    return () => {
      cancelled = true;
    };
  }, [chatId, active, onReply]);
  return active && gaveUp;
}

export function ChatPanel() {
  const { chat, view, pendingReview, chatFocused } = useBrand();
  const { messages, sendMessage, setMessages, status, error, regenerate, stop } = useChat({ chat });
  const domain = view.brand.domain.replace(/^www\./, "");

  // Opened on a user message with no reply and nothing in flight: the reply is
  // still being written on the server (or was lost).
  const [loadedUnanswered] = useState(() => messages.at(-1)?.role === "user");
  const awaitingReply = loadedUnanswered && status === "ready" && !error && messages.at(-1)?.role === "user";
  const replyLost = useInterruptedReply(chat.id, awaitingReply, setMessages);

  // A brand opened for the first time starts researching right away.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || messages.length > 0) return;
    started.current = true;
    void sendMessage({ text: `Research ${domain}` });
  }, [messages.length, sendMessage, domain]);

  const busy = status === "submitted" || status === "streaming";

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Messages fade out under the card's rounded top edge instead of being cut. */}
      <Conversation className="min-h-0 mask-[linear-gradient(to_bottom,transparent,black_28px)]">
        <ConversationContent className={cn("gap-6 px-5 pt-6 pb-8", chatFocused && "mx-auto w-full max-w-180")}>
          {messages.map((message) =>
            message.role === "user" ? (
              <Message key={message.id} from="user">
                <MessageContent className="text-[14px] leading-relaxed group-[.is-user]:rounded-[1.25rem] group-[.is-user]:rounded-br-md group-[.is-user]:bg-muted group-[.is-user]:px-4 group-[.is-user]:py-2.5">
                  {message.parts.map((p, i) => (p.type === "text" ? <p key={i}>{p.text}</p> : null))}
                </MessageContent>
              </Message>
            ) : (
              <Message key={message.id} from="assistant" className="max-w-full">
                <MessageContent className="w-full gap-3 overflow-visible text-[14px] leading-relaxed">
                  <AssistantParts message={message} domain={domain} isLatest={message.id === messages.at(-1)?.id} />
                </MessageContent>
              </Message>
            ),
          )}

          {(isThinking(status, messages) || (awaitingReply && !replyLost)) && (
            <Shimmer className="text-[13px]" duration={1.6}>
              {awaitingReply ? "Ploy is still working on this" : "Thinking"}
            </Shimmer>
          )}

          {replyLost && (
            <div className="flex items-center justify-between gap-3 raised rounded-2xl px-4 py-2.5 text-[13px] text-muted-foreground">
              <span>That reply never arrived.</span>
              <Button variant="ghost" size="sm" onClick={() => void regenerate()}>
                <RotateCcwIcon />
                Try again
              </Button>
            </div>
          )}

          {error && !busy && (
            <div className="flex items-center justify-between gap-3 tone-danger rounded-2xl px-4 py-2.5 text-[13px]">
              <span>Ploy couldn&apos;t finish that reply.</span>
              <Button variant="ghost" size="sm" className="text-inherit hover:bg-red-500/10" onClick={() => void regenerate()}>
                <RotateCcwIcon />
                Try again
              </Button>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className={cn("shrink-0 px-3 pb-3", chatFocused && "mx-auto w-full max-w-180")}>
        <PromptInput
          onSubmit={({ text }) => {
            if (!text.trim() || busy) return;
            void sendMessage({ text: text.trim() });
          }}
          className="**:data-[slot=input-group]:rounded-[1.25rem] **:data-[slot=input-group]:border-transparent **:data-[slot=input-group]:bg-muted/70 **:data-[slot=input-group]:transition-[background-color,box-shadow] **:data-[slot=input-group]:has-[[data-slot=input-group-control]:focus-visible]:bg-background **:data-[slot=input-group]:has-[[data-slot=input-group-control]:focus-visible]:shadow-[0_0_0_1px_var(--hairline-strong),0_8px_24px_-12px_rgb(0_0_0/0.18)] **:data-[slot=input-group]:has-[[data-slot=input-group-control]:focus-visible]:ring-0"
        >
          <PromptInputBody>
            <PromptInputTextarea
              placeholder={pendingReview ? "Ask about the brand kit, or confirm it above" : "Message Ploy"}
              className="min-h-11 text-[14px]"
            />
          </PromptInputBody>
          <PromptInputFooter className="justify-end">
            <PromptInputSubmit status={status} onStop={() => void stop()} className="size-8 rounded-full" />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  );
}
