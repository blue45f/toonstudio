// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import { STUDIO_INTERACT_KEY_CODES } from "../studio-virtual-space-interact-prompt";
import type { StudioVirtualSpacePeer } from "../studio-virtual-space-model";
import type { StudioVirtualSpaceSnapshot } from "../studio-virtual-space-presence";
import type { StudioVirtualSpaceWorldManifest } from "../studio-virtual-space-world-manifest";
import { TOON_HQ_CAMPUS_PORTAL, TOON_HQ_PHYSICS_PROPS } from "./hq/toon-hq-blueprint";
import { studioVirtualToonHqManifest, toonHqSeats } from "./hq/toon-hq-manifest";
import { advanceOffice2dActor, createOffice2dActor, office2dActorBob, office2dActorFrame } from "./office2d-actors";
import { Office2dParticles } from "./office2d-particles";
import type { Office2dCanvas2D } from "./office2d-procedural-art";
import type { Office2dDrawable, Office2dRendererHost } from "./office2d-renderer";
import { resolveOffice2dActorBaseFacing, resolveOffice2dSeatSortY } from "./office2d-renderer";
import { Office2dRuntime, type Office2dRuntimeCallbacks } from "./office2d-runtime";

class FakeGradient {
  addColorStop(): void {}
}

/** 실제로 쓰는 2D 컨텍스트 메서드만 기록하는 대역. */
class FakeContext implements Office2dCanvas2D {
  calls = new Map<string, number>();
  veilAlphas: number[] = [];
  rotations: number[] = [];
  fillStyle: string | CanvasGradient | CanvasPattern = "#000";
  strokeStyle: string | CanvasGradient | CanvasPattern = "#000";
  lineWidth = 1;
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = "source-over";
  font = "10px sans-serif";
  textAlign: CanvasTextAlign = "start";
  textBaseline: CanvasTextBaseline = "alphabetic";
  imageSmoothingEnabled = true;
  lineJoin: CanvasLineJoin = "miter";
  lineCap: CanvasLineCap = "butt";
  private count(name: string): void { this.calls.set(name, (this.calls.get(name) ?? 0) + 1); }
  save(): void { this.count("save"); }
  restore(): void { this.count("restore"); }
  translate(): void {}
  scale(): void {}
  rotate(angle: number): void { this.rotations.push(angle); }
  setTransform(): void { this.count("setTransform"); }
  fillRect(_x?: number, _y?: number, width?: number, height?: number): void {
    this.count("fillRect");
    // 뷰포트(1280×720, 배율 1) 전체를 반투명으로 덮는 칠은 순간 이동 막뿐이다.
    if (width === 1280 && height === 720 && this.globalAlpha > 0.05 && this.globalAlpha < 0.95) {
      this.count("viewportVeil");
      this.veilAlphas.push(this.globalAlpha);
    }
  }
  strokeRect(): void {}
  clearRect(): void {}
  beginPath(): void {}
  closePath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  arc(): void {}
  ellipse(): void {}
  quadraticCurveTo(): void {}
  rect(): void {}
  fill(): void { this.count("fill"); }
  stroke(): void {}
  drawImage(..._args: unknown[]): void { this.count("drawImage"); }
  fillText(..._args: unknown[]): void { this.count("fillText"); }
  measureText(text: string): TextMetrics {
    const width = text.length * 7;
    return { width, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width,
      fontBoundingBoxAscent: 9, fontBoundingBoxDescent: 3, emHeightAscent: 9, emHeightDescent: 3, hangingBaseline: 8, alphabeticBaseline: 0, ideographicBaseline: -2 };
  }
  createLinearGradient(): CanvasGradient { return new FakeGradient(); }
  createRadialGradient(): CanvasGradient { return new FakeGradient(); }
  clip(): void {}
  setLineDash(): void {}
}

function selfState(x: number, y: number) {
  return { x, y, zoneId: "hq-lobby", facing: "up" as const, activity: "available" as const, moving: false, avatarIndex: 1 };
}

function snapshot(peers: readonly StudioVirtualSpacePeer[] = [], x = 336, y = 1470): StudioVirtualSpaceSnapshot {
  return {
    self: selfState(x, y), peers, nearbyPeers: [], selfReaction: null, peerReactions: [], chatMessages: [], chatBubbles: [], selfChatBubble: null,
    peerTyping: [], peerImpacts: [], objectStates: [], peerFixtures: [], direct: false,
  };
}

function peer(sessionId: string, x: number, y: number): StudioVirtualSpacePeer {
  return {
    participant: { sessionId, displayName: "동료 작가", role: "editor", joinedAt: 0 } as unknown as StudioVirtualSpacePeer["participant"],
    state: { ...selfState(x, y), avatarIndex: 3 },
    lastSeen: 0,
    sequence: 1,
  };
}

function setup(options: { readonly snapshot?: StudioVirtualSpaceSnapshot; readonly withImages?: boolean; readonly reducedMotion?: boolean; readonly manifest?: StudioVirtualSpaceWorldManifest } = {}) {
  let clock = Date.UTC(2026, 9, 28, 3, 0, 0);
  let current = options.snapshot ?? snapshot();
  const bridge = new StudioVirtualSpaceEngineBridge();
  const callbacks = {
    onLocalState: vi.fn(),
    onInteract: vi.fn(),
    onNearbyInteractionChange: vi.fn(),
    onPeerSelect: vi.fn(),
    onCancelFollow: vi.fn(),
    onPortal: vi.fn(),
    onZoneChange: vi.fn(),
    onNearbyNpcsChange: vi.fn(),
    onStuckChange: vi.fn(),
    onGhostModeChange: vi.fn(),
    onNpcInteract: vi.fn(),
    onSelfImpact: vi.fn(),
    onRuntimeMetrics: vi.fn(),
  } satisfies Office2dRuntimeCallbacks;
  const image = document.createElement("canvas");
  image.width = 128;
  image.height = 192;
  const host: Office2dRendererHost = {
    createSurface: () => null,
    image: (): Office2dDrawable | null => (options.withImages ? image : null),
  };
  const runtime = new Office2dRuntime({
    manifest: options.manifest ?? studioVirtualToonHqManifest(false),
    bridge,
    host,
    selfIdentity: "me",
    getSnapshot: () => current,
    getSelfName: () => "나",
    getSeatedActors: () => [],
    getCallbacks: () => callbacks,
    getLanguage: () => "ko",
    getReducedMotion: () => options.reducedMotion ?? true,
    clock: () => clock,
  });
  runtime.setViewport(1280, 720);
  const run = (seconds: number) => {
    for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 1 / 60) {
      clock += 1000 / 60;
      runtime.frame(1 / 60);
    }
  };
  return { runtime, bridge, callbacks, run, setSnapshot: (next: StudioVirtualSpaceSnapshot) => { current = next; } };
}

describe("Office2dRuntime", () => {
  it("로비 스폰에서 시작하고 준비되면 첫 구역 이벤트를 한 번 보낸다", () => {
    const { runtime, callbacks } = setup();
    runtime.start();
    runtime.start();
    expect(callbacks.onZoneChange).toHaveBeenCalledTimes(1);
    expect(callbacks.onZoneChange.mock.calls[0]?.[0]).toMatchObject({ roomId: "hq-lobby", reason: "initial" });
    expect(runtime.debugState().self).toEqual({ x: 336, y: 1470 });
  });

  it("W로 걸어 로비 북쪽 문을 지나 남쪽 홀에 들어가면 구역 변경과 로컬 상태를 알린다", () => {
    const { runtime, callbacks, run } = setup();
    runtime.start();
    runtime.keyDown("KeyW");
    run(1.6);
    const state = runtime.debugState();
    expect(state.self.y).toBeLessThan(1150);
    expect(state.facing).toBe("up");
    expect(callbacks.onZoneChange.mock.calls.some(([zone]) => zone.roomId === "hq-south-hall" && zone.reason === "enter")).toBe(true);
    expect(callbacks.onLocalState).toHaveBeenCalled();
    expect(callbacks.onLocalState.mock.calls.at(-1)?.[0]).toMatchObject({ moving: true, facing: "up" });
  });

  it.each([[1 / 144], [1 / 60.1], [1 / 80, 1 / 135, 1 / 59]])("렌더 간격 %j에서 등속 키 이동은 프레임마다 전진하고 발을 바닥에 둔다", (...intervals: number[]) => {
    const { runtime } = setup({ reducedMotion: false });
    runtime.start();
    runtime.keyDown("ArrowUp");
    const speeds: number[] = [];
    const ctx = new FakeContext();
    let previousY = 0;
    let elapsed = 0;
    const render = vi.spyOn(runtime.renderer, "render").mockImplementation((_ctx, frame) => {
      const actor = frame.actors.find((entry) => entry.id === frame.selfId);
      if (!actor) throw new Error("로컬 캐릭터가 화면에 없습니다.");
      if (elapsed > 0.38) {
        speeds.push(actor.speed);
        expect(actor.y).toBeLessThan(previousY);
        expect(actor.moving).toBe(true);
        expect(actor.facing).toBe("up");
        expect(office2dActorBob(actor, frame.time, false).offsetY).toBe(0);
        // 물리좌표는 앞서 있을 수 있지만 화면은 아직 해결되지 않은 공간을 침범하지 않는다.
        expect(actor.y).toBeGreaterThanOrEqual(runtime.debugState().self.y - 1e-6);
      }
      previousY = actor.y;
    });
    try {
      for (let index = 0; elapsed < 0.85; index++) {
        const dt = intervals[index % intervals.length]!;
        elapsed += dt;
        runtime.frame(dt);
        runtime.draw(ctx, 1);
      }
      expect(speeds.length).toBeGreaterThan(20);
      expect(Math.max(...speeds) - Math.min(...speeds)).toBeLessThan(3);
    } finally { render.mockRestore(); }
  });

  it("대각선 이동도 같은 속도로 정규화된다", () => {
    const straight = setup();
    straight.runtime.start();
    straight.runtime.keyDown("KeyA");
    straight.run(0.5);
    const straightDistance = 336 - straight.runtime.debugState().self.x;
    const diagonal = setup();
    diagonal.runtime.start();
    diagonal.runtime.keyDown("KeyA");
    diagonal.runtime.keyDown("KeyW");
    diagonal.run(0.5);
    const end = diagonal.runtime.debugState().self;
    const diagonalDistance = Math.hypot(336 - end.x, 1470 - end.y);
    expect(diagonalDistance).toBeGreaterThan(straightDistance * 0.9);
    expect(diagonalDistance).toBeLessThan(straightDistance * 1.1);
  });

  it("순간 이동 직후에는 어두운 막이 가장 진하게 시작해 340ms 안에 부드럽게 풀린다", () => {
    const { runtime, bridge, run } = setup({ reducedMotion: false });
    const veilOf = (): number => {
      const ctx = new FakeContext();
      runtime.draw(ctx, 1);
      expect(ctx.veilAlphas.length).toBeLessThanOrEqual(1);
      return ctx.veilAlphas[0] ?? 0;
    };
    runtime.start();
    run(0.1);
    expect(veilOf()).toBe(0);
    bridge.requestTeleport({ x: 700, y: 1330 });
    run(1 / 60);
    const first = veilOf();
    expect(first).toBeGreaterThan(0.6);
    expect(first).toBeLessThanOrEqual(0.78);
    run(0.12);
    const middle = veilOf();
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(first);
    run(0.3);
    expect(veilOf()).toBe(0);
  });

  it("동작 줄이기에서는 순간 이동에 막을 쓰지 않는다", () => {
    const { runtime, bridge, run } = setup({ reducedMotion: true });
    runtime.start();
    bridge.requestTeleport({ x: 700, y: 1330 });
    run(1 / 60);
    const ctx = new FakeContext();
    runtime.draw(ctx, 1);
    expect(ctx.calls.get("viewportVeil") ?? 0).toBe(0);
  });

  it("벽을 통과하지 못한다(로비 동쪽 벽)", () => {
    const { runtime, run } = setup();
    runtime.start();
    runtime.keyDown("KeyD");
    run(3);
    expect(runtime.debugState().self.x).toBeLessThanOrEqual(624 - 12 - 12 + 0.6);
  });

  it("커피 머신 가까이에서 E를 누르면 상호작용을 연다", () => {
    const { runtime, bridge, callbacks, run } = setup();
    runtime.start();
    bridge.requestTeleport({ x: 700, y: 1330 });
    run(0.2);
    expect(callbacks.onNearbyInteractionChange.mock.calls.at(-1)?.[0]?.id).toBe("hq-lounge-coffee");
    const interactKey = [...STUDIO_INTERACT_KEY_CODES][0] ?? "KeyE";
    runtime.keyDown(interactKey);
    run(0.05);
    expect(callbacks.onInteract).toHaveBeenCalledWith(expect.objectContaining({ id: "hq-lounge-coffee", action: "community" }));
  });

  it("로비 출입문 포털을 밟으면 캠퍼스 포털을 한 번만 연다", () => {
    const { runtime, bridge, callbacks, run } = setup();
    runtime.start();
    bridge.requestTeleport({ x: TOON_HQ_CAMPUS_PORTAL.point.x, y: TOON_HQ_CAMPUS_PORTAL.point.y - 70 });
    run(0.1);
    runtime.keyDown("KeyS");
    run(1.2);
    expect(callbacks.onPortal).toHaveBeenCalledTimes(1);
    expect(callbacks.onPortal.mock.calls[0]?.[0]).toMatchObject({ id: TOON_HQ_CAMPUS_PORTAL.id, href: TOON_HQ_CAMPUS_PORTAL.href });
  });

  it("장난감 짐볼과 날아다니는 휴지통이 제거되고, 스튜디오 가구 소품은 높은 감쇠로 조용히 비켜 준 뒤 제자리로 복귀한다", () => {
    const { runtime, bridge, run } = setup();
    runtime.start();
    expect(TOON_HQ_PHYSICS_PROPS.some((prop) => prop.sprite === "exercise-ball" || prop.sprite === "paper-bin")).toBe(false);
    expect(TOON_HQ_PHYSICS_PROPS.every((prop) => prop.returnHome && prop.rolls !== true)).toBe(true);
    const beanbag = TOON_HQ_PHYSICS_PROPS.find((prop) => prop.id === "hq-lounge-beanbag-1");
    expect(beanbag).toBeDefined();
    if (!beanbag) return;
    const propIndex = TOON_HQ_PHYSICS_PROPS.indexOf(beanbag);
    bridge.requestTeleport({ x: beanbag.x - 56, y: beanbag.y });
    run(0.1);
    runtime.keyDown("KeyD");
    run(0.3);
    runtime.keyUp("KeyD");
    // 살짝 비켜 준 뒤 캐릭터가 물러나면 returnHome 스프링으로 제자리에 복귀한다.
    bridge.requestTeleport({ x: beanbag.x - 140, y: beanbag.y });
    run(10);
    const settled = runtime.debugState().props[propIndex];
    expect(settled && Math.abs(settled.x - beanbag.x)).toBeLessThan(6);
  });

  it("클릭한 곳까지 경로를 따라 걸어간다", () => {
    const { runtime, run } = setup();
    runtime.start();
    run(0.05);
    const target = runtime.camera.worldToScreen({ x: 470, y: 1500 });
    runtime.tap(target.x, target.y);
    run(2.5);
    const self = runtime.debugState().self;
    expect(Math.hypot(self.x - 470, self.y - 1500)).toBeLessThan(16);
  });

  it.each([
    { kind: "바닥", point: { x: 470, y: 1500 } },
    { kind: "작업대", point: { x: 190, y: 1330 } },
    { kind: "NPC", point: { x: 190, y: 1265 } },
  ])("키보드로 로비 동쪽 벽에 닿은 뒤 $kind 클릭으로 걸어 나온다", ({ kind, point }) => {
    const { runtime, run, callbacks } = setup();
    runtime.start();
    runtime.keyDown("KeyD");
    run(2);
    runtime.keyUp("KeyD");
    run(0.2);
    const contact = runtime.debugState().self;
    expect(contact.x).toBeCloseTo(600, 0);
    const tap = runtime.camera.worldToScreen(point);
    runtime.tap(tap.x, tap.y);
    expect(runtime.debugState().self).toEqual(contact);
    run(0.15);
    expect(runtime.debugState().self.x).toBeLessThan(contact.x - 3);
    run(5.5);
    if (kind === "작업대") {
      expect(callbacks.onInteract).toHaveBeenCalledWith(expect.objectContaining({ id: "hq-lobby-reception" }));
    } else if (kind === "NPC") {
      expect(callbacks.onNpcInteract).toHaveBeenCalled();
    } else {
      const arrived = runtime.debugState().self;
      expect(Math.hypot(arrived.x - point.x, arrived.y - point.y)).toBeLessThan(16);
    }
  });

  it("소파에 접촉한 상태에서도 지도 이동이 가구와 같은 쪽에서 시작한다", () => {
    const { runtime, bridge, run } = setup({ snapshot: snapshot([], 470, 1460) });
    runtime.start();
    runtime.keyDown("KeyW");
    run(1.2);
    runtime.keyUp("KeyW");
    run(0.1);
    const contact = runtime.debugState().self;
    expect(contact.y).toBeCloseTo(1352, 0);
    bridge.requestMove({ x: 336, y: 1470 });
    run(1 / 60);
    const first = runtime.debugState().self;
    expect(first.y).toBeGreaterThanOrEqual(contact.y);
    expect(Math.hypot(first.x - contact.x, first.y - contact.y)).toBeLessThan(3);
    run(2);
    const arrived = runtime.debugState().self;
    expect(Math.hypot(arrived.x - 336, arrived.y - 1470)).toBeLessThan(16);
  });

  it("자기 발밑·도착·업무 패널의 중지 요청에는 이동 경로와 표식이 남지 않는다", () => {
    const { runtime, bridge, run } = setup();
    runtime.start();
    const render = vi.spyOn(runtime.renderer, "render").mockImplementation(() => undefined);
    const frame = () => {
      runtime.draw(new FakeContext(), 1);
      return render.mock.calls.at(-1)?.[1];
    };
    const tap = (point: { x: number; y: number }) => {
      const screen = runtime.camera.worldToScreen(point);
      runtime.tap(screen.x, screen.y);
    };
    tap(runtime.debugState().self);
    expect(frame()).toMatchObject({ destination: null, waypoints: [] });
    const target = { x: 470, y: 1500 };
    tap(target);
    run(0.12);
    expect(frame()?.waypoints?.at(-1)).toEqual(target);
    bridge.clearMovement();
    run(1 / 60);
    expect(frame()).toMatchObject({ destination: null, waypoints: [] });
    const stopped = runtime.debugState().self;
    run(0.5);
    expect(runtime.debugState().self).toEqual(stopped);

    // 같은 프레임에 중지 후 새로 누른 바닥은 가장 최근 입력이다.
    bridge.clearMovement();
    tap(target);
    run(2.5);
    expect(Math.hypot(runtime.debugState().self.x - target.x, runtime.debugState().self.y - target.y)).toBeLessThan(16);
    expect(frame()).toMatchObject({ destination: null, waypoints: [] });
  });

  it.each([0, 20])("몸이 통과할 수 없는 출구(%i px)로 직진하거나 목적지 표식을 남기지 않는다", (gap) => {
    const hq = studioVirtualToonHqManifest(false);
    const colliders = [...hq.colliders,
      { x: 290, y: 1420, width: 88, height: 10 }, { x: 290, y: 1510, width: 88, height: 10 },
      { x: 290, y: 1430, width: 8, height: 80 },
      { x: 370, y: 1430, width: 8, height: 40 - gap / 2 },
      { x: 370, y: 1470 + gap / 2, width: 8, height: 40 - gap / 2 },
    ];
    const { runtime, bridge, run } = setup({ manifest: { ...hq, colliders } });
    runtime.start();
    const start = runtime.debugState().self;
    const report = vi.fn();
    bridge.requestMove({ x: 500, y: 1470 }, report);
    expect(report).not.toHaveBeenCalled();
    run(0.4);
    expect(runtime.debugState().self).toEqual(start);
    expect(report).toHaveBeenCalledExactlyOnceWith("unreachable");

    runtime.keyDown("KeyD");
    run(0.6);
    runtime.keyUp("KeyD");
    run(0.15);
    const contact = runtime.debugState().self;
    expect(contact.x).toBeGreaterThan(357);
    bridge.requestMove({ x: 500, y: 1470 });
    run(0.4);
    expect(runtime.debugState().self.x).toBeCloseTo(contact.x, 3);
    expect(runtime.debugState().self.y).toBeCloseTo(contact.y, 3);
    const render = vi.spyOn(runtime.renderer, "render").mockImplementation(() => undefined);
    runtime.draw(new FakeContext(), 1);
    expect(render.mock.calls[0]?.[1]).toMatchObject({ destination: null, waypoints: [] });
  });

  it("지도 이동 요청을 사용하기 전 취소할 수 있고 실제 경로를 만든 프레임에 한 번만 응답한다", () => {
    const { runtime, bridge, run } = setup();
    runtime.start();
    const replaced = vi.fn();
    const report = vi.fn();
    const point = { x: 470, y: 1500 };
    bridge.requestMove({ x: 470, y: 1460 }, replaced);
    const cancel = bridge.requestMove(point, report);
    expect(replaced).toHaveBeenCalledExactlyOnceWith("cancelled");
    expect(report).not.toHaveBeenCalled();
    run(2.5);
    cancel?.();
    expect(report).toHaveBeenCalledExactlyOnceWith("walking");
    const position = runtime.debugState().self;
    expect(Math.hypot(position.x - point.x, position.y - point.y)).toBeLessThan(16);
    const withdrawn = vi.fn();
    bridge.requestMove({ x: 336, y: 1470 }, withdrawn)?.();
    expect(withdrawn).toHaveBeenCalledExactlyOnceWith("cancelled");
    run(0.2);
    expect(runtime.debugState().self).toEqual(position);
  });

  it("이미 도착한 지도 위치를 따로 보고하고 레거시 렌더러로 요청을 넘기지 않는다", () => {
    const { runtime, bridge, run } = setup();
    runtime.start();
    const position = runtime.debugState().self;
    const atDestination = vi.fn();
    bridge.requestMove(position, atDestination);
    run(0.1);
    expect(atDestination).toHaveBeenCalledExactlyOnceWith("already-there");
    expect(runtime.debugState().self).toEqual(position);

    const cancelledByStageChange = vi.fn();
    bridge.requestMove({ x: 470, y: 1500 }, cancelledByStageChange);
    expect(bridge.consumeMoveTarget()).toBeNull();
    expect(cancelledByStageChange).toHaveBeenCalledExactlyOnceWith("cancelled");
  });

  it("지도에서 찾은 도구는 가구 밖의 실제 도착점을 HUD에 보고하고 도착하면 표식을 지운다", () => {
    const manifest = studioVirtualToonHqManifest(false);
    const desk = manifest.props.find(({ id }) => id === "hq-lobby-reception");
    if (!desk) throw new Error("로비 리셉션 데스크가 없습니다.");
    const { runtime, bridge, callbacks, run } = setup({ manifest });
    runtime.start();
    bridge.requestMove({ x: desk.x, y: desk.y });
    run(0.1);
    const destination = callbacks.onLocalState.mock.calls.at(-1)?.[0].destination;
    expect(destination).toBeTruthy();
    expect(destination).not.toEqual({ x: desk.x, y: desk.y });
    const render = vi.spyOn(runtime.renderer, "render").mockImplementation(() => undefined);
    runtime.draw(new FakeContext(), 1);
    expect(render.mock.calls.at(-1)?.[1].destination).toEqual(destination);
    run(3);
    expect(callbacks.onLocalState.mock.calls.at(-1)?.[0].destination).toBeNull();
    expect(callbacks.onInteract).not.toHaveBeenCalled();
  });

  it("찾은 좌석을 향한 보행을 패널 입력으로 취소하면 지도에서도 실제 종점을 해제한다", () => {
    const seat = toonHqSeats().find(({ furnitureId }) => furnitureId === "hq-writer-desk-1");
    if (!seat) throw new Error("시나리오 작업석이 없습니다.");
    const { runtime, bridge, callbacks, run } = setup();
    runtime.start();
    bridge.requestTeleport({ x: seat.anchor.x, y: seat.anchor.y + 96 });
    run(0.1);
    bridge.requestMove(seat.approach);
    run(0.1);
    expect(callbacks.onLocalState.mock.calls.at(-1)?.[0].destination).toEqual(seat.approach);
    bridge.clearMovement();
    run(0.12);
    expect(callbacks.onLocalState.mock.calls.at(-1)?.[0].destination).toBeNull();
  });

  it("동료를 그리고, 동료를 누르면 선택 콜백을 부른다", () => {
    const harness = setup({ snapshot: snapshot([peer("peer-1", 420, 1460)]) });
    harness.runtime.start();
    harness.run(0.3);
    expect(harness.runtime.debugState().peers).toBe(1);
    const screen = harness.runtime.camera.worldToScreen({ x: 420, y: 1440 });
    harness.runtime.tap(screen.x, screen.y);
    expect(harness.callbacks.onPeerSelect).toHaveBeenCalledWith("peer-1");
    harness.setSnapshot(snapshot());
    harness.run(0.7);
    expect(harness.runtime.debugState().peers).toBe(0);
  });

  it("G로 고스트 모드를 켜고 알린다", () => {
    const { runtime, callbacks, bridge } = setup();
    runtime.keyDown("KeyG");
    expect(callbacks.onGhostModeChange).toHaveBeenCalledWith(true);
    expect(bridge.isGhostMode()).toBe(true);
  });

  it("이미지 유무와 관계없이 한 프레임을 그린다(폴백 포함)", () => {
    for (const withImages of [false, true]) {
      const { runtime, run } = setup({ withImages, snapshot: snapshot([peer("peer-2", 400, 1450)]) });
      runtime.start();
      run(0.2);
      const ctx = new FakeContext();
      runtime.draw(ctx, 2);
      expect(ctx.calls.get("fillRect") ?? 0).toBeGreaterThan(10);
      expect(ctx.calls.get("fillText") ?? 0).toBeGreaterThan(0);
      if (withImages) expect(ctx.calls.get("drawImage") ?? 0).toBeGreaterThan(5);
      expect(ctx.calls.get("save")).toBe(ctx.calls.get("restore"));
    }
  });

  it("런타임 지표를 1초마다 보낸다", () => {
    const { runtime, callbacks, run } = setup();
    runtime.start();
    run(1.2);
    expect(callbacks.onRuntimeMetrics).toHaveBeenCalled();
    expect(callbacks.onRuntimeMetrics.mock.calls[0]?.[0]).toMatchObject({ npcCount: 7, peerCount: 0 });
  });

  it("낮과 밤 밝기를 계산한다", () => {
    const { runtime, bridge } = setup();
    bridge.setDayNightCycle({ enabled: true, startMs: 0, now: 12 * 3_600_000 });
    expect(runtime.daylight()).toBeCloseTo(1);
    bridge.setDayNightCycle({ enabled: true, startMs: 0, now: 0 });
    expect(runtime.daylight()).toBeCloseTo(0.3);
  });

  it("스튜디오 가구 앞에서 Space를 눌러도 가구를 발로 차 날리지 않는다", () => {
    const { runtime, bridge, run } = setup();
    runtime.start();
    const prop = TOON_HQ_PHYSICS_PROPS[0];
    expect(prop).toBeDefined();
    if (!prop) return;
    bridge.requestTeleport({ x: prop.x - 42, y: prop.y });
    run(0.1);
    const before = runtime.debugState().props[0]!;
    runtime.keyDown("Space");
    run(0.4);
    const after = runtime.debugState().props[0]!;
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2);
  });

  it("8프레임 연속 보행 주기와 정지 수렴·기울기·스쿼시 애니메이션이 자연스럽게 작동한다", () => {
    const actor = createOffice2dActor({
      id: "tester",
      kind: "self",
      character: "artist",
      accent: "#f08a7e",
      name: "테스터",
      x: 100,
      y: 100,
      facing: "right",
      now: 0,
    });
    expect(office2dActorFrame(actor)).toEqual({ row: 2, col: 0 });
    const visitedCols = new Set<number>();
    for (let step = 1; step <= 24; step += 1) {
      advanceOffice2dActor(actor, 100 + step * 3.5, 100, 1 / 60);
      visitedCols.add(office2dActorFrame(actor).col);
    }
    // 1~8열 보행 프레임을 순회하고 정지 열(0)에 머물지 않는다.
    expect(visitedCols.size).toBeGreaterThanOrEqual(6);
    expect([...visitedCols].every((col) => col >= 1 && col <= 8)).toBe(true);
    expect(actor.leanAngle).toBeGreaterThan(0.01);
    const walkingPose = office2dActorBob(actor, 1.0, false);
    expect(walkingPose.offsetY).toBe(0);
    expect(walkingPose.scaleX).toBe(1);
    expect(walkingPose.scaleY).toBe(1);
    expect(walkingPose.shadowScale).toBeLessThanOrEqual(1);

    // 멈추면 gaitBlend가 감쇠하며 정지 프레임(0열)으로 매끄럽게 복귀한다.
    for (let step = 0; step < 30; step += 1) {
      advanceOffice2dActor(actor, actor.x, actor.y, 1 / 60);
    }
    expect(actor.moving).toBe(false);
    expect(office2dActorFrame(actor).col).toBe(0);
  });

  it("빈 책상 좌석 위치에 멈추면 상주 동료가 양보하고 자동으로 착석 자세로 전환되며 onLocalState에 sit을 보고한다", () => {
    const { runtime, bridge, callbacks, run } = setup({ reducedMotion: false });
    runtime.start();
    const deskSeat = runtime.scene.seats.find((seat) => seat.chair === "chair-back");
    expect(deskSeat).toBeDefined();
    if (!deskSeat) return;
    bridge.requestTeleport(deskSeat.anchor);
    run(0.3);
    expect(runtime.debugState().seated).toBe(true);
    expect(runtime.debugState().facing).toBe("up");
    const lastLocal = callbacks.onLocalState.mock.calls.at(-1)?.[0];
    expect(lastLocal?.pose).toBe("sit");
  });

  it("빈 바닥의 눕기 요청을 그림과 상태에 반영하고 이동하면 일어선다", () => {
    const { runtime, bridge, callbacks, run } = setup({ withImages: true });
    runtime.start();
    bridge.requestPose("rest");
    run(0.3);
    expect(callbacks.onLocalState.mock.calls.at(-1)?.[0].pose).toBe("lie");
    const lying = new FakeContext();
    runtime.draw(lying, 1);
    expect(lying.rotations).toContain(Math.PI / 2);
    runtime.keyDown("ArrowLeft");
    run(0.3);
    expect(callbacks.onLocalState.mock.calls.at(-1)?.[0].pose).toBe("stand");
    const standing = new FakeContext();
    runtime.draw(standing, 1);
    expect(standing.rotations).not.toContain(Math.PI / 2);
  });

  it("누운 상태에서 작업 좌석으로 순간 이동하면 기립 후 기존 자동 착석으로 복귀한다", () => {
    const { runtime, bridge, callbacks, run } = setup();
    bridge.requestPose("rest");
    run(0.3);
    expect(callbacks.onLocalState.mock.calls.at(-1)?.[0].pose).toBe("lie");
    const seat = runtime.scene.seats[0];
    if (!seat) throw new Error("검증할 책상 좌석이 없습니다.");
    bridge.requestTeleport(seat.anchor);
    run(0.3);
    expect(bridge.getPose()).toBe("stand");
    expect(runtime.debugState().seated).toBe(true);
    expect(callbacks.onLocalState.mock.calls.at(-1)?.[0].pose).toBe("sit");
  });

  it("자동 착석 뒤 명시적으로 일어서면 같은 좌석에서 다시 앉지 않고 휴식 요청으로 다시 앉을 수 있다", () => {
    const { runtime, bridge, callbacks, run } = setup();
    const seat = runtime.scene.seats[0];
    if (!seat) throw new Error("검증할 책상 좌석이 없습니다.");
    bridge.requestTeleport(seat.anchor);
    run(0.3);
    expect(runtime.debugState().seated).toBe(true);
    bridge.requestPose("stand");
    run(1);
    expect(runtime.debugState().seated).toBe(false);
    expect(callbacks.onLocalState.mock.calls.at(-1)?.[0].pose).toBe("stand");
    bridge.requestPose("rest");
    run(0.3);
    expect(runtime.debugState().seated).toBe(true);
  });

  it.each([true, false])("모션 줄이기 %s에서 이모트 글리프는 보존하고 장식 파티클 생성만 제한한다", (reducedMotion) => {
    const { runtime, bridge, run } = setup({ reducedMotion });
    const emit = vi.spyOn(Office2dParticles.prototype, "emitComboBurst");
    const render = vi.spyOn(runtime.renderer, "render").mockImplementation(() => {});
    try {
      bridge.requestEmote("wave");
      run(1 / 60);
      runtime.draw(new FakeContext(), 1);
      const frame = render.mock.calls.at(-1)?.[1];
      expect(frame?.actors.find((actor) => actor.id === frame.selfId)?.emote?.kind).toBe("wave");
      expect(emit.mock.calls.some(([preset]) => preset === "emote")).toBe(!reducedMotion);
    } finally { emit.mockRestore(); render.mockRestore(); }
  });

  it("이모트 재생 도중 모션 줄이기를 켜면 기존 파티클도 더 그리지 않는다", () => {
    const settings = { reducedMotion: false };
    const { runtime, bridge, run } = setup(settings);
    bridge.requestEmote("wave");
    run(1 / 60);
    const draw = vi.spyOn(Office2dParticles.prototype, "draw");
    try {
      settings.reducedMotion = true;
      runtime.draw(new FakeContext(), 1);
      expect(draw).not.toHaveBeenCalled();
    } finally { draw.mockRestore(); }
  });

  it("로컬 채팅 말풍선이 만료되면 즉시 사라지고 self.typing 상태를 반영한다", () => {
    const { runtime, run, setSnapshot } = setup();
    runtime.start();
    const activeBubbleSnap: StudioVirtualSpaceSnapshot = {
      ...snapshot(),
      self: { ...selfState(336, 1470), typing: true },
      selfChatBubble: {
        sessionId: "me",
        text: "안녕하세요!",
        expiresAt: Date.UTC(2026, 9, 28, 3, 0, 1),
      },
    };
    setSnapshot(activeBubbleSnap);
    run(0.1);
    const selfActor = (runtime as unknown as { self: { bubble: string | null; typing: boolean } }).self;
    expect(selfActor.bubble).toBe("안녕하세요!");
    expect(selfActor.typing).toBe(true);

    // 만료 시각 이후에는 이전 말풍선이 영구히 남지 않고 null로 정리된다.
    setSnapshot({
      ...activeBubbleSnap,
      self: { ...selfState(336, 1470), typing: false },
    });
    run(1.2);
    expect(selfActor.bubble).toBeNull();
    expect(selfActor.typing).toBe(false);
  });

  it("이모트 실행 시 카탈로그 지속시간·글리프·코믹 버스트를 띄우고 KeyF는 물리 소품을 차지 않는다", () => {
    const { runtime, bridge, run } = setup();
    runtime.start();
    bridge.requestEmote("fireworks");
    run(1 / 60);
    const selfActor = (runtime as unknown as { self: { emote: { glyph: string; kind: string; startedAt?: number } | null } }).self;
    expect(selfActor.emote).toMatchObject({ glyph: "🎆", kind: "fireworks" });
    expect(selfActor.emote?.startedAt).toBeTypeOf("number");
    expect(runtime.extensions.comicBursts.at(-1)?.text).toBe("🎆 폭죽");

    const prop = TOON_HQ_PHYSICS_PROPS[0]!;
    bridge.requestTeleport({ x: prop.x - 24, y: prop.y });
    run(1 / 60);
    const beforeF = runtime.debugState().props[0]!;
    runtime.keyDown("KeyF");
    run(0.1);
    const afterF = runtime.debugState().props[0]!;
    expect(Math.hypot(afterF.x - beforeF.x, afterF.y - beforeF.y)).toBeLessThan(1);
  });

  it("3D에서 복도(방 밖 영역 또는 복도 구역) 좌표에 있다가 2D로 전환해도 스폰으로 리셋되지 않고 위치를 유지한다", () => {
    const corridorSnap: StudioVirtualSpaceSnapshot = {
      ...snapshot([], 1200, 24),
      self: { ...selfState(1200, 24), zoneId: "lobby" },
    };
    const { runtime } = setup({ snapshot: corridorSnap });
    const pos = runtime.debugState().self;
    expect(Math.abs(pos.x - 1200)).toBeLessThan(30);
    expect(pos.y).toBeLessThan(200);
  });

  it("북향(up) 책상 착석 시 chair-back이 아바타 앞(y>actorY)에 정렬되고, 남향(down) 회의석은 chair-front가 뒤(y<actorY)에 정렬되며, 타인 점유 좌석은 빈 좌석으로 우회한다", () => {
    const backSeat = toonHqSeats().find((s) => s.facing === "up");
    const frontSeat = toonHqSeats().find((s) => s.facing === "down");
    expect(backSeat && frontSeat).toBeTruthy();

    expect(resolveOffice2dSeatSortY({ anchor: backSeat!.anchor, chair: "chair-back" })).toBeGreaterThan(backSeat!.anchor.y);
    expect(resolveOffice2dSeatSortY({ anchor: frontSeat!.anchor, chair: "chair-front" })).toBeLessThan(frontSeat!.anchor.y);
    expect(resolveOffice2dActorBaseFacing({ seat: { id: "s1", anchor: backSeat!.anchor, attach: backSeat!.attach, facing: "up", chair: "chair-back" }, facing: "left" }, "right")).toBe("up");
    expect(resolveOffice2dActorBaseFacing({ seat: { id: "s2", anchor: frontSeat!.anchor, attach: frontSeat!.attach, facing: "down", chair: "chair-front" }, facing: "left" }, "up")).toBe("down");

    // 원격 피어가 좌석을 선점한 상태에서 같은 책상을 탭하면 피어가 좌석 방향("up")으로 정렬되고 로컬 사용자는 빈 좌석으로 자동 안내된다.
    const occupiedSeat = toonHqSeats().find((s) => s.id === "hq-ink-desk-a-1-seat")!;
    const remotePeer = {
      ...peer("peer-occupier", occupiedSeat.anchor.x, occupiedSeat.anchor.y),
      state: { ...selfState(occupiedSeat.anchor.x, occupiedSeat.anchor.y), facing: "left" as const },
    };
    const { runtime, callbacks, run } = setup({ snapshot: snapshot([remotePeer], occupiedSeat.anchor.x + 80, occupiedSeat.anchor.y + 40) });
    runtime.start();
    run(0.2);
    const peerActor = [...(runtime as unknown as { peers: Map<string, { facing: string; seat: { id: string } | null }> }).peers.values()][0];
    expect(peerActor?.seat?.id).toBe(occupiedSeat.id);
    expect(peerActor?.facing).toBe("up");
    const screenTarget = runtime.camera.worldToScreen({ x: occupiedSeat.anchor.x + 28, y: occupiedSeat.anchor.y - 28 });
    runtime.tap(screenTarget.x, screenTarget.y);
    run(0.05);
    expect(callbacks.onPeerSelect).not.toHaveBeenCalled();
    expect(runtime.extensions.comicBursts.at(-1)?.text).toContain("빈 좌석");
  });

  it("포인터 호버 시 오브젝트·동료·소품을 감지해 액션 힌트 알약을 그리고, 320ms 내 더블클릭 시 빠른 질주 대시(pathSprintActive)로 이동한다", () => {
    const remotePeer = peer("peer-hover", 420, 1460);
    const { runtime, run } = setup({ snapshot: snapshot([remotePeer]), reducedMotion: false });
    runtime.start();
    run(0.2);

    const peerScreen = runtime.camera.worldToScreen({ x: 420, y: 1445 });
    expect(runtime.hover(peerScreen.x, peerScreen.y)).toBe("peer");
    expect(runtime.debugState().hoveredKind).toBe("peer");

    const ctx = new FakeContext();
    const textSpy = vi.spyOn(ctx, "fillText");
    runtime.draw(ctx, 1);
    expect(textSpy.mock.calls.some(([text]) => String(text).includes("프로필 보기"))).toBe(true);

    runtime.clearHover();
    expect(runtime.debugState().hoveredKind).toBeNull();

    // 단일 클릭 시 일반 보행(pathSprintActive = false), 320ms 내 동일 구역 더블클릭 시 빠른 질주 대시(pathSprintActive = true)
    const destScreen = runtime.camera.worldToScreen({ x: 500, y: 1500 });
    runtime.tap(destScreen.x, destScreen.y);
    expect(runtime.debugState().pathSprintActive).toBe(false);

    run(0.08);
    const destScreenSecond = runtime.camera.worldToScreen({ x: 505, y: 1500 });
    runtime.tap(destScreenSecond.x, destScreenSecond.y);
    expect(runtime.debugState().pathSprintActive).toBe(true);

    // 목적지 도착 시 pathSprintActive가 자동으로 해제된다.
    run(2.4);
    expect(runtime.debugState().pathSprintActive).toBe(false);
  });

  it("커스텀 스프라이트 시트(avatarProfile.spriteSheet)가 활성화된 내 아바타를 실시간 시트 셀과 질주 잔상으로 렌더링한다", () => {
    const customDataUrl = "data:image/png;base64,CUSTOM-AVATAR-SHEET";
    const sheetImage = document.createElement("canvas");
    sheetImage.width = 192;
    sheetImage.height = 192;
    const requestedUrls: string[] = [];
    const bridge = new StudioVirtualSpaceEngineBridge();
    let fakeNow = Date.UTC(2026, 9, 28, 3, 0, 0);
    const runtime = new Office2dRuntime({
      manifest: studioVirtualToonHqManifest(false),
      bridge,
      clock: () => fakeNow,
      host: {
        createSurface: () => null,
        image: (url: string) => {
          requestedUrls.push(url);
          return url === customDataUrl ? sheetImage : null;
        },
        selfAvatarProfile: () => ({
          skin: "oklch(0.91 0.05 55)",
          hair: "oklch(0.31 0.05 25)",
          hairHighlight: "oklch(0.56 0.12 25)",
          outfit: "oklch(0.62 0.16 210)",
          accent: "#14b8a6",
          accessory: "beret",
          hairStyle: "bob",
          outfitStyle: "jacket",
          expression: "smile",
          spriteSheet: {
            image: customDataUrl,
            frameWidth: 48,
            frameHeight: 48,
            framesPerDirection: 4,
            directionCount: 4,
            anchorX: 0.5,
            anchorY: 0.95,
            offsetX: 0,
            offsetY: 0,
            frameRate: 8,
            displayHeight: 128,
          },
        }),
      },
      selfIdentity: "me",
      getSnapshot: () => snapshot(),
      getSelfName: () => "나",
      getSeatedActors: () => [],
      getCallbacks: () => ({
        onLocalState: () => undefined,
        onInteract: () => undefined,
        onPeerSelect: () => undefined,
        onCancelFollow: () => undefined,
      }),
      getLanguage: () => "ko",
      getReducedMotion: () => false,
    });
    runtime.setViewport(1280, 720);
    runtime.start();
    runtime.keyDown("ShiftLeft");
    runtime.keyDown("KeyD");
    for (let i = 0; i < 24; i += 1) {
      fakeNow += 20;
      runtime.frame(1 / 60);
    }

    const ctx = new FakeContext();
    const drawImageSpy = vi.spyOn(ctx, "drawImage");
    runtime.draw(ctx, 1);

    expect(requestedUrls).toContain(customDataUrl);
    expect(drawImageSpy.mock.calls.some(([img]) => img === sheetImage)).toBe(true);
  });
});
