/**
 * 브러시 라이브러리 UI 정본 중복 정리 · 별칭 fallback · 64×32 지문 프리뷰 지연 합성 뷰 모델.
 * O(N²) 전체 감사를 마운트 시 동기 실행하지 않고 사전 계산된 16클러스터 표 + 단일 브러시 LRU 지문 합성을 사용한다.
 */

import {
  BRUSH_CATEGORY_PHYSICAL_STRATEGIES,
  type BrushMediaCategoryId,
} from "./catalog-uniqueness-audit/brush-category-physical-strategies";
import {
  PRECOMPUTED_VISUAL_DEDUPE_CLUSTER_RECORDS,
  synthesizeBrushFingerprint64x32,
  type BrushFingerprintMetrics,
  type VisualDedupeAuditClusterRecord,
} from "./catalog-uniqueness-audit/brush-fingerprint-synthesizer";

import { resolveStudioBrushWithAuditFallbackId } from "./studio-brush-canonical-dedupe";
import { STUDIO_BRUSH_CATALOG_ALIAS_ENTRIES } from "./studio-brush-catalog-aliases";

import type { StudioBrushTrayItem } from "../workspace/creative-ux";

export interface StudioBrushDedupeVariantBadge {
  readonly id: string;
  readonly fallbackCanonicalId: string;
  readonly isCanonical: boolean;
  readonly relationLabelKo: string;
}

export interface StudioBrushDedupeClusterView {
  readonly clusterId: string;
  readonly canonicalId: string;
  readonly canonicalLabelKo: string;
  readonly resolution: VisualDedupeAuditClusterRecord["resolution"];
  readonly baselineRmse: number;
  readonly variants: readonly StudioBrushDedupeVariantBadge[];
  readonly noteKo: string;
}

export interface StudioBrushFingerprintCell {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly opacity: number;
}

export interface StudioBrushFingerprintSvgBackdrop {
  readonly uid: string;
  readonly mediaCategory: BrushMediaCategoryId;
  readonly cells: readonly StudioBrushFingerprintCell[];
  readonly metrics: BrushFingerprintMetrics;
}

export type ProceduralMotifPrimitive =
  | { readonly kind: "path"; readonly d: string; readonly opacity?: number; readonly strokeWidth?: number; readonly strokeDasharray?: string; readonly fillNone?: boolean }
  | { readonly kind: "ellipse"; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number; readonly opacity?: number }
  | { readonly kind: "rect"; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly rx?: number; readonly opacity?: number }
  | { readonly kind: "circle"; readonly cx: number; readonly cy: number; readonly r: number; readonly opacity?: number };

export interface ProceduralMotifGroupSpec {
  readonly groupTransform?: string;
  readonly mode: "fill" | "stroke" | "leaf";
  readonly opacityFactor: number;
  readonly items: readonly ProceduralMotifPrimitive[];
}

const CLUSTER_BY_ID_INDEX: ReadonlyMap<string, StudioBrushDedupeClusterView> = (() => {
  const byId = new Map<string, StudioBrushDedupeClusterView>();
  const aliasesByCanonical = new Map<string, string[]>();
  for (const entry of STUDIO_BRUSH_CATALOG_ALIAS_ENTRIES) {
    const list = aliasesByCanonical.get(entry.canonicalId) ?? [];
    list.push(entry.aliasId);
    aliasesByCanonical.set(entry.canonicalId, list);
  }
  const registerView = (view: StudioBrushDedupeClusterView) => {
    if (!byId.has(view.canonicalId)) byId.set(view.canonicalId, view);
    for (const v of view.variants) {
      if (!byId.has(v.id)) byId.set(v.id, view);
    }
  };
  const uiAliasMapping: Readonly<Record<string, readonly string[]>> = {
    "dup-cluster-01": ["gpen", "g-pen-flex"],
    "dup-cluster-02": ["ink-wash", "ink-wash--hanji"],
    "dup-cluster-03": ["calligraphy-brush", "flat-ink"],
    "dup-cluster-04": ["soft-brush", "watercolor-blender"],
    "dup-cluster-05": ["oil", "oil-impasto-heavy", "oil--impasto-ribbon", "palette-knife-edge"],
    "dup-cluster-06": ["gpen", "maru-pen-fine"],
    "dup-cluster-07": ["charcoal", "crayon-wax-bold", "chalk"],
    "dup-cluster-08": ["pencil", "pencil-grain"],
    "dup-cluster-09": ["pencil-tilt-shading", "pencil-2b"],
    "dup-cluster-10": ["airbrush", "airbrush-grand-soft"],
    "dup-cluster-11": ["pixel-square", "crisp-ink"],
  };
  for (const cluster of PRECOMPUTED_VISUAL_DEDUPE_CLUSTER_RECORDS) {
    const mergedIds = new Set<string>([
      cluster.canonicalBrushId,
      ...cluster.variantBrushIds,
      ...(uiAliasMapping[cluster.clusterId] ?? []),
      ...(aliasesByCanonical.get(cluster.canonicalBrushId) ?? []),
    ]);
    const variants: StudioBrushDedupeVariantBadge[] = [...mergedIds].map((id) => ({
      id,
      fallbackCanonicalId: resolveStudioBrushWithAuditFallbackId(id),
      isCanonical: id === cluster.canonicalBrushId,
      relationLabelKo: id === cluster.canonicalBrushId
        ? "대표 정본"
        : cluster.resolution === "merged-canonical"
          ? "별칭 통합(호환 유지)"
          : "물리 파라미터 차별화",
    }));
    const view = Object.freeze({
      clusterId: cluster.clusterId,
      canonicalId: cluster.canonicalBrushId,
      canonicalLabelKo: cluster.canonicalLabelKo,
      resolution: cluster.resolution,
      baselineRmse: cluster.baselineRmse,
      variants: Object.freeze(variants),
      noteKo: cluster.noteKo,
    });
    registerView(view);
  }
  for (const [canonicalId, aliases] of aliasesByCanonical) {
    if (byId.has(canonicalId)) continue;
    const variants: StudioBrushDedupeVariantBadge[] = [
      { id: canonicalId, fallbackCanonicalId: canonicalId, isCanonical: true, relationLabelKo: "대표 정본" },
      ...aliases.map((id) => ({ id, fallbackCanonicalId: canonicalId, isCanonical: false, relationLabelKo: "별칭 통합(호환 유지)" })),
    ];
    registerView(Object.freeze({
      clusterId: `alias-group:${canonicalId}`,
      canonicalId,
      canonicalLabelKo: canonicalId,
      resolution: "merged-canonical",
      baselineRmse: 0.012,
      variants: Object.freeze(variants),
      noteKo: "카탈로그 별칭 ID 정본 통합 및 레거시 fallback 유지",
    }));
  }
  return byId;
})();

/** 선택 브러시에 연결된 시각 중복 클러스터 및 유사 변형 N종 정보를 O(1) 조회한다. */
export function resolveStudioBrushDedupeClusterView(brushId: string): StudioBrushDedupeClusterView | null {
  const direct = CLUSTER_BY_ID_INDEX.get(brushId);
  if (direct) return direct;
  const fallback = resolveStudioBrushWithAuditFallbackId(brushId);
  return CLUSTER_BY_ID_INDEX.get(fallback) ?? null;
}

/** 사전 계산된 16개 시각 중복 클러스터 요약 통계를 반환한다(동기 전수 감사 없음). */
export function listStudioBrushDedupeClustersSummary(): Readonly<{
  readonly totalClusters: number;
  readonly baselineDuplicatePairs: number;
  readonly mergedCanonicalCount: number;
  readonly differentiatedCount: number;
  readonly clusters: readonly VisualDedupeAuditClusterRecord[];
}> {
  const clusters = PRECOMPUTED_VISUAL_DEDUPE_CLUSTER_RECORDS;
  const mergedCanonicalCount = clusters.filter((c) => c.resolution === "merged-canonical").length;
  return Object.freeze({
    totalClusters: clusters.length,
    baselineDuplicatePairs: 46,
    mergedCanonicalCount,
    differentiatedCount: clusters.length - mergedCanonicalCount,
    clusters,
  });
}

const GROUP_TO_CATEGORY: Partial<Record<StudioBrushTrayItem["mediaGroup"], BrushMediaCategoryId>> = {
  eraser: "kneaded-eraser", watercolor: "watercolor", oil: "oil-impasto", pencil: "pencil", pastel: "pastel", marker: "marker", ink: "gpen-ink", airbrush: "airbrush",
};

function mapCatalogBrushToMediaCategory(item: Pick<StudioBrushTrayItem, "id" | "mediaGroup" | "operation">): BrushMediaCategoryId {
  if (item.operation === "erase") return "kneaded-eraser";
  if (item.id.includes("charcoal")) return "charcoal";
  if (item.id.includes("crayon")) return "crayon";
  if (item.id.includes("gouache") || item.id.includes("acrylic")) return "acrylic-gouache";
  return GROUP_TO_CATEGORY[item.mediaGroup] ?? "pencil";
}

function hashBrushKey(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000 / 1000;
}

const lazyPreviewCache = new Map<string, StudioBrushFingerprintSvgBackdrop>();
const MAX_LAZY_PREVIEW_CACHE = 256;

/** `synthesizeBrushFingerprint64x32`를 단일 브러시 타일 단위로 지연 합성해 64×32 스트로크 질감 SVG 셀로 변환한다. */
export function synthesizeLazyBrushFingerprintBackdrop(
  item: Pick<StudioBrushTrayItem, "id" | "mediaGroup" | "defaultOpacity" | "operation">,
): StudioBrushFingerprintSvgBackdrop {
  const key = `${item.id}:${item.mediaGroup}:${item.defaultOpacity}:${item.operation}`;
  const cached = lazyPreviewCache.get(key);
  if (cached) {
    lazyPreviewCache.delete(key);
    lazyPreviewCache.set(key, cached);
    return cached;
  }
  const category = mapCatalogBrushToMediaCategory(item);
  const strategy = BRUSH_CATEGORY_PHYSICAL_STRATEGIES[category];
  const jitter = hashBrushKey(item.id);
  const fp = synthesizeBrushFingerprint64x32({
    uid: `preview:${item.id}`,
    id: item.id,
    sourceCatalog: "global-master",
    nameKo: item.id,
    nameEn: item.id,
    rawCategory: item.mediaGroup,
    operation: item.operation === "erase" ? "erase" : "paint",
    aspectRatio: Math.max(0.24, Math.min(1, strategy.tipAspectRatio + (jitter - 0.5) * 0.16)),
    spacingRatio: 0.08 + jitter * 0.08,
    scatter01: Math.min(1, strategy.targetFeatures.edgeRoughness * 0.3),
    taper01: strategy.velocityTaper01,
    features: {
      ...strategy.targetFeatures,
      opacityCoverage: Math.min(1, Math.max(0.18, item.defaultOpacity || strategy.targetFeatures.opacityCoverage)),
      toothContrast: Math.min(1, Math.max(0, strategy.targetFeatures.toothContrast + (jitter - 0.5) * 0.12)),
    },
  });
  const cells: StudioBrushFingerprintCell[] = [];
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 12; col += 1) {
      const px = Math.min(63, Math.floor((col + 0.5) * (64 / 12)));
      const py = Math.min(31, Math.floor((row + 0.5) * (32 / 4)));
      const v = fp.pixels[py * 64 + px] ?? 0;
      if (v <= 0.16) continue;
      cells.push(Object.freeze({ x: Number((8 + col * 8).toFixed(1)), y: Number((6 + row * 5.5).toFixed(1)), width: Number((5.2 + Math.min(2.6, v * 2.4)).toFixed(1)), height: Number((2.2 + Math.min(2.4, v * 2.2)).toFixed(1)), opacity: Number(Math.min(0.32, Math.max(0.05, v * 0.28)).toFixed(3)) }));
    }
  }
  const result: StudioBrushFingerprintSvgBackdrop = Object.freeze({ uid: fp.uid, mediaCategory: category, cells: Object.freeze(cells), metrics: fp.metrics });
  if (lazyPreviewCache.size >= MAX_LAZY_PREVIEW_CACHE) {
    const oldest = lazyPreviewCache.keys().next().value;
    if (oldest !== undefined) lazyPreviewCache.delete(oldest);
  }
  lazyPreviewCache.set(key, result);
  return result;
}

/** 절차적 브러시 팩 미리보기 SVG 모티프 원시 도형을 비음수 좌표로 생성한다. */
export function buildProceduralBrushMotifPrimitives(id: string, hash: number, phase: number): ProceduralMotifGroupSpec {
  if (id.includes("heart")) {
    return { mode: "fill", opacityFactor: 0.72, groupTransform: `translate(${phase * 3} 0)`, items: [
      { kind: "path", d: "M72 13 C72 8 80 7 81 13 C83 7 91 8 91 13 C91 19 81 24 81 24 C81 24 72 19 72 13Z" },
      { kind: "path", d: "M58 19 C58 16 63 15 64 19 C65 15 70 16 70 19 C70 23 64 26 64 26 C64 26 58 23 58 19Z", opacity: 0.62 },
    ] };
  }
  if (id.includes("footstep")) {
    return { mode: "fill", opacityFactor: 0.72, groupTransform: `rotate(${phase * 8 - 4} 75 17)`, items: [
      { kind: "ellipse", cx: 64, cy: 20, rx: 3.2, ry: 6.2 }, { kind: "circle", cx: 61, cy: 12, r: 1.5 }, { kind: "circle", cx: 64, cy: 10.5, r: 1.35 }, { kind: "circle", cx: 67, cy: 11.5, r: 1.2 },
      { kind: "ellipse", cx: 79, cy: 14, rx: 3.2, ry: 6.2 }, { kind: "circle", cx: 76, cy: 6, r: 1.5 }, { kind: "circle", cx: 79, cy: 4.5, r: 1.35 }, { kind: "circle", cx: 82, cy: 5.5, r: 1.2 },
    ] };
  }
  if (id.includes("checker")) {
    const items: ProceduralMotifPrimitive[] = [];
    for (let i = 0; i < 12; i += 1) {
      const col = i % 6;
      const row = Math.floor(i / 6);
      if ((col + row) % 2 === 0) items.push({ kind: "rect", x: 55 + col * 6, y: 10 + row * 6, width: 6, height: 6 });
    }
    return { mode: "fill", opacityFactor: 0.58, groupTransform: `translate(${phase * 2} 0)`, items };
  }
  if (id.includes("leaf") || id.includes("foliage") || id.includes("grass") || id.includes("vine") || id.includes("willow")) {
    return { mode: "leaf", opacityFactor: 0.62, items: Array.from({ length: 6 }, (_, i) => ({
      kind: "path" as const, d: `translate(${53 + i * 7 + ((hash >>> (i % 8)) & 3)} ${10 + ((hash >>> ((i + 3) % 12)) & 11)}) rotate(${-38 + ((hash >>> ((i + 5) % 16)) & 63)})`,
    })) };
  }
  if (id.includes("rake") || id.includes("hair") || id.includes("stripe") || id.includes("roller")) {
    const count = 3 + (hash % 4);
    return { mode: "stroke", opacityFactor: 0.62, items: Array.from({ length: count }, (_, i) => ({
      kind: "path" as const, d: `M50 ${9 + i * (15 / Math.max(1, count - 1))} C62 ${7 + i * 3 + phase * 2}, 74 ${23 - i * 2}, 92 ${10 + i * 2.4}`,
      strokeWidth: 0.65 + ((hash >>> i) & 3) * 0.28, strokeDasharray: id.includes("rough") || id.includes("dry") ? `${2 + i} ${1.5 + phase}` : undefined,
    })) };
  }
  if (id.includes("square") || id.includes("blade") || id.includes("flat") || id.includes("block") || id.includes("marker")) {
    return { mode: "fill", opacityFactor: 0.5, groupTransform: `rotate(${phase * 18 - 9} 74 17)`, items: [
      { kind: "rect", x: 53, y: 9 + phase * 3, width: 13 + (hash % 9), height: 4 + ((hash >>> 4) % 6), rx: id.includes("square") ? 0 : 1.5 },
      { kind: "rect", x: 72 + phase * 4, y: 16 - phase * 3, width: 17 - (hash % 5), height: 3 + ((hash >>> 7) % 5), rx: 1, opacity: 0.58 },
    ] };
  }
  if (id.includes("oval")) {
    return { mode: "fill", opacityFactor: 0.56, groupTransform: `rotate(${phase * 36 - 18} 74 17)`, items: [
      { kind: "ellipse", cx: 60, cy: 17, rx: 4 + (hash % 4), ry: 2 + ((hash >>> 3) % 3) },
      { kind: "ellipse", cx: 75, cy: 15, rx: 6 + ((hash >>> 5) % 4), ry: 2.5 + ((hash >>> 8) % 3), opacity: 0.72 },
      { kind: "ellipse", cx: 89, cy: 19, rx: 3 + ((hash >>> 10) % 3), ry: 2 + ((hash >>> 12) % 2), opacity: 0.48 },
    ] };
  }
  return { mode: "fill", opacityFactor: 0.44, items: Array.from({ length: 8 }, (_, i) => ({
    kind: "circle" as const, cx: 51 + i * 5.4 + ((hash >>> (i % 16)) & 3), cy: 9 + ((hash >>> ((i + 5) % 19)) & 15), r: 0.7 + ((hash >>> ((i + 9) % 21)) & 3) * 0.45,
  })) };
}
