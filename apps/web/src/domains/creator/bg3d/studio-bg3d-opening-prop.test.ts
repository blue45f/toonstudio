import { Euler, Object3D, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { captureStudioBg3dShot } from "../contracts/studio-bg3d-scene-document-shots";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { captureStudioBg3dOpeningCamera } from "./studio-bg3d-opening-camera";
import { stageOpeningView } from "./studio-bg3d-stage-import";
import { captureStudioBg3dOpeningProp } from "./studio-bg3d-opening-prop";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dTrackedViewportApi } from "./studio-bg3d-viewport-mutation";

type Host = Parameters<typeof captureStudioBg3dOpeningProp>[0];

function fixture(document: StudioBg3dSceneDocument = defaults) {
  const desk = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(asset => asset.fileName === "study-desk-desktop.glb");
  if (!desk) throw new Error("검수된 책상이 필요합니다.");
  const attachment = { source: "bundled", hash: desk.sha256, byteSize: desk.byteSize } as const;
  const preview = {
    name: desk.name, modelId: desk.id, size: [1.62, 0.85, 0.74], localInsertionPoint: [0.2, -0.1, 0.3],
    instanceScale: [1.2, 1.4, 1.1],
  } as const;
  const model = createBgCustomModelInstance(desk.id, 0, [1.8, 2.1, 1.65]);
  model.position = [2.1, 0.25, -1.7];
  model.rotation = [0.1, Math.PI / 4, -0.03];
  const root = new Object3D();
  const frame = { view: defaults.camera, viewportAspect: 948 / 722 };
  const applyView = vi.fn(() => true);
  const viewport = createStudioBg3dTrackedViewportApi({
    readView: () => frame.view, readFramingState: () => frame,
    applyView, zoomBy: () => true, applyPreset: () => true, focusOn: vi.fn(),
  });
  const host: Host = {
    operation: "insert", modalAssetSessionRef: { current: { epoch: 1 } },
    viewportApiRef: { current: viewport.api }, pendingInitialCameraRef: { current: null },
    physicsRuntimeSourceRef: { current: { revision: 0, document, customModels: [], primitives: [] } },
  };
  const capture = (h: Host = host) => captureStudioBg3dOpeningProp(h, desk.id);
  const opening = capture();
  const place = (h: Host = host) => opening?.(h, preview, model, root, attachment);
  return { host, model, desk, frame, viewport, capture, opening, place, preview, attachment, root, applyView };
}

describe("첫 배역과 첫 소품이 공유하는 빈 장면의 구도", () => {
  it.each(["첫 구도", "기본 구도 복귀", "복원 중", "구도 잠금", "렌즈 조작", "복원 대기"])(
    "%s 상태를 내려받기 전과 확정 직전에 모두 확인한다", mode => {
      const { host, viewport, frame } = fixture();
      const opening = captureStudioBg3dOpeningCamera(host);
      const navigation = { count: 1, activeShotId: null, restoring: false, mapOpen: false };
      const changed = {
        ...host, cameraNavigation: { state: navigation }, cameraFrameLocked: mode === "구도 잠금",
        pendingInitialCameraRef: { current: mode === "복원 대기" ? defaults.camera : null },
      };
      if (mode === "기본 구도 복귀") navigation.count = 2;
      if (mode === "복원 중") navigation.restoring = true;
      if (mode === "렌즈 조작") frame.view = { ...defaults.camera, zoom: 1 + 1e-12 };
      const ctx = { stageCamera: {
        viewportApiRef: host.viewportApiRef, pendingInitialCameraRef: host.pendingInitialCameraRef,
        isFresh: () => true, canFrameFirstActor: () => Boolean(opening?.(changed)),
      } };
      expect(Boolean(captureStudioBg3dOpeningCamera(changed))).toBe(mode === "첫 구도");
      const proposed = { position: [0, 1, 4], target: [0, 1, 0], fovDegrees: 32 } as const;
      const actor = [{ frameFirstActor: true, classification: "character" }] as const;
      expect(stageOpeningView(ctx, actor, proposed)).toBe(mode === "첫 구도" ? proposed : undefined);
      viewport.markInteraction();
      expect(stageOpeningView(ctx, actor, proposed)).toBeUndefined();
      expect(stageOpeningView(ctx, [{ classification: "prop" }], proposed)).toBe(proposed);
    });
});

describe("빈 장면에 직접 놓은 첫 검수 소품", () => {
  it.each([
    [948 / 722, null], [339 / 280, null], [948 / 722, 9 / 16], [375 / 812, 16 / 9],
  ] as const)("뷰포트 %f, 출력 %s에서 회전·크기·접지점을 반영한 여덟 꼭짓점을 담는다", (aspect, crop) => {
    const { desk, frame, model, preview, place, applyView } = fixture({
      ...defaults, output: { ...defaults.output, ...(crop !== null && { exportAspectRatio: crop }) },
    });
    // 미리보기 중 패널 크기가 달라지거나 궤도 계산으로 좌표 끝자리가 흔들려도 최종 화면을 쓴다.
    frame.viewportAspect = aspect;
    frame.view = { ...defaults.camera, position: [4 + 1e-12, 3, 6] };
    const view = place();
    if (!view) throw new Error("첫 배치의 구도가 계산되지 않았습니다.");
    expect(view.before).toBe(defaults.camera);
    expect(view.after.fovDegrees).toBe(desk.camera.fovDegrees);
    expect(applyView).not.toHaveBeenCalled();
    const size = { width: aspect * 1000, height: 1000 };
    const safe = resolveStudioBg3dCaptureFrame({ viewportWidth: size.width, viewportHeight: size.height, aspectRatio: crop });
    if (!safe) throw new Error("촬영 범위가 없습니다.");
    const camera = new PerspectiveCamera(50, aspect);
    expect(applyStudioBg3dViewToThreeCamera(camera, null, view.after, size)).toBe(true);
    const [width, height, depth] = preview.size;
    const rotation = new Euler(...model.rotation);
    const world = (offset: Vector3) => offset.add(new Vector3(...preview.localInsertionPoint))
      .multiplyScalar(1.5).applyEuler(rotation).add(new Vector3(...model.position));
    expect(world(new Vector3(0, height / 2, 0)).distanceTo(new Vector3(...view.after.target))).toBeLessThan(1e-9);
    let extent = 0;
    for (const x of [-width / 2, width / 2]) for (const y of [0, height]) for (const z of [-depth / 2, depth / 2]) {
      const point = world(new Vector3(x, y, z)).project(camera);
      expect(Math.abs(point.z)).toBeLessThan(1);
      extent = Math.max(extent, Math.abs(point.x) * safe.scaleX, Math.abs(point.y) * safe.scaleY);
    }
    expect(extent).toBeGreaterThan(0.72);
    expect(extent).toBeLessThan(0.93);
  });

  it("이미 편집한 원고나 장면 이력·잠금·연결 인물이 있으면 시작과 확정 모두 건너뛴다", () => {
    const { host, capture, place } = fixture();
    const changes: Partial<Host>[] = [
      { operation: "update" }, { initialDataUrl: "기존 원고" }, { cameraFrameLocked: true },
      { canUndo: true }, { canRedo: true }, { transparentInsert: true }, { sharedCharacterCaptureElementIds: ["lead"] },
      { cameraLensGestureBeforeViewRef: { current: defaults.camera } }, { dollyZoom: { isActive: () => true } },
      { pendingInitialCameraRef: { current: defaults.camera } },
      { cameraNavigation: { state: { count: 2, activeShotId: null, restoring: false, mapOpen: false } } },
    ];
    expect(place()).toBeTruthy();
    for (const change of changes) {
      expect(capture({ ...host, ...change })).toBeNull();
      expect(place({ ...host, ...change })).toBeNull();
    }
  });

  it("샷·배경·문서 카메라·기존 장소가 남은 경우 최초 배치로 보지 않는다", () => {
    const shot = captureStudioBg3dShot(defaults, { id: "saved", name: "저장한 구도" });
    if (!shot) throw new Error("촬영한 구도가 필요합니다.");
    expect(fixture(shot).opening).toBeNull();
    expect(fixture({ ...defaults, background: { ...defaults.background, skyPresetId: "mist" } }).opening).toBeNull();
    expect(fixture({ ...defaults, camera: { ...defaults.camera, zoom: 1 + 1e-12 } }).opening).toBeNull();
    const { host, capture, place } = fixture();
    host.physicsRuntimeSourceRef.current.customModels.push(createBgCustomModelInstance("room", 0));
    expect(capture()).toBeNull();
    expect(place()).toBeNull();
  });

  it("비동기 준비나 미리보기 도중 조정한 렌즈와 원래 뷰로 돌아온 조작을 지킨다", () => {
    const { frame, capture, place, viewport } = fixture();
    frame.view = { ...defaults.camera, fovDegrees: defaults.camera.fovDegrees + 1e-12 };
    expect(capture()).toBeNull();
    expect(place()).toBeNull();
    frame.view = defaults.camera;
    viewport.markInteraction();
    expect(place()).toBeNull();
    const changed = fixture();
    changed.host.modalAssetSessionRef.current = { epoch: 2 };
    expect(changed.place()).toBeNull();
  });

  it("다른 원본을 검수한 소품과 혼동하지 않고 잘못된 화면 크기에서도 구도를 유지한다", () => {
    const { host, model, frame, opening, preview, root, attachment, place } = fixture();
    expect(captureStudioBg3dOpeningProp(host, "local-library")).toBeNull();
    expect(opening?.(host, preview, model, root, { ...attachment, source: "upload" })).toBeNull();
    expect(opening?.(host, preview, model, root, { ...attachment, byteSize: attachment.byteSize + 1 })).toBeNull();
    expect(opening?.(host, preview, model, root, { ...attachment, hash: "different" })).toBeNull();
    expect(opening?.(host, preview, { ...model, modelId: "other" }, root, attachment)).toBeNull();
    frame.viewportAspect = 0;
    expect(place()).toBeNull();
  });
});
