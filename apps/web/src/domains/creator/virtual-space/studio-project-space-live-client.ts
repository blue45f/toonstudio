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

export interface StudioProjectSpaceLiveClient {
  readonly projectId: string;
  sendCursor(x: number, y: number): boolean;
  sendPresence(state: "active" | "idle" | "away"): boolean;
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
    close() {
      socket.emit("studio:project-space:leave");
      socket.off("studio:project-space:peer", onPeer);
      socket.disconnect();
    },
  };
}
