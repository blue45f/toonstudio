import type {
  CreatorMarketplaceResourceEngine,
  CreatorMarketplaceResourceProvenanceOrigin,
  CreatorMarketplaceResourceRecord,
} from "./creator-marketplace-resource-contract";

const CHOSEONG_TABLE = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

const HANGUL_BASE = 0xac00;
const HANGUL_END = 0xd7a3;
const CHOSEONG_ONLY_RE = /^[ㄱ-ㅎ]+$/u;

const MARKETPLACE_SYNONYM_CLUSTERS: readonly (readonly string[])[] = [
  ["g펜", "g-pen", "gpen", "펜선", "선화", "잉크", "필압", "lineart", "inking", "pen"],
  ["로판", "로맨스판타지", "황실", "귀족", "궁전", "살롱", "티타임", "엔틱", "rofan", "imperial", "palace", "antique"],
  ["레이스", "프릴", "리본", "드레스", "장식", "lace", "frill", "frills", "ribbon", "dress"],
  ["집중선", "속도선", "효과선", "액션", "타격감", "speedline", "speedlines", "focusline", "action"],
  ["배경", "3d배경", "환경", "풍경", "씬", "background", "environment", "scene", "stage"],
  ["교실", "학교", "학원", "학원물", "청춘", "등굣길", "classroom", "school", "academy"],
  ["사이버펑크", "네온", "미래", "골목", "비", "야경", "cyberpunk", "neon", "alley", "rainy", "night"],
  ["한옥", "조선", "사극", "동양풍", "전통", "사랑채", "기왓장", "hanok", "joseon", "traditional", "oriental"],
  ["수묵", "수묵화", "먹선", "동양화", "수채화", "번짐", "무협", "ink-wash", "sumi", "watercolor"],
  ["반짝이", "보케", "파티클", "스파클", "빛망울", "감정", "sparkle", "sparkles", "bokeh", "particle"],
  ["팔레트", "색상표", "컬러셋", "배색", "파스텔", "palette", "colors", "swatch", "pastel"],
  ["필터", "보정", "색감", "무드", "시네마틱", "골든아워", "filter", "grading", "lut", "cinematic"],
  ["소품", "오브젝트", "오브제", "가구", "아이템", "3d소품", "prop", "props", "object", "3d-asset"],
  ["말풍선", "식자", "대사", "효과음", "타이포", "레터링", "speech-bubble", "balloon", "lettering", "sfx"],
  ["브러시", "브러쉬", "붓", "펜", "패턴", "brush", "brushes", "stroke"],
  ["재질", "텍스처", "질감", "머티리얼", "노멀", "pbr", "texture", "material", "surface"],
];

function normalizeSearchToken(value: string): string {
  return value.normalize("NFC").toLowerCase().trim();
}

export function extractMarketplaceChoseong(value: string): string {
  const normalized = value.normalize("NFC");
  let out = "";
  for (const ch of normalized) {
    const code = ch.codePointAt(0);
    if (code !== undefined && code >= HANGUL_BASE && code <= HANGUL_END) {
      const index = Math.floor((code - HANGUL_BASE) / 588);
      out += CHOSEONG_TABLE[index] ?? ch;
    } else {
      out += ch.toLowerCase();
    }
  }
  return out;
}

export function isMarketplaceChoseongQuery(token: string): boolean {
  const trimmed = token.trim();
  return trimmed.length >= 2 && CHOSEONG_ONLY_RE.test(trimmed);
}

export function expandMarketplaceSearchToken(rawToken: string): string[] {
  const token = normalizeSearchToken(rawToken);
  if (!token) return [];
  const compact = token.replace(/[\s_-]+/gu, "");
  const expanded = new Set<string>([token]);
  if (compact) expanded.add(compact);

  for (const cluster of MARKETPLACE_SYNONYM_CLUSTERS) {
    const hit = cluster.some((entry) => {
      const normEntry = normalizeSearchToken(entry);
      const compactEntry = normEntry.replace(/[\s_-]+/gu, "");
      return normEntry === token || compactEntry === compact;
    });
    if (hit) {
      for (const entry of cluster) {
        expanded.add(normalizeSearchToken(entry));
      }
    }
  }

  return [...expanded];
}

export interface ParsedMarketplaceSearchQuery {
  readonly normalizedPhrase: string;
  readonly includeTokens: readonly string[];
  readonly excludeTokens: readonly string[];
}

export function parseMarketplaceSearchTokens(rawQuery: string): ParsedMarketplaceSearchQuery {
  const cleaned = normalizeSearchToken(rawQuery).slice(0, 120);
  if (!cleaned) {
    return { normalizedPhrase: "", includeTokens: [], excludeTokens: [] };
  }
  const rawParts = cleaned.split(/\s+/u).filter(Boolean);
  const includeTokens: string[] = [];
  const excludeTokens: string[] = [];

  for (const part of rawParts) {
    if ((part.startsWith("-") || part.startsWith("!")) && part.length > 1) {
      const term = part.slice(1).replace(/^#/, "").trim();
      if (term) excludeTokens.push(term);
      continue;
    }
    const positive = part.replace(/^[+#]/, "").trim();
    if (positive) includeTokens.push(positive);
  }

  return {
    normalizedPhrase: includeTokens.join(" "),
    includeTokens,
    excludeTokens,
  };
}

function recordSearchFields(record: CreatorMarketplaceResourceRecord) {
  const name = normalizeSearchToken(record.name);
  const description = normalizeSearchToken(record.description);
  const packageId = normalizeSearchToken(record.packageId);
  const publisherName = normalizeSearchToken(record.publisher.name);
  const tags = record.tags.map(normalizeSearchToken);
  const combined = [name, description, packageId, publisherName, ...tags].join(" ");
  const choseongCombined = extractMarketplaceChoseong([record.name, ...record.tags].join(" "));
  return { name, description, packageId, publisherName, tags, combined, choseongCombined };
}

export function matchesMarketplaceSearchQuery(
  record: CreatorMarketplaceResourceRecord,
  rawQuery: string,
): boolean {
  const parsed = parseMarketplaceSearchTokens(rawQuery);
  if (parsed.includeTokens.length === 0 && parsed.excludeTokens.length === 0) {
    return true;
  }

  const fields = recordSearchFields(record);

  for (const excluded of parsed.excludeTokens) {
    const candidates = expandMarketplaceSearchToken(excluded);
    if (candidates.some((term) => fields.combined.includes(term))) {
      return false;
    }
    if (isMarketplaceChoseongQuery(excluded) && fields.choseongCombined.includes(excluded)) {
      return false;
    }
  }

  for (const token of parsed.includeTokens) {
    if (fields.combined.includes(token)) continue;
    if (isMarketplaceChoseongQuery(token)) {
      if (fields.choseongCombined.includes(token)) continue;
      let matchedViaChoseongCluster = false;
      for (const cluster of MARKETPLACE_SYNONYM_CLUSTERS) {
        if (cluster.some((entry) => extractMarketplaceChoseong(entry).includes(token))) {
          if (cluster.some((entry) => fields.combined.includes(normalizeSearchToken(entry)))) {
            matchedViaChoseongCluster = true;
            break;
          }
        }
      }
      if (matchedViaChoseongCluster) continue;
      return false;
    }
    const synonyms = expandMarketplaceSearchToken(token);
    if (synonyms.some((syn) => fields.combined.includes(syn))) {
      continue;
    }
    return false;
  }

  return true;
}

export function computeMarketplaceRelevanceScore(
  record: CreatorMarketplaceResourceRecord,
  rawQuery: string,
): number {
  const parsed = parseMarketplaceSearchTokens(rawQuery);
  const needle = parsed.normalizedPhrase || normalizeSearchToken(rawQuery);
  if (!needle) return 0;

  const fields = recordSearchFields(record);
  let score = 0;

  if (fields.name === needle) score += 1200;
  if (fields.packageId === needle) score += 1000;
  if (fields.tags.some((tag) => tag === needle)) score += 800;
  if (fields.name.startsWith(needle)) score += 600;
  if (fields.packageId.startsWith(needle)) score += 500;
  if (fields.name.includes(needle)) score += 400;
  if (fields.packageId.includes(needle)) score += 300;
  if (fields.description.includes(needle)) score += 160;
  if (fields.tags.some((tag) => tag.includes(needle))) score += 80;

  for (const token of parsed.includeTokens) {
    if (fields.name.includes(token)) score += 220;
    else if (fields.tags.some((tag) => tag === token)) score += 200;
    else if (fields.tags.some((tag) => tag.includes(token))) score += 140;
    else if (fields.packageId.includes(token)) score += 120;
    else if (fields.description.includes(token)) score += 70;
    else if (isMarketplaceChoseongQuery(token) && fields.choseongCombined.includes(token)) {
      score += 180;
    } else {
      const synonyms = expandMarketplaceSearchToken(token).filter((syn) => syn !== token);
      if (synonyms.some((syn) => fields.name.includes(syn) || fields.tags.some((tag) => tag.includes(syn)))) {
        score += 190;
      } else if (synonyms.some((syn) => fields.description.includes(syn) || fields.packageId.includes(syn))) {
        score += 85;
      }
    }
  }

  return score;
}

export interface FilterStarterRecordsOptions {
  limit?: number;
  search?: string;
  kind?: string;
  license?: string;
  tag?: string;
  publisher?: string;
  containsAi?: boolean;
  engine?: CreatorMarketplaceResourceEngine;
  commercial?: boolean;
  origin?: CreatorMarketplaceResourceProvenanceOrigin;
  sort?: "newest" | "relevance";
}

export function filterStarterMarketplaceCatalog(
  catalog: readonly CreatorMarketplaceResourceRecord[],
  options: FilterStarterRecordsOptions = {},
): {
  items: CreatorMarketplaceResourceRecord[];
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
} {
  const limit = Math.max(1, Math.min(options.limit ?? 24, 48));
  let filtered = [...catalog];

  if (options.kind) filtered = filtered.filter((r) => r.kind === options.kind);
  if (options.license) filtered = filtered.filter((r) => r.license === options.license);
  if (options.containsAi !== undefined) filtered = filtered.filter((r) => r.containsAi === options.containsAi);
  if (options.engine) filtered = filtered.filter((r) => r.compatibility.engines.includes(options.engine!));
  if (options.commercial !== undefined) {
    filtered = filtered.filter((r) =>
      options.commercial ? r.license !== "cc-by-nc-4.0" : r.license === "cc-by-nc-4.0",
    );
  }
  if (options.origin) filtered = filtered.filter((r) => r.provenance.origin === options.origin);
  if (options.tag) {
    const targetTag = options.tag.toLowerCase();
    filtered = filtered.filter((r) => r.tags.some((t) => t.toLowerCase() === targetTag));
  }
  if (options.publisher) filtered = filtered.filter((r) => r.publisher.id === options.publisher);
  if (options.search) {
    const query = options.search.trim();
    if (query) {
      filtered = filtered.filter((r) => matchesMarketplaceSearchQuery(r, query));
      if (options.sort === "relevance") {
        filtered.sort((a, b) => {
          const diff = computeMarketplaceRelevanceScore(b, query) - computeMarketplaceRelevanceScore(a, query);
          return diff !== 0 ? diff : a.id.localeCompare(b.id);
        });
      }
    }
  }

  return {
    items: filtered.slice(0, limit),
    limit,
    hasMore: filtered.length > limit,
    nextCursor: null,
  };
}
