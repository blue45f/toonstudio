import { describe, expect, it, vi } from "vitest";

import { connectStudioProjectSpaceLive } from "./studio-project-space-live-client";
import type { StudioLiveSocketLike } from "../live/studio-live-socket-connection-factory";

function fakeSocket() {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const socket = {
    connected: false,
    auth: {},
    connect() { socket.connected = true; listeners.get("connect")?.forEach((listener) => listener()); return socket; },
    disconnect() { socket.connected = false; return socket; },
    emit(event: string, ...args: unknown[]) {
      const ack = args.at(-1);
      if (event === "studio:project-space:join" && typeof ack === "function") ack({ ok: true, data: { joined: true } });
      return socket;
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return socket;
    },
    off(event: string, listener: (...args: unknown[]) => void) {
      listeners.set(event, (listeners.get(event) ?? []).filter((current) => current !== listener));
      return socket;
    },
    deliver(event: string, value: unknown) { listeners.get(event)?.forEach((listener) => listener(value)); },
  };
  return socket as StudioLiveSocketLike & { deliver(event: string, value: unknown): void };
}

describe("project-space live client", () => {
  it("joins the production project room and accepts only that project's peer events", async () => {
    const socket = fakeSocket();
    const onPeer = vi.fn();
    const client = await connectStudioProjectSpaceLive({
      projectId: "project-1",
      onPeer,
      createSocket: () => socket,
      requestTicket: async () => ({ ticket: "ticket" }) as never,
    });
    expect(client?.projectId).toBe("project-1");
    socket.deliver("studio:project-space:peer", {
      subject: { kind: "project-space", projectId: "project-1" },
      senderConnectionId: "peer",
      payload: { kind: "cursor", x: 2, y: 3 },
    });
    socket.deliver("studio:project-space:peer", {
      subject: { kind: "project-space", projectId: "project-2" },
      senderConnectionId: "other",
      payload: { kind: "cursor", x: 1, y: 1 },
    });
    expect(onPeer).toHaveBeenCalledTimes(1);
    expect(client?.sendCursor(4, 5)).toBe(true);
    socket.emit = ((event: string, ...args: unknown[]) => {
      const ack = args.at(-1);
      if (event === "studio:project-space:chat" && typeof ack === "function") {
        ack({ ok: true, data: { seq: 1, senderConnectionId: "self", text: "안녕", sentAt: "2026-12-19T00:00:00.000Z" } });
      }
      if (event === "studio:project-space:chat:replay" && typeof ack === "function") {
        ack({ ok: true, data: { messages: [{ seq: 1, senderConnectionId: "self", text: "안녕", sentAt: "2026-12-19T00:00:00.000Z" }], latest: 1, missingOlder: false } });
      }
      return socket;
    }) as typeof socket.emit;
    await expect(client?.sendChat("안녕")).resolves.toMatchObject({ text: "안녕" });
    await expect(client?.replayChat()).resolves.toEqual([{ seq: 1, senderConnectionId: "self", text: "안녕", sentAt: "2026-12-19T00:00:00.000Z" }]);
    client?.close();
    expect(socket.connected).toBe(false);
  });
});
