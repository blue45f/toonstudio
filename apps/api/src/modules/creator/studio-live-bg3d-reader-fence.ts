import { STUDIO_AUTHORING_READER_CAPABILITIES } from "@toonstudio/contracts/studio-authoring-reader";
import { STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY, STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY } from "@toonstudio/contracts/studio-bg3d-six-pass-reference";
import { STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY } from "@toonstudio/contracts/studio-legacy-pigment-archive";
import { studioLiveFailure } from "./studio-live-ack";
import { STUDIO_LIVE_ADAPTER_DISCOVERY_TIMEOUT_MS } from "./studio-live-gateway-constants";
import type { StudioLiveGatewayHost } from "./studio-live-gateway-host";
import type { StudioLiveSocket } from "./studio-live.protocol";

/** 서버가 확인하는 읽기 기능. 배포한 순서대로 적는다. */
const READERS: readonly string[] = [STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY, STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY,
  STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY, ...STUDIO_AUTHORING_READER_CAPABILITIES];
const readsRoom = (room: string, capability: string): string => `${room}:reads:${capability}`;
const lacksRoom = (room: string, capability: string): string => `${room}:lacks:${capability}`;

/**
 * 편집기가 기능 작품의 변경을 받으려고 들어갈 방. 읽는 기능과 못 읽는 기능마다 한 방이라, 기능이 하나 늘면 방도 하나만 는다.
 * 못 읽는 기능의 방을 먼저 적는다. 차례로 들어가는 동안 방송이 나가도 못 읽는 본문을 받지 않는다. 나올 때는 거꾸로 나온다.
 */
export function studioReaderRooms(room: string, capabilities: readonly string[] = []): string[] {
  const reads = READERS.filter((capability) => capabilities.includes(capability));
  if (!reads.length) return [];
  return [...READERS.filter((capability) => !reads.includes(capability)).map((capability) => lacksRoom(room, capability)),
    ...reads.map((capability) => readsRoom(room, capability))];
}
/** 한 연결이 들어가 있는 기능 방을 나올 차례대로. 알린 기능이 그사이 바뀌었어도 빠뜨리지 않는다. */
export function studioJoinedReaderRooms(room: string, joinedRooms: ReadonlySet<string> | undefined): string[] {
  return [...READERS.map((capability) => readsRoom(room, capability)), ...READERS.map((capability) => lacksRoom(room, capability))]
    .filter((readerRoom) => joinedRooms?.has(readerRoom));
}

/** 다음 작품의 방에 들어가기 전에 이전 기능 방을 반드시 비운다. */
export async function resetStudioBg3dReaderRoom(host: StudioLiveGatewayHost, client: StudioLiveSocket, sequence: number): Promise<boolean> {
  const rooms = [...(client.data.studioReaderRooms ?? [])].reverse();
  if (!rooms.length) return true;
  try {
    for (const room of rooms) {
      const state = await host.roomTransitions.leavePreviousRoom({ socket: client, previousRoom: room, speculativeNextRoom: null,
        currentState: () => host.currentRoomTransitionState(client, sequence), onIsolationFailure: () => host.disconnectRoomIsolationFailure(client) });
      if (state !== "current") return false;
    }
    delete client.data.studioReaderRooms;
    return true;
  } catch { host.disconnectRoomIsolationFailure(client); return false; }
}
export async function joinStudioBg3dReaderRoom(host: StudioLiveGatewayHost, client: StudioLiveSocket, baseRoom: string, sequence: number): Promise<boolean> {
  const rooms = studioReaderRooms(baseRoom, client.data.studioReaderCapabilities);
  if (!rooms.length) return true;
  client.data.studioReaderRooms = rooms;
  try {
    for (const room of rooms) {
      const state = await host.roomTransitions.enterNextRoom({ socket: client, nextRoom: room, joinNextRoom: true,
        currentState: () => host.currentRoomTransitionState(client, sequence), onIsolationFailure: () => host.disconnectRoomIsolationFailure(client) });
      if (state !== "current") {
        for (const joined of [...rooms].reverse()) await client.leave(joined);
        return false;
      }
    }
    return true;
  } catch { host.disconnectRoomIsolationFailure(client); return false; }
}

/**
 * 요구한 기능을 모두 읽는 편집기에게만 닿는 방송. 가장 나중에 배포한 기능을 읽는 방으로 보내고, 그 안에서 나머지를 못 읽는 편집기를 뺀다.
 * 가장 나중 기능을 아는 서버는 먼저 배포한 기능도 모두 알아 못 읽는 방에 넣어 두었으므로, 서버를 차례로 바꾸는 동안에도 못 읽는 편집기에 가지 않는다.
 * 서버가 모르는 기능을 요구하면 읽을 수 있는지 확인할 수 없으므로 아무에게도 보내지 않는다.
 */
function studioReadersOf(sender: StudioLiveSocket, room: string, required: readonly string[]) {
  const needed = READERS.filter((capability) => required.includes(capability));
  const newest = needed.pop();
  if (newest === undefined || !required.every((capability) => READERS.includes(capability))) return null;
  return sender.to(readsRoom(room, newest)).except(needed.map((capability) => lacksRoom(room, capability)));
}

/** 일반 v8 작품의 전파는 그대로 두고, 기능 작품만 서버가 기록한 참가 capability로 수신자를 고른다. */
export async function broadcastStudioBg3dReaderSafe(host: StudioLiveGatewayHost, sender: StudioLiveSocket,
  room: string, event: string, payload: unknown, required: readonly string[] | undefined): Promise<void> {
  if (!required?.length) { sender.to(room).emit(event, payload); return; }
  // 검증된 기능 방으로 즉시 보낸다. 구 peer 알림을 위한 분산 탐색이 정상 peer 전파를 지연시키지 않는다.
  studioReadersOf(sender, room, required)?.emit(event, payload);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const sockets = await Promise.race([
      host.server.in(room).fetchSockets(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("6패스 수신자 확인 시간이 초과됐어요.")), STUDIO_LIVE_ADAPTER_DISCOVERY_TIMEOUT_MS); }),
    ]);
    for (const socket of sockets) {
      if (socket.id === sender.id) continue;
      if (!required.every((capability) => socket.data.studioReaderCapabilities?.includes(capability))) {
        socket.emit("studio:error", { ...studioLiveFailure("reader_upgrade_required", "원고의 보존된 편집 정보를 읽을 수 있는 앱으로 업데이트해 주세요."), requiredReaderCapabilities: required });
        socket.disconnect(true);
      }
    }
  } finally { if (timer) clearTimeout(timer); }
}
