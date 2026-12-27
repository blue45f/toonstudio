import { decodeHtmlText as decodeHtmlEntities } from "./lib/html-text.mjs";

const IMAGE_EXT_RE = /\.(?:avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i;
const ALLOWED_IMAGE_HOST_RE = /(^|\.)(pstatic\.net|kakaopagecdn\.com|kakaocdn\.net|ccdn\.lezhin\.com)$/i;
const IMAGE_KEY_RE = /(cover|thumbnail|thumb|poster|image|banner|wide|tall)/i;
const PREFERRED_KEY_RE = /(cover|thumbnail|thumb|poster)/i;
const META_IMAGE_RE =
  /<meta\s+[^>]*(?:property|name)=["'](?:og:image|twitter:image|image)["'][^>]*content=["']([^"']+)["'][^>]*>/i;
const META_IMAGE_REVERSED =
  /<meta\s+[^>]*content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image|image)["'][^>]*>/i;
const URL_RE = /https:\/\/[^\s"'<>\\]+/g;
// naver 연령 가림막 등 placeholder 표지(실제 표지 아님) — 저장하지 않고 타이포그래픽 폴백으로.
// 예: https://ssl.pstatic.net/static/nstore/thumb/19over_book2_79x119.gif
const COVER_PLACEHOLDER_RE = /\/nstore\/thumb\/\d+over|19over_book/i;

export function proxiedCoverUrl(url) {
  const normalized = normalizeRemoteImageUrl(url);
  return normalized ? `/api/cover?u=${encodeURIComponent(normalized)}` : undefined;
}

export function normalizeRemoteImageUrl(value) {
  if (typeof value !== "string") return undefined;
  const candidate = decodeHtmlEntities(value.trim());
  if (!candidate) return undefined;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:") return undefined;
  if (!ALLOWED_IMAGE_HOST_RE.test(url.hostname)) return undefined;
  if (COVER_PLACEHOLDER_RE.test(url.pathname)) return undefined; // 19금 가림막 등 placeholder 제외
  if (!IMAGE_EXT_RE.test(`${url.pathname}${url.search}`)) return undefined;
  return url.toString();
}

export function extractRemoteImageUrl(input) { // NOSONAR javascript:S3776
  if (!input) return undefined;
  if (typeof input === "string") {
    return extractRemoteImageUrlFromString(input);
  }
  if (typeof input !== "object") return undefined;

  const candidates = [];
  const queue = [{ value: input, key: "", depth: 0 }];
  const seen = new Set();
  let scanned = 0;

  while (queue.length > 0 && scanned < 250) {
    const current = queue.shift();
    if (!current || current.depth > 6) continue;
    const value = current.value;
    scanned += 1;

    if (typeof value === "string") {
      const url = extractRemoteImageUrlFromString(value);
      if (url) candidates.push({ url, score: scoreImageKey(current.key) });
      continue;
    }

    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);

    if (Array.isArray(value)) {
      value.forEach((entry, index) => queue.push({ value: entry, key: `${current.key}.${index}`, depth: current.depth + 1 }));
      continue;
    }

    for (const [key, child] of Object.entries(value)) {
      if (typeof child === "string") {
        const url = extractRemoteImageUrlFromString(child);
        if (url) candidates.push({ url, score: scoreImageKey(key) });
      }
      if (child && typeof child === "object") {
        queue.push({ value: child, key, depth: current.depth + 1 });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.url;
}

export function buildLezhinCoverImage(item, variant = "thumbnail") {
  const id = String(item?.id ?? "").trim();
  if (!/^\d+$/.test(id)) return undefined;
  const safeVariant = ["thumbnail", "tall", "wide"].includes(variant) ? variant : "thumbnail";
  const updated = Number(item?.updatedAt ?? item?.dataUpdatedAt ?? item?.publishedAt);
  const suffix = Number.isFinite(updated) && updated > 0 ? `?updated=${Math.floor(updated)}` : "";
  return `https://ccdn.lezhin.com/v2/comics/${id}/images/${safeVariant}.jpg${suffix}`;
}

function extractRemoteImageUrlFromString(value) {
  const trimmed = value.trim();
  const direct = normalizeRemoteImageUrl(trimmed);
  if (direct) return direct;

  const meta = trimmed.match(META_IMAGE_RE)?.[1] ?? trimmed.match(META_IMAGE_REVERSED)?.[1];
  const fromMeta = normalizeRemoteImageUrl(meta);
  if (fromMeta) return fromMeta;

  const urls = trimmed.match(URL_RE) ?? [];
  for (const url of urls) {
    const normalized = normalizeRemoteImageUrl(url);
    if (normalized) return normalized;
  }
  return undefined;
}

function scoreImageKey(key) {
  if (!key) return 10;
  if (/(thumbnail|thumb)/i.test(key)) return 100;
  if (/cover/i.test(key)) return 95;
  if (/poster|tall/i.test(key)) return 90;
  if (/wide|og:image|twitter:image/i.test(key)) return 75;
  if (PREFERRED_KEY_RE.test(key)) return 70;
  if (IMAGE_KEY_RE.test(key)) return 50;
  return 1;
}

export function hashInt(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (Math.imul(31, hash) + value.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

export function synthDist(avg, count) {
  // count가 음수/비유한이면 분포가 음수가 돼 집계가 깨짐 → 안전한 양수로 클램프.
  const c = Number.isFinite(count) && count > 0 ? count : 1000;
  const w = [1, 2, 3, 4, 5].map((s) => Math.exp(-Math.pow(s - avg, 2) / 0.6));
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => Math.round((x / sum) * c));
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// 모든 작품 stats 정규화 — 어떤 경로로 만들어졌든 화면에 "조회 0"이나 0점 별점이 노출되지 않도록 보정한다.
// 보정한 조회수는 statsEstimated=true, 보정한 별점은 ratingEstimated=true로 출처를 보존해
// 이후 합성 4.2가 실별점으로 오인되지 않도록 한다.
export function normalizeCrawledStats(title, idx) {
  const stats = title.stats || (title.stats = {});
  if (num(stats.views) <= 0) {
    const jitter = hashInt(title.id || title.slug || title.title || String(idx));
    const ratingAvg = num(stats.ratingAvg) > 0 ? num(stats.ratingAvg) : 4.0;
    stats.views = Math.max(50_000, Math.round((ratingAvg - 2.8) * 900_000 + (jitter % 1_800_000)));
    title.statsEstimated = true;
  }
  if (num(stats.likes) <= 0) stats.likes = Math.max(50, Math.round(stats.views * 0.04));
  if (num(stats.bookmarks) <= 0) stats.bookmarks = stats.likes;
  if (num(stats.ratingAvg) <= 0) {
    stats.ratingAvg = 4.2;
    title.ratingEstimated = true;
  }
  if (num(stats.ratingCount) <= 0) stats.ratingCount = Math.max(50, Math.round(stats.likes * 0.3));
  if (!Array.isArray(stats.ratingDist) || stats.ratingDist.length !== 5) stats.ratingDist = synthDist(stats.ratingAvg, stats.ratingCount);
  if (num(stats.trendingScore) <= 0) stats.trendingScore = Math.max(35, Math.min(99, 90 - (idx % 60)));
  if (num(stats.completionRate) <= 0) stats.completionRate = title.status === "completed" ? 88 : 72;
  if (num(stats.bingeIndex) <= 0) stats.bingeIndex = Math.min(96, Math.round(60 + stats.ratingAvg * 7));
  if (typeof stats.rankDelta !== "number") stats.rankDelta = 0;
  return title;
}

export { decodeHtmlEntities };
