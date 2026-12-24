/** 두 벌 조사를 앞말의 소리에 맞춘다. 이모지·한자·불명확한 영문은 그대로 둔다. 첫 화면용이라 es-hangul 없이 처리한다. */

/** 두 벌 표기 → [받침 있는 말 뒤, 받침 없는 말 뒤]. */
const JOSA_PAIRS: Readonly<Record<string, readonly [string, string]>> = {
  "은(는)": ["은", "는"], "는(은)": ["은", "는"],
  "이(가)": ["이", "가"], "가(이)": ["이", "가"],
  "을(를)": ["을", "를"], "를(을)": ["을", "를"],
  "과(와)": ["과", "와"], "와(과)": ["과", "와"],
  "(으)로": ["으로", "로"], "으로(로)": ["으로", "로"], "로(으로)": ["으로", "로"],
};
/** «작가(이)라면»의 «가(이)»는 이름 끝 글자와 어미라서 뒤에 한글이 이어지면 조사로 보지 않는다. */
const JOSA_MARK = /은\(는\)|는\(은\)|이\(가\)|가\(이\)(?![가-힣])|을\(를\)|를\(을\)|과\(와\)|와\(과\)|\(으\)로|으로\(로\)|로\(으로\)/gu;

/** 소리 내어 읽지 않는 글자. 소괄호는 안의 말까지 묶음째 따로 건너뛴다. */
const SILENT = /[\s"'”’»」』`\]〉》】.,!?…~]/u;

const DIGIT_NAMES = "영일이삼사오육칠팔구";
/** 글자 이름의 끝소리를 A부터 차례로 적었다(에이, 비, 씨 … 제트). */
const LETTER_NAME_ENDS = "이비씨디이프지치이이이엘엠엔오피큐알스티유이유스이트";

/** 모음이 있어도 낱말로 읽지 않고 글자 이름으로 읽는 약어. 제품 문구와 이름표에 나오는 것만 적는다. */
const SPELLED_OUT = new Set([
  "GIF", "JPEG", "APNG", "URL", "API", "USB", "AI", "ID", "IP", "AR", "OCR", "ABR", "EXR",
  "ASE", "ACT", "ICC", "IK", "HUD", "LOD", "OST", "VOD", "OK",
]);

const NO_FINAL = 0;
const FINAL_RIEUL = 8;

function finalConsonant(syllable: string): number {
  return (syllable.charCodeAt(0) - 0xac00) % 28;
}

/** 닫는 소괄호와 짝이 되는 여는 자리. 짝이 없으면 -1. */
function openingParenthesis(text: string, closing: number): number {
  let depth = 0;
  for (let index = closing; index >= 0; index -= 1) {
    if (text[index] === ")") depth += 1;
    else if (text[index] === "(") depth -= 1;
    if (depth === 0) return index;
  }
  return -1;
}

/** 소리 내어 읽는 마지막 글자까지만 남긴다. */
function spokenPart(text: string): string {
  let end = text.length;
  while (end > 0) {
    if (text[end - 1] === ")") end = openingParenthesis(text, end - 1);
    else if (SILENT.test(text[end - 1])) end -= 1;
    else break;
  }
  return text.slice(0, Math.max(0, end));
}

function latinFinalConsonant(spoken: string): number | null {
  let start = spoken.length;
  while (start > 0 && /[A-Za-z]/u.test(spoken[start - 1])) start -= 1;
  const word = spoken.slice(start);
  if (word === "px") return FINAL_RIEUL;
  // #1a2b3c 같은 색 값은 글자마다 이름으로 읽는다. a~f의 이름에는 받침이 없다.
  if (/#[\da-f]{3,8}$/iu.test(spoken)) return NO_FINAL;
  // 숫자 뒤의 길이 단위는 «엠»이 아니라 «미터»로 읽는다.
  if (/^[ckmn]?m$/u.test(word) && /\d\s?$/u.test(spoken.slice(0, start))) return NO_FINAL;
  const last = word.slice(-1).toUpperCase();
  // LINE·COLOR처럼 대문자로 적은 이름도 낱말이다. 모음이 없어야(PNG) 글자로 읽는 약어로 본다.
  const isSpelled = word === word.toUpperCase() && (word.length === 1 || !/[AEIOU]/u.test(word) || SPELLED_OUT.has(word));
  if (isSpelled || "LMN".includes(last)) return finalConsonant(LETTER_NAME_ENDS[last.charCodeAt(0) - 65]);
  // Scene과 Rose, Jack과 Mark처럼 끝 글자가 같아도 받침이 갈린다.
  return "BCDEGKPT".includes(last) ? null : NO_FINAL;
}

/** 줄 첫머리나 문장이 끝난 뒤에 홀로 선 조사 표기에는 붙을 앞말이 없다. */
function standsAlone(before: string): boolean {
  const word = before.trimEnd();
  const gap = before.slice(word.length);
  return /[\r\n]/u.test(gap) || (gap !== "" && /[.!?…]$/u.test(word));
}

/** 앞말을 소리 내어 읽었을 때의 마지막 받침. 읽는 소리를 모르면 null. */
function lastFinalConsonant(before: string): number | null {
  const spoken = spokenPart(before);
  const last = spoken.slice(-1);
  if (/[가-힣]/u.test(last)) return finalConsonant(last);
  if (/\d/u.test(last)) return finalConsonant(DIGIT_NAMES[Number(last)]);
  if (/[A-Za-z]/u.test(last)) return latinFinalConsonant(spoken);
  // 퍼센트, 도, 배.
  return /[%°×]/u.test(last) ? NO_FINAL : null;
}

/** 두 벌 조사를 차례로 고른다. 읽는 소리를 모르면 `choice`가 null이고 표기를 그대로 둔다. */
function replaceJosaMarks(
  text: string,
  precedingText: string,
  onMark?: (head: string, mark: string, choice: string | null) => void,
): string {
  let resolved = "";
  let cursor = 0;
  for (const match of text.matchAll(JOSA_MARK)) {
    const head = resolved + text.slice(cursor, match.index);
    // 맥에서 온 파일 이름은 한글이 자모로 풀려 있다.
    const final = standsAlone(head) ? null : lastFinalConsonant((precedingText + head).normalize("NFC"));
    const [withFinal, withoutFinal] = JOSA_PAIRS[match[0]];
    const short = final === NO_FINAL || (final === FINAL_RIEUL && withFinal === "으로");
    const choice = final === null ? null : short ? withoutFinal : withFinal;
    onMark?.(head, match[0], choice);
    if (choice === null) continue;
    resolved = head.trimEnd() + choice;
    cursor = match.index + match[0].length;
  }
  return resolved + text.slice(cursor);
}

/** 글의 두 벌 조사를 하나로 바꾼다. 다른 태그의 앞말은 precedingText로 전달한다. */
export function resolveJosa(text: string, precedingText?: string): string;
export function resolveJosa(strings: TemplateStringsArray, ...values: unknown[]): string;
export function resolveJosa(text: string | TemplateStringsArray, ...values: unknown[]): string {
  if (typeof text === "string") return replaceJosaMarks(text, typeof values[0] === "string" ? values[0] : "");
  // Interpolated values are context, never editable copy.
  return text.reduce((result, part, index) => result + replaceJosaMarks(part, result)
    + (index < values.length ? String(values[index]) : ""), "");
}

/** Resolve authored copy, not inserted values. */
export function formatJosaTemplate(template: string, placeholderPattern: RegExp, lookup: (token: string) => string | number | undefined): string {
  let result = "", cursor = 0;
  for (const match of template.matchAll(placeholderPattern)) {
    result += replaceJosaMarks(template.slice(cursor, match.index), result) + String(lookup(match[1]!) ?? match[0]);
    cursor = match.index + match[0].length;
  }
  return result + replaceJosaMarks(template.slice(cursor), result);
}

/** 글에 있는 두 벌 조사와 바로 앞말. `choice`가 null이면 `resolveJosa`를 거쳐도 두 벌로 남는다. */
export interface JosaMark {
  readonly word: string;
  readonly mark: string;
  readonly choice: string | null;
}

/** 작가의 글을 내보내기 전에 두 벌 조사가 남았는지 살필 때 쓴다. */
export function findJosaMarks(text: string): JosaMark[] {
  const marks: JosaMark[] = [];
  replaceJosaMarks(text, "", (head, mark, choice) => {
    marks.push({ word: head.trimEnd().split(/\s/u).at(-1) ?? "", mark, choice });
  });
  return marks;
}
