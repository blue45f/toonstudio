import * as THREE from "three";
import { parseStudioBg3dSkpInteractionState, type StudioBg3dSkpInteractionState } from "../contracts/studio-bg3d-skp-interaction-state";
import { parseStudioBg3dSkpNodeSource, STUDIO_BG3D_SKP_NODE_SOURCE_KEY } from "./studio-bg3d-skp-node-source";
import { compileStudioBg3dSkpOnClick, readStudioBg3dSkpOnClick, resolveStudioBg3dSkpActionValue,
  sampleStudioBg3dSkpActionProgress,
  type StudioBg3dSkpActionValues, type StudioBg3dSkpOnClickProgram } from "./studio-bg3d-skp-onclick";

export interface StudioBg3dSkpInteractiveComponent {
  readonly path: string;
  readonly label: string;
  readonly formula: string;
  readonly program: StudioBg3dSkpOnClickProgram;
  readonly initial: StudioBg3dSkpActionValues;
  readonly object: THREE.Object3D;
}

function initialValues(properties: Readonly<Record<string, string>>, object: THREE.Object3D): StudioBg3dSkpActionValues | null {
  const pairs = new Map(Object.entries(properties).map(([key, value]) => [key.toLowerCase(), value]));
  const nativeRotation = new THREE.Euler().setFromQuaternion(TO_Z_UP.clone().multiply(object.quaternion).multiply(TO_Y_UP), "XYZ");
  const fallback: StudioBg3dSkpActionValues = {
    x: object.position.x / 0.0254, y: -object.position.z / 0.0254, z: object.position.y / 0.0254,
    rotx: THREE.MathUtils.radToDeg(nativeRotation.x), roty: THREE.MathUtils.radToDeg(nativeRotation.y), rotz: THREE.MathUtils.radToDeg(nativeRotation.z),
  };
  const read = (key: keyof StudioBg3dSkpActionValues): number => {
    const raw = pairs.get(key);
    const value = raw === undefined || !raw.trim() ? fallback[key] : Number(raw);
    if (!Number.isFinite(value) || Math.abs(value) > 1_000_000) throw new TypeError("구성요소의 원본 변환 값이 유한한 숫자가 아니에요.");
    return value;
  };
  try { return { x: read("x"), y: read("y"), z: read("z"), rotx: read("rotx"), roty: read("roty"), rotz: read("rotz") }; }
  catch { return null; }
}

export function collectStudioBg3dSkpInteractiveComponents(root: THREE.Object3D): readonly StudioBg3dSkpInteractiveComponent[] {
  const items: StudioBg3dSkpInteractiveComponent[] = [], paths = new Set<string>();
  root.traverse((object) => {
    const source = parseStudioBg3dSkpNodeSource(object.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY]);
    if (!source) return;
    const formula = readStudioBg3dSkpOnClick(source.properties);
    if (formula === null) return;
    if (paths.has(source.path)) throw new TypeError("구성요소 배치 경로가 중복됐어요.");
    paths.add(source.path);
    const initial = initialValues(source.properties, object);
    items.push({ path: source.path, label: object.name || source.definitionName || source.path,
      formula, program: initial ? compileStudioBg3dSkpOnClick(formula)
        : { ok: false, reason: "states", messageKo: "원본 위치·회전 속성에 숫자가 아닌 수식이 있어요." },
      initial: initial ?? { x: 0, y: 0, z: 0, rotx: 0, roty: 0, rotz: 0 }, object });
  });
  return items;
}

const sourceInteractionPresence = new WeakMap<THREE.Object3D, boolean>();
/** 불변 원본 캐시의 동적 계층은 정적 인스턴스 배치로 합치지 않는다. */
export function hasStudioBg3dSkpInteractiveSource(root: THREE.Object3D): boolean {
  const known = sourceInteractionPresence.get(root); if (known !== undefined) return known;
  let found = false;
  root.traverse((node) => {
    if (found) return;
    const source = parseStudioBg3dSkpNodeSource(node.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY]);
    if (source && readStudioBg3dSkpOnClick(source.properties) !== null) found = true;
  });
  sourceInteractionPresence.set(root, found); return found;
}

interface Entry {
  readonly component: StudioBg3dSkpInteractiveComponent;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly inverseAttributeRotation: THREE.Quaternion;
  readonly scale: THREE.Vector3;
  readonly matrixAutoUpdate: boolean;
  readonly matrix: THREE.Matrix4;
  current: StudioBg3dSkpActionValues;
  from: StudioBg3dSkpActionValues;
  target: StudioBg3dSkpActionValues;
  clicks: number;
  elapsed: number;
  animating: boolean;
}
export interface StudioBg3dSkpInteractionController {
  setState(state: StudioBg3dSkpInteractionState | undefined, animate?: boolean): void;
  tick(deltaSeconds: number): boolean;
  settle(): void;
  dispose(): void;
}
const controllers = new WeakMap<THREE.Object3D, StudioBg3dSkpInteractionController>();
const TO_Y_UP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const TO_Z_UP = TO_Y_UP.clone().invert();

function attributeRotation(value: StudioBg3dSkpActionValues): THREE.Quaternion {
  const euler = new THREE.Euler(THREE.MathUtils.degToRad(value.rotx), THREE.MathUtils.degToRad(value.roty), THREE.MathUtils.degToRad(value.rotz), "XYZ");
  return new THREE.Quaternion().setFromEuler(euler).premultiply(TO_Y_UP).multiply(TO_Z_UP);
}

/** 표시 애니메이션을 기다리지 않고 문서의 확정 단계로 캡처한다. */
export function settleStudioBg3dSkpInteractions(root: THREE.Object3D): void {
  root.traverse((node) => controllers.get(node)?.settle());
}

/** 편집 또는 내보내기용 소유 클론에만 사용한다. 캐시 원본을 인자로 넘기지 않는다. */
export function createStudioBg3dSkpInteractionController(root: THREE.Object3D): StudioBg3dSkpInteractionController {
  if (controllers.has(root)) throw new TypeError("구성요소 컨트롤러가 이미 연결됐어요.");
  const entries = collectStudioBg3dSkpInteractiveComponents(root).map((component): Entry => {
    if (component.object.matrixAutoUpdate) component.object.updateMatrix();
    return { component, position: component.object.position.clone(), quaternion: component.object.quaternion.clone(),
      inverseAttributeRotation: attributeRotation(component.initial).invert(),
      scale: component.object.scale.clone(), matrixAutoUpdate: component.object.matrixAutoUpdate, matrix: component.object.matrix.clone(),
      current: { ...component.initial }, from: { ...component.initial }, target: { ...component.initial }, clicks: 0, elapsed: 0, animating: false };
  });
  const byPath = new Map(entries.map((entry) => [entry.component.path, entry]));
  const active = new Set<Entry>();
  const displacement = new THREE.Vector3();
  let disposed = false;
  function apply(entry: Entry): void {
    const value = entry.current, initial = entry.component.initial, object = entry.component.object;
    // 원본의 축 원점을 피벗으로 쓰고 외부 배치·부모 변환은 유지한다. SKP 길이 값은 인치다.
    displacement.set(value.x - initial.x, value.z - initial.z, -(value.y - initial.y))
      .multiplyScalar(0.0254);
    object.position.copy(entry.position).add(displacement);
    object.quaternion.copy(entry.quaternion).multiply(entry.inverseAttributeRotation).multiply(attributeRotation(value));
    object.scale.copy(entry.scale); object.updateMatrix();
  }
  const controller: StudioBg3dSkpInteractionController = {
    setState(raw, animate = false) {
      if (disposed) return;
      const state = parseStudioBg3dSkpInteractionState(raw);
      if (state === null) throw new TypeError("구성요소 상태를 읽지 못했어요.");
      for (const component of state?.components ?? []) {
        const entry = byPath.get(component.path);
        if (!entry || !entry.component.program.ok) throw new TypeError("저장된 동작을 지원하는 원본 구성요소를 찾지 못했어요.");
      }
      const clicksByPath = new Map((state?.components ?? []).map((component) => [component.path, component.clicks]));
      for (const entry of entries) {
        const clicks = clicksByPath.get(entry.component.path) ?? 0;
        if (clicks === entry.clicks) continue;
        const target = { ...entry.component.initial };
        if (entry.component.program.ok) for (const action of entry.component.program.actions) {
          target[action.attribute] = resolveStudioBg3dSkpActionValue(action, entry.component.initial[action.attribute], clicks);
        }
        entry.from = { ...entry.current }; entry.target = target; entry.elapsed = 0;
        entry.animating = animate && clicks === entry.clicks + 1;
        if (entry.animating) active.add(entry); else active.delete(entry);
        entry.clicks = clicks;
        if (!entry.animating) { entry.current = { ...target }; apply(entry); }
      }
      controller.tick(0);
    },
    tick(deltaSeconds) {
      if (disposed) return false;
      const delta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
      let pending = false;
      for (const entry of active) {
        if (!entry.animating || !entry.component.program.ok) continue;
        entry.elapsed += delta;
        const current = { ...entry.target }; let unfinished = false;
        for (const action of entry.component.program.actions) {
          const fraction = action.durationSeconds === 0 ? 1 : Math.min(1, entry.elapsed / action.durationSeconds);
          const progress = sampleStudioBg3dSkpActionProgress(fraction, action.easeIn, action.easeOut);
          current[action.attribute] = entry.from[action.attribute] + (entry.target[action.attribute] - entry.from[action.attribute]) * progress;
          unfinished ||= fraction < 1;
        }
        entry.current = current; entry.animating = unfinished; pending ||= unfinished; apply(entry);
        if (!unfinished) active.delete(entry);
      }
      return pending;
    },
    settle() {
      if (disposed) return;
      active.clear();
      for (const entry of entries) { entry.animating = false; entry.current = { ...entry.target }; apply(entry); }
    },
    dispose() {
      if (disposed) return; disposed = true; controllers.delete(root); active.clear();
      for (const entry of entries) {
        const object = entry.component.object;
        object.position.copy(entry.position); object.quaternion.copy(entry.quaternion); object.scale.copy(entry.scale);
        object.matrix.copy(entry.matrix); object.matrixAutoUpdate = entry.matrixAutoUpdate; object.matrixWorldNeedsUpdate = true;
      }
    },
  };
  controllers.set(root, controller);
  return controller;
}

export function findStudioBg3dSkpInteractionPath(object: THREE.Object3D): string | null {
  let path: string | null = null;
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return null;
    const source = parseStudioBg3dSkpNodeSource(node.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY]);
    if (path === null && source && readStudioBg3dSkpOnClick(source.properties) !== null) path = source.path;
  }
  return path;
}
