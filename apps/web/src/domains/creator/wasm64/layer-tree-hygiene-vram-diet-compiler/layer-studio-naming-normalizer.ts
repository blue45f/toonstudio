/**
 * Wave 117 — 한국 웹툰 스튜디오 9단계 표준 레이어 역할 추론 및 명명 정규화 순수 유틸리티.
 *
 * - 무의미·복사본 오염 이름(레이어 1, Layer 1 copy (2), 복사본 복사본, Untitled-1 등) 탐지
 * - 01_GUIDE_ ~ 09_SFX_ 스튜디오 표준 코드명 접두사 판정 및 스템 정제
 */

import {
  STUDIO_ROLE_ORDER,
  type LayerNodeKind,
  type LayerTreeNodeInput,
  type StudioLayerRole,
} from "./layer-tree-hygiene-types";

const CANONICAL_PREFIX_PATTERN =
  /^0[1-9]_(GUIDE|BG3D|FLAT|SHADOW|LINE|LIGHT|EFFECT|BALLOON|SFX)_[A-Za-z0-9가-힣_-]+$/u;

const COPY_NOISE_TOKEN_PATTERN =
  /(?:^|[\s_-])(?:copy(?:\s+of)?|복사본|복사|사본)(?:$|[\s_(-]|[0-9])/iu;

/**
 * 무의미 레이어명 판정 — CodeQL js/redos 대응 선형 시간 토크나이저.
 *
 * 기존 거대 정규식(GENERIC_LAYER_NAME_PATTERN)은 중첩 수량자(`(?:...)*` 안에
 * `[\s_-]*`, `[0-9]*`, 선택 그룹이 겹침) 탓에 불일치 입력에서 지수 백트래킹이
 * 발생했다. 예: '댬ㅌ' + '…' 반복 입력.
 *
 * 아래 파서는 같은 언어(접두사 '새'/래스터 계열 + 핵심 단어 + 꼬리 토큰 반복,
 * 숫자만, 영문 1~2자+숫자, asdf+/qwer+/zzz+)를 한 번의 왼쪽→오른쪽 스캔으로
 * 판정한다. 각 문자는 최대 한 번씩만 검사하고 백트래킹이 없어 선형 시간이다.
 * 꼬리는 작은 결정적 상태 기계(phase)로 검사한다. phase는 현재 반복 안에서
 * 어디까지 왔는지(0: 시작, 1: of 뒤, 2: 보조 단어 뒤, 3: 첫 숫자 뒤,
 * 4: 복사 단어 뒤, 5: 끝 숫자/괄호 숫자 뒤)만 기억하며, 순서가 앞선 토큰이
 * 오면 새 반복으로 간주해 phase를 해당 토큰 위치로 되돌린다.
 */

// 꼬리에서 허용되는 보조 단어(긴 것부터 시도한다).
const GENERIC_TAIL_SECONDARY_WORDS: readonly string[] = [
  "layer",
  "group",
  "레이어",
  "폴더",
  "그룹",
];

// 꼬리에서 허용되는 복사 단어('복사본'을 '복사'보다 먼저 시도한다).
const GENERIC_TAIL_COPY_WORDS: readonly string[] = [
  "복사본",
  "copy",
  "복사",
  "사본",
];

// 핵심 앞부분의 수식 단어.
const GENERIC_PREFIX_WORDS: readonly string[] = [
  "래스터",
  "레스터",
  "벡터",
  "조정",
];

// 핵심 단어(긴 것부터 시도한다).
const GENERIC_CORE_WORDS: readonly string[] = [
  "untitled",
  "folder",
  "raster",
  "vector",
  "layer",
  "group",
  "복사본",
  "레이어",
  "테스트",
  "폴더",
  "그룹",
  "무제",
  "임시",
  "temp",
  "tmp",
  "test",
  "copy",
  "복사",
  "사본",
];

function isSeparatorChar(ch: string): boolean {
  return ch === "_" || ch === "-" || /\s/u.test(ch);
}

function isWhitespaceChar(ch: string): boolean {
  return /\s/u.test(ch);
}

function isDigitChar(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isAsciiLetterChar(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
}

function skipSeparators(text: string, pos: number): number {
  let i = pos;
  while (i < text.length && isSeparatorChar(text[i])) i += 1;
  return i;
}

/** `word`와 `pos` 위치의 텍스트가 ASCII 대소문자를 무시하고 일치하는지 검사한다. */
function matchWordAt(text: string, pos: number, word: string): boolean {
  if (pos + word.length > text.length) return false;
  for (let i = 0; i < word.length; i += 1) {
    const actual = text.charCodeAt(pos + i);
    const expected = word.charCodeAt(i);
    if (actual === expected) continue;
    if (actual >= 65 && actual <= 90 && actual + 32 === expected) continue;
    if (actual >= 97 && actual <= 122 && actual - 32 === expected) continue;
    return false;
  }
  return true;
}

/** `words` 중 `pos`에서 일치하는 단어의 길이를 반환한다. 없으면 0이다. */
function matchAnyWordAt(text: string, pos: number, words: readonly string[]): number {
  for (let i = 0; i < words.length; i += 1) {
    if (matchWordAt(text, pos, words[i])) return words[i].length;
  }
  return 0;
}

/** `( 12 )` 또는 `[ 12 ]` 형태의 괄호 숫자 길이를 반환한다. 아니면 0이다. */
function matchBracketedNumberAt(text: string, pos: number): number {
  const open = text[pos];
  const close = open === "(" ? ")" : open === "[" ? "]" : "";
  if (close === "") return 0;
  let i = pos + 1;
  while (i < text.length && isWhitespaceChar(text[i])) i += 1;
  const digitStart = i;
  while (i < text.length && isDigitChar(text[i])) i += 1;
  if (i === digitStart) return 0;
  while (i < text.length && isWhitespaceChar(text[i])) i += 1;
  if (i >= text.length || text[i] !== close) return 0;
  return i + 1 - pos;
}

/**
 * 핵심 단어 뒤의 꼬리를 검사한다. 구분자, `of`(뒤에 구분자 필수), 보조 단어,
 * 숫자, 복사 단어, 괄호/대괄호 숫자가 반복되는 형태만 허용한다.
 */
function isGenericNameTail(text: string, pos: number): boolean {
  // 현재 반복 안에서의 위치: 0 시작, 1 of 뒤, 2 보조 단어 뒤, 3 첫 숫자 뒤,
  // 4 복사 단어 뒤, 5 끝 숫자/괄호 숫자 뒤.
  let phase = 0;
  let i = pos;
  for (;;) {
    i = skipSeparators(text, i);
    if (i >= text.length) return true;
    const ch = text[i];
    if (ch === "(" || ch === "[") {
      const length = matchBracketedNumberAt(text, i);
      if (length === 0) return false;
      i += length;
      phase = 5;
      continue;
    }
    if (isDigitChar(ch)) {
      while (i < text.length && isDigitChar(text[i])) i += 1;
      if (phase === 3 || phase === 4) phase = 5;
      else phase = 3;
      continue;
    }
    if (
      matchWordAt(text, i, "of") &&
      i + 2 < text.length &&
      isSeparatorChar(text[i + 2])
    ) {
      i += 2;
      phase = 1;
      continue;
    }
    const secondaryLength = matchAnyWordAt(text, i, GENERIC_TAIL_SECONDARY_WORDS);
    if (secondaryLength > 0) {
      i += secondaryLength;
      phase = 2;
      continue;
    }
    const copyLength = matchAnyWordAt(text, i, GENERIC_TAIL_COPY_WORDS);
    if (copyLength > 0) {
      i += copyLength;
      phase = 4;
      continue;
    }
    return false;
  }
}

/** 핵심 단어(`new` + 구분자 + `layer` 포함)의 길이를 반환한다. 없으면 0이다. */
function matchGenericCoreAt(text: string, pos: number): number {
  if (matchWordAt(text, pos, "new")) {
    const i = skipSeparators(text, pos + 3);
    if (i > pos + 3 && matchWordAt(text, i, "layer")) return i + 5 - pos;
  }
  return matchAnyWordAt(text, pos, GENERIC_CORE_WORDS);
}

/** `asdf+`, `qwer+`, `zzz+` 형태(고정 접두사 + 같은 문자 1개 이상)인지 검사한다. */
function isFixedPrefixRepeatedCharName(
  text: string,
  prefix: string,
  repeatChar: string,
): boolean {
  if (!matchWordAt(text, 0, prefix)) return false;
  const upperRepeat = repeatChar.toUpperCase();
  let i = prefix.length;
  if (i >= text.length) return false;
  while (i < text.length && (text[i] === repeatChar || text[i] === upperRepeat)) {
    i += 1;
  }
  return i === text.length;
}

/**
 * 기존 GENERIC_LAYER_NAME_PATTERN과 같은 언어를 선형 시간에 판정한다.
 * 입력은 `isMeaninglessLayerName`에서 이미 trim된 문자열이다.
 */
function isGenericLayerName(trimmed: string): boolean {
  if (trimmed.length === 0) return false;

  let allDigits = true;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (!isDigitChar(trimmed[i])) {
      allDigits = false;
      break;
    }
  }
  if (allDigits) return true;

  // [a-z]{1,2}[0-9]*
  let i = 0;
  if (isAsciiLetterChar(trimmed[i])) {
    i += 1;
    if (i < trimmed.length && isAsciiLetterChar(trimmed[i])) i += 1;
    while (i < trimmed.length && isDigitChar(trimmed[i])) i += 1;
    if (i === trimmed.length) return true;
  }

  if (
    isFixedPrefixRepeatedCharName(trimmed, "asd", "f") ||
    isFixedPrefixRepeatedCharName(trimmed, "qwe", "r") ||
    isFixedPrefixRepeatedCharName(trimmed, "zz", "z")
  ) {
    return true;
  }

  // 핵심 이름: [새] [래스터/레스터/벡터/조정] 핵심 단어 꼬리*
  let pos = 0;
  if (trimmed[pos] === "새") {
    pos = skipSeparators(trimmed, pos + 1);
  }
  const prefixLength = matchAnyWordAt(trimmed, pos, GENERIC_PREFIX_WORDS);
  if (prefixLength > 0) {
    pos = skipSeparators(trimmed, pos + prefixLength);
  }
  const coreLength = matchGenericCoreAt(trimmed, pos);
  if (coreLength === 0) return false;
  return isGenericNameTail(trimmed, pos + coreLength);
}

const NOISE_STRIP_PATTERNS: readonly RegExp[] = [
  /\bcopy\s+of\b/giu,
  /\bcopy\b/giu,
  /복사본/gu,
  /복사/gu,
  /사본/gu,
  /\bnew\s+layer\b/giu,
  /\buntitled\b/giu,
  /새\s*레이어/gu,
  /레이어\s*폴더/gu,
  /래스터\s*레이어/gu,
  /레스터\s*레이어/gu,
  /벡터\s*레이어/gu,
  /\blayer\b/giu,
  /\bfolder\b/giu,
  /\bgroup\b/giu,
  /레이어/gu,
  /폴더/gu,
  /그룹/gu,
  /무제/gu,
  /\(\s*[0-9]+\s*\)/gu,
  /\[\s*[0-9]+\s*\]/gu,
];

interface RoleKeywordRule {
  readonly role: StudioLayerRole;
  readonly pattern: RegExp;
}

const ROLE_KEYWORD_RULES: readonly RoleKeywordRule[] = [
  { role: "sfx", pattern: /(?:sfx|효과음|의성어|의태어|사운드|식자효과)/iu },
  { role: "balloon", pattern: /(?:말풍선|대사|식자|나레이션|balloon|speech|dialogue|text)/iu },
  { role: "guide", pattern: /(?:가이드|콘티|러프|스케치|밑그림|구도|guide|rough|sketch|layout|grid)/iu },
  { role: "bg3d", pattern: /(?:bg3d|3d|skp|배경|background|건축|실내|거리|원경)/iu },
  { role: "line", pattern: /(?:선화|펜선|잉크|라인|외곽선|lineart|line|ink|outline|pen)/iu },
  { role: "light", pattern: /(?:광원|하이라이트|역광|림라이트|글로우|반사광|발광|light|highlight|rim|glow|bloom|flare|빛)/iu },
  { role: "shadow", pattern: /(?:명암|그림자|음영|어둠|쉐도우|shadow|shade|occlusion|\bao\b)/iu },
  { role: "effect", pattern: /(?:이펙트|효과|집중선|스피드선|파티클|블러|스크린톤|보정|effect|vfx|\bfx\b|tone|particle|smoke|spark|blur)/iu },
  { role: "flat", pattern: /(?:밑색|채색|단색|피부|머리카락|헤어|의상|베이스|flat|base|color|fill|skin|hair|cloth|옷|눈)/iu },
];

export function isPixelBackedKind(kind: LayerNodeKind): boolean {
  return (
    kind === "raster" ||
    kind === "vector-line" ||
    kind === "text-balloon" ||
    kind === "bg3d-ref"
  );
}

/**
 * 무의미하거나 오염된 어시스턴트 레이어 이름인지 판별한다.
 * 예: "레이어 1", "Layer 1 copy (2)", "복사본 복사본", "Untitled-1", 빈 문자열.
 */
export function isMeaninglessLayerName(rawName: string): boolean {
  const trimmed = rawName.trim();
  if (trimmed.length === 0) return true;
  if (COPY_NOISE_TOKEN_PATTERN.test(trimmed)) return true;
  if (isGenericLayerName(trimmed)) return true;
  const cleaned = trimmed
    .replace(/[\s_-]+/gu, "")
    .replace(/[()[\]0-9]+/gu, "");
  return cleaned.length === 0;
}

/**
 * 이미 한국 웹툰 스튜디오 표준 코드명(`01_GUIDE_...` ~ `09_SFX_...`)을 만족하는지 검사한다.
 */
export function isCanonicalStudioLayerName(rawName: string): boolean {
  const trimmed = rawName.trim();
  if (!CANONICAL_PREFIX_PATTERN.test(trimmed)) return false;
  return !COPY_NOISE_TOKEN_PATTERN.test(trimmed);
}

function inferRoleFromName(rawName: string): StudioLayerRole | null {
  for (let i = 0; i < ROLE_KEYWORD_RULES.length; i += 1) {
    if (ROLE_KEYWORD_RULES[i].pattern.test(rawName)) {
      return ROLE_KEYWORD_RULES[i].role;
    }
  }
  return null;
}

/**
 * 레이어 종류·블렌드 모드·이름·하위 자식 역할을 종합해 9단계 스튜디오 표준 역할을 판정한다.
 */
export function inferStudioLayerRole(
  node: LayerTreeNodeInput,
  childRoles: readonly StudioLayerRole[] = [],
): StudioLayerRole {
  if (node.roleHint) return node.roleHint;

  if (node.kind === "guide") return "guide";
  if (node.kind === "bg3d-ref") return "bg3d";
  if (node.kind === "vector-line") return "line";

  const nameRole = inferRoleFromName(node.rawName);

  if (node.kind === "text-balloon") {
    return nameRole === "sfx" ? "sfx" : "balloon";
  }
  if (node.kind === "adjustment") {
    if (nameRole === "light" || nameRole === "shadow") return nameRole;
    return "effect";
  }
  if (node.kind === "folder") {
    if (nameRole) return nameRole;
    if (childRoles.length > 0) {
      const counts = new Map<StudioLayerRole, number>();
      for (let i = 0; i < childRoles.length; i += 1) {
        const r = childRoles[i];
        counts.set(r, (counts.get(r) ?? 0) + 1);
      }
      let bestRole: StudioLayerRole = "flat";
      let bestCount = -1;
      for (let i = 0; i < STUDIO_ROLE_ORDER.length; i += 1) {
        const candidate = STUDIO_ROLE_ORDER[i];
        const count = counts.get(candidate) ?? 0;
        if (count > bestCount) {
          bestCount = count;
          bestRole = candidate;
        }
      }
      return bestRole;
    }
    return "flat";
  }

  if (nameRole) return nameRole;
  if (node.blendMode === "multiply") return "shadow";
  if (node.blendMode === "screen" || node.blendMode === "add-glow") return "light";
  if (node.blendMode === "overlay") return "effect";
  return "flat";
}

export function extractCleanLayerStem(rawName: string): string {
  let working = rawName.trim();
  working = working.replace(
    /^0[1-9]_(?:GUIDE|BG3D|FLAT|SHADOW|LINE|LIGHT|EFFECT|BALLOON|SFX)_/u,
    "",
  );
  for (let i = 0; i < NOISE_STRIP_PATTERNS.length; i += 1) {
    working = working.replace(NOISE_STRIP_PATTERNS[i], " ");
  }
  working = working
    .replace(/[^A-Za-z0-9가-힣\s_-]+/gu, " ")
    .replace(/[\s-]+/gu, "_")
    .replace(/_+/gu, "_")
    .replace(/^_+|_+$/gu, "");

  if (/^[0-9_]+$/u.test(working)) {
    return "";
  }
  const upperAscii = working.replace(/[a-z]+/gu, (match) => match.toUpperCase());
  return upperAscii.slice(0, 24).replace(/_+$/gu, "");
}
