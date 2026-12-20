// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyStudioBg3dShot, captureStudioBg3dShot, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { projectMarkedFraming } from "./studio-stage-framing-export";
import { stageFramingPreviewKey, useStudioStageFramingPreviews } from "./useStudioStageFramingPreviews";

const originalContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
afterEach(() => {
  cleanup();
  if (originalContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", originalContext);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup(dialogue?: "ready" | "stale", aspect?: "inherit" | number) {
  const fixture = createShotThumbnailFixture();
  const original = fixture.original.document;
  const pageScene = typeof aspect === "number" ? { ...original, output: { ...original.output, exportAspectRatio: aspect } } : original;
  const captured = captureStudioBg3dShot(pageScene, { id: "saved", name: "인사" }, "camera");
  // 문서 계약은 비율을 지정하지 않은 부분 구도도 지원한다.
  const saved: typeof captured = aspect === "inherit" && captured ? {
    ...captured, shots: captured.shots?.map(shot => {
      const { output: _output, ...cameraOnly } = shot;
      return shot.id === "saved" ? cameraOnly : shot;
    }),
  } : captured;
  if (!saved) throw new Error("테스트 구도를 저장하지 못했어요.");
  const scene = { ...fixture.original, document: !dialogue ? saved : {
    ...saved, shots: saved.shots?.map(shot => shot.id !== "saved" ? shot : {
      ...shot, dialogue: { actorKeys: ["a", "b"] as const, subject: "both" as const, firstOnLeft: true },
      camera: { ...saved.camera, fovDegrees: saved.camera.fovDegrees + Number(dialogue === "stale") },
      output: { exportAspectRatio: 9 / 16 },
    }),
  } };
  const urls = { create: vi.fn(() => "blob:framing"), revoke: vi.fn() };
  class MockUrl extends URL { static override createObjectURL = urls.create; static override revokeObjectURL = urls.revoke; }
  vi.stubGlobal("URL", MockUrl);
  const source = document.createElement("canvas"), drawImage = vi.fn();
  source.width = 900;
  source.height = 1600;
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => ({ drawImage }) });
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(() => undefined);
  const input = {
    open: true, sessionKey: "scene", busy: false, quadView: false, immersive: false, document: scene.document, revision: scene.revision,
    sceneRef: { current: scene }, viewportRef: { current: fixture.ports.readViewport() }, captureRef: { current: fixture.ports.readCapture() },
    sessionRef: { current: { epoch: 1 } }, captureInFlightRef: { current: false }, isSessionCurrent: () => true,
    pendingCameraRef: fixture.ports.pendingCamera,
  };
  const hook = renderHook(useStudioStageFramingPreviews, { initialProps: input });
  const save = () => act(() => hook.result.current.request("saved"));
  const draw = () => act(() => { hook.result.current.copyFrame?.(source, fixture.readCamera()); });
  const finish = (index = 0) => act(() => encode.mock.calls[index]?.[0](new Blob(["frame"], { type: "image/png" })));
  const replaceDocument = (document: StudioBg3dSceneDocument, busy = false) => {
    const current = input.sceneRef.current;
    input.sceneRef.current = { ...current, document, revision: current.revision + 1 };
    hook.rerender({ ...input, busy, document, revision: input.sceneRef.current.revision });
  };
  const setRatio = (exportAspectRatio: number, busy = false) => {
    const { document } = input.sceneRef.current;
    replaceDocument({ ...document, output: { ...document.output, exportAspectRatio } }, busy);
  };
  return { ...hook, fixture, input, scene, urls, source, drawImage, encode, save, draw, finish, replaceDocument, setRatio };
}

describe("장면 도우미의 구도 저장 미리보기", () => {
  it("WebGPU 화면에서도 내보내기용 렌더를 추가하지 않고 저장한 구도를 한 번만 복사한다", () => {
    const f = setup("ready");
    const { adapter } = f.input.captureRef.current;
    if (!adapter) throw new Error("웹툰 장면 어댑터가 없습니다.");
    f.input.captureRef.current.adapter = { ...adapter, backend: "three-webgpu", graphicsApi: "webgpu" };
    f.save();
    f.draw();
    f.draw();
    f.finish();
    expect(f.drawImage).toHaveBeenCalledOnce();
    expect(f.encode).toHaveBeenCalledOnce();
    expect(f.result.current.images).toMatchObject([{ width: 144, height: 256, url: "blob:framing" }]);
    expect(f.fixture.captures).toHaveLength(0);
  });

  it("저장 뒤 한 프레임만 비율에 맞게 복사하고 장면·카메라·촬영 상태를 유지한다", () => {
    const f = setup(), view = f.fixture.readView();
    f.draw();
    expect(f.drawImage).not.toHaveBeenCalled();
    f.save(); f.draw(); f.draw();
    expect(f.drawImage).toHaveBeenCalledExactlyOnceWith(f.source, 0, 0, 144, 256);
    expect(f.encode).toHaveBeenCalledOnce();
    f.finish();
    expect(f.result.current.images).toMatchObject([{ width: 144, height: 256, url: "blob:framing" }]);
    expect(f.input.sceneRef.current).toBe(f.scene);
    expect(f.fixture.readView()).toEqual(view);
    expect(f.fixture.captures).toEqual([]);
    expect(f.fixture.presentation).toEqual([]);
    f.rerender({ ...f.input, revision: 2 });
    expect(f.urls.revoke).not.toHaveBeenCalled();
    f.rerender({ ...f.input, document: { ...f.input.document, shots: [] } });
    expect(f.urls.revoke).toHaveBeenCalledExactlyOnceWith("blob:framing");
    expect(f.result.current.images).toEqual([]);
  });

  it("현재 구도의 삽입 비율을 저장하고 원고 비율을 바꿔도 미리보기와 PNG 출력을 유지한다", () => {
    const f = setup(undefined, 9 / 16);
    f.source.width = 1600;
    f.source.height = 960;
    f.save(); f.draw(); f.finish();
    f.setRatio(16 / 9);
    const scene = f.input.sceneRef.current.document;
    const shot = scene.shots?.find(item => item.id === "saved");
    if (!shot) throw new Error("저장한 구도가 없습니다.");
    expect(shot.output).toEqual({ exportAspectRatio: 9 / 16 });
    expect(applyStudioBg3dShot(projectMarkedFraming(scene, [shot.id]), shot.id)?.output.exportAspectRatio).toBe(9 / 16);
    expect(f.drawImage).toHaveBeenCalledExactlyOnceWith(f.source, 530, 0, 540, 960, 0, 0, 144, 256);
    expect(f.result.current.images).toMatchObject([{ shotId: stageFramingPreviewKey(shot, 16 / 9), width: 144, height: 256 }]);
    expect(f.urls.revoke).not.toHaveBeenCalled();
  });

  it("비율을 지정하지 않은 부분 구도는 표시 컷 PNG와 같은 원고 비율로 자르고 비율을 바꾼 뒤에만 새 사진을 만든다", () => {
    const f = setup(undefined, "inherit");
    f.source.width = 1600;
    f.source.height = 960;
    f.setRatio(9 / 16);
    const scene = f.input.sceneRef.current.document;
    const shot = scene.shots?.find(item => item.id === "saved");
    if (!shot) throw new Error("저장한 카메라가 없습니다.");
    expect(applyStudioBg3dShot(projectMarkedFraming(scene, [shot.id]), shot.id)?.output.exportAspectRatio).toBe(9 / 16);
    f.save(); f.draw(); f.finish();
    expect(Object.keys(shot).sort()).toEqual(["camera", "id", "name"]);
    expect(f.drawImage).toHaveBeenCalledExactlyOnceWith(f.source, 530, 0, 540, 960, 0, 0, 144, 256);
    expect(f.result.current.images).toMatchObject([{ shotId: stageFramingPreviewKey(shot, 9 / 16), width: 144, height: 256 }]);
    // 배치 촬영 중 다른 컷이 쓰는 임시 비율은 무시한다.
    f.setRatio(16 / 9, true);
    f.setRatio(9 / 16);
    expect(f.urls.revoke).not.toHaveBeenCalled();
    f.setRatio(16 / 9);
    expect(f.urls.revoke).toHaveBeenCalledExactlyOnceWith("blob:framing");
    expect(f.result.current.images).toEqual([]);
    f.draw();
    expect(f.encode).toHaveBeenCalledOnce();
    f.save(); f.draw(); f.finish(1);
    expect(f.drawImage).toHaveBeenLastCalledWith(f.source, 0, 30, 1600, 900, 0, 0, 256, 144);
    expect(f.result.current.images).toMatchObject([{ shotId: stageFramingPreviewKey(shot, 16 / 9), width: 256, height: 144 }]);
    expect(f.fixture.captures).toEqual([]);
  });

  it("컷에 자동 비율을 명시하면 원고의 세로 비율을 상속하지 않고 화면 전체를 남긴다", () => {
    const f = setup();
    f.source.width = 1600;
    f.source.height = 960;
    const { document } = f.scene;
    f.replaceDocument({ ...document, output: { ...document.output, exportAspectRatio: 9 / 16 },
      shots: document.shots?.map(item => item.id === "saved" ? { ...item, output: { exportAspectRatio: null } } : item) });
    const projected = projectMarkedFraming(f.input.sceneRef.current.document, ["saved"]);
    expect(applyStudioBg3dShot(projected, "saved")?.output).not.toHaveProperty("exportAspectRatio");
    f.save(); f.draw(); f.finish();
    expect(f.drawImage).toHaveBeenCalledExactlyOnceWith(f.source, 0, 0, 256, 154);
    f.setRatio(1);
    expect(f.result.current.images).toHaveLength(1);
  });

  it("원고 비율을 따르는 구도를 다시 열 때 이전 인코딩과 아직 적용되지 않은 카메라를 무시한다", () => {
    const f = setup(undefined, "inherit");
    f.setRatio(9 / 16);
    f.save(); f.draw();
    f.setRatio(16 / 9);
    f.save(); f.draw();
    f.finish();
    expect(f.urls.create).not.toHaveBeenCalled();
    f.finish(1);
    expect(f.result.current.images).toMatchObject([{ width: 256, height: 144 }]);
    const { document } = f.input.sceneRef.current;
    f.replaceDocument({ ...document, shots: document.shots?.map(shot => shot.id === "saved"
      ? { ...shot, camera: { ...shot.camera, fovDegrees: document.camera.fovDegrees + 1 } } : shot) });
    f.save(); f.draw();
    expect(f.result.current.images).toEqual([]);
    expect(f.encode).toHaveBeenCalledTimes(2);
  });

  it("대화 구도 한 장을 저장한 세로 비율로 잘라 축소하며 추가 렌더를 요청하지 않는다", () => {
    const f = setup("ready");
    f.source.width = 1600;
    f.source.height = 960;
    f.setRatio(16 / 9);
    f.save(); f.draw(); f.finish();
    expect(f.drawImage).toHaveBeenCalledExactlyOnceWith(f.source, 530, 0, 540, 960, 0, 0, 144, 256);
    f.setRatio(1);
    expect(f.result.current.images).toMatchObject([{ width: 144, height: 256 }]);
    expect(f.fixture.captures).toEqual([]);
  });

  it("구도와 비율이 그대로여도 대화 상대를 교체하면 이전 배역의 사진은 비운다", () => {
    const f = setup("ready");
    f.save(); f.draw(); f.finish();
    expect(f.result.current.images).toHaveLength(1);
    const { document } = f.scene;
    f.replaceDocument({
      ...document, shots: document.shots?.map(shot => !shot.dialogue ? shot : {
        ...shot, dialogue: { ...shot.dialogue, actorKeys: ["c", "b"] as const },
      }),
    });
    expect(f.result.current.images).toEqual([]);
    expect(f.urls.revoke).toHaveBeenCalledExactlyOnceWith("blob:framing");
  });

  it("작은 뷰의 세로 미리보기는 원본보다 크게 확대하지 않는다", () => {
    const f = setup("ready");
    f.source.width = 334;
    f.source.height = 254;
    f.save(); f.draw(); f.finish();
    expect(f.result.current.images).toMatchObject([{ width: 143, height: 254 }]);
    expect(f.fixture.captures).toEqual([]);
  });

  it("배역을 바꾼 뒤 늦게 그린 화면은 별도 인코딩 시간 안에 한 번만 게시한다", () => {
    vi.useFakeTimers();
    const f = setup("ready");
    f.source.width = 334;
    f.source.height = 255;
    f.save();
    act(() => { vi.advanceTimersByTime(2_800); });
    f.draw();
    act(() => { vi.advanceTimersByTime(6_000); });
    f.draw();
    f.finish();
    expect(f.encode).toHaveBeenCalledOnce();
    expect(f.result.current.images).toMatchObject([{ width: 143, height: 255 }]);
    expect(f.result.current.copyFrame).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["대기", "인코딩"])("%s 도중 탭을 닫으면 지연된 그림을 올리지 않는다", phase => {
    vi.useFakeTimers();
    const f = setup();
    f.save();
    const previous = f.result.current.copyFrame;
    if (phase === "인코딩") f.draw();
    const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(f.result.current.copyFrame).toBeUndefined();
    f.save();
    expect(f.result.current.copyFrame).toBeUndefined();
    visibility.mockReturnValue(false);
    act(() => { previous?.(f.source, f.fixture.readCamera()); });
    f.finish();
    expect(f.urls.create).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("다른 화자를 보고 있으면 구도 사진으로 남기지 않는다", () => {
    const f = setup("stale");
    f.save(); f.draw();
    expect(f.drawImage).not.toHaveBeenCalled();
    expect(f.encode).not.toHaveBeenCalled();
  });

  it.each([0, 2_000])("카메라 정본보다 화면이 %dms 늦게 갱신돼도 같은 구도의 사진을 한 번만 만든다", delay => {
    vi.useFakeTimers();
    const f = setup("ready");
    const document = { ...f.scene.document }, revision = f.scene.revision + 1;
    f.input.sceneRef.current = { ...f.scene, document, revision };
    f.save();
    expect(f.result.current.copyFrame).toBeUndefined();
    if (delay) act(() => { vi.advanceTimersByTime(delay); });
    f.rerender({ ...f.input, document, revision });
    f.draw(); f.draw(); f.finish();
    expect(f.encode).toHaveBeenCalledOnce();
    expect(f.result.current.images).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("정본과 화면이 다른 동안에도 최초 프레임의 대기 기한을 새로 시작하지 않는다", () => {
    vi.useFakeTimers();
    const f = setup("ready");
    const document = { ...f.scene.document }, revision = f.scene.revision + 1;
    f.input.sceneRef.current = { ...f.scene, document, revision };
    f.save();
    act(() => { vi.advanceTimersByTime(6_000); });
    f.rerender({ ...f.input, document, revision });
    act(() => { vi.advanceTimersByTime(2_100); });
    f.draw();
    expect(f.result.current.copyFrame).toBeUndefined();
    expect(f.encode).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["다른 문서", "더 최신 화면", "촬영 시작"])("인코딩 중 %s 상태로 바뀌면 이전 사진을 폐기한다", change => {
    vi.useFakeTimers();
    const f = setup("ready");
    f.save(); f.draw();
    expect(f.encode).toHaveBeenCalledOnce();
    f.rerender({
      ...f.input,
      document: change === "다른 문서" ? { ...f.scene.document } : f.scene.document,
      revision: f.scene.revision + Number(change === "더 최신 화면"),
      busy: change === "촬영 시작",
    });
    f.finish();
    act(() => { vi.advanceTimersByTime(1); });
    expect(f.urls.create).not.toHaveBeenCalled();
    expect(f.result.current.copyFrame).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("대화 컷을 열고 렌즈가 늦게 바뀌면 목표 시점이 그려질 때만 한 번 복사한다", () => {
    vi.useFakeTimers();
    const f = setup("ready"), viewport = f.input.viewportRef.current, target = f.fixture.readView();
    if (!viewport) throw new Error("테스트 뷰포트가 없습니다.");
    viewport.applyView({ ...target, fovDegrees: target.fovDegrees + 10 });
    f.save();
    expect(f.result.current.copyFrame?.(f.source, f.fixture.readCamera())).toBe("retry");
    expect(f.drawImage).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(6_000); });
    viewport.applyView(target);
    f.draw(); f.draw(); f.finish();
    expect(f.drawImage).toHaveBeenCalledOnce();
    expect(f.encode).toHaveBeenCalledOnce();
    expect(f.result.current.images).toMatchObject([{ width: 144, height: 256 }]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("원근에서 평행으로 전환할 때 교체된 뷰포트와 실제로 그린 카메라를 확인한 뒤 복사한다", () => {
    const f = setup(), before = f.fixture.readCamera();
    const camera = { ...f.scene.document.camera, projection: "orthographic" as const, orthographicHeight: 5, fovDegrees: 30 };
    const scene = { ...f.scene.document, camera, shots: [{ id: "saved", name: "평행", camera }] };
    f.replaceDocument(scene);
    f.input.pendingCameraRef.current = camera;
    f.save(); f.draw();
    f.fixture.ports.replaceScene({ document: scene });
    const viewport = f.fixture.ports.readViewport(), capture = f.fixture.ports.readCapture();
    if (!viewport || !capture.adapter) throw new Error("교체된 뷰포트가 없습니다.");
    viewport.applyView({ ...camera, fovDegrees: 50 });
    f.input.viewportRef.current = viewport;
    f.input.captureRef.current = { camera: capture.camera, adapter: { ...capture.adapter } };
    f.draw();
    f.input.pendingCameraRef.current = null;
    expect(f.result.current.copyFrame?.(f.source, before)).toBe("retry");
    expect(f.drawImage).not.toHaveBeenCalled();
    f.draw(); f.finish();
    expect(f.encode).toHaveBeenCalledOnce();
    expect(f.result.current.images).toHaveLength(1);
  });

  it.each(["세션", "문서", "버전", "촬영"] as const)("시점 대기 중 %s 변경 시 다음 프레임도 폐기한다", change => {
    vi.useFakeTimers();
    const f = setup();
    f.input.pendingCameraRef.current = f.scene.document.camera;
    f.save(); f.draw();
    if (change === "세션") f.input.sessionRef.current = { epoch: 2 };
    if (change === "문서") f.input.sceneRef.current = { ...f.scene, document: { ...f.scene.document } };
    if (change === "버전") f.input.sceneRef.current = { ...f.scene, revision: f.scene.revision + 1 };
    if (change === "촬영") f.input.captureInFlightRef.current = true;
    f.input.pendingCameraRef.current = null;
    f.draw();
    expect(f.result.current.copyFrame).toBeUndefined();
    expect(f.drawImage).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("시점이 끝내 맞지 않으면 처음 정한 기한에 재요청을 종료한다", () => {
    vi.useFakeTimers();
    const f = setup();
    const camera = f.fixture.readCamera(), x = camera.position.x;
    camera.position.x += 1;
    f.save(); f.draw();
    act(() => { vi.advanceTimersByTime(7_000); });
    f.draw();
    act(() => { vi.advanceTimersByTime(1_100); });
    camera.position.x = x;
    f.draw();
    expect(f.result.current.copyFrame).toBeUndefined();
    expect(f.encode).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("첫 프레임 기한을 넘겨 인코딩해도 한 번만 복사하고 같은 구도에 표시한다", () => {
    vi.useFakeTimers();
    const f = setup();
    f.save(); f.draw();
    act(() => { vi.advanceTimersByTime(9_000); });
    f.draw();
    f.finish();
    expect(f.encode).toHaveBeenCalledOnce();
    expect(f.result.current.images).toHaveLength(1);
    expect(f.result.current.copyFrame).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("인코더 응답이 끊기면 대기를 정리하고 늦은 이미지를 무시한다", () => {
    vi.useFakeTimers();
    const f = setup();
    f.save(); f.draw();
    act(() => { vi.advanceTimersByTime(12_100); });
    f.finish();
    expect(f.result.current.copyFrame).toBeUndefined();
    expect(f.urls.create).not.toHaveBeenCalled();
  });

  it.each(["렌즈", "세션", "삭제", "닫기", "카메라", "어댑터", "뷰포트", "투영 전환"] as const)("인코딩 중 %s 변경 시 늦은 이미지가 남지 않는다", change => {
    const f = setup();
    f.save(); f.draw();
    expect(f.encode).toHaveBeenCalledOnce();
    if (change === "렌즈") f.fixture.readCamera().position.x += 1;
    if (change === "세션") f.rerender({ ...f.input, sessionRef: { current: { epoch: 2 } } });
    if (change === "삭제") f.input.sceneRef.current = { ...f.scene, revision: 2, document: { ...f.scene.document, shots: [] } };
    if (change === "닫기") f.unmount();
    if (change === "카메라") f.input.captureRef.current.camera = f.fixture.readCamera().clone();
    if (change === "어댑터") f.input.captureRef.current.adapter = null;
    if (change === "뷰포트") f.input.viewportRef.current = null;
    if (change === "투영 전환") f.input.pendingCameraRef.current = f.scene.document.camera;
    f.finish();
    expect(f.urls.create).not.toHaveBeenCalled();
  });

  it("보이지 않는 주 뷰와 복사가 차단된 캔버스에서는 요청만 정리한다", () => {
    vi.useFakeTimers();
    const f = setup();
    f.save();
    act(() => { vi.advanceTimersByTime(8_100); });
    expect(f.result.current.copyFrame).toBeUndefined();
    f.drawImage.mockImplementationOnce(() => { throw new DOMException("SecurityError"); });
    f.save(); f.draw();
    expect(f.result.current.copyFrame).toBeUndefined();
    expect(f.urls.create).not.toHaveBeenCalled();
    expect(f.input.sceneRef.current).toBe(f.scene);
  });
});
