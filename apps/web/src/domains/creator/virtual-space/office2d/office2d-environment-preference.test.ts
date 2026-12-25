import { describe, expect, it, vi } from "vitest";

import { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import type { StudioVirtualSpaceSnapshot } from "../studio-virtual-space-presence";
import { TOON_HQ_NPCS, TOON_HQ_PHYSICS_PROPS } from "./hq/toon-hq-blueprint";
import { studioVirtualToonHqManifest } from "./hq/toon-hq-manifest";
import { createOffice2dActor } from "./office2d-actors";
import { paintOffice2dDoorwayAndSeatPreview, paintOffice2dRoomAmbientEffects } from "./office2d-backdrop-art";
import { Office2dActorSmoothingCache } from "./office2d-emote-motion";
import { computeOffice2dCornerSlideVelocity } from "./office2d-footstep-fx";
import { paintOffice2dLighting, resolveOffice2dDaylightForPreference } from "./office2d-lighting-and-portals";
import { Office2dParticles } from "./office2d-particles";
import { Office2dPhysicsWorld, OFFICE2D_CATEGORY } from "./office2d-physics";
import {
  resolveOffice2dLocomotionRates,
  resolveOffice2dPhysicsPropLabel,
  resolveOffice2dRuntimeHoverTarget,
} from "./office2d-pointer-interactions";
import type { Office2dCanvas2D } from "./office2d-procedural-art";
import { Office2dCamera } from "./office2d-camera";
import { Office2dRenderer } from "./office2d-renderer";
import { Office2dRuntime } from "./office2d-runtime";
import { office2dSceneFor, type Office2dScene } from "./office2d-scene";
import { buildOffice2dSpatialMenuActions } from "./office2d-spatial-context-menu-model";
import { office2dAtmospherePacing, office2dOutsideColor, Office2dStageExtensions } from "./office2d-stage-extensions";
import { office2dThemeSignPalette } from "./office2d-theme-tint";

function makeSnapshot(x: number, y: number): StudioVirtualSpaceSnapshot {
  return {
    self: { x, y, zoneId: "hq-lounge", facing: "down", activity: "available", moving: false, avatarIndex: 0 },
    peers: [],
    nearbyPeers: [],
    selfReaction: null,
    peerReactions: [],
    chatMessages: [],
    chatBubbles: [],
    selfChatBubble: null,
    peerTyping: [],
    peerImpacts: [],
    objectStates: [],
    peerFixtures: [],
    direct: false,
  };
}

describe("office2d 환경 설정(시간대·날씨) 및 소품·바닥 재질 물리 실연동", () => {
  it("dayPhase 선택값을 2D 주광 계수로 변환하고 auto는 기존 주기 값을 유지한다", () => {
    expect(resolveOffice2dDaylightForPreference("auto", 0.77)).toBeCloseTo(0.77);
    expect(resolveOffice2dDaylightForPreference(undefined, 0.35)).toBeCloseTo(0.35);
    expect(resolveOffice2dDaylightForPreference("dawn", 1)).toBeCloseTo(0.64);
    expect(resolveOffice2dDaylightForPreference("day", 0.2)).toBeCloseTo(1);
    expect(resolveOffice2dDaylightForPreference("dusk", 1)).toBeCloseTo(0.46);
    expect(resolveOffice2dDaylightForPreference("night", 1)).toBeCloseTo(0.16);
  });

  it("날씨(rain·petals·snow)에 따라 가시 영역 대기 파티클을 생성하고 수명 업데이트로 정리한다", () => {
    const visible = { minX: 0, maxX: 640, minY: 0, maxY: 480 };
    for (const weather of ["rain", "petals", "snow"] as const) {
      const particles = new Office2dParticles(11);
      particles.emitWeather(weather, visible);
      expect(particles.count).toBeGreaterThan(0);
      particles.update(5);
      expect(particles.count).toBe(0);
    }
  });

  it("노을·새벽·밤 시간대에 맞춰 조명 오버레이와 창문 빛줄기를 안전하게 그린다", () => {
    const fillRect = vi.fn();
    const gradient = { addColorStop: vi.fn() };
    const ctx = {
      fillStyle: "",
      globalCompositeOperation: "source-over",
      fillRect,
      createLinearGradient: vi.fn(() => gradient),
      createRadialGradient: vi.fn(() => gradient),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
    } as unknown as Office2dCanvas2D;
    const scene = {
      lights: [
        { id: "win-1", x: 120, y: 80, radius: 140, color: "#fff4d6", kind: "window" as const },
        { id: "lamp-1", x: 240, y: 180, radius: 120, color: "#ffd27a", kind: "lamp" as const },
      ],
    } as unknown as Office2dScene;
    const visible = { minX: 0, maxX: 600, minY: 0, maxY: 400 };

    paintOffice2dLighting(ctx, scene, 0.46, 1, false, visible, "garden-terrace", "dusk");
    paintOffice2dLighting(ctx, scene, 0.64, 1, false, visible, "webtoon-atelier", "dawn");
    paintOffice2dLighting(ctx, scene, 0.16, 1, false, visible, "celestial-observatory", "night");

    expect(fillRect).toHaveBeenCalled();
    expect(ctx.globalCompositeOperation).toBe("source-over");
  });

  it("스튜디오 소품 앞에서 Space는 점프만 수행하고 우클릭 공간 메뉴의 살짝 밀기만 절제된 속도로 소품을 비켜낸다", () => {
    const manifest = studioVirtualToonHqManifest(false);
    const beanbag = TOON_HQ_PHYSICS_PROPS.find((item) => item.id === "hq-lounge-beanbag-1")!;
    let clock = 1000;
    const nearRuntime = new Office2dRuntime({
      manifest,
      selfIdentity: "self",
      host: { createSurface: () => null, image: () => null },
      bridge: new StudioVirtualSpaceEngineBridge(),
      getSnapshot: () => makeSnapshot(beanbag.x - 42, beanbag.y),
      getSeatedActors: () => [],
      getLanguage: () => "ko",
      getSelfName: () => "작가",
      getReducedMotion: () => false,
      getSoundMuted: () => true,
      clock: () => clock,
      getCallbacks: () => ({ onPeerSelect: () => undefined, onCancelFollow: () => undefined, onLocalState: () => undefined, onInteract: () => undefined }),
    });
    const before = nearRuntime.debugState().props[0]!;
    nearRuntime.keyDown("Space");
    clock += 50;
    nearRuntime.frame(0.05);
    const afterSpace = nearRuntime.debugState().props[0]!;
    expect(Math.hypot(afterSpace.x - before.x, afterSpace.y - before.y)).toBeCloseTo(0);
    expect(nearRuntime.debugState().jumpHeight).toBeGreaterThan(0);

    nearRuntime.runSpatialMenuAction("prop-kick", {
      ...nearRuntime.inspectSpatialMenuAtFocus(),
      containerWidth: 1440,
      containerHeight: 900,
      claimedSeatId: "hq-ink-desk-a-1-seat",
    });
    clock += 50;
    nearRuntime.frame(0.05);
    const afterNudge = nearRuntime.debugState().props[0]!;
    const moved = Math.hypot(afterNudge.x - before.x, afterNudge.y - before.y);
    expect(moved).toBeGreaterThan(0.5);
    expect(moved).toBeLessThan(20);
  });

  it("물리 소품 호버 라벨과 공간 컨텍스트 메뉴가 빈백·화구 이동 카트와 정돈 동작을 정확히 안내한다", () => {
    expect(resolveOffice2dPhysicsPropLabel("beanbag")).toEqual({ labelKo: "라운지 빈백", labelEn: "Lounge beanbag" });
    expect(resolveOffice2dPhysicsPropLabel("supply-cart")).toEqual({ labelKo: "화구 이동 카트", labelEn: "Art supply cart" });

    const manifest = studioVirtualToonHqManifest(false);
    const scene = office2dSceneFor(manifest);
    const physics = new Office2dPhysicsWorld({ width: manifest.width, height: manifest.height });
    for (const prop of scene.physicsProps) {
      physics.addBody({ id: `prop:${prop.id}`, kind: "dynamic", shape: prop.shape, x: prop.x, y: prop.y, category: OFFICE2D_CATEGORY.prop });
    }
    const cart = scene.physicsProps.find((item) => item.sprite === "supply-cart")!;
    const hover = resolveOffice2dRuntimeHoverTarget({
      world: { x: cart.x, y: cart.y },
      peers: new Map(),
      npcs: [],
      scene,
      interactions: [],
      physics,
    });
    expect(hover).toMatchObject({
      kind: "prop",
      id: cart.id,
      labelKo: "화구 이동 카트",
      actionKo: "클릭해 밀기 · 스치면 비켜요",
    });

    const actions = buildOffice2dSpatialMenuActions({
      screenX: 120,
      screenY: 120,
      containerWidth: 1440,
      containerHeight: 900,
      world: { x: cart.x, y: cart.y },
      target: hover!,
      claimedSeatId: "hq-ink-desk-a-1-seat",
      canKickPropImmediately: true,
    });
    expect(actions[0]).toMatchObject({ id: "prop-kick", labelKo: "살짝 밀어 동선 비우기" });
    expect(actions[0]?.hint).toBeUndefined();
  });

  it("바닥 재질(tile vs carpet)과 공간 테마에 따라 가속·제동·속도가 물리적으로 달라진다", () => {
    const tileAtelier = resolveOffice2dLocomotionRates(210, "webtoon-atelier", "tile");
    const carpetCinema = resolveOffice2dLocomotionRates(210, "cinema-screening", "carpet");
    expect(tileAtelier.walkSpeed).toBeGreaterThan(carpetCinema.walkSpeed);
    expect(tileAtelier.acceleration).toBeGreaterThan(carpetCinema.acceleration);
    expect(carpetCinema.deceleration).toBeGreaterThan(tileAtelier.deceleration);
  });

  it("밤·노을 주광 계수에서 캔버스 바깥 여백 색이 밝은 하늘·크림색 대신 깊은 야간 슬레이트·인디고로 어두워진다", () => {
    const luminance = (hex: string) => {
      const n = Number.parseInt(hex.slice(1), 16);
      return ((n >> 16) & 0xff) * 0.299 + ((n >> 8) & 0xff) * 0.587 + (n & 0xff) * 0.114;
    };
    const dayModern = office2dOutsideColor("modern-office", 1);
    const duskModern = office2dOutsideColor("modern-office", 0.46);
    const nightModern = office2dOutsideColor("modern-office", 0.16);
    const dayAtelier = office2dOutsideColor("webtoon-atelier", 1);
    const nightAtelier = office2dOutsideColor("webtoon-atelier", 0.16);

    expect(dayModern).toBe("#bfe0f7");
    expect(dayAtelier).toBe("#e7dfcf");
    expect(luminance(duskModern)).toBeLessThan(luminance(dayModern) - 60);
    expect(luminance(nightModern)).toBeLessThan(70);
    expect(luminance(nightAtelier)).toBeLessThan(70);
  });

  it("Office2dRuntime이 weather를 렌더 프레임에 전달하고 atmosphere에 따라 NPC 순찰 페이싱을 조절한다", () => {
    expect(office2dAtmospherePacing("focus")).toBe(0.5);
    expect(office2dAtmospherePacing("balanced")).toBe(1);
    expect(office2dAtmospherePacing("lively")).toBe(1.2);

    const manifest = studioVirtualToonHqManifest(false);
    const runPatrolDistance = (atmosphere: "focus" | "balanced" | "lively") => {
      let clock = 10_000;
      const runtime = new Office2dRuntime({
        manifest,
        selfIdentity: "self",
        host: { createSurface: () => null, image: () => null },
        bridge: new StudioVirtualSpaceEngineBridge(),
        getSnapshot: () => makeSnapshot(336, 1470),
        getSeatedActors: () => [],
        getLanguage: () => "ko",
        getSelfName: () => "작가",
        getReducedMotion: () => true,
        getSoundMuted: () => true,
        getStageProps: () => ({
          atmosphere,
          spaceTheme: "webtoon-atelier",
          environmentPreference: { version: 1, backdrop: "sky", dayPhase: "night", weather: "rain" },
        }),
        clock: () => clock,
        getCallbacks: () => ({ onPeerSelect: () => undefined, onCancelFollow: () => undefined, onLocalState: () => undefined, onInteract: () => undefined }),
      });
      const npcs = (runtime as unknown as { npcs: { state: { definition: { id: string }; x: number; y: number } }[] }).npcs;
      const patrolNpc = npcs.find((entry) => entry.state.definition.id === "hq-npc-host")!;
      const startX = patrolNpc.state.x;
      const startY = patrolNpc.state.y;
      for (let i = 0; i < 30; i += 1) {
        clock += 50;
        runtime.frame(0.05);
      }
      const renderSpy = vi.spyOn(runtime.renderer, "render").mockImplementation(() => undefined);
      try {
        runtime.draw({} as unknown as Office2dCanvas2D, 1);
        expect(renderSpy.mock.calls[0]?.[1].weather).toBe("rain");
        expect(renderSpy.mock.calls[0]?.[1].daylight).toBeCloseTo(0.16);
      } finally {
        renderSpy.mockRestore();
      }
      return Math.hypot(patrolNpc.state.x - startX, patrolNpc.state.y - startY);
    };

    const focusDist = runPatrolDistance("focus");
    const balancedDist = runPatrolDistance("balanced");
    const livelyDist = runPatrolDistance("lively");
    expect(focusDist).toBeGreaterThan(0);
    expect(focusDist).toBeLessThan(balancedDist * 0.75);
    expect(livelyDist).toBeGreaterThan(balancedDist * 1.08);
  });

  it("Office2dRenderer는 비기본 테마 바닥 러그에 은은한 테마 틴트를 입히고 소품 접지 그림자를 중복으로 그리지 않는다", () => {
    const manifest = studioVirtualToonHqManifest(false);
    const scene = office2dSceneFor(manifest);
    const loungeRug = scene.objects.find((obj) => obj.id === "hq-lounge-rug")!;
    const beanbag = TOON_HQ_PHYSICS_PROPS.find((item) => item.id === "hq-lounge-beanbag-1")!;

    const renderWith = (spaceTheme: "modern-office" | "garden-terrace") => {
      const ellipses: { x: number; y: number; rx: number; ry: number; alpha: number }[] = [];
      const ctx = {
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        globalAlpha: 1,
        globalCompositeOperation: "source-over",
        font: "10px sans-serif",
        textAlign: "start",
        textBaseline: "alphabetic",
        imageSmoothingEnabled: true,
        lineJoin: "miter",
        lineCap: "butt",
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        rotate: vi.fn(),
        setTransform: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        closePath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        ellipse: vi.fn((x: number, y: number, rx: number, ry: number) => {
          ellipses.push({ x, y, rx, ry, alpha: ctx.globalAlpha });
        }),
        quadraticCurveTo: vi.fn(),
        rect: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        drawImage: vi.fn(),
        fillText: vi.fn(),
        measureText: (text: string) => ({ width: text.length * 7 } as TextMetrics),
        createLinearGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
        createRadialGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
        clip: vi.fn(),
        setLineDash: vi.fn(),
      } as unknown as Office2dCanvas2D;
      const renderer = new Office2dRenderer(scene, { createSurface: () => null, image: () => null });
      const camera = new Office2dCamera(scene.width, scene.height, { x: loungeRug.x, y: loungeRug.y });
      camera.setViewport({ width: 640, height: 480 });
      renderer.render(ctx, {
        camera,
        pixelRatio: 1,
        time: 0,
        now: 1000,
        actors: [],
        selfId: "self",
        props: [{ id: beanbag.id, sprite: beanbag.sprite, x: beanbag.x, y: beanbag.y, width: beanbag.width, radius: 25, spin: 0, rolls: false }],
        nearbyInteractionId: null,
        destination: null,
        locateTarget: null,
        daylight: 1,
        reducedMotion: true,
        language: "ko",
        particles: new Office2dParticles(),
        ghost: false,
        spaceTheme,
        weather: "clear",
      });
      return ellipses;
    };

    const modernEllipses = renderWith("modern-office");
    const gardenEllipses = renderWith("garden-terrace");
    // 비기본 테마에서는 원형 러그(hq-lounge-rug)에 0.24 알파의 테마 악센트 틴트 타원이 추가된다.
    expect(modernEllipses.filter((e) => Math.abs(e.x - loungeRug.x) < 2 && Math.abs(e.alpha - 0.24) < 0.01)).toHaveLength(0);
    expect(gardenEllipses.filter((e) => Math.abs(e.x - loungeRug.x) < 2 && Math.abs(e.alpha - 0.24) < 0.01).length).toBeGreaterThanOrEqual(1);
    // 소품 접지 그림자는 paintOffice2dPropVisual에서 1회만 그린다(drawShadows 중복 루프 제거 확인).
    expect(modernEllipses.filter((e) => Math.abs(e.x - beanbag.x) < 2 && Math.abs(e.y - (beanbag.y + 25 * 0.55 - 2)) < 4)).toHaveLength(1);
  });

  it("날씨 파티클은 전체 뷰포트 높이에 감속 없이 생성되고 조명 패스 뒤에 그려져 야간에도 선명하다", () => {
    const visible = { minX: 0, maxX: 800, minY: 0, maxY: 600 };
    const rainParticles = new Office2dParticles(19);
    rainParticles.emitWeather("rain", visible);
    expect(rainParticles.count).toBeGreaterThanOrEqual(17);
    const rainCtx = {
      fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, globalCompositeOperation: "source-over",
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(),
      beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(),
      arc: vi.fn(), ellipse: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(),
    } as unknown as Office2dCanvas2D;
    // 비·눈·꽃잎은 excludeWeather에서는 그려지지 않고 drawWeather에서만 그려진다.
    rainParticles.draw(rainCtx, { excludeWeather: true });
    expect(rainCtx.stroke).not.toHaveBeenCalled();
    rainParticles.drawWeather(rainCtx);
    expect(vi.mocked(rainCtx.stroke).mock.calls.length).toBeGreaterThanOrEqual(17);

    // 눈은 밝은 바닥 대비용 외곽선(rgba(148, 163, 184, 0.45))을 함께 그린다.
    const snowParticles = new Office2dParticles(23);
    snowParticles.emitWeather("snow", visible);
    expect(snowParticles.count).toBeGreaterThanOrEqual(8);
    const snowStrokes: string[] = [];
    const snowCtx = {
      fillStyle: "",
      set strokeStyle(v: string) { snowStrokes.push(v); },
      get strokeStyle() { return snowStrokes.at(-1) ?? ""; },
      lineWidth: 1, globalAlpha: 1, globalCompositeOperation: "source-over",
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(),
      beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(),
      arc: vi.fn(), ellipse: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(),
    } as unknown as Office2dCanvas2D;
    snowParticles.drawWeather(snowCtx);
    expect(snowStrokes).toContain("rgba(148, 163, 184, 0.45)");

    // 렌더러가 조명(lighter) 이후에 drawWeather를 호출하는지 순서를 확인한다.
    const events: string[] = [];
    const particles = new Office2dParticles(7);
    particles.emitWeather("rain", visible);
    vi.spyOn(particles, "drawWeather").mockImplementation(() => { events.push("drawWeather"); });
    const scene: Office2dScene = {
      kind: "generic", width: 640, height: 480, backgroundUrl: null,
      floors: [], walls: [], objects: [], seats: [],
      lights: [{ id: "w", x: 100, y: 100, radius: 120, color: "#fff4d6", kind: "window" }],
      rooms: [], physicsProps: [], staticColliders: [], portals: [],
    };
    const renderer = new Office2dRenderer(scene, { createSurface: () => null, image: () => null });
    const camera = new Office2dCamera(640, 480, { x: 320, y: 240 });
    camera.setViewport({ width: 640, height: 480 });
    let comp: GlobalCompositeOperation = "source-over";
    const orderCtx = {
      fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1,
      get globalCompositeOperation() { return comp; },
      set globalCompositeOperation(v: GlobalCompositeOperation) {
        comp = v;
        if (v === "lighter") events.push("lighting");
      },
      font: "10px sans-serif", textAlign: "start", textBaseline: "alphabetic",
      imageSmoothingEnabled: true, lineJoin: "miter", lineCap: "butt",
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
      setTransform: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn(), clearRect: vi.fn(),
      beginPath: vi.fn(), closePath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), arc: vi.fn(),
      ellipse: vi.fn(), quadraticCurveTo: vi.fn(), rect: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
      drawImage: vi.fn(), fillText: vi.fn(), measureText: (t: string) => ({ width: t.length * 7 } as TextMetrics),
      createLinearGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
      createRadialGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
      clip: vi.fn(), setLineDash: vi.fn(),
    } as unknown as Office2dCanvas2D;
    renderer.render(orderCtx, {
      camera, pixelRatio: 1, time: 1, now: 1000, actors: [], selfId: "self",
      props: [], nearbyInteractionId: null, destination: null, locateTarget: null,
      daylight: 0.16, dayPhase: "night", weather: "rain",
      reducedMotion: false, language: "ko", particles, ghost: false,
    });
    expect(events.indexOf("lighting")).toBeGreaterThanOrEqual(0);
    expect(events.indexOf("drawWeather")).toBeGreaterThan(events.indexOf("lighting"));
  });

  it("대각선 코너 슬라이딩, 120ms 착석 보간, 배치 고정물 Y-정렬, 카트 순찰 여유 및 야간/비콘 색감을 유지한다", () => {
    // 1) 대각선 입력 시 열린 축(X)으로 0.92 속력 유지 + 0.35 벽 밀착으로 문틀을 향해 미끄러진다.
    const physics = new Office2dPhysicsWorld({ width: 400, height: 400 });
    physics.addBody({ id: "wall-north", kind: "static", shape: { type: "box", halfWidth: 56, halfHeight: 10 }, x: 56, y: 100, category: OFFICE2D_CATEGORY.world });
    const diag = computeOffice2dCornerSlideVelocity(physics, 80, 124, 12, 148, -148);
    expect(diag.vx).toBeGreaterThan(180);
    expect(diag.vy).toBeLessThan(0);
    expect(Math.abs(diag.vy)).toBeLessThan(70);

    // 2) 착석 전환이 1프레임 스냅 대신 ~120ms에 걸쳐 부드럽게 수렴한다.
    const smoothing = new Office2dActorSmoothingCache();
    const walker = createOffice2dActor({ id: "self", kind: "self", character: "artist", accent: "#38bdf8", name: "작가", x: 100, y: 230, now: 0 });
    smoothing.beginFrame(0, 0, false);
    const standing = smoothing.resolveActor(walker, true);
    expect(standing.y).toBe(230);
    walker.seat = { id: "s1", anchor: { x: 100, y: 210 }, attach: { x: 100, y: 185 }, facing: "up", chair: "chair-back" };
    smoothing.beginFrame(0.016, 16, false);
    const midSit = smoothing.resolveActor(walker, true);
    expect(midSit.y).toBeLessThan(233);
    expect(midSit.y).toBeGreaterThan(200);
    for (let i = 2; i <= 10; i += 1) {
      smoothing.beginFrame(i * 0.016, i * 16, false);
      smoothing.resolveActor(walker, true);
    }
    smoothing.beginFrame(0.2, 200, false);
    const settledSit = smoothing.resolveActor(walker, true);
    expect(settledSit.y).toBeCloseTo(200, 1);

    // 3) 배치된 고정물은 fixture.point.y 기준으로 배우와 Y-정렬된다.
    const scene: Office2dScene = { kind: "generic", width: 512, height: 512, backgroundUrl: null,
      floors: [], walls: [], objects: [], seats: [], lights: [], rooms: [], physicsProps: [], staticColliders: [], portals: [] };
    const renderer = new Office2dRenderer(scene, { createSurface: () => null, image: () => null });
    const extensions = new Office2dStageExtensions();
    const drawOrder: string[] = [];
    vi.spyOn(extensions, "drawPlacedFixturesAndDecor").mockImplementation(() => { drawOrder.push("fixture"); });
    const southActor = createOffice2dActor({ id: "south", kind: "self", character: "artist", accent: "#fff", name: "남쪽", x: 200, y: 340, now: 0 });
    const camera = new Office2dCamera(512, 512, southActor);
    camera.setViewport({ width: 512, height: 512 });
    const sortCtx = {
      fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, globalCompositeOperation: "source-over",
      font: "10px sans-serif", textAlign: "start", textBaseline: "alphabetic",
      imageSmoothingEnabled: true, lineJoin: "miter", lineCap: "butt",
      save: vi.fn(), restore: vi.fn(),
      translate: vi.fn((x: number, y: number) => { if (x === 200 && y === 343) drawOrder.push("south-actor"); }),
      scale: vi.fn(), rotate: vi.fn(), setTransform: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn(), clearRect: vi.fn(),
      beginPath: vi.fn(), closePath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), arc: vi.fn(),
      ellipse: vi.fn(), quadraticCurveTo: vi.fn(), rect: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
      drawImage: vi.fn(), fillText: vi.fn(), measureText: (t: string) => ({ width: t.length * 7 } as TextMetrics),
      createLinearGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
      createRadialGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
      clip: vi.fn(), setLineDash: vi.fn(),
    } as unknown as Office2dCanvas2D;
    renderer.render(sortCtx, {
      camera, pixelRatio: 1, time: 0, now: 1000, actors: [southActor], selfId: "south",
      props: [], nearbyInteractionId: null, destination: null, locateTarget: null, daylight: 1,
      reducedMotion: true, language: "ko", particles: new Office2dParticles(), ghost: false,
      extensions,
      placedFixtures: [{ objectId: "build:whiteboard@200,280", kind: "whiteboard", point: { x: 200, y: 280 }, anchor: { x: 200, y: 226, baseY: 280 }, labelKo: "보드", labelEn: "Board" }],
    });
    expect(drawOrder).toEqual(["fixture", "south-actor"]);

    // 4) hq-ink-cart가 아티스트 NPC 순찰선(y=330)과 떨어져 있고, 좌석 반경이 18로 일치한다.
    const inkCart = TOON_HQ_PHYSICS_PROPS.find((p) => p.id === "hq-ink-cart")!;
    const artistNpc = TOON_HQ_NPCS.find((n) => n.id === "hq-npc-artist")!;
    expect(inkCart.y).toBe(296);
    expect(artistNpc.patrol?.[0]?.y).toBe(330);
    const slots = studioVirtualToonHqManifest(false).interactionSlots ?? [];
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((slot) => slot.radius === 18)).toBe(true);

    // 5) 내 지정석 비콘은 하드코딩 네온 보라색 대신 테마 명판 팔레트를 쓰고, 야간 채광은 0.12 달빛 톤을 쓴다.
    const hqScene = office2dSceneFor(studioVirtualToonHqManifest(false));
    const beaconFills: string[] = [];
    const gradientStops: string[] = [];
    const themeCtx = {
      set fillStyle(v: string | CanvasGradient) { if (typeof v === "string") beaconFills.push(v); },
      get fillStyle() { return beaconFills.at(-1) ?? ""; },
      strokeStyle: "", lineWidth: 1, globalAlpha: 1, globalCompositeOperation: "source-over",
      font: "", textAlign: "left", textBaseline: "alphabetic",
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), closePath: vi.fn(),
      moveTo: vi.fn(), lineTo: vi.fn(), quadraticCurveTo: vi.fn(), ellipse: vi.fn(), arc: vi.fn(),
      fill: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(), setLineDash: vi.fn(),
      measureText: (t: string) => ({ width: t.length * 7 } as TextMetrics),
      createLinearGradient: () => ({ addColorStop: (_o: number, c: string) => { gradientStops.push(c); } }) as unknown as CanvasGradient,
      createRadialGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
    } as unknown as Office2dCanvas2D;
    paintOffice2dDoorwayAndSeatPreview(themeCtx, hqScene, southActor, new Set(), 1, "ko", hqScene.seats[0]!.id, "celestial-observatory");
    expect(beaconFills).toContain(office2dThemeSignPalette("celestial-observatory").bg);
    expect(beaconFills).not.toContain("rgba(88, 28, 135, 0.9)");
    expect(beaconFills).not.toContain("#f5d0fe");

    paintOffice2dRoomAmbientEffects(themeCtx, hqScene, { minX: 0, minY: 0, maxX: 800, maxY: 600 }, 1, true, () => null, "modern-office", 0.16);
    expect(gradientStops).toContain("rgba(148, 184, 240, 0.12)");

    gradientStops.length = 0;
    paintOffice2dLighting(themeCtx, { lights: [{ id: "w", x: 100, y: 100, radius: 120, color: "#fff4d6", kind: "window" }] } as unknown as Office2dScene, 0.16, 1, true, { minX: 0, maxX: 600, minY: 0, maxY: 400 }, "celestial-observatory", "night");
    expect(gradientStops.some((stop) => stop.startsWith("rgba(148, 184, 240,"))).toBe(true);
  });

  it("Office2dRenderer는 근접 물리 소품에 점선 바닥 링만 그리고 Space 키캡은 그리지 않으며, 동일 소품 호버·뷰베일 시 링을 숨긴다", () => {
    const manifest = studioVirtualToonHqManifest(false);
    const scene = office2dSceneFor(manifest);
    const beanbag = TOON_HQ_PHYSICS_PROPS.find((item) => item.id === "hq-lounge-beanbag-1")!;

    const renderPropAffordance = (opts: {
      readonly nearbyPropId: string | null;
      readonly hoveredTarget?: {
        readonly kind: "prop" | "seat";
        readonly id: string;
      } | null;
      readonly viewVeil?: number;
    }) => {
      const texts: string[] = [];
      const dashes: number[][] = [];
      const strokes: string[] = [];
      const ctx = {
        fillStyle: "",
        set strokeStyle(v: string) { strokes.push(v); },
        get strokeStyle() { return strokes.at(-1) ?? ""; },
        lineWidth: 1,
        globalAlpha: 1,
        globalCompositeOperation: "source-over",
        font: "10px sans-serif",
        textAlign: "start",
        textBaseline: "alphabetic",
        imageSmoothingEnabled: true,
        lineJoin: "miter",
        lineCap: "butt",
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        rotate: vi.fn(),
        setTransform: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        closePath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        ellipse: vi.fn(),
        quadraticCurveTo: vi.fn(),
        rect: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        drawImage: vi.fn(),
        fillText: vi.fn((text: string) => { texts.push(text); }),
        measureText: (t: string) => ({ width: t.length * 7 } as TextMetrics),
        createLinearGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
        createRadialGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
        clip: vi.fn(),
        setLineDash: vi.fn((pattern: number[]) => { dashes.push([...pattern]); }),
      } as unknown as Office2dCanvas2D;
      const renderer = new Office2dRenderer(scene, { createSurface: () => null, image: () => null });
      const camera = new Office2dCamera(scene.width, scene.height, { x: beanbag.x, y: beanbag.y });
      camera.setViewport({ width: 800, height: 600 });
      renderer.render(ctx, {
        camera,
        pixelRatio: 1,
        time: 0.5,
        now: 1000,
        actors: [],
        selfId: "self",
        props: [{ id: beanbag.id, sprite: beanbag.sprite, x: beanbag.x, y: beanbag.y, width: beanbag.width, radius: 25, spin: 0, rolls: false }],
        nearbyInteractionId: null,
        nearbyPropId: opts.nearbyPropId,
        hoveredTarget: opts.hoveredTarget
          ? {
            kind: opts.hoveredTarget.kind,
            id: opts.hoveredTarget.id,
            x: beanbag.x,
            y: beanbag.y,
            radiusX: 32,
            radiusY: 12,
            liftY: 48,
            labelKo: "라운지 빈백",
            labelEn: "Lounge beanbag",
            actionKo: "클릭해 밀기 · 스치면 비켜요",
            actionEn: "Click to nudge · glides aside",
          }
          : null,
        viewVeil: opts.viewVeil,
        destination: null,
        locateTarget: null,
        daylight: 1,
        reducedMotion: true,
        language: "ko",
        particles: new Office2dParticles(),
        ghost: false,
      });
      return { texts, dashes, strokes };
    };

    const nearOnly = renderPropAffordance({ nearbyPropId: beanbag.id });
    expect(nearOnly.dashes.some((d) => d[0] === 5 && d[1] === 4)).toBe(true);
    expect(nearOnly.strokes.some((s) => s.startsWith("rgba(245, 194, 107,"))).toBe(true);
    expect(nearOnly.texts).not.toContain("Space");

    const whenHoveredSameProp = renderPropAffordance({
      nearbyPropId: beanbag.id,
      hoveredTarget: { kind: "prop", id: beanbag.id },
    });
    expect(whenHoveredSameProp.dashes.some((d) => d[0] === 5 && d[1] === 4)).toBe(false);
    expect(whenHoveredSameProp.texts).not.toContain("Space");

    const whenHoveredNonProp = renderPropAffordance({
      nearbyPropId: beanbag.id,
      hoveredTarget: { kind: "seat", id: beanbag.id },
    });
    expect(whenHoveredNonProp.dashes.some((d) => d[0] === 5 && d[1] === 4)).toBe(true);

    const whenVeiled = renderPropAffordance({
      nearbyPropId: beanbag.id,
      viewVeil: 0.4,
    });
    expect(whenVeiled.dashes.some((d) => d[0] === 5 && d[1] === 4)).toBe(false);
  });

  it("근접 물리 소품을 직접 클릭·탭하면 Space 키나 이동 경로 없이 즉시 살짝 밀어내고 원거리 소품은 기존 이동 경로를 유지한다", () => {
    const manifest = studioVirtualToonHqManifest(false);
    const beanbag = TOON_HQ_PHYSICS_PROPS.find((item) => item.id === "hq-lounge-beanbag-1")!;
    const beanbagIdx = TOON_HQ_PHYSICS_PROPS.indexOf(beanbag);
    let clock = 2000;

    const createRuntimeAt = (x: number, y: number) => {
      const runtime = new Office2dRuntime({
        manifest,
        selfIdentity: "self",
        host: { createSurface: () => null, image: () => null },
        bridge: new StudioVirtualSpaceEngineBridge(),
        getSnapshot: () => makeSnapshot(x, y),
        getSeatedActors: () => [],
        getLanguage: () => "ko",
        getSelfName: () => "작가",
        getReducedMotion: () => false,
        getSoundMuted: () => true,
        clock: () => clock,
        getCallbacks: () => ({ onPeerSelect: () => undefined, onCancelFollow: () => undefined, onLocalState: () => undefined, onInteract: () => undefined }),
      });
      runtime.setViewport(1280, 720);
      runtime.start();
      runtime.frame(0.016);
      return runtime;
    };

    // 1) 사거리 이내(42px)에서 소품을 직접 탭하면 Space 없이 즉시 밀어내고 이동 경로를 예약하지 않는다.
    const nearRuntime = createRuntimeAt(beanbag.x - 42, beanbag.y);
    const beforeNear = nearRuntime.debugState().props[beanbagIdx]!;
    const nearScreen = nearRuntime.camera.worldToScreen({ x: beanbag.x, y: beanbag.y });
    nearRuntime.tap(nearScreen.x, nearScreen.y);
    clock += 50;
    nearRuntime.frame(0.05);
    const afterNear = nearRuntime.debugState().props[beanbagIdx]!;
    expect(Math.hypot(afterNear.x - beforeNear.x, afterNear.y - beforeNear.y)).toBeGreaterThan(0.5);
    expect(nearRuntime.debugState().moving).toBe(false);

    // 2) 사거리 바깥(180px)에서 소품을 탭하면 즉시 밀지 않고 다가가는 이동 경로를 예약한다.
    const farRuntime = createRuntimeAt(beanbag.x - 180, beanbag.y);
    const beforeFar = farRuntime.debugState().props[beanbagIdx]!;
    const farScreen = farRuntime.camera.worldToScreen({ x: beanbag.x, y: beanbag.y });
    farRuntime.tap(farScreen.x, farScreen.y);
    clock += 50;
    farRuntime.frame(0.05);
    const afterFar = farRuntime.debugState().props[beanbagIdx]!;
    expect(Math.hypot(afterFar.x - beforeFar.x, afterFar.y - beforeFar.y)).toBeLessThan(0.2);
    expect(farRuntime.debugState().moving).toBe(true);
  });
});
