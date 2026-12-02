// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SpaceLocationChip } from "../hud/SpaceLocationChip";
import { SpaceMobileDock } from "../hud/SpaceMobileDock";
import {
  applyStudioVirtualStageSearch,
  readStudioVirtualPreferredEngineMode,
  readStudioVirtualStageMode,
  resolveStudioVirtualStageKind,
} from "../office2d/studio-virtual-space-stage-mode";
import { StudioVirtualOfficeSpatialCanvasHud } from "../StudioVirtualOfficeSpatialCanvasHud";
import { StudioVirtualSpaceEntryLobby } from "../StudioVirtualSpaceEntryLobby";
import {
  advanceOffice2dFootstepTracker,
  assignUniqueTeamAvatarLooks,
  AVATAR_COMBINATION_COUNT,
  AVATAR_CUSTOMIZATION_CATALOG,
  avatarLookKey,
  buildOffice2dRenderQueue,
  computeSpatialAudioAndProximity,
  createDefaultOffice2dPhysicsWorld,
  createDefaultOffice2dProWorkspaceState,
  DEFAULT_OFFICE2D_FLOOR_ZONES,
  drawOffice2dAvatarSprite,
  INITIAL_OFFICE2D_FOOTSTEP_TRACKER,
  OFFICE2D_AVATAR_EXPRESSIONS,
  OFFICE2D_AVATAR_POSES,
  OFFICE2D_STUDIO_CHARACTER_PRESETS,
  OFFICE2D_WASM64_BODY_STRIDE,
  Office2dAvatarSvg,
  Office2dProWorkspaceHud,
  Office2dSpatialHashGrid,
  packOffice2dBodiesToSoa,
  playOffice2dFootstepFoley,
  raycastWallOcclusions,
  resolveOffice2dFloorMaterialAt,
  snapToDevicePixel,
  stepAvatarPoseExpressionState,
  stepOffice2dDeadlineTimer,
  stepOffice2dPhysicsWorld,
  unpackOffice2dBodiesFromSoa,
  type Office2dAudioContextLike,
  type Office2dAvatarPoseState,
} from "./index";

const PRO_DIR = dirname(fileURLToPath(import.meta.url));
const VS_DIR = join(PRO_DIR, "..");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("A. 가상 스튜디오 저품질 3D 전환 완전 제거 (순수 2D 단일화)", () => {
  it("로비·위치 칩·모바일 도크·공간 HUD 어디에서도 3D 전환 버튼이나 3D 모드를 노출하지 않는다", () => {
    const legacyThreeKind = "three" as unknown as Parameters<typeof StudioVirtualSpaceEntryLobby>[0]["stageKind"];
    const lobbyView = render(
      <MemoryRouter>
        <StudioVirtualSpaceEntryLobby
          stageKind={legacyThreeKind}
          avatarIndex={0}
          nickname="희준 작가"
          returning={false}
          projectName="웹툰 42화"
          onAvatarIndex={vi.fn()}
          onNickname={vi.fn()}
          onEnter={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("group", { name: /3D 아바타|3D 공간/iu })).toBeNull();
    expect(screen.queryByRole("button", { name: /3D 전환|3D 공간|3D 시점|3D 모드|3D 아이소메트릭/iu })).toBeNull();
    lobbyView.unmount();

    const chipView = render(
      <SpaceLocationChip
        spaceName="작업실"
        zone={{ roomId: null, labelKo: "작화 오픈 데스크", labelEn: "Drawing Desk", privateZone: false }}
        onExit={vi.fn()}
        onOpenSearch={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /3D/iu })).toBeNull();
    chipView.unmount();

    const dockView = render(
      <SpaceMobileDock
        popover={null}
        peopleBadge={{ nearby: 1, incoming: 0 }}
        peopleOpen={false}
        mapOpen={false}
        moreItems={[]}
        workLauncher={<button type="button">작업</button>}
        onPopover={vi.fn()}
        onEmote={vi.fn()}
        onTogglePeople={vi.fn()}
        onToggleMap={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("space-mobile-camera-cycle-btn")).toBeNull();
    expect(screen.queryByRole("button", { name: /3D/iu })).toBeNull();
    dockView.unmount();

    render(<StudioVirtualOfficeSpatialCanvasHud reducedMotion />);
    expect(screen.queryByTestId("spatial-view-mode-isometric-3d")).toBeNull();
    expect(screen.getByTestId("spatial-view-mode-2d-architectural").getAttribute("aria-pressed")).toBe("true");
  });

  it("URL ?stage=3d · 비권한 ?stage=legacy · 과거 3d 저장값 모두 office2d/2d로 강제 정규화한다", () => {
    expect(readStudioVirtualPreferredEngineMode("?stage=3d")).toBe("2d");
    expect(readStudioVirtualStageMode("?stage=3d")).toBe("2d");
    expect(readStudioVirtualStageMode("?stage=legacy")).toBe("2d");
    expect(applyStudioVirtualStageSearch("?place=hq&stage=3d", "2d")).toBe("?place=hq");
    expect(resolveStudioVirtualStageKind({ engineMode: "2d", authoringMode: false, search: "?stage=3d" })).toBe("office2d");
    expect(resolveStudioVirtualStageKind({ engineMode: "2d", authoringMode: false, search: "?stage=legacy" })).toBe("office2d");
    expect(resolveStudioVirtualStageKind({ engineMode: "2d", authoringMode: false, search: "" })).toBe("office2d");
  });

  it("페이지·스테이지 라우터·로비·위치 칩 소스에 3D 스테이지 마운트 분기가 남아 있지 않다", () => {
    const pageSrc = readFileSync(join(VS_DIR, "StudioVirtualSpacePage.tsx"), "utf8");
    const surfaceSrc = readFileSync(join(VS_DIR, "StudioVirtualSpaceStageSurface.tsx"), "utf8");
    const lobbySrc = readFileSync(join(VS_DIR, "StudioVirtualSpaceEntryLobby.tsx"), "utf8");
    expect(pageSrc).not.toContain("VirtualThreeThemeProvider");
    expect(pageSrc).not.toContain("onToggleEngineMode");
    expect(surfaceSrc).not.toContain("StudioVirtualSpaceThreeStage");
    expect(surfaceSrc).not.toContain("./three/");
    expect(lobbySrc).not.toContain("VirtualThreeAvatarPicker");
  });
});

describe("B. WASM64 SoA 호환 2D 강체 슬라이딩 · 소품 밀기 · 공간 해시 · 벽체 음향 차폐 · 발소리 폴리", () => {
  it("아바타가 벽 AABB 모서리에 대각선으로 부딪쳐도 걸리지 않고 부드럽게 슬라이딩하며 비유한 dt는 fail-closed 한다", () => {
    const base = createDefaultOffice2dPhysicsWorld();
    // 메인 작화 책상 아일랜드(140..224, 92..126) 바로 아래에서 우상향 대각선 이동
    let world = { ...base, avatar: { ...base.avatar, x: 180, y: 142 } };
    const startX = world.avatar.x;
    let sawWallHit = false;
    for (let i = 0; i < 16; i += 1) {
      const res = stepOffice2dPhysicsWorld(world, { inputX: 1, inputY: -1, dtSec: 0.02 });
      world = res.state;
      if (res.collidedWallIds.includes("wall-atelier-desk-island")) sawWallHit = true;
    }
    expect(sawWallHit).toBe(true);
    // 벽 안쪽으로 파고들지 않으면서 X축 접선 방향으로 부드럽게 미끄러진다.
    expect(world.avatar.y).toBeGreaterThanOrEqual(126 + world.avatar.radius - 0.5);
    expect(world.avatar.x).toBeGreaterThan(startX + 18);

    // NaN / Infinity / 음수 dt fail-closed
    for (const badDt of [Number.NaN, Number.POSITIVE_INFINITY, -0.016, 0]) {
      const bad = stepOffice2dPhysicsWorld(world, { inputX: Number.NaN, inputY: Number.POSITIVE_INFINITY, dtSec: badDt });
      expect(bad.avatarMovedDistancePx).toBe(0);
      expect(Number.isFinite(bad.state.avatar.x)).toBe(true);
      expect(Number.isFinite(bad.state.avatar.y)).toBe(true);
    }
  });

  it("4종 밀기 소품에 충격량을 전달하고 벽 바운스·속도 감쇠 및 WASM64 SoA Float32Array 왕복을 보존한다", () => {
    const base = createDefaultOffice2dPhysicsWorld();
    expect(base.props.map((p) => p.kind)).toEqual([
      "swivel-chair",
      "mobile-whiteboard",
      "deadline-trophy",
      "lounge-cushion",
    ]);
    const chair = base.props[0]!;
    let world = { ...base, avatar: { ...base.avatar, x: chair.x - 24, y: chair.y } };
    let pushed = false;
    let lastBuffer: Float32Array = packOffice2dBodiesToSoa(world.avatar, world.props);
    for (let i = 0; i < 10; i += 1) {
      const res = stepOffice2dPhysicsWorld(world, { inputX: 1, inputY: 0, dtSec: 0.025 });
      world = res.state;
      lastBuffer = res.soaBuffer;
      if (res.pushedPropIds.includes("prop-swivel-chair")) pushed = true;
    }
    expect(pushed).toBe(true);
    const movedChair = world.props.find((p) => p.id === "prop-swivel-chair")!;
    expect(movedChair.x).toBeGreaterThan(chair.x + 8);
    expect(lastBuffer.length).toBe((1 + world.props.length) * OFFICE2D_WASM64_BODY_STRIDE);

    const unpacked = unpackOffice2dBodiesFromSoa(lastBuffer, world.avatar, world.props, world.privateRooms);
    expect(unpacked.avatar.x).toBeCloseTo(world.avatar.x, 3);
    expect(unpacked.props[0]?.x).toBeCloseTo(movedChair.x, 3);

    // 입력 정지 후 소품 속도가 감쇠된다.
    const speedAfterPush = Math.hypot(movedChair.vx, movedChair.vy);
    for (let i = 0; i < 30; i += 1) {
      world = stepOffice2dPhysicsWorld(world, { inputX: 0, inputY: 0, dtSec: 0.03 }).state;
    }
    const dampedChair = world.props.find((p) => p.id === "prop-swivel-chair")!;
    expect(Math.hypot(dampedChair.vx, dampedChair.vy)).toBeLessThan(speedAfterPush);
  });

  it("프라이빗 방음 회의실 안팎은 gain=0으로 완전 격리하고, 벽체 레이캐스트 차폐 시 lowpassCutoffHz와 gain을 감쇠한다", () => {
    const world = createDefaultOffice2dPhysicsWorld();
    const grid = new Office2dSpatialHashGrid<{ readonly id: string; readonly x: number; readonly y: number }>(120);
    grid.insert({ id: "near", x: 180, y: 100 });
    grid.insert({ id: "far", x: 700, y: 340 });
    expect(grid.queryRadius(170, 100, 90).map((p) => p.id)).toContain("near");
    expect(grid.queryRadius(170, 100, 90).map((p) => p.id)).not.toContain("far");

    // 1. 프라이빗 회의실(468..696, 24..176) 외부(440, 100) ↔ 내부(520, 100): gain === 0 완전 방음
    const isolated = computeSpatialAudioAndProximity({
      listener: { id: "self", x: 440, y: 100 },
      peers: [
        { id: "inside-pd", x: 520, y: 100 },
        { id: "open-peer", x: 350, y: 100 },
      ],
      walls: world.walls,
      privateRooms: world.privateRooms,
    });
    const pdAudio = isolated.peers.find((p) => p.peerId === "inside-pd")!;
    expect(pdAudio.isolatedByPrivateRoom).toBe(true);
    expect(pdAudio.gain).toBe(0);
    expect(pdAudio.audible).toBe(false);

    // 2. 같은 방음 회의실 내부(500, 100) ↔ (540, 100): 선명하게 들림
    const sameRoom = computeSpatialAudioAndProximity({
      listener: { id: "self", x: 500, y: 100 },
      peers: [{ id: "inside-pd", x: 540, y: 100 }],
      walls: world.walls,
      privateRooms: world.privateRooms,
    });
    expect(sameRoom.peers[0]?.isolatedByPrivateRoom).toBe(false);
    expect(sameRoom.peers[0]?.gain).toBeGreaterThan(0.9);
    expect(sameRoom.peers[0]?.lowpassCutoffHz).toBe(20_000);

    // 3. 벽체 1겹(채색 부스 파티션 x=300..312, y=42..128) 차폐 레이캐스트 검증
    const directHits = raycastWallOcclusions(250, 80, 290, 80, world.walls);
    const occludedHits = raycastWallOcclusions(250, 80, 350, 80, world.walls);
    expect(directHits).toHaveLength(0);
    expect(occludedHits.map((w) => w.id)).toContain("wall-color-partition");

    const audioClear = computeSpatialAudioAndProximity({
      listener: { id: "self", x: 250, y: 80 },
      peers: [{ id: "clear-mate", x: 250, y: 180 }],
      walls: world.walls,
      privateRooms: world.privateRooms,
    }).peers[0]!;
    const audioBlocked = computeSpatialAudioAndProximity({
      listener: { id: "self", x: 250, y: 80 },
      peers: [{ id: "blocked-mate", x: 350, y: 80 }],
      walls: world.walls,
      privateRooms: world.privateRooms,
    }).peers[0]!;
    expect(audioClear.lowpassCutoffHz).toBe(20_000);
    expect(audioBlocked.wallOcclusionCount).toBe(1);
    expect(audioBlocked.lowpassCutoffHz).toBe(1_400);
    expect(audioBlocked.gain).toBeLessThan(audioClear.gain);
  });

  it("4종 바닥 재질별 보폭 교대 발소리 이벤트를 발행하고 Web Audio 합성이 mute·reducedMotion을 존중한다", () => {
    expect(resolveOffice2dFloorMaterialAt(100, 100, DEFAULT_OFFICE2D_FLOOR_ZONES)).toBe("wood-atelier");
    expect(resolveOffice2dFloorMaterialAt(540, 90, DEFAULT_OFFICE2D_FLOOR_ZONES)).toBe("quiet-carpet");
    expect(resolveOffice2dFloorMaterialAt(360, 240, DEFAULT_OFFICE2D_FLOOR_ZONES)).toBe("studio-tile");
    expect(resolveOffice2dFloorMaterialAt(580, 280, DEFAULT_OFFICE2D_FLOOR_ZONES)).toBe("terrace-grass");

    const step1 = advanceOffice2dFootstepTracker(INITIAL_OFFICE2D_FOOTSTEP_TRACKER, {
      movedDistancePx: 72,
      x: 120,
      y: 160,
      speedRatio: 1.0,
      material: "wood-atelier",
      strideThresholdPx: 34,
    });
    expect(step1.events).toHaveLength(2);
    expect(step1.events[0]?.foot).toBe("left");
    expect(step1.events[1]?.foot).toBe("right");
    expect(step1.events[0]?.emitVfx).toBe(true);

    // 모킹 Web Audio 컨텍스트로 정상 재생 vs mute vs reduced-motion 검증
    const startSpy = vi.fn();
    const stopSpy = vi.fn();
    const mockCtx: Office2dAudioContextLike = {
      currentTime: 0.5,
      state: "running",
      destination: {} as AudioNode,
      createOscillator: () => ({
        type: "sine",
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: startSpy,
        stop: stopSpy,
      } as unknown as OscillatorNode),
      createBiquadFilter: () => ({
        type: "lowpass",
        frequency: { setValueAtTime: vi.fn() },
        Q: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
      } as unknown as BiquadFilterNode),
      createGain: () => ({
        gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
      } as unknown as GainNode),
    };

    const played = playOffice2dFootstepFoley(step1.events[0]!, { audioContext: mockCtx });
    expect(played.played).toBe(true);
    expect(startSpy).toHaveBeenCalledOnce();
    expect(stopSpy).toHaveBeenCalledOnce();

    const mutedRes = playOffice2dFootstepFoley(step1.events[0]!, { audioContext: mockCtx, muted: true });
    expect(mutedRes.played).toBe(false);
    expect(mutedRes.reason).toBe("muted");

    const reducedStep = advanceOffice2dFootstepTracker(INITIAL_OFFICE2D_FOOTSTEP_TRACKER, {
      movedDistancePx: 40,
      x: 360,
      y: 240,
      speedRatio: 1.0,
      material: "studio-tile",
      prefersReducedMotion: true,
    });
    expect(reducedStep.events[0]?.emitVfx).toBe(false);
    // P2-6: prefers-reduced-motion은 시각 VFX만 억제하고 오디오 재생은 유지한다.
    const reducedAudio = playOffice2dFootstepFoley(reducedStep.events[0]!, {
      audioContext: mockCtx,
      prefersReducedMotion: true,
    });
    expect(reducedAudio.played).toBe(true);
    expect(reducedAudio.vfxSuppressed).toBe(true);
    expect(startSpy).toHaveBeenCalledTimes(2);
  });
});

describe("C. 10,080+ 조합 아바타 · 8포즈/8표정 · Y-소팅 & 정수 픽셀 스냅 렌더러", () => {
  it("6×14×12×10 = 10,080 조합을 제공하고 팀원 120명에게 중복 0건으로 결정론적 배정한다", () => {
    expect(AVATAR_CUSTOMIZATION_CATALOG.skinTones).toHaveLength(6);
    expect(AVATAR_CUSTOMIZATION_CATALOG.hairstyles).toHaveLength(14);
    expect(AVATAR_CUSTOMIZATION_CATALOG.outfits).toHaveLength(12);
    expect(AVATAR_CUSTOMIZATION_CATALOG.accessories).toHaveLength(10);
    expect(AVATAR_COMBINATION_COUNT).toBe(10_080);

    const ids = Array.from({ length: 120 }, (_, i) => `member-${i + 1}`);
    const teamA = assignUniqueTeamAvatarLooks(ids, "studio-seed-2026");
    const teamB = assignUniqueTeamAvatarLooks(ids, "studio-seed-2026");
    expect(teamA).toEqual(teamB);
    const uniqueKeys = new Set(Object.values(teamA).map(avatarLookKey));
    expect(uniqueKeys.size).toBe(120);
  });

  it("14종 포즈(요가·체조·댄스·하이파이브 포함)·12종 표정·14종 캐릭터 프리셋·Y-소팅·2D 캔버스 렌더러가 정확히 동작한다", () => {
    expect(OFFICE2D_AVATAR_POSES).toHaveLength(14);
    expect(OFFICE2D_AVATAR_EXPRESSIONS).toHaveLength(12);
    expect(OFFICE2D_STUDIO_CHARACTER_PRESETS.length).toBeGreaterThanOrEqual(12);
    expect(OFFICE2D_AVATAR_POSES.find((p) => p.id === "walk-4dir")?.frameCount).toBe(8);
    expect(OFFICE2D_AVATAR_POSES.map((p) => p.id)).toEqual(
      expect.arrayContaining([
        "yoga-tree",
        "yoga-warrior",
        "gymnastics-jump",
        "gymnastics-handstand",
        "dance-groove",
        "high-five-wave",
      ]),
    );
    expect(OFFICE2D_AVATAR_EXPRESSIONS.map((e) => e.id)).toEqual(
      expect.arrayContaining([
        "sparkle-joy",
        "wink-playful",
        "meditate-calm",
        "cheer-fire",
      ]),
    );

    let poseState: Office2dAvatarPoseState = { pose: "idle-breathe", expression: "smile", facing: "down", frameIndex: 0, elapsedMs: 0 };
    poseState = stepAvatarPoseExpressionState(poseState, { dtMs: 240, moving: true, facing: "right" });
    expect(poseState.pose).toBe("walk-4dir");
    expect(poseState.frameIndex).toBeGreaterThan(0);

    const reducedPose = stepAvatarPoseExpressionState(poseState, { dtMs: 240, dndActive: true, prefersReducedMotion: true });
    expect(reducedPose.pose).toBe("focus-dnd-headphones");
    expect(reducedPose.frameIndex).toBe(0);

    expect(snapToDevicePixel(10.33, 2)).toBe(10.5);
    expect(snapToDevicePixel(10.33, 1)).toBe(10);
    const queue = buildOffice2dRenderQueue(
      [
        { id: "front-avatar", kind: "avatar", x: 100.4, y: 200.6, footY: 214.6 },
        { id: "back-desk", kind: "desk", x: 100.2, y: 120.3, footY: 140.3 },
        { id: "mid-prop", kind: "prop", x: 100.7, y: 170.2, footY: 184.2 },
      ],
      2,
    );
    expect(queue.map((q) => q.id)).toEqual(["back-desk", "mid-prop", "front-avatar"]);
    expect(queue[0]?.snappedX).toBe(100);
    expect(queue[2]?.snappedY).toBe(200.5);

    const fills: string[] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      ellipse: vi.fn(),
      arc: vi.fn(),
      roundRect: vi.fn(),
      fillRect: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      set fillStyle(val: string) { fills.push(val); },
      get fillStyle() { return fills.at(-1) ?? ""; },
      strokeStyle: "",
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    const looks = assignUniqueTeamAvatarLooks(["self"]);
    drawOffice2dAvatarSprite(ctx, { x: 120.4, y: 98.7, dpr: 2, look: looks.self!, poseState });
    expect(fills.length).toBeGreaterThan(4);
    expect(fills.every((c) => c.startsWith("oklch("))).toBe(true);

    // 6종 요가·체조·댄스·하이파이브 포즈 + 4종 신규 표정 + up/down 착석 SVG 방향 검증
    const svgView = render(
      <Office2dAvatarSvg
        look={OFFICE2D_STUDIO_CHARACTER_PRESETS[0]!.look}
        pose="gymnastics-handstand"
        expression="meditate-calm"
        facing="up"
        reducedMotion={true}
        label="물구나무 뒷모습 아바타"
      />,
    );
    const svg = svgView.getByRole("img", { name: "물구나무 뒷모습 아바타" });
    expect(svg.getAttribute("data-avatar-pose")).toBe("gymnastics-handstand");
    expect(svg.getAttribute("data-avatar-expression")).toBe("meditate-calm");
    expect(svg.getAttribute("data-avatar-facing")).toBe("up");
    drawOffice2dAvatarSprite(ctx, {
      x: 160,
      y: 140,
      dpr: 2,
      look: OFFICE2D_STUDIO_CHARACTER_PRESETS[13]!.look,
      poseState: { pose: "yoga-tree", expression: "sparkle-joy", facing: "down", frameIndex: 1, elapsedMs: 100 },
      reducedMotion: false,
    });
  });
});

describe("D. 2D 실무 협업 워크스페이스 HUD · 접근성(로빙 포커스·reducedMotion) · 정적 위생", () => {
  it("데스크 근접 자동 업무 카드 · 방음 회의실 · 집중(DND) · 마감 타이머 · 간편 리스트 로빙 포커스 · 아바타 꾸미기를 검증한다", () => {
    const onWorkAction = vi.fn();
    const onOpenStudioRoute = vi.fn();
    let reducedListener: (() => void) | null = null;
    let reducedMatches = false;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        get matches() { return reducedMatches; },
        addEventListener: (_: string, cb: () => void) => { reducedListener = cb; },
        removeEventListener: vi.fn(),
      })),
    });

    render(<Office2dProWorkspaceHud onWorkAction={onWorkAction} onOpenStudioRoute={onOpenStudioRoute} />);
    const root = screen.getByTestId("office2d-pro-workspace-hud");
    expect(root.getAttribute("data-reduced-motion")).toBe("false");

    // 1. 동료 책상 원클릭 이동 → 근접 업무 카드 표시 및 3종 실무 액션 연결
    fireEvent.click(screen.getByTestId("office2d-pro-teleport-mate-lineart"));
    const card = screen.getByTestId("office2d-pro-nearby-desk-card");
    expect(card.textContent).toContain("도윤 작가");
    expect(card.textContent).toContain("42화");
    expect(card.textContent).toContain("선화");
    expect(card.textContent).toContain("68%");

    fireEvent.click(screen.getByTestId("office2d-pro-desk-action-open-cut-pin-review"));
    fireEvent.click(screen.getByTestId("office2d-pro-desk-action-open-version-compare"));
    fireEvent.click(screen.getByTestId("office2d-pro-desk-action-start-spatial-huddle"));
    expect(onWorkAction).toHaveBeenCalledTimes(3);

    // 2. 방음 회의실 토글 & 집중(DND) 토글(허들 비활성화)
    fireEvent.click(screen.getByTestId("office2d-pro-private-room-btn"));
    expect(root.getAttribute("data-private-room-active")).toBe("true");
    fireEvent.click(screen.getByTestId("office2d-pro-dnd-btn"));
    expect(screen.getByTestId("office2d-pro-dnd-btn").getAttribute("aria-pressed")).toBe("true");

    // 3. WAI-ARIA 로빙 포커스 키보드(ArrowRight)로 간편 리스트 모드 전환
    const mapTab = screen.getByTestId("office2d-pro-view-tab-2d-map");
    const listTab = screen.getByTestId("office2d-pro-view-tab-compact-list");
    expect(mapTab.getAttribute("tabindex")).toBe("0");
    expect(listTab.getAttribute("tabindex")).toBe("-1");
    mapTab.focus();
    fireEvent.keyDown(mapTab, { key: "ArrowRight" });
    expect(root.getAttribute("data-view-mode")).toBe("compact-list");
    expect(document.activeElement).toBe(listTab);
    expect(screen.getByTestId("office2d-pro-compact-list")).toBeTruthy();

    // 4. 아바타 꾸미기(프리셋 14종 · 헤어·의상·포즈·표정), 인터랙티브 소품(요가·체조·3D 컷 리뷰 연동) 및 마감 타이머 틱 검증
    fireEvent.click(mapTab);
    expect(root.getAttribute("data-view-mode")).toBe("2d-map");
    const customizer = screen.getByTestId("office2d-pro-avatar-customizer");
    fireEvent.click(within(customizer).getByTestId("office2d-pro-preset-wellness-coach"));
    expect(screen.getByTestId("office2d-pro-self-avatar").textContent).toContain("요가 나무 자세");
    fireEvent.change(within(customizer).getByTestId("office2d-pro-select-hair"), { target: { value: "wolf-cut" } });
    fireEvent.click(within(customizer).getByTestId("office2d-pro-pose-cheer-finish"));
    fireEvent.click(within(customizer).getByTestId("office2d-pro-expression-idea-lightbulb"));
    expect(customizer.textContent).toContain("마감 환호");
    expect(customizer.textContent).toContain("아이디어");

    fireEvent.click(screen.getByTestId("office2d-pro-prop-trigger-yoga-mat"));
    expect(screen.getByTestId("office2d-pro-self-avatar").textContent).toContain("요가 나무 자세");
    fireEvent.click(screen.getByTestId("office2d-pro-prop-trigger-yoga-mat"));
    expect(screen.getByTestId("office2d-pro-self-avatar").textContent).toContain("요가 전사 포즈");
    fireEvent.click(screen.getByTestId("office2d-pro-prop-trigger-gymnastics-pad"));
    expect(screen.getByTestId("office2d-pro-self-avatar").textContent).toContain("체조 점프");
    fireEvent.click(screen.getByTestId("office2d-pro-prop-trigger-gymnastics-pad"));
    expect(screen.getByTestId("office2d-pro-self-avatar").textContent).toContain("물구나무 균형");
    fireEvent.click(screen.getByTestId("office2d-pro-prop-route-pd-review-board"));
    fireEvent.click(screen.getByTestId("office2d-pro-prop-route-tablet-desk"));
    expect(onOpenStudioRoute).toHaveBeenCalledWith("/studio/bg3d", expect.any(String));
    expect(onOpenStudioRoute).toHaveBeenCalledWith("/studio", expect.any(String));

    const runningTimerState = {
      ...createDefaultOffice2dProWorkspaceState(),
      deadlineTimer: { ...createDefaultOffice2dProWorkspaceState().deadlineTimer, running: true, remainingSec: 120 },
    };
    expect(stepOffice2dDeadlineTimer(runningTimerState, 15).deadlineTimer.remainingSec).toBe(105);

    // 5. prefers-reduced-motion 실시간 구독 반영
    act(() => {
      reducedMatches = true;
      reducedListener?.();
    });
    expect(root.getAttribute("data-reduced-motion")).toBe("true");
  });

  it("office2d-studio-pro 전 파일이 줄 수(<=680)·무색상리터럴·무안티슬롭·강제색상포커스 위생을 준수한다", () => {
    const files = readdirSync(PRO_DIR).filter((f) => (f.endsWith(".ts") || f.endsWith(".tsx")) && !f.endsWith(".test.tsx"));
    expect(files.length).toBeGreaterThanOrEqual(6);
    let sawForcedColorsFocus = false;
    for (const file of files) {
      const content = readFileSync(join(PRO_DIR, file), "utf8");
      const lines = content.split("\n").length;
      expect(lines, `${file} 줄 수 초과`).toBeLessThanOrEqual(680);
      expect(content, `${file} Sparkles 금지`).not.toMatch(/\bSparkles\b|✨/u);
      expect(content, `${file} transition-all 금지`).not.toContain("transition-all");
      expect(content, `${file} bg-clip-text 금지`).not.toContain("bg-clip-text");
      expect(content, `${file} localStorage/sessionStorage 금지`).not.toMatch(/\b(?:localStorage|sessionStorage)\b/u);
      expect(content, `${file} raw hex/rgb/hsl 금지`).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/u);
      if (content.includes("focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2")) {
        sawForcedColorsFocus = true;
      }
    }
    expect(sawForcedColorsFocus).toBe(true);
  });
});
