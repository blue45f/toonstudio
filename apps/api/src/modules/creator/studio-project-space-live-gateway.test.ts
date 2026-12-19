import { describe, expect, it, vi } from "vitest";

import type { ProductionProjectRecord } from "../production-collaboration/production-collaboration.repository";
import type { CreatorCollaborationAuthorizationSnapshot } from "./creator-collaboration.repository";
import {
  joinStudioProjectSpace,
  leaveStudioProjectSpace,
  relayStudioProjectSpacePeer,
  type StudioProjectSpaceLiveHost,
  type StudioProjectSpaceLiveSession,
} from "./studio-project-space-live-gateway";
import {
  createStudioProjectSpaceChatJournal,
  replayStudioProjectSpaceChat,
  sendStudioProjectSpaceChat,
} from "./studio-project-space-live-chat";
import type { StudioLiveSocket } from "./studio-live.protocol";

function projectRecord(): ProductionProjectRecord {
  return {
    aggregate: { projectId: "project-1", workId: "work-1" },
    access: { view: true, comment: true },
  } as ProductionProjectRecord;
}

function workRecord(): CreatorCollaborationAuthorizationSnapshot {
  return {
    workId: "work-1",
    viewer: { userId: "user-1", status: "active", capabilities: { view: true, comment: true } },
    authorizationEpoch: "epoch",
  } as CreatorCollaborationAuthorizationSnapshot;
}

function socket(id: string) {
  const rooms = new Set<string>();
  const listeners = new Map<string, unknown>();
  const client = {
    id,
    connected: true,
    rooms,
    data: {},
    nsp: {
      in: (room: string) => ({
        fetchSockets: async () => [...listeners.entries()]
          .filter(([, current]) => (current as { rooms: Set<string> }).rooms.has(room))
          .map(([peerId, current]) => ({ id: peerId, data: (current as { data: object }).data })),
      }),
    },
    join(room: string) { rooms.add(room); },
    leave(room: string) { rooms.delete(room); },
    disconnect() { client.connected = false; rooms.clear(); },
    to(room: string) {
      return {
        emit(event: string, value: unknown) {
          for (const peer of socketsBroadcast) {
            if (peer.id !== id && peer.rooms.has(room)) peer.received.push([event, value]);
          }
        },
      };
    },
    received: [] as unknown[],
  };
  listeners.set(id, client);
  socketsBroadcast.push(client);
  return client;
}

const socketsBroadcast: Array<ReturnType<typeof socket>> = [];

function host(_sockets: Map<string, ReturnType<typeof socket>>): StudioProjectSpaceLiveHost {
  const sessions = new Map<string, StudioProjectSpaceLiveSession>();
  const expiresAt = Date.now() + 60_000;
  return {
    sessions,
    chats: createStudioProjectSpaceChatJournal(),
    projects: { getProject: vi.fn(async () => projectRecord()) },
    collaboration: { getAuthorization: vi.fn(async () => workRecord()) },
    locks: { async withWorkMutation(_key, operation) { return operation(); } },
    principal: () => ({ userId: "user-1", sessionVersion: 1, expiresAt }),
    revalidate: async () => true,
  };
}

describe("project-space live gateway", () => {
  it("joins a production project room and relays a cursor only to that room", async () => {
    const sender = socket("sender");
    const peer = socket("peer");
    const work = socket("work");
    const sockets = new Map([[sender.id, sender], [peer.id, peer], [work.id, work]]);
    // Share one discovery view across the fake namespace.
    const shared = {
      in: (room: string) => ({
        fetchSockets: async () => [...sockets.values()]
          .filter((current) => current.rooms.has(room))
          .map((current) => ({ id: current.id, data: current.data })),
      }),
    };
    sender.nsp = shared;
    peer.nsp = shared;
    const live = host(sockets);
    const joined = await joinStudioProjectSpace(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientInstanceId: "client-1",
    });
    expect(joined).toEqual({ joined: true, projectId: "project-1" });
    const roomKey = live.sessions.get("sender")?.scope.claim.roomKey;
    expect(roomKey).toBeTruthy();
    peer.join(roomKey!);
    work.join("studio-live:project-1");
    expect(relayStudioProjectSpacePeer(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      payload: { kind: "cursor", x: 4, y: 8 },
    })).toBe(true);
    expect(peer.received).toEqual([["studio:project-space:peer", {
      subject: { kind: "project-space", projectId: "project-1" },
      senderConnectionId: "sender",
      payload: { kind: "cursor", x: 4, y: 8 },
    }]]);
    expect(work.received).toEqual([]);
    await leaveStudioProjectSpace(live, sender as unknown as StudioLiveSocket);
    expect(live.sessions.has("sender")).toBe(false);
    expect(relayStudioProjectSpacePeer(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      payload: { kind: "cursor", x: 1, y: 1 },
    })).toBe(false);
  });

  it("refuses a join when the production project cannot be read", async () => {
    const sender = socket("sender");
    const live = host(new Map([[sender.id, sender]]));
    live.projects.getProject = vi.fn(async () => { throw new Error("missing"); });
    await expect(joinStudioProjectSpace(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientInstanceId: "client-1",
    })).resolves.toBeNull();
  });

  it("delivers project chat only inside the project room and replays it after reconnect", async () => {
    const sender = socket("sender");
    const peer = socket("peer");
    const work = socket("work");
    const sockets = new Map([[sender.id, sender], [peer.id, peer], [work.id, work]]);
    const shared = {
      in: (room: string) => ({
        fetchSockets: async () => [...sockets.values()]
          .filter((current) => current.rooms.has(room))
          .map((current) => ({ id: current.id, data: current.data })),
      }),
    };
    sender.nsp = shared;
    peer.nsp = shared;
    const live = host(sockets);
    await joinStudioProjectSpace(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientInstanceId: "client-1",
    });
    const roomKey = live.sessions.get("sender")?.scope.claim.roomKey;
    peer.join(roomKey!);
    work.join("studio-live:project-1");
    const sent = await sendStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientMessageId: "msg-1",
      text: "안녕하세요",
    });
    expect(sent?.text).toBe("안녕하세요");
    expect(peer.received).toEqual([["studio:project-space:chat", {
      subject: { kind: "project-space", projectId: "project-1" },
      message: sent,
    }]]);
    expect(work.received).toEqual([]);
    await leaveStudioProjectSpace(live, sender as unknown as StudioLiveSocket);
    await joinStudioProjectSpace(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientInstanceId: "client-1",
    });
    await expect(replayStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      after: 0,
    })).resolves.toMatchObject({ latest: 1, messages: [{ text: "안녕하세요" }] });
  });
});
