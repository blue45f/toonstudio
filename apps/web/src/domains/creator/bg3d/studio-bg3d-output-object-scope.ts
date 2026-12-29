import * as THREE from "three";
import { parseStudioBg3dOutputObjectScope, type StudioBg3dOutputObjectScope } from "../contracts/studio-bg3d-output-object-scope";
import { createStudioBg3dOutputScopeShadows, type StudioBg3dShadowUpdateOwner } from "./studio-bg3d-output-scope-shadows";

interface Entry { readonly settings: StudioBg3dOutputObjectScope | null }
interface Lease { apply(): () => void; assertCurrent(): void; dispose(): void }
const owners = new WeakMap<THREE.Object3D, string>(), entries = new WeakMap<THREE.Scene, Entry>(), leases = new WeakMap<THREE.Scene, Lease>();
const dependentOutputs = new WeakSet<THREE.Object3D>();
export class StudioBg3dOutputScopeError extends Error {
  constructor(message: string) { super(message); this.name = "StudioBg3dOutputScopeError"; }
}
/** 렌더러가 생성한 객체만 등록한다. 가져온 GLB extras/userData는 권위가 아니다. */
export function registerStudioBg3dOutputObject(object: THREE.Object3D, id: string): void { owners.set(object, id); }
/** 단면 채움처럼 이미 필터된 형상에서 만들어지는 출력 노드는 원본 선택을 다시 적용하지 않는다. */
export function registerStudioBg3dOutputDependentObject(object: THREE.Object3D): () => void {
  dependentOutputs.add(object); return () => { dependentOutputs.delete(object); };
}
export function registerStudioBg3dOutputObjectScope(scene: THREE.Scene, settings: StudioBg3dOutputObjectScope | null) {
  const entry = { settings: parseStudioBg3dOutputObjectScope(settings) }; entries.set(scene, entry);
  return { isCurrent: () => entries.get(scene) === entry,
    dispose() { if (entries.get(scene) === entry) entries.delete(scene); } };
}

function renderable(object: THREE.Object3D): boolean {
  return object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points || object instanceof THREE.Sprite;
}
function matches(object: THREE.Object3D, selected: ReadonlySet<string>): boolean {
  const visited = new Set<THREE.Object3D>();
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    if (visited.has(current) || visited.size > 2048) throw new StudioBg3dOutputScopeError("출력 객체의 계층을 확인하지 못했어요.");
    visited.add(current);
    const id = owners.get(current); if (id && selected.has(id)) return true;
  }
  return false;
}
function sceneObjects(scene: THREE.Scene): THREE.Object3D[] {
  const result: THREE.Object3D[] = [], visited = new Set<THREE.Object3D>();
  const pending = [{ object: scene as THREE.Object3D, dependent: false }];
  while (pending.length) {
    const entry = pending.pop(); if (!entry) break;
    const { object } = entry, dependent = entry.dependent || dependentOutputs.has(object);
    if (visited.has(object) || visited.size >= 100_000) throw new StudioBg3dOutputScopeError("출력 객체의 수 또는 계층을 확인하지 못했어요.");
    visited.add(object); if (!dependent) result.push(object);
    for (let index = object.children.length - 1; index >= 0; index -= 1) {
      const child = object.children[index];
      if (!child || child.parent !== object) throw new StudioBg3dOutputScopeError("출력 객체의 부모 연결을 확인하지 못했어요.");
      pending.push({ object: child, dependent });
    }
  }
  return result;
}
const NO_SCOPE: Lease = Object.freeze({ apply: () => () => {}, assertCurrent() {}, dispose() {} });

/** 전체 출력도 수요 기반 뷰포트의 그림자 캐시와 분리한다. */
function beginUnscopedShadowLease(scene: THREE.Scene, renderer: StudioBg3dShadowUpdateOwner): Lease {
  if (leases.has(scene)) throw new StudioBg3dOutputScopeError("다른 객체 범위 출력을 먼저 마쳐 주세요.");
  if (renderer.shadowMap?.autoUpdate !== false) return NO_SCOPE;
  const shadows = createStudioBg3dOutputScopeShadows(scene, renderer);
  let closed = false, depth = 0, restore: (() => void) | null = null;
  const lease: Lease = {
    assertCurrent() { if (closed) throw new StudioBg3dOutputScopeError("출력 그림자 범위가 종료됐어요."); },
    apply() {
      lease.assertCurrent();
      if (depth === 0) restore = shadows.apply();
      depth += 1;
      let released = false;
      return () => {
        if (released || closed) return; released = true; depth -= 1;
        if (depth === 0) { const reset = restore; restore = null; reset?.(); }
      };
    },
    dispose() {
      if (closed) return; closed = true;
      if (leases.get(scene) === lease) leases.delete(scene);
      try { restore?.(); } finally { restore = null; shadows.dispose(); }
    },
  };
  leases.set(scene, lease); return lease;
}

/** 한 일반 캡처 또는 타일 세션 동안 정본 범위·객체 동일성을 동결한다. */
export function beginStudioBg3dOutputObjectScope(scene: THREE.Scene, renderer: StudioBg3dShadowUpdateOwner): Lease {
  const entry = entries.get(scene), settings = entry?.settings;
  if (!settings) return beginUnscopedShadowLease(scene, renderer);
  if (leases.has(scene)) throw new StudioBg3dOutputScopeError("다른 객체 범위 출력을 먼저 마쳐 주세요.");
  const objects = sceneObjects(scene), selected = new Set(settings.nodeIds);
  const roots = objects.filter((object) => owners.has(object));
  const present = new Set(roots.map((object) => owners.get(object)));
  if (settings.nodeIds.some((id) => !present.has(id))) throw new StudioBg3dOutputScopeError("출력 대상으로 기록한 객체가 준비되지 않았어요. 현재 선택으로 범위를 다시 지정해 주세요.");
  const hidden = objects.filter((object) => renderable(object) && (matches(object, selected) !== (settings.mode === "selected")));
  const hiddenSet = new Set(hidden);
  const baseline = objects.map((object) => ({ object, parent: object.parent, visible: object.visible, owner: owners.get(object) }));
  if (settings.mode === "selected") {
    let included = false;
    for (const object of objects) if (renderable(object) && !hiddenSet.has(object)) {
      let visible = true;
      for (let current: THREE.Object3D | null = object; current; current = current.parent) if (!current.visible) { visible = false; break; }
      if (visible) { included = true; break; }
    }
    if (!included) throw new StudioBg3dOutputScopeError("선택한 출력 객체가 숨겨져 있거나 비어 있어요.");
  }
  // Studio 소유 roots는 Group이다. 다른 producer가 렌더 가능한 부모 밑에 별도 root를 끼워 넣으면 조용히 자르지 않는다.
  for (const root of roots) if (matches(root, selected) === (settings.mode === "selected")) {
    for (let parent = root.parent; parent; parent = parent.parent) if (hiddenSet.has(parent)) throw new StudioBg3dOutputScopeError("이 객체 계층은 개별 출력 범위를 지원하지 않아요.");
  }
  const shadows = createStudioBg3dOutputScopeShadows(scene, renderer);
  let closed = false, depth = 0, restoreShadows: (() => void) | null = null;
  const assertCurrent = () => {
    if (closed || entries.get(scene) !== entry) throw new StudioBg3dOutputScopeError("출력 중 객체 범위가 변경됐어요.");
    const current = sceneObjects(scene);
    if (current.length !== baseline.length || baseline.some(({ object, parent, visible, owner }, index) => current[index] !== object
      || object.parent !== parent || owners.get(object) !== owner || (depth === 0 && object.visible !== visible))) {
      throw new StudioBg3dOutputScopeError("출력 중 객체 계층이나 표시 상태가 변경됐어요.");
    }
  };
  const lease: Lease = {
    assertCurrent,
    apply() {
      assertCurrent();
      if (depth === 0) {
        restoreShadows = shadows.apply();
        for (const object of hidden) object.visible = false;
      }
      depth += 1;
      let released = false;
      return () => {
        if (released || closed) return; released = true; depth -= 1;
        if (depth === 0) {
          for (const { object, visible } of baseline) if (hiddenSet.has(object)) object.visible = visible;
          const restore = restoreShadows; restoreShadows = null; restore?.();
        }
      };
    },
    dispose() {
      if (closed) return; closed = true; depth = 0;
      if (leases.get(scene) === lease) leases.delete(scene);
      for (const { object, visible } of baseline) if (hiddenSet.has(object)) object.visible = visible;
      restoreShadows?.(); restoreShadows = null; shadows.dispose();
    },
  };
  leases.set(scene, lease); return lease;
}

/** 모든 실제 draw 직전에 호출하며 중첩 범위는 마지막 해제까지 유지한다. */
export function applyStudioBg3dOutputObjectScope(scene: THREE.Scene): () => void { return leases.get(scene)?.apply() ?? (() => {}); }
