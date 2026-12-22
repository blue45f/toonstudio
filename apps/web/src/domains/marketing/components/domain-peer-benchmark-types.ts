/**
 * 10대 영역 서비스 간 상호 비교(Peer-to-Peer) 벤치마크 공용 계약 및 도메인 내비게이션 정의.
 *
 * - 특정 제품 홍보 일변도가 아니라 각 영역의 실제 주요 서비스끼리 2~4종 자유 비교할 수 있도록 설계했다.
 * - ToonStudio는 강제 고정이 아니라 선택 가능한 피어(자체 포지션)로 분리해 표시한다.
 * - 코드베이스 근거 경로와 공개 스펙 편집 지수(0~5)의 경계를 엄격히 구분한다.
 */

import type { SceneId } from "@/shared/components/scene/scene-media";

export type DomainBenchmarkLocale = "ko" | "en";

export interface DomainBilingualText {
  readonly ko: string;
  readonly en: string;
}

export type DomainPeerScore = 0 | 1 | 2 | 3 | 4 | 5;

export type DomainPeerId =
  | "ai-benchmarks"
  | "collab-benchmarks"
  | "market-benchmarks"
  | "virtual-office-benchmarks"
  | "story-benchmarks"
  | "lettering-benchmarks"
  | "publish-benchmarks"
  | "runtime-benchmarks"
  | "monetization-benchmarks"
  | "automation-benchmarks"
  | "3d-benchmarks";

export type ExtendedMetricStatus = "measured" | "contract" | "target";

export interface DomainBenchmarkAxis {
  readonly id: string;
  readonly label: DomainBilingualText;
  readonly shortLabel: DomainBilingualText;
  readonly description: DomainBilingualText;
}

export interface DomainServiceCategory {
  readonly id: string;
  readonly label: DomainBilingualText;
}

export interface DomainServiceProfile {
  readonly id: string;
  readonly name: string;
  readonly nameEn?: string;
  readonly shortName: string;
  readonly categoryId: string;
  readonly isSelfPosition?: boolean;
  readonly roleBadge: DomainBilingualText;
  readonly summary: DomainBilingualText;
  readonly strengths: DomainBilingualText;
  readonly limits: DomainBilingualText;
  readonly bestPairing: DomainBilingualText;
  readonly pricing: DomainBilingualText;
  readonly platform: DomainBilingualText;
  readonly officialUrl: string;
  readonly scores: Readonly<Record<string, DomainPeerScore>>;
  /** 점수마다 붙는 한 줄 근거. 점수표에서만 보인다. */
  readonly scoreNotes?: Readonly<Record<string, DomainBilingualText>>;
}

export interface DomainComparePreset {
  readonly id: string;
  readonly label: DomainBilingualText;
  readonly description: DomainBilingualText;
  readonly serviceIds: readonly string[];
}

export interface DomainSelfPositionPoint {
  readonly id: string;
  readonly maturity: "current" | "target";
  readonly title: DomainBilingualText;
  readonly detail?: DomainBilingualText;
}

export interface DomainInternalizationInsight {
  readonly id: string;
  readonly sourceService: string;
  readonly title: DomainBilingualText;
  readonly takeaway: DomainBilingualText;
  /** 지금 된 것과 앞으로 할 것. */
  readonly progress?: readonly DomainBilingualText[];
  readonly evidencePaths: readonly string[];
}

export interface DomainPositionFigure {
  readonly src: string;
  readonly alt: DomainBilingualText;
  readonly caption: DomainBilingualText;
}

export interface DomainPositionNote {
  readonly title: DomainBilingualText;
  readonly body: DomainBilingualText;
  readonly evidencePaths: readonly string[];
}

export interface DomainRelatedLink {
  readonly id: string;
  readonly href: string;
  readonly label: DomainBilingualText;
}

export interface DomainBenchmarkDataset {
  readonly id: DomainPeerId;
  readonly path: string;
  readonly routeSlug: string;
  readonly testIdPrefix: string;
  readonly title: DomainBilingualText;
  readonly subtitle: DomainBilingualText;
  readonly honestyBannerTitle: DomainBilingualText;
  readonly honestyBannerBody: DomainBilingualText;
  readonly snapshotNote: DomainBilingualText;
  readonly categories: readonly DomainServiceCategory[];
  readonly axes: readonly DomainBenchmarkAxis[];
  readonly services: readonly DomainServiceProfile[];
  readonly presets: readonly DomainComparePreset[];
  readonly defaultPresetId: string;
  readonly selfPositionIntro: DomainBilingualText;
  readonly selfPositionPoints: readonly DomainSelfPositionPoint[];
  readonly insights: readonly DomainInternalizationInsight[];
  readonly figures?: readonly DomainPositionFigure[];
  readonly positionNote?: DomainPositionNote;
  /** 더보기에 두는 이웃 화면. */
  readonly relatedLinks?: readonly DomainRelatedLink[];
}

export interface ExtendedEngineMetricItem {
  readonly id: string;
  readonly order: number;
  readonly title: DomainBilingualText;
  readonly category: DomainBilingualText;
  readonly status: ExtendedMetricStatus;
  readonly secondaryStatus?: ExtendedMetricStatus;
  readonly headlineMetric: DomainBilingualText;
  readonly detail: DomainBilingualText;
  readonly honestyNote: DomainBilingualText;
  readonly evidencePaths: readonly string[];
}

export interface DomainBenchmarkNavItem {
  readonly id: string;
  readonly slug: string;
  /** 쪽 제목이자 이웃 화면 이름표. */
  readonly label: DomainBilingualText;
  readonly scene: SceneId;
}

export interface DomainSlotStyle {
  readonly slotClass: string;
  readonly colorVar: string;
  readonly marker: string;
}

export const DOMAIN_BENCHMARK_SNAPSHOT_DATE = "2026-12-01";
export const DOMAIN_MIN_COMPARE_SLOTS = 2;
export const DOMAIN_MAX_COMPARE_SLOTS = 4;
export const DOMAIN_BENCHMARK_ROUTE_BASE = "/about/technology";

export const DOMAIN_BENCHMARK_NAV_ITEMS: readonly DomainBenchmarkNavItem[] = [
  { id: "hub", slug: "benchmarks", label: { ko: "비교", en: "Compare" }, scene: "paperboats" },
  { id: "3d", slug: "3d-benchmarks", label: { ko: "3D", en: "3D" }, scene: "model" },
  { id: "ai", slug: "ai-benchmarks", label: { ko: "AI", en: "AI" }, scene: "robotrace" },
  { id: "story", slug: "story-benchmarks", label: { ko: "스토리", en: "Story" }, scene: "puppets" },
  { id: "lettering", slug: "lettering-benchmarks", label: { ko: "식자", en: "Lettering" }, scene: "types" },
  { id: "collab", slug: "collab-benchmarks", label: { ko: "협업", en: "Teamwork" }, scene: "together" },
  { id: "publish", slug: "publish-benchmarks", label: { ko: "출고", en: "Delivery" }, scene: "post" },
  { id: "runtime", slug: "runtime-benchmarks", label: { ko: "성능", en: "Speed" }, scene: "dial" },
  { id: "market", slug: "market-benchmarks", label: { ko: "마켓", en: "Markets" }, scene: "stall" },
  { id: "monetization", slug: "monetization-benchmarks", label: { ko: "수익", en: "Income" }, scene: "jars" },
  { id: "automation", slug: "automation-benchmarks", label: { ko: "자동화", en: "Automation" }, scene: "press" },
  { id: "virtual-office", slug: "virtual-office-benchmarks", label: { ko: "가상 작업실", en: "Virtual studio" }, scene: "cafe" },
];

export const DOMAIN_SLOT_STYLES: readonly DomainSlotStyle[] = [
  { slotClass: "dpb-slot-0", colorVar: "var(--dpb-forest)", marker: "●" },
  { slotClass: "dpb-slot-1", colorVar: "var(--dpb-terracotta)", marker: "■" },
  { slotClass: "dpb-slot-2", colorVar: "var(--dpb-slate)", marker: "◆" },
  { slotClass: "dpb-slot-3", colorVar: "var(--dpb-amber)", marker: "▲" },
];

export const DOMAIN_SCORE_META: Readonly<Record<DomainPeerScore, DomainBilingualText>> = {
  0: { ko: "미지원", en: "None" },
  1: { ko: "제한적", en: "Limited" },
  2: { ko: "기본/연동", en: "Basic" },
  3: { ko: "실무 지원", en: "Solid" },
  4: { ko: "전문 강점", en: "Strong" },
  5: { ko: "업계 기준", en: "Benchmark" },
};

export function resolveDomainNavPath(slug: string): string {
  return `${DOMAIN_BENCHMARK_ROUTE_BASE}/${slug}`;
}

export function pickDomainText(text: DomainBilingualText, locale: DomainBenchmarkLocale): string {
  return locale === "en" ? text.en : text.ko;
}

export function pickServiceName(
  service: Pick<DomainServiceProfile, "name" | "nameEn">,
  locale: DomainBenchmarkLocale,
): string {
  return locale === "en" ? (service.nameEn ?? service.name) : service.name;
}

export function deriveCleanHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, "");
  } catch {
    return "";
  }
}

export function resolveSelectedDomainServices(
  services: readonly DomainServiceProfile[],
  selectedIds: readonly string[],
): readonly DomainServiceProfile[] {
  const byId = new Map(services.map((service) => [service.id, service]));
  const picked: DomainServiceProfile[] = [];
  for (const id of selectedIds) {
    const found = byId.get(id);
    if (found && !picked.some((item) => item.id === found.id)) {
      picked.push(found);
    }
    if (picked.length >= DOMAIN_MAX_COMPARE_SLOTS) break;
  }
  return picked;
}

export function computeDomainAxisLeaders(
  selectedServices: readonly DomainServiceProfile[],
  axisId: string,
): ReadonlySet<string> {
  if (selectedServices.length === 0) return new Set();
  let maxScore = -1;
  for (const service of selectedServices) {
    const score = service.scores[axisId] ?? 0;
    if (score > maxScore) maxScore = score;
  }
  if (maxScore <= 0) return new Set();
  return new Set(
    selectedServices
      .filter((service) => (service.scores[axisId] ?? 0) === maxScore)
      .map((service) => service.id),
  );
}

export function computeDomainServiceAverage(
  service: DomainServiceProfile,
  axes: readonly DomainBenchmarkAxis[],
): number {
  if (axes.length === 0) return 0;
  let sum = 0;
  for (const axis of axes) {
    sum += service.scores[axis.id] ?? 0;
  }
  return Math.round((sum / axes.length) * 10) / 10;
}

export function filterDomainServices(
  services: readonly DomainServiceProfile[],
  options: {
    readonly categoryId: string;
    readonly query: string;
    readonly locale: DomainBenchmarkLocale;
  },
): readonly DomainServiceProfile[] {
  const normalized = options.query.trim().toLowerCase();
  return services.filter((service) => {
    if (options.categoryId !== "all" && service.categoryId !== options.categoryId) {
      return false;
    }
    if (!normalized) return true;
    const haystack = [
      service.name,
      service.nameEn ?? "",
      service.shortName,
      service.officialUrl,
      service.roleBadge.ko,
      service.roleBadge.en,
      service.summary.ko,
      service.summary.en,
      service.strengths.ko,
      service.strengths.en,
      service.limits.ko,
      service.limits.en,
      service.platform.ko,
      service.platform.en,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export interface DomainSelectionOutcome {
  readonly nextIds: readonly string[];
  readonly event: "added" | "removed" | "min-locked";
  /** 자리가 다 차서 대신 빠진 서비스. */
  readonly replacedId?: string;
}

/** 누르면 넣고 다시 누르면 뺀다. 자리가 다 차면 가장 먼저 고른 것과 바꾼다. */
export function toggleDomainSelection(currentIds: readonly string[], targetId: string): DomainSelectionOutcome {
  if (currentIds.includes(targetId)) {
    return currentIds.length <= DOMAIN_MIN_COMPARE_SLOTS
      ? { nextIds: currentIds, event: "min-locked" }
      : { nextIds: currentIds.filter((id) => id !== targetId), event: "removed" };
  }
  const [oldest, ...rest] = currentIds;
  if (currentIds.length >= DOMAIN_MAX_COMPARE_SLOTS && oldest) {
    return { nextIds: [...rest, targetId], event: "added", replacedId: oldest };
  }
  return { nextIds: [...currentIds, targetId], event: "added" };
}
