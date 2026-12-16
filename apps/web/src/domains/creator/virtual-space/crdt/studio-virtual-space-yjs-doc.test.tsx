// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { createVirtualSpaceYjsDoc, decodeYjsUpdateBase64, encodeYjsUpdateBase64, useVirtualSpaceYjsDoc } from "./studio-virtual-space-yjs-doc";

const scopeId = "project-a:room-a";
const soloKey = `toonstudio:virtual-space-yjs-solo:v1:${scopeId}`;
const roomKey = `toonstudio:virtual-space-yjs:v1:${scopeId}`;
const otherKey = "toonstudio:virtual-space-yjs:v1:project-b:room-b";
const input = { scopeId, selfSessionId: "self", selfDisplayName: "작가", personal: false, signedIn: true, canEdit: true };

function roomSnapshot(themeId: string): string {
  const doc = new Y.Doc();
  doc.getMap("roomPreset").set("themeId", themeId);
  const encoded = encodeYjsUpdateBase64(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return encoded;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("BroadcastChannel", undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("가상 공간 로컬 Yjs 작업 사본", () => {
  it("최초 대상 읽기가 실패했어도 병합 직전 정상 대상과 개인 작업을 모두 복원한다", () => {
    const originalRoom = roomSnapshot("saved-room-theme");
    const soloDoc = new Y.Doc();
    soloDoc.getMap("roomPreset").set("interiorDimmer", 0.31);
    const solo = encodeYjsUpdateBase64(Y.encodeStateAsUpdate(soloDoc));
    soloDoc.destroy();
    localStorage.setItem(roomKey, originalRoom);
    localStorage.setItem(soloKey, solo);
    const getItem = Storage.prototype.getItem;
    let firstRead = true;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
      if (key === roomKey && firstRead) { firstRead = false; throw new Error("일시적 읽기 실패"); }
      return getItem.call(this, key);
    });
    const { result } = renderHook(() => useVirtualSpaceYjsDoc(input));
    expect(result.current.state.roomPreset).toBeNull();
    act(() => { expect(result.current.mergeSoloToCloud()).toBe(true); });
    const restored = createVirtualSpaceYjsDoc(localStorage.getItem(roomKey));
    expect(restored.getMap("roomPreset").get("themeId")).toBe("saved-room-theme");
    expect(restored.getMap("roomPreset").get("interiorDimmer")).toBe(0.31);
    restored.destroy();
    expect(result.current.state.roomPreset?.themeId).toBe("saved-room-theme");
    expect(result.current.state.roomPreset?.interiorDimmer).toBe(0.31);
    expect(localStorage.getItem(soloKey)).toBeNull();
  });

  it.each(["unavailable", "invalid-base64", "invalid-update"])("병합 대상의 읽기·검증 실패 때 대상과 개인 원본을 모두 보존한다: %s", (failure) => {
    const solo = roomSnapshot("solo-theme");
    const originalRoom = failure === "invalid-base64" ? "%%%broken-base64%%%"
      : failure === "invalid-update" ? encodeYjsUpdateBase64(new Uint8Array([255]))
        : roomSnapshot("saved-room-theme");
    localStorage.setItem(roomKey, originalRoom);
    localStorage.setItem(soloKey, solo);
    const { result } = renderHook(() => useVirtualSpaceYjsDoc(input));
    const getItem = Storage.prototype.getItem;
    if (failure === "unavailable") {
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
        if (key === roomKey) throw new Error("대상 읽기 거부");
        return getItem.call(this, key);
      });
    }
    act(() => { expect(result.current.mergeSoloToCloud()).toBe(false); });
    expect(getItem.call(localStorage, roomKey)).toBe(originalRoom);
    expect(localStorage.getItem(soloKey)).toBe(solo);
    expect(result.current.hasPendingSoloMerge).toBe(true);
  });

  it("방별로 복원하고 병합 대상의 저장·재읽기 뒤에만 개인 원본을 제거한다", () => {
    const solo = roomSnapshot("solo-theme");
    const other = roomSnapshot("other-theme");
    localStorage.setItem(soloKey, solo);
    localStorage.setItem(otherKey, other);
    const { result, rerender } = renderHook((props) => useVirtualSpaceYjsDoc(props), { initialProps: input });
    expect(result.current.hasPendingSoloMerge).toBe(true);
    act(() => { expect(result.current.mergeSoloToCloud()).toBe(true); });
    expect(localStorage.getItem(soloKey)).toBeNull();
    expect(result.current.hasPendingSoloMerge).toBe(false);
    const restored = createVirtualSpaceYjsDoc(localStorage.getItem(roomKey));
    expect(restored.getMap("roomPreset").get("themeId")).toBe("solo-theme");
    restored.destroy();
    expect(localStorage.getItem(otherKey)).toBe(other);
    rerender({ ...input, scopeId: "project-b:room-b" });
    expect(result.current.state.roomPreset?.themeId).toBe("other-theme");
  });

  it("대상 쓰기가 거부되면 개인 원본과 재시도 상태를 보존한다", () => {
    const solo = roomSnapshot("unsaved-theme");
    localStorage.setItem(soloKey, solo);
    const { result } = renderHook(() => useVirtualSpaceYjsDoc(input));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("가득 참", "QuotaExceededError"); });
    act(() => { expect(result.current.mergeSoloToCloud()).toBe(false); });
    expect(localStorage.getItem(soloKey)).toBe(solo);
    expect(localStorage.getItem(roomKey)).toBeNull();
    expect(result.current.hasPendingSoloMerge).toBe(true);
    expect(result.current.state.roomPreset?.themeId).toBe("unsaved-theme");
  });

  it("방 전환 전에 보관한 콜백으로 다른 방 문서에 병합하지 않는다", () => {
    const solo = roomSnapshot("old-room-theme");
    const other = roomSnapshot("new-room-theme");
    localStorage.setItem(soloKey, solo);
    localStorage.setItem(otherKey, other);
    const { result, rerender } = renderHook((props) => useVirtualSpaceYjsDoc(props), { initialProps: input });
    const previousMerge = result.current.mergeSoloToCloud;
    rerender({ ...input, scopeId: "project-b:room-b" });
    act(() => { expect(previousMerge()).toBe(false); });
    expect(result.current.state.roomPreset?.themeId).toBe("new-room-theme");
    expect(localStorage.getItem(soloKey)).toBe(solo);
    expect(localStorage.getItem(otherKey)).toBe(other);
    expect(localStorage.getItem(roomKey)).toBeNull();
  });

  it("대상 저장이 조용히 누락돼도 재읽기 검증이 원본 삭제를 막는다", () => {
    const solo = roomSnapshot("retained-theme");
    localStorage.setItem(soloKey, solo);
    const { result } = renderHook(() => useVirtualSpaceYjsDoc(input));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => undefined);
    act(() => { expect(result.current.mergeSoloToCloud()).toBe(false); });
    expect(localStorage.getItem(soloKey)).toBe(solo);
    expect(result.current.hasPendingSoloMerge).toBe(true);
  });

  it("병합 도중 갱신된 개인 원본과 삭제가 거부된 원본을 보존한다", () => {
    const solo = roomSnapshot("initial-theme");
    const newer = roomSnapshot("newer-theme");
    localStorage.setItem(soloKey, solo);
    const { result } = renderHook(() => useVirtualSpaceYjsDoc(input));
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      setItem.call(this, key, value);
      if (key === roomKey) setItem.call(this, soloKey, newer);
    });
    act(() => { expect(result.current.mergeSoloToCloud()).toBe(false); });
    expect(localStorage.getItem(soloKey)).toBe(newer);
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("삭제 거부"); });
    act(() => { expect(result.current.mergeSoloToCloud()).toBe(false); });
    expect(localStorage.getItem(soloKey)).toBe(newer);
    expect(result.current.hasPendingSoloMerge).toBe(true);
  });

  it("손상된 Yjs 원본을 빈 문서로 간주하여 소비하지 않는다", () => {
    localStorage.setItem(soloKey, "broken-yjs-update");
    const { result } = renderHook(() => useVirtualSpaceYjsDoc(input));
    act(() => { expect(result.current.mergeSoloToCloud()).toBe(false); });
    expect(localStorage.getItem(soloKey)).toBe("broken-yjs-update");
    expect(localStorage.getItem(roomKey)).toBeNull();
  });

  it.each([
    { canEdit: false }, { personal: true }, { signedIn: false },
  ])("읽기 전용 또는 개인 모드에서는 개인 원본을 소비하지 않는다: %j", (override) => {
    const solo = roomSnapshot("personal-theme");
    localStorage.setItem(soloKey, solo);
    const { result } = renderHook(() => useVirtualSpaceYjsDoc({ ...input, ...override }));
    act(() => { expect(result.current.mergeSoloToCloud()).toBe(false); });
    expect(localStorage.getItem(soloKey)).toBe(solo);
    expect(localStorage.getItem(roomKey)).toBeNull();
  });
});

describe("가상 공간 멀티피어(DirectPort) 및 멀티탭(BroadcastChannel) 실시간 Yjs 수렴", () => {
  function createInMemoryDirectMesh() {
    type Listener = (sender: { sessionId: string; displayName: string; role: "editor" }, payload: string) => void;
    const peers = new Map<string, { participant: { sessionId: string; displayName: string; role: "editor" }; listeners: Set<Listener> }>();
    const connect = (sessionId: string, displayName: string) => {
      const participant = { sessionId, displayName, role: "editor" as const };
      const listeners = new Set<Listener>();
      peers.set(sessionId, { participant, listeners });
      return {
        getPeers: () => [...peers.values()].map((entry) => entry.participant),
        send: (targetSessionId: string, payload: string) => {
          const target = peers.get(targetSessionId);
          if (!target) return false;
          for (const fn of target.listeners) fn(participant, payload);
          return true;
        },
        subscribe: (listener: Listener) => {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        },
      };
    };
    return { connect };
  }

  it("DirectPort(WebSocket/WebRTC) 원격 피어가 뒤늦게 입장해도 상태벡터 핸드셰이크로 기존 컷 인계와 검수 핀을 즉시 동기화한다", () => {
    const mesh = createInMemoryDirectMesh();
    const portA = mesh.connect("peer-a", "선화작가");
    const { result: hookA } = renderHook(() =>
      useVirtualSpaceYjsDoc({
        scopeId: "work-live:hq",
        selfSessionId: "peer-a",
        selfDisplayName: "선화작가",
        personal: false,
        signedIn: true,
        directPort: portA,
        canEdit: true,
      }),
    );

    act(() => {
      hookA.current.createCutHandoff({
        episodeLabel: "EP.12",
        cutLabel: "#18",
        fromStage: "line",
        toStage: "color",
        note: "선화 완료, 밑색 부탁해요",
        urgent: true,
      });
      hookA.current.addReviewPin({
        cutId: "EP.12-#18",
        x: 0.42,
        y: 0.68,
        comment: "어깨 명암 경계 확인",
      });
    });

    // 다른 기기·브라우저에서 접속하는 원격 피어를 모사하기 위해 localStorage를 비운 뒤 연결한다.
    localStorage.clear();
    const portB = mesh.connect("peer-b", "채색어시");
    const { result: hookB } = renderHook(() =>
      useVirtualSpaceYjsDoc({
        scopeId: "work-live:hq",
        selfSessionId: "peer-b",
        selfDisplayName: "채색어시",
        personal: false,
        signedIn: true,
        directPort: portB,
        canEdit: true,
      }),
    );

    expect(hookB.current.state.cutHandoffs).toHaveLength(1);
    expect(hookB.current.state.cutHandoffs?.[0]).toMatchObject({
      episodeLabel: "EP.12",
      cutLabel: "#18",
      fromStage: "line",
      toStage: "color",
      urgent: true,
    });
    expect(hookB.current.state.reviewPins).toHaveLength(1);
    expect(hookB.current.state.reviewPins[0]?.comment).toBe("어깨 명암 경계 확인");
  });

  it("DirectPort 두 피어 간 컷 인계 등록·수락·공정 완료·완료 정리가 양방향 실시간 수렴한다", () => {
    const mesh = createInMemoryDirectMesh();
    const portA = mesh.connect("peer-a", "선화작가");
    const portB = mesh.connect("peer-b", "PD검수");

    const { result: hookA } = renderHook(() =>
      useVirtualSpaceYjsDoc({
        scopeId: "work-live:episode-12",
        selfSessionId: "peer-a",
        selfDisplayName: "선화작가",
        personal: false,
        signedIn: true,
        directPort: portA,
        canEdit: true,
      }),
    );
    localStorage.clear();
    const { result: hookB } = renderHook(() =>
      useVirtualSpaceYjsDoc({
        scopeId: "work-live:episode-12",
        selfSessionId: "peer-b",
        selfDisplayName: "PD검수",
        personal: false,
        signedIn: true,
        directPort: portB,
        canEdit: true,
      }),
    );

    act(() => {
      hookA.current.createCutHandoff({
        episodeLabel: "EP.12",
        cutLabel: "#21",
        fromStage: "lettering",
        toStage: "review",
        note: "식자 배치 완료",
      });
    });

    const handoffId = hookB.current.state.cutHandoffs?.[0]?.id;
    expect(handoffId).toBeTruthy();

    act(() => {
      hookB.current.acceptCutHandoff(handoffId!);
    });
    expect(hookA.current.state.cutHandoffs?.[0]?.assigneeName).toBe("PD검수");
    expect(hookA.current.state.cutHandoffs?.[0]?.status).toBe("in-progress");

    act(() => {
      hookB.current.advanceCutHandoff(handoffId!);
    });
    expect(hookA.current.state.cutHandoffs?.[0]?.status).toBe("done");

    act(() => {
      hookB.current.clearCompletedCutHandoffs();
    });
    expect(hookA.current.state.cutHandoffs).toEqual([]);
    expect(hookB.current.state.cutHandoffs).toEqual([]);
  });

  it("BroadcastChannel 멀티 탭 환경에서 컷 인계 등록·수락·완료 정리가 탭 간 즉시 동기화된다", () => {
    const channels = new Map<string, Set<MockBroadcastChannel>>();
    class MockBroadcastChannel {
      readonly name: string;
      private readonly listeners = new Set<(event: MessageEvent<unknown>) => void>();
      constructor(name: string) {
        this.name = name;
        if (!channels.has(name)) channels.set(name, new Set());
        channels.get(name)!.add(this);
      }
      addEventListener(type: string, fn: (event: MessageEvent<unknown>) => void) {
        if (type === "message") this.listeners.add(fn);
      }
      removeEventListener(type: string, fn: (event: MessageEvent<unknown>) => void) {
        if (type === "message") this.listeners.delete(fn);
      }
      postMessage(data: unknown) {
        for (const peer of channels.get(this.name) ?? []) {
          if (peer === this) continue;
          for (const fn of peer.listeners) {
            fn({ data } as MessageEvent<unknown>);
          }
        }
      }
      close() {
        channels.get(this.name)?.delete(this);
        this.listeners.clear();
      }
    }
    vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);

    const { result: tabA } = renderHook(() =>
      useVirtualSpaceYjsDoc({
        scopeId: "solo-atelier",
        selfSessionId: "tab-a",
        selfDisplayName: "작가탭A",
        personal: true,
        signedIn: false,
        canEdit: true,
      }),
    );
    const { result: tabB } = renderHook(() =>
      useVirtualSpaceYjsDoc({
        scopeId: "solo-atelier",
        selfSessionId: "tab-b",
        selfDisplayName: "작가탭B",
        personal: true,
        signedIn: false,
        canEdit: true,
      }),
    );

    act(() => {
      tabA.current.createCutHandoff({
        episodeLabel: "EP.05",
        cutLabel: "#09",
        fromStage: "review",
        toStage: "done",
        urgent: true,
      });
    });

    expect(tabB.current.state.cutHandoffs).toHaveLength(1);
    expect(tabB.current.state.cutHandoffs?.[0]?.cutLabel).toBe("#09");

    act(() => {
      tabB.current.clearCompletedCutHandoffs();
    });
    expect(tabA.current.state.cutHandoffs).toEqual([]);
  });

  it("화이트보드 메모 포스트잇 가져오기 중복 방지와 팀 공지 상단 고정·삭제가 Yjs에 반영된다", () => {
    const { result } = renderHook(() => useVirtualSpaceYjsDoc(input));
    act(() => {
      result.current.importBoardNoteAsSticky({ id: "bn-1", kind: "note", ownerSessionId: "peer-1", ownerEpoch: "e1", revision: 1, color: "#ffd166", x: 0.3, y: 0.4, text: "배경 소실점 보정" });
      result.current.importBoardNoteAsSticky({ id: "bn-1", kind: "note", ownerSessionId: "peer-1", ownerEpoch: "e1", revision: 1, color: "#ffd166", x: 0.3, y: 0.4, text: "배경 소실점 보정" });
      result.current.addBulletin("마감 공지", "23시 최종 업로드");
    });
    expect(result.current.state.stickyNotes).toHaveLength(1);
    expect(result.current.state.stickyNotes[0]?.id).toBe("imported-bn-1");
    const bulId = result.current.state.bulletins[0]?.id;
    expect(bulId).toBeTruthy();
    act(() => { result.current.toggleBulletinPinned(bulId!); });
    expect(result.current.state.bulletins[0]?.pinned).toBe(true);
    act(() => { result.current.removeBulletin(bulId!); });
    expect(result.current.state.bulletins).toEqual([]);
  });
});

it("브라우저 Base64로 바이너리를 왕복하고 손상된 입력을 거부한다", () => {
  const bytes = new Uint8Array([0, 127, 128, 254, 255]);
  expect(encodeYjsUpdateBase64(bytes)).toBe("AH+A/v8=");
  expect(decodeYjsUpdateBase64("AH+A/v8=")).toEqual(bytes);
  expect(decodeYjsUpdateBase64("!not base64!")).toBeNull();
});
