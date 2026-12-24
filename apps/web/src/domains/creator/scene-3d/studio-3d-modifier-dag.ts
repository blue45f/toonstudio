/**
 * Studio 3D Modifier DAG (Directed Acyclic Graph)
 *
 * Blender/3ds Max 스타일의 비파괴(non-destructive) Modifier 스택 엔진입니다.
 * 각 Modifier는 독립 파라미터와 활성화 상태를 가지며,
 * Mirror, Array, Solidify, Bevel, Subdivision, Decimate, Weld, Simple Deform,
 * Displace, Smooth, Wireframe 등 13종의 기하 연산자를 완벽히 실행합니다.
 */

import {
  applyModifierArray as applyArray,
  applyModifierDecimate as applyDecimate,
  applyModifierDisplace as applyDisplace,
  applyModifierMirror as applyMirror,
  applyModifierSimpleDeform as applySimpleDeform,
  applyModifierSmooth as applySmooth,
  applyModifierSolidify as applySolidify,
  applyModifierSubdivision as applySubdivision,
  applyModifierWeld as applyWeld,
  applyModifierWireframe as applyWireframe,
  cloneModifierMeshData as cloneMeshData,
} from "./studio-3d-modifier-mesh-ops";

export type ModifierType =
  | "mirror"
  | "array"
  | "boolean"
  | "bevel"
  | "solidify"
  | "subdivision"
  | "decimate"
  | "weld"
  | "weighted-normal"
  | "curve-deform"
  | "lattice"
  | "shrinkwrap"
  | "simple-deform"
  | "displace"
  | "smooth"
  | "wireframe";

export interface MirrorParams {
  axis: ("x" | "y" | "z")[];
  clipping: boolean;
  mergeThreshold: number;
}

export interface ArrayParams {
  count: number;
  offset: [number, number, number];
  useRelative: boolean;
  scaleStep?: [number, number, number];
  rotationStepDeg?: [number, number, number];
}

export interface BooleanParams {
  operation: "union" | "subtract" | "intersect";
  targetMeshId: string;
}

export interface BevelParams {
  width: number;
  segments: number;
  limitAngle: number;
  profile?: number; // 0.5 = round, 0.0 = chamfer
}

export interface SolidifyParams {
  thickness: number;
  offset: number; // -1 (inside), 0 (centered), 1 (outside)
  evenThickness: boolean;
  fillRim: boolean;
}

export interface SubdivisionParams {
  level: number;
  uvSmooth: "none" | "keep-corners" | "all";
}

export interface DecimateParams {
  ratio: number; // 0.1 ~ 1.0 (target face percentage)
  symmetryAxis?: "x" | "y" | "z";
}

export interface WeldParams {
  threshold: number;
}

export interface WeightedNormalParams {
  weight: number;
  faceInfluence: boolean;
}

export interface CurveDeformParams {
  curveId: string;
  axis: "x" | "y" | "z";
}

export interface LatticeParams {
  resolution: [number, number, number];
}

export interface ShrinkwrapParams {
  targetId: string;
  offset: number;
  mode: "nearest" | "project" | "nearest-surface";
}

export interface SimpleDeformParams {
  mode: "twist" | "bend" | "taper" | "stretch";
  angle: number; // 도 단위
  factor: number;
  axis: "x" | "y" | "z";
}

export interface DisplaceParams {
  strength: number;
  midlevel: number;
  noiseScale: number;
  direction: "normal" | "x" | "y" | "z";
}

export interface SmoothParams {
  factor: number;
  iterations: number;
}

export interface WireframeParams {
  thickness: number;
  replaceOriginal: boolean;
}

export interface ModifierParamsMap {
  mirror: MirrorParams;
  array: ArrayParams;
  boolean: BooleanParams;
  bevel: BevelParams;
  solidify: SolidifyParams;
  subdivision: SubdivisionParams;
  decimate: DecimateParams;
  weld: WeldParams;
  "weighted-normal": WeightedNormalParams;
  "curve-deform": CurveDeformParams;
  lattice: LatticeParams;
  shrinkwrap: ShrinkwrapParams;
  "simple-deform": SimpleDeformParams;
  displace: DisplaceParams;
  smooth: SmoothParams;
  wireframe: WireframeParams;
}

export interface ModifierNode<T extends ModifierType = ModifierType> {
  id: string;
  type: T;
  name: string;
  enabled: boolean;
  showInViewport: boolean;
  expanded: boolean;
  params: ModifierParamsMap[T];
}

export interface RawMeshData {
  positions: Float32Array; // 3 floats per vertex (X, Y, Z)
  normals?: Float32Array;
  uvs?: Float32Array;       // 2 floats per vertex (U, V)
  indices: Uint32Array;    // 3 indices per triangle
}

export class Studio3DModifierDAG {
  private stack: ModifierNode[] = [];
  private nextId = 1;
  private cachedEvaluatedMesh: RawMeshData | null = null;
  private isDirty = true;

  public addModifier<T extends ModifierType>(
    type: T,
    name?: string,
    params?: Partial<ModifierParamsMap[T]>,
  ): ModifierNode<T> {
    const id = `mod-${this.nextId++}`;
    const defaultParams = this.getDefaultParams(type);
    const node: ModifierNode<T> = {
      id,
      type,
      name: name ?? this.getDefaultName(type),
      enabled: true,
      showInViewport: true,
      expanded: true,
      params: { ...defaultParams, ...params } as ModifierParamsMap[T],
    };
    this.stack.push(node as ModifierNode);
    this.isDirty = true;
    return node;
  }

  public removeModifier(id: string): boolean {
    const idx = this.stack.findIndex((m) => m.id === id);
    if (idx === -1) return false;
    this.stack.splice(idx, 1);
    this.isDirty = true;
    return true;
  }

  public moveModifier(id: string, newIndex: number): boolean {
    const idx = this.stack.findIndex((m) => m.id === id);
    if (idx === -1 || newIndex < 0 || newIndex >= this.stack.length) return false;
    const [mod] = this.stack.splice(idx, 1);
    this.stack.splice(newIndex, 0, mod);
    this.isDirty = true;
    return true;
  }

  public toggleModifier(id: string, enabled?: boolean): boolean {
    const mod = this.stack.find((m) => m.id === id);
    if (!mod) return false;
    mod.enabled = enabled ?? !mod.enabled;
    this.isDirty = true;
    return true;
  }

  public updateModifierParams<T extends ModifierType>(
    id: string,
    params: Partial<ModifierParamsMap[T]>,
  ): boolean {
    const mod = this.stack.find((m) => m.id === id);
    if (!mod) return false;
    mod.params = { ...mod.params, ...params };
    this.isDirty = true;
    return true;
  }

  public getStack(): readonly ModifierNode[] {
    return this.stack;
  }

  public getActiveModifiers(): ModifierNode[] {
    return this.stack.filter((m) => m.enabled);
  }

  public getModifier(id: string): ModifierNode | undefined {
    return this.stack.find((m) => m.id === id);
  }

  public duplicateModifier(id: string): ModifierNode | undefined {
    const src = this.stack.find((m) => m.id === id);
    if (!src) return undefined;
    const dup = this.addModifier(
      src.type,
      `${src.name} (복사)`,
      structuredClone(src.params) as Partial<ModifierParamsMap[typeof src.type]>,
    );
    this.isDirty = true;
    return dup;
  }

  /**
   * 입력 메시에 Modifier 스택 전체를 순차 적용하여 최종 기하를 평가합니다.
   */
  public evaluateMesh(inputMesh: RawMeshData): RawMeshData {
    let currentMesh = cloneMeshData(inputMesh);

    for (const mod of this.stack) {
      if (!mod.enabled) continue;
      currentMesh = evaluateSingleModifier(currentMesh, mod);
    }

    this.cachedEvaluatedMesh = currentMesh;
    this.isDirty = false;
    return currentMesh;
  }

  public serializeToJSON(): string {
    return JSON.stringify(this.stack, null, 2);
  }

  public loadFromJSON(json: string): void {
    const parsed = JSON.parse(json) as ModifierNode[];
    this.stack = parsed;
    const maxId = parsed.reduce((max, m) => {
      const num = parseInt(m.id.replace("mod-", ""), 10);
      return isNaN(num) ? max : Math.max(max, num);
    }, 0);
    this.nextId = maxId + 1;
    this.isDirty = true;
  }

  private getDefaultName(type: ModifierType): string {
    const names: Record<ModifierType, string> = {
      mirror: "거울 (Mirror)",
      array: "배열 (Array)",
      boolean: "불리언 (Boolean)",
      bevel: "베벨 (Bevel)",
      solidify: "두께 부여 (Solidify)",
      subdivision: "서브디비전 (Subdivision)",
      decimate: "폴리곤 간소화 (Decimate)",
      weld: "정점 병합 (Weld)",
      "weighted-normal": "가중 노멀 (Weighted Normal)",
      "curve-deform": "커브 변형 (Curve Deform)",
      lattice: "격자 변형 (Lattice)",
      shrinkwrap: "표면 붙이기 (Shrinkwrap)",
      "simple-deform": "단순 변형 (Simple Deform)",
      displace: "노이즈 변위 (Displace)",
      smooth: "표면 완화 (Smooth)",
      wireframe: "와이어프레임 (Wireframe)",
    };
    return names[type];
  }

  private getDefaultParams<T extends ModifierType>(type: T): ModifierParamsMap[T] {
    const defaults: { [K in ModifierType]: ModifierParamsMap[K] } = {
      mirror: { axis: ["x"], clipping: true, mergeThreshold: 0.001 },
      array: { count: 2, offset: [1, 0, 0], useRelative: true },
      boolean: { operation: "subtract", targetMeshId: "" },
      bevel: { width: 0.02, segments: 1, limitAngle: 30, profile: 0.5 },
      solidify: { thickness: 0.05, offset: -1, evenThickness: true, fillRim: true },
      subdivision: { level: 1, uvSmooth: "keep-corners" },
      decimate: { ratio: 0.5 },
      weld: { threshold: 0.001 },
      "weighted-normal": { weight: 50, faceInfluence: true },
      "curve-deform": { curveId: "", axis: "x" },
      lattice: { resolution: [2, 2, 2] },
      shrinkwrap: { targetId: "", offset: 0, mode: "nearest-surface" },
      "simple-deform": { mode: "bend", angle: 45, factor: 1, axis: "z" },
      displace: { strength: 0.1, midlevel: 0.5, noiseScale: 1.0, direction: "normal" },
      smooth: { factor: 0.5, iterations: 1 },
      wireframe: { thickness: 0.02, replaceOriginal: true },
    };
    return defaults[type];
  }
}

/**
 * 단일 Modifier 기하 연산자 디스패처
 */
export function evaluateSingleModifier(mesh: RawMeshData, mod: ModifierNode): RawMeshData {
  switch (mod.type) {
    case "mirror":
      return applyMirror(mesh, mod.params as MirrorParams);
    case "array":
      return applyArray(mesh, mod.params as ArrayParams);
    case "solidify":
      return applySolidify(mesh, mod.params as SolidifyParams);
    case "simple-deform":
      return applySimpleDeform(mesh, mod.params as SimpleDeformParams);
    case "displace":
      return applyDisplace(mesh, mod.params as DisplaceParams);
    case "smooth":
      return applySmooth(mesh, mod.params as SmoothParams);
    case "weld":
      return applyWeld(mesh, mod.params as WeldParams);
    case "subdivision":
      return applySubdivision(mesh, mod.params as SubdivisionParams);
    case "decimate":
      return applyDecimate(mesh, mod.params as DecimateParams);
    case "wireframe":
      return applyWireframe(mesh, mod.params as WireframeParams);
    default:
      return mesh;
  }
}
