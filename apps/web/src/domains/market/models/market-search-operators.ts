import {
  CREATOR_MARKETPLACE_RESOURCE_ENGINES,
  CREATOR_MARKETPLACE_RESOURCE_KINDS,
  CREATOR_MARKETPLACE_RESOURCE_LICENSES,
  type CreatorMarketplaceResourceEngine,
  type CreatorMarketplaceResourceKind,
  type CreatorMarketplaceResourceLicense,
  type CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

import type { MarketBrowseQueryValues } from "./market-query";

const HANGUL_SYLLABLE_START = 0xac00;
const HANGUL_SYLLABLE_END = 0xd7a3;
const HANGUL_CHOSEONG = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

export const MARKET_MAX_EXCLUDE_TERMS = 5;
export const MARKET_MAX_EXCLUDE_TERM_LENGTH = 24;

const KIND_ALIASES: Readonly<Record<string, CreatorMarketplaceResourceKind>> = Object.freeze({
  asset: "asset",
  "2d": "asset",
  "2d-asset": "asset",
  소재: "asset",
  brush: "brush",
  brushes: "brush",
  브러시: "brush",
  펜: "brush",
  filter: "filter",
  보정: "filter",
  필터: "filter",
  palette: "palette",
  팔레트: "palette",
  배색: "palette",
  template: "template",
  템플릿: "template",
  말풍선: "template",
  "3d-preset": "3d-preset",
  pose: "3d-preset",
  포즈: "3d-preset",
  "3d-asset": "3d-asset",
  "3d": "3d-asset",
  bg3d: "3d-asset",
  배경: "3d-asset",
});

const LICENSE_ALIASES: Readonly<Record<string, CreatorMarketplaceResourceLicense>> = Object.freeze({
  cc0: "cc0-1.0",
  "cc0-1.0": "cc0-1.0",
  "cc-by": "cc-by-4.0",
  "cc-by-4.0": "cc-by-4.0",
  "cc-by-nc": "cc-by-nc-4.0",
  "cc-by-nc-4.0": "cc-by-nc-4.0",
  standard: "toonstudio-standard",
  "toonstudio-standard": "toonstudio-standard",
  "toonspectrum-standard": "toonspectrum-standard",
});

const ENGINE_ALIASES: Readonly<Record<string, CreatorMarketplaceResourceEngine>> = Object.freeze({
  canvas2d: "canvas2d",
  "2d": "canvas2d",
  webgl: "webgl2",
  webgl2: "webgl2",
  webgpu: "webgpu",
  three: "three",
  threejs: "three",
  "3d": "three",
});

/** 웹툰·창작 도메인 한영 양방향 동의어 클러스터. */
export const MARKET_SYNONYM_CLUSTERS: readonly (readonly string[])[] = Object.freeze([
  ["학교", "교실", "학원", "학원물", "고등학교", "복도", "school", "classroom"],
  ["로판", "판타지", "황실", "궁전", "대공저", "성", "온실", "드레스", "rofan", "palace", "castle"],
  ["무협", "사극", "조선", "한옥", "주막", "객잔", "검기", "수묵", "wuxia", "hanok", "oriental"],
  ["야경", "밤", "야간", "골목", "네온", "가로등", "도시", "서울", "night", "alley", "urban", "seoul"],
  ["선화", "펜", "잉크", "g펜", "마루펜", "드로잉", "ink", "inking", "gpen", "lineart", "brush"],
  ["말풍선", "식자", "효과음", "의성어", "레터링", "대사", "balloon", "lettering", "sfx"],
  ["포즈", "인체", "마네킹", "구도", "손", "액션", "pose", "mannequin", "anatomy"],
  ["텍스처", "재질", "스크린톤", "망점", "종이", "대리석", "벽돌", "texture", "screentone", "halftone", "pbr"],
  ["보정", "조명", "노을", "석양", "역광", "우천", "비", "filter", "lighting", "sunset", "rain"],
]);

export function extractMarketChoseong(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= HANGUL_SYLLABLE_START && code <= HANGUL_SYLLABLE_END) {
      out += HANGUL_CHOSEONG[Math.floor((code - HANGUL_SYLLABLE_START) / 588)] ?? text[i] ?? "";
    } else {
      out += text[i] ?? "";
    }
  }
  return out.toLowerCase();
}

export function isMarketChoseongToken(token: string): boolean {
  if (!token) return false;
  for (let i = 0; i < token.length; i += 1) {
    if (!HANGUL_CHOSEONG.includes((token[i] ?? "") as (typeof HANGUL_CHOSEONG)[number])) {
      return false;
    }
  }
  return true;
}

export function expandMarketSearchTerm(term: string): readonly string[] {
  const normalized = term.normalize("NFC").trim().toLowerCase();
  if (!normalized) return [];
  const expanded = new Set<string>([normalized]);
  for (const cluster of MARKET_SYNONYM_CLUSTERS) {
    if (cluster.some((word) => word === normalized)) {
      for (const word of cluster) expanded.add(word);
    }
  }
  return [...expanded];
}

export interface ExtractedMarketInlineOperators {
  readonly cleanSearch: string;
  readonly hasInlineOperators: boolean;
  readonly patch: Readonly<Record<string, string | null>>;
  readonly addedExcludeTerms: readonly string[];
}

function sanitizeExcludeToken(raw: string): string | null {
  const cleaned = raw.normalize("NFC").trim().replace(/^[-!]+/u, "").trim();
  if (!cleaned || cleaned.length > MARKET_MAX_EXCLUDE_TERM_LENGTH) return null;
  for (const ch of cleaned) {
    const code = ch.codePointAt(0);
    if (code !== undefined && (code <= 0x1f || code === 0x7f)) return null;
  }
  return cleaned.toLowerCase();
}

/**
 * 검색창 인라인 연산자 추출기:
 * `tag:학교`, `#로판`, `kind:brush` (`type:brush`), `license:cc0`, `engine:webgpu`,
 * `noai` (`ai:none`), `commercial` (`상업:허용`), `hide:acquired`, `-제외어` (`!제외어`)를
 * URL 패싯 패치와 순수 검색어로 분리한다.
 */
export function extractMarketInlineOperators(
  rawInput: string,
  existingExcludeTerms: readonly string[] = [],
): ExtractedMarketInlineOperators {
  const tokens = rawInput.normalize("NFC").trim().split(/\s+/u).filter(Boolean);
  if (tokens.length === 0) {
    return {
      cleanSearch: "",
      hasInlineOperators: false,
      patch: {},
      addedExcludeTerms: [],
    };
  }

  const remainingWords: string[] = [];
  const patch: Record<string, string | null> = {};
  const excludeSet = new Set<string>(existingExcludeTerms.map((item) => item.toLowerCase()));
  const addedExcludeTerms: string[] = [];
  let hasInlineOperators = false;

  for (const token of tokens) {
    const lower = token.toLowerCase();

    if ((token.startsWith("-") || token.startsWith("!")) && token.length > 1) {
      const sanitized = sanitizeExcludeToken(token);
      if (sanitized && excludeSet.size < MARKET_MAX_EXCLUDE_TERMS) {
        if (!excludeSet.has(sanitized)) {
          excludeSet.add(sanitized);
          addedExcludeTerms.push(sanitized);
        }
        hasInlineOperators = true;
        continue;
      }
    }

    if (token.startsWith("#") && token.length > 1 && token.length <= 25) {
      patch.tag = token.slice(1);
      hasInlineOperators = true;
      continue;
    }

    const colonIndex = token.indexOf(":");
    if (colonIndex > 0 && colonIndex < token.length - 1) {
      const rawKey = lower.slice(0, colonIndex);
      const rawVal = token.slice(colonIndex + 1).trim();
      const lowerVal = rawVal.toLowerCase();

      if ((rawKey === "tag" || rawKey === "태그") && rawVal.length <= 24) {
        patch.tag = rawVal.replace(/^#+/u, "");
        hasInlineOperators = true;
        continue;
      }

      if (rawKey === "kind" || rawKey === "type" || rawKey === "종류") {
        const mappedKind =
          KIND_ALIASES[lowerVal]
          ?? (CREATOR_MARKETPLACE_RESOURCE_KINDS.includes(lowerVal as CreatorMarketplaceResourceKind)
            ? (lowerVal as CreatorMarketplaceResourceKind)
            : undefined);
        if (mappedKind) {
          patch.kind = mappedKind;
          hasInlineOperators = true;
          continue;
        }
      }

      if (rawKey === "license" || rawKey === "라이선스" || rawKey === "사용권") {
        const mappedLicense =
          LICENSE_ALIASES[lowerVal]
          ?? (CREATOR_MARKETPLACE_RESOURCE_LICENSES.includes(
            lowerVal as CreatorMarketplaceResourceLicense,
          )
            ? (lowerVal as CreatorMarketplaceResourceLicense)
            : undefined);
        if (mappedLicense) {
          patch.license = mappedLicense;
          hasInlineOperators = true;
          continue;
        }
      }

      if (rawKey === "engine" || rawKey === "엔진" || rawKey === "렌더러") {
        const mappedEngine =
          ENGINE_ALIASES[lowerVal]
          ?? (CREATOR_MARKETPLACE_RESOURCE_ENGINES.includes(lowerVal as CreatorMarketplaceResourceEngine)
            ? (lowerVal as CreatorMarketplaceResourceEngine)
            : undefined);
        if (mappedEngine) {
          patch.engine = mappedEngine;
          hasInlineOperators = true;
          continue;
        }
      }

      if (rawKey === "ai") {
        if (lowerVal === "none" || lowerVal === "false" || lowerVal === "no" || lowerVal === "제외") {
          patch.containsAi = "false";
          hasInlineOperators = true;
          continue;
        }
        if (lowerVal === "true" || lowerVal === "included" || lowerVal === "포함") {
          patch.containsAi = "true";
          hasInlineOperators = true;
          continue;
        }
      }

      if (rawKey === "commercial" || rawKey === "상업") {
        if (lowerVal === "true" || lowerVal === "ok" || lowerVal === "허용") {
          patch.commercial = "true";
          hasInlineOperators = true;
          continue;
        }
        if (lowerVal === "false" || lowerVal === "nc") {
          patch.commercial = "false";
          hasInlineOperators = true;
          continue;
        }
      }

      if (rawKey === "hide" && (lowerVal === "acquired" || lowerVal === "owned" || lowerVal === "보유")) {
        patch.hideAcquired = "true";
        hasInlineOperators = true;
        continue;
      }
    }

    if (lower === "noai" || lower === "no-ai") {
      patch.containsAi = "false";
      hasInlineOperators = true;
      continue;
    }

    if (lower === "commercial" || lower === "상업허용") {
      patch.commercial = "true";
      hasInlineOperators = true;
      continue;
    }

    remainingWords.push(token);
  }

  if (addedExcludeTerms.length > 0) {
    patch.exclude = [...excludeSet].join(",");
  }

  const cleanSearch = remainingWords.join(" ").trim();
  return {
    cleanSearch,
    hasInlineOperators,
    patch,
    addedExcludeTerms,
  };
}

export function serializeExcludeTerms(terms: readonly string[]): string | null {
  const unique = [...new Set(terms.map((t) => sanitizeExcludeToken(t)).filter((t): t is string => Boolean(t)))]
    .slice(0, MARKET_MAX_EXCLUDE_TERMS);
  return unique.length > 0 ? unique.join(",") : null;
}

export function filterVisibleMarketResources(
  records: readonly CreatorMarketplaceResourceRecord[],
  options: {
    readonly excludeTerms?: readonly string[];
    readonly hideAcquired?: boolean;
    readonly isAcquired?: (resourceId: string) => boolean;
  },
): readonly CreatorMarketplaceResourceRecord[] {
  const excludeTerms = (options.excludeTerms ?? [])
    .map((term) => term.normalize("NFC").trim().toLowerCase())
    .filter(Boolean);
  const shouldHideAcquired = Boolean(options.hideAcquired && options.isAcquired);

  if (excludeTerms.length === 0 && !shouldHideAcquired) {
    return records;
  }

  return records.filter((record) => {
    if (shouldHideAcquired && options.isAcquired?.(record.id)) {
      return false;
    }
    if (excludeTerms.length > 0) {
      const haystack = [
        record.name,
        record.description,
        record.packageId,
        record.publisher.name,
        ...record.tags,
      ]
        .join(" ")
        .normalize("NFC")
        .toLowerCase();
      const choseongHaystack = extractMarketChoseong(haystack).replace(/\s+/gu, "");

      for (const term of excludeTerms) {
        if (haystack.includes(term)) return false;
        const cleanTerm = term.replace(/\s+/gu, "");
        if (isMarketChoseongToken(cleanTerm) && choseongHaystack.includes(cleanTerm)) {
          return false;
        }
      }
    }
    return true;
  });
}

export interface MarketEmptyRecoverySuggestion {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly patch: Readonly<Record<string, string | null>>;
}

export function buildMarketEmptyRecoveryActions(
  values: MarketBrowseQueryValues,
): readonly MarketEmptyRecoverySuggestion[] {
  const actions: MarketEmptyRecoverySuggestion[] = [];

  if (values.excludeTerms && values.excludeTerms.length > 0) {
    actions.push({
      id: "relax-exclude",
      labelKo: `제외어(${values.excludeTerms.map((t) => `-${t}`).join(", ")}) 해제`,
      labelEn: `Remove excluded keywords (${values.excludeTerms.length})`,
      patch: { exclude: null },
    });
  }

  if (values.hideAcquired) {
    actions.push({
      id: "relax-hide-acquired",
      labelKo: "보유 소재 숨기기 해제",
      labelEn: "Show acquired materials",
      patch: { hideAcquired: null },
    });
  }

  if (values.tag) {
    actions.push({
      id: "relax-tag",
      labelKo: `#${values.tag} 태그만 해제`,
      labelEn: `Remove #${values.tag} tag only`,
      patch: { tag: null },
    });
  }

  if (values.engine) {
    actions.push({
      id: "relax-engine",
      labelKo: `렌더러(${values.engine}) 제한 해제`,
      labelEn: `Remove ${values.engine} engine limit`,
      patch: { engine: null },
    });
  }

  if (values.license) {
    actions.push({
      id: "relax-license",
      labelKo: "세부 라이선스 제한 완화",
      labelEn: "Broaden license filter",
      patch: { license: null },
    });
  }

  if (values.origin) {
    actions.push({
      id: "relax-origin",
      labelKo: "제작 출처 제한 해제",
      labelEn: "Broaden provenance origin",
      patch: { origin: null },
    });
  }

  return actions.slice(0, 4);
}
