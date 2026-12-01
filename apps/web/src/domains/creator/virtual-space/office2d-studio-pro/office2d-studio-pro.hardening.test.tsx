// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  readStudioVirtualStageMode,
  resolveStudioVirtualStageKind,
} from "../office2d/studio-virtual-space-stage-mode";
import {
  advanceOffice2dFootstepTracker,
  buildOffice2dRenderQueue,
  computeSpatialAudioAndProximity,
  createDefaultOffice2dPhysicsWorld,
  createDefaultOffice2dProWorkspaceState,
  INITIAL_OFFICE2D_FOOTSTEP_TRACKER,
  nudgeOffice2dAvatar,
  OFFICE2D_FOOTSTEP_MAX_GAIN,
  OFFICE2D_PHYSICS_LIMITS,
  OFFICE2D_SOA_FLAG_PROP,
  OFFICE2D_SOA_OFFSET,
  OFFICE2D_WASM64_BODY_STRIDE,
  Office2dProWorkspaceHud,
  Office2dSpatialHashGrid,
  packOffice2dBodiesToSoa,
  playOffice2dFootstepFoley,
  raycastWallOcclusions,
  resolveNearbyTeammateDesk,
  settleOffice2dAvatarIdle,
  stepOffice2dDeadlineTimer,
  stepOffice2dPhysicsWorld,
  syncOffice2dDeadlineTimer,
  teleportToTeammateDesk,
  toggleOffice2dDeadlineTimer,
  toggleOffice2dDndMode,
  unpackOffice2dBodiesFromSoa,
  type Office2dAudioContextLike,
  type Office2dFloorMaterial,
  type Office2dPhysicsWorldState,
} from "./index";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function createSpyAudioContext(state: "running" | "suspended" | "closed" = "running") {
  const oscDisconnect = vi.fn();
  const filterDisconnect = vi.fn();
  const gainDisconnect = vi.fn();
  const startSpy = vi.fn();
  const stopSpy = vi.fn();
  const closeSpy = vi.fn();
  const resumeSpy = vi.fn();
  let lastOnEnded: (() => void) | null = null;
  const gainValues: number[] = [];

  const ctx: Office2dAudioContextLike = {
    currentTime: 1.0,
    state,
    destination: {} as AudioNode,
    resume: resumeSpy,
    close: closeSpy,
    createOscillator: () =>
      ({
        type: "sine",
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: oscDisconnect,
        start: startSpy,
        stop: stopSpy,
        set onended(fn: (() => void) | null) {
          lastOnEnded = fn;
        },
        get onended() {
          return lastOnEnded;
        },
      }) as unknown as OscillatorNode,
    createBiquadFilter: () =>
      ({
        type: "lowpass",
        frequency: { setValueAtTime: vi.fn() },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: filterDisconnect,
      }) as unknown as BiquadFilterNode,
    createGain: () =>
      ({
        gain: {
          setValueAtTime: (val: number) => gainValues.push(val),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: gainDisconnect,
      }) as unknown as GainNode,
  };

  return {
    ctx,
    startSpy,
    stopSpy,
    closeSpy,
    resumeSpy,
    oscDisconnect,
    filterDisconnect,
    gainDisconnect,
    gainValues,
    triggerEnded: () => lastOnEnded?.(),
  };
}

describe("Track-25 적대적 감사 P1(5건) 회귀 검증", () => {
  it("P1-1: 초경량 소품(mass=0.2)을 얇은 벽(10px) 쪽으로 반복 강하게 밀어도 벽을 관통하지 않는다", () => {
    const base = createDefaultOffice2dPhysicsWorld();
    const thinWall = {
      id: "thin-wall",
      minX: 250,
      minY: 80,
      maxX: 260,
      maxY: 220,
      blocksMovement: true,
    };
    const lightProp = {
      ...base.props[0]!,
      id: "feather-prop",
      mass: 0.2,
      radius: 10,
      restitution: 0.9,
      x: 236,
      y: 150,
    };
    let world: Office2dPhysicsWorldState = {
      ...base,
      walls: [thinWall],
      props: [lightProp],
      avatar: { ...base.avatar, x: 214, y: 150, vx: 300, vy: 0 },
    };

    for (let i = 0; i < 40; i += 1) {
      const res = stepOffice2dPhysicsWorld(world, { inputX: 1, inputY: 0, sprint: true, dtSec: 0.05 });
      world = res.state;
      const p = world.props[0]!;
      // 벽 좌측면(x=250)을 넘어 우측(x>250)으로 관통하지 않는다.
      expect(p.x).toBeLessThanOrEqual(thinWall.minX - p.radius + 0.5);
      // 1/m² 폭발 없이 물리적으로 안전한 속도 상한을 지킨다.
      expect(Math.hypot(p.vx, p.vy)).toBeLessThanOrEqual((p.radius * 0.5) / (1 / 60) + 1);
    }
  });

  it("P1-2: 호출자가 위조한 privateRoomId를 넘겨도 기하 좌표 불일치 시 gain=0으로 fail-closed 격리하고 텔레포트는 방 내부를 유지한다", () => {
    const world = createDefaultOffice2dPhysicsWorld();
    // 외부(440, 100)에 서 있으면서 방음실 ID를 사칭
    const spoofed = computeSpatialAudioAndProximity({
      listener: { id: "self", x: 440, y: 100, privateRoomId: "room-private-review" },
      peers: [{ id: "pd-inside", x: 520, y: 100, privateRoomId: "room-private-review" }],
      walls: world.walls,
      privateRooms: world.privateRooms,
    });
    expect(spoofed.listenerPrivateRoomId).toBeNull();
    expect(spoofed.peers[0]?.gain).toBe(0);
    expect(spoofed.peers[0]?.isolatedByPrivateRoom).toBe(true);

    // 존재하지 않는 알 수 없는 룸 ID 사칭도 차단
    const unknownRoom = computeSpatialAudioAndProximity({
      listener: { id: "self", x: 200, y: 200, privateRoomId: "fake-vip-room" },
      peers: [{ id: "mate", x: 220, y: 200, privateRoomId: "fake-vip-room" }],
      walls: world.walls,
      privateRooms: world.privateRooms,
    });
    expect(unknownRoom.peers[0]?.gain).toBe(0);
    expect(unknownRoom.peers[0]?.isolatedByPrivateRoom).toBe(true);

    // 방음실 좌측 경계(468) 바로 안쪽(476) 동료에게 텔레포트해도 방음실 내부 좌표·ID로 안전 정합
    const ws = createDefaultOffice2dProWorkspaceState();
    const edgeWs = {
      ...ws,
      teammates: ws.teammates.map((m) =>
        m.memberId === "mate-pd" ? { ...m, x: 476, y: 100, privateRoomId: "room-private-review" } : m,
      ),
    };
    const teleported = teleportToTeammateDesk(edgeWs, "mate-pd");
    expect(teleported.physics.avatar.x).toBeGreaterThanOrEqual(468 + teleported.physics.avatar.radius);
    expect(teleported.physics.avatar.privateRoomId).toBe("room-private-review");

    // 낡은 privateRoomId 필드가 있어도 resolveNearbyTeammateDesk는 실제 기하 좌표로 판정한다.
    const staleFieldWs = {
      ...ws,
      physics: {
        ...ws.physics,
        avatar: { ...ws.physics.avatar, x: 452, y: 106, privateRoomId: "room-private-review" },
      },
    };
    const nearby = resolveNearbyTeammateDesk(staleFieldWs);
    expect(nearby?.teammate.memberId).not.toBe("mate-pd");
  });

  it("P1-3: 저작 권한(authoringMode)이 없으면 ?stage=legacy 단독 URL 우회를 차단한다", () => {
    expect(readStudioVirtualStageMode("?stage=legacy")).toBe("2d");
    expect(readStudioVirtualStageMode("?stage=legacy", { authoringMode: false })).toBe("2d");
    expect(readStudioVirtualStageMode("?stage=legacy", { authoringMode: true })).toBe("legacy");
    expect(resolveStudioVirtualStageKind({ authoringMode: false, search: "?stage=legacy" })).toBe("office2d");
    expect(resolveStudioVirtualStageKind({ authoringMode: true, search: "" })).toBe("legacy");
  });

  it("P1-4: suspended AudioContext에서는 노드를 생성·누적하지 않고, running 재생 종료 시 모든 노드를 disconnect하며 gain을 0.45로 클램프한다", () => {
    const step = advanceOffice2dFootstepTracker(INITIAL_OFFICE2D_FOOTSTEP_TRACKER, {
      movedDistancePx: 40,
      x: 120,
      y: 120,
      speedRatio: 1,
      material: "wood-atelier",
    }).events[0]!;

    const suspendedSpy = createSpyAudioContext("suspended");
    const suspendedRes = playOffice2dFootstepFoley(step, { audioContext: suspendedSpy.ctx });
    expect(suspendedRes.played).toBe(false);
    expect(suspendedRes.reason).toBe("unavailable");
    expect(suspendedSpy.startSpy).not.toHaveBeenCalled();

    const runningSpy = createSpyAudioContext("running");
    const extremeEvent = { ...step, gain: 999 };
    const runningRes = playOffice2dFootstepFoley(extremeEvent, { audioContext: runningSpy.ctx });
    expect(runningRes.played).toBe(true);
    expect(runningRes.gain).toBe(OFFICE2D_FOOTSTEP_MAX_GAIN);
    expect(runningSpy.gainValues[0]).toBe(OFFICE2D_FOOTSTEP_MAX_GAIN);

    runningSpy.triggerEnded();
    expect(runningSpy.oscDisconnect).toHaveBeenCalledOnce();
    expect(runningSpy.filterDisconnect).toHaveBeenCalledOnce();
    expect(runningSpy.gainDisconnect).toHaveBeenCalledOnce();
  });

  it("P1-5: Office2dProWorkspaceHud 이동 시 공유 AudioContext로 발소리 폴리를 실제 재생하고 음소거·언마운트 정리까지 동작한다", () => {
    const spy = createSpyAudioContext("running");
    const factory = vi.fn(() => spy.ctx);
    let fakeNow = 10_000;
    vi.spyOn(Date, "now").mockImplementation(() => fakeNow);

    const view = render(<Office2dProWorkspaceHud createAudioContext={factory} />);
    const moveRight = screen.getByTestId("office2d-pro-move-right");

    // 여러 걸음 이동해 보폭 임계값(34px)을 넘어 발소리 합성을 실제 호출
    for (let i = 0; i < 6; i += 1) {
      fakeNow += 200;
      fireEvent.click(moveRight);
    }
    expect(factory).toHaveBeenCalledTimes(1);
    expect(spy.startSpy.mock.calls.length).toBeGreaterThanOrEqual(1);

    // 음소거 토글 후 추가 이동 시 오디오 노드를 더 생성하지 않는다.
    const callsBeforeMute = spy.startSpy.mock.calls.length;
    fireEvent.click(screen.getByTestId("office2d-pro-sound-toggle-btn"));
    for (let i = 0; i < 6; i += 1) {
      fakeNow += 200;
      fireEvent.click(moveRight);
    }
    expect(spy.startSpy.mock.calls.length).toBe(callsBeforeMute);

    view.unmount();
    expect(spy.closeSpy).toHaveBeenCalledOnce();
  });
});

describe("Track-25 적대적 감사 P2(11건) 회귀 검증", () => {
  it("P2-6 & P2-15: reducedMotion은 VFX만 억제(오디오 유지, false 오버라이드 불가)하며 미등록 바닥 재질도 예외 없이 폴백한다", () => {
    const unknownMat = "lava-floor" as unknown as Office2dFloorMaterial;
    const res = advanceOffice2dFootstepTracker(INITIAL_OFFICE2D_FOOTSTEP_TRACKER, {
      movedDistancePx: 40,
      x: 100,
      y: 100,
      speedRatio: 1,
      material: unknownMat,
      prefersReducedMotion: true,
    });
    expect(res.events[0]?.material).toBe("wood-atelier");
    expect(res.events[0]?.emitVfx).toBe(false);

    const spy = createSpyAudioContext("running");
    const synth = playOffice2dFootstepFoley(
      { ...res.events[0]!, material: unknownMat },
      { audioContext: spy.ctx, prefersReducedMotion: false },
    );
    expect(synth.played).toBe(true);
    // 이벤트 자체의 emitVfx: false가 옵션 false로 덮어씌워지지 않는다(OR 결합).
    expect(synth.vfxSuppressed).toBe(true);
  });

  it("P2-7: buildOffice2dRenderQueue는 NaN 키를 0으로 정규화하고 추이적 엄격 전순서(코드포인트 순)로 정렬한다", () => {
    const queue = buildOffice2dRenderQueue(
      [
        { id: "b-item", kind: "avatar", x: 10, y: 10, footY: Number.NaN, zBias: Number.NaN },
        { id: "a-item", kind: "avatar", x: 10, y: 10, footY: 0, zBias: 0 },
        { id: "c-high", kind: "avatar", x: 10, y: 10, footY: 0, zBias: 2 },
        { id: "d-tiny", kind: "avatar", x: 10, y: 10, footY: 0.4, zBias: 0 },
      ],
      1,
    );
    expect(queue.map((q) => q.id)).toEqual(["a-item", "b-item", "d-tiny", "c-high"]);
    expect(queue.every((q) => Number.isFinite(q.snappedFootY))).toBe(true);
  });

  it("P2-8 & P2-9: 레이캐스트는 모서리 스치기·내부 끝점을 오탐하지 않으며 초대형 반경 공간 해시 쿼리도 즉시 종료한다", () => {
    const walls = [
      { id: "desk-box", minX: 100, minY: 100, maxX: 200, maxY: 200, blocksMovement: true },
    ];
    // 모서리 (100, 100)만 스치는 대각선 -> 차폐 0
    expect(raycastWallOcclusions(50, 150, 150, 50, walls)).toHaveLength(0);
    // 박스 내부에 앉은 화자(150, 150) -> 외부(250, 150) -> 오탐 방지(0)
    expect(raycastWallOcclusions(150, 150, 250, 150, walls)).toHaveLength(0);
    // 박스 양쪽 외부에서 내부 관통 -> 정확히 1건
    expect(raycastWallOcclusions(50, 150, 250, 150, walls)).toHaveLength(1);

    const grid = new Office2dSpatialHashGrid<{ readonly id: string; readonly x: number; readonly y: number }>(32);
    grid.insert({ id: "peer-1", x: 50, y: 50 });
    const huge = grid.queryRadius(0, 0, 1e8);
    expect(huge.map((p) => p.id)).toEqual(["peer-1"]);
  });

  it("P2-10 & P2-11: SoA 클램프 일치·잘못된 버퍼 길이/플래그 거부·중첩 NaN prop/월드 크기 fail-closed를 검증한다", () => {
    const base = createDefaultOffice2dPhysicsWorld();
    const tinyProp = { ...base.props[0]!, radius: 1, mass: 0.01, linearDamping: 0.01 };
    const buf = packOffice2dBodiesToSoa({ ...base.avatar, radius: 1, maxSpeed: 5 }, [tinyProp]);
    expect(buf.length).toBe(2 * OFFICE2D_WASM64_BODY_STRIDE);
    expect(buf[OFFICE2D_SOA_OFFSET.radius]).toBe(OFFICE2D_PHYSICS_LIMITS.minRadius);
    expect(buf[OFFICE2D_SOA_OFFSET.dampingOrMaxSpeed]).toBe(OFFICE2D_PHYSICS_LIMITS.minAvatarMaxSpeed);
    expect(buf[OFFICE2D_WASM64_BODY_STRIDE + OFFICE2D_SOA_OFFSET.mass]).toBeCloseTo(OFFICE2D_PHYSICS_LIMITS.minMass, 5);
    expect(buf[OFFICE2D_WASM64_BODY_STRIDE + OFFICE2D_SOA_OFFSET.dampingOrMaxSpeed]).toBeCloseTo(OFFICE2D_PHYSICS_LIMITS.minLinearDamping, 5);

    // 손상된 플래그·길이 불일치 버퍼는 기존 상태를 덮어쓰지 않고 fail-closed
    const badFlagBuf = new Float32Array(buf);
    badFlagBuf[OFFICE2D_WASM64_BODY_STRIDE + OFFICE2D_SOA_OFFSET.flags] = 999;
    const originalProp = { ...tinyProp, x: 333 };
    const rejected = unpackOffice2dBodiesFromSoa(badFlagBuf, base.avatar, [originalProp], base.privateRooms);
    expect(rejected.props[0]?.x).toBe(333);
    expect(badFlagBuf[OFFICE2D_WASM64_BODY_STRIDE + OFFICE2D_SOA_OFFSET.flags]).not.toBe(OFFICE2D_SOA_FLAG_PROP);

    // prop x·homeX와 world width/height가 모두 NaN이어도 유한 좌표로 안전 복구된다.
    const nanWorld = {
      ...base,
      width: Number.NaN,
      height: Number.NaN,
      props: [{ ...base.props[0]!, x: Number.NaN, y: Number.NaN, homeX: Number.NaN, homeY: Number.NaN }],
    };
    const stepped = stepOffice2dPhysicsWorld(nanWorld, { inputX: 1, inputY: 0, dtSec: 0.02 });
    expect(Number.isFinite(stepped.state.width)).toBe(true);
    expect(Number.isFinite(stepped.state.props[0]!.x)).toBe(true);
    expect(Number.isFinite(stepped.state.props[0]!.y)).toBe(true);
  });

  it("P2-12 & P2-13: 이산 넛지 후 속도 0·DND 포즈 유지·정지 복귀 및 종료 시각 기반 타이머 무드리프트·서브초 스텝을 검증한다", () => {
    let ws = createDefaultOffice2dProWorkspaceState();
    ws = toggleOffice2dDndMode(ws);
    expect(ws.selfPoseState.pose).toBe("focus-dnd-headphones");

    const nudgedDnd = nudgeOffice2dAvatar(ws, { inputX: 1, inputY: 0, dtSec: 0.045 });
    expect(nudgedDnd.selfPoseState.pose).toBe("focus-dnd-headphones");
    expect(nudgedDnd.physics.avatar.vx).toBe(0);
    expect(nudgedDnd.physics.avatar.vy).toBe(0);

    // 일반 모드 넛지 후 정지 복귀 시 walk-4dir -> idle-breathe
    const walked = nudgeOffice2dAvatar(createDefaultOffice2dProWorkspaceState(), { inputX: 1, inputY: 0 });
    expect(walked.selfPoseState.pose).toBe("walk-4dir");
    const settled = settleOffice2dAvatarIdle(walked);
    expect(settled.selfPoseState.pose).toBe("idle-breathe");

    // 절대 종료 시각 기반 백그라운드 점프(65초 경과)에도 드리프트 0
    const started = toggleOffice2dDeadlineTimer(createDefaultOffice2dProWorkspaceState(), 1_000_000);
    expect(started.deadlineTimer.targetEndAtMs).toBe(1_000_000 + 25 * 60 * 1000);
    const synced = syncOffice2dDeadlineTimer(started, 1_000_000 + 65_000);
    expect(synced.deadlineTimer.remainingSec).toBe(25 * 60 - 65);

    // 서브초 델타(0.5초)도 유실되지 않는다.
    const halfStepped = stepOffice2dDeadlineTimer(started, 0.5);
    expect(halfStepped.deadlineTimer.remainingSec).toBe(25 * 60 - 0.5);
  });

  it("P2-14 & P2-16: 상시 마운트 라이브 리전 · tabpanel/aria-controls · 비모순 음향/타이머 라벨 · 허들 aria-describedby · Safari addListener 폴백 · 소품 실반경 렌더링을 검증한다", () => {
    let legacyListener: (() => void) | null = null;
    let reduced = false;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        get matches() { return reduced; },
        addListener: (cb: () => void) => { legacyListener = cb; },
        removeListener: vi.fn(),
      })),
    });

    render(<Office2dProWorkspaceHud />);

    // 상시 마운트된 polite 라이브 리전 (초기 마운트부터 존재, 이후 동일 DOM 노드 텍스트 갱신)
    const status = screen.getByTestId("office2d-pro-status-notice");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.getAttribute("aria-atomic")).toBe("true");
    expect(status.textContent).toBe("");

    // 탭 ↔ 탭패널 ARIA 연결
    const mapTab = screen.getByTestId("office2d-pro-view-tab-2d-map");
    expect(mapTab.getAttribute("aria-controls")).toBe("office2d-pro-panel-2d-map");
    expect(screen.getByRole("tabpanel").id).toBe("office2d-pro-panel-2d-map");

    // 음향·타이머 버튼의 안정적인 aria-label + aria-pressed
    const soundBtn = screen.getByTestId("office2d-pro-sound-toggle-btn");
    expect(soundBtn.getAttribute("aria-label")).toBe("발소리 및 공간 음향");
    expect(soundBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(soundBtn);
    expect(soundBtn.getAttribute("aria-label")).toBe("발소리 및 공간 음향");
    expect(soundBtn.getAttribute("aria-pressed")).toBe("false");

    const timerBtn = screen.getByTestId("office2d-pro-timer-toggle-btn");
    expect(timerBtn.getAttribute("aria-label")).toBe("마감 공용 타이머");

    // 소품 실제 충돌 반경 반영 (화이트보드 r=18, 마감 트로피 r=11)
    const whiteboardCircle = screen.getByTestId("office2d-pro-prop-prop-mobile-whiteboard").querySelector("circle");
    const trophyCircle = screen.getByTestId("office2d-pro-prop-prop-deadline-trophy").querySelector("circle");
    expect(whiteboardCircle?.getAttribute("r")).toBe("18");
    expect(trophyCircle?.getAttribute("r")).toBe("11");

    // 집중(DND) 상태에서 허들 버튼의 aria-describedby가 비활성 사유 요소를 가리키고, 라이브 리전이 동일 노드에서 갱신된다.
    fireEvent.click(screen.getByTestId("office2d-pro-teleport-mate-lineart"));
    fireEvent.click(screen.getByTestId("office2d-pro-dnd-btn"));
    expect(status.textContent).toContain("집중");
    const huddleBtn = screen.getByTestId("office2d-pro-desk-action-start-spatial-huddle");
    expect(huddleBtn.hasAttribute("disabled")).toBe(true);
    const describedById = huddleBtn.getAttribute("aria-describedby");
    expect(describedById).toBeTruthy();
    expect(document.getElementById(describedById!)?.textContent).toContain("집중 모드");

    // Safari 레거시 addListener 폴백 실시간 반영
    act(() => {
      reduced = true;
      legacyListener?.();
    });
    expect(screen.getByTestId("office2d-pro-workspace-hud").getAttribute("data-reduced-motion")).toBe("true");
  });
});
