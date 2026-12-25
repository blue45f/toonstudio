// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioVirtualSpaceRouteConfirmDialog } from "./hud/StudioVirtualSpaceRouteConfirmDialog";
import { describeStudioRouteDestination } from "./hud/studio-route-destination-copy";
import { Office2dCamera } from "./office2d/office2d-camera";
import {
  advanceOffice2dActor,
  createOffice2dActor,
  office2dActorBob,
  office2dActorGaitKinematics,
} from "./office2d/office2d-actors";
import { createOffice2dNpc, stepOffice2dNpc } from "./office2d/office2d-npc";
import {
  paintOffice2dFallbackActor,
  paintOffice2dFloor,
  type Office2dCanvas2D,
} from "./office2d/office2d-procedural-art";
import { Office2dRenderer, type Office2dDrawable, type Office2dRendererHost } from "./office2d/office2d-renderer";
import { office2dSceneFor } from "./office2d/office2d-scene";
import { office2dActorAssetPlan, office2dCharacterUrl } from "./office2d/office2d-sprite-catalog";
import { Office2dParticles } from "./office2d/office2d-particles";
import {
  OFFICE2D_STUDIO_CHARACTER_PRESETS,
  resolveOffice2dPoseKinematics,
} from "./office2d-workspace/office2d-avatar-presets";
import { Office2dCrewPortrait } from "./office2d-workspace/Office2dCrewPortrait";
import { STUDIO_CREW_PORTRAIT_URLS } from "./office2d-workspace/studio-crew-portrait-catalog";
import { Office2dProWorkspaceHud } from "./office2d-workspace/Office2dProWorkspaceHud";
import { studioVirtualCampusManifest } from "./studio-virtual-space-campus-world";
import {
  bindStudioCameraPan,
  StudioCameraPanRuntime,
  StudioCameraPanStore,
} from "./studio-virtual-space-camera-pan";

afterEach(() => cleanup());

function createRecordingCanvasContext(): {
  ctx: Office2dCanvas2D;
  rects: { x: number; y: number; w: number; h: number }[];
  smoothingFlags: boolean[];
} {
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  const smoothingFlags: boolean[] = [];
  let smoothing = true;
  const ctx: Office2dCanvas2D = {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
    fillRect: vi.fn((x = 0, y = 0, w = 0, h = 0) => {
      rects.push({ x, y, w, h });
    }),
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
    drawImage: vi.fn(() => {
      smoothingFlags.push(smoothing);
    }),
    fillText: vi.fn(),
    measureText: (t: string) => ({ width: t.length * 7 }) as TextMetrics,
    createLinearGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
    createRadialGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
    clip: vi.fn(),
    setLineDash: vi.fn(),
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    font: "12px sans-serif",
    textAlign: "left",
    textBaseline: "top",
    get imageSmoothingEnabled() {
      return smoothing;
    },
    set imageSmoothingEnabled(val: boolean) {
      smoothing = val;
    },
    lineJoin: "miter",
    lineCap: "butt",
  };
  return { ctx, rects, smoothingFlags };
}

describe("Track A: Route confirmation, pointer pan/reset, grid-free floor, portraits & meeting tools, campus scenes", () => {
  it("1. 3D 작업실·외부 경로 이동 시 확인 대화상자를 거쳐 이동하기/머무르기 및 Esc 취소를 보장한다", () => {
    const copy3d = describeStudioRouteDestination({ href: "/studio/3d-labs", label: "3D 실험실" }, "ko");
    expect(copy3d.title).toContain("3D 작업 공간");
    const copyDraw = describeStudioRouteDestination({ href: "/studio", label: "드로잉 책상" }, "ko");
    expect(copyDraw.title).toContain("선택한 작업실");

    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <StudioVirtualSpaceRouteConfirmDialog
        pending={{ href: "/studio/bg3d", label: "3D 배경 작업실" }}
        language="ko"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const dialog = screen.getByTestId("virtual-space-route-confirm-dialog");
    expect(dialog.textContent).toContain("3D 작업 공간으로 이동해 작업을 진행하시겠습니까?");
    fireEvent.click(screen.getByTestId("virtual-space-route-cancel-btn"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId("virtual-space-route-confirm-btn"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("2. StudioCameraPanStore.resetInteractionState 와 Shift+드래그 카메라 패닝을 검증한다", () => {
    const store = new StudioCameraPanStore();
    store.drag(45, -30);
    store.setLook(true, 1, 0);
    expect(store.isLooking()).toBe(true);
    expect(store.lookDirection()).toEqual({ x: 1, y: 0 });

    store.resetInteractionState();
    expect(store.isLooking()).toBe(false);
    expect(store.lookDirection()).toBeNull();
    expect(store.consumeDrag()).toBeNull();

    const target = document.createElement("canvas");
    const unbind = bindStudioCameraPan(target, store, () => true, window);
    target.dispatchEvent(new PointerEvent("pointerdown", { button: 0, shiftKey: true, clientX: 100, clientY: 100, pointerId: 1 }));
    expect(target.getAttribute("data-camera-panning")).toBe("true");
    target.dispatchEvent(new PointerEvent("pointermove", { clientX: 125, clientY: 112, pointerId: 1, buttons: 1 }));
    expect(store.consumeDrag()).toEqual({ x: 25, y: 12 });
    target.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
    expect(target.hasAttribute("data-camera-panning")).toBe(false);
    unbind();
  });

  it("3. 바닥 절차형 재질과 512px 청크 블릿에서 가로·세로 격자선 및 스무딩 이음새를 제거한다", () => {
    for (const floor of ["tile-cream", "concrete", "oak", "walnut", "herringbone"] as const) {
      const { ctx, rects } = createRecordingCanvasContext();
      paintOffice2dFloor(ctx, { id: "r", x: 0, y: 0, width: 320, height: 320, floor, seed: 42 });
      const harshHoriz = rects.filter((r) => r.w >= 280 && r.h === 1);
      const harshVert = rects.filter((r) => r.w === 1 && r.h >= 280);
      expect(harshHoriz, `${floor} 가로 격자선 0개`).toHaveLength(0);
      expect(harshVert, `${floor} 세로 격자선 0개`).toHaveLength(0);
    }

    const campusScene = office2dSceneFor(studioVirtualCampusManifest(false));
    const { ctx: renderCtx, smoothingFlags } = createRecordingCanvasContext();
    const { ctx: chunkCtx } = createRecordingCanvasContext();
    const host: Office2dRendererHost = {
      image: () => null,
      createSurface: () => ({ canvas: {} as unknown as Office2dDrawable, context: chunkCtx }),
    };
    const renderer = new Office2dRenderer(campusScene, host);
    const camera = new Office2dCamera(campusScene.width, campusScene.height, { x: 448, y: 540 });
    camera.setViewport({ width: 1280, height: 720 });
    renderer.render(renderCtx, {
      camera,
      pixelRatio: 1,
      time: 1,
      now: 1000,
      daylight: 1,
      reducedMotion: false,
      actors: [],
      selfId: "self",
      props: [],
      particles: { draw: vi.fn(), drawWeather: vi.fn() } as unknown as Parameters<Office2dRenderer["render"]>[1]["particles"],
      nearbyInteractionId: null,
      destination: null,
      locateTarget: null,
      ghost: false,
      language: "ko",
    });
    expect(smoothingFlags.length).toBeGreaterThan(0);
    expect(smoothingFlags[0]).toBe(false);
  });

  it("4. 크루 포트레이트 슬롯(5인), 다층 SVG 폴백, 방음 회의실 미팅 체크리스트·손들기·스포트라이트·결정 메모 고정을 검증한다", () => {
    expect(Object.keys(STUDIO_CREW_PORTRAIT_URLS)).toEqual([
      "mate-conti",
      "mate-lineart",
      "mate-coloring",
      "mate-lettering",
      "mate-pd",
    ]);

    const { container: portraitContainer } = render(
      <Office2dCrewPortrait
        memberId="mate-conti"
        look={OFFICE2D_STUDIO_CHARACTER_PRESETS[0]!.look}
        pose="idle-breathe"
        expression="smile"
        label="서연 작가"
      />,
    );
    expect(portraitContainer.querySelectorAll("img")).toHaveLength(0);
    expect(portraitContainer.querySelector("defs radialGradient")).not.toBeNull();

    render(<Office2dProWorkspaceHud />);
    const meetingCard = screen.getByTestId("office2d-pro-meeting-card");
    expect(meetingCard.textContent).toContain("방음 회의실 라이브");

    fireEvent.click(screen.getByTestId("office2d-meeting-sync-room-btn"));
    expect(screen.getByTestId("office2d-pro-workspace-hud").getAttribute("data-private-room-active")).toBe("true");
    expect(screen.getByTestId("office2d-pro-timer-toggle-btn").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("office2d-meeting-hand-raise-btn"));
    expect(screen.getByTestId("office2d-meeting-self-badge").textContent).toContain("손듦");

    fireEvent.click(screen.getByTestId("office2d-meeting-speaking-btn"));
    expect(screen.getByTestId("office2d-meeting-self-badge").textContent).toContain("발언 중");

    fireEvent.click(screen.getByTestId("office2d-meeting-agenda-ag-tone"));
    fireEvent.click(screen.getByTestId("office2d-meeting-spotlight-btn"));
    expect(screen.getByTestId("office2d-meeting-spotlight-live").textContent).toContain("공유 중");

    const input = within(meetingCard).getByLabelText("새 회의 안건 입력");
    fireEvent.change(input, { target: { value: "배경 조명 색감 통일" } });
    fireEvent.click(screen.getByTestId("office2d-meeting-add-agenda-btn"));
    expect(meetingCard.textContent).toContain("배경 조명 색감 통일");

    fireEvent.click(screen.getByTestId("office2d-meeting-pin-recap-btn"));
    expect(screen.getByTestId("office2d-meeting-pinned-list").textContent).toContain("완료");
  });

  it("5. 캠퍼스(skyport, creator-plaza, campus-commons) 물리 건축 장면과 NPC 보행·표정 순환을 검증한다", () => {
    const manifest = studioVirtualCampusManifest(false);
    const scene = office2dSceneFor(manifest);
    expect(scene.kind).toBe("campus");
    expect(scene.backgroundUrl).toBeNull();
    expect(scene.walls.length).toBeGreaterThan(10);
    expect(scene.objects.length).toBeGreaterThan(20);
    expect(scene.floors.some((f) => f.id === "skyport" && f.floor === "terrazzo")).toBe(true);
    expect(scene.floors.some((f) => f.id === "creator-plaza" && f.floor === "tile-cream")).toBe(true);
    expect(scene.floors.some((f) => f.id === "campus-commons-ground" && f.floor === "carpet-sage")).toBe(true);

    const npc = createOffice2dNpc({
      id: "npc-guide",
      skinKey: "guide",
      roomId: "skyport",
      point: { x: 400, y: 400 },
      facing: "down",
      behavior: "idle",
      speed: 52,
    }, 4);
    // 가까이 다가가면 인사 표정(wave 또는 wink)으로 반응한다.
    stepOffice2dNpc(npc, { x: 430, y: 420 }, 0.016, 1000);
    expect(["wave", "wink"]).toContain(npc.mood);

    // 쿨다운 이후 다른 시간 구간에서 다양한 ambient 표정으로 순환한다.
    const seenMoods = new Set<string>();
    for (let t = 12_000; t <= 42_000; t += 5_200) {
      stepOffice2dNpc(npc, { x: 900, y: 900 }, 0.016, t);
      seenMoods.add(npc.mood);
    }
    expect(seenMoods.size).toBeGreaterThanOrEqual(3);

    const { ctx } = createRecordingCanvasContext();
    paintOffice2dFallbackActor(ctx, 100, 100, 56, "#1f4435", "down", 1.2, { moving: true, mood: "wave" });
    paintOffice2dFallbackActor(ctx, 120, 100, 56, "#1f4435", "left", 0.4, { moving: false, mood: "wink" });
  });

  it("6. 카메라 스프링 추종 dt <= 0.05s 워프 방어와 드래그 관성 감쇠를 검증한다", () => {
    const cam = new Office2dCamera(3072, 1920, { x: 800, y: 600 });
    cam.setViewport({ width: 1280, height: 800 });
    // 비정상 큰 deltaSeconds(10초)가 들어와도 0.05s 상한으로 워프(순간이동)를 방지한다.
    cam.follow({ x: 1600, y: 1100 }, 10, { zoom: 1.5 });
    expect(cam.x).toBeGreaterThan(800);
    expect(cam.x).toBeLessThan(1100);
    expect(cam.zoom).toBeGreaterThan(1);
    expect(cam.zoom).toBeLessThan(1.3);

    // pan.direct=true(snapPosition) 시에도 snapZoom=false이면 줌이 별도로 부드럽게 보간된다.
    const camZoom = new Office2dCamera(3072, 1920, { x: 800, y: 600 });
    camZoom.setViewport({ width: 1280, height: 800 });
    camZoom.follow({ x: 920, y: 680 }, 0.016, { zoom: 1.4, snapPosition: true, snapZoom: false });
    expect(camZoom.x).toBe(920);
    expect(camZoom.zoom).toBeGreaterThan(1);
    expect(camZoom.zoom).toBeLessThan(1.4);

    // 드래그 후 관성 플링(fling)은 지수 감쇠로 부드럽게 미끄러지다 정지하며 recenter로 즉시 취소된다.
    const panStore = new StudioCameraPanStore();
    const panRuntime = new StudioCameraPanRuntime(panStore);
    const frameOpts = {
      deltaSeconds: 1 / 60,
      available: true,
      directed: false,
      snap: false,
      reducedMotion: false,
      moving: false,
      cssToWorld: 1,
      base: { x: 1500, y: 900 },
      center: { x: 1500, y: 900 },
      view: { width: 800, height: 500 },
      world: { width: 3072, height: 1920 },
    } as const;
    panStore.fling(480, -240);
    const glide1 = panRuntime.sample(frameOpts);
    const glide2 = panRuntime.sample(frameOpts);
    expect(glide1.direct).toBe(true);
    expect(glide1.x).toBeLessThan(0);
    expect(Math.abs(glide2.x)).toBeGreaterThan(Math.abs(glide1.x));
    const step1 = Math.abs(glide1.x);
    const step2 = Math.abs(glide2.x - glide1.x);
    expect(step2).toBeLessThan(step1);
  });

  it("7. NPC 가감속·반대쪽 팔 흔들기(Contralateral)·접지 그림자 호흡·정지 숨쉬기를 검증한다", () => {
    const actor = createOffice2dActor({
      id: "crew-walker",
      kind: "npc",
      character: "writer",
      accent: "#1f4435",
      name: "서연 작가",
      x: 200,
      y: 200,
      facing: "right",
      now: 0,
    });
    for (let i = 1; i <= 16; i += 1) {
      advanceOffice2dActor(actor, 200 + i * 2.4, 200, 1 / 60);
    }
    const gait = office2dActorGaitKinematics(actor, 0.5, false);
    // 반대쪽 팔 흔들기: 왼다리와 왼팔은 반대 부호, 왼팔과 오른팔도 반대 부호
    expect(gait.leftLegPhase * gait.leftArmSwingRad).toBeLessThanOrEqual(0);
    expect(gait.leftArmSwingRad * gait.rightArmSwingRad).toBeLessThan(0);
    // 보행 바운스는 부드러운 음수(-1.9px 이내)며, 기존 office2dActorBob(걷기 offsetY=0) 계약은 보존된다.
    expect(gait.bodyBounceY).toBeLessThan(0);
    expect(gait.bodyBounceY).toBeGreaterThanOrEqual(-2.5);
    expect(office2dActorBob(actor, 0.5, false).offsetY).toBe(0);

    // 180도 급반전 시 turnTransition 피벗 수평 쿠션이 적용된다.
    advanceOffice2dActor(actor, actor.x - 4, 200, 1 / 60);
    const turningGait = office2dActorGaitKinematics(actor, 0.52, false);
    expect(turningGait.turnPivotScaleX).toBeLessThan(1);

    // 정지 시 숨쉬기 및 그림자 타원 크기 호흡 보간 확인
    actor.moving = false;
    actor.gaitBlend = 0;
    actor.speed = 0;
    const idleA = office2dActorGaitKinematics(actor, 0.2, false);
    const idleB = office2dActorGaitKinematics(actor, 1.7, false);
    expect(idleA.idleBreathOffsetY).not.toBeCloseTo(idleB.idleBreathOffsetY, 3);
    expect(idleA.shadowBreathScale).not.toBeCloseTo(idleB.shadowBreathScale, 3);

    // 순찰 NPC 속도 가감속 램프 + 장애물 우회(manifest 전달 시) 검증
    const campusManifest = studioVirtualCampusManifest(false);
    const patrolNpc = createOffice2dNpc({
      id: "npc-patrol",
      skinKey: "guide",
      roomId: "skyport",
      point: { x: 400, y: 400 },
      facing: "right",
      behavior: "patrol",
      patrol: [{ x: 400, y: 400 }, { x: 560, y: 400 }],
      speed: 52,
    }, 9);
    patrolNpc.waitUntil = 0;
    patrolNpc.target = 1;
    stepOffice2dNpc(patrolNpc, { x: 900, y: 900 }, 0.016, 2000, campusManifest);
    expect(patrolNpc.vx).toBeGreaterThan(0);
    expect(patrolNpc.vx).toBeLessThan(52);
    expect(patrolNpc.waypoints.length).toBeGreaterThanOrEqual(1);

    // 아바타 SVG/Canvas 포즈 기구학 반대쪽 팔 스윙 검증
    const walkKin = resolveOffice2dPoseKinematics("walk-4dir", 2, false);
    expect(walkKin.leftArmSwingDeg * walkKin.rightArmSwingDeg).toBeLessThan(0);
    expect(walkKin.bobOffsetY).toBeLessThan(0);
    expect(walkKin.shadowScale).toBeLessThan(1);
  });

  it("8. 청크 메모리 해제, 스폰 NPC 시트 critical 프리로드, 실무 HUD 라이브 컨텍스트 동기화를 검증한다", () => {
    const plan = office2dActorAssetPlan("writer", ["artist", "pd"]);
    expect(plan.critical).toContain(office2dCharacterUrl("artist"));
    expect(plan.critical).toContain(office2dCharacterUrl("pd"));

    const canvas = studioVirtualCampusManifest(false);
    const scene = office2dSceneFor(canvas);
    const createdSurfaces: { width: number; height: number }[] = [];
    const { ctx } = createRecordingCanvasContext();
    const host: Office2dRendererHost = {
      createSurface: (w, h) => {
        const surfCanvas = { width: w, height: h };
        createdSurfaces.push(surfCanvas);
        return { canvas: surfCanvas as unknown as Office2dDrawable, context: createRecordingCanvasContext().ctx };
      },
      image: () => null,
    };
    const renderer = new Office2dRenderer(scene, host);
    const cam = new Office2dCamera(scene.width, scene.height, { x: 450, y: 540 });
    cam.setViewport({ width: 960, height: 640 });
    renderer.render(ctx, {
      camera: cam,
      pixelRatio: 1,
      time: 0.1,
      now: 100,
      actors: [],
      selfId: "self",
      props: [],
      nearbyInteractionId: null,
      destination: null,
      locateTarget: null,
      daylight: 1,
      reducedMotion: false,
      language: "ko",
      particles: new Office2dParticles(),
      ghost: false,
    });
    expect(createdSurfaces.length).toBeGreaterThan(0);
    renderer.dispose();
    expect(createdSurfaces.every((s) => s.width === 0 && s.height === 0)).toBe(true);

    render(
      <Office2dProWorkspaceHud
        liveContext={{
          roomId: "soundproof-booth",
          claimedSeatId: "seat-conti-01",
          peerCount: 3,
          activePeerNames: ["서연 작가", "도윤 작가", "하린 어시스턴트"],
          selfDisplayName: "민지 PD",
          selfInPrivateRoom: true,
        }}
      />,
    );
    expect(screen.getByTestId("office2d-pro-workspace-hud").getAttribute("data-private-room-active")).toBe("true");
    expect(screen.getByTestId("office2d-pro-live-sync").textContent).toContain("soundproof-booth");
    expect(screen.getByTestId("office2d-pro-workspace-hud").textContent).toContain("접속 동료 3명");
    expect(screen.getByTestId("office2d-pro-meeting-card").textContent).toContain("방음 회의실 동기화 중");
  });
});
