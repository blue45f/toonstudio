/**
 * 한글 2음절·초성 검색용 전처리.
 *
 * SQLite FTS5의 `unicode61`·`trigram` 토크나이저는 공백 없는 2음절 한국어 질의("레벨")를 찾지 못하고
 * `LIKE '%..%'`는 전체 스캔이 된다. 그래서 카탈로그 색인은 다음 세 가지 2-단위 키를 쓴다.
 *
 * - `g:` 연속 두 글자(음절·라틴 공통)        예) "레벨" → `g:레벨`
 * - `p:` 음절 + 다음 음절의 초성(입력 중)    예) "레ㅂ" → `p:레ㅂ`
 * - `c:` 연속 두 한글의 초성                 예) "ㄹㅂ" → `c:ㄹㅂ`
 *
 * 질의는 "단위(unit)" 열로 바뀐다. 단위는 정확한 글자(exact)이거나 초성(choseong) 조건이다. 2단위 질의는
 * 키 하나와 정확히 동치라 검증 없이 게시 목록(postings)만으로 끝나고, 3단위 이상은 키 교집합 뒤 행을 읽어
 * 같은 단위 열로 다시 확인한다. IME 조합 중 마지막 음절의 받침이 다음 음절 초성으로 넘어갈 수 있으므로
 * ("던전" 입력 중 "던저"+"ㄴ") 받침 분리 대안도 함께 만든다.
 */

const HANGUL_SYLLABLE_FIRST = 0xac00;
const HANGUL_SYLLABLE_LAST = 0xd7a3;
const JUNGSEONG_COUNT = 21;
const JONGSEONG_COUNT = 28;
const SYLLABLES_PER_CHOSEONG = JUNGSEONG_COUNT * JONGSEONG_COUNT;

/** 호환용 자모 초성 19자(U+3131 영역). 질의 입력은 이 형태로 들어온다. */
export const COMPATIBILITY_CHOSEONG = Object.freeze([
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const);
const COMPATIBILITY_JUNGSEONG = Object.freeze([
  "ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ", "ㅙ",
  "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ",
] as const);
const COMPATIBILITY_JONGSEONG = Object.freeze([
  "", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ",
  "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const);
const CHOSEONG_SET: ReadonlySet<string> = new Set(COMPATIBILITY_CHOSEONG);
const CHOSEONG_INDEX = new Map<string, number>(COMPATIBILITY_CHOSEONG.map((value, index) => [value, index]));

export interface HangulSyllableParts {
  readonly choseong: string;
  readonly jungseong: string;
  readonly jongseong: string;
}

export type HangulSearchUnit =
  | { readonly kind: "exact"; readonly value: string }
  | { readonly kind: "choseong"; readonly value: string };

export interface HangulSearchAlternative {
  readonly units: readonly HangulSearchUnit[];
  /** 정렬·중복 제거된 색인 키. 교집합 대상이다. */
  readonly keys: readonly string[];
  /** 2단위 질의는 키 하나와 동치라 행 검증이 필요 없다. */
  readonly exact: boolean;
}

export interface HangulSearchPlan {
  readonly normalizedQuery: string;
  readonly alternatives: readonly HangulSearchAlternative[];
}

export const HANGUL_SEARCH_MAX_QUERY_UNITS = 12;

function isHangulSyllable(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code >= HANGUL_SYLLABLE_FIRST && code <= HANGUL_SYLLABLE_LAST;
}

export function isCompatibilityChoseong(char: string): boolean {
  return CHOSEONG_SET.has(char);
}

export function decomposeHangulSyllable(char: string): HangulSyllableParts | null {
  if (!isHangulSyllable(char)) return null;
  const offset = (char.codePointAt(0) ?? 0) - HANGUL_SYLLABLE_FIRST;
  return {
    choseong: COMPATIBILITY_CHOSEONG[Math.floor(offset / SYLLABLES_PER_CHOSEONG)] ?? "",
    jungseong: COMPATIBILITY_JUNGSEONG[Math.floor((offset % SYLLABLES_PER_CHOSEONG) / JONGSEONG_COUNT)] ?? "",
    jongseong: COMPATIBILITY_JONGSEONG[offset % JONGSEONG_COUNT] ?? "",
  };
}

/** 음절은 초성, 호환 초성은 그대로, 그 밖의 글자는 `null`(초성 비교 대상 아님). */
export function choseongOf(char: string): string | null {
  if (isCompatibilityChoseong(char)) return char;
  return decomposeHangulSyllable(char)?.choseong ?? null;
}

function composeWithoutJongseong(char: string): string | null {
  if (!isHangulSyllable(char)) return null;
  const offset = (char.codePointAt(0) ?? 0) - HANGUL_SYLLABLE_FIRST;
  return String.fromCodePoint(HANGUL_SYLLABLE_FIRST + offset - (offset % JONGSEONG_COUNT));
}

/** 검색 비교용 정규화: NFC, 소문자, 모든 공백 제거. */
export function normalizeHangulSearchText(value: string): string {
  return value.normalize("NFC").toLowerCase().replace(/\s+/gu, "");
}

function pairKey(left: HangulSearchUnit, right: HangulSearchUnit): string | null {
  if (left.kind === "exact" && right.kind === "exact") return `g:${left.value}${right.value}`;
  if (left.kind === "exact" && right.kind === "choseong") return `p:${left.value}${right.value}`;
  const leftCho = left.kind === "choseong" ? left.value : choseongOf(left.value);
  const rightCho = right.kind === "choseong" ? right.value : choseongOf(right.value);
  return leftCho && rightCho ? `c:${leftCho}${rightCho}` : null;
}

function buildAlternative(units: readonly HangulSearchUnit[]): HangulSearchAlternative | null {
  if (units.length < 2 || units.length > HANGUL_SEARCH_MAX_QUERY_UNITS) return null;
  const keys = new Set<string>();
  for (let index = 0; index + 1 < units.length; index += 1) {
    const key = pairKey(units[index]!, units[index + 1]!);
    if (key) keys.add(key);
  }
  if (keys.size === 0) return null;
  // 초성+음절(예: "ㄹ벨")은 c: 키로 떨어져 두 번째 음절 정보가 사라지므로
  // 키만으로 동치가 아니다. 행 검증을 거쳐야 오탐이 없다.
  const lossyPair = units.length === 2
    && units[0]!.kind === "choseong"
    && units[1]!.kind === "exact";
  return { units, keys: [...keys].sort(), exact: units.length === 2 && !lossyPair };
}

function unitsForQuery(chars: readonly string[]): HangulSearchUnit[] | null {
  const units: HangulSearchUnit[] = [];
  for (const char of chars) {
    if (isCompatibilityChoseong(char)) {
      units.push({ kind: "choseong", value: char });
      continue;
    }
    // 단독 모음·겹받침 자모는 조합 중간 상태라 색인 키로 표현할 수 없다.
    if (/[ㄱ-ㆎ]/u.test(char)) return null;
    units.push({ kind: "exact", value: char });
  }
  return units;
}

/**
 * 질의를 색인 대안 목록으로 바꾼다. 처리할 수 없는 질의(1글자, 조합 중 모음, 과도한 길이)는 `null`이며
 * 호출자는 기존 API 검색으로 돌아간다.
 */
export function planHangulSearch(query: string): HangulSearchPlan | null {
  const normalizedQuery = normalizeHangulSearchText(query);
  const chars = [...normalizedQuery];
  if (chars.length < 2 || chars.length > HANGUL_SEARCH_MAX_QUERY_UNITS) return null;
  const units = unitsForQuery(chars);
  if (!units) return null;
  const alternatives: HangulSearchAlternative[] = [];
  const primary = buildAlternative(units);
  if (!primary) return null;
  alternatives.push(primary);

  const last = units.at(-1);
  const parts = last?.kind === "exact" ? decomposeHangulSyllable(last.value) : null;
  const base = last?.kind === "exact" ? composeWithoutJongseong(last.value) : null;
  if (parts && base && CHOSEONG_INDEX.has(parts.jongseong)) {
    const split = buildAlternative([
      ...units.slice(0, -1),
      { kind: "exact", value: base },
      { kind: "choseong", value: parts.jongseong },
    ]);
    if (split) alternatives.push(split);
  }
  return { normalizedQuery, alternatives };
}

/** 색인 시점 키: 한 필드 문자열에서 만들 수 있는 모든 `g:`·`p:`·`c:` 키. */
export function collectHangulIndexKeys(fieldText: string, into: Set<string> = new Set()): Set<string> {
  const chars = [...normalizeHangulSearchText(fieldText)];
  for (let index = 0; index + 1 < chars.length; index += 1) {
    const left = chars[index]!;
    const right = chars[index + 1]!;
    into.add(`g:${left}${right}`);
    const rightCho = choseongOf(right);
    if (rightCho && isHangulSyllable(right)) into.add(`p:${left}${rightCho}`);
    const leftCho = choseongOf(left);
    if (leftCho && rightCho) into.add(`c:${leftCho}${rightCho}`);
  }
  return into;
}

function unitMatches(unit: HangulSearchUnit, char: string): boolean {
  if (unit.kind === "exact") return unit.value === char;
  return choseongOf(char) === unit.value;
}

/** 3단위 이상 대안의 최종 확인. 정규화된 필드 문자열 안에서 단위 열이 연속으로 맞는 창을 찾는다. */
export function matchesHangulAlternative(fieldText: string, alternative: HangulSearchAlternative): boolean {
  const chars = [...normalizeHangulSearchText(fieldText)];
  const { units } = alternative;
  for (let start = 0; start + units.length <= chars.length; start += 1) {
    if (units.every((unit, offset) => unitMatches(unit, chars[start + offset]!))) return true;
  }
  return false;
}
