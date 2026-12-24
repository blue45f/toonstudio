import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { StudioLiveRoomTransitionCoordinator } from "./studio-live-room-transition-coordinator";
import { Server } from "socket.io";
import { io as connect, type Socket as ClientSocket } from "socket.io-client";
import { describe, expect, it, vi } from "vitest";
import { STUDIO_AUTHORING_READER_CAPABILITIES, STUDIO_PRINT_GUIDE_CAPABILITY } from "@toonstudio/contracts/studio-authoring-reader";
import { STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY as CAP, STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY as VRM_CAP } from "@toonstudio/contracts/studio-bg3d-six-pass-reference";
import { broadcastStudioBg3dReaderSafe, resetStudioBg3dReaderRoom, joinStudioBg3dReaderRoom, studioJoinedReaderRooms, studioReaderRooms } from "./studio-live-bg3d-reader-fence";
import type { StudioLiveGatewayHost } from "./studio-live-gateway-host";
import type { StudioLiveSocket } from "./studio-live.protocol";

const LEGACY = "legacy-pigment-preservation.v1", SVG = "procedural-svg.v1", LAYOUT = "studio-crdt-text-layout-v1", FOLDER = "layer-composite-folder.v1";
const EVERY_READER: readonly string[] = [CAP, VRM_CAP, LEGACY, ...STUDIO_AUTHORING_READER_CAPABILITIES];
const reversed = (names: readonly string[]) => [...names].reverse(), sorted = (names: readonly string[]) => [...names].sort();

function harness() {
  const emit = vi.fn(), direct = vi.fn(), fetchSockets = vi.fn().mockResolvedValue([]);
  const except = vi.fn((_rooms: readonly string[]) => ({ emit })), to = vi.fn((_room: string) => ({ emit, except }));
  const sender = { id: "sender", to } as unknown as StudioLiveSocket;
  const host = { server: { in: vi.fn(() => ({ fetchSockets })), to: vi.fn(() => ({ emit: direct })) } } as unknown as StudioLiveGatewayHost;
  /** 이 기능을 알린 편집기가 방금 방송을 받는지. Socket.IO는 `to`의 방에 있고 `except`의 방에는 없는 연결에 보낸다. */
  const reaches = (room: string, capabilities: readonly string[], joined = studioReaderRooms(room, capabilities)) => {
    return to.mock.calls.some(([target]) => joined.includes(target)) && !except.mock.calls.flat(2).some((left) => joined.includes(left));
  };
  return { sender, host, emit, direct, fetchSockets, to, except, reaches };
}
describe("6패스 수신 reader fence", () => {
  it("일반 v8 작품은 기존 room 전파를 유지한다", async () => {
    const h = harness(); await broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", { id: 1 }, undefined);
    expect(h.emit).toHaveBeenCalledWith("update", { id: 1 }); expect(h.fetchSockets).not.toHaveBeenCalled();
  });
  it("배우 원본 6패스는 v1과 v2를 모두 지원하는 편집기에만 전파한다", async () => {
    const h = harness(); await broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", {}, [CAP, VRM_CAP]);
    expect(h.reaches("work-room", [CAP])).toBe(false);
    expect(h.reaches("work-room", [VRM_CAP])).toBe(false);
    expect(h.reaches("work-room", [CAP, VRM_CAP])).toBe(true);
  });
  it("이미 참가한 구 peer에는 본문 없이 upgrade 오류만 전달하고 닫는다", async () => {
    const h = harness(), old = { id: "old", data: {}, emit: vi.fn(), disconnect: vi.fn() };
    const current = { id: "current", data: { studioReaderCapabilities: [CAP] }, emit: vi.fn(), disconnect: vi.fn() };
    h.fetchSockets.mockResolvedValue([old, current]);
    await broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", { body: "private" }, [CAP]);
    expect(old.emit).toHaveBeenCalledWith("studio:error", expect.objectContaining({ code: "reader_upgrade_required" }));
    expect(old.disconnect).toHaveBeenCalledWith(true); expect(current.disconnect).not.toHaveBeenCalled();
    expect(h.reaches("work-room", [CAP])).toBe(true); expect(h.reaches("work-room", [])).toBe(false);
    expect(h.emit).toHaveBeenCalledExactlyOnceWith("update", { body: "private" }); expect(h.host.server.to).not.toHaveBeenCalled();
  });
  it("분산 수신자 확인 실패는 본문을 넓은 방으로 우회 전송하지 않는다", async () => {
    const h = harness(); h.fetchSockets.mockRejectedValue(new Error("adapter unavailable"));
    await expect(broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", {}, [CAP])).rejects.toThrow();
    expect(h.to).toHaveBeenCalledOnce(); expect(h.to).not.toHaveBeenCalledWith("work-room"); expect(h.direct).not.toHaveBeenCalled();
  });
  it("BG3D만 지원하는 접속 중 구 peer에는 최초 v7 본문을 보내지 않는다", async () => {
    const preserved = LEGACY, h = harness();
    const old = { id: "old", data: { studioReaderCapabilities: [CAP] }, emit: vi.fn(), disconnect: vi.fn() };
    const current = { id: "current", data: { studioReaderCapabilities: [CAP, preserved] }, emit: vi.fn(), disconnect: vi.fn() };
    h.fetchSockets.mockResolvedValue([old, current]);
    await broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", { body: "v7" }, [CAP, preserved]);
    expect(h.reaches("work-room", old.data.studioReaderCapabilities)).toBe(false);
    expect(h.reaches("work-room", current.data.studioReaderCapabilities)).toBe(true);
    expect(old.emit).toHaveBeenCalledExactlyOnceWith("studio:error", expect.objectContaining({ requiredReaderCapabilities: [CAP, preserved] }));
    expect(old.disconnect).toHaveBeenCalledWith(true); expect(current.disconnect).not.toHaveBeenCalled();
  });
  it("v7 편집기에는 v8 인쇄 안내선 변경 본문 없이 upgrade 오류를 보낸다", async () => {
    const h = harness(), old = { id: "old", data: { studioReaderCapabilities: EVERY_READER.filter((cap) => cap !== STUDIO_PRINT_GUIDE_CAPABILITY) }, emit: vi.fn(), disconnect: vi.fn() };
    const current = { id: "current", data: { studioReaderCapabilities: EVERY_READER }, emit: vi.fn(), disconnect: vi.fn() };
    h.fetchSockets.mockResolvedValue([old, current]);
    await broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", { body: "v8" }, [STUDIO_PRINT_GUIDE_CAPABILITY]);
    expect(h.reaches("work-room", old.data.studioReaderCapabilities)).toBe(false);
    expect(h.reaches("work-room", current.data.studioReaderCapabilities)).toBe(true);
    expect(old.emit).toHaveBeenCalledExactlyOnceWith("studio:error", expect.objectContaining({ requiredReaderCapabilities: [STUDIO_PRINT_GUIDE_CAPABILITY] }));
    expect(old.disconnect).toHaveBeenCalledWith(true); expect(current.disconnect).not.toHaveBeenCalled();
  });
  it("어떤 기능을 함께 쓰든 모두 읽는 편집기에만 닿는다", async () => {
    // 작품과 편집기의 모든 기능 조합을 검증한다. 기능이 늘어도 각 편집기의 방 가입을 한 번만 계산한다.
    const subsets = EVERY_READER.reduce<string[][]>((sets, capability) => [...sets, ...sets.map((set) => [...set, capability])], [[]]);
    const allPeers = (1n << BigInt(subsets.length)) - 1n;
    const roomPeers = new Map<string, bigint>(), capabilityPeers = new Map<string, bigint>();
    const addPeer = (index: Map<string, bigint>, key: string, bit: bigint) => index.set(key, (index.get(key) ?? 0n) | bit);
    for (const [index, capabilities] of subsets.entries()) {
      const bit = 1n << BigInt(index);
      // Actual room membership and the independent capability oracle are indexed separately.
      for (const room of studioReaderRooms("work-room", capabilities)) addPeer(roomPeers, room, bit);
      for (const capability of capabilities) addPeer(capabilityPeers, capability, bit);
    }
    for (const required of subsets.slice(1)) {
      const h = harness(); await broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", { id: 1 }, reversed(required));
      // Socket.IO broadcasts to the union of target rooms, minus the union of excepted rooms.
      // Each bit is one actual peer; equality checks every required/peer combination.
      const targeted = h.to.mock.calls.reduce((peers, [room]) => peers | (roomPeers.get(room) ?? 0n), 0n);
      const excepted = h.except.mock.calls.flat(2).reduce((peers, room) => peers | (roomPeers.get(room) ?? 0n), 0n);
      const expected = required.reduce((peers, capability) => peers & capabilityPeers.get(capability)!, allPeers);
      expect((targeted & ~excepted) === expected, required.join("+")).toBe(true);
      expect(h.emit).toHaveBeenCalledExactlyOnceWith("update", { id: 1 });
    }
  });
  it("서버를 차례로 바꾸는 동안, 새 기능을 모르는 서버에 붙은 편집기에는 새 기능을 쓴 변경을 보내지 않는다", async () => {
    const newest = EVERY_READER.at(-1) ?? "", known = EVERY_READER.slice(0, -1);
    // 옛 서버는 새 기능의 방을 하나도 만들지 않는다.
    const joined = studioReaderRooms("work-room", known).filter((room) => !room.endsWith(newest));
    const h = harness(); await broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", {}, [CAP, newest]);
    expect(h.reaches("work-room", known, joined)).toBe(false);
    expect(h.reaches("work-room", EVERY_READER)).toBe(true);
  });
  it("방송 하나가 적는 방은 요구한 기능 수를 넘지 않는다", async () => {
    // 서버가 여럿이면 방 이름을 모두 적은 알림이 Postgres를 지난다. 8,000바이트를 넘으면 표에 쓰고 다시 읽는다.
    const h = harness(); await broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", {}, EVERY_READER);
    expect(h.to.mock.calls.flat()).toHaveLength(1);
    expect(h.except.mock.calls.flat(2)).toHaveLength(EVERY_READER.length - 1);
    expect(studioReaderRooms("work-room", EVERY_READER)).toHaveLength(EVERY_READER.length);
  });
  it("서버가 모르는 기능을 요구하는 변경은 아무에게도 보내지 않는다", async () => {
    const h = harness(); await broadcastStudioBg3dReaderSafe(h.host, h.sender, "work-room", "update", {}, [CAP, "future-reader.v2"]);
    expect(h.emit).not.toHaveBeenCalled(); expect(h.fetchSockets).toHaveBeenCalled();
  });
  it("실제 연결에서도 못 읽는 편집기와 보낸 편집기에는 가지 않는다", async () => {
    const http = createServer(), io = new Server(http, { serveClient: false });
    const clients: ClientSocket[] = [];
    try {
      await new Promise<void>((resolve) => { http.listen(0, "127.0.0.1", resolve); });
      const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
      const host = { roomTransitions: new StudioLiveRoomTransitionCoordinator(), currentRoomTransitionState: () => "current", disconnectRoomIsolationFailure: vi.fn(),
        server: { in: () => ({ fetchSockets: async () => [] }) } } as unknown as StudioLiveGatewayHost;
      const open = async (name: string, capabilities: readonly string[]) => {
        const accepted = new Promise<StudioLiveSocket>((resolve) => { io.once("connection", (socket) => { resolve(socket as unknown as StudioLiveSocket); }); });
        const client = connect(url, { transports: ["websocket"], forceNew: true, reconnection: false }), heard: unknown[] = [];
        clients.push(client); client.on("update", (body: unknown) => { heard.push(body); });
        const socket = await accepted;
        socket.data.studioReaderCapabilities = capabilities; await socket.join("work");
        expect(await joinStudioBg3dReaderRoom(host, socket, "work", 1)).toBe(true);
        return { name, client, socket, heard };
      };
      const sender = await open("보낸 편집기", EVERY_READER);
      const editors = [sender, await open("모두 읽는 편집기", EVERY_READER), await open("옛 편집기", [])];
      for (const missing of EVERY_READER) editors.push(await open(`${missing}만 못 읽는 편집기`, EVERY_READER.filter((capability) => capability !== missing)));
      for (const required of [[CAP], [LEGACY, CAP], [SVG], [LAYOUT, FOLDER], [STUDIO_PRINT_GUIDE_CAPABILITY], EVERY_READER]) {
        const body = required.join("+");
        await broadcastStudioBg3dReaderSafe(host, sender.socket, "work", "update", body, required);
        // 같은 연결의 메시지는 순서대로 온다. 뒤이어 보낸 확인이 닿으면 앞의 방송도 이미 닿았다.
        await Promise.all(editors.map(({ client, socket }) => new Promise<void>((resolve) => { client.once("checked", () => { resolve(); }); io.to(socket.id).emit("checked"); })));
        const reached = editors.filter(({ heard }) => heard.includes(body)).map(({ name }) => name);
        expect(reached, body).toEqual(editors.slice(1).filter(({ socket }) => required.every((capability) => socket.data.studioReaderCapabilities?.includes(capability))).map(({ name }) => name));
        expect(reached).toHaveLength(1 + EVERY_READER.length - required.length);
      }
    } finally {
      for (const client of clients) client.disconnect();
      await io.close();
    }
  });
});

describe("6패스 수신 방의 작품 전환", () => {
  const PREVIOUS = studioReaderRooms("previous", [CAP]), NEXT = studioReaderRooms("next", [CAP]);
  function transitionHarness() {
    let current = true;
    const data: { studioReaderCapabilities: readonly string[]; studioReaderRooms?: readonly string[] } = { studioReaderCapabilities: [CAP], studioReaderRooms: PREVIOUS };
    const socket = { id: "socket", data, join: vi.fn(async (_room: string): Promise<void> => {}), leave: vi.fn(async (_room: string): Promise<void> => {}) };
    const host = { roomTransitions: new StudioLiveRoomTransitionCoordinator(), currentRoomTransitionState: () => current ? "current" : "generation_stale", disconnectRoomIsolationFailure: vi.fn() } as unknown as StudioLiveGatewayHost;
    return { socket, client: socket as unknown as StudioLiveSocket, host, stale: () => { current = false; } };
  }
  it("이전 기능 방을 떠난 뒤 새 기능 방에 참가한다", async () => {
    const h = transitionHarness(); expect(await resetStudioBg3dReaderRoom(h.host, h.client, 1)).toBe(true);
    // 읽는 방에서 먼저 나와야, 못 읽는 방에서 나온 뒤 남은 방으로 못 읽는 본문이 오지 않는다.
    expect(h.socket.leave.mock.calls.flat()).toEqual(reversed(PREVIOUS));
    expect(await joinStudioBg3dReaderRoom(h.host, h.client, "next", 1)).toBe(true);
    expect(h.socket.join.mock.calls.flat()).toEqual(NEXT);
    expect(NEXT.at(-1)).toContain(":reads:"); expect(NEXT.slice(0, -1).every((room) => room.includes(":lacks:"))).toBe(true);
    expect(h.socket.data.studioReaderRooms).toEqual(NEXT);
  });
  it("알린 기능이 바뀐 뒤에도 들어가 있던 방을 모두 나온다", () => {
    const joined = [...studioReaderRooms("work", [CAP, LAYOUT]), "work", "other:reads:bg3d-sixpass-bundle.v1"];
    expect(sorted(studioJoinedReaderRooms("work", new Set(joined)))).toEqual(sorted(studioReaderRooms("work", [CAP, LAYOUT])));
    expect(studioJoinedReaderRooms("work", new Set(joined)).slice(0, 2).every((room) => room.includes(":reads:"))).toBe(true);
    expect(studioJoinedReaderRooms("work", undefined)).toEqual([]);
  });
  it("지연된 join이 구 세대에서 끝나면 기능 방을 되돌린다", async () => {
    const h = transitionHarness(); let finish: (() => void) | undefined;
    h.socket.join.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const pending = joinStudioBg3dReaderRoom(h.host, h.client, "next", 1); h.stale(); finish?.();
    expect(await pending).toBe(false); expect(h.socket.leave.mock.calls.flat().slice(-NEXT.length)).toEqual(reversed(NEXT));
  });
  it("이전 기능 방을 비우지 못하면 연결을 닫고 다른 작품 참가를 거부한다", async () => {
    const h = transitionHarness(); h.socket.leave.mockRejectedValueOnce(new Error("adapter failed"));
    expect(await resetStudioBg3dReaderRoom(h.host, h.client, 1)).toBe(false);
    expect(h.host.disconnectRoomIsolationFailure).toHaveBeenCalledWith(h.client); expect(h.socket.join).not.toHaveBeenCalled();
  });
  it("읽는 방과 못 읽는 방을 작품 전환 시 전부 정리한다", async () => {
    const h = transitionHarness(); h.socket.data.studioReaderCapabilities = [CAP, LEGACY];
    const rooms = studioReaderRooms("next", h.socket.data.studioReaderCapabilities);
    expect(await joinStudioBg3dReaderRoom(h.host, h.client, "next", 1)).toBe(true);
    expect(rooms).toHaveLength(EVERY_READER.length);
    for (const room of rooms) expect(h.socket.join).toHaveBeenCalledWith(room);
    expect(await resetStudioBg3dReaderRoom(h.host, h.client, 1)).toBe(true);
    for (const room of rooms) expect(h.socket.leave).toHaveBeenCalledWith(room);
    expect(h.client.data.studioReaderRooms).toBeUndefined();
  });
  it("읽는 기능을 알리지 않은 편집기는 기능 방에 들어가지 않는다", async () => {
    const h = transitionHarness(); h.socket.data = { studioReaderCapabilities: [] };
    expect(await resetStudioBg3dReaderRoom(h.host, h.client, 1)).toBe(true);
    expect(await joinStudioBg3dReaderRoom(h.host, h.client, "next", 1)).toBe(true);
    expect(h.socket.join).not.toHaveBeenCalled(); expect(h.socket.leave).not.toHaveBeenCalled();
  });
  it("두번째 capability 방의 지연 참가도 구 세대가 되면 모든 이전 참가를 되돌린다", async () => {
    const h = transitionHarness(); h.socket.data.studioReaderCapabilities = [CAP, LEGACY];
    let finish: (() => void) | undefined;
    h.socket.join.mockImplementationOnce(async () => {}).mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const pending = joinStudioBg3dReaderRoom(h.host, h.client, "next", 1);
    await vi.waitFor(() => expect(finish).toBeDefined()); h.stale(); finish?.();
    expect(await pending).toBe(false);
    for (const room of studioReaderRooms("next", h.socket.data.studioReaderCapabilities)) expect(h.socket.leave).toHaveBeenCalledWith(room);
  });
});
