import { afterEach, describe, expect, it, vi } from "vitest";
import { PerspectiveCamera } from "three";
import { captureStudioBg3dOutputPreview } from "./studio-bg3d-output-preview-capture";
import { patchStudioBg3dLtStyle } from "./studio-bg3d-lt-style-edit";
import { studioBg3dAssistantLineSettings, studioBg3dAssistantOutputSettings } from "./studio-bg3d-scene-assistant";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { renderStudioBg3dLtLayers } from "./studio-bg3d-lt-render";
import { renderStudioBg3dLtLayersInWorker } from "./studio-bg3d-lt-render-worker-client";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { acquireStudioBg3dCaptureEnvironmentReceipt, publishStudioBg3dCaptureEnvironment } from "./studio-bg3d-capture-environment-receipt";
import { STUDIO_BG3D_CAPTURE_NORMAL_PROFILE_V1, STUDIO_BG3D_CAPTURE_SIX_PASS_PROFILE_V1 } from "./studio-bg3d-capture-adapter";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT } from "../contracts/studio-bg3d-six-pass-settings";
import { studioBg3dOutputPreviewSize } from "./studio-bg3d-output-preview";
import {
  acquireStudioBg3dSharedCharacterCaptureAuthorityLease,
  verifyStudioBg3dSharedCharacterCaptureAuthorityLease,
  type StudioBg3dSharedCharacterCaptureAuthorityInput,
} from "./studio-bg3d-shared-character-capture-authority";
import type { StudioBg3dCaptureAdapter, StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dOutputPreviewCapturePorts } from "./studio-bg3d-output-preview-capture";
import type { StudioBg3dStylePlates, renderStudioBg3dStylePlates } from "./studio-bg3d-output-style-plates";
import type { StudioBg3dLtRenderResult } from "./studio-bg3d-lt-render";

const renderStyles = vi.hoisted(() => vi.fn<typeof renderStudioBg3dStylePlates>());
const plates: StudioBg3dStylePlates = { color: [], line: [], tone: [], reference: [] };
vi.mock("./studio-bg3d-output-style-plates", async importOriginal => ({
  ...await importOriginal<typeof import("./studio-bg3d-output-style-plates")>(), renderStudioBg3dStylePlates: renderStyles,
}));
vi.mock("./studio-bg3d-lt-render-worker-client", () => ({ renderStudioBg3dLtLayersInWorker: vi.fn() }));
afterEach(() => { renderStyles.mockReset(); vi.mocked(renderStudioBg3dLtLayersInWorker).mockReset(); vi.useRealTimers(); });

function deferred<Value>() {
  let resolve: (value: Value) => void = () => { throw new Error("완료 콜백이 아직 준비되지 않았어요."); };
  const promise = new Promise<Value>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture(options: { readonly normals?: boolean; readonly environment?: boolean; readonly sixPass?: boolean; readonly recoveryCeiling?: boolean; readonly aspectRatio?: number } = {}) {
  const f = createShotThumbnailFixture(), originalAdapter = f.ports.readCapture().adapter;
  if (!originalAdapter) throw new Error("회귀 캡처 adapter가 없어요.");
  const base = f.original.document;
  f.ports.replaceScene({ document: { ...base, output: { ...base.output, exportAspectRatio: options.aspectRatio ?? 9 / 16,
    line: { ...base.output.line, enabled: true, textureLineEnabled: true, textureLineStrength: 0.5 },
    tone: { ...base.output.tone, mode: "cel", type: "color", opacity: 0.8 },
    ...(options.sixPass ? { sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT } : {}),
  } } });
  const before = f.ports.readScene(), scene = {}, renderer = {};
  const sourceSize = { width: 1600, height: 900 };
  const capture = vi.fn<StudioBg3dCaptureAdapter["capture"]>(async request => {
    const value = await originalAdapter.capture(request), pixels = request.width * request.height;
    const depth = new Float32Array(pixels).fill(0.5);
    const normal = new Uint8Array(pixels * 4);
    for (let index = 0; index < normal.length; index += 4) normal.set([128, 128, 255, 255], index);
    return { ...value, depth, depthProjection: { kind: "perspective", nearMeters: 0.1, farMeters: 100 },
      ...(request.includeNormals ? { normalRgba: normal } : {}),
      ...(request.includeSixPass ? { flatColorRgba: new Uint8Array(normal), shadowRgba: new Uint8Array(normal.length),
        linearDepth: depth.slice(), linearDepthNearMeters: 0.1, linearDepthFarMeters: 100 } : {}),
    };
  });
  let adapter: StudioBg3dCaptureAdapter = { ...originalAdapter, capture, getSourceSize: () => sourceSize,
    ...(options.normals === false ? {} : { normalProfile: STUDIO_BG3D_CAPTURE_NORMAL_PROFILE_V1 }),
    sixPassProfile: STUDIO_BG3D_CAPTURE_SIX_PASS_PROFILE_V1,
  };
  if (options.environment !== false) registerStudioBg3dCaptureEnvironmentAdapter(adapter,
    value => acquireStudioBg3dCaptureEnvironmentReceipt(scene, renderer, value));
  const publish = (fingerprint = createStudioBg3dCaptureDocumentEnvironmentFingerprint(before.document, options.recoveryCeiling ? "mobile" : "desktop")) =>
    publishStudioBg3dCaptureEnvironment(scene, renderer, { fingerprint, ready: Promise.resolve(true), isApplied: () => true });
  const owner = publish();
  const originalViewport = f.ports.readViewport();
  if (!originalViewport) throw new Error("회귀 뷰포트가 없어요.");
  const viewport = { ...originalViewport, readView: () => {
    const { lensShift: _previous, ...view } = originalViewport.readView(), window = f.readCamera().view;
    return window?.enabled && window.fullWidth > 0 && window.fullHeight > 0
      ? { ...view, lensShift: [window.offsetX / window.fullWidth, window.offsetY / window.fullHeight] as const } : view;
  } };
  let ready = true;
  let destinationAspectRatio: number | null | undefined;
  const ports: StudioBg3dOutputPreviewCapturePorts = { ...f.ports, recoveryCeiling: options.recoveryCeiling,
    isSceneReady: () => ready, readViewport: () => viewport,
    readDestinationAspectRatio: () => destinationAspectRatio, isBundledActor: () => false,
    readCapture: () => ({ adapter, camera: f.readCamera() }),
  };
  vi.mocked(renderStudioBg3dLtLayersInWorker).mockImplementation(async (image, settings) => renderStudioBg3dLtLayers(image, settings));
  return { f, ports, before, capture, sourceSize, publish, owner,
    setReady: (value: boolean) => { ready = value; },
    setDestinationAspect: (value: number | null | undefined) => { destinationAspectRatio = value; },
    setAdapter: (next: StudioBg3dCaptureAdapter) => { adapter = next; }, readAdapter: () => adapter,
    request: (signal = new AbortController().signal) => captureStudioBg3dOutputPreview({ ports, signal }),
  };
}

describe("현재 구도 출력 미리보기의 캡처·권한·복원", () => {
  it.each([false, true])("작화 비교 %s에서 촬영·크롭 복원 중 좌표 오차를 허용하고 누적된 이동은 감지한다", async styleRequest => {
    const f = fixture(), camera = f.f.readCamera(), viewport = f.ports.readViewport();
    if (!viewport) throw new Error("미리보기 뷰포트 누락");
    const projection = camera.projectionMatrix.clone(), read = viewport.readView.bind(viewport);
    let drift = 0;
    vi.spyOn(viewport, "readView").mockImplementation(() => {
      const view = read();
      return { ...view, target: [view.target[0], view.target[1] + drift, view.target[2]] as const };
    });
    f.f.setBeforeCapture(() => {
      camera.position.x += 4e-10;
      drift = 4e-10;
    });
    renderStyles.mockResolvedValue(plates);
    const result = await captureStudioBg3dOutputPreview({ ports: f.ports, signal: new AbortController().signal, styleRequest });
    expect(camera.projectionMatrix.equals(projection)).toBe(true);
    expect(result.isCurrent()).toBe(true);
    drift += 4e-10;
    expect(result.isCurrent()).toBe(true);
    drift += 4e-10;
    expect(result.isCurrent()).toBe(false);
    expect(f.capture).toHaveBeenCalledOnce();
    expect(f.f.release).toHaveBeenCalledOnce();
  });

  it.each(["위치", "화각", "배율", "렌즈 이동", "클리핑", "기울기", "출력 창 너비", "투영 행렬"] as const)(
    "완성한 네 작화는 %s 변경 직후 재사용할 수 없다", async change => {
      const f = fixture(), camera = f.f.readCamera(), viewport = f.ports.readViewport();
      if (!viewport) throw new Error("미리보기 뷰포트 누락");
      renderStyles.mockResolvedValue(plates);
      const result = await captureStudioBg3dOutputPreview({ ports: f.ports, signal: new AbortController().signal, styleRequest: true });
      expect(result.isCurrent()).toBe(true);
      const view = viewport.readView(), shift = view.lensShift, window = camera.view;
      if (!shift || !window?.enabled) throw new Error("렌즈 이동이 있는 촬영 창 누락");
      if (change === "위치") camera.position.z += 2e-9;
      else if (change === "출력 창 너비") {
        camera.setViewOffset(window.fullWidth, window.fullHeight, window.offsetX, window.offsetY, window.width + 1e-9, window.height);
        expect(viewport.readView()).toEqual(view);
      } else if (change === "투영 행렬") camera.projectionMatrix.elements[0] += 1e-12;
      else vi.spyOn(viewport, "readView").mockReturnValue({
        ...view,
        ...(change === "화각" && { fovDegrees: view.fovDegrees + 1e-12 }),
        ...(change === "배율" && { zoom: (view.zoom ?? 1) + 1e-12 }),
        ...(change === "클리핑" && { nearClip: (view.nearClip ?? 0.1) + 1e-12 }),
        ...(change === "기울기" && { up: [1e-12, 1, 0] as const }),
        ...(change === "렌즈 이동" && { lensShift: [shift[0] + 1e-12, shift[1]] as const }),
      });
      expect(result.isCurrent()).toBe(false);
    },
  );

  it("한 번의 실제 캡처에서 8개 패스를 판정하고 정본 revision·카메라를 그대로 둔다", async () => {
    const f = fixture(), projection = f.f.readCamera().projectionMatrix.clone();
    const result = await f.request();
    expect(f.capture).toHaveBeenCalledOnce(); expect(result.width).toBe(144); expect(result.height).toBe(256);
    expect(result.passes.size).toBe(8); expect(result.isCurrent()).toBe(true);
    expect(result.stylePlates).toBeUndefined(); expect(renderStyles).not.toHaveBeenCalled();
    expect(result.passes.get("beauty")?.layers?.[0]?.data.slice(0, 4)).toEqual(new Uint8ClampedArray([0, 170, 0, 255]));
    expect(vi.mocked(renderStudioBg3dLtLayersInWorker).mock.calls[0]?.[0].rgba.slice(0, 4)).toEqual(new Uint8ClampedArray([120, 0, 0, 255]));
    expect(result.passes.get("tone")).toEqual({ layers: null, reason: "disabled" });
    expect(result.passes.get("normal")?.layers?.[0]?.data).toBeInstanceOf(Uint8ClampedArray);
    expect(f.f.ports.readScene()).toBe(f.before);
    expect(f.f.readCamera().projectionMatrix.equals(projection)).toBe(true);
    expect(f.f.presentation.at(-1)).toEqual({ capturing: false, lineArtPreview: true, background: null });
    expect(f.f.release).toHaveBeenCalledOnce();
    const renderedPoint = f.f.captures[0];
    expect(renderedPoint?.point.x).toBeCloseTo((renderedPoint?.uncropped.x ?? 0) * (16 / 9) / (9 / 16), 8);
  });

  it("세로 구도를 한 번만 촬영하고 편집 화면과 GPU를 돌려준 뒤 원본으로 네 작화를 합성한다", async () => {
    const f = fixture({ sixPass: true }), signal = new AbortController().signal;
    const projection = f.f.readCamera().projectionMatrix.clone(), released = deferred<void>();
    const ports: StudioBg3dOutputPreviewCapturePorts = { ...f.ports, acquireGpuLease: () => {
      const lease = f.ports.acquireGpuLease();
      return lease && { ...lease, released: released.promise };
    } };
    renderStyles.mockImplementation(async (image, settings, receivedSignal) => {
      expect(f.f.isLeased()).toBe(false);
      expect(f.f.readCamera().projectionMatrix.equals(projection)).toBe(true);
      expect(f.f.presentation.at(-1)).toEqual({ capturing: false, lineArtPreview: true, background: null });
      expect(image.rgba.slice(0, 4)).toEqual(new Uint8ClampedArray([120, 0, 0, 255]));
      expect(image).toMatchObject({ width: 144, height: 256, normalRgba: expect.any(Uint8ClampedArray),
        flatColorRgba: expect.any(Uint8ClampedArray), linearDepth: expect.any(Float32Array) });
      expect(settings).toEqual({ line: f.before.document.output.line, tone: f.before.document.output.tone, sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT });
      expect(receivedSignal).toBe(signal);
      return plates;
    });
    const pending = captureStudioBg3dOutputPreview({ ports, signal, styleRequest: true });
    await vi.waitFor(() => expect(f.f.release).toHaveBeenCalledOnce());
    expect(renderStyles).not.toHaveBeenCalled();
    released.resolve();
    const result = await pending;
    expect(f.capture).toHaveBeenCalledOnce(); expect(renderStyles).toHaveBeenCalledOnce();
    expect(renderStudioBg3dLtLayersInWorker).not.toHaveBeenCalled();
    expect(result.stylePlates).toBe(plates); expect(result.passes.size).toBe(0);
    expect(f.f.ports.readScene()).toBe(f.before); expect(result.isCurrent()).toBe(true);
    f.f.changeAuthority(); expect(result.isCurrent()).toBe(false);
  });

  it.each([
    { destination: undefined, width: 144, height: 256 },
    { destination: null, width: 256, height: 144 },
    { destination: 1, width: 256, height: 256 },
  ])("복사 대상 비율이 $destination 일 때 작화에만 적용하고 원본 구도를 보존한다", async ({ destination, width, height }) => {
    const f = fixture(), projection = f.f.readCamera().projectionMatrix.clone();
    f.setDestinationAspect(destination);
    renderStyles.mockResolvedValue(plates);
    const result = await captureStudioBg3dOutputPreview({ ports: f.ports, signal: new AbortController().signal, styleRequest: true });
    expect(result).toMatchObject({ width, height });
    const captured = f.f.captures[0];
    if (!captured) throw new Error("촬영 결과가 없어요.");
    expect(captured.point.x).toBeCloseTo(captured.uncropped.x * (16 / 9) / (width / height), 8);
    expect(f.f.readCamera().projectionMatrix.equals(projection)).toBe(true);
    expect(f.ports.readScene()).toBe(f.before);
    expect(f.before.document.output.exportAspectRatio).toBe(9 / 16);
    expect(result.isCurrent()).toBe(true);
    f.setDestinationAspect(destination === undefined ? null : undefined);
    expect(result.isCurrent()).toBe(false);
  });

  it.each(["펜 굵기", "카메라", "배치", "건너뛴 이력", "모델 목록", "뷰포트"] as const)(
    "완성한 구도에서는 네 작화를 번갈아 골라도 재촬영하지 않고 %s 변경은 무효화한다", async change => {
      const f = fixture();
      let scene = f.before;
      renderStyles.mockResolvedValue(plates);
      const result = await captureStudioBg3dOutputPreview({
        ports: { ...f.ports, readScene: () => scene }, signal: new AbortController().signal, styleRequest: true,
      });
      const select = (style: keyof StudioBg3dStylePlates) => {
        scene = { ...scene, revision: scene.revision + 1, document: patchStudioBg3dLtStyle(scene.document, {
          line: studioBg3dAssistantLineSettings(style), tone: studioBg3dAssistantOutputSettings(style).tone,
        }) };
      };
      for (const style of ["line", "tone", "color", "reference"] as const) {
        select(style);
        expect(result.isCurrent()).toBe(true);
      }
      expect(f.capture).toHaveBeenCalledOnce();
      expect(renderStyles).toHaveBeenCalledOnce();
      select("tone");
      if (change === "펜 굵기") scene = { ...scene, document: patchStudioBg3dLtStyle(scene.document, { line: { widthPx: 4 } }) };
      if (change === "카메라") scene = { ...scene, document: {
        ...scene.document, camera: { ...scene.document.camera, fovDegrees: 74 },
      } };
      if (change === "배치") scene = { ...scene, primitives: [...scene.primitives] };
      if (change === "건너뛴 이력") select("line");
      if (change === "모델 목록") scene = { ...scene, customModels: [...scene.customModels] };
      if (change === "뷰포트") f.sourceSize.width -= 1;
      expect(result.isCurrent()).toBe(false);
    },
  );

  it("촬영 도중 복사 비율이 바뀌면 크롭과 편집 화면을 돌려주고 작화를 폐기한다", async () => {
    const f = fixture(), projection = f.f.readCamera().projectionMatrix.clone();
    f.setDestinationAspect(1);
    f.f.setBeforeCapture(() => f.setDestinationAspect(null));
    await expect(captureStudioBg3dOutputPreview({ ports: f.ports, signal: new AbortController().signal, styleRequest: true }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(f.f.readCamera().projectionMatrix.equals(projection)).toBe(true);
    expect(f.f.presentation.at(-1)).toEqual({ capturing: false, lineArtPreview: true, background: null });
    expect(f.f.release).toHaveBeenCalledOnce();
    expect(renderStyles).not.toHaveBeenCalled();
  });

  it.each([
    { styleRequest: true, bundled: true, includeActors: true, sixPass: false, expected: true },
    { styleRequest: true, bundled: false, includeActors: true, sixPass: false, expected: undefined },
    { styleRequest: true, bundled: true, includeActors: false, sixPass: false, expected: undefined },
    { styleRequest: true, bundled: true, includeActors: true, sixPass: true, expected: undefined },
    { styleRequest: false, bundled: true, includeActors: true, sixPass: false, expected: undefined },
  ])("작화 $styleRequest, 번들 $bundled, 배우 포함 $includeActors, 6패스 $sixPass 조건에서 원고용 외곽선을 구분한다", async ({
    styleRequest, bundled, includeActors, sixPass, expected,
  }) => {
    const f = fixture({ sixPass });
    f.setDestinationAspect(1);
    const hash = `sha256:${"a".repeat(64)}` as const;
    const authority: StudioBg3dSharedCharacterCaptureAuthorityInput = {
      revision: 1, includeCharactersInCapture: includeActors, readinessPhase: "ready",
      expectedCharacters: [{ elementId: "hero", runtimeKey: `hero:${hash}`, modelRuntimeKey: `hero:${hash}`, placementHash: hash, sourceHash: hash }],
      capturableElementIds: ["hero"], previewOnlyElementIds: [], pendingElementIds: [], unavailableElementIds: [],
    };
    const ports: StudioBg3dOutputPreviewCapturePorts = { ...f.ports, isBundledActor: id => bundled && id === "hero",
      acquireCharacterAuthority: () => acquireStudioBg3dSharedCharacterCaptureAuthorityLease(authority),
      verifyCharacterAuthority: (lease, checkpoint) => verifyStudioBg3dSharedCharacterCaptureAuthorityLease(lease, authority, checkpoint),
    };
    renderStyles.mockResolvedValue(plates);
    const result = await captureStudioBg3dOutputPreview({ ports, signal: new AbortController().signal, styleRequest });
    expect(f.capture.mock.calls[0]?.[0].manuscriptCastInk).toBe(expected);
    expect(f.capture.mock.calls[0]?.[0].includeNormals).toBe(styleRequest && !sixPass ? undefined : true);
    expect(result.width).toBe(styleRequest ? 256 : 144);
  });

  it.each(["cancel", "camera", "authority", "environment", "resize", "session", "destination"] as const)("GPU 반환 후 작화 합성 도중 %s 변경 시 늦은 결과를 버린다", async change => {
    const f = fixture(), controller = new AbortController();
    renderStyles.mockImplementation(async () => {
      if (change === "cancel") controller.abort();
      if (change === "camera") f.f.readCamera().position.x += 2;
      if (change === "authority") f.f.changeAuthority();
      if (change === "environment") f.publish();
      if (change === "resize") f.sourceSize.width += 1;
      if (change === "session") f.f.setCurrent(false);
      if (change === "destination") f.setDestinationAspect(null);
      return plates;
    });
    await expect(captureStudioBg3dOutputPreview({ ports: f.ports, signal: controller.signal, styleRequest: true }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(f.capture).toHaveBeenCalledOnce(); expect(f.f.release).toHaveBeenCalledOnce();
    expect(renderStyles).toHaveBeenCalledOnce();
  });

  it("6패스 원본은 Worker로 전달하고 설정 없는 일반 캡처에는 만들지 않는다", async () => {
    const f = fixture({ sixPass: true }); await f.request();
    const call = vi.mocked(renderStudioBg3dLtLayersInWorker).mock.calls[0];
    expect(call?.[0]).toEqual(expect.objectContaining({ flatColorRgba: expect.any(Uint8ClampedArray), shadowRgba: expect.any(Uint8ClampedArray),
      linearDepth: expect.any(Float32Array), linearDepthNearMeters: 0.1, linearDepthFarMeters: 100 }));
    expect(call?.[0]).not.toHaveProperty("unprocessedRgba");
    expect(call?.[1].sixPassLt).toEqual(DEFAULT_STUDIO_BG3D_SIX_PASS_LT);
    expect(f.capture.mock.calls[0]?.[0].includeSixPass).toBe(true);
  });

  it("실제 데스크톱 신호여도 저품질 세션의 mobile 환경 fingerprint와 일치시킨다", async () => {
    const f = fixture({ recoveryCeiling: true });
    expect(f.ports.deviceSignals.cssWidth).toBe(1600);
    const result = await f.request(); expect(result.isCurrent()).toBe(true); expect(f.capture).toHaveBeenCalledOnce();
    const wrong = fixture({ recoveryCeiling: true });
    wrong.publish(createStudioBg3dCaptureDocumentEnvironmentFingerprint(wrong.before.document, "desktop"));
    await expect(wrong.request()).rejects.toMatchObject({ code: "fingerprint-mismatch" });
    expect(wrong.capture).not.toHaveBeenCalled();
  });

  it("캡처 DPR 2에서 편집 DPR 1.5로 복원한 뒤의 실제 크기로 cache를 검사한다", async () => {
    const f = fixture(), presentation = f.ports.setPresentation;
    const ports: StudioBg3dOutputPreviewCapturePorts = { ...f.ports, setPresentation(value) {
      presentation(value);
      if (value.capturing === true) { f.sourceSize.width = 3200; f.sourceSize.height = 1800; }
      if (value.capturing === false) { f.sourceSize.width = 2400; f.sourceSize.height = 1350; }
    } };
    const result = await captureStudioBg3dOutputPreview({ ports, signal: new AbortController().signal });
    expect(f.sourceSize).toEqual({ width: 2400, height: 1350 }); expect(result.isCurrent()).toBe(true);
    f.sourceSize.width += 1; expect(result.isCurrent()).toBe(false);
    expect(f.f.release).toHaveBeenCalledOnce(); expect(f.f.ports.readScene()).toBe(f.before);
  });

  it("크롭 없이 촬영한 GPU 결과는 편집기의 CSS 카메라 비율이 복원돼도 사용할 수 있다", async () => {
    const f = fixture({ aspectRatio: 16 / 9 }), camera = f.f.readCamera();
    const capture = f.capture.getMockImplementation();
    if (!(camera instanceof PerspectiveCamera) || !capture) throw new Error("회귀 카메라나 촬영 구현이 없어요.");
    const cssAspect = 1600.5 / 900;
    camera.aspect = cssAspect;
    camera.updateProjectionMatrix();
    f.capture.mockImplementation(async request => {
      expect(camera.aspect).toBe(16 / 9);
      const image = await capture(request);
      camera.aspect = cssAspect;
      camera.updateProjectionMatrix();
      return image;
    });
    const result = await f.request();
    expect(result.isCurrent()).toBe(true);
    expect(camera.aspect).toBe(cssAspect);
    expect(f.f.ports.readScene()).toBe(f.before);
  });

  it("정상 캡처의 환경 게시가 없으면 GPU를 제출하지 않는다", async () => {
    const f = fixture({ environment: false });
    await expect(f.request()).rejects.toMatchObject({ code: "missing" });
    expect(f.capture).not.toHaveBeenCalled(); expect(f.f.release).toHaveBeenCalledOnce();
  });

  it("지원하지 않는 법선은 빈 이미지로 성공 처리하지 않는다", async () => {
    const f = fixture({ normals: false }), result = await f.request();
    expect(result.passes.get("normal")).toEqual({ layers: null, reason: "unavailable" });
    expect(f.capture.mock.calls[0]?.[0].includeNormals).toBeUndefined();
  });

  it("취소해도 제출 중인 GPU가 끝나기 전에는 카메라나 lease를 다음 작업에 넘기지 않는다", async () => {
    const f = fixture(), submission = deferred<StudioBg3dCapturedRaster>(), controller = new AbortController();
    const projection = f.f.readCamera().projectionMatrix.clone();
    const implementation = f.capture.getMockImplementation();
    if (!implementation) throw new Error("회귀 캡처 구현이 없어요.");
    let actual: StudioBg3dCapturedRaster | undefined;
    f.capture.mockImplementation(async request => { actual = await implementation(request); return submission.promise; });
    const pending = f.request(controller.signal), failure = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(actual).toBeDefined()); controller.abort();
    await Promise.resolve(); await Promise.resolve();
    expect(f.f.isLeased()).toBe(true); expect(f.f.release).not.toHaveBeenCalled();
    expect(f.f.readCamera().projectionMatrix.equals(projection)).toBe(false);
    if (!actual) throw new Error("회귀 raster가 없어요.");
    submission.resolve(actual); await failure;
    expect(f.f.release).toHaveBeenCalledOnce(); expect(f.f.ports.readScene()).toBe(f.before);
    expect(f.f.readCamera().projectionMatrix.equals(projection)).toBe(true);
    expect(renderStudioBg3dLtLayersInWorker).not.toHaveBeenCalled();
  });

  it.each(["move", "window-offset", "window-width"] as const)("제출 중 외부 카메라 %s 변경을 우리 크롭으로 받아들이지 않는다", async change => {
    const f = fixture(), implementation = f.capture.getMockImplementation();
    if (!implementation) throw new Error("회귀 캡처 구현이 없어요.");
    let changedWindow: string | null = null;
    const camera = f.f.readCamera(), originalX = camera.position.x;
    f.capture.mockImplementation(async request => {
      const image = await implementation(request);
      if (change === "move") camera.position.x += 3;
      else {
        const window = camera.view;
        if (!window) throw new Error("촬영 크롭 창이 없어요.");
        camera.setViewOffset(window.fullWidth, window.fullHeight, window.offsetX + (change === "window-offset" ? 3 : 0),
          window.offsetY, window.width + (change === "window-width" ? 3 : 0), window.height);
        changedWindow = JSON.stringify(camera.view);
      }
      return image;
    });
    await expect(f.request()).rejects.toThrow();
    expect(renderStudioBg3dLtLayersInWorker).not.toHaveBeenCalled(); expect(f.f.release).toHaveBeenCalledOnce();
    if (change === "move") expect(camera.position.x).toBe(originalX + 3);
    else expect(JSON.stringify(camera.view)).toBe(changedWindow);
  });

  it.each(["document", "camera", "authority", "environment", "resize", "session", "readiness"] as const)("Worker 처리 중 %s가 바뀌면 결과를 반환하지 않는다", async change => {
    const f = fixture(), rendered = deferred<StudioBg3dLtRenderResult>();
    vi.mocked(renderStudioBg3dLtLayersInWorker).mockReturnValue(rendered.promise);
    const pending = f.request(), failure = expect(pending).rejects.toThrow();
    await vi.waitFor(() => expect(renderStudioBg3dLtLayersInWorker).toHaveBeenCalledOnce());
    if (change === "document") f.f.ports.replaceScene({ document: { ...f.before.document, activeShotId: "wide" } });
    if (change === "camera") f.f.readCamera().position.x += 2;
    if (change === "authority") f.f.changeAuthority();
    if (change === "environment") f.publish();
    if (change === "resize") f.sourceSize.width += 1;
    if (change === "session") f.f.setCurrent(false);
    if (change === "readiness") f.setReady(false);
    rendered.resolve({ width: 144, height: 256, layers: [] }); await failure;
    expect(f.f.release).toHaveBeenCalledOnce();
    if (change === "document") expect(f.f.ports.readScene().document.activeShotId).toBe("wide");
    if (change === "session") expect(f.f.presentation.at(-1)?.capturing).not.toBe(false);
  });

  it("완료한 묶음도 캐릭터나 환경 세대가 바뀌면 즉시 stale로 판정한다", async () => {
    const f = fixture(), result = await f.request(); f.f.changeAuthority(); expect(result.isCurrent()).toBe(false);
    const next = fixture(), ready = await next.request(); next.owner.dispose(); expect(ready.isCurrent()).toBe(false);
  });

  it("다른 캡처의 lease를 해제하지 않고 미지원 backend도 촬영하지 않는다", async () => {
    const f = fixture(); f.f.setBusy(true);
    await expect(f.request()).rejects.toThrow("다른 3D 캡처"); expect(f.f.release).not.toHaveBeenCalled();
    const next = fixture(); next.setAdapter({ ...next.readAdapter(), backend: "three-webgpu", graphicsApi: "webgpu" });
    await expect(next.request()).rejects.toThrow("WebGL2"); expect(next.capture).not.toHaveBeenCalled();
    expect(studioBg3dOutputPreviewSize(1)).toEqual({ width: 256, height: 256 });
    expect(() => studioBg3dOutputPreviewSize(Number.NaN)).toThrow();
  });
});
