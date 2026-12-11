/**
 * 10대 영역 서비스 간 상호 비교(Peer-to-Peer) 벤치마크 공용 계약 및 도메인 내비게이션 정의.
 *
 * - 특정 제품 홍보 일변도가 아니라 각 영역의 실제 주요 서비스끼리 2~4종 자유 비교할 수 있도록 설계했다.
 * - ToonStudio는 강제 고정이 아니라 선택 가능한 피어(자체 포지션)로 분리해 표시한다.
 * - 코드베이스 근거 경로와 공개 스펙 편집 지수(0~5)의 경계를 엄격히 구분한다.
 */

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
  | "automation-benchmarks";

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
  readonly detail: DomainBilingualText;
}

export interface DomainInternalizationInsight {
  readonly id: string;
  readonly sourceService: string;
  readonly title: DomainBilingualText;
  readonly takeaway: DomainBilingualText;
  readonly evidencePaths: readonly string[];
}

export interface DomainBenchmarkDataset {
  readonly id: DomainPeerId;
  readonly path: string;
  readonly routeSlug: string;
  readonly testIdPrefix: string;
  readonly eyebrow: DomainBilingualText;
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
  readonly selfPositionHeading: DomainBilingualText;
  readonly selfPositionIntro: DomainBilingualText;
  readonly selfPositionPoints: readonly DomainSelfPositionPoint[];
  readonly insightsHeading: DomainBilingualText;
  readonly insights: readonly DomainInternalizationInsight[];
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
  readonly label: DomainBilingualText;
  readonly badge: DomainBilingualText;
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
  {
    id: "hub",
    slug: "benchmarks",
    label: { ko: "벤치마크 허브", en: "Benchmarks Hub" },
    badge: { ko: "종합", en: "Hub" },
  },
  {
    id: "3d",
    slug: "3d-benchmarks",
    label: { ko: "3D 보조", en: "3D Assist" },
    badge: { ko: "19종", en: "19 Peers" },
  },
  {
    id: "ai",
    slug: "ai-benchmarks",
    label: { ko: "AI 보조·생성", en: "AI Assist" },
    badge: { ko: "8종", en: "8 Peers" },
  },
  {
    id: "story",
    slug: "story-benchmarks",
    label: { ko: "스토리·콘티", en: "Story & Lore" },
    badge: { ko: "9종", en: "9 Peers" },
  },
  {
    id: "lettering",
    slug: "lettering-benchmarks",
    label: { ko: "식자·SFX", en: "Lettering & SFX" },
    badge: { ko: "8종", en: "8 Peers" },
  },
  {
    id: "collab",
    slug: "collab-benchmarks",
    label: { ko: "협업·리뷰", en: "Collab & Review" },
    badge: { ko: "6종", en: "6 Peers" },
  },
  {
    id: "publish",
    slug: "publish-benchmarks",
    label: { ko: "출판·권리 검수", en: "Publish & Rights" },
    badge: { ko: "7종", en: "7 Peers" },
  },
  {
    id: "runtime",
    slug: "runtime-benchmarks",
    label: { ko: "성능·로컬 GPU", en: "Runtime & GPU" },
    badge: { ko: "8종", en: "8 Peers" },
  },
  {
    id: "market",
    slug: "market-benchmarks",
    label: { ko: "소재 마켓", en: "Asset Markets" },
    badge: { ko: "8종", en: "8 Peers" },
  },
  {
    id: "monetization",
    slug: "monetization-benchmarks",
    label: { ko: "수익화·IP", en: "Monetization & IP" },
    badge: { ko: "8종", en: "8 Peers" },
  },
  {
    id: "automation",
    slug: "automation-benchmarks",
    label: { ko: "제작자 자동화", en: "Creator Automation" },
    badge: { ko: "7종", en: "7 Peers" },
  },
  {
    id: "virtual-office",
    slug: "virtual-office-benchmarks",
    label: { ko: "가상 오피스", en: "Virtual Offices" },
    badge: { ko: "6종", en: "6 Peers" },
  },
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
      service.shortName,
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
