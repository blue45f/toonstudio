import { afterEach, describe, expect, it, vi } from "vitest";
import { PerspectiveCamera } from "three";
import { captureStudioBg3dShotThumbnails, studioBg3dShotThumbnailSize, type StudioBg3dShotThumbnailCapturePorts } from "./studio-bg3d-shot-thumbnail-capture";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { actingFixture } from "./studio-stage-framing-acting.test-fixture";
import { normalizeStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { acquireStudioBg3dCaptureEnvironmentReceipt, publishStudioBg3dCaptureEnvironment } from "./studio-bg3d-capture-environment-receipt";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import type { StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dShotThumbnailArtifact } from "./studio-bg3d-shot-thumbnail-cache";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.useRealTimers(); vi.restoreAllMocks();
});

function request(fixture = createShotThumbnailFixture(), signal = new AbortController().signal, registerEnvironment = true) {
  const scene = {}, renderer = {}, adapter = fixture.ports.readCapture().adapter;
  if (!adapter) throw new Error("회귀 캡처 adapter가 없어요.");
  const publish = () => {
    const document = fixture.ports.readScene().document;
    const quality = resolveStudioBg3dDeviceQuality({ document, mode: "capture", signals: fixture.ports.deviceSignals });
    return publishStudioBg3dCaptureEnvironment(scene, renderer, {
      fingerprint: createStudioBg3dCaptureDocumentEnvironmentFingerprint(document, quality.profile),
      ready: Promise.resolve(true), isApplied: () => true,
    });
  };
  let publication = publish();
  const republish = () => { publication.dispose(); publication = publish(); };
  cleanups.push(() => publication.dispose());
  if (registerEnvironment) registerStudioBg3dCaptureEnvironmentAdapter(adapter,
    options => acquireStudioBg3dCaptureEnvironmentReceipt(scene, renderer, options));
  const ports: StudioBg3dShotThumbnailCapturePorts = {
    ...fixture.ports,
    replaceScene(mutation) { const next = fixture.ports.replaceScene(mutation); republish(); return next; },
  };
  const artifacts: StudioBg3dShotThumbnailArtifact[] = [];
  return { fixture: { ...fixture, ports }, adapter, artifacts, republish,
    input: { ports, shotIds: ["portrait", "wide"], signal, onProgress: vi.fn(), stage: (artifact: StudioBg3dShotThumbnailArtifact) => artifacts.push(artifact) } };
}

function deferred<Value>() {
  let resolve: (value: Value) => void = () => { throw new Error("완료 콜백이 아직 준비되지 않았어요."); };
  let reject: (cause: Error) => void = () => { throw new Error("실패 콜백이 아직 준비되지 않았어요."); };
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function holdSubmission(r: ReturnType<typeof request>) {
  const started = deferred<void>(), completion = deferred<void>(), capture = r.adapter.capture;
  const submitted = vi.spyOn(r.adapter, "capture").mockImplementation(async value => {
    const raster = await capture(value);
    started.resolve(); await completion.promise; return raster;
  });
  return { started: started.promise, completion, submitted };
}

describe("실제 카메라와 캡처 경계를 사용하는 컷 썸네일", () => {
  it.each(["완료", "취소"] as const)("두 사람의 연기는 구도를 촬영할 때만 적용하고 %s 후에는 기존 표정·손·카메라를 복원한다", async outcome => {
    const controller = new AbortController(), r = request(createShotThumbnailFixture(), controller.signal);
    const { original, ports } = r.fixture;
    const f = actingFixture(original.document, original.primitives);
    const before = ports.replaceScene({ document: f.document, customModels: f.current });
    const view = r.fixture.readView();
    const inspect = vi.fn(() => {
      const [person, partner, phone] = ports.readScene().customModels;
      expect(person.morph).toEqual(f.saved[0].morph);
      expect(person.pose?.joints.slice(-2)).toEqual(f.saved[0].pose?.joints);
      expect(person.pose?.joints.slice(0, 2)).toEqual(f.current[0].pose?.joints.slice(0, 2));
      expect(partner.morph).toBeUndefined();
      expect(partner.pose?.joints).toEqual([]);
      expect(phone).toEqual(f.current[2]);
    });
    r.fixture.setBeforeCapture(inspect);
    if (outcome === "취소") r.fixture.setEncode(async () => { controller.abort(); return new Blob(["png"], { type: "image/png" }); });
    const job = captureStudioBg3dShotThumbnails({ ...r.input, shotIds: [f.shot.id] });
    if (outcome === "취소") await expect(job).rejects.toMatchObject({ name: "AbortError" });
    else expect((await job).completed).toBe(1);
    expect(inspect).toHaveBeenCalledOnce();
    expect(r.artifacts).toHaveLength(outcome === "취소" ? 0 : 1);
    expect(ports.readScene().document).toBe(before.document);
    expect(ports.readScene().customModels).toEqual(f.current);
    expect(r.fixture.readView()).toEqual(view);
    expect(r.fixture.release).toHaveBeenCalledOnce();
  });

  it("출력 투명도를 켜지 않아도 배경만 투명한 컷을 구분하고 다음 컷의 하늘을 복원한다", async () => {
    const r = request(), source = r.fixture.original.document;
    const document = normalizeStudioBg3dSceneDocument({
      ...source, background: { ...source.background, mode: "sky-preset" },
      output: { ...source.output, transparentBackground: false },
      shots: source.shots?.map(shot => shot.id === "portrait" ? { ...shot, background: { mode: "transparent" } } : shot),
    });
    r.fixture.ports.replaceScene({ document });
    const capture = vi.spyOn(r.adapter, "capture");
    await captureStudioBg3dShotThumbnails(r.input);
    expect(capture.mock.calls.map(([request]) => request.background.alpha)).toEqual([0, 1]);
    expect(r.fixture.ports.readScene().document).toBe(document);
  });

  it("다른 투영·컷 비율의 세계 점 crop을 확인하고 원본 문서·가시성·구도를 복원한다", async () => {
    const r = request(), beforeBytes = serializeStudioBg3dSceneDocument(r.fixture.original.document);
    const beforeView = r.fixture.readView(), beforeProjection = r.fixture.readCamera().projectionMatrix.clone();
    const encodedGreen = vi.fn(async (raster: StudioBg3dCapturedRaster) => { expect(raster.rgba[1]).toBe(170); return new Blob(["png"], { type: "image/png" }); });
    r.fixture.setEncode(encodedGreen);
    const result = await captureStudioBg3dShotThumbnails(r.input);
    expect(r.fixture.captures.map(item => [item.width, item.height, item.projection, item.visible])).toEqual([[144, 256, "perspective", true], [256, 128, "orthographic", false]]);
    for (const item of r.fixture.captures) {
      expect(item.point.x).toBeCloseTo(item.uncropped.x * Math.max(1, (16 / 9) / item.aspect), 10);
      expect(item.point.y).toBeCloseTo(item.uncropped.y * Math.max(1, item.aspect / (16 / 9)), 10);
    }
    expect(result.completed).toBe(2); expect(r.artifacts).toHaveLength(2);
    expect(serializeStudioBg3dSceneDocument(r.fixture.ports.readScene().document)).toBe(beforeBytes);
    expect(r.fixture.ports.readScene().primitives).toEqual(r.fixture.original.primitives);
    expect(r.fixture.readView()).toEqual(beforeView); expect(r.fixture.readCamera().projectionMatrix.equals(beforeProjection)).toBe(true);
    expect(r.fixture.presentation.at(-1)).toEqual({ capturing: false, background: null }); expect(r.fixture.release).toHaveBeenCalledOnce();
  });

  it.each(["Error", "AbortError", "TimeoutError"])("%s 때도 문서·렌즈와 GPU 소유권을 복원한다", async name => {
    const r = request(), cameraBefore = r.fixture.readCamera().projectionMatrix.clone();
    r.fixture.setBeforeCapture(() => { throw Object.assign(new Error("캡처 실패"), { name }); });
    await expect(captureStudioBg3dShotThumbnails(r.input)).rejects.toMatchObject({ name });
    expect(r.artifacts).toHaveLength(0); expect(r.fixture.ports.readScene().document).toBe(r.fixture.original.document);
    expect(r.fixture.readCamera().projectionMatrix.equals(cameraBefore)).toBe(true); expect(r.fixture.isLeased()).toBe(false);
  });

  it("인코딩 도중 취소하거나 캐릭터 권한이 바뀌면 결과를 게시하지 않는다", async () => {
    for (const kind of ["abort", "authority"] as const) {
      const controller = new AbortController(), r = request(createShotThumbnailFixture(), controller.signal);
      r.fixture.setEncode(async () => { if (kind === "abort") controller.abort(); else r.fixture.changeAuthority(); return new Blob(["png"], { type: "image/png" }); });
      await expect(captureStudioBg3dShotThumbnails(r.input)).rejects.toThrow();
      expect(r.artifacts).toHaveLength(0); expect(r.fixture.ports.readScene().document).toBe(r.fixture.original.document);
      expect(r.fixture.release).toHaveBeenCalledOnce();
    }
  });

  it("다른 세션이 열린 뒤 늦게 끝난 인코딩은 새 문서와 UI를 덮어쓰지 않는다", async () => {
    const r = request(); let changedRevision = 0;
    r.fixture.setEncode(async () => {
      r.fixture.setCurrent(false);
      changedRevision = r.fixture.ports.replaceScene({ document: { ...r.fixture.original.document, activeShotId: "wide" } }).revision;
      return new Blob(["png"], { type: "image/png" });
    });
    await expect(captureStudioBg3dShotThumbnails(r.input)).rejects.toMatchObject({ name: "AbortError" });
    expect(r.artifacts).toHaveLength(0); expect(r.fixture.ports.readScene().revision).toBe(changedRevision);
    expect(r.fixture.ports.readScene().document.activeShotId).toBe("wide");
    expect(r.fixture.presentation.at(-1)?.capturing).not.toBe(false); expect(r.fixture.release).toHaveBeenCalledOnce();
  });

  it("원래 카메라 복원 실패는 성공으로 반환하지 않고 기존 지연 복원 경로에 남긴다", async () => {
    const r = request(); r.fixture.refuseRestore();
    await expect(captureStudioBg3dShotThumbnails(r.input)).rejects.toThrow("원래 카메라");
    expect(r.fixture.ports.pendingCamera.current).toEqual(r.fixture.original.document.camera);
    expect(r.fixture.isLeased()).toBe(false);
  });

  it("기존 GPU 작업이 있거나 선택 컷이 없으면 촬영하지 않는다", async () => {
    const r = request(); r.fixture.setBusy(true);
    await expect(captureStudioBg3dShotThumbnails(r.input)).rejects.toThrow("다른 3D 촬영");
    await expect(captureStudioBg3dShotThumbnails({ ...r.input, shotIds: [] })).rejects.toThrow("1개부터 64개");
    expect(r.fixture.captures).toHaveLength(0); expect(r.fixture.release).not.toHaveBeenCalled();
    expect(studioBg3dShotThumbnailSize(1)).toEqual({ width: 256, height: 256 });
  });

  it.each(["abort", "timeout"] as const)("%s가 먼저 끝나도 GPU 정착 전에는 crop·장면·잠금을 복원하거나 새 촬영에 넘기지 않는다", async reason => {
    if (reason === "timeout") vi.useFakeTimers();
    const controller = new AbortController(), r = request(createShotThumbnailFixture(), controller.signal);
    const beforeView = r.fixture.readView(), beforeProjection = r.fixture.readCamera().projectionMatrix.clone();
    const submission = holdSubmission(r), encode = vi.fn(async () => new Blob(["png"], { type: "image/png" }));
    r.fixture.setEncode(encode);
    let finished = false;
    const pending = captureStudioBg3dShotThumbnails({ ...r.input, shotIds: ["portrait"] });
    void pending.then(() => { finished = true; }, () => { finished = true; });
    const rejected = expect(pending).rejects.toMatchObject({ name: reason === "abort" ? "AbortError" : "TimeoutError" });
    await submission.started;
    const activeScene = r.fixture.ports.readScene(), activeProjection = r.fixture.readCamera().projectionMatrix.clone();
    const presentationCount = r.fixture.presentation.length;
    expect(activeProjection.equals(beforeProjection)).toBe(false);
    if (reason === "abort") controller.abort();
    else await vi.advanceTimersByTimeAsync(15_001);
    await Promise.resolve(); await Promise.resolve();
    try {
      expect(finished).toBe(false); expect(r.fixture.isLeased()).toBe(true);
      expect(r.fixture.release).not.toHaveBeenCalled(); expect(encode).not.toHaveBeenCalled();
      expect(r.fixture.ports.readScene()).toBe(activeScene);
      expect(r.fixture.readCamera().projectionMatrix.equals(activeProjection)).toBe(true);
      expect(r.fixture.presentation).toHaveLength(presentationCount); expect(r.artifacts).toHaveLength(0);
      await expect(captureStudioBg3dShotThumbnails({ ...r.input, shotIds: ["wide"], signal: new AbortController().signal }))
        .rejects.toThrow("다른 3D 촬영");
      expect(submission.submitted).toHaveBeenCalledOnce();
    } finally { submission.completion.resolve(); }
    await rejected;
    expect(r.fixture.ports.readScene().document).toBe(r.fixture.original.document);
    expect(r.fixture.readView()).toEqual(beforeView);
    expect(r.fixture.readCamera().projectionMatrix.equals(beforeProjection)).toBe(true);
    expect(r.fixture.presentation.at(-1)).toEqual({ capturing: false, background: null });
    expect(r.fixture.isLeased()).toBe(false); expect(r.fixture.release).toHaveBeenCalledOnce();
    expect(r.artifacts).toHaveLength(0); expect(encode).not.toHaveBeenCalled();
    await expect(captureStudioBg3dShotThumbnails({ ...r.input, shotIds: ["portrait"], signal: new AbortController().signal }))
      .resolves.toMatchObject({ completed: 1 });
    expect(submission.submitted).toHaveBeenCalledTimes(2); expect(r.artifacts).toHaveLength(1);
  });

  it.each(["success", "failure"] as const)("실제 GPU 제출의 %s 정착 후에만 원래 카메라와 소유권을 복원한다", async outcome => {
    const r = request(), beforeProjection = r.fixture.readCamera().projectionMatrix.clone();
    const submission = holdSubmission(r), pending = captureStudioBg3dShotThumbnails({ ...r.input, shotIds: ["portrait"] });
    const settled = outcome === "success" ? expect(pending).resolves.toMatchObject({ completed: 1 })
      : expect(pending).rejects.toThrow("GPU 제출 실패");
    await submission.started;
    expect(r.fixture.isLeased()).toBe(true); expect(r.fixture.release).not.toHaveBeenCalled();
    expect(r.fixture.ports.readScene().document).not.toBe(r.fixture.original.document);
    expect(r.fixture.readCamera().projectionMatrix.equals(beforeProjection)).toBe(false);
    if (outcome === "success") submission.completion.resolve();
    else submission.completion.reject(new Error("GPU 제출 실패"));
    await settled;
    expect(r.fixture.ports.readScene().document).toBe(r.fixture.original.document);
    expect(r.fixture.readCamera().projectionMatrix.equals(beforeProjection)).toBe(true);
    expect(r.fixture.presentation.at(-1)).toEqual({ capturing: false, background: null });
    expect(r.fixture.release).toHaveBeenCalledOnce(); expect(r.fixture.isLeased()).toBe(false);
    expect(r.artifacts).toHaveLength(outcome === "success" ? 1 : 0);
  });

  it("크롭 없는 컷은 GPU 대기 중 CSS 비율로 복귀해도 썸네일을 게시한다", async () => {
    const r = request(), camera = r.fixture.readCamera(), document = r.fixture.original.document;
    if (!(camera instanceof PerspectiveCamera)) throw new Error("회귀 카메라가 원근 투영이 아니에요.");
    const cssAspect = 1600.5 / 900;
    camera.aspect = cssAspect;
    camera.updateProjectionMatrix();
    const readCanonical = () => ({ ...document, shots: document.shots?.map(shot => shot.id === "portrait"
      ? { ...shot, output: { ...shot.output, exportAspectRatio: 16 / 9 } } : shot) });
    const submission = holdSubmission(r);
    const pending = captureStudioBg3dShotThumbnails({ ...r.input, ports: { ...r.input.ports, readCanonical }, shotIds: ["portrait"] });
    await submission.started;
    expect(camera.aspect).toBe(16 / 9);
    camera.aspect = cssAspect;
    camera.updateProjectionMatrix();
    submission.completion.resolve();
    await expect(pending).resolves.toMatchObject({ completed: 1 });
    expect(r.artifacts).toHaveLength(1);
    expect(camera.aspect).toBe(cssAspect);
    expect(r.fixture.ports.readScene().document).toBe(document);
  });

  it.each(["environment", "character"] as const)("GPU 대기 중 %s 권위가 바뀌면 완료한 raster도 게시하지 않는다", async owner => {
    const r = request(), submission = holdSubmission(r);
    const pending = captureStudioBg3dShotThumbnails({ ...r.input, shotIds: ["portrait"] });
    const rejected = expect(pending).rejects.toThrow();
    await submission.started;
    if (owner === "environment") r.republish(); else r.fixture.changeAuthority();
    expect(r.fixture.release).not.toHaveBeenCalled(); submission.completion.resolve();
    await rejected;
    expect(r.artifacts).toHaveLength(0); expect(r.fixture.release).toHaveBeenCalledOnce();
    expect(r.fixture.ports.readScene().document).toBe(r.fixture.original.document);
  });

  it.each(["perspective", "orthographic"] as const)("새 문서의 %s 카메라를 적용한 뒤 GPU가 끝나도 새 투영창·장면·표시 상태를 덮어쓰지 않는다", async projection => {
    const controller = new AbortController(), r = request(createShotThumbnailFixture(), controller.signal), submission = holdSubmission(r);
    const pending = captureStudioBg3dShotThumbnails({ ...r.input, shotIds: ["portrait"] });
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await submission.started;
    const capturedCamera = r.fixture.readCamera();
    r.fixture.setCurrent(false); controller.abort();
    const nextDocument: StudioBg3dSceneDocument = { ...r.fixture.original.document, activeShotId: "wide",
      camera: { ...r.fixture.original.document.camera, projection, orthographicHeight: 8,
        position: [8, 5, 3], lensShift: [-0.24, 0.18], zoom: 1.7, fovDegrees: 55 } };
    const nextScene = r.fixture.ports.replaceScene({ document: nextDocument });
    expect(r.fixture.ports.readViewport()?.applyView(nextDocument.camera)).toBe(true);
    const nextCamera = r.fixture.readCamera(), nextView = r.fixture.readView(), nextProjection = nextCamera.projectionMatrix.clone();
    const nextWindow = nextCamera.view ? { ...nextCamera.view } : null;
    expect(nextCamera === capturedCamera).toBe(projection === "perspective");
    const presentationCount = r.fixture.presentation.length;
    expect(r.fixture.isLeased()).toBe(true); expect(r.fixture.release).not.toHaveBeenCalled();
    submission.completion.resolve(); await rejected;
    expect(r.fixture.ports.readScene()).toBe(nextScene); expect(r.fixture.readCamera()).toBe(nextCamera);
    expect(r.fixture.readView()).toEqual(nextView); expect(nextCamera.projectionMatrix.equals(nextProjection)).toBe(true);
    expect(nextCamera.view).toEqual(nextWindow);
    expect(r.fixture.presentation).toHaveLength(presentationCount); expect(r.artifacts).toHaveLength(0);
    expect(r.fixture.release).toHaveBeenCalledOnce(); expect(r.fixture.isLeased()).toBe(false);
  });

  it.each(["view", "scene"] as const)("같은 세션·같은 카메라에서 %s 소유권이 바뀌면 이전 crop과 원본 구도를 다시 적용하지 않는다", async owner => {
    const r = request(), submission = holdSubmission(r);
    const pending = captureStudioBg3dShotThumbnails({ ...r.input, shotIds: ["portrait"] });
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await submission.started;
    const camera = r.fixture.readCamera(), originalPending = r.fixture.ports.pendingCamera.current;
    const nextDocument: StudioBg3dSceneDocument = { ...r.fixture.ports.readScene().document,
      camera: { ...r.fixture.readView(), position: [7, 4, 2], lensShift: [-0.2, 0.3], zoom: 1.6, fovDegrees: 60 } };
    if (owner === "scene") r.fixture.ports.replaceScene({ document: nextDocument });
    expect(r.fixture.ports.readViewport()?.applyView(nextDocument.camera)).toBe(true);
    const nextScene = r.fixture.ports.readScene(), nextView = r.fixture.readView();
    const nextProjection = camera.projectionMatrix.clone(), nextWindow = camera.view ? { ...camera.view } : null;
    submission.completion.resolve(); await rejected;
    expect(r.fixture.ports.readScene()).toBe(nextScene); expect(r.fixture.readCamera()).toBe(camera);
    expect(r.fixture.readView()).toEqual(nextView); expect(camera.projectionMatrix.equals(nextProjection)).toBe(true);
    expect(camera.view).toEqual(nextWindow); expect(r.fixture.ports.pendingCamera.current).toBe(originalPending);
    expect(r.fixture.presentation.at(-1)).toEqual({ capturing: false });
    expect(r.artifacts).toHaveLength(0); expect(r.fixture.release).toHaveBeenCalledOnce();
  });

  it("원본 adapter의 환경 권위가 없으면 GPU 제출 없이 복원한다", async () => {
    const r = request(createShotThumbnailFixture(), new AbortController().signal, false);
    const capture = vi.spyOn(r.adapter, "capture");
    await expect(captureStudioBg3dShotThumbnails(r.input)).rejects.toMatchObject({ code: "missing" });
    expect(capture).not.toHaveBeenCalled(); expect(r.artifacts).toHaveLength(0);
    expect(r.fixture.ports.readScene().document).toBe(r.fixture.original.document);
    expect(r.fixture.release).toHaveBeenCalledOnce(); expect(r.fixture.isLeased()).toBe(false);
  });
});
