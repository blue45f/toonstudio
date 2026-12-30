import { prepareStudioBg3dSectionCapsForCapture } from "./studio-bg3d-section-capture";
import { snapshotStudioBg3dDepthProjection } from "./studio-bg3d-three-depth-projection";
import { withStudioBg3dOutputObjectScope, createStudioBg3dScopedTiledCapture } from "./studio-bg3d-output-scope-capture";
import { settleStudioBg3dSkpInteractions } from "./studio-bg3d-skp-interaction-runtime";
import { beginStudioBg3dBillboardCapture } from "./studio-bg3d-billboard";
import { assertStudioBg3dTiledSceneAdmission, StudioBg3dTiledSceneUnsupportedError } from "./studio-bg3d-tiled-scene-admission";
import { createStudioBg3dTiledCameraSession } from "./studio-bg3d-tiled-session";
import { assertStudioBg3dMaterialCapture } from "./studio-bg3d-material-capture-policy";
import { captureSoftwareManuscript } from "./studio-bg3d-manuscript-bands";
import { stageUsesSoftwareRenderer } from "./studio-bg3d-stage-display";
import { renderStudioBg3dManuscriptColor } from "./studio-bg3d-manuscript-ink";
import { beginStudioMToonRasterScope } from "../mesh-materials/studio-mtoon-raster-scope";
/** Three/WebGL implementation of the renderer-neutral Studio 3D capture contract. */

import * as THREE from "three";

import {
  STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
  STUDIO_BG3D_CAPTURE_NORMAL_PROFILE_V1,
  STUDIO_BG3D_CAPTURE_SIX_PASS_PROFILE_V1,
  assertStudioBg3dCaptureRequest,
} from "./studio-bg3d-capture-adapter";
import { captureStudioBg3dThreeNormals } from "./studio-bg3d-three-normal-capture";
import { hideStudioBg3dCaptureExcludedObjects, hideStudioBg3dDepthExcludedObjects } from "./studio-bg3d-capture-exclusion";
import { captureStudioBg3dThreeDepth } from "./studio-bg3d-lt-three-depth";
import { createStudioBg3dThreeSixPassSceneGuard } from "./studio-bg3d-three-six-pass-scene-current";
import { snapshotStudioBg3dCaptureCamera } from "./studio-bg3d-tile-camera";
import { createStudioBg3dStraightAlphaOutputPass } from "./studio-bg3d-straight-alpha-output-pass";
import { hasStudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { readStudioBg3dRenderEffects, assertStudioBg3dRenderEffectsUnsupported } from "./studio-bg3d-render-effects-registry";
import { assertStudioBg3dWebglEffectsSupported, createStudioBg3dWebglRenderEffects } from "./studio-bg3d-webgl-render-effects";
import { createStudioBg3dRenderEffectsDepth } from "./studio-bg3d-render-effects-depth";
import { assertStudioBg3dThreeSixPassScene, captureStudioBg3dThreeSixPassPlanes,
  linearizeStudioBg3dSixPassDepth } from "./studio-bg3d-three-six-pass-capture";

import type {
  StudioBg3dBandProgress,
  StudioBg3dCaptureAdapter,
  StudioBg3dCapturedRaster,
  StudioBg3dCaptureRequest,
} from "./studio-bg3d-capture-adapter";

export {
  registerStudioBg3dCaptureExcludedObject,
  registerStudioBg3dDepthExcludedObject,
} from "./studio-bg3d-capture-exclusion";
export {
  acquireStudioBg3dCaptureAdapterAfterViewTransition,
  captureStudioBg3dRaster,
  getStudioBg3dCaptureSourceSize,
} from "./studio-bg3d-capture-adapter";

export interface CreateStudioBg3dThreeWebglCaptureAdapterInput {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
}

function studioBg3dCaptureSamples(renderer: THREE.WebGLRenderer): number {
  const maxSamples = renderer.capabilities?.maxSamples;
  if (renderer.capabilities?.isWebGL2 !== true || !Number.isInteger(maxSamples) || maxSamples <= 0) return 0;
  try {
    return renderer.getContext?.()?.getContextAttributes?.()?.antialias === true ? Math.min(4, maxSamples) : 0;
  } catch {
    // 소실되었거나 확인할 수 없는 컨텍스트에는 추가 MSAA 버퍼를 할당하지 않는다.
    return 0;
  }
}

/**
 * Captures the same display-color result as the canvas without requiring
 * `preserveDrawingBuffer`. The first target holds Three's linear scene pass; OutputPass then
 * applies the renderer's active tone mapping and output color-space conversion into an RGBA8
 * target suitable for readback. Keeping these passes separate is important: WebGLRenderer skips
 * material tone mapping when a normal render target is active.
 *
 * Submission happens before the first await. The live R3F state is consequently restored while
 * the GPU fence is pending, just like the depth adapter, and the temporary targets stay alive
 * until the asynchronous readback settles.
 */
async function captureStudioBg3dThreeWebglColor(input: {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly request: StudioBg3dCaptureRequest;
  readonly applyEffects?: boolean;
}): Promise<{ readonly rgba: Uint8ClampedArray; readonly unprocessedRgba?: Uint8ClampedArray }> {
  const { renderer, scene, camera, request } = input;
  const settings = input.applyEffects === false ? null : readStudioBg3dRenderEffects(scene);
  const activeEffects = hasStudioBg3dRenderEffects(settings) ? settings : null;
  if (activeEffects) assertStudioBg3dWebglEffectsSupported(renderer, camera, activeEffects, request.width, request.height);
  const previousTarget = renderer.getRenderTarget();
  const previousActiveCubeFace = renderer.getActiveCubeFace();
  const previousActiveMipmapLevel = renderer.getActiveMipmapLevel();
  const previousClearColor = renderer.getClearColor(new THREE.Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const previousAutoClear = renderer.autoClear;
  const previousXrEnabled = renderer.xr.enabled;
  const previousViewport = renderer.getViewport(new THREE.Vector4());
  const previousScissor = renderer.getScissor(new THREE.Vector4());
  const previousScissorTest = renderer.getScissorTest();
  const capturedSceneBackground = scene.background;
  const capturedSceneBackgroundRotation = scene.backgroundRotation.clone();
  const suppressSceneBackground = request.background.alpha === 0;
  const supportsFloatTarget = renderer.extensions?.has("EXT_color_buffer_float") === true;
  const captureSamples = studioBg3dCaptureSamples(renderer);
  const sceneTarget = new THREE.WebGLRenderTarget(request.width, request.height, {
    depthBuffer: true,
    // 가림 판정에는 깊이가 필요하다. 후처리와 선화용 깊이는 별도로 그려 색상 타깃에서 복사할 필요가 없다.
    resolveDepthBuffer: false,
    stencilBuffer: false,
    format: THREE.RGBAFormat,
    type: supportsFloatTarget
      ? THREE.HalfFloatType : THREE.UnsignedByteType,
    // OutputPass는 1:1 전체 화면 패스이므로 NearestFilter로 인접 픽셀 번짐과 알파 테두리 번짐을 막는다.
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
    ...(captureSamples > 0 ? { samples: captureSamples } : {}),
  });
  // This is an intermediate working-color buffer. The straight-alpha output pass unpremultiplies
  // linear RGB before owning the one explicit tone-map/sRGB transfer.
  sceneTarget.texture.colorSpace = THREE.NoColorSpace;
  const outputTarget = new THREE.WebGLRenderTarget(request.width, request.height, {
    depthBuffer: false,
    stencilBuffer: false,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
  outputTarget.texture.colorSpace = THREE.NoColorSpace;
  const outputPass = createStudioBg3dStraightAlphaOutputPass();
  // 출력 패스는 깊이 없이 모든 픽셀의 직선 알파를 덮어쓴다. 효과용 중간 패스의 초기화 설정은 유지한다.
  const writeOutput = (input: THREE.WebGLRenderTarget) => {
    renderer.autoClear = false;
    try { outputPass.render(renderer, outputTarget, input, 0, false); }
    finally { renderer.autoClear = true; }
  };
  const packed = new Uint8Array(request.width * request.height * 4);
  const unprocessedPacked = activeEffects ? new Uint8Array(packed.length) : undefined;
  const effects = activeEffects ? createStudioBg3dWebglRenderEffects() : undefined;
  const effectDepth = activeEffects?.dof.enabled && activeEffects.dof.maxBlurPx > 0 ? createStudioBg3dRenderEffectsDepth() : undefined;

  try {
    let readback: Promise<THREE.TypedArray> | undefined;
    let unprocessedReadback: Promise<THREE.TypedArray> | undefined;
    let failed = false;
    let failure: unknown;
    try {
      try {
        renderer.xr.enabled = false;
        renderer.autoClear = true;
        // 투명 캡처(alpha=0)에서 흰색 등으로 비우면 경계 안티앨리어싱 픽셀이 배경색과 섞인 뒤
        // unpremultiply(rgb/a) 때 흰 테두리(halo)가 번진다. 투명일 때는 반드시 (0,0,0,0)으로 비운다.
        renderer.setClearColor(
          suppressSceneBackground ? 0x000000 : request.background.color,
          request.background.alpha,
        );
        renderer.setRenderTarget(sceneTarget);
        // Three의 기본 그리기가 색상과 깊이를 이미 비우면 MSAA 타깃을 두 번 초기화하지 않는다.
        if (!renderer.autoClearColor || !renderer.autoClearDepth) renderer.clear(true, true, true);
        // Pin the background reference and yaw sampled at transaction entry. R3F effects or input
        // drafts that commit around this call cannot make the raster disagree with its document.
        scene.background = suppressSceneBackground ? null : capturedSceneBackground;
        scene.backgroundRotation.copy(capturedSceneBackgroundRotation);
        renderStudioBg3dManuscriptColor(renderer, scene, camera, request);

        // Rendering to a normal WebGLRenderTarget deliberately bypasses Three's final canvas output
        // transform. The output pass first restores straight linear RGB, then recreates tone mapping
        // and output color space before RGBA8 readback so transparency and viewport color both agree.
        renderer.setClearColor(0x000000, 0);
        if (unprocessedPacked) {
          writeOutput(sceneTarget);
          unprocessedReadback = renderer.readRenderTargetPixelsAsync(outputTarget, 0, 0, request.width, request.height, unprocessedPacked);
        }
        const depthTexture = effectDepth?.render(renderer, scene, camera, request.width, request.height);
        const processed = effects && activeEffects ? effects.render(renderer, sceneTarget, camera, activeEffects, depthTexture ?? null, scene) : sceneTarget;
        writeOutput(processed);
        readback = renderer.readRenderTargetPixelsAsync(
          outputTarget,
          0,
          0,
          request.width,
          request.height,
          packed,
        );
      } finally {
        // `readRenderTargetPixelsAsync` has already submitted its copy/fence work. Never leave a
        // live R3F frame pointed at a temporary capture target while the Promise waits for the GPU.
        renderer.setRenderTarget(previousTarget, previousActiveCubeFace, previousActiveMipmapLevel);
        renderer.setClearColor(previousClearColor, previousClearAlpha);
        renderer.autoClear = previousAutoClear;
        renderer.xr.enabled = previousXrEnabled;
        renderer.setViewport(previousViewport);
        renderer.setScissor(previousScissor);
        renderer.setScissorTest(previousScissorTest);
        scene.background = capturedSceneBackground;
        scene.backgroundRotation.copy(capturedSceneBackgroundRotation);
      }
    } catch (error) {
      failed = true;
      failure = error;
    }
    const settled = await Promise.allSettled([...(unprocessedReadback ? [unprocessedReadback] : []), ...(readback ? [readback] : [])]);
    if (failed) throw failure;
    const rejected = settled.find((result) => result.status === "rejected");
    if (rejected?.status === "rejected") throw rejected.reason;
    // 이 호출에서 만든 버퍼만 한 행씩 뒤집는다. 상위 어댑터의 원고용 방어 복사는 그대로 유지한다.
    const stride = request.width * 4;
    const row = new Uint8Array(stride);
    const topDown = (bytes: Uint8Array) => {
      for (let top = 0, bottom = bytes.length - stride; top < bottom; top += stride, bottom -= stride) {
        row.set(bytes.subarray(top, top + stride));
        bytes.copyWithin(top, bottom, bottom + stride);
        bytes.set(row, bottom);
      }
      return new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    };
    return { rgba: topDown(packed), ...(unprocessedPacked ? { unprocessedRgba: topDown(unprocessedPacked) } : {}) };
  } finally {
    // OutputPass owns a module-shared fullscreen geometry, so dispose only its per-capture
    // material. Chain nested try/finally so a single dispose failure never leaks GPU render targets.
    try {
      try { effectDepth?.dispose(); } finally { try { effects?.dispose(); } finally { outputPass.material.dispose(); } }
    } finally {
      try {
        sceneTarget.dispose();
      } finally {
        outputTarget.dispose();
      }
    }
  }
}

export function createStudioBg3dThreeWebglCaptureAdapter(
  input: CreateStudioBg3dThreeWebglCaptureAdapterInput
): StudioBg3dCaptureAdapter {
  const { renderer, scene, camera } = input;
  const isWebglRenderer =
    (renderer as THREE.WebGLRenderer & { readonly isWebGLRenderer?: boolean } | null)
      ?.isWebGLRenderer === true;
  if (!isWebglRenderer || !scene?.isScene || !camera?.isCamera) {
    throw new TypeError("Three WebGL capture requires a renderer, scene, and camera.");
  }

  async function capture(request: StudioBg3dCaptureRequest, captureCamera = camera): Promise<StudioBg3dCapturedRaster> {
    assertStudioBg3dCaptureRequest(request);
    assertStudioBg3dMaterialCapture(scene, request);
    if (request.includeSixPass) {
      if (renderer.capabilities?.reversedDepthBuffer || renderer.capabilities?.logarithmicDepthBuffer) {
        throw new Error("6패스 LT는 역방향·로그 깊이 렌더러를 지원하지 않아요.");
      }
      const frozenCamera = snapshotStudioBg3dCaptureCamera(captureCamera);
      const withCaptureScene = <Value>(submitSync: () => Value): Value => {
        const restoreExcluded = hideStudioBg3dCaptureExcludedObjects(scene);
        const restoreDepthExcluded = hideStudioBg3dDepthExcludedObjects(scene);
        let restoreBillboards = () => {}, restoreCaps = () => {};
        try {
          restoreBillboards = beginStudioBg3dBillboardCapture(scene, frozenCamera);
          restoreCaps = prepareStudioBg3dSectionCapsForCapture(scene, frozenCamera);
          return submitSync();
        } finally {
          try { restoreCaps(); } finally {
            try { restoreBillboards(); } finally {
              try { restoreDepthExcluded(); } finally { restoreExcluded(); }
            }
          }
        }
      };
      const assertCurrent = withCaptureScene(() => {
        assertStudioBg3dThreeSixPassScene(scene);
        return createStudioBg3dThreeSixPassSceneGuard(scene, renderer);
      });
      const submit = async <Value>(submitSync: () => Promise<Value>): Promise<Value> => {
        // 각 패스가 동기 draw/copy를 제출한 뒤 즉시 helper·재질·렌더 상태를 복원한다.
        let pending: Promise<Value> | undefined;
        let failure: { readonly error: unknown } | undefined;
        try { withCaptureScene(() => { assertCurrent(); pending = submitSync(); }); }
        catch (error) { failure = { error }; }
        // 상태 복원 자체가 실패해도 이미 제출한 fence를 먼저 배수한다.
        const results = await Promise.allSettled(pending ? [pending] : []);
        if (failure) throw failure.error;
        const result = results[0];
        if (result?.status === "rejected") throw result.reason;
        if (result?.status !== "fulfilled") throw new Error("6패스 LT GPU 제출이 완료되지 않았어요.");
        withCaptureScene(assertCurrent);
        return result.value;
      };
      // 한 패스의 fence와 임시 target 정리가 끝나야 다음 패스를 할당한다.
      const color = await submit(() => captureStudioBg3dThreeWebglColor({ renderer, scene, camera: frozenCamera, request }));
      const depth = await submit(() => captureStudioBg3dThreeDepth({ renderer, scene, camera: frozenCamera,
        width: request.width, height: request.height, frozenCastCoverage: request.measureFrozenCast }));
      const normalRgba = request.includeNormals ? await submit(() => captureStudioBg3dThreeNormals({ renderer, scene,
        camera: frozenCamera, width: request.width, height: request.height, frozenCastCoverage: request.measureFrozenCast })) : undefined;
      const sixPass = await withCaptureScene(() => captureStudioBg3dThreeSixPassPlanes({ renderer, scene,
        camera: frozenCamera, request, submit,
        captureColor: (passRequest) => captureStudioBg3dThreeWebglColor({ renderer, scene,
          camera: frozenCamera, request: passRequest, applyEffects: false }).then((result) => result.rgba) }));
      return { width: request.width, height: request.height, ...color, depth,
        ...(normalRgba ? { normalRgba } : {}), ...sixPass, ...linearizeStudioBg3dSixPassDepth(depth, frozenCamera) };
    }
    const depthProjection = request.includeDepth && !renderer.capabilities?.reversedDepthBuffer && !renderer.capabilities?.logarithmicDepthBuffer
      ? snapshotStudioBg3dDepthProjection(captureCamera) : undefined;
    const restoreCaptureExcludedObjects = hideStudioBg3dCaptureExcludedObjects(scene);
    let restoreBillboards = () => {};
    let colorReadback: ReturnType<typeof captureStudioBg3dThreeWebglColor> | undefined;
    let depthReadback: Promise<Float32Array> | undefined;
    let normalReadback: Promise<Uint8ClampedArray> | undefined;
    let restoreCaps = () => {};
    let failure: { readonly error: unknown } | undefined;
    try {
      try {
        restoreBillboards = beginStudioBg3dBillboardCapture(scene, captureCamera);
        restoreCaps = prepareStudioBg3dSectionCapsForCapture(scene, captureCamera);
        colorReadback = captureStudioBg3dThreeWebglColor({ camera: captureCamera, renderer, request, scene });
        if (request.includeDepth) {
          depthReadback = captureStudioBg3dThreeDepth({
            renderer,
            scene,
            camera: captureCamera,
            width: request.width,
            height: request.height,
          });
        }
        if (request.includeNormals) {
          normalReadback = captureStudioBg3dThreeNormals({ renderer, scene, camera: captureCamera,
            width: request.width, height: request.height });
        }
      } finally {
        // All GPU passes submit their readback work before their first await and restore renderer
        // state themselves. Keep viewport-only objects hidden through both submissions, then restore
        // their exact original visibility while the GPU fence(s) are pending.
        try { restoreCaps(); } finally {
          try { restoreBillboards(); } finally { restoreCaptureExcludedObjects(); }
        }
      }
    } catch (error) {
      failure = { error };
    }
    // Drain every submitted copy before propagating failure; never abandon a GPU fence.
    const results = await Promise.allSettled([colorReadback, depthReadback, normalReadback]);
    if (failure) throw failure.error;
    const rejected = results.find((result) => result.status === "rejected");
    if (rejected?.status === "rejected") throw rejected.reason;
    const color = results[0].status === "fulfilled" ? results[0].value : undefined;
    const depth = results[1].status === "fulfilled" ? results[1].value : undefined;
    const normalRgba = results[2].status === "fulfilled" ? results[2].value : undefined;
    if (!color) throw new Error("Missing WebGL color capture.");
    return {
      width: request.width,
      height: request.height,
      ...color,
      ...(depth ? { depth } : {}),
      ...(depth && depthProjection ? { depthProjection } : {}),
      ...(normalRgba ? { normalRgba } : {}),
    };
  }

  async function singleFrame(request: StudioBg3dCaptureRequest) {
    settleStudioBg3dSkpInteractions(scene);
    return withStudioBg3dOutputObjectScope(scene, renderer, async () => {
      const scope = beginStudioMToonRasterScope(scene, "webgl", { registrationPolicy: "registered-only", prepareScene: () => hideStudioBg3dCaptureExcludedObjects(scene) });
      try { return await scope.submit({ fullHeight: request.height, height: request.height }, () => capture(request)); }
      finally { scope.dispose(); }
    });
  }
  function createTiledCapture() {
    settleStudioBg3dSkpInteractions(scene);
    assertStudioBg3dRenderEffectsUnsupported(scene, "타일 출력");
    if (renderer.capabilities?.reversedDepthBuffer) throw new Error("Reversed-depth tiled capture is not supported.");
    return createStudioBg3dScopedTiledCapture(scene, renderer, () => {
      assertStudioBg3dTiledSceneAdmission(scene, "webgl");
      return createStudioBg3dTiledCameraSession(camera, capture, THREE.WebGLCoordinateSystem,
        beginStudioMToonRasterScope(scene, "webgl", { assertSceneCurrent: () => assertStudioBg3dTiledSceneAdmission(scene, "webgl"), prepareScene: () => hideStudioBg3dCaptureExcludedObjects(scene) }));
    });
  }

  function drawManuscript(request: StudioBg3dCaptureRequest, checkpoint: () => void, report?: StudioBg3dBandProgress) {
    assertStudioBg3dCaptureRequest(request);
    // 사진 배경은 전체 뷰포트와 카메라 창으로 UV를 정한다. 원고 일부의 크기로 재계산하면 사진이 반복된다.
    if (request.background.alpha !== 0 && scene.background instanceof THREE.Texture && scene.background.mapping === THREE.UVMapping) {
      checkpoint();
      return singleFrame(request);
    }
    let inBands = false;
    let checkScene: (() => void) | undefined;
    const check = () => {
      checkpoint();
      if (!inBands) return;
      const restore = hideStudioBg3dCaptureExcludedObjects(scene);
      try {
        if (checkScene) checkScene();
        else checkScene = createStudioBg3dThreeSixPassSceneGuard(scene, renderer, "원고 분할");
      } finally { restore(); }
    };
    return captureSoftwareManuscript(request, check, () => {
      if (renderer.capabilities?.reversedDepthBuffer || hasStudioBg3dRenderEffects(readStudioBg3dRenderEffects(scene))) return null;
      try {
        const session = createTiledCapture();
        inBands = true;
        return session;
      } catch (error) {
        if (error instanceof StudioBg3dTiledSceneUnsupportedError) return null;
        throw error;
      }
    }, () => singleFrame(request), report);
  }

  return Object.freeze({
    backend: "three-webgl" as const,
    engineId: "three" as const,
    engineVersion: String(THREE.REVISION).toLowerCase(),
    implementationRevision: renderer.extensions?.has("EXT_color_buffer_float")
      ? "studio-three-webgl-capture-adapter-v12-hdr-manuscript-ink"
      : "studio-three-webgl-capture-adapter-v12-ldr-manuscript-ink",
    normalProfile: STUDIO_BG3D_CAPTURE_NORMAL_PROFILE_V1,
    ...(!renderer.capabilities?.reversedDepthBuffer && !renderer.capabilities?.logarithmicDepthBuffer
      ? { sixPassProfile: STUDIO_BG3D_CAPTURE_SIX_PASS_PROFILE_V1 } as const : {}),
    graphicsApi: "webgl2" as const,
    profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
    getSourceSize: () => ({
      width: renderer.domElement.width,
      height: renderer.domElement.height,
    }),
    capture: singleFrame,
    createTiledCapture,
    ...(stageUsesSoftwareRenderer(renderer) ? { captureSoftwareManuscript: drawManuscript } : {}),
  });
}
