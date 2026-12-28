// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { Camera, OrthographicCamera, PerspectiveCamera, Vector3, WebGPUCoordinateSystem } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageSavedFraming } from "./StudioStageSavedFraming";
import { useStageFramingSelection } from "./useStageFramingNavigation";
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
import { readStageAutomaticAspect } from "./studio-stage-framing-viewport";
import { resolveStageCast } from "./studio-stage-dialogue-pair";
import type { StudioBg3dShotThumbnail } from "./studio-bg3d-shot-thumbnail-cache";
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

function setup(webgpu = false, automaticAspectRatio?: number) {
  const f = createShotThumbnailFixture(), p = f.ports;
  const original = f.original.document;
  const scene = automaticAspectRatio === undefined ? f.original : p.replaceScene({ document: {
    ...original, output: { ...original.output, exportAspectRatio: 9 / 16 },
    shots: original.shots?.map(shot => shot.id === "portrait" ? { ...shot, output: { exportAspectRatio: null } } : shot),
  } });
  const live = p.readCapture(), viewport = p.readViewport();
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
  const track = { width: automaticAspectRatio ? 450 : 800, height: automaticAspectRatio ? 800 : 450, automaticAspectRatio };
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
  it.each([false, true])("WebGPU 사용 %s · 저장한 비율의 전체 화각으로 촬영하고 원고, 라이브 카메라와 완료 사진을 유지한다", async webgpu => {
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
      const reference = target.projection === "orthographic" ? new OrthographicCamera() : new PerspectiveCamera(45, result.width / result.height);
      reference.coordinateSystem = s.camera.coordinateSystem;
      expect(applyStudioBg3dViewToThreeCamera(reference, null, target, result)).toBe(true);
      const point = new Vector3(0.35, 0.8, -0.2).project(reference);
      expect(result.point.x).toBeCloseTo(point.x, 10);
      expect(result.point.y).toBeCloseTo(point.y, 10);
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

  it("모바일의 고정 트랙을 풀면 아래 시트와 여백을 뺀 영역만 화면 맞춤에 쓴다", () => {
    const frame = document.createElement("div"), track = document.createElement("div");
    frame.append(track);
    document.body.append(frame);
    cleanups.push(() => frame.remove());
    frame.style.padding = "8px 8px 104px";
    vi.spyOn(frame, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 375, 812));
    expect(readStageAutomaticAspect(track)).toBeUndefined();
    frame.dataset.stageFixedFrame = "true";
    expect(readStageAutomaticAspect(track)).toBeCloseTo(359 / 700, 10);
    frame.style.paddingBottom = "810px";
    expect(readStageAutomaticAspect(track)).toBeNull();
  });

  it("세로 트랙에서도 화면 맞춤은 바깥 비율을 쓰고 고정 구도는 자기 비율을 유지한다", async () => {
    const s = setup(false, 4 / 3);
    await act(async () => { expect(await s.start()).toBe(2); });
    expect(s.photos.map(p => [p.width, p.height])).toEqual([[256, 192], [256, 128]]);
    const target = { ...s.scene.document.camera, ...s.shots[0].camera };
    const reference = new PerspectiveCamera(45, 4 / 3);
    expect(applyStudioBg3dViewToThreeCamera(reference, null, target, { width: 800, height: 600 })).toBe(true);
    const point = new Vector3(0.35, 0.8, -0.2).project(reference);
    expect(s.photos[0].point.x).toBeCloseTo(point.x, 10);
    expect(s.photos[0].point.y).toBeCloseTo(point.y, 10);
    expect(s.shots[0].output?.exportAspectRatio).toBeNull();
  });

  it("다시 찍기로 지정한 한 장만 교체하고 늦은 요청으로 새 사진을 덮어쓰지 않는다", async () => {
    const s = setup(), close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 144, height: 256, close })));
    await act(async () => { expect(await s.start()).toBe(2); });
    const [original, other] = s.hook.result.current.images;
    const job = { ...s.job(), ids: [s.shots[0].id], replaceUrl: original.url };
    await act(async () => {
      expect(await s.start({ ...s.job(), replaceUrl: original.url })).toBe(0);
      expect(await s.start(job)).toBe(1);
      expect(await s.start(job)).toBe(0);
    });
    expect(close).toHaveBeenCalledOnce();
    expect(s.hook.result.current.images[0].url).not.toBe(original.url);
    expect(s.hook.result.current.images[1]).toBe(other);
    expect(s.revoke).toHaveBeenCalledExactlyOnceWith(original.url);
    expect(s.submitted).toHaveBeenCalledTimes(3);
    expect(job.onProgress).toHaveBeenCalledExactlyOnceWith(1);
  });

  it.each(["decode", "abort"] as const)("다시 찍은 사진 확인 중 %s 문제가 생기면 원본을 유지한다", async reason => {
    const s = setup(), close = vi.fn();
    await act(async () => { expect(await s.start()).toBe(2); });
    const before = s.hook.result.current.images;
    const job = { ...s.job(), ids: [s.shots[0].id], replaceUrl: before[0].url };
    vi.stubGlobal("createImageBitmap", vi.fn(async () => {
      if (reason === "decode") throw new Error("PNG 손상");
      job.controller.abort();
      return { width: 144, height: 256, close };
    }));
    await act(async () => { await expect(s.start(job)).rejects.toThrow(); });
    expect(s.hook.result.current.images).toBe(before);
    expect(s.revoke).not.toHaveBeenCalled();
    expect(job.onProgress).not.toHaveBeenCalled();
    expect(s.f.isLeased()).toBe(false);
    if (reason === "abort") expect(close).toHaveBeenCalledOnce();
  });

  it("중단해도 제출 정착까지 잠그고 앞서 완성한 사진은 유지한다", async () => {
    const s = setup(), gate = deferred(), started = deferred(), job = s.job();
    s.submitted.mockResolvedValueOnce(undefined).mockImplementationOnce(() => { started.resolve(); return gate.promise; });
    const pending = s.start(job);
    await act(async () => { await started.promise; });
    expect(s.hook.result.current.images).toHaveLength(1);
    expect(s.hook.result.current.isCaptureOwner()).toBe(true);
    expect(s.hook.result.current.activePhotoSignal()).toBe(job.controller.signal);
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
    expect(s.hook.result.current.activePhotoSignal()).toBeUndefined();
    expect(s.hook.result.current.images).toHaveLength(1);
    const first = s.hook.result.current.images[0];
    await act(async () => { expect(await s.start()).toBe(1); });
    expect(s.hook.result.current.images[0]).toBe(first);
    expect(s.hook.result.current.images).toHaveLength(2);
    expect(s.submitted).toHaveBeenCalledTimes(3);
  });

  it.each(["scene", "session", "adapter", "track", "automatic", "cast", "environment", "viewport", "readiness"] as const)(
    "%s 변경 뒤에 도착한 GPU 결과를 버리고 새 소유자의 상태는 건드리지 않는다", async reason => {
      const s = setup(false, reason === "automatic" ? 4 / 3 : undefined), gate = deferred(), started = deferred();
      s.submitted.mockImplementationOnce(() => { started.resolve(); return gate.promise; });
      const pending = s.start();
      await started.promise;
      if (reason === "scene") s.input.sceneRef.current = { ...s.scene, revision: s.scene.revision + 1 };
      if (reason === "session") s.input.sessionRef.current = { epoch: 2 };
      if (reason === "adapter") s.input.captureRef.current = { ...s.input.captureRef.current };
      if (reason === "track") s.track.height += 5;
      if (reason === "automatic") s.track.automaticAspectRatio = 1;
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
    framingPreviews: { images: new Array<StudioBg3dShotThumbnail>(), remove: vi.fn(), request: vi.fn(), makePhotos, isCaptureOwner: () => true },
    shotThumbnails: { images: [{ shotId: "portrait", url: "blob:manual", width: 144, height: 256, byteLength: 512, stale: false }], remove: vi.fn() },
  };
  const onApplied = vi.fn();
  function Panel({ busy }: { busy: boolean }) {
    const selection = useStageFramingSelection(h);
    return <StudioStageSavedFraming h={h} selection={selection} busy={busy} onApplied={onApplied} />;
  }
  const result = render(<Panel busy={false} />);
  const refresh = (busy = false) => result.rerender(<Panel busy={busy} />);
  return { h, makePhotos, finish, refresh, onApplied };
}

describe("저장 구도 사진 만들기", () => {
  it("숨긴 배우가 빠진 대화 사진은 채우거나 덮어쓰지 않고, 촬영 중에도 표시 여부를 다시 확인한다", async () => {
    const s = panelSetup();
    const visible = new Set(["a"]);
    const host = Object.assign(s.h, {
      customModels: ["a", "b"].map(id => ({ id, modelId: "actor" })),
      genericModelClassifications: new Map([["actor", "character"]]),
      readyCloneIds: new Set(["a", "b"]), effectivelyVisibleLayerIds: visible,
    });
    const [a, b] = resolveStageCast(host).actors;
    const shot: StudioBg3dShot = { ...host.savedShots[1], dialogue: {
      actorKeys: [a.key, b.key], subject: "first", firstOnLeft: true,
    } };
    host.savedShots = [shot];
    s.refresh();
    expect(screen.getByTestId("stage-framing-photos")).toHaveProperty("disabled", true);
    host.framingPreviews.images = [{ shotId: stageFramingPreviewKey(shot), url: "blob:old",
      width: 256, height: 128, byteLength: 512, stale: false }];
    s.refresh();
    const card = screen.getByRole("button", { name: "직교 컷 구도 불러오기" });
    fireEvent.click(card);
    const retake = screen.getByTestId("stage-framing-retake");
    expect(retake).toHaveProperty("disabled", true);
    visible.add("b");
    s.refresh();
    s.makePhotos.mockImplementationOnce(async () => { await s.finish.promise; return 0; });
    fireEvent.click(retake);
    const job = s.makePhotos.mock.calls[0][0];
    expect(job.isReady(shot)).toBe(true);
    visible.delete("b");
    expect(job.isReady(shot)).toBe(false);
    await act(async () => { s.finish.resolve(); await s.finish.promise; });
    expect(card.querySelector("img")?.getAttribute("src")).toBe("blob:old");
    expect(screen.queryByText("현재 장면으로 사진을 바꿨어요.")).toBeNull();
  });

  it("정밀 촬영분은 보호하고 마지막으로 연 구도만 다시 찍으며 실패하면 이전 사진을 계속 표시한다", async () => {
    const s = panelSetup();
    const shot = s.h.savedShots[1];
    s.h.framingPreviews.images = [{ shotId: stageFramingPreviewKey(shot), url: "blob:old",
      width: 256, height: 128, byteLength: 512, stale: false }];
    s.refresh();
    fireEvent.click(screen.getByRole("button", { name: "세로 컷 구도 불러오기" }));
    expect(screen.queryByTestId("stage-framing-retake")).toBeNull();
    const card = screen.getByRole("button", { name: "직교 컷 구도 불러오기" });
    fireEvent.click(card);
    const button = screen.getByRole("button", { name: "직교 컷 사진 다시 찍기" });
    s.makePhotos.mockRejectedValueOnce(new Error("model error"));
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByText(/이전 사진을 유지했어요/)).toBeTruthy());
    expect(s.makePhotos.mock.calls[0][0]).toMatchObject({ ids: [shot.id], replaceUrl: "blob:old" });
    expect(card.querySelector("img")?.getAttribute("src")).toBe("blob:old");
    expect(s.h.framingPreviews.remove).not.toHaveBeenCalled();
    expect(s.h.shotThumbnails.remove).not.toHaveBeenCalled();
    expect(s.h.framingPreviews.request).not.toHaveBeenCalled();
    expect(s.h.updateCameraLens).toHaveBeenCalledTimes(2);
    fireEvent.click(button);
    expect(s.makePhotos.mock.calls[1][0].isReady(shot)).toBe(true);
    expect(screen.getByRole("button", { name: "사진 만들기 중단" })).toBe(button);
    await act(async () => { s.finish.resolve(); await s.finish.promise; });
    expect(screen.getByText("현재 장면으로 사진을 바꿨어요.")).toBeTruthy();
  });

  it.each(["구도 전환", "원고 교체", "닫기", "정밀 촬영", "카메라 변경", "다른 사진"] as const)(
    "다시 찍는 도중 %s 후에는 늦게 온 사진으로 덮어쓰지 않는다", async change => {
      const s = panelSetup();
      const shot = s.h.savedShots[1];
      const image = { shotId: stageFramingPreviewKey(shot), url: "blob:old",
        width: 256, height: 128, byteLength: 512, stale: false };
      s.h.framingPreviews.images = [image];
      s.makePhotos.mockImplementationOnce(async () => { await s.finish.promise; return 0; });
      s.refresh();
      fireEvent.click(screen.getByRole("button", { name: "직교 컷 구도 불러오기" }));
      fireEvent.click(screen.getByRole("button", { name: "직교 컷 사진 다시 찍기" }));
      const job = s.makePhotos.mock.calls[0][0];
      expect(job.isReady(shot)).toBe(true);
      if (change === "구도 전환") fireEvent.click(screen.getByRole("button", { name: "세로 컷 구도 불러오기" }));
      if (change === "원고 교체") s.h.cutDocumentKey = "other";
      if (change === "닫기") s.h.open = false;
      if (change === "정밀 촬영") s.h.shotThumbnails.images = [{ ...image, shotId: shot.id, url: "blob:manual" }];
      if (change === "카메라 변경") s.h.savedShots[1] = { ...shot, camera: { fovDegrees: 36 } };
      if (change === "다른 사진") s.h.framingPreviews.images = [{ ...image, url: "blob:another" }];
      // 원고와 사진은 React가 갱신되기 전에도 호스트에 먼저 반영될 수 있다.
      expect(job.isReady(shot)).toBe(false);
      s.refresh();
      if (change === "구도 전환" || change === "원고 교체" || change === "닫기") expect(job.controller.signal.aborted).toBe(true);
      await act(async () => { s.finish.resolve(); await s.finish.promise; });
      expect(s.h.framingPreviews.remove).not.toHaveBeenCalled();
      expect(s.h.shotThumbnails.remove).not.toHaveBeenCalled();
      expect(screen.queryByText("현재 장면으로 사진을 바꿨어요.")).toBeNull();
    });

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
