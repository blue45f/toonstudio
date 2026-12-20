import { afterEach, describe, expect, it, vi } from "vitest";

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

function projectRecord(projectId = "project-1", comment = true): ProductionProjectRecord {
  return {
    aggregate: { projectId, workId: "work-1" },
    access: { view: true, comment },
  } as ProductionProjectRecord;
}

function workRecord(userId = "user-1", comment = true, view = true): CreatorCollaborationAuthorizationSnapshot {
  return {
    workId: "work-1",
    viewer: { userId, status: "active", capabilities: { view, comment } },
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

afterEach(() => {
  socketsBroadcast.length = 0;
});

function shareNamespace(clients: Array<ReturnType<typeof socket>>) {
  const shared = {
    in: (room: string) => ({
      fetchSockets: async () => clients
        .filter((current) => current.rooms.has(room))
        .map((current) => ({ id: current.id, data: current.data })),
    }),
  };
  for (const client of clients) client.nsp = shared;
}

function host(_sockets: Map<string, ReturnType<typeof socket>>): StudioProjectSpaceLiveHost {
  const sessions = new Map<string, StudioProjectSpaceLiveSession>();
  const expiresAt = Date.now() + 60_000;
  return {
    sessions,
    chats: createStudioProjectSpaceChatJournal(),
    projects: { getProject: vi.fn(async (_actorId: string, projectId: string) => projectRecord(projectId)) },
    collaboration: { getAuthorization: vi.fn(async (actorId: string) => workRecord(actorId)) },
    locks: { async withWorkMutation(_key, operation) { return operation(); } },
    principal: () => ({ userId: "user-1", sessionVersion: 1, expiresAt }),
    revalidate: async () => true,
  };
}

async function joinProject(
  live: StudioProjectSpaceLiveHost,
  client: ReturnType<typeof socket>,
  projectId = "project-1",
  clientInstanceId = "client-1",
) {
  return joinStudioProjectSpace(live, client as unknown as StudioLiveSocket, {
    subject: { kind: "project-space", projectId },
    clientInstanceId,
  });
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

  it("keeps ordered messages over reauthentication and deduplicates replay across reconnect", async () => {
    const sender = socket("sender");
    const artist = socket("artist");
    shareNamespace([sender, artist]);
    const live = host(new Map([[sender.id, sender], [artist.id, artist]]));
    const expiresAt = Date.now() + 60_000;
    live.principal = (client) => ({
      userId: client.id === "artist" ? "user-2" : "user-1",
      sessionVersion: 1,
      expiresAt,
    });
    await expect(joinProject(live, sender)).resolves.toEqual({ joined: true, projectId: "project-1" });
    await expect(joinProject(live, artist, "project-1", "client-2")).resolves.toEqual({ joined: true, projectId: "project-1" });
    const firstClaim = live.sessions.get("sender")?.scope.claim.claimId;
    const first = await sendStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientMessageId: "client-one",
      text: "안녕하세요",
    });
    expect(first?.text).toBe("안녕하세요");
    await leaveStudioProjectSpace(live, sender as unknown as StudioLiveSocket);
    const second = await sendStudioProjectSpaceChat(live, artist as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientMessageId: "client-one",
      text: "이어 작업할게요",
    });
    await expect(joinProject(live, sender)).resolves.toEqual({ joined: true, projectId: "project-1" });
    expect(live.sessions.get("sender")?.scope.claim.claimId).not.toBe(firstClaim);
    await expect(replayStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      after: 1,
    })).resolves.toMatchObject({ latest: 2, missingOlder: false, messages: [{ text: "이어 작업할게요" }] });
    await expect(sendStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientMessageId: "client-one",
      text: "안녕하세요",
    })).resolves.toEqual(first);
    await expect(sendStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientMessageId: "client-one",
      text: "변조된 재시도",
    })).resolves.toBeNull();
    expect(second?.text).toBe("이어 작업할게요");
  });

  it("keeps two project journals separate even when the same manuscript authorizes both", async () => {
    const one = socket("one");
    const two = socket("two");
    shareNamespace([one, two]);
    const live = host(new Map([[one.id, one], [two.id, two]]));
    await joinProject(live, one, "project-1");
    await joinProject(live, two, "project-2", "client-2");
    const first = await sendStudioProjectSpaceChat(live, one as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientMessageId: "same",
      text: "첫 공간",
    });
    const second = await sendStudioProjectSpaceChat(live, two as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-2" },
      clientMessageId: "same",
      text: "둘째 공간",
    });
    expect(first?.seq).toBe(1);
    expect(second?.seq).toBe(1);
    await expect(replayStudioProjectSpaceChat(live, one as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-2" },
      after: 0,
    })).resolves.toBeNull();
    await expect(replayStudioProjectSpaceChat(live, one as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      after: 0,
    })).resolves.toMatchObject({ messages: [{ text: "첫 공간" }] });
    await expect(replayStudioProjectSpaceChat(live, two as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-2" },
      after: 0,
    })).resolves.toMatchObject({ messages: [{ text: "둘째 공간" }] });
    expect(live.sessions.get("one")?.scope.authority.aclWorkId)
      .toBe(live.sessions.get("two")?.scope.authority.aclWorkId);
    expect(live.sessions.get("one")?.scope.claim.roomKey)
      .not.toBe(live.sessions.get("two")?.scope.claim.roomKey);
  });

  it.each(["project", "work"] as const)("requires comment capability at both authorities (%s)", async (source) => {
    const sender = socket("sender");
    const live = host(new Map([[sender.id, sender]]));
    await joinProject(live, sender);
    if (source === "project") {
      live.projects.getProject = vi.fn(async (_actorId: string, projectId: string) => projectRecord(projectId, false));
    } else {
      live.collaboration.getAuthorization = vi.fn(async (actorId: string) => workRecord(actorId, false));
    }
    await expect(sendStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientMessageId: "client-one",
      text: "no write",
    })).resolves.toBeNull();
    await expect(replayStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      after: 0,
    })).resolves.toEqual({ messages: [], latest: 0, missingOlder: false });
  });

  it("rejects caller-supplied identity fields and refuses replay after view revocation", async () => {
    const sender = socket("sender");
    const live = host(new Map([[sender.id, sender]]));
    await joinProject(live, sender);
    await expect(sendStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      clientMessageId: "client-one",
      text: "no",
      senderConnectionId: "other",
    })).resolves.toBeNull();
    await expect(replayStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      after: 0,
      documentKey: "canvas",
    })).resolves.toBeNull();
    live.collaboration.getAuthorization = vi.fn(async (actorId: string) => workRecord(actorId, true, false));
    await expect(replayStudioProjectSpaceChat(live, sender as unknown as StudioLiveSocket, {
      subject: { kind: "project-space", projectId: "project-1" },
      after: 0,
    })).resolves.toBeNull();
  });
});
