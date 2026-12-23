import type { getInsightsData } from "@/shared/lib/server/insights";

type FullInsights = Awaited<ReturnType<typeof getInsightsData>>;

/** 서버마다 보내는 묶음이 달라 어느 값이든 빠질 수 있다. */
export type InsightsResponse = Partial<FullInsights>;

type RatingDist = FullInsights["distTotal"];
type GenreRow = FullInsights["genreRows"][number];
type PlatformRow = FullInsights["platformRows"][number];
type YearPoint = FullInsights["yearPoints"][number];

/** 화면이 쓰는 모양. 받지 못한 묶음은 null이나 빈 배열이고, 0으로 채우지 않는다. */
export interface InsightsView {
  readonly total: number | null;
  readonly genreRows: GenreRow[];
  readonly topGenre: GenreRow | null;
  readonly bestRatedGenre: GenreRow | null;
  readonly medium: { readonly wt: FullInsights["wt"]; readonly wn: FullInsights["wn"] } | null;
  readonly platforms: { readonly rows: PlatformRow[]; readonly top: PlatformRow; readonly total: number } | null;
  readonly years: { readonly points: YearPoint[]; readonly peak: YearPoint } | null;
  readonly ratings: { readonly dist: RatingDist; readonly sum: number; readonly average: number; readonly fourPlusPct: number } | null;
  readonly pricing: { readonly total: number; readonly segments: FullInsights["pricingSegments"]; readonly freeShare: number } | null;
  readonly adaptation: { readonly novels: number; readonly adapted: number; readonly pct: number } | null;
  readonly tags: FullInsights["tags"];
  readonly trendingTop: FullInsights["trendingTop"];
  readonly completionTop: FullInsights["completionTop"];
  /** 추정값이 섞인 응답인지. 안내 문구를 붙일 때만 쓴다. */
  readonly hasEstimates: boolean;
}

function largest<T>(rows: readonly T[], value: (row: T) => number): T | null {
  return rows.reduce<T | null>((best, row) => (best === null || value(row) > value(best) ? row : best), null);
}

function completeRatings(dist: RatingDist | undefined): InsightsView["ratings"] {
  if (!dist) return null;
  const sum = dist.reduce((total, count) => total + count, 0);
  if (!(sum > 0)) return null;
  return {
    dist,
    sum,
    average: dist.reduce((total, count, index) => total + count * (index + 1), 0) / sum,
    fourPlusPct: ((dist[3] + dist[4]) / sum) * 100,
  };
}

function completePlatforms(data: InsightsResponse): InsightsView["platforms"] {
  const rows = data.platformRows ?? [];
  const top = data.topPlatform ?? largest(rows, (row) => row.count);
  return top && rows.length > 0 ? { rows, top, total: data.platformTotal ?? rows.length } : null;
}

function completeYears(data: InsightsResponse): InsightsView["years"] {
  const points = data.yearPoints ?? [];
  const peak = data.peakYear ?? largest(points, (point) => point.value);
  return peak && points.length > 0 ? { points, peak } : null;
}

function completePricing({ pricingSegments, pricingTotal, freeShare }: InsightsResponse): InsightsView["pricing"] {
  if (!pricingSegments || !pricingTotal || freeShare === undefined) return null;
  return { total: pricingTotal, segments: pricingSegments, freeShare };
}

function completeAdaptation({ webnovelsCount, adaptedNovelsCount, adaptPct }: InsightsResponse): InsightsView["adaptation"] {
  if (!webnovelsCount || adaptedNovelsCount === undefined || adaptPct === undefined) return null;
  return { novels: webnovelsCount, adapted: adaptedNovelsCount, pct: adaptPct };
}

export function completeInsights(data: InsightsResponse): InsightsView {
  const genreRows = data.genreRows ?? [];
  const { wt, wn } = data;
  return {
    total: data.total ?? null,
    genreRows,
    topGenre: data.topGenre ?? largest(genreRows, (row) => row.count),
    bestRatedGenre: data.bestRatedGenre ?? largest(genreRows.filter((row) => row.rating > 0), (row) => row.rating),
    medium: wt && wn && wt.count + wn.count > 0 ? { wt, wn } : null,
    platforms: completePlatforms(data),
    years: completeYears(data),
    ratings: completeRatings(data.distTotal),
    pricing: completePricing(data),
    adaptation: completeAdaptation(data),
    tags: data.tags ?? [],
    trendingTop: data.trendingTop ?? [],
    completionTop: data.completionTop ?? [],
    hasEstimates: Boolean(wt ?? wn ?? data.trendingTop ?? data.completionTop),
  };
}

export function isEmptyInsights(view: InsightsView): boolean {
  return view.total === 0 || (view.total === null && view.genreRows.length === 0 && view.tags.length === 0);
}

function escapeCsvField(raw: string | number): string {
  const str = String(raw).replace(/\r?\n/g, " ");
  return /[",]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

/** 받은 묶음만 표로 남긴다. */
export function serializeInsightsBomCsv(view: InsightsView): string {
  const rows: (string | number)[][] = [
    ...view.genreRows.map((row) => ["Genre", row.genre, row.count, row.rating.toFixed(2)]),
    ...(view.platforms?.rows ?? []).map((row) => ["Platform", row.p.name, row.count, row.id]),
    ...(view.medium
      ? [
          ["Medium", "Webtoon", view.medium.wt.count, view.medium.wt.rating.toFixed(2)],
          ["Medium", "Webnovel", view.medium.wn.count, view.medium.wn.rating.toFixed(2)],
        ]
      : []),
  ];
  const lines = [["Section", "Item", "Count", "SecondaryMetric"], ...rows].map((row) => row.map(escapeCsvField).join(","));
  return `\uFEFF${lines.join("\n")}`;
}

/** 받은 묶음만 한 줄씩 적는다. */
export function summarizeInsights(view: InsightsView): string {
  const { total, genreRows, topGenre, bestRatedGenre, platforms, ratings, adaptation } = view;
  const scope = [
    total === null ? null : `총 ${total}작`,
    genreRows.length > 0 ? `${genreRows.length}개 장르` : null,
    platforms ? `${platforms.total}개 플랫폼` : null,
  ].filter((part) => part !== null);
  const lines = [
    `[ToonStudio 작품 트렌드 요약] ${scope.join(" · ")}`,
    topGenre && bestRatedGenre
      ? `- 최다 장르: ${topGenre.genre} (${topGenre.count}작) / 최고 평점 장르: ${bestRatedGenre.genre} (${bestRatedGenre.rating.toFixed(2)})`
      : null,
    platforms ? `- 최다 플랫폼: ${platforms.top.p.name} (${platforms.top.count}작)` : null,
    ratings ? `- 가중 평균 평점: ${ratings.average.toFixed(2)}` : null,
    adaptation ? `- 원작 웹툰화 비율: ${Math.round(adaptation.pct)}% (${adaptation.adapted}/${adaptation.novels})` : null,
    view.hasEstimates ? "- 트렌드·완독률·몰입 지수는 추정값(≈)" : null,
  ];
  return lines.filter((line) => line !== null).join("\n");
}
