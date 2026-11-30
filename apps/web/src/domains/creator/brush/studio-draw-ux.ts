/**
 * Draw UX helpers — 상용 드로잉 앱(PicsArt/Procreate) 관례의 편의 계산.
 * Pure, no React.
 */

import { BRUSH_PRESETS, type BrushPreset } from "../studio-brush";
import {
  listStudioBrushTrayItems,
  type StudioBrushTrayCategory,
  type StudioBrushTrayItem,
} from "../studio-creative-ux";
import { matchesStudioToolSearch, studioToolSearchTerms } from "../studio-tool-search";

import {
  resolveStudioBrushEngineLaneLabelKo,
  studioBrushEngineLaneRowById,
} from "./studio-brush-engine-lane-catalog";
import { STUDIO_BRUSH_MATERIAL_GROUP_LABELS } from "./studio-brush-material-group";
import { studioBrushProductProfileSearchTerms } from "./studio-brush-product-profile";
import { isStudioV6BrushCatalogId } from "./studio-brush-v6-id";

import { STUDIO_BRUSH_OPACITY_RANGE, STUDIO_BRUSH_SIZE_RANGE } from "./studio-brush-size-range";

export { STUDIO_BRUSH_OPACITY_RANGE, STUDIO_BRUSH_SIZE_RANGE };

/** Size nudge steps (coarse when large). */
export function studioBrushSizeStep(current: number, direction: 1 | -1): number {
  const w = Number.isFinite(current) ? current : 6;
  let step = 1;
  if (w >= 40) step = 4;
  else if (w >= 20) step = 2;
  return step * direction;
}

export function adjustStudioBrushSize(width: unknown, delta: number): number {
  const w = typeof width === "number" && Number.isFinite(width) ? width : 6;
  const d = typeof delta === "number" && Number.isFinite(delta) ? delta : 0;
  return Math.min(
    STUDIO_BRUSH_SIZE_RANGE.max,
    Math.max(STUDIO_BRUSH_SIZE_RANGE.min, Math.round(w + d))
  );
}

export function adjustStudioBrushOpacity(opacity: unknown, delta: number): number {
  const o = typeof opacity === "number" && Number.isFinite(opacity) ? opacity : 1;
  const d = typeof delta === "number" && Number.isFinite(delta) ? delta : 0;
  const next = o + d;
  return Math.min(
    STUDIO_BRUSH_OPACITY_RANGE.max,
    Math.max(STUDIO_BRUSH_OPACITY_RANGE.min, Math.round(next * 100) / 100)
  );
}

export function filterStudioBrushLibraryItems(options: {
  category?: StudioBrushTrayCategory | "favorites" | "recent";
  query?: string;
  favoriteIds?: readonly string[];
  recentIds?: readonly string[];
  /** Optional extended catalogue supplied by the lazy library surface. */
  catalogItems?: readonly StudioBrushTrayItem[];
}): StudioBrushTrayItem[] {
  const terms = studioToolSearchTerms(options.query ?? "");
  const favoriteIds = options.favoriteIds ?? [];
  const recentIds = options.recentIds ?? [];
  const category = options.category ?? "all";

  const allItems = options.catalogItems ?? listStudioBrushTrayItems("all");
  let items: readonly StudioBrushTrayItem[];
  if (category === "favorites" || category === "recent") {
    // Most catalogue views never need id lookup. Build the map only for personal ordering lanes,
    // keeping every ordinary search/material filter allocation-linear as the library grows.
    const byId = new Map(allItems.map((item) => [item.id, item]));
    const ids = category === "favorites" ? favoriteIds : recentIds;
    items = [...new Set(ids)]
      .map((id) => byId.get(id))
      .filter((item): item is StudioBrushTrayItem => Boolean(item));
  } else if (category === "all" || category === "expressive") {
    items = category === "all"
      ? allItems
      : allItems.filter((item) => item.category === "expressive");
  } else if (category === "beginner") {
    items = allItems.filter((item) => item.category === "beginner");
  } else if (category === "nextgen") {
    items = allItems.filter((item) => isStudioV6BrushCatalogId(item.id));
  } else {
    items = allItems.filter((item) => item.mediaGroup === category);
  }

  if (!terms.length) return [...items];
  return items.filter((item) => {
    const engineLane = studioBrushEngineLaneRowById(item.id);
    const engineLaneLabel = resolveStudioBrushEngineLaneLabelKo(item.id);
    return matchesStudioToolSearch(terms, [
      item.name,
      item.shortName,
      item.hint,
      item.id,
      item.mediaGroup,
      STUDIO_BRUSH_MATERIAL_GROUP_LABELS[item.mediaGroup],
      engineLane?.lane ?? "",
      engineLane?.engine ?? "",
      engineLane?.engineVariant ?? "",
      engineLane?.family ?? "",
      engineLaneLabel ?? "",
      ...(item.searchAliases ?? []),
      ...studioBrushProductProfileSearchTerms(item),
    ]);
  });
}

export function studioBrushPresetById(id: unknown): BrushPreset | null {
  if (typeof id !== "string" || !id) return null;
  return BRUSH_PRESETS.find((preset) => preset.id === id) ?? null;
}

/**
 * 브러시 라이브러리 탭 — 재질 축 하나로 정리했다.
 *
 * "프로"와 "엔진" 탭은 삭제했다. 둘 다 브러시가 어떤 재료를 남기는지 말해주지 않는 구현 티어라,
 * 유화 리본과 수채 과립이 "엔진" 한 칸에 뒤섞여 있었고 프로시저럴 브러시는 재질과 무관하게 한 덩어리였다.
 * 지금은 잉크·연필·마커·수채·유화·에어·파스텔·질감·톤·효과 열 갈래이며, 각 항목의 소속은
 * 렌더 계약에서 파생되므로 새 브러시가 추가돼도 손으로 표를 고칠 일이 없다.
 */
export const STUDIO_BRUSH_LIBRARY_TABS: readonly {
  id: StudioBrushTrayCategory | "favorites" | "recent";
  label: string;
  title: string;
}[] = [
  { id: "favorites", label: "즐겨찾기", title: "즐겨찾기 브러시" },
  { id: "recent", label: "최근 사용", title: "최근 사용한 브러시" },
  { id: "all", label: "전체", title: "모든 브러시" },
  { id: "nextgen", label: "재료", title: "재질 엔진, 엔진을 자동으로 바꾸지 않아요" },
  { id: "beginner", label: "시작 도구", title: "자주 쓰는 기본 표현부터 선택" },
  { id: "ink", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.ink, title: "펜, G펜, 붓펜으로 균일한 선부터 필압 테이퍼까지" },
  { id: "pencil", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.pencil, title: "연필과 흑연의 종이결 그레인" },
  { id: "marker", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.marker, title: "마커와 형광펜의 넓은 획, 겹쳐 칠하는 채색" },
  { id: "watercolor", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.watercolor, title: "수채, 수묵, 과슈의 물 번짐과 물감 도포" },
  { id: "oil", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.oil, title: "유화, 아크릴, 임파스토의 강모결과 두께" },
  { id: "airbrush", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.airbrush, title: "에어, 스프레이, 스플래터의 부드러운 입자" },
  { id: "pastel", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.pastel, title: "파스텔, 목탄, 크레용, 초크의 마른 가루" },
  { id: "texture", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.texture, title: "천, 암석, 나뭇잎, 털 같은 재질 스탬프" },
  { id: "tone", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.tone, title: "스크린톤, 망점, 해칭" },
  { id: "fx", label: STUDIO_BRUSH_MATERIAL_GROUP_LABELS.fx, title: "네온, 글로우, 글리터, 비, 눈, 불꽃" },
];
