/**
 * Track-12: 무전문용어 증상·한글 초성(ㄱ~ㅎ) 시맨틱 ⌘K 커맨드 검색 엔진.
 * 순수·결정론적·선형 시간(ReDoS 0건) 알고리즘으로 초성·혼합 자모·증상 문장·영문 별칭을 매칭한다.
 */

export type StudioSemanticCommandCategory =
  | "drawing"
  | "coloring"
  | "lettering"
  | "layout"
  | "deadline"
  | "quality"
  | "workflow";

export type StudioSemanticMatchKind =
  | "recommended"
  | "exact-label"
  | "chosung"
  | "symptom"
  | "alias"
  | "partial";

export interface StudioSemanticCommandEntry {
  readonly commandId: string;
  readonly actionLabelKo: string;
  readonly whyItHelpsKo: string;
  readonly category: StudioSemanticCommandCategory;
  readonly symptomPhrasesKo: readonly string[];
  readonly aliases: readonly string[];
  readonly shortcutHint: string;
}

export interface StudioSemanticSearchMatch {
  readonly commandId: string;
  readonly actionLabelKo: string;
  readonly whyItHelpsKo: string;
  readonly category: StudioSemanticCommandCategory;
  readonly shortcutHint: string;
  readonly score: number;
  readonly matchKind: StudioSemanticMatchKind;
  readonly matchedHintKo: string;
}

export interface NormalizedSearchQuery {
  readonly rawLength: number;
  readonly normalized: string;
  readonly compact: string;
  readonly chosungSpaced: string;
  readonly chosungCompact: string;
  readonly isChosungOnly: boolean;
  readonly hasStandaloneChosung: boolean;
  readonly wasTruncated: boolean;
}

export interface StudioSemanticSearchResponse {
  readonly query: NormalizedSearchQuery;
  readonly results: readonly StudioSemanticSearchMatch[];
  readonly totalCatalogSize: number;
}

export const MAX_SEARCH_QUERY_LENGTH = 160;
export const DEFAULT_SEARCH_RESULT_LIMIT = 8;
export const MAX_SEARCH_RESULT_LIMIT = 20;

const HANGUL_SYLLABLE_START = 0xac00;
const HANGUL_SYLLABLE_END = 0xd7a3;
const HANGUL_SYLLABLES_PER_CHOSUNG = 588;

export const HANGUL_CHOSUNG_LIST = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

const CHOSUNG_SET: ReadonlySet<string> = new Set(HANGUL_CHOSUNG_LIST);
const KOREAN_STOPWORDS: ReadonlySet<string> = new Set([
  "이", "가", "은", "는", "을", "를", "에", "에서", "으로", "로", "랑", "이랑",
  "와", "과", "도", "만", "너무", "자꾸", "좀", "더", "잘", "안", "못",
]);

const KOREAN_POLITE_ENDINGS: readonly string[] = [
  "싶어요", "했어요", "하세요", "이에요", "습니다", "ㅂ니다", "예요", "어요",
  "아요", "해요", "니다", "까요", "나요", "네요", "세요", "요",
];

export const DEFAULT_STUDIO_SEMANTIC_COMMANDS: readonly StudioSemanticCommandEntry[] = [
  {
    commandId: "studio.fill.lineart-colorize",
    actionLabelKo: "선화 채색",
    whyItHelpsKo: "닫힌 선화 안쪽을 한 번에 깔끔하게 밑색으로 채워 채색 시간을 줄입니다.",
    category: "coloring",
    symptomPhrasesKo: ["선화에 색을 빨리 채우고 싶어요", "밑색 칠하기가 오래 걸려요", "선 안쪽만 깔끔하게 칠하고 싶어요"],
    aliases: ["colorize", "fill", "flatting", "bucket", "paint bucket", "lineart fill"],
    shortcutHint: "G",
  },
  {
    commandId: "studio.balloon.insert",
    actionLabelKo: "말풍선",
    whyItHelpsKo: "얼굴을 피하는 안전한 위치에 읽기 편한 여백의 말풍선을 바로 놓습니다.",
    category: "lettering",
    symptomPhrasesKo: ["대사 넣을 자리가 좁아요", "말풍선이 캐릭터 얼굴을 가려요", "말풍선 여백이 답답해 보여요"],
    aliases: ["balloon", "bubble", "speech bubble", "dialogue", "text"],
    shortcutHint: "T",
  },
  {
    commandId: "studio.transform.liquify-face-ratio",
    actionLabelKo: "얼굴 비율",
    whyItHelpsKo: "선을 다시 그리지 않고 눈·코·턱 위치를 자연스럽게 밀어 균형을 맞춥니다.",
    category: "drawing",
    symptomPhrasesKo: ["얼굴이 어색해 보여요", "눈 위치가 짝짝이예요", "턱선이 틀어졌어요"],
    aliases: ["liquify", "face ratio", "push", "warp", "proportion", "얼굴 비례"],
    shortcutHint: "L",
  },
  {
    commandId: "studio.brush.stabilizer",
    actionLabelKo: "손떨림 보정",
    whyItHelpsKo: "펜 끝 흔들림을 부드럽게 잡아 매끄러운 웹툰 외곽선을 뽑아 줍니다.",
    category: "drawing",
    symptomPhrasesKo: ["선이 자꾸 떨려요", "펜선이 울퉁불퉁해요", "깔끔한 직선이나 곡선이 안 그려져요"],
    aliases: ["stabilizer", "smoothing", "lazy brush", "jitter", "pen smooth"],
    shortcutHint: "⇧S",
  },
  {
    commandId: "studio.color.harmonize-bg-char",
    actionLabelKo: "배경·캐릭터 톤 맞추기",
    whyItHelpsKo: "배경 채도와 명도를 한 단계 눌러 주인공 시선이 자연스럽게 모이게 합니다.",
    category: "coloring",
    symptomPhrasesKo: ["배경이랑 캐릭터가 따로 놀아요", "인물이 배경에 묻혀 보여요", "전체 색감이 들떠 보여요"],
    aliases: ["harmonize", "color balance", "atmosphere", "lighting blend", "tone match"],
    shortcutHint: "⌘⇧H",
  },
  {
    commandId: "studio.triage.deadline-crunch",
    actionLabelKo: "마감 1시간 집중 정리",
    whyItHelpsKo: "핵심 컷과 대사 가독성을 우선 살리고 전환 컷에 빠른 마감 단축법을 배정합니다.",
    category: "deadline",
    symptomPhrasesKo: ["마감 1시간 남았어요", "시간이 부족해서 원고를 끝내기 힘들어요", "중요한 컷부터 빨리 끝내고 싶어요"],
    aliases: ["deadline", "triage", "crunch", "schedule", "rush"],
    shortcutHint: "⌘⇧D",
  },
  {
    commandId: "studio.tone.screentone-quick",
    actionLabelKo: "스크린톤 빠르게 얹기",
    whyItHelpsKo: "복잡한 음영 대신 깔끔한 망점·그라데이션 톤으로 컷 분위기를 즉시 살립니다.",
    category: "coloring",
    symptomPhrasesKo: ["배경이 밋밋하고 허전해요", "명암 칠할 시간이 없어요", "만화 느낌 나는 음영을 넣고 싶어요"],
    aliases: ["tone", "screentone", "halftone", "dot pattern", "speed tone"],
    shortcutHint: "⌘⇧T",
  },
  {
    commandId: "studio.layer.gap-close-fill",
    actionLabelKo: "선 틈새 닫고 채우기",
    whyItHelpsKo: "선화 끝이 살짝 열려 있어도 바깥으로 번지지 않게 안전하게 채워 줍니다.",
    category: "coloring",
    symptomPhrasesKo: ["채색이 선 밖으로 자꾸 새요", "페인트 통을 누르면 화면 전체가 칠해져요", "선 끝 틈새 막기가 번거로워요"],
    aliases: ["gap close", "close gap", "anti bleed", "leak fix"],
    shortcutHint: "⌥G",
  },
  {
    commandId: "studio.view.oled-contrast-check",
    actionLabelKo: "독자 화면 명암 미리보기",
    whyItHelpsKo: "어두운 밤 OLED·한낮 야외·보급형 LCD에서 컷과 대사가 잘 보이는지 점검합니다.",
    category: "quality",
    symptomPhrasesKo: ["어두운 폰에서 그림이 안 보여요", "밤 장면이 너무 까맣게 뭉개져요", "밖에서 보면 대사가 흐려요"],
    aliases: ["oled", "contrast", "dark mode check", "reader preview", "sunlight"],
    shortcutHint: "⌘⇧V",
  },
  {
    commandId: "studio.panel.rhythm-scroll-meter",
    actionLabelKo: "모바일 스크롤 속도 점검",
    whyItHelpsKo: "컷 간격과 대사 밀도를 계산해 독자가 지루하거나 숨 가쁘지 않게 조율합니다.",
    category: "layout",
    symptomPhrasesKo: ["전개가 너무 빠르거나 늘어져요", "컷 사이 여백이 적절한지 모르겠어요", "모바일에서 읽는 리듬을 보고 싶어요"],
    aliases: ["scroll", "pacing", "rhythm", "speedometer", "vertical flow"],
    shortcutHint: "⌘⇧R",
  },
  {
    commandId: "studio.keymap.muscle-memory-mirror",
    actionLabelKo: "익숙한 앱 단축키 맞추기",
    whyItHelpsKo: "클립 스튜디오·포토샵·프로크리에이트 손버릇 그대로 충돌 없이 단축키를 옮깁니다.",
    category: "workflow",
    symptomPhrasesKo: ["단축키가 손에 안 익어서 헷갈려요", "클립 스튜디오 단축키 그대로 쓰고 싶어요", "포토샵 제스처랑 달라서 자꾸 실수해요"],
    aliases: ["keymap", "shortcut", "clip studio", "photoshop", "procreate", "mirror"],
    shortcutHint: "⌘,",
  },
  {
    commandId: "studio.macro.workflow-library",
    actionLabelKo: "반복 작업 원클릭 묶기",
    whyItHelpsKo: "자주 되풀이하는 단계 순서를 확인하고 승인한 것만 버튼 하나로 실행합니다.",
    category: "workflow",
    symptomPhrasesKo: ["똑같은 레이어 작업을 매 컷마다 반복해요", "귀찮은 반복 동작을 한 번에 끝내고 싶어요", "나만의 자동 단축 버튼을 만들고 싶어요"],
    aliases: ["macro", "auto action", "batch", "repeat", "workflow"],
    shortcutHint: "⌘⇧M",
  },
  {
    commandId: "studio.novel.live-binder-sync",
    actionLabelKo: "웹소설 원고 컷 연결",
    whyItHelpsKo: "소설 문단과 대사를 컷·말풍선 초안으로 자동 연결하고 수정된 줄을 바로 알립니다.",
    category: "lettering",
    symptomPhrasesKo: ["원작 소설 대사 옮겨 적기가 번거로워요", "수정된 소설 대사가 컷에 반영됐는지 헷갈려요", "콘티랑 글 원고를 같이 보고 싶어요"],
    aliases: ["novel", "script", "binder", "sync", "storyboard"],
    shortcutHint: "⌘⌥N",
  },
  {
    commandId: "studio.prop.scene-harvester",
    actionLabelKo: "반복 소품 자동 모으기",
    whyItHelpsKo: "여러 컷에 반복 등장하는 소품과 기준 색을 모아 작화 흔들림을 막아 줍니다.",
    category: "quality",
    symptomPhrasesKo: ["같은 소품 색깔이 컷마다 달라져요", "자주 나오는 물건을 매번 다시 그려요", "등장 소품 목록을 정리하고 싶어요"],
    aliases: ["prop", "harvester", "asset library", "consistency", "item"],
    shortcutHint: "⌘⇧P",
  },
  {
    commandId: "studio.ergonomics.break-guide",
    actionLabelKo: "작업·휴식 리듬 확인",
    whyItHelpsKo: "연속 작업 시간과 줌 반복 횟수를 참고해 가벼운 스트레칭과 단축 줌을 권합니다.",
    category: "workflow",
    symptomPhrasesKo: ["오래 그려서 피곤해요", "확대 축소를 너무 자주 해서 피곤해요", "쉬는 타이밍을 알려 줬으면 좋겠어요"],
    aliases: ["break", "stretch", "ergonomics", "rest", "zoom preset"],
    shortcutHint: "⌘⇧B",
  },
  {
    commandId: "studio.export.rights-bom-preflight",
    actionLabelKo: "출고 전 라이선스·권리 점검",
    whyItHelpsKo: "사용한 폰트·브러시·소재의 권리 표기가 모두 확인됐는지 내보내기 전에 검증합니다.",
    category: "quality",
    symptomPhrasesKo: ["상업 연재해도 되는 폰트인지 걱정돼요", "내보내기 전에 저작권 문제 없는지 보고 싶어요", "사용한 소재 출처를 한 번에 정리하고 싶어요"],
    aliases: ["rights", "bom", "license", "export check", "preflight"],
    shortcutHint: "⌘⇧E",
  },
  {
    commandId: "studio.layer.clip-shadow-multiply",
    actionLabelKo: "그림자 클리핑 레이어 추가",
    whyItHelpsKo: "밑색 밖으로 삐져나가지 않는 곱하기 음영 레이어를 즉시 위에 얹어 줍니다.",
    category: "coloring",
    symptomPhrasesKo: ["그림자 칠할 때 선 밖으로 자꾸 나가요", "음영 레이어 만드는 단계가 번거로워요", "명암을 깔끔하게 얹고 싶어요"],
    aliases: ["clipping", "multiply", "shadow layer", "shading"],
    shortcutHint: "⌘⌥G",
  },
  {
    commandId: "studio.line.vector-thickness-taper",
    actionLabelKo: "선 굵기 강약 다듬기",
    whyItHelpsKo: "그려 둔 벡터 선화의 굵기 강약을 살려 입체감 있고 힘 있는 펜선을 만듭니다.",
    category: "drawing",
    symptomPhrasesKo: ["선이 너무 단조롭고 납작해 보여요", "강약 조절이 어렵고 일정하게만 그려져요", "선화 굵기를 나중에 고치고 싶어요"],
    aliases: ["taper", "line weight", "vector width", "inking"],
    shortcutHint: "W",
  },
];

function isControlCharCode(code: number): boolean {
  return (code >= 0x00 && code <= 0x1f) || (code >= 0x7f && code <= 0x9f);
}

function isZeroWidthOrBidiCode(code: number): boolean {
  return (
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    code === 0x2060 ||
    code === 0xfeff
  );
}

function isUnicodeSpaceCode(code: number): boolean {
  return (
    code === 0x20 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0d ||
    code === 0x00a0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000
  );
}

function isChosungSeparator(ch: string): boolean {
  return ch === " " || ch === "·" || ch === "-" || ch === "_";
}

/**
 * 제어 문자·단독 서로게이트·제로폭/양방향 제어 문자를 선형 스캔으로 제거하고
 * NFC 정규화(호환 자모 ㄱ 유지) + UTF-16 코드 유닛 길이 상한을 강제한다(ReDoS 안전).
 */
export function sanitizeBoundedText(raw: unknown, maxLength: number = MAX_SEARCH_QUERY_LENGTH): {
  readonly text: string;
  readonly originalLength: number;
  readonly wasTruncated: boolean;
} {
  if (typeof raw !== "string") {
    return { text: "", originalLength: 0, wasTruncated: false };
  }
  const safeMax = Number.isFinite(maxLength) && maxLength > 0 ? Math.floor(maxLength) : MAX_SEARCH_QUERY_LENGTH;
  const originalLength = raw.length;
  let preSliceEnd = Math.min(originalLength, safeMax * 4);
  if (preSliceEnd > 0 && preSliceEnd < originalLength) {
    const lastCode = raw.charCodeAt(preSliceEnd - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) preSliceEnd -= 1;
  }
  const slicedHitCap = preSliceEnd < originalLength;
  const normalizedSlice = raw.slice(0, preSliceEnd).normalize("NFC");
  const chars: string[] = [];
  let codeUnits = 0;
  let prevSpace = true;
  let i = 0;

  for (; i < normalizedSlice.length; i += 1) {
    const code = normalizedSlice.charCodeAt(i);
    if (isZeroWidthOrBidiCode(code)) continue;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < normalizedSlice.length ? normalizedSlice.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        if (codeUnits + 2 > safeMax) break;
        chars.push(normalizedSlice.slice(i, i + 2));
        codeUnits += 2;
        prevSpace = false;
        i += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    if (isControlCharCode(code) || isUnicodeSpaceCode(code)) {
      if (!prevSpace) {
        if (codeUnits + 1 > safeMax) break;
        chars.push(" ");
        codeUnits += 1;
        prevSpace = true;
      }
      continue;
    }
    if (codeUnits + 1 > safeMax) break;
    chars.push(normalizedSlice[i]);
    codeUnits += 1;
    prevSpace = false;
  }

  let text = chars.join("");
  if (text.endsWith(" ")) text = text.slice(0, -1);
  const wasTruncated = slicedHitCap || i < normalizedSlice.length;
  return { text, originalLength, wasTruncated };
}

/** 한글 완성형 음절(0xAC00..0xD7A3)을 19개 초성으로 분해한다. */
export function extractHangulChosung(input: string): string {
  const out: string[] = [];
  let prevSpace = true;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= HANGUL_SYLLABLE_START && code <= HANGUL_SYLLABLE_END) {
      const chosung = HANGUL_CHOSUNG_LIST[Math.floor((code - HANGUL_SYLLABLE_START) / HANGUL_SYLLABLES_PER_CHOSUNG)];
      if (chosung !== undefined) {
        out.push(chosung);
        prevSpace = false;
      }
      continue;
    }
    const ch = input[i];
    if (CHOSUNG_SET.has(ch)) {
      out.push(ch);
      prevSpace = false;
    } else if (isChosungSeparator(ch) && !prevSpace) {
      out.push(" ");
      prevSpace = true;
    }
  }
  const joined = out.join("");
  return joined.endsWith(" ") ? joined.slice(0, -1) : joined;
}

export function isChosungOnlyQuery(input: string): boolean {
  let hasChosung = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (isChosungSeparator(ch)) continue;
    if (!CHOSUNG_SET.has(ch)) return false;
    hasChosung = true;
  }
  return hasChosung;
}

function hasAnyStandaloneChosung(input: string): boolean {
  for (let i = 0; i < input.length; i += 1) {
    if (CHOSUNG_SET.has(input[i])) return true;
  }
  return false;
}

function stripSpacesLower(input: string): string {
  let out = "";
  const lower = input.toLowerCase();
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower[i];
    if (ch !== " " && ch !== "·" && ch !== "-" && ch !== "_" && ch !== "." && ch !== "," && ch !== "?" && ch !== "!") {
      out += ch;
    }
  }
  return out;
}

function stripKoreanPoliteEndings(compact: string): string {
  let stem = compact;
  for (const ending of KOREAN_POLITE_ENDINGS) {
    if (stem.endsWith(ending)) {
      stem = stem.slice(0, -ending.length);
      break;
    }
  }
  return stem;
}

export function normalizeSemanticQuery(raw: unknown): NormalizedSearchQuery {
  const { text, originalLength, wasTruncated } = sanitizeBoundedText(raw, MAX_SEARCH_QUERY_LENGTH);
  const normalized = text.toLowerCase();
  const chosungSpaced = extractHangulChosung(text);
  return {
    rawLength: originalLength,
    normalized,
    compact: stripSpacesLower(normalized),
    chosungSpaced,
    chosungCompact: stripSpacesLower(chosungSpaced),
    isChosungOnly: isChosungOnlyQuery(text),
    hasStandaloneChosung: hasAnyStandaloneChosung(text),
    wasTruncated,
  };
}

function isOrderedSubsequence(needle: string, haystack: string): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi += 1) {
    if (haystack[hi] === needle[ni]) ni += 1;
  }
  return ni === needle.length;
}

/** 혼합 자모/완성형 질의 매칭: 자모는 초성으로, 완성형 음절·영문은 정확 문자로 비교한다. */
function matchMixedHangulTarget(queryCompact: string, targetCompact: string): "exact" | "prefix" | "none" {
  if (queryCompact.length === 0 || queryCompact.length > targetCompact.length) return "none";
  for (let i = 0; i < queryCompact.length; i += 1) {
    const qCh = queryCompact[i];
    const tCh = targetCompact[i];
    if (CHOSUNG_SET.has(qCh)) {
      if (extractHangulChosung(tCh) !== qCh) return "none";
    } else if (qCh !== tCh) {
      return "none";
    }
  }
  return queryCompact.length === targetCompact.length ? "exact" : "prefix";
}

function tokenizeWords(input: string): readonly string[] {
  const cleaned: string[] = [];
  let token = "";
  const lower = input.toLowerCase();
  for (let i = 0; i < lower.length; i += 1) {
    const code = lower.charCodeAt(i);
    const isValid =
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x61 && code <= 0x7a) ||
      (code >= HANGUL_SYLLABLE_START && code <= HANGUL_SYLLABLE_END) ||
      CHOSUNG_SET.has(lower[i]);
    if (isValid) {
      token += lower[i];
    } else if (token.length > 0) {
      const stemmed = stripKoreanPoliteEndings(token);
      if (stemmed.length >= 2 && !KOREAN_STOPWORDS.has(stemmed)) cleaned.push(stemmed);
      token = "";
    }
  }
  if (token.length > 0) {
    const stemmed = stripKoreanPoliteEndings(token);
    if (stemmed.length >= 2 && !KOREAN_STOPWORDS.has(stemmed)) cleaned.push(stemmed);
  }
  return cleaned;
}

function buildBigrams(compact: string): ReadonlySet<string> {
  const grams = new Set<string>();
  if (compact.length < 2) return grams;
  for (let i = 0; i < compact.length - 1; i += 1) {
    grams.add(compact.slice(i, i + 2));
  }
  return grams;
}

function countBigramOverlap(a: ReadonlySet<string>, b: ReadonlySet<string>): { readonly hits: number; readonly ratio: number } {
  if (a.size === 0 || b.size === 0) return { hits: 0, ratio: 0 };
  let hits = 0;
  for (const gram of a) {
    if (b.has(gram)) hits += 1;
  }
  return { hits, ratio: hits / Math.max(1, Math.min(a.size, b.size)) };
}

function scoreCommandEntry(
  entry: StudioSemanticCommandEntry,
  query: NormalizedSearchQuery,
  queryStemCompact: string,
  queryTokens: readonly string[],
  queryBigrams: ReadonlySet<string>,
): StudioSemanticSearchMatch | null {
  const labelLower = entry.actionLabelKo.toLowerCase();
  const labelCompact = stripSpacesLower(labelLower);
  const labelChosungSpaced = extractHangulChosung(entry.actionLabelKo);
  const labelChosungCompact = stripSpacesLower(labelChosungSpaced);

  let bestScore = 0;
  let matchKind: StudioSemanticMatchKind = "partial";
  let matchedHintKo = entry.whyItHelpsKo;

  const promote = (score: number, kind: StudioSemanticMatchKind, hint: string): void => {
    if (score > bestScore) {
      bestScore = score;
      matchKind = kind;
      matchedHintKo = hint;
    }
  };

  if (query.compact.length > 0) {
    if (labelCompact === query.compact) {
      promote(100, "exact-label", `정확한 기능 이름 일치 · ${entry.actionLabelKo}`);
    } else if (labelCompact.startsWith(query.compact) || (query.compact.length >= 2 && labelLower.includes(query.normalized))) {
      promote(88, "exact-label", `기능 이름 일치 · ${entry.actionLabelKo}`);
    }
  }

  // P1-7: 순수 초성 매칭은 isChosungOnly일 때만 수행, 혼합 자모는 문자 단위 정확/초성 비교 수행
  if (query.isChosungOnly && query.chosungCompact.length > 0) {
    if (labelChosungSpaced === query.chosungSpaced || labelChosungCompact === query.chosungCompact) {
      promote(96, "chosung", `초성 일치 (${labelChosungSpaced}) → ${entry.actionLabelKo}`);
    } else if (labelChosungCompact.startsWith(query.chosungCompact) || labelChosungSpaced.startsWith(query.chosungSpaced)) {
      promote(86, "chosung", `초성 앞부분 일치 (${labelChosungSpaced})`);
    } else if (isOrderedSubsequence(query.chosungCompact, labelChosungCompact)) {
      const ratio = query.chosungCompact.length / Math.max(1, labelChosungCompact.length);
      promote(Math.round(62 + ratio * 20), "chosung", `초성 순서 일치 (${labelChosungSpaced})`);
    }

    for (const alias of entry.aliases) {
      const aliasChosungSpaced = extractHangulChosung(alias);
      const aliasChosungCompact = stripSpacesLower(aliasChosungSpaced);
      if (aliasChosungCompact.length === 0) continue;
      if (aliasChosungSpaced === query.chosungSpaced || aliasChosungCompact === query.chosungCompact) {
        promote(95, "chosung", `초성 별칭 일치 (${aliasChosungSpaced}) → ${entry.actionLabelKo}`);
      } else if (aliasChosungCompact.startsWith(query.chosungCompact)) {
        promote(84, "chosung", `초성 별칭 앞부분 일치 (${aliasChosungSpaced})`);
      }
    }
  } else if (query.hasStandaloneChosung && query.compact.length >= 2) {
    const labelMix = matchMixedHangulTarget(query.compact, labelCompact);
    if (labelMix === "exact") promote(95, "chosung", `혼합 초성 일치 → ${entry.actionLabelKo}`);
    else if (labelMix === "prefix") promote(85, "chosung", `혼합 초성 앞부분 일치 → ${entry.actionLabelKo}`);
    for (const alias of entry.aliases) {
      const aliasMix = matchMixedHangulTarget(query.compact, stripSpacesLower(alias));
      if (aliasMix === "exact") promote(93, "chosung", `혼합 초성 별칭 일치 → ${entry.actionLabelKo}`);
      else if (aliasMix === "prefix") promote(82, "chosung", `혼합 초성 별칭 앞부분 일치 → ${entry.actionLabelKo}`);
    }
  }

  if (query.compact.length >= 2) {
    for (const alias of entry.aliases) {
      const aliasLower = alias.toLowerCase();
      const aliasCompact = stripSpacesLower(aliasLower);
      if (aliasCompact === query.compact) promote(94, "alias", `도구 별칭 일치 (${alias})`);
      else if (aliasCompact.startsWith(query.compact) || aliasLower.includes(query.normalized)) promote(82, "alias", `도구 별칭 연결 (${alias})`);
      else if (query.normalized.includes(aliasLower) && aliasLower.length >= 3) promote(78, "alias", `별칭 키워드 포함 (${alias})`);
    }
  }

  // P2-1: 어미 제거 후 유효 길이 >= 3 및 2개 이상 바이그램 일치 조건 강제
  if (!query.isChosungOnly && queryStemCompact.length >= 3) {
    for (const phrase of entry.symptomPhrasesKo) {
      const phraseCompact = stripSpacesLower(phrase);
      const phraseStem = stripKoreanPoliteEndings(phraseCompact);
      if (phraseCompact === query.compact || phraseStem === queryStemCompact) {
        promote(98, "symptom", `증상 일치: "${phrase}"`);
        continue;
      }
      if (phraseStem.includes(queryStemCompact) || (phraseStem.length >= 3 && queryStemCompact.includes(phraseStem))) {
        promote(90, "symptom", `증상 연결: "${phrase}"`);
        continue;
      }
      const phraseTokens = tokenizeWords(phrase);
      let tokenHits = 0;
      for (const qt of queryTokens) {
        if (qt.length < 2) continue;
        const qtPrefix = qt.slice(0, 2);
        if (phraseTokens.some((pt) => pt.includes(qt) || qt.includes(pt) || (pt.length >= 2 && pt.startsWith(qtPrefix)))) {
          tokenHits += 1;
        }
      }
      const overlap = countBigramOverlap(queryBigrams, buildBigrams(phraseStem));
      const tokenRatio = queryTokens.length > 0 ? tokenHits / queryTokens.length : 0;
      if (overlap.hits >= 2 || tokenHits >= 2) {
        const blended = overlap.ratio * 55 + tokenRatio * 42;
        if (blended >= 32) {
          promote(Math.min(92, Math.round(blended)), "symptom", `비슷한 고민 해결: "${phrase}"`);
        }
      }
    }

    const whyStem = stripKoreanPoliteEndings(stripSpacesLower(entry.whyItHelpsKo));
    const whyOverlap = countBigramOverlap(queryBigrams, buildBigrams(whyStem));
    if (whyOverlap.hits >= 2 && whyOverlap.ratio >= 0.45) {
      promote(Math.round(30 + whyOverlap.ratio * 35), "partial", "기능 설명과 연관됨");
    }
  }

  if (bestScore < 30) return null;
  return {
    commandId: entry.commandId,
    actionLabelKo: entry.actionLabelKo,
    whyItHelpsKo: entry.whyItHelpsKo,
    category: entry.category,
    shortcutHint: entry.shortcutHint,
    score: bestScore,
    matchKind,
    matchedHintKo,
  };
}

/** ⌘K 시맨틱·초성·증상 커맨드 검색을 O(N) 선형 시간으로 실행한다. */
export function searchStudioCommands(
  rawQuery: unknown,
  options?: { readonly catalog?: readonly StudioSemanticCommandEntry[]; readonly limit?: number },
): StudioSemanticSearchResponse {
  const catalog = options?.catalog ?? DEFAULT_STUDIO_SEMANTIC_COMMANDS;
  const rawLimit = options?.limit ?? DEFAULT_SEARCH_RESULT_LIMIT;
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(MAX_SEARCH_RESULT_LIMIT, Math.floor(rawLimit)))
    : DEFAULT_SEARCH_RESULT_LIMIT;

  const query = normalizeSemanticQuery(rawQuery);
  if (query.compact.length === 0) {
    return {
      query,
      totalCatalogSize: catalog.length,
      results: catalog.slice(0, limit).map((entry, idx) => ({
        commandId: entry.commandId,
        actionLabelKo: entry.actionLabelKo,
        whyItHelpsKo: entry.whyItHelpsKo,
        category: entry.category,
        shortcutHint: entry.shortcutHint,
        score: Math.max(50, 80 - idx * 3),
        matchKind: "recommended",
        matchedHintKo: "바로 쓸 수 있는 추천 기능",
      })),
    };
  }

  const queryStemCompact = stripKoreanPoliteEndings(query.compact);
  const queryTokens = tokenizeWords(query.normalized);
  const queryBigrams = buildBigrams(queryStemCompact);
  const scored: StudioSemanticSearchMatch[] = [];
  for (const entry of catalog) {
    const match = scoreCommandEntry(entry, query, queryStemCompact, queryTokens, queryBigrams);
    if (match !== null) scored.push(match);
  }
  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.commandId.localeCompare(b.commandId)));
  return { query, results: scored.slice(0, limit), totalCatalogSize: catalog.length };
}
