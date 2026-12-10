import * as THREE from "three";
import { parseStudioBg3dSectionPlanes, type StudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import { collectStudioBg3dSectionGeometry, registerStudioBg3dSectionCapObject, studioBg3dSectionGeometrySignature } from "./studio-bg3d-section-geometry";
import { buildStudioBg3dSectionSurfaces, studioBg3dSectionThreePlane, type StudioBg3dSectionBuild } from "./studio-bg3d-section-mesh";
import { registerStudioBg3dOutputDependentObject } from "./studio-bg3d-output-object-scope";
import { StudioBg3dSectionGeometryError } from "./studio-bg3d-section-contours";
import { registerStudioBg3dSectionCapture, StudioBg3dSectionCaptureError } from "./studio-bg3d-section-capture";

export interface StudioBg3dSectionStatus {
  readonly active: number;
  readonly triangles: number;
  readonly loops: number;
  readonly area: number;
  readonly skippedMeshes: number;
  readonly message: string | null;
  readonly error: boolean;
}
export const EMPTY_STUDIO_BG3D_SECTION_STATUS: StudioBg3dSectionStatus = Object.freeze({ active: 0, triangles: 0, loops: 0, area: 0, skippedMeshes: 0, message: null, error: false });
interface Runtime {
  readonly planes: readonly StudioBg3dSectionPlane[];
  prepareCapture(camera?: THREE.Camera): () => void;
  isApplied(): boolean;
  dispose(): void;
}
const scenes = new WeakMap<THREE.Scene, Runtime>();
interface RendererOwner { readonly original: THREE.WebGLRenderer["render"]; readonly wrapper: THREE.WebGLRenderer["render"]; readonly draws: Map<THREE.Scene, (camera: THREE.Camera) => void> }
const renderers = new WeakMap<THREE.WebGLRenderer, RendererOwner>();
const dependentCleanup = new WeakMap<THREE.Group, () => void>();
function isWebGLRenderer(renderer: THREE.WebGLRenderer): boolean {
  return "isWebGLRenderer" in renderer && renderer.isWebGLRenderer === true;
}
function rendererOwner(renderer: THREE.WebGLRenderer): RendererOwner {
  const existing = renderers.get(renderer); if (existing) return existing;
  const original = renderer.render, draws = new Map<THREE.Scene, (camera: THREE.Camera) => void>();
  const wrapper: THREE.WebGLRenderer["render"] = function (scene, camera) {
    const draw = scene instanceof THREE.Scene ? draws.get(scene) : undefined;
    if (draw) draw(camera); else original.call(renderer, scene, camera);
  };
  const owner = { original, wrapper, draws }; renderers.set(renderer, owner); renderer.render = wrapper; return owner;
}
function ownedGroup(): THREE.Group {
  const group = new THREE.Group(); group.name = "studio-section-surfaces";
  registerStudioBg3dSectionCapObject(group); dependentCleanup.set(group, registerStudioBg3dOutputDependentObject(group));
  return group;
}
function disposeGroup(group: THREE.Group): void {
  group.removeFromParent();
  dependentCleanup.get(group)?.(); dependentCleanup.delete(group);
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material]; materials.forEach((material) => material.dispose());
  });
  group.clear();
}
function groupFromBuild(build: StudioBg3dSectionBuild): THREE.Group {
  const group = ownedGroup();
  try {
    for (const surface of build.surfaces) {
      if (!surface.positions.length) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(surface.positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(surface.normals, 3));
      geometry.computeBoundingSphere();
      const material = new THREE.MeshStandardMaterial({ color: surface.plane.color, roughness: 1, metalness: 0, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const mesh = new THREE.Mesh(geometry, material); mesh.name = surface.plane.name; mesh.receiveShadow = true; mesh.layers.enableAll();
      mesh.raycast = () => {}; group.add(mesh);
    }
    return group;
  } catch (cause) { disposeGroup(group); throw cause; }
}
function build(scene: THREE.Scene, planes: readonly StudioBg3dSectionPlane[], camera?: THREE.Camera) {
  if (!planes.some((plane) => plane.enabled && plane.fill)) return { group: ownedGroup(), status: { ...EMPTY_STUDIO_BG3D_SECTION_STATUS, active: planes.filter((plane) => plane.enabled).length } };
  const source = collectStudioBg3dSectionGeometry(scene, camera), result = buildStudioBg3dSectionSurfaces(source.sources, planes);
  const warnings = [...new Set([...source.warnings, ...result.warnings])];
  return { group: groupFromBuild(result), status: { active: planes.filter((plane) => plane.enabled).length,
    triangles: result.surfaces.reduce((sum, surface) => sum + surface.positions.length / 9, 0),
    loops: result.surfaces.reduce((sum, surface) => sum + surface.loops, 0), area: result.surfaces.reduce((sum, surface) => sum + surface.area, 0),
    skippedMeshes: source.skipped + result.skippedMeshes, message: warnings.length ? warnings.join(" ") : null, error: false } };
}

/** 렌더러별 현재 장면에서만 global clipping을 잠시 적용하고 정확히 원래 배열로 복원한다. */
export function mountStudioBg3dSectionRuntime(scene: THREE.Scene, renderer: THREE.WebGLRenderer, settings: readonly StudioBg3dSectionPlane[], onStatus: (status: StudioBg3dSectionStatus) => void, options: { readonly transient?: boolean } = {}): Runtime {
  const planes = parseStudioBg3dSectionPlanes(settings), active = planes.filter((plane) => plane.enabled), clipping = active.map(studioBg3dSectionThreePlane);
  scenes.get(scene)?.dispose();
  const owner = isWebGLRenderer(renderer) ? rendererOwner(renderer)
    : { original: renderer.render, wrapper: renderer.render, draws: new Map<THREE.Scene, (camera: THREE.Camera) => void>() };
  let group = ownedGroup(), signature: string | null = null, disposed = false, depth = 0;
  let capturedCache: { key: string; group: THREE.Group } | null = null;
  const restores = new Set<() => void>();
  let status: StudioBg3dSectionStatus = { ...EMPTY_STUDIO_BG3D_SECTION_STATUS, active: active.length }, lastStatus = "";
  const publish = (next: StudioBg3dSectionStatus) => {
    status = next; const key = JSON.stringify(next); if (key !== lastStatus) { lastStatus = key; onStatus(next); }
  };
  const assertSupported = () => {
    if (active.length && (!isWebGLRenderer(renderer) || renderer.xr?.isPresenting)) throw new StudioBg3dSectionCaptureError("단면 컷은 일반 WebGL 화면에서 지원해요. XR 또는 다른 렌더러에서는 단면을 꺼 주세요.");
  };
  const refresh = (camera?: THREE.Camera) => {
    if (disposed || depth || !active.length) return;
    assertSupported();
    const next = studioBg3dSectionGeometrySignature(scene, camera); if (next === signature) return;
    try {
      const built = build(scene, planes, camera), previous = group;
      group = built.group; scene.add(group); disposeGroup(previous); signature = next; publish(built.status);
    } catch (cause) {
      disposeGroup(group); group = ownedGroup(); scene.add(group); signature = next;
      publish({ ...EMPTY_STUDIO_BG3D_SECTION_STATUS, active: active.length, error: true, message: cause instanceof Error ? cause.message : "단면 채움을 계산하지 못했어요." });
    }
  };
  const runtime: Runtime = {
    planes,
    isApplied: () => !disposed && !options.transient && scenes.get(scene) === runtime && (!active.length || (isWebGLRenderer(renderer) && !renderer.xr?.isPresenting)) && owner.draws.get(scene) === draw,
    prepareCapture(camera) {
      if (options.transient) throw new StudioBg3dSectionCaptureError("단면 조작을 마치거나 취소한 뒤 출력해 주세요.");
      if (disposed || scenes.get(scene) !== runtime) throw new StudioBg3dSectionCaptureError("단면 설정이 변경되어 출력을 중단했어요.");
      assertSupported();
      if (!active.length) return () => {};
      if (depth) { depth += 1; let released = false; return () => { if (!released) { released = true; depth = Math.max(0, depth - 1); } }; }
      // 선택/제외 범위와 billboard가 적용된 뒤 한 번만 읽는다. 임시 패스 재질에서는 재계산하지 않는다.
      let captured: THREE.Group;
      try {
        const key = studioBg3dSectionGeometrySignature(scene, camera);
        if (!capturedCache || capturedCache.key !== key) {
          const built = build(scene, planes, camera); if (capturedCache) disposeGroup(capturedCache.group);
          capturedCache = { key, group: built.group };
        }
        captured = capturedCache.group;
      }
      catch (cause) { throw new StudioBg3dSectionCaptureError(cause instanceof Error ? cause.message : "단면 채움을 준비하지 못했어요."); }
      const previous = group, previousVisible = previous.visible;
      previous.visible = false; group = captured; scene.add(group); depth = 1;
      let restored = false;
      const restore = () => {
        if (restored) return; restored = true;
        restores.delete(restore);
        // 같은 출력의 6패스·타일은 같은 캡 객체를 다시 사용한다. 동일성 검사가 패스마다 깨지지 않는다.
        captured.removeFromParent(); group = previous; previous.visible = previousVisible; depth = 0;
      };
      restores.add(restore); return restore;
    },
    dispose() {
      if (disposed) return; disposed = true;
      unregisterCapture();
      if (scenes.get(scene) === runtime) scenes.delete(scene);
      if (owner.draws.get(scene) === draw) owner.draws.delete(scene);
      if (owner.draws.size === 0 && renderer.render === owner.wrapper) { renderer.render = owner.original; renderers.delete(renderer); }
      for (const restore of [...restores].reverse()) restore();
      disposeGroup(group);
      if (capturedCache) { disposeGroup(capturedCache.group); capturedCache = null; }
    },
  };
  const draw = (camera: THREE.Camera) => {
    if (disposed || !active.length) { owner.original.call(renderer, scene, camera); return; }
    const before = renderer.clippingPlanes;
    try {
      assertSupported();
      if (depth === 0 && renderer.getRenderTarget() === null) refresh(camera);
      renderer.clippingPlanes = [...before, ...clipping];
      owner.original.call(renderer, scene, camera);
    } catch (cause) {
      if (depth || !(cause instanceof StudioBg3dSectionGeometryError || cause instanceof StudioBg3dSectionCaptureError)) throw cause;
      publish({ ...EMPTY_STUDIO_BG3D_SECTION_STATUS, active: active.length, error: true, message: cause.message });
      owner.original.call(renderer, scene, camera);
    } finally { renderer.clippingPlanes = before; }
  };
  const unregisterCapture = registerStudioBg3dSectionCapture(scene, { planes, prepare: (camera) => runtime.prepareCapture(camera) });
  scenes.set(scene, runtime); owner.draws.set(scene, draw); scene.add(group);
  try { assertSupported(); refresh(); } catch (cause) { publish({ ...status, error: true, message: cause instanceof Error ? cause.message : "단면을 준비하지 못했어요." }); }
  if (!active.length) publish(EMPTY_STUDIO_BG3D_SECTION_STATUS);
  return runtime;
}
