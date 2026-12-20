import { createSocketAtEndpoint, type StudioLiveSocketLike } from "../live/studio-live-socket-connection-factory";
import { runtimeSocketEndpoint } from "../live/studio-live-socket-endpoint";
import { requestStudioLiveAuthTicket } from "../live/studio-live-auth-ticket-client";

export interface StudioProjectSpacePeerEvent {
  readonly projectId: string;
  readonly senderConnectionId: string;
  readonly payload:
    | { readonly kind: "presence"; readonly state: "active" | "idle" | "away" }
    | { readonly kind: "cursor"; readonly x: number; readonly y: number };
}

export interface StudioProjectSpaceChatMessage {
  readonly seq: number;
  readonly senderConnectionId: string;
  readonly text: string;
  readonly sentAt: string;
}

export interface StudioProjectSpaceLiveClient {
  readonly projectId: string;
  sendCursor(x: number, y: number): boolean;
  sendPresence(state: "active" | "idle" | "away"): boolean;
  sendChat(text: string): Promise<StudioProjectSpaceChatMessage | null>;
  replayChat(after?: number): Promise<readonly StudioProjectSpaceChatMessage[]>;
  close(): void;
}

function clientInstanceId(): string {
  const key = "toonstudio:project-space-client";
  try {
    const existing = globalThis.sessionStorage?.getItem(key);
    if (existing && existing.length <= 160) return existing;
    const created = globalThis.crypto.randomUUID();
    globalThis.sessionStorage?.setItem(key, created);
    return created;
  } catch {
    return globalThis.crypto.randomUUID();
  }
}

function parsePeerEvent(value: unknown, projectId: string): StudioProjectSpacePeerEvent | null {
  if (!value || typeof value !== "object") return null;
  const event = value as { subject?: { kind?: string; projectId?: string }; senderConnectionId?: string; payload?: StudioProjectSpacePeerEvent["payload"] };
  if (event.subject?.kind !== "project-space" || event.subject.projectId !== projectId) return null;
  if (typeof event.senderConnectionId !== "string" || !event.payload || typeof event.payload !== "object") return null;
  if (event.payload.kind === "presence" && (event.payload.state === "active" || event.payload.state === "idle" || event.payload.state === "away")) {
    return { projectId, senderConnectionId: event.senderConnectionId, payload: event.payload };
  }
  if (event.payload.kind === "cursor" && Number.isFinite(event.payload.x) && Number.isFinite(event.payload.y)) {
    return { projectId, senderConnectionId: event.senderConnectionId, payload: event.payload };
  }
  return null;
}

export async function connectStudioProjectSpaceLive(input: {
  readonly projectId: string;
  readonly onPeer: (event: StudioProjectSpacePeerEvent) => void;
  readonly onChat?: (message: StudioProjectSpaceChatMessage) => void;
  readonly createSocket?: (sessionToken: string) => StudioLiveSocketLike;
  readonly requestTicket?: typeof requestStudioLiveAuthTicket;
}): Promise<StudioProjectSpaceLiveClient | null> {
  const endpoint = runtimeSocketEndpoint();
  if (!endpoint && !input.createSocket) return null;
  const ticket = await (input.requestTicket ?? requestStudioLiveAuthTicket)();
  const socket = input.createSocket
    ? input.createSocket(ticket.ticket)
    : createSocketAtEndpoint(endpoint!, { sessionToken: ticket.ticket });
  const subject = { kind: "project-space" as const, projectId: input.projectId };
  const onPeer = (value: unknown) => {
    const event = parsePeerEvent(value, input.projectId);
    if (event) input.onPeer(event);
  };
  socket.on("studio:project-space:peer", onPeer);
  const onChat = (value: unknown) => {
    if (!input.onChat || !value || typeof value !== "object") return;
    const event = value as { subject?: { kind?: string; projectId?: string }; message?: StudioProjectSpaceChatMessage };
    if (event.subject?.kind !== "project-space" || event.subject.projectId !== input.projectId || !event.message) return;
    if (typeof event.message.seq !== "number" || typeof event.message.text !== "string" || typeof event.message.senderConnectionId !== "string") return;
    input.onChat(event.message);
  };
  socket.on("studio:project-space:chat", onChat);
  await new Promise<void>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => reject(new Error("project-space-connect-timeout")), 8_000);
    socket.on("connect", () => { globalThis.clearTimeout(timer); resolve(); });
    socket.on("connect_error", () => { globalThis.clearTimeout(timer); reject(new Error("project-space-connect-failed")); });
    socket.connect();
  });
  const joined = await new Promise<boolean>((resolve) => {
    socket.emit("studio:project-space:join", { subject, clientInstanceId: clientInstanceId() }, (ack: { ok?: boolean; data?: { joined?: boolean } }) => {
      resolve(ack?.ok === true && ack.data?.joined === true);
    });
  });
  if (!joined) {
    socket.off("studio:project-space:peer", onPeer);
    socket.off("studio:project-space:chat", onChat);
    socket.disconnect();
    return null;
  }
  const send = (payload: StudioProjectSpacePeerEvent["payload"]) => {
    if (!socket.connected) return false;
    socket.emit("studio:project-space:peer", { subject, payload });
    return true;
  };
  return {
    projectId: input.projectId,
    sendCursor: (x, y) => send({ kind: "cursor", x, y }),
    sendPresence: (state) => send({ kind: "presence", state }),
    sendChat(text) {
      const trimmed = text.trim();
      if (!socket.connected || !trimmed) return Promise.resolve(null);
      return new Promise((resolve) => {
        socket.emit("studio:project-space:chat", {
          subject,
          clientMessageId: globalThis.crypto.randomUUID().replaceAll("-", "").slice(0, 32),
          text: trimmed,
        }, (ack: { ok?: boolean; data?: StudioProjectSpaceChatMessage }) => {
          resolve(ack?.ok === true && ack.data ? ack.data : null);
        });
      });
    },
    replayChat(after = 0) {
      if (!socket.connected) return Promise.resolve([]);
      return new Promise((resolve) => {
        socket.emit("studio:project-space:chat:replay", { subject, after }, (ack: { ok?: boolean; data?: { messages?: StudioProjectSpaceChatMessage[] } }) => {
          resolve(ack?.ok === true && Array.isArray(ack.data?.messages) ? ack.data.messages : []);
        });
      });
    },
    close() {
      socket.emit("studio:project-space:leave");
      socket.off("studio:project-space:peer", onPeer);
      socket.off("studio:project-space:chat", onChat);
      socket.disconnect();
    },
  };
}
