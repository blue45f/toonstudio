import type { MarketRightsFilterId } from "../pages/market-home-csv";

import type { SceneId } from "@/shared/components/scene/scene-media";

/** 가까이 본 도구 그림이 있는 종류 여섯 가지. */
export type MarketKindArtId = "brush" | "background" | "figure" | "tone" | "balloon" | "model";

/** 마켓 첫 화면의 종류 일곱 가지. art가 있으면 도구 그림, 없으면 장면을 쓴다. */
export type MarketKindTile = ({ readonly id: MarketKindArtId; readonly art: MarketKindArtId } | { readonly id: "props"; readonly scene: SceneId }) & {
  readonly ko: string;
  readonly en: string;
  readonly kind: string;
  readonly tag?: string;
};

export const MARKET_KIND_TILES: readonly MarketKindTile[] = [
  { id: "brush", art: "brush", ko: "브러시", en: "Brush", kind: "brush" },
  { id: "background", art: "background", ko: "배경", en: "Scene", kind: "asset", tag: "배경" },
  { id: "figure", art: "figure", ko: "인물", en: "Figure", kind: "3d-preset", tag: "포즈" },
  { id: "tone", art: "tone", ko: "톤", en: "Tone", kind: "asset", tag: "톤" },
  { id: "balloon", art: "balloon", ko: "말풍선", en: "Balloon", kind: "asset", tag: "말풍선" },
  { id: "model", art: "model", ko: "3D", en: "3D", kind: "3d-asset" },
  { id: "props", scene: "drawer", ko: "소품", en: "Props", kind: "asset", tag: "소품" },
];

/** 홈에서 고른 이용 조건을 종류별 목록 주소에도 그대로 싣는다. */
export function marketKindTileHref(tile: Pick<MarketKindTile, "kind" | "tag">, rights: MarketRightsFilterId): string {
  const params = new URLSearchParams({ kind: tile.kind });
  if (tile.tag) params.set("tag", tile.tag);
  if (rights === "free-cc0" || rights === "team-ready") params.set("license", "cc0-1.0");
  if (rights === "commercial") params.set("commercial", "true");
  if (rights === "no-ai") params.set("containsAi", "false");
  return `/market/browse?${params.toString()}`;
}

/** 마켓 기록의 종류와 태그를 첫 화면 여섯 종류 중 하나로 옮긴다. */
export function marketKindArtForRecord(kind: string, tags: readonly string[] = []): MarketKindArtId {
  if (kind === "brush") return "brush";
  if (kind === "3d-asset") return "model";
  if (kind === "3d-preset") return "figure";
  if (kind === "palette" || kind === "filter") return "tone";
  if (tags.some((tag) => tag.includes("말풍선") || /balloon/iu.test(tag))) return "balloon";
  if (tags.some((tag) => tag.includes("톤") || /tone/iu.test(tag))) return "tone";
  return "background";
}

/** 색만으로 구분하지 않도록 조건마다 모양이 다르다. */
export const MARKET_RIGHTS_MARKS: readonly { readonly id: Exclude<MarketRightsFilterId, "all">; readonly ko: string; readonly en: string; readonly shape: "circle" | "square" | "triangle" | "diamond" }[] = [
  { id: "free-cc0", ko: "무료·CC0", en: "Free · CC0", shape: "circle" },
  { id: "commercial", ko: "상업 허용", en: "Commercial OK", shape: "square" },
  { id: "no-ai", ko: "No-AI", en: "No-AI", shape: "triangle" },
  { id: "team-ready", ko: "팀 공유", en: "Team share", shape: "diamond" },
];

