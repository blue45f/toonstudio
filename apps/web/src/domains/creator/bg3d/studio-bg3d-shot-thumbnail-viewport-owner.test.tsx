// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { OrthographicCamera, PerspectiveCamera } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BgViewportController } from "./StudioBg3dSceneNodes";
import { captureStudioBg3dShotThumbnails, type StudioBg3dShotThumbnailCapturePorts } from "./studio-bg3d-shot-thumbnail-capture";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { acquireStudioBg3dCaptureEnvironmentReceipt, publishStudioBg3dCaptureEnvironment } from "./studio-bg3d-capture-environment-receipt";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import type { BgViewportApi } from "./studio-bg3d-camera-application";
import type { StudioBg3dShotThumbnailArtifact } from "./studio-bg3d-shot-thumbnail-cache";

interface PortalState {
  camera: PerspectiveCamera | OrthographicCamera;
  controls: OrbitControls;
  size: { width: number; height: number; top: number; left: number };
}
const portal = vi.hoisted(() => ({ read: (): PortalState => { throw new Error("실제 카메라 포털이 필요해요."); } }));
vi.mock("@react-three/fiber", () => ({
  useThree: (select: (state: PortalState) => unknown) => select(portal.read()),
  useFrame: vi.fn(),
}));
const disposers: (() => void)[] = [];
afterEach(() => { cleanup(); for (const dispose of disposers.splice(0)) dispose(); vi.restoreAllMocks(); });

function mountedThumbnail() {
  const fixture = createShotThumbnailFixture(), camera = fixture.readCamera();
  const controls = new OrbitControls(camera, document.createElement("div"));
  disposers.push(() => controls.dispose());
  const state: PortalState = { camera, controls, size: { width: 1600, height: 900, top: 0, left: 0 } };
  portal.read = () => state;
  const viewport: { current: BgViewportApi | null } = { current: null };
  const ready = vi.fn((api: BgViewportApi | null) => { viewport.current = api; });
  const mounted = render(<BgViewportController onReady={ready} />);
  const readViewport = () => {
    if (!viewport.current) throw new Error("실제 viewport API가 준비되지 않았어요.");
    return viewport.current;
  };
  expect(readViewport().applyView(fixture.original.document.camera)).toBe(true);
  const adapter = fixture.ports.readCapture().adapter;
  if (!adapter) throw new Error("캡처 adapter가 준비되지 않았어요.");
  const environmentScene = {}, renderer = {};
  const publish = () => {
    const source = fixture.ports.readScene().document;
    const quality = resolveStudioBg3dDeviceQuality({ document: source, mode: "capture", signals: fixture.ports.deviceSignals });
    return publishStudioBg3dCaptureEnvironment(environmentScene, renderer, {
      fingerprint: createStudioBg3dCaptureDocumentEnvironmentFingerprint(source, quality.profile),
      ready: Promise.resolve(true), isApplied: () => true,
    });
  };
  let publication = publish();
  disposers.push(() => publication.dispose());
  registerStudioBg3dCaptureEnvironmentAdapter(adapter,
    options => acquireStudioBg3dCaptureEnvironmentReceipt(environmentScene, renderer, options));
  const repaint = () => act(() => mounted.rerender(<BgViewportController onReady={ready} />));
  const ports: StudioBg3dShotThumbnailCapturePorts = {
    ...fixture.ports,
    readViewport,
    readCapture: () => ({ adapter, camera: state.camera }),
    replaceScene(mutation) {
      const next = fixture.ports.replaceScene(mutation);
      publication.dispose(); publication = publish(); return next;
    },
    async waitForPaintFrame() {
      // Drei View/Fiber Portal은 실제 카메라가 같아도 root 갱신마다 size를 새 객체로 게시한다.
      state.size = { ...state.size }; repaint();
    },
  };
  const artifacts: StudioBg3dShotThumbnailArtifact[] = [];
  const input = { ports, shotIds: ["portrait"], signal: new AbortController().signal,
    onProgress: vi.fn(), stage: (artifact: StudioBg3dShotThumbnailArtifact) => artifacts.push(artifact) };
  return { fixture, state, ready, readViewport, repaint, adapter, artifacts, input };
}

describe("실제 viewport controller와 컷 썸네일의 카메라 소유권", () => {
  it("같은 크기의 포털 재게시 동안 실제 컷을 촬영하고 같은 API로 원래 구도를 복원한다", async () => {
    const r = mountedThumbnail(), api = r.readViewport(), before = api.readView();
    const camera = r.state.camera, projection = camera.projectionMatrix.clone();
    await expect(captureStudioBg3dShotThumbnails(r.input)).resolves.toMatchObject({ completed: 1 });
    expect(r.fixture.captures).toHaveLength(1); expect(r.artifacts).toHaveLength(1);
    expect(r.artifacts[0]).toMatchObject({ shotId: "portrait", width: 144, height: 256 });
    expect(r.readViewport()).toBe(api); expect(r.state.camera).toBe(camera);
    expect(api.readView()).toEqual(before); expect(camera.projectionMatrix.equals(projection)).toBe(true);
    expect(r.fixture.ports.readScene().document).toBe(r.fixture.original.document);
    expect(r.ready).toHaveBeenCalledOnce(); expect(r.fixture.release).toHaveBeenCalledOnce();
  });

  it("API를 재발행하지 않아도 실제 변경된 포털 크기를 다음 구도 적용에 사용한다", () => {
    const r = mountedThumbnail(), camera = new OrthographicCamera();
    const controls = new OrbitControls(camera, document.createElement("div"));
    disposers.push(() => controls.dispose()); r.state.camera = camera; r.state.controls = controls; r.repaint();
    const api = r.readViewport(), readyCount = r.ready.mock.calls.length;
    const view = { ...r.fixture.original.document.camera, projection: "orthographic" as const, orthographicHeight: 8 };
    expect(api.applyView(view)).toBe(true); expect(camera.right - camera.left).toBeCloseTo(8 * 16 / 9, 10);
    r.state.size = { ...r.state.size, width: 400, height: 800 }; r.repaint();
    expect(r.readViewport()).toBe(api); expect(api.readFramingState()?.viewportAspect).toBe(0.5);
    expect(api.applyView(view)).toBe(true);
    expect(camera.right - camera.left).toBe(4); expect(camera.top - camera.bottom).toBe(8);
    expect(r.ready).toHaveBeenCalledTimes(readyCount);
  });

  it.each(["camera", "controls"] as const)("실제 %s 소유자가 바뀌면 새 API를 발행하고 진행 중 결과와 이전 구도 복원을 차단한다", async owner => {
    const r = mountedThumbnail(), originalApi = r.readViewport();
    let settle: (() => void) | undefined;
    const submitted = new Promise<void>(resolve => { settle = resolve; });
    const capture = r.adapter.capture;
    const captureSpy = vi.spyOn(r.adapter, "capture").mockImplementation(async request => {
      const raster = await capture(request); await submitted; return raster;
    });
    const pending = captureStudioBg3dShotThumbnails(r.input);
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    try {
      await vi.waitFor(() => expect(captureSpy).toHaveBeenCalledOnce());
      if (owner === "camera") r.state.camera = new PerspectiveCamera(65, 16 / 9, 0.1, 100);
      r.state.controls = new OrbitControls(r.state.camera, document.createElement("div"));
      const replacement = r.state.controls; disposers.push(() => replacement.dispose()); r.repaint();
      const nextApi = r.readViewport(); expect(nextApi).not.toBe(originalApi);
      expect(nextApi.applyView({ ...r.fixture.original.document.camera, position: [8, 4, 2], fovDegrees: 65,
        lensShift: [-0.2, 0.25] })).toBe(true);
      const nextView = nextApi.readView(), nextProjection = r.state.camera.projectionMatrix.clone();
      expect(r.fixture.release).not.toHaveBeenCalled(); settle?.(); await rejected;
      expect(nextApi.readView()).toEqual(nextView); expect(r.state.camera.projectionMatrix.equals(nextProjection)).toBe(true);
      expect(r.artifacts).toHaveLength(0); expect(r.fixture.release).toHaveBeenCalledOnce();
    } finally { settle?.(); await pending.catch((cause: unknown) => cause); }
  });
});
