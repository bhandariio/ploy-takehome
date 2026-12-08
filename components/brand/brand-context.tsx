"use client";

import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { useRouter, useSearchParams } from "next/navigation";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { type ConfirmKitResponse, confirmBrandKit, markBrandOpened } from "@/app/actions";
import type { PickAngleOutput, ReviewBrandKitInput } from "@/lib/agent/schemas";
import type { AgentUIMessage } from "@/lib/agent/tools";
import type { BrandView } from "@/lib/brands/view";
import type { LogoTone } from "@/lib/creative/logo-tone";
import { type KitChange, type KitValues, diffKit } from "@/lib/kit/model";

export const TABS = ["kit", "ads", "memory"] as const;
export type Tab = (typeof TABS)[number];
export type Pane = "chat" | "workspace";

type PendingReview = { toolCallId: string; input: ReviewBrandKitInput };

/** The kit as the user is editing it, tied to the version it started from. */
type KitDraft = { kitId: string; values: KitValues; logoUrl: string | null; logoTone: LogoTone };
/** A newly uploaded logo for the draft. */
type DraftLogo = { url: string; tone: LogoTone };

type BrandContextValue = {
  view: BrandView;
  chat: Chat<AgentUIMessage>;
  tab: Tab;
  setTab: (tab: Tab) => void;
  /** Shows a workspace tab because the user asked to see it: on phones this also leaves the chat pane. */
  openTab: (tab: Tab) => void;
  /** Which pane a phone shows; on wide screens both are visible. */
  pane: Pane;
  setPane: (pane: Pane) => void;
  chatFocused: boolean;
  setChatFocused: (focused: boolean) => void;
  /** The agent is paused on reviewBrandKit until the kit is confirmed. */
  pendingReview: PendingReview | null;

  draft: KitDraft | null;
  updateDraft: (values: KitValues, logo?: DraftLogo) => void;
  discardDraft: () => void;
  /** Unsaved changes against the saved kit. */
  draftChanges: KitChange[];
  /** Saves the draft (or confirms the kit as-is) and answers a pending review. */
  confirmKit: () => void;
  confirming: boolean;
  confirmError: string | null;

  /** Answers the pickAngle pause; the agent then creates the campaign. */
  answerAngle: (toolCallId: string, output: PickAngleOutput) => void;
  /** Campaign shown in the Ads tab (?campaign=), defaulting to the newest. */
  campaignId: string | null;
  /** Changes whenever a tool call settles; data views refetch on it. */
  dataVersion: string;
  setCampaignId: (id: string) => void;
};

const BrandContext = createContext<BrandContextValue | null>(null);

export function useBrand(): BrandContextValue {
  const value = use(BrandContext);
  if (!value) throw new Error("useBrand must be used inside <BrandProvider>");
  return value;
}

/** The open reviewBrandKit pause, if the agent's latest message is waiting on one. */
function findPendingReview(messages: AgentUIMessage[]): PendingReview | null {
  const last = messages.at(-1);
  if (last?.role !== "assistant") return null;
  for (const part of last.parts) {
    if (part.type === "tool-reviewBrandKit" && part.state === "input-available") {
      return { toolCallId: part.toolCallId, input: part.input };
    }
  }
  return null;
}

/** Campaign ids created or revised in this chat, oldest first. */
function createdCampaigns(messages: AgentUIMessage[]): string[] {
  const ids: string[] = [];
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.type === "tool-createCampaign" && p.state === "output-available") ids.push(p.output.campaignId);
      // A revised ad: show its campaign while the new version renders.
      if (p.type === "tool-reviseAd" && p.state === "output-available") ids.push(p.output.campaignId);
    }
  }
  return ids;
}

/** Ids of tool calls with a final result; a change means server data moved. */
function settledToolCalls(messages: AgentUIMessage[]): string {
  const ids: string[] = [];
  for (const m of messages) {
    for (const p of m.parts) {
      if (isToolUIPart(p) && p.state === "output-available" && !p.preliminary) ids.push(p.toolCallId);
    }
  }
  return ids.join(",");
}

export function BrandProvider({
  view,
  chatId,
  initialMessages,
  children,
}: {
  view: BrandView;
  chatId: string;
  initialMessages: AgentUIMessage[];
  children: React.ReactNode;
}) {
  const router = useRouter();

  // Recent brands on the landing page are ordered by when they were last opened.
  const brandId = view.brand.id;
  useEffect(() => {
    void markBrandOpened(brandId);
  }, [brandId]);

  const [chat] = useState(
    () =>
      new Chat<AgentUIMessage>({
        id: chatId,
        messages: initialMessages,
        transport: new DefaultChatTransport({
          api: "/api/chat",
          // The server owns the history; send only the newest message.
          prepareSendMessagesRequest: ({ id, messages }) => ({ body: { id, message: messages.at(-1) } }),
        }),
        // Resume the agent as soon as a pause (reviewBrandKit) is answered.
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
      }),
  );
  // The provider only needs pause and tool-completion state, not every token:
  // throttled so the workspace does not re-render while text streams.
  const { messages, addToolOutput } = useChat({ chat, throttle: 250 });

  // Tab and chat focus live in the URL (?tab=ads&focus=chat). history.replaceState
  // updates useSearchParams without a server round trip.
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: Tab = TABS.includes(tabParam as Tab) ? (tabParam as Tab) : "kit";
  const chatFocused = searchParams.get("focus") === "chat";

  const writeUrl = useCallback((changes: Record<string, string | null>) => {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    window.history.replaceState(null, "", url);
  }, []);
  const setTab = useCallback((next: Tab) => writeUrl({ tab: next === "kit" ? null : next, focus: null }), [writeUrl]);
  const setChatFocused = useCallback((focused: boolean) => writeUrl({ focus: focused ? "chat" : null }), [writeUrl]);
  const [pane, setPane] = useState<Pane>("chat");
  const openTab = useCallback(
    (next: Tab) => {
      setTab(next);
      setPane("workspace");
    },
    [setTab],
  );
  const campaignParam = searchParams.get("campaign");
  // The URL wins even before the refreshed campaign list includes a brand-new campaign.
  const campaignId = campaignParam ?? view.campaigns[0]?.id ?? null;
  const setCampaignId = useCallback((id: string) => writeUrl({ campaign: id }), [writeUrl]);

  const pendingReview = findPendingReview(messages);

  // A draft belongs to one kit version; when the saved kit moves on (a new
  // version, a refresh), the draft starts over from it.
  const [edited, setEdited] = useState<KitDraft | null>(null);
  const savedKit = view.kit;
  const draft = useMemo<KitDraft | null>(() => {
    if (!savedKit) return null;
    if (edited && edited.kitId === savedKit.id) return edited;
    return { kitId: savedKit.id, values: savedKit.values, logoUrl: savedKit.logoUrl, logoTone: savedKit.logoTone };
  }, [savedKit, edited]);
  const draftChanges = useMemo(() => (savedKit && draft ? diffKit(savedKit.values, draft.values) : []), [savedKit, draft]);

  const updateDraft = useCallback(
    (values: KitValues, logo?: DraftLogo) => {
      if (!savedKit) return;
      setEdited((prev) => {
        const base = prev?.kitId === savedKit.id ? prev : { logoUrl: savedKit.logoUrl, logoTone: savedKit.logoTone };
        return {
          kitId: savedKit.id,
          values,
          logoUrl: logo ? logo.url : base.logoUrl,
          logoTone: logo ? logo.tone : base.logoTone,
        };
      });
    },
    [savedKit],
  );
  const discardDraft = useCallback(() => setEdited(null), []);

  const [confirming, startConfirm] = useTransition();
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const confirmKit = useCallback(() => {
    if (!savedKit || !draft) return;
    setConfirmError(null);
    startConfirm(async () => {
      const result: ConfirmKitResponse = await confirmBrandKit({
        brandId: view.brand.id,
        baseKitId: savedKit.id,
        values: draft.values,
      });
      if (!result.ok) {
        setConfirmError(result.error);
        if (result.conflict) router.refresh();
        return;
      }
      setEdited(null);
      if (pendingReview) {
        void addToolOutput({
          tool: "reviewBrandKit",
          toolCallId: pendingReview.toolCallId,
          output: {
            decision: result.changes.length > 0 ? "edited" : "confirmed",
            kitId: result.kitId,
            kitVersion: result.kitVersion,
            changes: result.changes,
          },
        });
      }
      router.refresh();
    });
  }, [savedKit, draft, view.brand.id, pendingReview, addToolOutput, router]);

  const answerAngle = useCallback(
    (toolCallId: string, output: PickAngleOutput) => void addToolOutput({ tool: "pickAngle", toolCallId, output }),
    [addToolOutput],
  );

  // When a tool finishes (research wrote a kit, a review was answered), reload
  // the server data the workspace shows.
  const settled = settledToolCalls(messages);
  const lastSettled = useRef(settled);
  useEffect(() => {
    if (settled !== lastSettled.current) {
      lastSettled.current = settled;
      router.refresh();
    }
  }, [settled, router]);

  // A campaign created in this session: show its ads as they render.
  // Keyed by count as well as id: revising the same campaign again must still switch to it.
  const campaigns = createdCampaigns(messages);
  const newestCreated = campaigns.length ? `${campaigns.length}:${campaigns.at(-1)}` : null;
  const lastCreated = useRef(newestCreated);
  useEffect(() => {
    if (newestCreated && newestCreated !== lastCreated.current) {
      lastCreated.current = newestCreated;
      writeUrl({ tab: "ads", campaign: newestCreated.slice(newestCreated.indexOf(":") + 1), focus: null });
    }
  }, [newestCreated, writeUrl]);

  const value: BrandContextValue = {
    view,
    chat,
    tab,
    setTab,
    openTab,
    pane,
    setPane,
    chatFocused,
    setChatFocused,
    pendingReview,
    draft,
    updateDraft,
    discardDraft,
    draftChanges,
    confirmKit,
    confirming,
    confirmError,
    answerAngle,
    campaignId,
    setCampaignId,
    dataVersion: settled,
  };

  return <BrandContext value={value}>{children}</BrandContext>;
}
