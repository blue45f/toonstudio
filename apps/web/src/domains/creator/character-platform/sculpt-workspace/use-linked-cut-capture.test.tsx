// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";

import { restorePerspectiveCamera } from "../../vrm/StudioVrmPoserTypes";
import { createStudioVrmDetailCamera } from "../../vrm/studio-vrm-detail-camera";
import { createDefaultStudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import { createEmptyCharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink-schema";
import { fixtureDocument } from "../project/character-project.test-fixture";
import {
  characterSurfaceTopologyRevision, disposeCharacterSurfaceInkGroup, rebuildCharacterSurfaceInkGroup,
} from "../surface-ink/character-surface-ink-three-mesh";
import { useLinkedCutCapture } from "./use-linked-cut-capture";

const FRAME_MS = 16;
const load = vi.hoisted(() => vi.fn());
vi.mock("../document/character-document-repository", () => ({
  getCharacterDocumentV3Repository: () => ({ load }),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), FRAME_MS));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
  load.mockReset();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

function fixture(surfaceInk = createEmptyCharacterSurfaceInkDocument(), root = new Group()) {
  const scene = { ...createDefaultStudioVrmSceneDocument(), characterDocumentId: "actor" };
  const actor = { documentId: "actor", revision: 4, model: { assetId: "sample" }, surfaceInk };
  const wardrobeState: Record<string, { itemId: string }> = { hair: { itemId: "hair:short" } };
  const unsupported: string[] = [];
  const glasses = { uid: "p1", propId: "glasses", position: [0, 0, 0] };
  const h = {
    vrm: { scene: root }, status: "ready", error: "",
    captureRef: { current: { gl: {}, camera: {}, scene: { getObjectById: () => root } } },
    captureVisualAuthorityRef: { current: { identity: "restored" } },
    viewportApiRef: { current: { readCamera: vi.fn<() => typeof scene.camera | null>(() => scene.camera) } },
    handleLinkedCutInsert: vi.fn(),
    vrmPropItems: [glasses], wardrobeState, wardrobeAutoHide: true,
    costumeState: { hidden: [], recolor: { jacket: "#555555" } },
  };
  const session = { document: actor, documentSession: {} };
  const controller = {
    authoring: { hydrated: true, authority: { getSnapshot: () => ({ document: session.document }),
      get documentSession() { return session.documentSession; } }, snapshot: {} },
    binding: { busyReason: null }, hostRuntime: { unsupported, error: "", pending: false },
    poseRuntime: { runtimeError: "", pending: false },
  };
  const request = { documentId: "actor", revision: 4, onFailure: vi.fn() };
  const props = { request, documentId: "actor", scene, src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAgAAAAEA", h, controller };
  load.mockResolvedValue(actor);
  const view = renderHook(() => useLinkedCutCapture(props as unknown as Parameters<typeof useLinkedCutCapture>[0]));
  function mountAttachments() {
    view.result.current.onLinkedCutPropStatus("p1", "glasses", "ready");
    view.result.current.onLinkedCutWardrobeStatus("hair", "hair:short", "ready");
  }
  return { view, h, actor, scene, request, mountAttachments, session, controller, glasses };
}

describe("mounted sequential linked-cut capture", () => {
  it.each([
    "편집 세션", "문서", "카메라", "모델", "계정", "소품 해제", "의상 해제", "원래 옷 표시", "원래 옷 색", "촬영 설정",
    "모델 적용 오류", "자세 적용 오류", "지원하지 않는 표면", "모델 복원 대기", "자세 복원 대기",
  ])("정본 대기 중 %s 변경 뒤에는 같은 수정 번호의 PNG도 거절한다", async changed => {
    const { view, h, actor, mountAttachments, session, controller } = fixture();
    mountAttachments();
    act(() => { vi.advanceTimersByTime(32); });
    const pending = Promise.withResolvers<typeof actor>();
    load.mockReturnValueOnce(pending.promise);
    const checking = view.result.current.admitOutput();
    expect(await view.result.current.admitOutput()).toBe(false);
    expect(load).toHaveBeenCalledOnce();
    if (changed === "편집 세션") session.documentSession = {};
    if (changed === "문서") session.document = { ...actor };
    if (changed === "카메라") h.captureRef.current.camera = {};
    if (changed === "모델") h.vrm = { ...h.vrm };
    if (changed === "소품 해제") h.vrmPropItems.length = 0;
    if (changed === "의상 해제") h.wardrobeState = {};
    if (changed === "원래 옷 표시") h.wardrobeAutoHide = false;
    if (changed === "원래 옷 색") h.costumeState.recolor.jacket = "#334455";
    if (changed === "촬영 설정") h.captureVisualAuthorityRef.current = { identity: "changed" };
    if (changed === "모델 적용 오류") controller.hostRuntime.error = "모델 적용 실패";
    if (changed === "자세 적용 오류") controller.poseRuntime.runtimeError = "자세 적용 실패";
    if (changed === "지원하지 않는 표면") controller.hostRuntime.unsupported.push("외부 텍스처 atlas");
    if (changed === "모델 복원 대기") controller.hostRuntime.pending = true;
    if (changed === "자세 복원 대기") controller.poseRuntime.pending = true;
    if (changed === "계정") {
      const account = useApp.getState();
      vi.spyOn(useApp, "getState").mockReturnValue({ ...account, authGeneration: account.authGeneration + 1 });
    }
    pending.resolve(actor);
    expect(await checking).toBe(false);
  });

  it.each(["소품 위치", "옷 무늬"])("인코딩 중 같은 장착 ID의 %s 값이 바뀌면 정본 조회 전에 거절한다", async changed => {
    const { view, h, mountAttachments, glasses } = fixture();
    const image = { dataUrl: "data:image/png;base64,AA==" };
    const outer = { itemId: "jacket", regions: { body: { pattern: { kind: "image", image } } } };
    h.wardrobeState.outer = outer;
    mountAttachments();
    view.result.current.onLinkedCutWardrobeStatus("outer", outer.itemId, "ready");
    act(() => { vi.advanceTimersByTime(32); });
    expect(h.handleLinkedCutInsert).toHaveBeenCalledOnce();
    if (changed === "소품 위치") glasses.position[0] = 0.1;
    if (changed === "옷 무늬") image.dataUrl = "data:image/png;base64,AQ==";
    expect(await view.result.current.admitOutput()).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it("장착 값과 촬영 설정이 같으면 객체를 다시 만든 뒤에도 승인한다", async () => {
    const { view, h, mountAttachments } = fixture();
    mountAttachments();
    act(() => { vi.advanceTimersByTime(32); });
    h.vrmPropItems = [{ position: [0, 0, 0], propId: "glasses", uid: "p1" }];
    h.wardrobeState = { hair: { itemId: "hair:short" } };
    h.captureVisualAuthorityRef.current = { identity: "restored" };
    view.rerender();
    expect(await view.result.current.admitOutput()).toBe(true);
    expect(load).toHaveBeenCalledOnce();
  });

  it("장착 확인 중 계정이 바뀌면 새 계정으로 다시 촬영하지 않는다", () => {
    const { request, h, mountAttachments } = fixture();
    const account = useApp.getState();
    vi.spyOn(useApp, "getState").mockReturnValue({ ...account, authGeneration: account.authGeneration + 1 });
    mountAttachments();
    act(() => { vi.advanceTimersByTime(64); });
    expect(request.onFailure).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("계정"));
    expect(h.handleLinkedCutInsert).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it("펜선을 장착한 컷만 새로 그리며, 인코딩 도중 리본이 사라지면 갱신을 취소한다", async () => {
    const root = new Group();
    root.name = "Root";
    const body = new Mesh(new BoxGeometry());
    body.name = "Body";
    root.add(body);
    const topologyRevision = characterSurfaceTopologyRevision("sample", body);
    const { surfaceInk } = fixtureDocument("sample");
    const drawing = { ...surfaceInk, layers: surfaceInk.layers.map(layer => ({
      ...layer, strokes: layer.strokes.map(stroke => ({
        ...stroke, topologyRevision, anchors: stroke.anchors.map((point, triangleIndex) => ({ ...point, topologyRevision, triangleIndex })),
      })),
    })) };
    const group = rebuildCharacterSurfaceInkGroup(root, drawing);
    const { view, h, mountAttachments } = fixture(drawing, root);
    mountAttachments();
    act(() => { vi.advanceTimersByTime(32); });
    expect(h.handleLinkedCutInsert).toHaveBeenCalledOnce();
    expect(await view.result.current.admitOutput()).toBe(true);
    disposeCharacterSurfaceInkGroup(group);
    expect(await view.result.current.admitOutput()).toBe(false);
    view.unmount();
    const missing = fixture(drawing, root);
    missing.mountAttachments();
    act(() => { vi.advanceTimersByTime(32); });
    expect(missing.h.handleLinkedCutInsert).not.toHaveBeenCalled();
    expect(missing.request.onFailure).toHaveBeenCalledWith(expect.stringContaining("3D 펜선"));
  });

  it("waits for the restored camera and both attachment receipts before dispatching the real capture", async () => {
    const { view, h, scene, request } = fixture();
    const { readCamera } = h.viewportApiRef.current;
    function expectWaiting(frames: number) {
      act(() => { vi.advanceTimersByTime(frames * FRAME_MS); });
      expect(h.handleLinkedCutInsert).not.toHaveBeenCalled();
      expect(request.onFailure).not.toHaveBeenCalled();
    }

    expectWaiting(4);
    view.result.current.onLinkedCutPropStatus("p1", "glasses", "ready");
    expectWaiting(2);
    readCamera.mockReturnValue(null);
    view.result.current.onLinkedCutWardrobeStatus("hair", "hair:short", "ready");
    expectWaiting(4);

    // 장착이 끝나도 저장 시점과 연속 두 프레임 일치해야 한다. 도중에 화각이 바뀌면 다시 센다.
    readCamera.mockReturnValue(scene.camera);
    expectWaiting(1);
    readCamera.mockReturnValue({ ...scene.camera, fovDegrees: scene.camera.fovDegrees + 1 });
    expectWaiting(4);
    readCamera.mockReturnValue(scene.camera);
    expectWaiting(1);
    act(() => { vi.advanceTimersByTime(FRAME_MS); });
    expect(h.handleLinkedCutInsert).toHaveBeenCalledTimes(1);
    expect(h.handleLinkedCutInsert).toHaveBeenCalledWith({ source: scene, pixels: { width: 512, height: 256 } });
    expect(await view.result.current.admitOutput()).toBe(true);
    view.result.current.onLinkedCutPropStatus("p1", "glasses", "detached");
    expect(await view.result.current.admitOutput()).toBe(false);
  });
  it("captures only after a real perspective camera returns to the saved view for two frames", async () => {
    // 모의 값이 아니라 실제 three.js 카메라를 저장값으로 복원했을 때도 비교 기준을 통과하는지 확인한다.
    const { view, h, scene, request, mountAttachments } = fixture();
    const camera = new PerspectiveCamera();
    const orbit = { target: new Vector3() };
    const invalidate = vi.fn();
    const viewport = createStudioVrmDetailCamera(camera, orbit, null, invalidate);
    h.viewportApiRef.current.readCamera.mockImplementation(() => viewport.readCamera() as typeof scene.camera | null);
    const restoreCamera = () => restorePerspectiveCamera(camera, orbit, scene.camera, invalidate);
    const moveCamera = () => { camera.position.x += 1; camera.updateMatrixWorld(); };
    function expectWaiting(frames: number) {
      act(() => { vi.advanceTimersByTime(frames * FRAME_MS); });
      expect(h.handleLinkedCutInsert).not.toHaveBeenCalled();
      expect(request.onFailure).not.toHaveBeenCalled();
    }

    restoreCamera();
    moveCamera();
    mountAttachments();
    expectWaiting(4);
    restoreCamera();
    expectWaiting(1);
    moveCamera();
    expectWaiting(1);
    restoreCamera();
    expectWaiting(1);
    act(() => { vi.advanceTimersByTime(FRAME_MS); });
    expect(h.handleLinkedCutInsert).toHaveBeenCalledTimes(1);
    expect(await view.result.current.admitOutput()).toBe(true);
  });
  it("rejects an edit during PNG encoding or a job unmounted during repository validation", async () => {
    const { view, actor, request, mountAttachments } = fixture();
    mountAttachments();
    act(() => { vi.advanceTimersByTime(32); });
    load.mockResolvedValueOnce({ ...actor, revision: 5 });
    expect(await view.result.current.admitOutput()).toBe(false);
    let finish!: (value: typeof actor) => void;
    load.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const late = view.result.current.admitOutput();
    view.unmount();
    finish(actor);
    expect(await late).toBe(false);
    expect(request.onFailure).not.toHaveBeenCalled();
  });
  it("waits through a temporarily unavailable one-point glasses attachment and admits its applied frame", async () => {
    const { view, h, mountAttachments, request } = fixture();
    mountAttachments();
    view.result.current.onLinkedCutPropStatus("p1", "glasses", "unavailable");
    act(() => { vi.advanceTimersByTime(64); });
    expect(h.handleLinkedCutInsert).not.toHaveBeenCalled();
    view.result.current.onLinkedCutPropStatus("p1", "glasses", "ready");
    act(() => { vi.advanceTimersByTime(32); });
    expect(h.handleLinkedCutInsert).toHaveBeenCalledTimes(1);
    expect(await view.result.current.admitOutput()).toBe(true);
    expect(request.onFailure).not.toHaveBeenCalled();
  });
  it("preserves pixels when an expected GLB cannot load and names the failed instance", async () => {
    const { view, h, request } = fixture();
    view.result.current.onLinkedCutPropStatus("p1", "glasses", "unavailable", "asset-load-failed");
    act(() => { vi.advanceTimersByTime(64); });
    expect(request.onFailure).toHaveBeenCalledTimes(1);
    expect(request.onFailure).toHaveBeenCalledWith("소품 glasses (p1) 3D 파일을 불러오지 못해 기존 컷을 보존했어요.");
    expect(h.handleLinkedCutInsert).not.toHaveBeenCalled();
    expect(await view.result.current.admitOutput()).toBe(false);
  });
  it("keeps a cut with missing attachments and reports failure only once", () => {
    const { h, request } = fixture();
    act(() => { vi.advanceTimersByTime(60_016); });
    expect(h.handleLinkedCutInsert).not.toHaveBeenCalled();
    expect(request.onFailure).toHaveBeenCalledTimes(1);
    expect(request.onFailure).toHaveBeenCalledWith(expect.stringContaining("소품 glasses (p1) 장착 확인 대기"));
  });
});
