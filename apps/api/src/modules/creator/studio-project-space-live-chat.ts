import { z } from "zod";

import { StudioProjectSpaceSubjectSchema } from "./studio-project-space-authority";
import { authorizeStudioProjectSpaceEvent } from "./studio-project-space-gateway-scope";
import type { StudioProjectSpaceLiveHost, StudioProjectSpaceLiveSession } from "./studio-project-space-live-gateway";
import type { StudioLiveSocket } from "./studio-live.protocol";

const sendSchema = z.object({
  subject: StudioProjectSpaceSubjectSchema,
  clientMessageId: z.string().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/u),
  text: z.string().trim().min(1).max(500),
}).strict();
const replaySchema = z.object({
  subject: StudioProjectSpaceSubjectSchema,
  after: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
}).strict();

export interface StudioProjectSpaceChatMessage {
  readonly seq: number;
  readonly senderConnectionId: string;
  readonly text: string;
  readonly sentAt: string;
}

export interface StudioProjectSpaceChatReplay {
  readonly messages: readonly StudioProjectSpaceChatMessage[];
  readonly latest: number;
  readonly missingOlder: boolean;
}

interface ChatRoom {
  latest: number;
  readonly entries: Array<{
    readonly dedupeKey: string;
    readonly message: StudioProjectSpaceChatMessage;
  }>;
}

const MAX_ROOMS = 32;
const MAX_MESSAGES_PER_ROOM = 100;
const CHAT_WINDOW_MS = 10_000;
const CHAT_WINDOW_LIMIT = 20;

export function createStudioProjectSpaceChatJournal() {
  return new Map<string, ChatRoom>();
}

function roomFor(journal: Map<string, ChatRoom>, documentKey: string): ChatRoom | null {
  const existing = journal.get(documentKey);
  if (existing) return existing;
  if (journal.size >= MAX_ROOMS) return null;
  const created: ChatRoom = { latest: 0, entries: [] };
  journal.set(documentKey, created);
  return created;
}

function replayRoom(room: ChatRoom | undefined, after: number): StudioProjectSpaceChatReplay {
  if (!room) return { messages: [], latest: 0, missingOlder: after > 0 };
  const earliest = room.entries[0]?.message.seq ?? 1;
  return {
    messages: room.entries.map((entry) => entry.message).filter((message) => message.seq > after),
    latest: room.latest,
    missingOlder: after > room.latest || after + 1 < earliest,
  };
}

function withinRateLimit(session: StudioProjectSpaceLiveSession, now: number): boolean {
  const recent = session.chatSentAt.filter((sentAt) => now - sentAt < CHAT_WINDOW_MS);
  session.chatSentAt.length = 0;
  session.chatSentAt.push(...recent);
  if (session.chatSentAt.length >= CHAT_WINDOW_LIMIT) return false;
  session.chatSentAt.push(now);
  return true;
}

export async function sendStudioProjectSpaceChat(
  host: StudioProjectSpaceLiveHost,
  client: StudioLiveSocket,
  body: unknown,
): Promise<StudioProjectSpaceChatMessage | null> {
  const parsed = sendSchema.safeParse(body);
  const session = host.sessions.get(client.id);
  if (!parsed.success || !session || !withinRateLimit(session, Date.now())) return null;
  let delivered: StudioProjectSpaceChatMessage | null = null;
  const authorized = await authorizeStudioProjectSpaceEvent({
    scope: session.scope,
    subject: parsed.data.subject,
    event: "chat:send",
    auth: session.auth,
    adapter: session.adapter,
    isCurrentScope: () => host.sessions.get(client.id)?.scope === session.scope,
    dispatch(roomKey) {
      const room = roomFor(host.chats, session.scope.authority.documentKey);
      if (!room) return;
      const dedupeKey = JSON.stringify([session.scope.session.userId, parsed.data.clientMessageId]);
      const previous = room.entries.find((entry) => entry.dedupeKey === dedupeKey);
      if (previous) {
        delivered = previous.message.text === parsed.data.text ? previous.message : null;
        return;
      }
      if (room.latest >= Number.MAX_SAFE_INTEGER) return;
      const message = Object.freeze({
        seq: ++room.latest,
        senderConnectionId: session.scope.claim.connectionId,
        text: parsed.data.text,
        sentAt: new Date().toISOString(),
      });
      room.entries.push({ dedupeKey, message });
      if (room.entries.length > MAX_MESSAGES_PER_ROOM) room.entries.shift();
      delivered = message;
      client.to(roomKey).emit("studio:project-space:chat", {
        subject: session.scope.subject,
        message,
      });
    },
  });
  return authorized ? delivered : null;
}

export async function replayStudioProjectSpaceChat(
  host: StudioProjectSpaceLiveHost,
  client: StudioLiveSocket,
  body: unknown,
): Promise<StudioProjectSpaceChatReplay | null> {
  const parsed = replaySchema.safeParse(body);
  const session = host.sessions.get(client.id);
  if (!parsed.success || !session) return null;
  let replay: StudioProjectSpaceChatReplay | null = null;
  const authorized = await authorizeStudioProjectSpaceEvent({
    scope: session.scope,
    subject: parsed.data.subject,
    event: "chat:read",
    auth: session.auth,
    adapter: session.adapter,
    isCurrentScope: () => host.sessions.get(client.id)?.scope === session.scope,
    dispatch() {
      replay = replayRoom(host.chats.get(session.scope.authority.documentKey), parsed.data.after);
    },
  });
  return authorized ? replay : null;
}
