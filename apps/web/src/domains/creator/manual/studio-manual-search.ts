import { MANUAL_ARTICLES, MANUAL_CATEGORIES, type ManualArticle, type ManualCategory } from "./studio-manual-data";

export const MANUAL_QUERY_LIMIT = 160;
export const MANUAL_BASE_PATH = "/studio/manual";
/** 한국어 설명문 기준 분당 읽는 글자 수(공백 포함 근사치). */
const READING_CHARACTERS_PER_MINUTE = 500;

export function manualArticleHref(id: string): string {
  return `${MANUAL_BASE_PATH}/${encodeURIComponent(id)}`;
}

export function findManualArticle(id: string | undefined): ManualArticle | undefined {
  return MANUAL_ARTICLES.find((article) => article.id === id);
}

export function findManualCategory(id: string | undefined): ManualCategory | undefined {
  return MANUAL_CATEGORIES.find((category) => category.id === id);
}

/** 목차와 이전·다음 문서가 같은 순서를 쓰도록 분류 순서대로 정렬한 문서 목록. */
export const MANUAL_ARTICLES_IN_ORDER: readonly ManualArticle[] = MANUAL_CATEGORIES.flatMap((category) =>
  MANUAL_ARTICLES.filter((article) => article.category === category.id),
);

export function manualArticlesInCategory(categoryId: string): readonly ManualArticle[] {
  return MANUAL_ARTICLES_IN_ORDER.filter((article) => article.category === categoryId);
}

export function adjacentManualArticles(id: string): { readonly previous?: ManualArticle; readonly next?: ManualArticle } {
  const index = MANUAL_ARTICLES_IN_ORDER.findIndex((article) => article.id === id);
  if (index < 0) return {};
  return { previous: MANUAL_ARTICLES_IN_ORDER[index - 1], next: MANUAL_ARTICLES_IN_ORDER[index + 1] };
}

export function normalizeManualSearch(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/\s+/gu, " ").trim();
}

function articleText(article: ManualArticle): string {
  return [
    article.title, article.summary,
    ...article.sections.flatMap((section) => [
      section.title, ...section.paragraphs, ...(section.steps ?? []), section.note ?? "",
    ]),
  ].join(" ");
}

/** 본문 분량으로 계산한 대략의 읽기 시간(분, 최소 1분). */
export function manualReadingMinutes(article: ManualArticle): number {
  return Math.max(1, Math.round(articleText(article).length / READING_CHARACTERS_PER_MINUTE));
}

const SEARCH_INDEX = MANUAL_ARTICLES.map((article) => ({
  article,
  title: normalizeManualSearch(article.title),
  keywords: normalizeManualSearch(article.keywords.join(" ")),
  text: normalizeManualSearch(`${articleText(article)} ${article.keywords.join(" ")}`),
}));

/**
 * 창작자가 붙여 쓰거나 일상 실무 용어로 입력해도 대응 문서를 놓치지 않도록 확장하는 결정론적 동의어 사전.
 * 원문 토큰이 직접 일치하는 경우에는 기존 점수를 그대로 유지하며, 직접 일치가 없을 때만 동의어로 보조 매칭한다.
 */
const MANUAL_TOKEN_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  알파잠금: ["투명 픽셀 잠금", "클리핑"],
  클리핑마스크: ["클리핑", "레이어"],
  참조레이어: ["참조 레이어", "채우기"],
  페인트통: ["버킷", "채우기"],
  블렌딩: ["혼색", "스머지"],
  선화추출: ["선화 추출", "공간 모델러"],
  데생인형: ["마네킹", "포즈", "vrm"],
  포즈인형: ["포즈", "vrm"],
  말풍선인식: ["말풍선 글자 인식", "ocr"],
  식자번역: ["번역", "ocr"],
  컷분할: ["분할", "슬라이서", "내보내기"],
  가독성: ["375px", "말풍선"],
  용량초과: ["2mb", "분할"],
  저작권검수: ["rights bom", "권리 원장"],
  강제종료: ["복구", "opfs"],
  단축키모음: ["단축키", "키맵"],
  컬러드롭: ["컬러 드롭", "틈새 닫기", "채우기"],
  올가미채우기: ["올가미 채우기", "채우기"],
  솔로모드: ["솔로 모드", "이 레이어만 보기"],
  빈레이어: ["빈 레이어 일괄 삭제", "레이어"],
  휴지통: ["휴지통 복구", "복구"],
  화풍dna: ["화풍 dna", "색 맞추기"],
  색통일: ["색 통일", "거의 같은 색"],
  말투점검: ["말투 점검", "존댓말", "반말"],
  무료크레딧: ["무료 크레딧", "₩0", "추가 과금"],
  두상페인트: ["두상 텍스처 페인트", "얼굴 가이드"],
  ik핀: ["ik pin", "관절 핀 고정"],
  더빙: ["15초 더빙", "미리듣기", "모션 웹툰"],
  카드뉴스: ["카드뉴스", "홍보", "5단계"],
  물리브러시: ["12대 물리 브러시", "kubelka-munk", "임파스토"],
};

/** 문제형 문장("내보내기가 안 돼요")에서도 기능 낱말만 남긴다. 도움말 검색과 같은 규칙. */
const MANUAL_STOPWORDS = new Set([
  "안", "못", "왜", "좀", "어떻게", "어디", "방법", "돼요", "되요", "돼", "되", "안돼요", "안되요",
  "해요", "했어요", "싶어요", "보여요", "안보여요", "없어요", "있어요", "나요", "나와요", "문제", "오류", "에러",
  "the", "is", "are", "how", "why", "what", "where", "can", "not", "doesn't", "won't", "isn't",
  "work", "working", "failed", "fail", "problem", "issue", "error", "help", "please",
]);
const MANUAL_PARTICLES = [
  "에서는", "에서", "으로는", "으로", "에게", "까지", "부터", "처럼", "이랑", "하고",
  "이", "가", "은", "는", "을", "를", "에", "로", "도", "만", "의", "와", "과", "랑",
] as const;

function manualSearchTokens(query: string): readonly string[] {
  const tokens: string[] = [];
  for (const raw of normalizeManualSearch(query.slice(0, MANUAL_QUERY_LIMIT)).split(/[\s,.;:!?·/|()[\]{}"'“”‘’~…]+/u)) {
    if (!raw || MANUAL_STOPWORDS.has(raw)) continue;
    let token = raw;
    for (const particle of MANUAL_PARTICLES) {
      if (token.endsWith(particle) && token.length - particle.length >= 2) {
        token = token.slice(0, -particle.length);
        break;
      }
    }
    if (token.length < 2 || MANUAL_STOPWORDS.has(token) || tokens.includes(token)) continue;
    tokens.push(token);
  }
  return tokens;
}

function matchesSearchToken(text: string, token: string): boolean {
  if (text.includes(token)) return true;
  const synonyms = MANUAL_TOKEN_SYNONYMS[token];
  if (!synonyms) return false;
  return synonyms.some((synonym) => text.includes(synonym));
}

function scoreSearchToken(
  entry: { readonly title: string; readonly keywords: string; readonly text: string },
  token: string,
): number {
  if (entry.text.includes(token)) {
    return (entry.title.includes(token) ? 10 : 0) + (entry.keywords.includes(token) ? 5 : 0);
  }
  const synonyms = MANUAL_TOKEN_SYNONYMS[token];
  if (!synonyms) return 0;
  let best = 0;
  for (const synonym of synonyms) {
    if (!entry.text.includes(synonym)) continue;
    const candidate = (entry.title.includes(synonym) ? 6 : 0) + (entry.keywords.includes(synonym) ? 3 : 1);
    if (candidate > best) best = candidate;
  }
  return best;
}

/** Literal token matching only: user input is never compiled into a regular expression. */
export function searchManual(query: string, category = "all"): readonly ManualArticle[] {
  const tokens = manualSearchTokens(query);
  return SEARCH_INDEX
    .filter(({ article }) => category === "all" || article.category === category)
    .map((entry) => ({
      article: entry.article,
      matched: tokens.filter((token) => matchesSearchToken(entry.text, token)).length,
      score: tokens.reduce((sum, token) => sum + scoreSearchToken(entry, token), 0),
    }))
    .filter(({ matched }) => tokens.length === 0 || matched > 0)
    .sort((left, right) => right.matched - left.matched || right.score - left.score)
    .map(({ article }) => article);
}

export interface ManualTextSegment {
  readonly text: string;
  readonly match: boolean;
}

/**
 * 검색어와 일치하는 부분을 표시하기 위해 문장을 조각낸다. 정규식을 만들지 않고
 * 대소문자만 무시한 문자열 비교를 사용한다(NFKC 정규화로 길이가 바뀌는 입력은 강조하지 않는다).
 */
export function highlightManualText(text: string, query: string): readonly ManualTextSegment[] {
  const tokens = manualSearchTokens(query).filter((token) => token.length > 0);
  if (!tokens.length || !text) return [{ text, match: false }];
  const lower = text.toLocaleLowerCase("ko-KR");
  if (lower.length !== text.length) return [{ text, match: false }];
  const marks = new Array<boolean>(text.length).fill(false);
  for (const token of tokens) {
    let from = lower.indexOf(token);
    while (from >= 0) {
      marks.fill(true, from, from + token.length);
      from = lower.indexOf(token, from + token.length);
    }
  }
  const segments: ManualTextSegment[] = [];
  let start = 0;
  for (let index = 1; index <= text.length; index += 1) {
    if (index === text.length || marks[index] !== marks[start]) {
      segments.push({ text: text.slice(start, index), match: marks[start] === true });
      start = index;
    }
  }
  return segments;
}

/** 검색창 아래에 보여줄 추천 검색어. 모두 실제 문서에서 결과가 나오는 단어여야 한다. */
export const MANUAL_SUGGESTED_QUERIES: readonly string[] = ["브러시", "레이어", "말풍선", "3D", "WASM64", "Relief HQ", "색 맞추기", "₩0", "내보내기", "복구", "AI", "OST", "CLI", "MCP", "권리 원장"];
