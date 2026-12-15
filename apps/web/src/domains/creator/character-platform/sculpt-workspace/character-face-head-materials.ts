/**
 * 얼굴 파츠 카드(G11) 머리 복제본의 재질 — 라이브 재질을 그대로(현재 아트 스타일의 툰) 복제하고, 스타일 해시를 잰다.
 *
 * - 복제는 `material.clone()` 이다. 텍스처는 라이브와 같은 객체를 참조만 하고, 색 · 유니폼 · userData 는 복제본 것이다.
 *   그래서 복제본에 홍채 틴트를 걸어도 라이브 재질은 그대로다. 섞인 헤어 재질 칸은 감춘다.
 * - 스타일 해시는 라이브 재질의 유니폼 값 · 셰이더 정의 · 텍스처 판 · 표시 여부에서 만든다. 아트 스타일 · 피부색 · 재질
 *   효과가 바뀌면 달라지고, 렌더마다 다시 거는 홍채 틴트 색과 시간 따라 움직이는 유니폼(UV 애니메이션)은 뺀다.
 */
import { classifyMeshName } from "../../vrm/studio-vrm-costume";

import { characterFaceRenderHash } from "./character-face-render-plan";

import type * as THREE from "three";

/** `character-shaper-iris-tint.ts` 가 처음 틴트할 때 원본 색을 적어 두는 userData 키. */
const IRIS_ORIGINAL_KEY = "__characterIrisOriginalColor";
const IRIS_COLOR_UNIFORMS = new Set(["litFactor", "shadeColorFactor", "diffuse"]);
const VOLATILE_UNIFORM = /time|uvanimation|phase|frame|random/iu;

type DescribableValue = {
  readonly isColor?: boolean;
  readonly isTexture?: boolean;
  readonly isVector2?: boolean;
  readonly isVector3?: boolean;
  readonly isVector4?: boolean;
  readonly isQuaternion?: boolean;
  readonly uuid?: string;
  readonly version?: number;
  readonly elements?: ArrayLike<number>;
  readonly r?: number;
  readonly g?: number;
  readonly b?: number;
  toArray?: () => number[];
};

function round(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 10_000) / 10_000 : 0;
}

/** WebGPU 노드 재질은 공유 WebGL 렌더러가 그릴 수 없다. */
export function isCharacterFaceNodeMaterial(material: THREE.Material): boolean {
  return (material as THREE.Material & { readonly isNodeMaterial?: boolean }).isNodeMaterial === true;
}

/** 라이브 재질의 복제. 헤어 재질 칸(섞인 메시)은 그리지 않는다. */
export function cloneCharacterFaceMaterial(live: THREE.Material): THREE.Material {
  const created = live.clone();
  if (classifyMeshName(live.name).protected === "hair") created.visible = false;
  return created;
}

function describeValue(value: unknown): unknown {
  if (typeof value === "number") return round(value);
  if (value === null || value === undefined || typeof value === "boolean" || typeof value === "string") return value ?? null;
  if (Array.isArray(value)) return `[${value.length}]`;
  if (typeof value !== "object") return typeof value;
  const candidate = value as DescribableValue;
  if (candidate.isTexture) return `${candidate.uuid ?? "?"}:${candidate.version ?? 0}`;
  if (candidate.isColor) return [round(candidate.r ?? 0), round(candidate.g ?? 0), round(candidate.b ?? 0)];
  if ((candidate.isVector2 || candidate.isVector3 || candidate.isVector4 || candidate.isQuaternion) && candidate.toArray) {
    return candidate.toArray().map(round);
  }
  if (candidate.elements) return Array.from(candidate.elements, round);
  return "object";
}

function describeMaterial(material: THREE.Material): unknown {
  const iris = typeof material.userData?.[IRIS_ORIGINAL_KEY] === "string";
  const shader = material as THREE.Material & {
    readonly uniforms?: Record<string, { readonly value: unknown }>;
    readonly defines?: Record<string, unknown>;
    readonly color?: unknown;
    readonly emissive?: unknown;
    readonly map?: unknown;
  };
  const uniforms: Record<string, unknown> = {};
  if (shader.uniforms) {
    for (const name of Object.keys(shader.uniforms).sort()) {
      if (VOLATILE_UNIFORM.test(name) || (iris && IRIS_COLOR_UNIFORMS.has(name))) continue;
      uniforms[name] = describeValue(shader.uniforms[name]?.value);
    }
  } else {
    if (!iris) uniforms.color = describeValue(shader.color);
    uniforms.emissive = describeValue(shader.emissive);
    uniforms.map = describeValue(shader.map);
  }
  return [
    material.uuid, material.type, material.visible, material.transparent, round(material.opacity), material.side,
    round(material.alphaTest), material.depthWrite, shader.defines ?? null, uniforms,
  ];
}

/** 복제본이 따르는 라이브 메시 · 재질의 스타일 해시. 같으면 복제 재질을 그대로 쓰고 캐시 키도 같다. */
export function characterFaceHeadStyleSignature(meshPairs: ReadonlyMap<THREE.Object3D, THREE.Mesh>): string {
  const parts: unknown[] = [];
  for (const live of meshPairs.values()) {
    const materials = Array.isArray(live.material) ? live.material : [live.material];
    parts.push([live.visible, materials.map(describeMaterial)]);
  }
  return characterFaceRenderHash(parts);
}
