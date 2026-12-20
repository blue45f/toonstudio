import { expect, it, vi } from "vitest";

import { projectSpaceDistributedIdentityRoom, type StudioProjectSpaceGatewayScope, type StudioProjectSpaceIdentityClaim } from "./studio-project-space-gateway-scope";
import { createStudioProjectSpaceIdentityAdapter, type ProjectSpaceIdentitySocketData } from "./studio-project-space-identity-adapter";
import { createStudioProjectSpacePeerLane } from "./studio-project-space-presence";

function claim(projectId: string, connectionId: string, claimId: string): StudioProjectSpaceIdentityClaim {
  return { roomKey: `studio-project-space:v1:${JSON.stringify([projectId])}`, connectionId, clientInstanceId: "client-1", claimId, principalFingerprint: "test-adapter-fingerprint" };
}

function transportFixture() {
  const sockets = new Map<string, ReturnType<typeof socket>>();
  const deliveries: Array<[string, string, unknown]> = [];
  function socket(id: string) {
    const rooms = new Set<string>();
    const data: ProjectSpaceIdentitySocketData = {};
    return {
      id, rooms, data, connected: true,
      join(room: string) { rooms.add(room); },
      leave(room: string) { rooms.delete(room); },
      disconnect() { rooms.clear(); this.connected = false; },
      to(room: string) { return { emit(event: string, value: unknown) {
        for (const [peer, connection] of sockets) if (peer !== id && connection.rooms.has(room)) deliveries.push([peer, event, value]);
      } }; },
    };
  }
  const add = (id: string) => { const s = socket(id); sockets.set(id, s); return s; };
  const locks = new Map<string, Promise<unknown>>();
  const lock = { withWorkMutation<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const next = Promise.resolve(locks.get(key)).catch(() => {}).then(operation);
    locks.set(key, next);
    return next;
  } };
  const namespace = { in: (room: string) => ({ fetchSockets: async () =>
    [...sockets.values()].filter((s) => s.rooms.has(room)).map((s) => ({ id: s.id, data: structuredClone(s.data) })),
  }) };
  return { add, lock, namespace, deliveries };
}

it("serializes same-project duplicate identity across Socket.IO discovery views, while a separate project remains isolated", async () => {
  const { add, lock, namespace } = transportFixture();
  const a = add("socket-a"), b = add("socket-b"), c = add("socket-c");
  const make = (s: typeof a) => createStudioProjectSpaceIdentityAdapter(s, namespace, lock);
  const ca = claim("project-a", a.id, "generation-a");
  const cb = claim("project-a", b.id, "generation-b");
  const cc = claim("project-b", c.id, "generation-c");
  expect(await Promise.all([make(a).reserve(ca), make(b).reserve(cb), make(c).reserve(cc)])).toEqual([true, false, true]);
  expect(await make(a).owns(ca)).toBe(true);
  expect(await make(b).owns(cb)).toBe(false);
  expect(await make(c).owns(cc)).toBe(true);
  expect(a.rooms.has(ca.roomKey)).toBe(false); // discovery is not peer/event admission
  expect(a.rooms.has(projectSpaceDistributedIdentityRoom(ca))).toBe(true);
  await make(a).release(ca);
  expect(await make(b).reserve(cb)).toBe(true);
  await make(b).release({ ...cb, claimId: "old-generation" });
  expect(await make(b).owns(cb)).toBe(true);
});

it("fails closed and disconnects when async cluster discovery is unavailable", async () => {
  const { add, lock } = transportFixture();
  const socket = add("socket-a");
  const namespace = { in: () => ({ fetchSockets: async () => { throw new Error("adapter unavailable"); } }) };
  const adapter = createStudioProjectSpaceIdentityAdapter(socket, namespace, lock);
  await expect(adapter.reserve(claim("project-a", socket.id, "generation-a"))).resolves.toBe(false);
  expect(socket.connected).toBe(false);
  expect(socket.data.studioProjectSpaceClaim).toBeUndefined();
});

it("routes only short-lease project peers, never a same-ID work room, another project, or stale sessions", () => {
  const { add, deliveries } = transportFixture();
  const sender = add("sender"), peer = add("peer"), other = add("other"), work = add("work");
  const identity = claim("project-a", sender.id, "generation-a");
  const subject = { kind: "project-space", projectId: "project-a" } as const;
  const scope = {
    subject, claim: identity, authorizedAt: 100, session: { userId: "actor", expiresAt: 30000 },
    authority: { authorizationExpiresAt: undefined },
  } as StudioProjectSpaceGatewayScope;
  for (const socket of [sender, peer]) socket.join(identity.roomKey);
  other.join(claim("project-b", other.id, "generation-b").roomKey);
  work.join("studio-live:project-a");
  let currentTime = 100;
  const isCurrent = vi.fn(() => true);
  const lane = createStudioProjectSpacePeerLane(sender, scope, isCurrent, () => currentTime);
  const cursor = { subject, payload: { kind: "cursor", x: 1, y: 2 } };
  expect(lane.send(cursor)).toBe(true);
  expect(deliveries).toEqual([["peer", "studio:project-space:peer", { subject, senderConnectionId: sender.id, payload: cursor.payload }]]);
  expect(lane.send({ ...cursor, subject: { ...subject, projectId: "project-b" } })).toBe(false);
  expect(lane.send({ ...cursor, payload: { ...cursor.payload, senderConnectionId: peer.id } })).toBe(false);
  expect(lane.send({ ...cursor, payload: { kind: "replay" } })).toBe(false);
  isCurrent.mockReturnValueOnce(false);
  expect(lane.send(cursor)).toBe(false);
  lane.invalidate();
  expect(lane.send(cursor)).toBe(false);
  currentTime += 5000;
  const refreshed = createStudioProjectSpacePeerLane(sender, scope, isCurrent, () => currentTime);
  expect(refreshed.send(cursor)).toBe(false);
  expect(deliveries).toHaveLength(1);
});

it("reserves and releases through real loopback Socket.IO room discovery without registering a project event", async () => {
  const [{ createServer }, { Server }, { io }] = await Promise.all([
    import("node:http"), import("socket.io"), import("socket.io-client"),
  ]);
  const http = createServer();
  const server = new Server(http, { transports: ["websocket"] });
  const lock = transportFixture().lock; // real adapter operations; SQL advisory order modeled above
  await new Promise<void>((resolve, reject) => { http.once("error", reject); http.listen(0, "127.0.0.1", resolve); });
  const address = http.address();
  if (!address || typeof address === "string") throw new TypeError("expected loopback address");
  const clients = Array.from({ length: 2 }, () => io(`http://127.0.0.1:${address.port}`, {
    transports: ["websocket"], forceNew: true, autoConnect: false, reconnection: false,
  }));
  try {
    await Promise.all(clients.map((client) => new Promise<void>((resolve, reject) => {
      client.once("connect", resolve);
      client.once("connect_error", reject);
      client.connect();
    })));
    const sockets = clients.map((client) => client.id ? server.sockets.sockets.get(client.id) : undefined);
    const [a, b] = sockets;
    if (!a || !b) throw new Error("expected two independent loopback sockets");
    const first = createStudioProjectSpaceIdentityAdapter(a, server.sockets, lock);
    const second = createStudioProjectSpaceIdentityAdapter(b, server.sockets, lock);
    const primary = claim("project-a", a.id, "generation-a");
    const conflicting = claim("project-a", b.id, "generation-b");
    expect(await first.reserve(primary)).toBe(true);
    expect(await second.reserve(conflicting)).toBe(false);
    const peers = await server.sockets.in(projectSpaceDistributedIdentityRoom(primary)).fetchSockets();
    expect(peers.map((peer) => peer.id)).toEqual([a.id]);
    await first.release(primary);
    expect(await second.reserve(conflicting)).toBe(true);
  } finally {
    for (const client of clients) client.disconnect();
    await new Promise<void>((resolve) => { void server.close(() => resolve()); });
  }
}, 10_000);
