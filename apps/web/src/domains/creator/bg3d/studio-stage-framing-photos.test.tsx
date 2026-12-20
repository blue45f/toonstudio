// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { Camera, OrthographicCamera, PerspectiveCamera, Vector3, WebGPUCoordinateSystem } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageSavedFraming } from "./StudioStageSavedFraming";
import { stageFramingPreviewKey, useStudioStageFramingPreviews } from "./useStudioStageFramingPreviews";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { acquireStudioBg3dCaptureEnvironmentReceipt, publishStudioBg3dCaptureEnvironment } from "./studio-bg3d-capture-environment-receipt";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { encodeStudioBg3dShotPngInWorker } from "./studio-bg3d-shot-png-worker-client";
import type { StudioBg3dCaptureAdapter } from "./studio-bg3d-capture-adapter";
import type { StageFramingPhotoRequest } from "./studio-stage-framing-photos";
import type { StudioBg3dShot } from "./studio-bg3d-scene-document";

vi.mock("./studio-bg3d-shot-png-worker-client", () => ({
  encodeStudioBg3dShotPngInWorker: vi.fn(async () => new Blob(["photo"], { type: "image/png" })),
}));

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanup();
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function deferred() {
  let resolve: () => void = () => { throw new Error("아직 준비되지 않았어요."); };
  const promise = new Promise<void>(done => { resolve = done; });
  return { resolve, promise };
}

function setup(webgpu = false) {
  const f = createShotThumbnailFixture(), p = f.ports;
  const scene = f.original, live = p.readCapture(), viewport = p.readViewport();
  if (!live.camera || !live.adapter || !viewport || !scene.document.shots) throw new Error("편집 장면을 준비하지 못했어요.");
  const camera = live.camera, shots = scene.document.shots;
  if (webgpu) camera.coordinateSystem = WebGPUCoordinateSystem;
  const adapter: StudioBg3dCaptureAdapter = webgpu
    ? { ...live.adapter, backend: "three-webgpu", graphicsApi: "webgpu" } : live.adapter;
  const renderer = {}, group = {};
  const quality = resolveStudioBg3dDeviceQuality({ document: scene.document, mode: "capture", signals: p.deviceSignals });
  const publication = publishStudioBg3dCaptureEnvironment(group, renderer, {
    fingerprint: createStudioBg3dCaptureDocumentEnvironmentFingerprint(scene.document, quality.profile),
    ready: Promise.resolve(true), isApplied: () => true,
  });
  cleanups.push(() => publication.dispose());
  const track = { width: 800, height: 450 };
  const photos: { camera: Camera; point: Vector3; width: number; height: number }[] = [];
  const submitted = vi.fn(async () => {});
  const dispose = vi.fn();
  const createFramingAdapter = vi.fn((photo: Camera) => {
    const borrowed: StudioBg3dCaptureAdapter = {
      ...adapter, dispose,
      async capture({ width, height }) {
        photos.push({ camera: photo, point: new Vector3(0.35, 0.8, -0.2).project(photo), width, height });
        await submitted();
        return { width, height, rgba: new Uint8ClampedArray(width * height * 4) };
      },
    };
    registerStudioBg3dCaptureEnvironmentAdapter(borrowed, options => acquireStudioBg3dCaptureEnvironmentReceipt(group, renderer, options));
    return borrowed;
  });
  const setCapturing = vi.fn();
  const captureRef = { current: { adapter, camera, createFramingAdapter } };
  const input = {
    open: true, sessionKey: "page", busy: false, quadView: false, immersive: false, document: scene.document, revision: scene.revision,
    sceneRef: { current: scene }, viewportRef: { current: viewport }, captureRef,
    sessionRef: { current: { epoch: 1 } }, captureInFlightRef: { current: false }, isSessionCurrent: () => true,
    pendingCameraRef: p.pendingCamera, photos: {
      ...p, setCapturing, ready: vi.fn(() => true), readTrack: () => ({ ...track }),
    },
  };
  let url = 0;
  const revoke = vi.fn();
  class MockUrl extends URL {
    static override createObjectURL = () => "blob:framing-" + ++url;
    static override revokeObjectURL = revoke;
  }
  vi.stubGlobal("URL", MockUrl);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 0));
  const hook = renderHook(useStudioStageFramingPreviews, { initialProps: input });
  const job = (): StageFramingPhotoRequest => ({
    ids: shots.map(shot => shot.id), controller: new AbortController(), isReady: vi.fn(() => true), onProgress: vi.fn(),
  });
  const start = (request = job()) => {
    const makePhotos = hook.result.current.makePhotos;
    if (!makePhotos) throw new Error("사진 만들기 기능이 없어요.");
    let pending: Promise<number> = Promise.resolve(0);
    act(() => { pending = makePhotos(request); });
    return pending;
  };
  return { f, job, start, hook, shots, camera, scene, photos, submitted, track, dispose, input, setCapturing, revoke, publication };
}

describe("편집 화면과 독립된 구도 사진", () => {
  it.each([false, true])("WebGPU 사용 %s · 다른 크롭과 투영으로 촬영해도 원고, 라이브 카메라와 완료 사진을 유지한다", async webgpu => {
    const s = setup(webgpu);
    const before = JSON.stringify(s.scene), projection = s.camera.projectionMatrix.clone(), window = s.f.readCamera().view;
    const job = s.job();
    await act(async () => { expect(await s.start(job)).toBe(2); });
    expect(s.photos.map(p => [p.width, p.height])).toEqual([[144, 256], [256, 128]]);
    expect(s.photos[0].camera).toBeInstanceOf(PerspectiveCamera);
    expect(s.photos[1].camera).toBeInstanceOf(OrthographicCamera);
    for (const [i, result] of s.photos.entries()) {
      expect(result.camera).not.toBe(s.camera);
      expect(result.camera.coordinateSystem).toBe(s.camera.coordinateSystem);
      const target = { ...s.scene.document.camera, ...s.shots[i].camera };
      const reference = target.projection === "orthographic" ? new OrthographicCamera() : new PerspectiveCamera(45, 16 / 9);
      reference.coordinateSystem = s.camera.coordinateSystem;
      expect(applyStudioBg3dViewToThreeCamera(reference, null, target, s.track)).toBe(true);
      const point = new Vector3(0.35, 0.8, -0.2).project(reference), aspect = result.width / result.height;
      expect(result.point.x).toBeCloseTo(point.x * Math.max(1, (16 / 9) / aspect), 10);
      expect(result.point.y).toBeCloseTo(point.y * Math.max(1, aspect / (16 / 9)), 10);
    }
    expect(s.hook.result.current.images.map(image => image.shotId)).toEqual(s.shots.map(shot => stageFramingPreviewKey(shot)));
    expect(s.setCapturing.mock.calls).toEqual([[true], [false]]);
    expect(s.f.ports.readScene()).toBe(s.scene);
    expect(JSON.stringify(s.scene)).toBe(before);
    expect(s.camera.projectionMatrix.equals(projection)).toBe(true);
    expect(s.f.readCamera().view).toBe(window);
    expect(s.f.captures).toHaveLength(0);
    expect(s.f.release).toHaveBeenCalledOnce();
    expect(s.dispose).toHaveBeenCalledTimes(2);
    await act(async () => { expect(await s.start()).toBe(0); });
    expect(s.submitted).toHaveBeenCalledTimes(2);
    s.hook.unmount();
    expect(s.revoke).toHaveBeenCalledTimes(2);
  });

  it("중단해도 제출 정착까지 잠그고 앞서 완성한 사진은 유지한다", async () => {
    const s = setup(), gate = deferred(), started = deferred(), job = s.job();
    s.submitted.mockResolvedValueOnce(undefined).mockImplementationOnce(() => { started.resolve(); return gate.promise; });
    const pending = s.start(job);
    await act(async () => { await started.promise; });
    expect(s.hook.result.current.images).toHaveLength(1);
    expect(s.hook.result.current.isCaptureOwner()).toBe(true);
    expect(await s.start()).toBe(0);
    job.controller.abort();
    await act(async () => { await Promise.resolve(); });
    expect(s.dispose).toHaveBeenCalledOnce();
    expect(s.f.isLeased()).toBe(true);
    expect(s.hook.result.current.isCaptureOwner()).toBe(true);
    gate.resolve();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(s.dispose).toHaveBeenCalledTimes(2);
    expect(s.hook.result.current.isCaptureOwner()).toBe(false);
    expect(s.hook.result.current.images).toHaveLength(1);
    const first = s.hook.result.current.images[0];
    await act(async () => { expect(await s.start()).toBe(1); });
    expect(s.hook.result.current.images[0]).toBe(first);
    expect(s.hook.result.current.images).toHaveLength(2);
    expect(s.submitted).toHaveBeenCalledTimes(3);
  });

  it.each(["scene", "session", "adapter", "track", "cast", "environment", "viewport", "readiness"] as const)(
    "%s 변경 뒤에 도착한 GPU 결과를 버리고 새 소유자의 상태는 건드리지 않는다", async reason => {
      const s = setup(), gate = deferred(), started = deferred();
      s.submitted.mockImplementationOnce(() => { started.resolve(); return gate.promise; });
      const pending = s.start();
      await started.promise;
      if (reason === "scene") s.input.sceneRef.current = { ...s.scene, revision: s.scene.revision + 1 };
      if (reason === "session") s.input.sessionRef.current = { epoch: 2 };
      if (reason === "adapter") s.input.captureRef.current = { ...s.input.captureRef.current };
      if (reason === "track") s.track.height += 5;
      if (reason === "cast") s.f.changeAuthority();
      if (reason === "environment") s.publication.dispose();
      if (reason === "viewport") s.input.viewportRef.current.applyView({ ...s.f.readView(), fovDegrees: 57 });
      if (reason === "readiness") s.input.photos.ready.mockReturnValue(false);
      gate.resolve();
      await expect(pending).rejects.toThrow();
      expect(s.f.release).toHaveBeenCalledOnce();
      expect(s.dispose).toHaveBeenCalledOnce();
      expect(s.hook.result.current.images).toHaveLength(0);
      expect(s.setCapturing.mock.calls).toEqual(reason === "session" ? [[true]] : [[true], [false]]);
      if (reason === "viewport") expect(s.f.readView().fovDegrees).toBe(57);
    });

  it("인코딩 중 원고를 닫으면 URL을 만들지 않는다", async () => {
    const s = setup(), gate = deferred(), started = deferred(), job = s.job();
    vi.mocked(encodeStudioBg3dShotPngInWorker).mockImplementationOnce(async () => {
      started.resolve(); await gate.promise; return new Blob(["late"], { type: "image/png" });
    });
    const pending = s.start(job);
    await started.promise;
    s.hook.rerender({ ...s.input, open: false });
    expect(job.controller.signal.aborted).toBe(true);
    gate.resolve();
    await expect(pending).rejects.toThrow();
    expect(s.revoke).not.toHaveBeenCalled();
    expect(s.hook.result.current.images).toHaveLength(0);
  });
});

function panelSetup() {
  const { original } = createShotThumbnailFixture();
  const stalePair: StudioBg3dShot = { id: "old-pair", name: "사라진 상대역", camera: original.document.camera,
    dialogue: { actorKeys: ["gone", "gone-too"], firstOnLeft: true, subject: "first" } };
  const shots: StudioBg3dShot[] = [...original.document.shots ?? [], stalePair, { id: "no-camera", name: "조명" }];
  const finish = deferred();
  const makePhotos = vi.fn(async (job: StageFramingPhotoRequest) => {
    job.onProgress(1);
    await finish.promise;
    return 1;
  });
  const h = {
    savedShots: shots, open: true, cutDocumentKey: "page", updateCameraLens: vi.fn(() => true), captureCurrentFraming: vi.fn(),
    framingPreviews: { images: [], remove: vi.fn(), request: vi.fn(), makePhotos, isCaptureOwner: () => true },
    shotThumbnails: { images: [{ shotId: "portrait", url: "blob:manual", width: 144, height: 256, byteLength: 512, stale: false }], remove: vi.fn() },
  };
  const onApplied = vi.fn();
  const panel = (busy: boolean) => <StudioStageSavedFraming h={h} busy={busy} onApplied={onApplied} />;
  const result = render(panel(false));
  const refresh = (busy = false) => result.rerender(panel(busy));
  return { h, makePhotos, finish, refresh, onApplied };
}

describe("저장 구도 사진 만들기", () => {
  it("화면의 원고 인물이 촬영에서 빠지면 일반 컷도 사진으로 남기지 않는다", async () => {
    const s = panelSetup();
    const host = Object.assign(s.h, {
      sharedCharacters: [{ elementId: "lead", runtimeKey: "lead-model", label: "주연", locked: false,
        placementHash: "sha256:abcd", stageTransform: { position: [0, 0, 0] as const, rotationY: 0 } }],
      includeSharedCharactersInCapture: false, sharedCharacterCaptureElementIds: new Array<string>(),
    });
    s.refresh();
    const button = screen.getByRole("button", { name: "구도 사진 만들기" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/원고 인물을 배경에 연결/)).toBeTruthy();
    host.includeSharedCharactersInCapture = true;
    s.refresh();
    expect(button.hasAttribute("disabled")).toBe(true);
    host.sharedCharacterCaptureElementIds = ["lead"];
    s.refresh();
    fireEvent.click(button);
    const job = s.makePhotos.mock.calls[0][0];
    expect(job.isReady(s.h.savedShots[1])).toBe(true);
    host.sharedCharacterCaptureElementIds = ["other"];
    expect(job.isReady(s.h.savedShots[1])).toBe(false);
    await act(async () => { s.finish.resolve(); await s.finish.promise; });
  });

  it("정밀 촬영 결과·없는 배역·카메라 없는 컷을 빼고, 연속 클릭과 조작 없이 한 번만 요청한다", async () => {
    const s = panelSetup();
    const button = screen.getByRole("button", { name: "구도 사진 만들기" });
    expect(s.makePhotos).not.toHaveBeenCalled();
    fireEvent.click(button);
    s.refresh(true);
    fireEvent.click(button, { detail: 2 });
    const job = s.makePhotos.mock.calls[0][0];
    expect(job.ids).toEqual(["wide"]);
    expect(job.isReady(s.h.savedShots[1])).toBe(true);
    expect(job.isReady(s.h.savedShots[2])).toBe(false);
    expect(job.controller.signal.aborted).toBe(false);
    expect(button.closest("[data-bg3d-output-preview-interactive=true]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "사진 만들기 중단" }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(button);
    expect(job.controller.signal.aborted).toBe(true);
    fireEvent.click(button);
    expect(s.makePhotos).toHaveBeenCalledOnce();
    await act(async () => { s.finish.resolve(); await s.finish.promise; });
    expect(screen.getByText("사진 만들기를 중단했어요.")).toBeTruthy();
    expect(s.h.updateCameraLens).not.toHaveBeenCalled();
    expect(s.h.framingPreviews.request).not.toHaveBeenCalled();
    expect(s.onApplied).not.toHaveBeenCalled();
  });

  it("작업을 전환하면 이전 요청과 중단 알림을 다음 원고에 넘기지 않는다", async () => {
    const s = panelSetup();
    fireEvent.click(screen.getByRole("button", { name: "구도 사진 만들기" }));
    const job = s.makePhotos.mock.calls[0][0];
    s.h.cutDocumentKey = "other";
    s.refresh();
    expect(job.controller.signal.aborted).toBe(true);
    expect(job.isReady(s.h.savedShots[1])).toBe(false);
    await act(async () => { s.finish.resolve(); await s.finish.promise; });
    expect(screen.queryByText("사진 만들기를 중단했어요.")).toBeNull();
    expect(screen.getByRole("button", { name: "구도 사진 만들기" })).toBeTruthy();
  });

  it("촬영에 실패해도 원문을 표시하지 않고 다시 시도할 수 있다", async () => {
    const s = panelSetup();
    s.makePhotos.mockRejectedValueOnce(new Error("internal rendering detail"));
    const button = screen.getByRole("button", { name: "구도 사진 만들기" });
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByText(/사진을 만들지 못했어요/)).toBeTruthy());
    expect(screen.queryByText(/internal rendering detail/)).toBeNull();
    fireEvent.click(button);
    expect(s.makePhotos).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(s.makePhotos.mock.calls[1][0].controller.signal.aborted).toBe(true);
    await act(async () => { s.finish.resolve(); await s.finish.promise; });
  });
});
