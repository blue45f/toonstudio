import type { PlatformId, Title } from "@toonstudio/contracts/types";

export interface KmasBookAndWebtoonItem {
  mastrId?: string | number | null;
  listSeCd?: string | null;
  listSeCdNm?: string | null;
  prdctNm?: string | null;
  title?: string | null;
  subtitl?: string | null;
  edtn?: string | null;
  pictrWritrNm?: string | null;
  sntncWritrNm?: string | null;
  writrNm?: string | null;
  storyWritrNm?: string | null;
  orginlTitle?: string | null;
  originClCdNm?: string | null;
  mainGenreCdNm?: string | null;
  outline?: string | null;
  isbn?: string | null;
  setIsbn?: string | null;
  plscmpnIdNm?: string | null;
  pltfomCdNm?: string | null;
  ageGradCdNm?: string | null;
  fnshYn?: string | null;
  webtoonPusryYn?: string | null;
  pusryBeginDe?: string | null;
  pusryEndDe?: string | null;
  pblicteDe?: string | null;
  relDe?: string | null;
  imageDownloadUrl?: string | null;
}

export interface KmasCatalogMeta {
  source: "kmas-live";
  sourceVersion: string;
  loadedAt: string;
  titleCount: number;
  seedFallback: false;
  platformCoverage: { id: PlatformId; count: number; share: number }[];
  filteredPlatformCoverage: { id: PlatformId; count: number; share: number }[];
}

export interface KmasTitleMergeOptions {
  image?: "raw" | "omit";
}

export function mergeKmasItemIntoTitle(
  title: Title,
  item: KmasBookAndWebtoonItem,
  options: KmasTitleMergeOptions = {},
): boolean {
  let changed = false;
  const image = normalizeImageUrl(item.imageDownloadUrl);
  if (options.image !== "omit" && image && title.coverImage !== image) {
    title.coverImage = image;
    changed = true;
  }
  const outline = cleanText(item.outline);
  if (outline && outline.length > 20 && title.synopsis !== outline) {
    title.synopsis = outline;
    changed = true;
  }
  const genre = mapKmasGenre(item.mainGenreCdNm);
  if (genre && !title.genres.includes(genre)) {
    title.genres = [genre, ...title.genres].slice(0, 3);
    changed = true;
  }
  const ageRating = mapKmasAge(item.ageGradCdNm);
  if (ageRating && title.ageRating !== ageRating) {
    title.ageRating = ageRating;
    changed = true;
  }
  return changed;
}

export function kmasItemToTitle(item: KmasBookAndWebtoonItem, index = 0): Title {
  const title = cleanText(item.prdctNm) || cleanTitle(cleanText(item.title)) || "제목 미상";
  const idSeed = cleanText(item.mastrId) || normalizeIsbn(item.isbn) || stableHash(`${title}:${item.title ?? ""}`);
  const genres = [mapKmasGenre(item.mainGenreCdNm) ?? "드라마"];
  const author = cleanCreator(item.sntncWritrNm) || cleanCreator(item.writrNm) || cleanCreator(item.storyWritrNm) || cleanCreator(item.pictrWritrNm) || "미상";
  const artist = cleanCreator(item.pictrWritrNm);
  const status = item.fnshYn === "Y" || Boolean(cleanText(item.pusryEndDe)) ? "completed" : "ongoing";
  const releaseYear = parseKmasYear(item.pusryBeginDe) ?? parseKmasYear(item.pblicteDe) ?? parseKmasYear(item.relDe) ?? 2024;
  const ratingAvg = 4.1 + (stableNumber(idSeed) % 8) / 10;
  const ratingCount = 80 + (stableNumber(`${idSeed}:rating`) % 900);
  const views = 20_000 + (stableNumber(`${idSeed}:views`) % 900_000);

  return {
    id: `kmas-${idSeed}`,
    slug: `kmas-${idSeed}`,
    type: "webtoon",
    title,
    altTitles: [cleanText(item.title), cleanText(item.orginlTitle)].filter(Boolean),
    author,
    artist: artist && artist !== author ? artist : undefined,
    genres,
    tags: ["규장각", status === "completed" ? "완결" : "연재중"],
    synopsis: cleanText(item.outline) || `${title} · 만화규장각 등록 작품.`,
    cover: coverGradient(idSeed, genres),
    coverImage: normalizeImageUrl(item.imageDownloadUrl),
    status,
    ageRating: mapKmasAge(item.ageGradCdNm) ?? "all",
    releaseYear,
    availability: [
      {
        platformId: "kmas",
        pricing: "free",
        isOriginal: false,
      },
    ],
    stats: {
      views,
      likes: Math.round(views * 0.035),
      bookmarks: Math.round(views * 0.04),
      ratingAvg: Math.round(ratingAvg * 10) / 10,
      ratingCount,
      ratingDist: synthDist(ratingAvg, ratingCount),
      rankDelta: 0,
      trendingScore: Math.max(35, 92 - index),
      completionRate: status === "completed" ? 86 : 72,
      bingeIndex: 70,
    },
    statsEstimated: true,
    ratingEstimated: true,
  };
}

export function platformCoverage(titles: readonly Title[]): { id: PlatformId; count: number; share: number }[] {
  const counts = new Map<PlatformId, number>();
  for (const title of titles) {
    const seen = new Set<PlatformId>();
    for (const availability of title.availability) {
      if (seen.has(availability.platformId)) continue;
      seen.add(availability.platformId);
      counts.set(availability.platformId, (counts.get(availability.platformId) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([id, count]) => ({ id, count, share: titles.length ? Math.round((count / titles.length) * 100) : 0 }))
    .sort((a, b) => b.count - a.count);
}

export function dedupeTitles(titles: Title[]): Title[] {
  const seen = new Set<string>();
  return titles.filter((title) => {
    const key = title.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function normalizeImageUrl(value: unknown): string | undefined {
  const raw = cleanText(value);
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:") return undefined;
  if (!/(^|\.)kmas\.or\.kr$/i.test(url.hostname)) return undefined;
  return raw;
}

export function isKmasCover(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const match = value.match(/[?&]u=([^&]+)/);
    const url = match ? new URL(decodeURIComponent(match[1])) : new URL(value);
    return /(^|\.)kmas\.or\.kr$/i.test(url.hostname);
  } catch {
    return false;
  }
}

export function cleanText(value: unknown): string {
  return String(value ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanTitle(value: string): string {
  return value.replace(/\[[^\]]+\]/g, "").replace(/\s+\d+(?:권|화|부)?$/g, "").trim();
}

export function cleanCreator(value: unknown): string {
  return cleanText(value)
    .replace(/\s*(글|그림|원작|작가)\s*$/g, "")
    .trim();
}

export function normalizeLookupKey(value: unknown): string {
  return cleanTitle(cleanText(value))
    .replace(/\[[^\]]+\]/g, "")
    .replace(/[\s:~!?,.\-()[\]·"'《》<>]/g, "")
    .toLowerCase();
}

export function normalizeCreatorKey(value: unknown): string {
  return cleanCreator(value).replace(/[\s,./·]/g, "").toLowerCase();
}

function normalizeIsbn(value: unknown): string {
  return cleanText(value).replace(/[^0-9Xx]/g, "");
}

function mapKmasGenre(value: unknown): Title["genres"][number] | null {
  const text = cleanText(value);
  if (!text) return null;
  if (/로맨스\s*판타지|로판/.test(text)) return "로판";
  if (/\bBL\b|비엘|보이즈/i.test(text)) return "BL";
  if (/무협|무림/.test(text)) return "무협";
  if (/현대.*판타지|현판/.test(text)) return "현판";
  if (/게임/.test(text)) return "게임판타지";
  if (/로맨스|순정/.test(text)) return "로맨스";
  if (/판타지/.test(text)) return "판타지";
  if (/액션|배틀/.test(text)) return "액션";
  if (/스릴러|범죄/.test(text)) return "스릴러";
  if (/미스터리|추리/.test(text)) return "미스터리";
  if (/공포|호러/.test(text)) return "공포";
  if (/학원|학교/.test(text)) return "학원";
  if (/스포츠/.test(text)) return "스포츠";
  if (/역사|사극/.test(text)) return "역사";
  if (/\bSF\b|공상과학|과학/i.test(text)) return "SF";
  if (/코미디|개그/.test(text)) return "코미디";
  if (/일상|힐링/.test(text)) return "일상";
  return "드라마";
}

function mapKmasAge(value: unknown): Title["ageRating"] | null {
  const text = cleanText(value);
  if (!text) return null;
  if (/19|청소년|성인/.test(text)) return "19";
  if (/15/.test(text)) return "15";
  if (/12/.test(text)) return "12";
  return "all";
}

function parseKmasYear(value: unknown): number | null {
  const match = cleanText(value).match(/(19|20)\d{2}/);
  if (!match) return null;
  const year = Number(match[0]);
  return Number.isFinite(year) && year >= 1900 && year <= 2100 ? year : null;
}

function coverGradient(seed: string, genres: string[]): [string, string] {
  const hueByGenre: Record<string, number> = {
    로맨스: 5,
    로판: 340,
    BL: 315,
    판타지: 290,
    현판: 268,
    SF: 245,
    게임판타지: 222,
    미스터리: 205,
    스릴러: 195,
    공포: 150,
    일상: 162,
    스포츠: 138,
    코미디: 100,
    학원: 78,
    역사: 62,
    드라마: 35,
    무협: 22,
    액션: 12,
  };
  const h = hueByGenre[genres[0]] ?? stableNumber(seed) % 360;
  return [`oklch(0.45 0.14 ${h})`, `oklch(0.28 0.1 ${(h + 40) % 360})`];
}

function synthDist(avg: number, count: number): [number, number, number, number, number] {
  const c = Number.isFinite(count) && count > 0 ? count : 1000;
  const a = Number.isFinite(avg) ? Math.min(5, Math.max(1, avg)) : 4.2;
  const weights = [1, 2, 3, 4, 5].map((score) => Math.exp(-Math.pow(score - a, 2) / 0.6));
  const sum = weights.reduce((acc, value) => acc + value, 0);
  return weights.map((value) => Math.round((value / sum) * c)) as [number, number, number, number, number];
}

function stableHash(value: string): string {
  return stableNumber(value).toString(36);
}

function stableNumber(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (Math.imul(31, hash) + value.charCodeAt(i)) | 0;
  return Math.abs(hash);
}
