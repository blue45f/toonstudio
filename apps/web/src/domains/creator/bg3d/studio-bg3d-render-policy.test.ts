import { describe, expect, it } from "vitest";

import {
  isStudioBg3dAnimationAdvancing,
  resolveStudioBg3dFrameLoop,
  stageCaptureDisplayHold,
  stageSoftwareFrameOwner,
  type StudioBg3dRenderActivity,
} from "./studio-bg3d-render-policy";

const STATIC_ACTIVITY: StudioBg3dRenderActivity = Object.freeze({
  modelAnimationPlaying: false,
  physicsPlaying: false,
  transforming: false,
  capturing: false,
  batchRendering: false,
});

const TIME_VARYING_FLAGS = [
  "modelAnimationPlaying", "physicsPlaying", "capturing", "batchRendering",
] as const;

describe("Studio BG3D render policy", () => {
  it("0배속이나 일시 정지한 모델만 있을 때 쉬고 다른 재생·물리·화면 촬영은 유지한다", () => {
    const held = Object.freeze({ playing: true, timeScale: 0 });
    const still = [undefined, held, { playing: true, timeScale: -0 }, { playing: false, timeScale: -1 }];
    const activity = { ...STATIC_ACTIVITY, modelAnimationPlaying: still.some(isStudioBg3dAnimationAdvancing) };
    expect(resolveStudioBg3dFrameLoop(activity)).toBe("demand");
    expect(resolveStudioBg3dFrameLoop({ ...activity, physicsPlaying: true })).toBe("always");
    expect(resolveStudioBg3dFrameLoop({ ...activity, capturing: true })).toBe("always");
    for (const timeScale of [-1, -0.1, 0.1, 1]) {
      const mixed = [...still, { playing: true, timeScale }];
      expect(resolveStudioBg3dFrameLoop({
        ...activity, modelAnimationPlaying: mixed.some(isStudioBg3dAnimationAdvancing),
      })).toBe("always");
    }
  });

  it("별도 화면을 그려야 하는 원고 적용만 요청 단위로 묶고 구도 촬영과 공유 인물 복사는 제외한다", () => {
    const insert = new AbortController();
    const scene = {
      isCapturing: true, isQuadView: false, engineRuntime: { plan: { backend: "webgl2" } },
      includeSharedCharactersInCapture: false, sharedCharacterCaptureElementIds: [],
      framingPreviews: {}, shotBatchProgress: null, shotBatchAbortRef: { current: null }, ltInsertAbortRef: { current: insert },
    };
    expect(stageSoftwareFrameOwner({ ...scene, isCapturing: false })).toBe("edit");
    expect(stageSoftwareFrameOwner(scene)).toBe(insert.signal);
    expect(stageSoftwareFrameOwner({ ...scene, isQuadView: true })).toBeUndefined();
    expect(stageSoftwareFrameOwner({ ...scene, ltInsertAbortRef: { current: null } })).toBeUndefined();
    expect(stageSoftwareFrameOwner({ ...scene, shotBatchProgress: {} })).toBeUndefined();
    expect(stageSoftwareFrameOwner({ ...scene, framingPreviews: { copyFrame: () => true } })).toBeUndefined();
    expect(stageSoftwareFrameOwner({ ...scene, framingPreviews: { activePhotoSignal: () => insert.signal } })).toBeUndefined();
    expect(stageSoftwareFrameOwner({ ...scene, includeSharedCharactersInCapture: true, sharedCharacterCaptureElementIds: ["actor"] })).toBeUndefined();
    insert.abort();
    expect(stageSoftwareFrameOwner(scene)).toBeUndefined();
  });

  it("별도 카메라로 구도 사진을 만드는 동안 정적인 편집 화면을 반복해서 그리지 않는다", () => {
    const capture = new AbortController();
    const scene = {
      isCapturing: true, isQuadView: false, engineRuntime: { plan: { backend: "webgl2" } },
      includeSharedCharactersInCapture: false, sharedCharacterCaptureElementIds: [],
      framingPreviews: { activePhotoSignal: () => capture.signal }, shotBatchProgress: null,
      shotBatchAbortRef: { current: null }, ltInsertAbortRef: { current: null },
    };
    expect(stageCaptureDisplayHold(scene)).toBe(capture.signal);
    const photo = { ...STATIC_ACTIVITY, capturing: true, framingPhoto: true };
    expect(resolveStudioBg3dFrameLoop(photo)).toBe("demand");
    for (const change of [{ modelAnimationPlaying: true }, { physicsPlaying: true }, { batchRendering: true }]) {
      expect(resolveStudioBg3dFrameLoop({ ...photo, ...change })).toBe("always");
    }
    for (const change of [
      { isCapturing: false }, { isQuadView: true }, { engineRuntime: { plan: { backend: "webgpu" } } },
      { framingPreviews: { ...scene.framingPreviews, copyFrame: () => undefined } },
      { shotBatchProgress: {} }, { ltInsertAbortRef: { current: new AbortController() } },
    ]) expect(stageCaptureDisplayHold({ ...scene, ...change })).toBeNull();
    capture.abort();
    expect(stageCaptureDisplayHold(scene)).toBeNull();
  });

  it("공유 인물 합성과 표시한 구도 ZIP 촬영의 소유자를 구분한다", () => {
    const shot = new AbortController(), insert = new AbortController();
    const batch = {
      isCapturing: true, isQuadView: false, engineRuntime: { plan: { backend: "webgl2" } },
      includeSharedCharactersInCapture: true, sharedCharacterCaptureElementIds: ["lead"],
      framingPreviews: {}, shotBatchProgress: { markedFraming: true },
      shotBatchAbortRef: { current: shot }, ltInsertAbortRef: { current: insert },
    };
    expect(stageCaptureDisplayHold(batch)).toBe(shot.signal);
    expect(stageCaptureDisplayHold({ ...batch, shotBatchProgress: null })).toBe(insert.signal);
    for (const change of [
      { isCapturing: false }, { isQuadView: true }, { engineRuntime: { plan: { backend: "webgpu" } } },
      { framingPreviews: { copyFrame: () => undefined } }, { shotBatchProgress: {} },
      { shotBatchAbortRef: { current: null } },
    ]) expect(stageCaptureDisplayHold({ ...batch, ...change })).toBeNull();
    for (const change of [{ includeSharedCharactersInCapture: false }, { sharedCharacterCaptureElementIds: [] }]) {
      expect(stageCaptureDisplayHold({ ...batch, ...change, shotBatchProgress: null })).toBeNull();
    }
    shot.abort();
    expect(stageCaptureDisplayHold(batch)).toBeNull();
    insert.abort();
    expect(stageCaptureDisplayHold({ ...batch, shotBatchProgress: null })).toBeNull();
  });

  it("직접 배치한 GLB만 있어도 표시 구도 ZIP을 촬영할 때는 연속 렌더링을 멈춘다", () => {
    const shot = new AbortController();
    const scene = {
      isCapturing: true, isQuadView: false, engineRuntime: { plan: { backend: "webgl2" } },
      includeSharedCharactersInCapture: false, sharedCharacterCaptureElementIds: [],
      framingPreviews: {}, shotBatchProgress: { markedFraming: true },
      shotBatchAbortRef: { current: shot }, ltInsertAbortRef: { current: null },
    };
    const hold = stageCaptureDisplayHold(scene);
    expect(hold).toBe(shot.signal);
    expect(resolveStudioBg3dFrameLoop({
      ...STATIC_ACTIVITY, capturing: true, batchRendering: true, offscreenFraming: hold !== null,
    })).toBe("demand");
    expect(stageCaptureDisplayHold({ ...scene, shotBatchProgress: {} })).toBeNull();
    expect(stageCaptureDisplayHold({ ...scene, shotBatchProgress: null, ltInsertAbortRef: { current: new AbortController() } })).toBeNull();
    shot.abort();
    expect(stageCaptureDisplayHold(scene)).toBeNull();
  });

  it("표시한 구도를 정지 장면에서 촬영할 때만 배치의 연속 렌더링을 쉰다", () => {
    const batch = { ...STATIC_ACTIVITY, capturing: true, batchRendering: true, offscreenFraming: true };
    expect(resolveStudioBg3dFrameLoop(batch)).toBe("demand");
    for (const change of [
      { capturing: false }, { batchRendering: false }, { offscreenFraming: false },
      { physicsPlaying: true }, { modelAnimationPlaying: true },
    ]) expect(resolveStudioBg3dFrameLoop({ ...batch, ...change })).toBe("always");
  });

  it("uses event-driven frames for a static scene and a stationary held gizmo", () => {
    expect(resolveStudioBg3dFrameLoop(STATIC_ACTIVITY)).toBe("demand");
    expect(resolveStudioBg3dFrameLoop({ ...STATIC_ACTIVITY, transforming: true })).toBe("demand");
  });

  it("정지한 원고를 별도 타깃에 출력할 때만 미리보기의 연속 그리기를 멈춘다", () => {
    const insertion = { ...STATIC_ACTIVITY, capturing: true, insertingSingleView: true };
    expect(resolveStudioBg3dFrameLoop(insertion)).toBe("demand");
    for (const flag of ["modelAnimationPlaying", "physicsPlaying", "batchRendering"] as const) {
      expect(resolveStudioBg3dFrameLoop({ ...insertion, [flag]: true })).toBe("always");
    }
    expect(resolveStudioBg3dFrameLoop({ ...insertion, insertingSingleView: false })).toBe("always");
  });

  it.each(TIME_VARYING_FLAGS)("keeps continuous frames for %s during and outside a gesture", (flag) => {
    expect(resolveStudioBg3dFrameLoop({ ...STATIC_ACTIVITY, [flag]: true })).toBe("always");
    expect(resolveStudioBg3dFrameLoop({
      ...STATIC_ACTIVITY, [flag]: true, transforming: true,
    })).toBe("always");
  });

  it.each(Array.from({ length: 32 }, (_, mask) => mask))(
    "does not let transform state suppress or fabricate an animation clock (flags %i)",
    (mask) => {
      const activity: StudioBg3dRenderActivity = Object.freeze({
        modelAnimationPlaying: Boolean(mask & 1), physicsPlaying: Boolean(mask & 2),
        capturing: Boolean(mask & 4), batchRendering: Boolean(mask & 8),
        transforming: Boolean(mask & 16),
      });
      expect(resolveStudioBg3dFrameLoop(activity)).toBe(mask & 15 ? "always" : "demand");
    },
  );
});
