export const MATERIAL_CATALOG_SCHEMA = "toonstudio.material-atlas.v1";
export const MATERIAL_BOARD_SCHEMA = "toonstudio.material-board.v1";
export const MAX_MATERIAL_SELECTION = 12;
export const MAX_MATERIAL_NOTE = 4000;
export const MAX_CATALOG_ASSETS = 192;
export type MaterialProvider = "polyhaven" | "ambientcg";
export type MaterialKind = "texture" | "model" | "hdri";
export type MaterialSortMode = "curated" | "relevance" | "title-asc" | "tag-rich";
export interface MaterialAsset {
  id: string; provider: MaterialProvider; sourceId: string; title: string; kind: MaterialKind;
  tags: string[]; authors: string[]; sourceUrl: string; thumbnailUrl: string; license: "CC0-1.0";
}
export interface MaterialCatalog { schema: typeof MATERIAL_CATALOG_SCHEMA; fetchedAt: string; assets: MaterialAsset[] }
export interface MaterialBoard { schema: typeof MATERIAL_BOARD_SCHEMA; selectedIds: string[]; note: string; studyId: string }
export interface MaterialStudy { id: string; title: string; intro: string; terms: string[]; steps: string[] }
export const MATERIAL_PROVIDERS: Record<MaterialProvider, { name: string; api: string; license: string; policy: string }> = {
  polyhaven: { name: "Poly Haven", api: "https://polyhaven.com/our-api", license: "https://polyhaven.com/license", policy: "https://github.com/Poly-Haven/Public-API/blob/master/ToS.md" },
  ambientcg: { name: "ambientCG", api: "https://docs.ambientcg.com/api/", license: "https://docs.ambientcg.com/license/", policy: "https://docs.ambientcg.com/api/" },
};
export const MATERIAL_KINDS: Record<MaterialKind, string> = { texture: "재질·텍스처", model: "3D 소품", hdri: "빛·환경 HDRI" };
const SOURCE_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;

export const KOREAN_MATERIAL_LEXICON: Readonly<Record<string, readonly string[]>> = {
  // 건축·표면 재질
  나무: ["wood", "tree", "timber"], 목재: ["wood", "plank", "timber"], 판자: ["plank", "board", "wood"], 합판: ["plywood", "wood"],
  벽돌: ["brick"], 벽: ["wall", "plaster", "brick"], 바닥: ["floor", "ground", "paving"], 노면: ["asphalt", "road", "paving"],
  돌: ["stone", "rock", "cobblestone"], 바위: ["rock", "boulder", "cliff"], 자갈: ["gravel", "pebble", "cobblestone"],
  대리석: ["marble", "terrazzo"], 화강암: ["granite", "stone"], 아스팔트: ["asphalt", "road"], 보도블록: ["paving", "pavement", "cobblestone"],
  콘크리트: ["concrete", "cement"], 시멘트: ["cement", "concrete"], 회반죽: ["plaster", "stucco"], 플라스터: ["plaster", "stucco"],
  금속: ["metal", "iron", "steel"], 철: ["iron", "steel", "metal"], 강철: ["steel", "metal"], 구리: ["copper", "metal"], 황동: ["brass", "metal"],
  금: ["gold", "brass", "metal"], 은: ["silver", "chrome", "metal"], 녹: ["rust", "rusty", "corroded"],
  타일: ["tile", "tiles", "ceramic"], 도자기: ["ceramic", "porcelain", "pottery"], 세라믹: ["ceramic", "tile"],
  지붕: ["roof", "shingle", "terracotta"], 기와: ["roof", "tile", "slate"],
  유리: ["glass", "window"], 거울: ["mirror", "glass"], 플라스틱: ["plastic", "acrylic"], 고무: ["rubber"],
  천: ["fabric", "cloth", "textile"], 직물: ["fabric", "textile", "weave"], 가죽: ["leather"], 데님: ["denim", "fabric"],
  카펫: ["carpet", "rug", "fabric"], 벨벳: ["velvet", "fabric"], 종이: ["paper", "cardboard"], 골판지: ["cardboard", "box"],
  페인트: ["paint", "painted"], 모래: ["sand", "beach", "desert"], 흙: ["soil", "dirt", "mud", "ground"], 진흙: ["mud", "dirt"],
  잔디: ["grass", "lawn", "moss"], 이끼: ["moss", "lichen"], 눈: ["snow", "ice", "winter"], 얼음: ["ice", "snow", "frost"], 물: ["water", "wet", "puddle"],
  // 가구·실내외 소품
  의자: ["chair", "stool", "armchair", "bench"], 소파: ["sofa", "couch", "armchair"], 벤치: ["bench", "seat"],
  책상: ["desk", "table"], 테이블: ["table", "desk"], 식탁: ["table", "dining"], 선반: ["shelf", "shelves", "rack"],
  침대: ["bed", "mattress"], 문: ["door", "gate"], 창문: ["window"], 계단: ["stairs", "steps"],
  상자: ["box", "crate", "chest"], 나무상자: ["crate", "box", "wooden"], 통: ["barrel", "cask"], 배럴: ["barrel"],
  책: ["book", "books"], 병: ["bottle", "jar", "vase"], 꽃병: ["vase", "pot"], 화분: ["pot", "planter", "plant"],
  그릇: ["bowl", "dish", "plate"], 컵: ["cup", "mug", "glass"], 램프: ["lamp", "lantern", "light"], 가로등: ["streetlamp", "lantern", "lamp"],
  시계: ["clock", "watch"], 카메라: ["camera"], 자동차: ["car", "vehicle"], 수레: ["cart", "wagon"],
  식물: ["plant", "flower", "tree", "foliage", "leaf"], 나뭇잎: ["leaf", "leaves", "foliage"], 통나무: ["log", "trunk", "wood"],
  // 공간·환경·시간대·상태
  실내: ["indoor", "interior", "studio", "room"], 실외: ["outdoor", "exterior", "nature"],
  숲: ["forest", "woods", "tree", "park"], 공원: ["park", "garden", "grass"], 해변: ["beach", "coast", "sand"], 산: ["mountain", "hill", "cliff"],
  밤: ["night", "evening"], 야경: ["night", "evening", "urban"], 노을: ["sunset", "dusk", "evening"], 아침: ["morning", "dawn", "sunrise"],
  낮: ["day", "sunny", "midday", "clear"], 구름: ["cloud", "cloudy", "overcast"], 안개: ["fog", "mist", "hazy"], 비: ["rain", "wet"],
  하늘: ["sky", "cloud", "outdoor"], 조명: ["light", "studio", "lamp"], 스튜디오: ["studio", "indoor"],
  도시: ["city", "urban", "street"], 거리: ["street", "road", "urban"], 골목: ["alley", "street", "brick"],
  창고: ["warehouse", "industrial", "factory"], 공장: ["factory", "industrial"], 폐허: ["abandoned", "ruins", "damaged", "old"],
  성당: ["church", "cathedral", "hall"], 중세: ["medieval", "castle", "stone"], 로판: ["castle", "palace", "marble", "antique", "chandelier"],
  한옥: ["wood", "roof", "tile", "courtyard", "traditional"], 교실: ["school", "hall", "indoor", "desk", "chair"],
  낡은: ["worn", "old", "weathered", "damaged", "dirty"], 깨끗한: ["clean", "smooth", "modern", "new"], 젖은: ["wet", "puddle", "rain"], 거친: ["rough", "coarse", "rock"],
};

const CHOSEONG_CHARS = ["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"] as const;
const CHOSEONG_ONLY = /^[ㄱ-ㅎ]{2,}$/u;

export function extractMaterialChoseong(value: string): string {
  let result = "";
  for (const ch of value.normalize("NFC")) {
    const code = ch.codePointAt(0);
    if (code !== undefined && code >= 0xac00 && code <= 0xd7a3) {
      result += CHOSEONG_CHARS[Math.floor((code - 0xac00) / 588)] ?? ch;
    } else {
      result += ch.toLowerCase();
    }
  }
  return result;
}

const CHOSEONG_INDEX: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, Set<string>>();
  for (const [koWord, enTerms] of Object.entries(KOREAN_MATERIAL_LEXICON)) {
    const choseong = extractMaterialChoseong(koWord);
    if (!map.has(choseong)) map.set(choseong, new Set<string>());
    const bucket = map.get(choseong)!;
    bucket.add(koWord);
    for (const term of enTerms) bucket.add(term);
  }
  const frozen = new Map<string, readonly string[]>();
  for (const [key, set] of map.entries()) frozen.set(key, [...set]);
  return frozen;
})();

const KIND_OPERATOR_ALIASES: Readonly<Record<string, MaterialKind>> = {
  texture: "texture", textures: "texture", pbr: "texture", 재질: "texture", 텍스처: "texture", 질감: "texture",
  model: "model", models: "model", prop: "model", 소품: "model", 모델: "model", "3d": "model",
  hdri: "hdri", hdr: "hdri", light: "hdri", 조명: "hdri", 빛: "hdri", 환경: "hdri",
};

const PROVIDER_OPERATOR_ALIASES: Readonly<Record<string, MaterialProvider>> = {
  polyhaven: "polyhaven", ph: "polyhaven",
  ambientcg: "ambientcg", acg: "ambientcg",
};

const normalizedText = (value: string) =>
  value
    .normalize("NFKC")
    .replace(/[\u1100-\u1112]/gu, (ch) => CHOSEONG_CHARS[ch.codePointAt(0)! - 0x1100] ?? ch)
    .toLowerCase();

export function expandMaterialQueryTerm(term: string): string[] {
  const norm = normalizedText(term).trim();
  if (!norm) return [];
  if (CHOSEONG_ONLY.test(norm)) {
    const matched = new Set<string>([norm]);
    for (const [choseongKey, values] of CHOSEONG_INDEX.entries()) {
      if (choseongKey.startsWith(norm)) {
        for (const v of values) matched.add(v);
      }
    }
    return [...matched];
  }
  const direct = Object.hasOwn(KOREAN_MATERIAL_LEXICON, norm) ? KOREAN_MATERIAL_LEXICON[norm] : [];
  return [norm, ...direct];
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
export function cleanMaterialText(value: unknown, max = 160): string {
  return typeof value === "string" ? value.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}
export function materialTextList(value: unknown, limit = 24): string[] {
  return Array.isArray(value) ? [...new Set(value.slice(0, 80).map((entry) => cleanMaterialText(entry, 80)).filter(Boolean))].slice(0, limit) : [];
}
export function materialSourceUrl(provider: MaterialProvider, sourceId: string): string {
  if (!SOURCE_ID.test(sourceId)) return "";
  return provider === "polyhaven" ? `https://polyhaven.com/a/${sourceId}` : `https://ambientcg.com/a/${sourceId}`;
}
export function safeMaterialThumbnail(provider: MaterialProvider, sourceId: string, value: unknown): string {
  if (!SOURCE_ID.test(sourceId) || typeof value !== "string" || value.length > 700) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return "";
    const expected = provider === "polyhaven"
      ? { host: "cdn.polyhaven.com", path: `/asset_img/thumbs/${sourceId}.png` }
      : { host: "acg-media.struffelproductions.com", path: `/file/ambientCG-Web/media/thumbnail/256-WEBP/${sourceId}.webp` };
    if (url.hostname !== expected.host || url.pathname !== expected.path) return "";
    url.search = provider === "polyhaven" ? "?width=256&height=256" : "";
    return url.href;
  } catch { return ""; }
}
export function parseMaterialAsset(value: unknown): MaterialAsset | null {
  const row = asRecord(value);
  if (!row || (row.provider !== "polyhaven" && row.provider !== "ambientcg") || typeof row.sourceId !== "string" || !SOURCE_ID.test(row.sourceId)) return null;
  if (row.license !== "CC0-1.0" || (row.kind !== "texture" && row.kind !== "model" && row.kind !== "hdri")) return null;
  const title = cleanMaterialText(row.title);
  const sourceUrl = materialSourceUrl(row.provider, row.sourceId);
  if (!title || row.id !== `${row.provider}:${row.sourceId}` || row.sourceUrl !== sourceUrl) return null;
  return { id: row.id as string, provider: row.provider, sourceId: row.sourceId, title, kind: row.kind,
    tags: materialTextList(row.tags), authors: materialTextList(row.authors, 8), sourceUrl,
    thumbnailUrl: safeMaterialThumbnail(row.provider, row.sourceId, row.thumbnailUrl), license: "CC0-1.0" };
}
export function parseMaterialCatalog(value: unknown): MaterialCatalog | null {
  const row = asRecord(value);
  if (!row || row.schema !== MATERIAL_CATALOG_SCHEMA || typeof row.fetchedAt !== "string"
    || !/^\d{4}-\d{2}-\d{2}T/.test(row.fetchedAt) || !Number.isFinite(Date.parse(row.fetchedAt))
    || !Array.isArray(row.assets) || row.assets.length === 0 || row.assets.length > MAX_CATALOG_ASSETS) return null;
  const assets: MaterialAsset[] = [];
  const ids = new Set<string>();
  for (const candidate of row.assets) {
    const asset = parseMaterialAsset(candidate);
    if (!asset || ids.has(asset.id)) return null;
    ids.add(asset.id); assets.push(asset);
  }
  return { schema: MATERIAL_CATALOG_SCHEMA, fetchedAt: row.fetchedAt, assets };
}
// normalizedText is declared above expandMaterialQueryTerm

export interface FilterMaterialsOptions {
  query: string;
  provider: string;
  kind: string;
  study?: MaterialStudy;
  selectedOnly?: boolean;
  selectedIds?: readonly string[];
}

export function filterMaterials(assets: MaterialAsset[], options: FilterMaterialsOptions): MaterialAsset[] {
  const rawTokens = normalizedText(options.query).trim().slice(0, 80).split(/\s+/).filter(Boolean);
  let inlineKind: MaterialKind | null = null;
  let inlineProvider: MaterialProvider | null = null;
  const includeTerms: string[] = [];
  const excludeTerms: string[] = [];

  for (const token of rawTokens) {
    if ((token.startsWith("-") || token.startsWith("!")) && token.length > 1) {
      excludeTerms.push(token.slice(1));
      continue;
    }
    const colonIdx = token.indexOf(":");
    if (colonIdx > 0 && colonIdx < token.length - 1) {
      const prefix = token.slice(0, colonIdx);
      const val = token.slice(colonIdx + 1);
      if ((prefix === "kind" || prefix === "type" || prefix === "종류") && Object.hasOwn(KIND_OPERATOR_ALIASES, val)) {
        inlineKind = KIND_OPERATOR_ALIASES[val];
        continue;
      }
      if ((prefix === "provider" || prefix === "source" || prefix === "제공처") && Object.hasOwn(PROVIDER_OPERATOR_ALIASES, val)) {
        inlineProvider = PROVIDER_OPERATOR_ALIASES[val];
        continue;
      }
      if (prefix === "tag" || prefix === "태그") {
        includeTerms.push(val);
        continue;
      }
    }
    includeTerms.push(token.startsWith("#") && token.length > 1 ? token.slice(1) : token);
  }

  const effectiveProvider = inlineProvider ?? options.provider;
  const effectiveKind = inlineKind ?? options.kind;
  const selectedSet = options.selectedOnly ? new Set(options.selectedIds ?? []) : null;

  return assets.filter((asset) => {
    if (selectedSet && !selectedSet.has(asset.id)) return false;
    if (effectiveProvider !== "all" && asset.provider !== effectiveProvider) return false;
    if (effectiveKind !== "all" && asset.kind !== effectiveKind) return false;
    const haystack = normalizedText([asset.title, ...asset.tags, ...asset.authors, MATERIAL_PROVIDERS[asset.provider].name, MATERIAL_KINDS[asset.kind]].join(" "));
    const choseongHaystack = extractMaterialChoseong([asset.title, MATERIAL_KINDS[asset.kind]].join(" "));
    if (options.study && !options.study.terms.some((term) => haystack.includes(term))) return false;
    for (const excluded of excludeTerms) {
      const alternatives = expandMaterialQueryTerm(excluded);
      if (alternatives.some((alt) => haystack.includes(alt) || (CHOSEONG_ONLY.test(alt) && choseongHaystack.includes(alt)))) {
        return false;
      }
    }
    return includeTerms.every((term) => {
      const alternatives = expandMaterialQueryTerm(term);
      return alternatives.some((alternative) =>
        haystack.includes(alternative) || (CHOSEONG_ONLY.test(alternative) && choseongHaystack.includes(alternative)),
      );
    });
  });
}

export function scoreMaterialRelevance(asset: MaterialAsset, query: string): number {
  const cleaned = normalizedText(query).trim().slice(0, 80);
  if (!cleaned) return 0;
  const titleNorm = normalizedText(asset.title);
  const tagsNorm = asset.tags.map(normalizedText);
  let score = 0;
  if (titleNorm === cleaned) score += 500;
  else if (titleNorm.startsWith(cleaned)) score += 320;
  else if (titleNorm.includes(cleaned)) score += 220;

  const terms = cleaned.split(/\s+/).filter((t) => t && !t.startsWith("-") && !t.startsWith("!") && !t.includes(":"));
  for (const term of terms) {
    const cleanTerm = term.replace(/^#/, "");
    const alternatives = expandMaterialQueryTerm(cleanTerm);
    for (const [idx, alt] of alternatives.entries()) {
      const weight = idx === 0 ? 1 : 0.75;
      if (titleNorm === alt) score += Math.round(240 * weight);
      else if (titleNorm.includes(alt)) score += Math.round(140 * weight);
      if (tagsNorm.some((tag) => tag === alt)) score += Math.round(160 * weight);
      else if (tagsNorm.some((tag) => tag.includes(alt))) score += Math.round(90 * weight);
    }
  }
  return score;
}

export function sortMaterials(
  assets: readonly MaterialAsset[],
  sortMode: MaterialSortMode,
  query = "",
): MaterialAsset[] {
  if (sortMode === "curated") return [...assets];
  const copy = [...assets];
  if (sortMode === "title-asc") {
    return copy.sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }));
  }
  if (sortMode === "tag-rich") {
    return copy.sort((a, b) => b.tags.length - a.tags.length || a.title.localeCompare(b.title, "en"));
  }
  return copy.sort((a, b) => {
    const diff = scoreMaterialRelevance(b, query) - scoreMaterialRelevance(a, query);
    if (diff !== 0) return diff;
    return 0;
  });
}

export function materialSelectionFromParams(params: URLSearchParams, assets: MaterialAsset[]): string[] {
  const allowed = new Set(assets.map((asset) => asset.id));
  return [...new Set((params.get("items") ?? "").slice(0, 1600).split(","))].filter((id) => allowed.has(id)).slice(0, MAX_MATERIAL_SELECTION);
}
export function toggleMaterialSelection(current: string[], id: string): string[] {
  if (current.includes(id)) return current.filter((selected) => selected !== id);
  return current.length >= MAX_MATERIAL_SELECTION ? current : [...current, id];
}
export function makeMaterialBoard(selectedIds: string[], note: string, studyId: string): MaterialBoard {
  return { schema: MATERIAL_BOARD_SCHEMA, selectedIds: [...new Set(selectedIds)].slice(0, MAX_MATERIAL_SELECTION), note: note.slice(0, MAX_MATERIAL_NOTE), studyId };
}
export function parseMaterialBoard(text: string, assets: MaterialAsset[], studies: MaterialStudy[]): { board: MaterialBoard; missing: number } {
  if (text.length > 40_000) throw new Error("보드 파일이 너무 커요. 40KB 이하의 소재 보드 JSON을 사용하세요.");
  const row = asRecord(JSON.parse(text) as unknown);
  if (!row || row.schema !== MATERIAL_BOARD_SCHEMA || !Array.isArray(row.selectedIds) || row.selectedIds.length > MAX_MATERIAL_SELECTION
    || row.selectedIds.some((id) => typeof id !== "string" || id.length > 100) || typeof row.note !== "string" || row.note.length > MAX_MATERIAL_NOTE
    || typeof row.studyId !== "string" || row.studyId.length > 80) throw new Error("소재 보드 파일 형식을 확인하지 못했어요.");
  const ids = [...new Set(row.selectedIds as string[])];
  const allowed = new Set(assets.map((asset) => asset.id));
  const selectedIds = ids.filter((id) => allowed.has(id));
  return { board: makeMaterialBoard(selectedIds, row.note, studies.some((study) => study.id === row.studyId) ? row.studyId : ""), missing: ids.length - selectedIds.length };
}
export function materialShareUrl(origin: string, selectedIds: string[], studyId: string): string {
  const url = new URL("/research/material-assets", origin);
  if (selectedIds.length) url.searchParams.set("items", selectedIds.slice(0, MAX_MATERIAL_SELECTION).join(","));
  if (studyId) url.searchParams.set("study", studyId);
  return url.href;
}
const markdownText = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[\\`*_[\]{}()#|!]/g, "\\$&");
export function materialSpecification(catalog: MaterialCatalog, selectedIds: string[], note: string, study?: MaterialStudy): string {
  const selected = selectedIds.flatMap((id) => catalog.assets.find((asset) => asset.id === id) ?? []);
  const lines = ["# ToonStudio 장면 소재 명세서", "", `카탈로그 확인: ${catalog.fetchedAt}`, "", "선택한 공개 소재와 고정 작업 가이드를 정리한 문서예요. 이미지·영상 생성 결과가 아니에요.", ""];
  if (study) lines.push(`## ${markdownText(study.title)}`, "", ...study.steps.map((step, index) => `${index + 1}. ${markdownText(step)}`), "");
  if (note.trim()) lines.push("## 내 제작 메모", "", ...note.slice(0, MAX_MATERIAL_NOTE).split("\n").map((line) => `> ${markdownText(line)}`), "");
  lines.push("## 선택한 소재와 출처", "");
  for (const asset of selected) {
    lines.push(`### ${markdownText(asset.title)}`, `- 종류: ${MATERIAL_KINDS[asset.kind]}`, `- 제공처: ${MATERIAL_PROVIDERS[asset.provider].name}`,
      `- 제작자/크레딧: ${markdownText(asset.authors.join(", ") || MATERIAL_PROVIDERS[asset.provider].name)}`, `- 원문: ${asset.sourceUrl}`,
      `- 자료 라이선스: CC0 1.0 (${MATERIAL_PROVIDERS[asset.provider].license})`, "");
  }
  lines.push("## 이용 전 확인", "", "CC0 표기는 공개 제공처의 자산 정책을 근거로 해요. 상표·초상·제3자 권리와 실제 원본 제공 상태는 사용 시점에 원문에서 확인하세요.",
    "이 서비스는 Poly Haven 또는 ambientCG의 공식 제품이나 제휴 서비스가 아니에요. API 약관과 개별 자산 라이선스는 별개예요.", "원본 파일은 이 문서에 포함되지 않아요. 제공처에서 해상도와 파일 크기를 확인한 뒤 직접 내려받으세요.", "");
  return lines.join("\n");
}
