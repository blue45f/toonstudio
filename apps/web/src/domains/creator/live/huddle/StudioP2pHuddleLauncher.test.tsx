// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Profiler, StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_STUDIO_LIVE_CONTEXT, StudioLiveCollaborationContext, type StudioLiveCollaborationContextValue } from "../studio-live-collaboration-context";
import type { StudioLivePeer, StudioLiveRoom, StudioLiveRoomEvent } from "../studio-live-collaboration-room";
import StudioP2pHuddleLauncher from "./StudioP2pHuddleLauncher";
import { clearPendingStudioP2pHuddleOpen, closeStudioP2pHuddle, openStudioP2pHuddle, queuePendingStudioP2pHuddleOpen, consumePendingStudioP2pHuddleOpen, STUDIO_P2P_HUDDLE_CLOSE_EVENT, STUDIO_P2P_HUDDLE_CLOSED_EVENT, StudioP2pHuddleOwnerContext } from "./studio-p2p-huddle-events";
import { resetStudioStrokeFocusActivityForTests, setStudioStrokeFocusActivity } from "../../studio-stroke-focus-activity";
import { studioHuddleAudioFocusSnapshot } from "./studio-p2p-huddle-audio-focus";
import { registerStudioHuddleAuthority } from "./studio-p2p-huddle-authority";

const track = { kind: "audio", stop: vi.fn(), onended: null };
const stream = { getTracks: () => [track] };
const getUserMedia = vi.fn(async () => stream);
function environment() {
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("RTCPeerConnection", class {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.stubGlobal("MediaStream", class { constructor(private tracks: unknown[]) {} getTracks() { return this.tracks; } getAudioTracks() { return this.tracks.filter((track) => (track as { kind: string }).kind === "audio"); } getVideoTracks() { return this.tracks.filter((track) => (track as { kind: string }).kind === "video"); } });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
}
function fixture(workId = "work-a", supported = true) {
  return { workId, ready: true, mode: supported ? "server" : "local", participant: { sessionId: "a", role: "editor", displayName: "작가" },
    direct: supported ? { getPeers: () => [], send: () => false, subscribe: () => () => undefined } : null,
    subscribe: () => () => undefined, subscribeVoice: () => () => undefined,
  } as unknown as StudioLiveRoom;
}
// 떠 있는 알약은 동료가 있을 때만 보인다 — 대화 흐름 시험은 동료 한 명이 들어온 방을 기본으로 쓴다.
const TEAMMATE = { sessionId: "b", role: "editor", displayName: "동료", visibility: "active", pageId: null, lastSeenAt: 0 } as unknown as StudioLivePeer;
function view(room: StudioLiveRoom | null, canChat = true, overrides: Partial<StudioLiveCollaborationContextValue> = {}, placement: "floating" | "inline" = "floating", idleChromeTargetId?: string) {
  return <StudioLiveCollaborationContext.Provider value={{ ...EMPTY_STUDIO_LIVE_CONTEXT, room, canChat, availability: "ready", peers: [TEAMMATE], ...overrides }}>
    <StudioP2pHuddleLauncher placement={placement} idleChromeTargetId={idleChromeTargetId} />
  </StudioLiveCollaborationContext.Provider>;
}
afterEach(() => { resetStudioStrokeFocusActivityForTests(); cleanup(); document.getElementById("studio-collaboration-huddle-slot")?.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); getUserMedia.mockClear(); track.stop.mockClear(); });
describe("P2P launcher while working alone", () => {
  it("화면이 마련해 둔 자리에 들어가는 단추는 혼자여도 그대로 둔다(떠 있는 알약만 걷는다)", async () => {
    environment();
    const slot = document.createElement("div"); slot.id = "studio-collaboration-huddle-slot"; document.body.append(slot);
    render(view(fixture(), true, { peers: [] }, "floating", "studio-collaboration-huddle-slot"));
    expect(await screen.findByRole("button", { name: "채팅·통화" })).toBeTruthy();
    expect(slot.querySelector("[data-studio-huddle-placement='inline']")).toBeTruthy();
  });
  it("혼자일 때는 캔버스 위 채팅·통화 알약을 띄우지 않는다", () => {
    environment();
    render(view(fixture(), true, { peers: [] }));
    expect(screen.queryByRole("button", { name: "채팅·통화" })).toBeNull();
    expect(screen.queryByRole("complementary", { name: "협업 대화" })).toBeNull();
  });

  it("동료가 들어오면 채팅·통화 알약이 다시 나타난다", () => {
    environment();
    const room = fixture();
    const rendered = render(view(room, true, { peers: [] }));
    expect(screen.queryByRole("button", { name: "채팅·통화" })).toBeNull();
    rendered.rerender(view(room, true, { peers: [TEAMMATE] }));
    expect(screen.getByRole("button", { name: "채팅·통화" })).toBeTruthy();
  });

  it("마지막 동료가 나가도 초점이 단추에 있는 동안은 남기고, 초점이 떠나면 숨긴다", () => {
    environment();
    const room = fixture();
    const rendered = render(view(room, true, { peers: [TEAMMATE] }));
    const trigger = screen.getByRole("button", { name: "채팅·통화" });
    act(() => trigger.focus());
    rendered.rerender(view(room, true, { peers: [] }));
    expect(screen.getByRole("button", { name: "채팅·통화" })).toBe(trigger);
    expect(document.activeElement).toBe(trigger);
    act(() => trigger.blur());
    expect(screen.queryByRole("button", { name: "채팅·통화" })).toBeNull();
  });

  it("대화가 막혀 독이 사라지면 초점 표시도 지워서, 다시 열렸을 때 혼자면 알약을 띄우지 않는다", () => {
    environment();
    const room = fixture();
    const rendered = render(view(room, true, { peers: [TEAMMATE] }));
    act(() => screen.getByRole("button", { name: "채팅·통화" }).focus());
    // 독이 통째로 사라지면 blur가 오지 않는다.
    rendered.rerender(view(room, false, { peers: [TEAMMATE] }));
    expect(screen.queryByRole("button", { name: "채팅·통화" })).toBeNull();
    rendered.rerender(view(room, true, { peers: [] }));
    expect(screen.queryByRole("button", { name: "채팅·통화" })).toBeNull();
  });

  it("혼자여도 다른 화면이 대화를 열면 패널을 보여 준다", () => {
    environment();
    render(view(fixture(), true, { peers: [] }));
    act(() => openStudioP2pHuddle({ source: "toolbar" }));
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "대화 패널 접기" }));
    expect(screen.queryByRole("button", { name: "채팅·통화" })).toBeNull();
  });

  it("마운트 전에 대기열에 쌓인 open 요청을 마운트 직후 소비해 패널을 연다", () => {
    environment();
    queuePendingStudioP2pHuddleOpen({ source: "toolbar" });
    render(view(fixture(), true, { peers: [] }));
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" })).toBeTruthy();
    expect(consumePendingStudioP2pHuddleOpen()).toBeNull();
  });

  it("close 이벤트는 대기 중인 open 요청을 비운다(conversationId 없음 또는 일치)", () => {
    const detail = { conversationId: "c1", peerIds: ["p1"], source: "unknown" } as const;
    queuePendingStudioP2pHuddleOpen(detail);
    clearPendingStudioP2pHuddleOpen("other");
    expect(consumePendingStudioP2pHuddleOpen()).toMatchObject({ conversationId: "c1" });
    queuePendingStudioP2pHuddleOpen(detail);
    clearPendingStudioP2pHuddleOpen("c1");
    expect(consumePendingStudioP2pHuddleOpen()).toBeNull();
    environment();
    render(view(fixture(), true, { peers: [] }));
    queuePendingStudioP2pHuddleOpen(detail);
    act(() => { window.dispatchEvent(new CustomEvent(STUDIO_P2P_HUDDLE_CLOSE_EVENT, { detail: {} })); });
    expect(consumePendingStudioP2pHuddleOpen()).toBeNull();
  });

  it("준비 상태가 마운트 직후 바뀌어도 소비한 open 요청을 잃지 않고, 소유자가 다른 요청은 건드리지 않는다", () => {
    environment();
    queuePendingStudioP2pHuddleOpen({ source: "toolbar" }, "owner-a");
    const first = render(view(fixture(), true, { peers: [] }));
    // 소유자 없는 런처(inline)는 owner-a의 요청을 소비하지 않는다.
    expect(screen.queryByRole("button", { name: "동의하고 P2P 채팅 참여" })).toBeNull();
    first.unmount();
    clearPendingStudioP2pHuddleOpen("c1", "owner-b");
    expect(consumePendingStudioP2pHuddleOpen("owner-b")).toBeNull();
    clearPendingStudioP2pHuddleOpen(undefined, "owner-a");
    expect(consumePendingStudioP2pHuddleOpen("owner-a")).toBeNull();
    queuePendingStudioP2pHuddleOpen({ source: "toolbar" });
    const second = render(view(fixture(), true, { peers: [] }));
    second.rerender(view(fixture(), true, { peers: [] }));
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" })).toBeTruthy();
  });

  it("작업실 안 패널(inline)은 혼자여도 그대로 둔다", () => {
    environment();
    render(view(fixture(), true, { peers: [] }, "inline"));
    expect(screen.getByRole("button", { name: "채팅·통화" })).toBeTruthy();
  });
});

describe("P2P launcher consent and lifetime", () => {
  it("대기 중 제어만 함께 작업 슬롯에 두고 사용자가 연 대화 패널은 접힘 밖에 유지한다", () => {
    environment();
    const slot = document.createElement("div"); slot.id = "studio-collaboration-huddle-slot"; document.body.append(slot);
    render(view(fixture(), true, {}, "floating", slot.id));
    const trigger = screen.getByRole("button", { name: "채팅·통화" });
    expect(slot.contains(trigger)).toBe(true);
    expect(trigger.closest("aside")?.dataset.studioHuddlePlacement).toBe("inline");
    trigger.focus();
    fireEvent.click(trigger);
    const opened = screen.getByRole("complementary", { name: "협업 대화" });
    expect(slot.contains(opened)).toBe(false);
    expect(opened.dataset.studioHuddlePlacement).toBe("floating");
    const close = screen.getByRole("button", { name: "대화 패널 접기" });
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    expect(slot.contains(screen.getByRole("button", { name: "채팅·통화" }))).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "채팅·통화" }));
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("참여한 통화는 슬롯이 숨겨져도 마이크와 나가기 경로 및 같은 세션을 유지한다", async () => {
    environment();
    const slot = document.createElement("div"); slot.id = "studio-collaboration-huddle-slot"; document.body.append(slot);
    render(view(fixture(), true, {}, "floating", slot.id));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "대화 패널 접기" }));
    slot.hidden = true;
    const dock = screen.getByRole("complementary", { name: "협업 대화" });
    expect(slot.contains(dock)).toBe(false);
    expect(dock.dataset.studioShellForceVisible).toBe("true");
    expect(getUserMedia).toHaveBeenCalledOnce(); expect(track.stop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /P2P 대화 중/u }));
    fireEvent.click(screen.getByRole("button", { name: "마이크 끄기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 켜기" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "나가기" }));
    expect(studioHuddleAudioFocusSnapshot()).toBe(false);
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("keeps inline controls in normal flow instead of covering the create action", () => {
    environment(); render(view(fixture(), true, {}, "inline"));
    const dock = screen.getByRole("complementary", { name: "협업 대화" });
    expect(dock.dataset.studioHuddlePlacement).toBe("inline");
    expect(dock.classList.contains("fixed")).toBe(false);
    expect(dock.hasAttribute("data-studio-shell-floating-target")).toBe(false);
    const trigger = screen.getByRole("button", { name: "채팅·통화" });
    fireEvent.click(trigger);
    expect(document.getElementById(trigger.getAttribute("aria-controls")!)?.hidden).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
  });
  it("keeps a failed room visible and offers retry for a transient connection failure", () => {
    environment(); const retryServer = vi.fn();
    render(view(null, true, { availability: "error", mode: "server", serverAvailable: true, retryServer }));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "공동작업 연결 다시 확인" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(retryServer).toHaveBeenCalledOnce(); expect(getUserMedia).not.toHaveBeenCalled();
  });
  it("shows automatic recovery rather than asking users to check service configuration", () => {
    environment(); const retryServer = vi.fn();
    render(view(null, true, { availability: "error", mode: "server", serverAvailable: true, retryServer, connectionRecovery: "waiting" }));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(screen.getByText("채팅·통화 연결을 자동으로 복구하고 있어요.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(retryServer).not.toHaveBeenCalled(); expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("allows an admitted RTC room to chat despite a non-terminal document sync warning", () => {
    environment();
    render(view(fixture(), true, { availability: "error", error: "원고 저장소를 사용할 수 없습니다." }));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    const join = screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" });
    expect(join.hasAttribute("disabled")).toBe(false);
    fireEvent.click(join);
    expect(screen.getByRole("button", { name: "마이크 켜기" })).toBeTruthy();
    expect(getUserMedia).not.toHaveBeenCalled();
  });
  it("keeps an active call across document-only warnings and recovery to ready", async () => {
    environment();
    const room = fixture();
    const rendered = render(view(room));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy());
    rendered.rerender(view(room, true, { availability: "error", error: "원고 저장 경고",
      sync: { ...EMPTY_STUDIO_LIVE_CONTEXT.sync, phase: "durability-risk", transportReady: true } }));
    expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy();
    expect(track.stop).not.toHaveBeenCalled();
    expect(studioHuddleAudioFocusSnapshot()).toBe(true);
    rendered.rerender(view(room));
    expect(track.stop).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("supports text-only participation without camera or microphone APIs", () => {
    environment();
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    render(view(fixture()));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    for (const name of ["마이크 켜기", "카메라 켜기", "화면 공유"]) {
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
    }
    expect(studioHuddleAudioFocusSnapshot()).toBe(true);
    expect(getUserMedia).not.toHaveBeenCalled();
  });
  it.each([
    ["insecure-context", "isSecureContext", false],
    ["webrtc-unsupported", "RTCPeerConnection", undefined],
  ] as const)("explains %s without requesting devices", (reason, key, value) => {
    environment(); vi.stubGlobal(key, value);
    render(view(fixture(), true, { serverAvailable: true }));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(document.querySelector(`[data-studio-huddle-availability="${reason}"]`)).toBeTruthy();
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "공동작업 연결 다시 확인" })).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it.each(["local-only", "direct-unavailable"] as const)("keeps service-owned %s setup out of user actions", (reason) => {
    environment(); const retryServer = vi.fn();
    const room = reason === "local-only" ? fixture("local", false)
      : { ...fixture(), direct: null } as unknown as StudioLiveRoom;
    render(view(room, true, { serverAvailable: true, retryServer }));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(document.querySelector(`[data-studio-huddle-availability="${reason}"]`)).toBeTruthy();
    expect(screen.getByText(/사용자 설정은 필요하지 않아요/)).toBeTruthy();
    expect(screen.queryByText(/P2P 운영 설정/)).toBeNull();
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(retryServer).not.toHaveBeenCalled(); expect(getUserMedia).not.toHaveBeenCalled();
  });

  it.each(["revoked", "admission-denied", "recovery-required", "unsupported-jam"] as const)("keeps %s blocked even if an old direct port is present", (phase) => {
    environment(); render(view(fixture(), true, { serverAvailable: true,
      sync: { ...EMPTY_STUDIO_LIVE_CONTEXT.sync, phase } }));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "공동작업 연결 다시 확인" })).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
  });
  it("updates a stable room on transport events and stops capture on real disconnect", async () => {
    environment(); let connected = false;
    const port = fixture().direct;
    const listeners = new Set<(event: StudioLiveRoomEvent) => void>();
    const room = { ...fixture(), get ready() { return connected; },
      get direct() { return connected ? port : null; },
      subscribe: (listener: (event: StudioLiveRoomEvent) => void) => {
        listeners.add(listener); return () => { listeners.delete(listener); };
      },
    } as unknown as StudioLiveRoom;
    render(view(room, true, { availability: "connecting" }));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }).hasAttribute("disabled")).toBe(true);
    const update = (ready: boolean) => act(() => {
      connected = ready;
      for (const listener of [...listeners]) listener({ type: "transport-status",
        status: { state: ready ? "ready" : "disconnected", message: "Connection update", recoverable: true } });
    });
    update(true);
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy());
    update(false);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }).hasAttribute("disabled")).toBe(true);
    update(true);
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }).hasAttribute("disabled")).toBe(false);
    expect(getUserMedia).toHaveBeenCalledOnce();
  });
  it("requires a matching private capability and cancels an outstanding device prompt when it is revoked",async()=>{
    environment();render(view(fixture()));let valid=true,notify=()=>{};
    const capability=registerStudioHuddleAuthority({conversationId:"private",peerIds:["b"],valid:()=>valid,subscribe:fn=>{notify=fn;return()=>{};}});
    act(()=>openStudioP2pHuddle({conversationId:"private",peerIds:["b"],authorityToken:"invented"}));
    expect(screen.queryByRole("button",{name:"동의하고 P2P 채팅 참여"})).toBeNull();
    act(()=>openStudioP2pHuddle({conversationId:"private",peerIds:["b"],authorityToken:capability.token}));
    expect(getUserMedia).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("button",{name:"동의하고 P2P 채팅 참여"}));
    let finish!:(value:typeof stream)=>void;getUserMedia.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    fireEvent.click(screen.getByRole("button",{name:"마이크 켜기"}));
    act(()=>{valid=false;notify();});await act(async()=>{finish(stream);await Promise.resolve();});
    expect(track.stop).toHaveBeenCalledOnce();expect(studioHuddleAudioFocusSnapshot()).toBe(false);
    expect(screen.queryByRole("button",{name:"마이크 끄기"})).toBeNull();capability.dispose();
  });
  it("gives joined Huddles local playback priority without capturing devices or treating a panel open as a call", () => {
    environment(); const mounted = render(view(fixture()));
    expect(studioHuddleAudioFocusSnapshot()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(studioHuddleAudioFocusSnapshot()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    expect(studioHuddleAudioFocusSnapshot()).toBe(true); expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "대화 패널 접기" }));
    window.dispatchEvent(new Event("blur"));
    expect(studioHuddleAudioFocusSnapshot()).toBe(true);
    mounted.unmount(); expect(studioHuddleAudioFocusSnapshot()).toBe(false);
  });
  it("keeps devices off until an explicit media action and preserves calls while collapsed", async () => {
    environment(); render(view(fixture()));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy());
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "대화 패널 접기" }));
    expect(track.stop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /P2P 대화 중/ }));
    fireEvent.click(screen.getByRole("button", { name: "나가기" }));
    expect(track.stop).toHaveBeenCalledOnce();
  });
  it("starts the virtual studio only after explicit P2P participation", () => {
    environment(); render(view(fixture()));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(screen.queryByRole("application", { name: /가상 스튜디오 지도/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    expect(screen.getByRole("application", { name: /가상 스튜디오 지도/ })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /근접 미디어/ })).toBeTruthy();
    expect(getUserMedia).not.toHaveBeenCalled();
  });
  it("collapses an expanded huddle during a canvas stroke without leaving", () => {
    environment(); render(view(fixture()));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    const panel = document.querySelector<HTMLElement>("[data-studio-p2p-huddle]");
    expect(panel?.hidden).toBe(false);

    act(() => setStudioStrokeFocusActivity("canvas-stroke", true));

    expect(panel?.hidden).toBe(true);
    expect(screen.getByRole("button", { name: /P2P 대화 중/ })).toBeTruthy();
    expect(track.stop).not.toHaveBeenCalled();
  });
  it.each(["room", "permission"])("releases capture on %s changes", async (change) => {
    environment(); const original = fixture(); const rendered = render(view(original));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy());
    rendered.rerender(view(change === "room" ? fixture("work-b") : original, change !== "permission"));
    expect(track.stop).toHaveBeenCalledOnce();
  });
  it("disables participation without a strict RTC port", () => {
    environment(); render(view(fixture("local", false)));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }).hasAttribute("disabled")).toBe(true);
    expect(getUserMedia).not.toHaveBeenCalled();
  });
  it("접힌 허들은 획에 반응해 렌더하지 않고 열린 허들은 새 획에서 닫힌다", async () => {
    environment();
    const onRender = vi.fn();
    render(<Profiler id="huddle" onRender={onRender}>{view(fixture())}</Profiler>);
    await act(async () => {});
    const trigger = screen.getByRole("button", { name: "채팅·통화" });
    const commits: number[] = [];
    const stroke = (pressed: boolean) => {
      onRender.mockClear();
      act(() => setStudioStrokeFocusActivity("canvas-stroke", pressed));
      commits.push(onRender.mock.calls.length);
    };

    stroke(true);
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    stroke(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    stroke(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    stroke(false);
    expect(commits).toEqual([0, 0, 1, 0]);
  });

  it("does not expose publishing controls to viewers", () => {
    environment(); render(view(fixture(), false));
    expect(screen.queryByRole("button", { name: "채팅·통화" })).toBeNull();
  });
  it("keeps an accepted conversation fixed and closes only its matching leave event", async () => {
    environment(); render(view(fixture()));
    act(() => openStudioP2pHuddle({ source: "virtual-space", conversationId: "conversation-one", peerIds: ["b"] }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    expect(screen.queryByRole("checkbox", { name: /근접 미디어/ })).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy());

    act(() => closeStudioP2pHuddle({ conversationId: "conversation-old" }));
    act(() => openStudioP2pHuddle({ conversationId: "conversation-one", peerIds: ["b"] }));
    expect(track.stop).not.toHaveBeenCalled();
    act(() => closeStudioP2pHuddle({ conversationId: "conversation-one" }));
    expect(track.stop).toHaveBeenCalledOnce();
    expect(document.querySelector<HTMLElement>("[data-studio-p2p-huddle]")?.hidden).toBe(true);
  });
  it.each([
    { conversationId: "conversation-two", peerIds: ["b"] },
    { conversationId: "conversation-one", peerIds: ["b", "c"] },
    { source: "toolbar" as const },
  ])("revokes capture before changing the consented audience to %j", async (next) => {
    environment(); render(view(fixture()));
    act(() => openStudioP2pHuddle({ conversationId: "conversation-one", peerIds: ["b"] }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy());
    act(() => openStudioP2pHuddle(next));
    expect(track.stop).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    expect(screen.getByRole("button", { name: "마이크 켜기" })).toBeTruthy();
    expect(getUserMedia).toHaveBeenCalledOnce();
  });
  it("does not let virtual cleanup close a general toolbar call", async () => {
    environment(); render(view(fixture()));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy());
    act(() => closeStudioP2pHuddle({ conversationId: "conversation-old" }));
    expect(track.stop).not.toHaveBeenCalled();
  });

  it.each(["manual", "command", "switch", "transport", "unmount"])("notifies scoped %s closure once after capture stops, even if social cleanup replies", async (reason) => {
    environment();
    let terminate: (() => void) | undefined;
    const room = { ...fixture(), subscribeVoice: (listener: (event: { type: string }) => void) => {
      terminate = () => listener({ type: "terminal" }); return () => undefined;
    } } as unknown as StudioLiveRoom;
    const rendered = render(view(room));
    act(() => openStudioP2pHuddle({ conversationId: "conversation-one", peerIds: ["b"] }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "마이크 끄기" })).toBeTruthy());
    const closed = vi.fn((event: Event) => {
      const detail = (event as CustomEvent<{ conversationId: string }>).detail;
      expect(track.stop).toHaveBeenCalledOnce();
      expect(detail).toEqual({ conversationId: "conversation-one" });
      closeStudioP2pHuddle(detail);
    });
    globalThis.addEventListener(STUDIO_P2P_HUDDLE_CLOSED_EVENT, closed);
    try {
      if (reason === "manual") fireEvent.click(screen.getByRole("button", { name: "나가기" }));
      else if (reason === "command") act(() => closeStudioP2pHuddle({ conversationId: "conversation-one" }));
      else if (reason === "switch") act(() => openStudioP2pHuddle({ conversationId: "conversation-two", peerIds: ["c"] }));
      else if (reason === "transport") act(() => terminate?.());
      else rendered.unmount();
      expect(closed).toHaveBeenCalledOnce();
      act(() => closeStudioP2pHuddle({ conversationId: "conversation-one" }));
      expect(closed).toHaveBeenCalledOnce();
    } finally {
      globalThis.removeEventListener(STUDIO_P2P_HUDDLE_CLOSED_EVENT, closed);
    }
  });
  it("keeps a conversation staged before signaling connects once the room becomes ready", () => {
    environment();
    const closed = vi.fn();
    globalThis.addEventListener(STUDIO_P2P_HUDDLE_CLOSED_EVENT, closed);
    try {
      const rendered = render(view(null, true, { availability: "connecting", peers: [] }));
      act(() => openStudioP2pHuddle({ source: "virtual-space", conversationId: "conv-connect", peerIds: ["b"] }));
      const join = screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" });
      expect(join.hasAttribute("disabled")).toBe(true);
      expect(closed).not.toHaveBeenCalled();
      rendered.rerender(view(fixture(), true, { peers: [] }));
      expect(closed).not.toHaveBeenCalled();
      const ready = screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" });
      expect(ready.hasAttribute("disabled")).toBe(false);
      fireEvent.click(ready);
      expect(document.querySelector('[data-studio-p2p-conversation="conv-connect"]')).toBeTruthy();
    } finally {
      globalThis.removeEventListener(STUDIO_P2P_HUDDLE_CLOSED_EVENT, closed);
    }
  });
  it("notifies cancellation of a pending scoped join without notifying general calls", () => {
    environment(); render(view(fixture()));
    const closed = vi.fn();
    globalThis.addEventListener(STUDIO_P2P_HUDDLE_CLOSED_EVENT, closed);
    try {
      act(() => openStudioP2pHuddle({ conversationId: "conversation-pending", peerIds: ["b"] }));
      act(() => closeStudioP2pHuddle({ conversationId: "conversation-pending" }));
      expect(closed).toHaveBeenCalledOnce();
      expect(getUserMedia).not.toHaveBeenCalled();
      act(() => openStudioP2pHuddle({ source: "toolbar" }));
      act(() => closeStudioP2pHuddle());
      expect(closed).toHaveBeenCalledOnce();
    } finally {
      globalThis.removeEventListener(STUDIO_P2P_HUDDLE_CLOSED_EVENT, closed);
    }
  });

});
describe("P2P launcher owner scoping", () => {
  const owned = (owner: string, room: StudioLiveRoom | null, overrides: Partial<StudioLiveCollaborationContextValue> = {}) =>
    <StudioP2pHuddleOwnerContext.Provider value={owner}>{view(room, true, overrides)}</StudioP2pHuddleOwnerContext.Provider>;
  const joinButton = () => screen.queryByRole("button", { name: "동의하고 P2P 채팅 참여" });

  it("마운트된 채로 소유자가 바뀌면 소비한 참여 전 상태를 깨끗이 비운다", () => {
    environment();
    queuePendingStudioP2pHuddleOpen({ conversationId: "conv-a", peerIds: ["b"], source: "virtual-space" }, "owner-a");
    const rendered = render(owned("owner-a", null, { availability: "connecting" }));
    expect((joinButton() as HTMLButtonElement).disabled).toBe(true);
    const closed: string[] = [];
    const onClosed = (event: Event) => closed.push((event as CustomEvent<{ conversationId: string }>).detail.conversationId);
    window.addEventListener(STUDIO_P2P_HUDDLE_CLOSED_EVENT, onClosed);
    rendered.rerender(owned("owner-b", null, { availability: "connecting" }));
    window.removeEventListener(STUDIO_P2P_HUDDLE_CLOSED_EVENT, onClosed);
    expect(closed).toContain("conv-a");
    expect(joinButton()).toBeNull();
    rendered.rerender(owned("owner-b", fixture()));
    fireEvent.click(screen.getByRole("button", { name: "채팅·통화" }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    expect(document.querySelector("[data-studio-p2p-conversation=\"conv-a\"]")).toBeNull();
  });

  it("소유자가 바뀌면 새 소유자의 대기 요청을 연다", () => {
    environment();
    queuePendingStudioP2pHuddleOpen({ conversationId: "conv-a", peerIds: ["b"], source: "virtual-space" }, "owner-a");
    const rendered = render(owned("owner-a", null, { availability: "connecting" }));
    queuePendingStudioP2pHuddleOpen({ conversationId: "conv-b", peerIds: ["c"], source: "virtual-space" }, "owner-b");
    rendered.rerender(owned("owner-b", null, { availability: "connecting" }));
    expect(joinButton()).toBeTruthy();
    rendered.rerender(owned("owner-b", fixture()));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    expect(document.querySelector("[data-studio-p2p-conversation=\"conv-b\"]")).toBeTruthy();
    expect(document.querySelector("[data-studio-p2p-conversation=\"conv-a\"]")).toBeNull();
  });

  it("StrictMode 재마운트에도 소비한 대기 open 요청을 유지한다", () => {
    environment();
    queuePendingStudioP2pHuddleOpen({ conversationId: "conv-strict", peerIds: ["b"], source: "virtual-space" }, "owner-strict");
    render(<StrictMode><StudioP2pHuddleOwnerContext.Provider value="owner-strict">{view(fixture(), true, { peers: [] })}</StudioP2pHuddleOwnerContext.Provider></StrictMode>);
    fireEvent.click(screen.getByRole("button", { name: "동의하고 P2P 채팅 참여" }));
    expect(document.querySelector("[data-studio-p2p-conversation=\"conv-strict\"]")).toBeTruthy();
  });
});
