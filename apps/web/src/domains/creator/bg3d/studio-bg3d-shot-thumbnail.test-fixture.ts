import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { vi } from "vitest";
import { applyStudioBg3dViewToThreeCamera, type BgViewportApi } from "./studio-bg3d-camera-application";
import { STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, type StudioBg3dCaptureAdapter, type StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import { createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dSceneDocument, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { acquireStudioBg3dSharedCharacterCaptureAuthorityLease, verifyStudioBg3dSharedCharacterCaptureAuthorityLease, type StudioBg3dSharedCharacterCaptureAuthorityInput } from "./studio-bg3d-shared-character-capture-authority";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import type { StudioBg3dShotThumbnailCapturePorts, StudioBg3dShotThumbnailPresentation } from "./studio-bg3d-shot-thumbnail-capture";
import type { BgPrimitive } from "../studio-background-3d-primitives";

export function thumbnailScene(): StudioBg3dSceneDocument {
  const base = createDefaultStudioBg3dSceneDocument();
  return normalizeStudioBg3dSceneDocument({ ...base, camera: { ...base.camera, lensShift: [0.12, -0.08], zoom: 1.2 },
    nodes: [{ id: "box", name: "상자", kind: "primitive", primitiveKind: "box", color: "#00aa66",
      transform: { position: [0, 0.5, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, visible: true, locked: false, castsShadow: true, receivesShadow: true }],
    shots: [
      { id: "portrait", name: "세로 컷", camera: { ...base.camera, position: [4, 3, 6], lensShift: [0.12, -0.08], zoom: 1.1 }, output: { exportAspectRatio: 9 / 16 } },
      { id: "wide", name: "직교 컷", camera: { ...base.camera, projection: "orthographic", position: [3, 4, 7], orthographicHeight: 5, lensShift: [-0.1, 0.05], zoom: 1.4 },
        output: { exportAspectRatio: 2 }, nodeVisibility: [{ nodeId: "box", visible: false }] },
    ],
  });
}

export function createShotThumbnailFixture() {
  const document = thumbnailScene();
  const primitive: BgPrimitive = { id: "box", kind: "box", position: [0, 0.5, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: "#00aa66", visible: true };
  const original: StudioBg3dCanonicalDocumentSnapshot = { revision: 1, document, primitives: [primitive], customModels: [] };
  let scene = original, view = document.camera, current = true, leased = false, authorityRevision = 1;
  let camera: PerspectiveCamera | OrthographicCamera = new PerspectiveCamera(45, 16 / 9, 0.1, 100);
  const target = new Vector3(), worldPoint = new Vector3(0.35, 0.8, -0.2), presentation: StudioBg3dShotThumbnailPresentation[] = [];
  const captures: { readonly width: number; readonly height: number; readonly projection: string; readonly point: Vector3; readonly uncropped: Vector3; readonly aspect: number; readonly visible: boolean }[] = [];
  let beforeCapture: (() => void) | null = null, encode: ((raster: StudioBg3dCapturedRaster) => Promise<Blob>) | null = null, refuseRestore = false;
  function createViewport(): BgViewportApi {
    return {
      applyView(next) {
        if (refuseRestore && scene.document === original.document) return false;
        const result = applyStudioBg3dViewToThreeCamera(camera, { target, update: () => camera.lookAt(target) }, next, { width: 1600, height: 900 });
        if (result) view = next; return result;
      },
      readView: () => ({ ...view, position: [camera.position.x, camera.position.y, camera.position.z], target: [target.x, target.y, target.z] }),
      readFramingState: () => ({ view, viewportAspect: 16 / 9, ...(camera instanceof OrthographicCamera
        ? { orthographicFrustumAtZoomOne: { width: camera.right - camera.left, height: camera.top - camera.bottom } } : {}) }),
      zoomBy: () => false, applyPreset: () => false, focusOn: () => undefined,
    };
  }
  let viewport = createViewport(); viewport.applyView(view);
  const adapter: StudioBg3dCaptureAdapter = {
    backend: "three-webgl", engineId: "three", engineVersion: "187", implementationRevision: "thumbnail-fixture", graphicsApi: "webgl2", profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
    getSourceSize: () => ({ width: 1600, height: 900 }),
    async capture(request) {
      beforeCapture?.();
      const uncropped = camera.clone(); applyStudioBg3dViewToThreeCamera(uncropped, { target: target.clone(), update: () => uncropped.lookAt(target) }, view, { width: 1600, height: 900 });
      captures.push({ width: request.width, height: request.height, projection: view.projection ?? "perspective",
        point: worldPoint.clone().project(camera), uncropped: worldPoint.clone().project(uncropped),
        aspect: scene.document.output.exportAspectRatio ?? 16 / 9, visible: scene.primitives[0]?.visible !== false });
      const rgba = new Uint8ClampedArray(request.width * request.height * 4), raw = new Uint8ClampedArray(rgba.length);
      for (let index = 0; index < rgba.length; index += 4) { rgba[index + 1] = 170; raw[index] = 120; rgba[index + 3] = 255; raw[index + 3] = 255; }
      return { width: request.width, height: request.height, rgba, unprocessedRgba: raw };
    },
  };
  const authority = (): StudioBg3dSharedCharacterCaptureAuthorityInput => ({ revision: authorityRevision, includeCharactersInCapture: false,
    readinessPhase: "ready", expectedCharacters: [], capturableElementIds: [], previewOnlyElementIds: [], pendingElementIds: [], unavailableElementIds: [] });
  const release = vi.fn(() => { leased = false; });
  const ports: StudioBg3dShotThumbnailCapturePorts = {
    deviceSignals: { cssWidth: 1600, cssHeight: 900, pointer: "fine", deviceMemoryGb: 16, hardwareConcurrency: 8, saveData: false },
    originalLineArtPreview: true, originalBackground: null, pendingCamera: { current: null },
    isCurrent: () => current, readScene: () => scene, readCanonical: () => scene.document,
    replaceScene(mutation) {
      const nextDocument = mutation.document ?? scene.document;
      if ((nextDocument.camera.projection ?? "perspective") !== (scene.document.camera.projection ?? "perspective")) {
        camera = nextDocument.camera.projection === "orthographic" ? new OrthographicCamera(-16 / 9, 16 / 9, 1, -1, 0.1, 100) : new PerspectiveCamera(45, 16 / 9, 0.1, 100);
        viewport = createViewport();
      }
      scene = { document: nextDocument, primitives: mutation.primitives ? [...mutation.primitives] : scene.primitives,
        customModels: mutation.customModels ? [...mutation.customModels] : scene.customModels, revision: scene.revision + 1 };
      return scene;
    },
    readViewport: () => viewport, readCapture: () => ({ adapter, camera }),
    acquireGpuLease: () => { if (leased) return null; leased = true; return { released: Promise.resolve(), release }; },
    acquireCharacterAuthority: () => acquireStudioBg3dSharedCharacterCaptureAuthorityLease(authority()),
    verifyCharacterAuthority: (lease, checkpoint) => verifyStudioBg3dSharedCharacterCaptureAuthorityLease(lease, authority(), checkpoint),
    setPresentation: value => { presentation.push(value); }, waitForPaintFrame: async () => {},
    encode: raster => encode ? encode(raster) : Promise.resolve(new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" })),
  };
  return { ports, original, captures, presentation, release, readCamera: () => camera, readView: () => viewport.readView(),
    setCurrent: (value: boolean) => { current = value; }, setBusy: (value: boolean) => { leased = value; }, isLeased: () => leased,
    changeAuthority: () => { authorityRevision += 1; }, setBeforeCapture: (callback: () => void) => { beforeCapture = callback; },
    setEncode: (callback: (raster: StudioBg3dCapturedRaster) => Promise<Blob>) => { encode = callback; },
    refuseRestore: () => { refuseRestore = true; },
  };
}
