/**
 * 「외곽선 색 따라가기」 3D 펜선의 색(G03 D10). 색은 렌더할 때마다 정하고 획에는 굽지 않는다 — 획에는 직접 고른
 * `color` 만 남고, 외곽선 색을 못 구할 때 그 색으로 그린다.
 *
 * 순서:
 *  1. 세션 외곽선 색 — 셰이퍼 재질 설정의 `outlineColorHex`(화풍 팩 브리지
 *     `character-sculpt-art-style-bridge.ts` 가 정한 값). 툰 재질 동기화(`character-toon-material-uniforms.ts`)와
 *     같은 규칙으로 쓴다: 모델링 보기가 아니고, 앞뒤 공백을 뺀 값이 `#rrggbb` 일 때만.
 *  2. 원본 메시 재질의 지금 외곽선 색 — MToon `outlineColorFactor`. 획이 놓인 삼각형의 재질을 먼저 본다.
 *  3. 획에 저장된 `color`.
 */
import { Color } from "three";

import { isStudioVrmMtoonMaterial, type StudioVrmMtoonBrand } from "../../vrm/studio-vrm-mtoon-brand";

import type { CharacterSurfaceInkStyle } from "../../contracts/character-document/character-surface-ink-schema";
import type { ToonMaterialSettings } from "../sculpt-workspace/character-toon-material-uniforms";
import type { Material, Mesh } from "three";

/** 외곽선 색을 고를 때 보는 세션 설정 — 셰이퍼 재질 설정(`ToonMaterialSettings`)의 일부다. */
export type CharacterSurfaceInkOutlineSettings = Pick<ToonMaterialSettings, "outlineColorHex" | "shaderMode">;

const HEX_COLOR = /^#[0-9a-f]{6}$/iu;

/** 세션 외곽선 색(`#rrggbb`, 소문자). 모델링 보기이거나 형식이 틀리면 null — 툰 재질 동기화와 같은 규칙이다. */
export function characterSurfaceInkSessionOutlineColor(
  settings: CharacterSurfaceInkOutlineSettings | null | undefined,
): string | null {
  if (!settings || settings.shaderMode === "modeling" || typeof settings.outlineColorHex !== "string") return null;
  const value = settings.outlineColorHex.trim();
  return HEX_COLOR.test(value) ? value.toLowerCase() : null;
}

type OutlineColorMaterial = Material & StudioVrmMtoonBrand & { readonly outlineColorFactor?: unknown };

function materialOutlineColor(material: Material | undefined): string | null {
  if (!material) return null;
  // 재질은 구조적 형식으로만 읽는다(@pixiv 패키지를 가져오지 않는다 — 툰 재질 동기화 · 선 범위와 같은 방식).
  const candidate = material as OutlineColorMaterial;
  if (!isStudioVrmMtoonMaterial(candidate)) return null;
  const factor = candidate.outlineColorFactor;
  return factor instanceof Color ? `#${factor.getHexString()}` : null;
}

/**
 * 메시 재질의 지금 외곽선 색. `triangleIndex` 가 있으면 그 삼각형을 그리는 재질(지오메트리 그룹)을 먼저 보고, 없거나
 * 외곽선 색이 없으면 메시의 첫 MToon 재질을 본다. MToon 이 아니면 null.
 */
export function characterSurfaceInkMeshOutlineColor(mesh: Mesh, triangleIndex: number | null = null): string | null {
  const materials: readonly Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (triangleIndex !== null && Number.isSafeInteger(triangleIndex) && triangleIndex >= 0 && materials.length > 1) {
    const offset = triangleIndex * 3;
    for (const group of mesh.geometry.groups) {
      if (offset < group.start || offset >= group.start + group.count) continue;
      const color = materialOutlineColor(materials[group.materialIndex ?? 0]);
      if (color) return color;
    }
  }
  for (const material of materials) {
    const color = materialOutlineColor(material);
    if (color) return color;
  }
  return null;
}

export interface CharacterSurfaceInkColorSourceSurface {
  /** 획이 놓인 원본 메시. 없으면 메시 외곽선 색을 건너뛴다. */
  readonly mesh: Mesh | null;
  /** 외곽선 색을 고를 삼각형(보통 첫 표면점의 삼각형). */
  readonly triangleIndex: number | null;
}

/** 획 하나를 지금 그릴 색. 'fixed'(또는 색 출처 없음)는 저장된 색 그대로다. */
export function resolveCharacterSurfaceInkColor(
  style: Pick<CharacterSurfaceInkStyle, "color" | "colorSource">,
  surface: CharacterSurfaceInkColorSourceSurface,
  sessionOutlineColor: string | null,
): string {
  if (style.colorSource !== "outline") return style.color;
  return sessionOutlineColor
    ?? (surface.mesh ? characterSurfaceInkMeshOutlineColor(surface.mesh, surface.triangleIndex) : null)
    ?? style.color;
}
