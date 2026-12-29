// @vitest-environment jsdom
import { createRoot, extend } from "@react-three/fiber";
import { act, type ComponentProps, type ReactNode } from "react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { createBg3dFrameTimeStore } from "./bg3d-frame-time-store";
import { StudioBg3dDemandShadowController } from "./StudioBg3dDemandShadowController";
import { BgCustomModelInstanceBatch, BgGroundHelper, BgPrimitiveMesh, BgScaleGuide } from "./StudioBg3dSceneNodes";
import { StudioBg3dStageOrigin, StudioBg3dStagePlane } from "./StudioBg3dStageSurfaces";
import { isStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { STUDIO_BG3D_PHYSICS_PROJECTION_ROOT_USER_DATA_KEY } from "./studio-bg3d-physics-three";
import { StudioBg3dPrimitiveGeometryPool } from "./studio-bg3d-render-optimization";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { prepareStudioBg3dViewShadowMap } from "./studio-bg3d-shadow-dirty";
import type { StudioBg3dPaintCanvas2d, StudioBg3dTexturePaintStroke } from "./studio-bg3d-texture-paint";
import { DEFAULT_BG3D_WALL_CUTAWAY_CONFIG } from "./studio-bg3d-wall-cutaway-runtime";

extend({
  Group: THREE.Group, Mesh: THREE.Mesh, GridHelper: THREE.GridHelper, CircleGeometry: THREE.CircleGeometry,
  LineSegments: THREE.LineSegments, LineBasicMaterial: THREE.LineBasicMaterial,
  PlaneGeometry: THREE.PlaneGeometry, BoxGeometry: THREE.BoxGeometry, SphereGeometry: THREE.SphereGeometry,
  MeshBasicMaterial: THREE.MeshBasicMaterial, MeshStandardMaterial: THREE.MeshStandardMaterial,
});

const noop = () => undefined;
type Host = ComponentProps<typeof StudioBg3dDemandShadowController>["h"];

// 실제 R3F 속성 비교와 프레임 요청을 거친다. GPU에 제출하는 렌더러만 대체한다.
async function mount() {
  const canvas = document.createElement("canvas");
  const root = createRoot(canvas);
  const scene = new THREE.Scene();
  const invalidate = vi.fn();
  const gl = {
    domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, getPixelRatio: () => 1,
    setClearAlpha: noop, setClearColor: noop, getSize: (target: THREE.Vector2) => target.set(100, 100),
    dispose: noop, forceContextLoss: noop, compile: noop, setAnimationLoop: noop,
    shadowMap: { autoUpdate: true, needsUpdate: false, enabled: true, type: THREE.PCFShadowMap },
    xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
    outputColorSpace: THREE.SRGBColorSpace, toneMapping: THREE.NoToneMapping,
  };
  await root.configure({
    gl, scene, shadows: "percentage", frameloop: "never", dpr: 1,
    size: { width: 100, height: 100, top: 0, left: 0 },
    onCreated: state => state.set({ invalidate }),
  });
  return {
    scene, gl,
    async render(children: ReactNode) {
      invalidate.mockClear();
      await act(async () => { root.render(children); });
      return invalidate.mock.calls.length;
    },
    async dispose() { await act(async () => { root.unmount(); }); },
  };
}

function host(): Host {
  const sceneBaseDocument = createDefaultStudioBg3dSceneDocument();
  const actor = createBgCustomModelInstance("seoyun", 0);
  return {
    sceneBaseDocument, primitives: [], customModels: [actor], sharedCharacters: [],
    sharedCharacterGroundSurfaceRevision: "floor", sectionAuthoring: { previewPlanes: null },
    renderedBackgroundSettings: sceneBaseDocument.background, renderedSkyPresetId: sceneBaseDocument.background.skyPresetId,
    lineArtPreview: false, isCapturing: false, physicsPreviewRevision: 0, scaleGuideVisible: false,
    wallCutawayConfig: DEFAULT_BG3D_WALL_CUTAWAY_CONFIG, immersiveStagePlan: null, placementSession: { phase: "idle" },
    shadowMapSize: 1024, deviceQuality: { shadows: true }, staticModelBatches: [],
    effectivelyVisibleLayerIds: new Set([actor.id]), readyCloneIds: new Set([actor.id]), selectedIds: new Set([actor.id]),
    frameTimeStore: createBg3dFrameTimeStore(),
  };
}

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("정지 장면의 프레임과 그림자", () => {
  it("콜백만 바뀐 도형은 쉬고 선택·이동과 같은 캔버스에 덧그린 획·실행 취소는 다시 그린다", async () => {
    const app = await mount();
    const pool = new StudioBg3dPrimitiveGeometryPool();
    const previous = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
    if (!previous) throw new Error("캔버스가 없습니다.");
    const ctx = {
      fillStyle: "", strokeStyle: "", globalAlpha: 1, lineWidth: 1, lineJoin: "", lineCap: "",
      fillRect: vi.fn(), beginPath: noop, moveTo: noop, lineTo: noop, stroke: vi.fn(), arc: noop, fill: noop,
    } satisfies StudioBg3dPaintCanvas2d;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => ctx });
    const stroke: StudioBg3dTexturePaintStroke = { color: "#123456", opacity: 1, size: 0.04, points: [[0.2, 0.2], [0.6, 0.6]] };
    const one = { version: 1, strokes: [stroke] } as const;
    const two = { version: 1, strokes: [stroke, { ...stroke, color: "#345678" }] } as const;
    const draw = (selected: boolean, x: number, texturePaint: typeof one | typeof two) => app.render(
      <BgPrimitiveMesh prim={{
        id: "desk", kind: "box", color: "#f5f5f5", position: [x, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], texturePaint,
      }} geometryPool={pool} selected={selected} lineArt={false} showEdges registerRef={noop}
      onSelect={() => undefined} onSurfacePick={() => false} onPaintPointer={() => undefined} />,
    );
    try {
      await draw(false, 0, one);
      const group = app.scene.children[0];
      const mesh = group.children[0];
      if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) {
        throw new Error("그리기용 표면이 없습니다.");
      }
      const map = mesh.material.map;
      expect(map).toBeInstanceOf(THREE.CanvasTexture);
      expect(await draw(false, 0, one)).toBe(0);
      expect(await draw(true, 0, one)).toBeGreaterThan(0);
      expect(group.userData.studioBg3dSelected).toBe(true);
      expect(group.children[1].userData.studioBg3dSelectionHighlightFor).toBe("desk");
      expect(await draw(true, 1, one)).toBeGreaterThan(0);
      expect(group.position.x).toBe(1);
      ctx.stroke.mockClear();
      ctx.fillRect.mockClear();
      expect(await draw(true, 1, two)).toBeGreaterThan(0);
      expect(ctx.stroke).toHaveBeenCalledOnce();
      expect(ctx.fillRect).not.toHaveBeenCalled();
      expect(mesh.material.map).toBe(map);
      expect(await draw(true, 1, one)).toBeGreaterThan(0);
      expect(ctx.fillRect).toHaveBeenCalledOnce();
      expect(mesh.material.map).toBe(map);
      expect(await draw(true, 1, one)).toBe(0);
    } finally {
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", previous);
      await app.dispose();
      pool.dispose();
    }
  });

  it("반복 가구를 다시 표시해도 같은 묶음은 유지하고 순서가 바뀌면 올바른 물체를 고른다", async () => {
    const app = await mount();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const owner = {};
    const left = createBgCustomModelInstance("chair", 0), right = createBgCustomModelInstance("chair", 1);
    const draw = (reverse: boolean) => app.render(
      <BgCustomModelInstanceBatch batchKey={reverse ? "right-left" : "left-right"} sourceRoot={mesh}
        instances={reverse ? [right, left] : [left, right]} framingObjectsRef={owner}
        onSelect={() => undefined} onSurfacePick={() => false} onCloneStatus={noop} onUnavailable={noop} />,
    );
    try {
      await draw(false);
      const group = app.scene.children[0];
      const batch = group.children[0];
      expect(group.userData.studioBg3dResolveInstanceId(0)).toBe(left.id);
      expect(await draw(false)).toBe(0);
      expect(group.children[0]).toBe(batch);
      expect(await draw(true)).toBeGreaterThan(0);
      expect(group.userData.studioBg3dResolveInstanceId(0)).toBe(right.id);
      expect(group.userData.studioBg3dResolveInstanceId(1)).toBe(left.id);
      expect(await draw(true)).toBe(0);
    } finally {
      await app.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });

  it("같은 바닥과 숨은 키 눈금을 다시 그려도 프레임을 요청하지 않고 두 시점의 표식을 분리한다", async () => {
    const app = await mount();
    const stage = (x: number, visible: boolean, color: string) => [0, 1].map(view => (
      <StudioBg3dStageOrigin key={view} position={[x, 0, 0]} marker={STUDIO_BG3D_PHYSICS_PROJECTION_ROOT_USER_DATA_KEY}>
        <StudioBg3dStagePlane color={color} />
        <BgGroundHelper visible={!visible} />
        <BgScaleGuide visible={visible} />
      </StudioBg3dStageOrigin>
    ));
    try {
      await app.render(stage(0, false, "#f5f5f5"));
      const [first, second] = app.scene.children;
      expect(first.userData[STUDIO_BG3D_PHYSICS_PROJECTION_ROOT_USER_DATA_KEY]).toBe(true);
      expect(first.userData).not.toBe(second.userData);
      const [plane, grid, guide] = first.children;
      expect(plane.userData.studioBg3dGroundSurfaceId).toBe("stage-plane");
      expect(grid.userData.studioBg3dGroundSurfaceId).toBe("stage-plane");
      expect(plane.userData).not.toBe(second.children[0].userData);
      expect(grid.userData).not.toBe(second.children[1].userData);
      expect(isStudioBg3dCaptureExcludedObject(plane)).toBe(false);
      expect(isStudioBg3dCaptureExcludedObject(grid)).toBe(true);
      expect(isStudioBg3dCaptureExcludedObject(guide)).toBe(true);
      expect(await app.render(stage(0, false, "#f5f5f5"))).toBe(0);
      expect(await app.render(stage(1, false, "#f5f5f5"))).toBeGreaterThan(0);
      expect(first.position.x).toBe(1);
      expect(await app.render(stage(1, true, "#f5f5f5"))).toBeGreaterThan(0);
      expect(guide.visible).toBe(true);
      expect(await app.render(stage(1, true, "#eef1f5"))).toBeGreaterThan(0);
      expect(await app.render(stage(1, true, "#eef1f5"))).toBe(0);
    } finally { await app.dispose(); }
  });

  it("패널만 바뀌면 쉬고, 카메라와 선택은 화면만 갱신하며, 실제 장면 변경은 시점별로 한 번 반영한다", async () => {
    const app = await mount();
    const h = { ...host() };
    const views = [app.scene, new THREE.Scene(), new THREE.Scene(), new THREE.Scene()];
    const draw = () => app.render(<StudioBg3dDemandShadowController h={h} />);
    const checkShadows = (changed: boolean) => {
      expect(app.gl.shadowMap.needsUpdate).toBe(changed);
      for (const scene of views) {
        expect(prepareStudioBg3dViewShadowMap(app.gl, scene)).toBe(changed);
        app.gl.shadowMap.needsUpdate = false;
        expect(prepareStudioBg3dViewShadowMap(app.gl, scene)).toBe(false);
      }
    };
    const refresh = async (change: Partial<Host>, frames: number, shadows: boolean) => {
      // 편집기의 가변 호스트와 레이아웃에서 다시 만든 목록을 그대로 모사한다.
      h.sharedCharacters = [];
      h.effectivelyVisibleLayerIds = new Set(h.effectivelyVisibleLayerIds);
      h.staticModelBatches = h.staticModelBatches.map(batch => ({ ...batch, instances: [...batch.instances] }));
      Object.assign(h, change);
      expect(await draw()).toBe(frames);
      checkShadows(shadows);
    };
    try {
      await draw();
      expect(app.gl.shadowMap.autoUpdate).toBe(false);
      checkShadows(true);
      await refresh({}, 0, false);
      await refresh({ selectedIds: new Set() }, 1, false);
      const camera = { ...h.sceneBaseDocument.camera, fovDegrees: 29 };
      await refresh({ sceneBaseDocument: { ...h.sceneBaseDocument, camera } }, 1, false);
      await refresh({}, 0, false);
      const actor = h.customModels[0];
      const parent = createBgCustomModelInstance("desk", 1);
      await refresh({ customModels: [actor, parent] }, 1, true);
      await refresh({ customModels: [{ ...actor, parentId: parent.id }, parent] }, 1, true);
      await refresh({ customModels: [{ ...actor, parentId: parent.id }, { ...parent, position: [1, 0, 0] }] }, 1, true);
      await refresh({ effectivelyVisibleLayerIds: new Set([parent.id]) }, 1, true);
      await refresh({ readyCloneIds: new Set([parent.id]) }, 1, true);
      const lighting = { ...h.sceneBaseDocument.lighting, ambientIntensity: 0.35 };
      await refresh({ sceneBaseDocument: { ...h.sceneBaseDocument, lighting } }, 1, true);
      const batch = { key: "desk:1", modelId: "desk", sourceRoot: new THREE.Group(), instances: [parent] };
      await refresh({ staticModelBatches: [batch] }, 1, true);
      await refresh({}, 0, false);
      await refresh({ staticModelBatches: [{ ...batch, key: "desk:2" }] }, 1, true);
      await refresh({ staticModelBatches: [{ ...batch, key: "desk:2", sourceRoot: new THREE.Group() }] }, 1, true);
      await refresh({ staticModelBatches: [], selectedIds: new Set([parent.id]) }, 1, true);
      await refresh({ isCapturing: true }, 1, true);
      await refresh({ isCapturing: false }, 1, true);
      await refresh({}, 0, false);
    } finally { await app.dispose(); }
  });
});
