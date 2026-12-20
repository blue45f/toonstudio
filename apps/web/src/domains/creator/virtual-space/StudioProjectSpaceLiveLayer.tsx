import { useEffect, useState, type FormEvent } from "react";

import { getProductionProjectByWork } from "../production-hub/production-api";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  connectStudioProjectSpaceLive,
  type StudioProjectSpaceChatMessage,
  type StudioProjectSpaceLiveClient,
  type StudioProjectSpacePeerEvent,
} from "./studio-project-space-live-client";

function mergeChat(current: readonly StudioProjectSpaceChatMessage[], incoming: readonly StudioProjectSpaceChatMessage[]) {
  const bySeq = new Map(current.map((message) => [message.seq, message]));
  for (const message of incoming) bySeq.set(message.seq, message);
  return [...bySeq.values()].sort((left, right) => left.seq - right.seq);
}

/** Joins the production project room and shows peers plus project chat. */
export function StudioProjectSpaceLiveLayer({ workId, enabled }: { readonly workId: string; readonly enabled: boolean }) {
  const bt = useBilingual("StudioProjectSpaceLiveLayer");
  const [peers, setPeers] = useState<readonly StudioProjectSpacePeerEvent[]>([]);
  const [messages, setMessages] = useState<readonly StudioProjectSpaceChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<"idle" | "ready" | "error">("idle");
  const [chatError, setChatError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [client, setClient] = useState<StudioProjectSpaceLiveClient | null>(null);

  useEffect(() => {
    if (!enabled || !workId) {
      setPeers([]);
      setMessages([]);
      setStatus("idle");
      setClient(null);
      return;
    }
    let closed = false;
    let live: StudioProjectSpaceLiveClient | null = null;
    const latest = new Map<string, StudioProjectSpacePeerEvent>();
    void (async () => {
      try {
        const project = await getProductionProjectByWork(workId);
        if (closed) return;
        live = await connectStudioProjectSpaceLive({
          projectId: project.aggregate.projectId,
          onPeer(event) {
            latest.set(event.senderConnectionId, event);
            setPeers([...latest.values()]);
          },
          onChat(message) {
            setMessages((current) => mergeChat(current, [message]));
          },
        });
        if (closed) {
          live?.close();
          return;
        }
        if (!live) {
          setStatus("error");
          return;
        }
        live.sendPresence("active");
        const replayed = await live.replayChat(0);
        if (closed) return;
        setMessages(replayed);
        setClient(live);
        setStatus("ready");
      } catch {
        if (!closed) setStatus("idle");
      }
    })();
    return () => {
      closed = true;
      live?.close();
    };
  }, [enabled, workId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || sending) return;
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    setChatError(null);
    const sent = await client.sendChat(text);
    setSending(false);
    if (!sent) {
      setChatError(bt("메시지를 보내지 못했어요. 다시 시도해 주세요.", "Could not send the message. Try again."));
      return;
    }
    setMessages((current) => mergeChat(current, [sent]));
    setDraft("");
  }

  if (!enabled || status === "idle") return null;
  if (status === "error") {
    return (
      <p className="studio-project-space-live" data-project-space-live="error" role="status">
        {bt("프로젝트 공간 연결을 확인하지 못했어요.", "Could not confirm the project space connection.")}
      </p>
    );
  }
  return (
    <section className="studio-project-space-live" data-project-space-live="ready" aria-label={bt("프로젝트 공간 채팅", "Project space chat")}>
      <p role="status">{bt(`프로젝트 공간 참가자 ${peers.length}명`, `${peers.length} people in the project space`)}</p>
      {messages.length === 0 ? (
        <p>{bt("아직 메시지가 없어요.", "No messages yet.")}</p>
      ) : (
        <ol>
          {messages.map((message) => <li key={message.seq}>{message.text}</li>)}
        </ol>
      )}
      <form onSubmit={(event) => { void submit(event); }}>
        <label>
          {bt("메시지", "Message")}
          <input
            value={draft}
            maxLength={500}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
            }}
          />
        </label>
        <button type="submit" disabled={sending || draft.trim().length === 0}>
          {sending ? bt("보내는 중", "Sending") : bt("보내기", "Send")}
        </button>
      </form>
      {chatError ? <p role="alert">{chatError}</p> : null}
    </section>
  );
}
