/**
 * 드로잉 툴 브러시 통합 정본(canonical) 중복 제거 및 단축 라벨 충돌 해소 계층.
 *
 * - Classic 카탈로그(코어 + 프로 팩, 비검역 246종)와 V6 재료 카탈로그(158종)가
 *   합쳐진 아티스트 라이브러리(404종)에서 중복 ID·동일 12슬롯 중복·교차 카탈로그
 *   중복·단축 라벨(`shortName`) 충돌을 단일 규칙으로 관리한다.
 * - 기존 저장 문서, 즐겨찾기, 최근 목록, 링크의 레거시/별칭 ID는 100% 정본 fallback으로
 *   복원·재생되며 카탈로그 UI 노출에서만 중복 노출을 차단한다.
 */
import { BRUSH_STUDIO_V6_COMMERCIAL_REPLACEMENT_MAP } from "./stroke-sandbox/brush-studio-recipe-duplicate-audit";

import { studioV6BrushCatalogId } from "./studio-brush-id";

import type { StudioBrushCatalogItem } from "./studio-brush-catalog-core";
import { resolveCanonicalStudioBrushCatalogId, STUDIO_BRUSH_CATALOG_ALIAS_TO_CANONICAL } from "./studio-brush-catalog-aliases";

/**
 * 상용 허용 프로필(`permissive-only`)에서 차단되는 구형 `v6:mixbox-*` 브러시를
 * 대응하는 상용 안전 정본(`v6:km7-*`·`v6:*`)으로 안내하는 대체 매핑.
 */
export const STUDIO_BRUSH_CATALOG_COMMERCIAL_REPLACEMENT_MAP: Readonly<Record<string, string>> =
  Object.freeze(
    Object.fromEntries(
      Object.entries(BRUSH_STUDIO_V6_COMMERCIAL_REPLACEMENT_MAP).map(([legacyId, replacementId]) => [
        studioV6BrushCatalogId(legacyId),
        studioV6BrushCatalogId(replacementId),
      ]),
    ),
  );

/**
 * 카탈로그 단축 라벨(`shortName`) 충돌(공백 정규화 기준 8개 그룹 · 27종)을 0건으로 해소하는 고유 단축명 표.
 * 기존 `name.slice(0, 4)` 절단으로 인해 `"수묵 ·"`(7종), `"수채 ·"`(4종), `"유화 ·"`(4종),
 * `"붓 ·"`(3종), `"파스텔"`(3종), `"MyPa"`(2종), `"G펜"`(2종), `"크레용"`(2종)이 동일 표기되던 문제를 교정한다.
 */
export const STUDIO_BRUSH_DISTINCT_SHORT_NAME_BY_ID: Readonly<Record<string, string>> =
  Object.freeze({
    "g-pen-flex": "탄력G펜",
    "crayon--klecks-stamp": "크레용스탬",
    "chalk--klecks-stamp": "초크스탬",
    "watercolor--granular": "과립번짐",
    "watercolor--edge-bloom": "엣지블룸",
    "watercolor--curtis-bake": "백런수채",
    "watercolor--granulating-bake": "입자침전",
    "ink-wash--sumi-core": "농묵코어",
    "ink-wash--fiber-feather": "생지번짐",
    "ink-wash--chroma-halo": "크로마후광",
    "ink-wash--bleed-halo": "맑은번짐",
    "ink-wash--living-bake": "정착건조",
    "ink-wash--moxi-bake": "먹번짐",
    "ink-wash--dry-brush": "수묵갈필",
    "oil--flat-ribbon": "플랫리본",
    "oil--impasto-ribbon": "임파스토",
    "oil--knife-edge": "유화나이프",
    "brush--bristle-physics": "물리강모",
    "pastel-highlighter": "파스형광",
    "pastel--soft-stamp": "소프스탬",
    "brush--dry-rake": "드라이갈퀴",
    "brush--impasto-relief": "릴리프붓",
    "brush--bristle-depletion": "강모고갈",
    "mypaint-cc0--ink-blot": "잉크블롯",
    "mypaint-cc0--watercolor-fringe": "수채프린지",
  });

/**
 * 브러시 ID와 이름에서 충돌 없는 읽기 쉬운 단축 라벨을 생성한다.
 */
export function studioBrushDistinctShortName(
  id: string,
  name: string,
  fallbackShortName: string,
): string {
  const override = STUDIO_BRUSH_DISTINCT_SHORT_NAME_BY_ID[id];
  if (override) return override;
  const trimmed = fallbackShortName.trim();
  if (trimmed.length >= 2 && !trimmed.endsWith("·")) return fallbackShortName;
  const variant = name.includes("·") ? name.split("·").slice(1).join(" ").trim() : name.trim();
  const compact = variant.replace(/\s+/gu, "");
  return compact.slice(0, 6) || fallbackShortName;
}

/**
 * 카탈로그 ID가 정본으로 흡수된 중복 별칭인지 판별한다.
 */
export function isStudioBrushCatalogDuplicateAliasId(catalogId: string): boolean {
  return Object.prototype.hasOwnProperty.call(STUDIO_BRUSH_CATALOG_ALIAS_TO_CANONICAL, catalogId);
}

/**
 * 상용 허용 프로필에서 대체 정본이 존재하는 구형 `v6:mixbox-*` ID인지 조회한다.
 */
export function resolveStudioBrushCatalogCommercialReplacementId(catalogId: string): string | null {
  return STUDIO_BRUSH_CATALOG_COMMERCIAL_REPLACEMENT_MAP[catalogId] ?? null;
}

/**
 * 카탈로그 목록에서 중복 별칭 및 동일 ID를 제거한 정본 노출 목록을 반환한다.
 */
export function dedupeStudioBrushCatalogItems<
  T extends Pick<StudioBrushCatalogItem, "id">,
>(
  items: readonly T[],
  options: { readonly excludeCommercialSuperseded?: boolean } = {},
): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (isStudioBrushCatalogDuplicateAliasId(item.id)) continue;
    if (
      options.excludeCommercialSuperseded
      && resolveStudioBrushCatalogCommercialReplacementId(item.id) !== null
    ) {
      continue;
    }
    const canonicalId = resolveCanonicalStudioBrushCatalogId(item.id);
    if (seen.has(canonicalId)) continue;
    seen.add(canonicalId);
    result.push(item);
  }
  return result;
}

export interface StudioBrushShortNameCollision {
  readonly shortName: string;
  readonly ids: readonly string[];
}

/**
 * 카탈로그 목록에서 단축 라벨(`shortName`)이 충돌하는 항목을 감사한다.
 */
export function auditStudioBrushShortNameCollisions(
  items: readonly Pick<StudioBrushCatalogItem, "id" | "shortName">[],
): readonly StudioBrushShortNameCollision[] {
  const byShortName = new Map<string, string[]>();
  for (const item of items) {
    const key = item.shortName.trim();
    const bucket = byShortName.get(key) ?? [];
    bucket.push(item.id);
    byShortName.set(key, bucket);
  }
  const collisions: StudioBrushShortNameCollision[] = [];
  for (const [shortName, ids] of byShortName) {
    if (ids.length > 1) {
      collisions.push(Object.freeze({ shortName, ids: Object.freeze(ids) }));
    }
  }
  return Object.freeze(collisions);
}

/**
 * 시각 중복 감사 클러스터(교차 카탈로그 레거시 ID 포함)의 100% 정본 fallback 별칭 매핑.
 * UI 카탈로그 노출 수 계약을 깨지 않고 저장 문서·즐겨찾기·최근 목록의 레거시 ID 복원에 사용된다.
 */
export const STUDIO_BRUSH_AUDIT_ALIAS_TO_CANONICAL: Readonly<Record<string, string>> =
  Object.freeze({
    "gm-webtoon-real-gpen-pro": "g-pen-flex",
    "gm-webtoon-felt-cartoon-liner": "g-pen-flex",
    "gm-oriental-bold-flat-calligraphy": "calligraphy-brush",
    "procreate-shale-brush": "calligraphy-brush",
    "shale-brush": "calligraphy-brush",
    "gm-oriental-hanji-bleed-ink": "ink-wash",
    "gm-blend-wet-watercolor-blender": "blending-stump",
    "csp-oil-paint": "oil-paint",
    "csp-g-pen": "g-pen",
    "csp-charcoal": "charcoal-rough",
    "csp-real-pencil": "pencil-grain",
    "procreate-6b-pencil": "pencil-6b",
    "dot-pen": "pixel-pen",
    "magma-pixel-crisp-1px": "pixel-pen",
  });

/**
 * 카탈로그·V6·감사 레거시 별칭 ID까지 포함해 100% 정본 fallback ID를 해석한다.
 */
export function resolveStudioBrushWithAuditFallbackId(catalogId: string): string {
  const canonical = resolveCanonicalStudioBrushCatalogId(catalogId);
  return STUDIO_BRUSH_AUDIT_ALIAS_TO_CANONICAL[canonical] ?? canonical;
}
