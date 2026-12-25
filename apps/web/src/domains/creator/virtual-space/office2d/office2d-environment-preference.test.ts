import { describe, expect, it, vi } from "vitest";

import { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import type { StudioVirtualSpaceSnapshot } from "../studio-virtual-space-presence";
import { TOON_HQ_PHYSICS_PROPS } from "./hq/toon-hq-blueprint";
import { studioVirtualToonHqManifest } from "./hq/toon-hq-manifest";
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
import { office2dAtmospherePacing, office2dOutsideColor } from "./office2d-stage-extensions";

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
      actionKo: "스치면 부드럽게 비켜요",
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
});
