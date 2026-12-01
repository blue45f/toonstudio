/**
 * @file chunked-sqlite-issues.ts
 * @description `CSFCHUNK` 문서 가져오기의 진단 목록: 적대적 입력이 목록을 부풀리지 못하게 전체 길이와 코드별 길이를 제한한다. 진단 문구에 싣는 파일 속
 * 문자열을 자르고 이스케이프하는 도우미도 둔다.
 */

import type { FormatIssue } from "./format-common";

/**
 * 화면에 그대로 내면 화면 제어로 해석되거나 줄·글자 방향을 바꾸거나 보이지 않는 채 글자 사이에 숨을 수 있는 문자: C0·DEL·C1 제어 문자, 줄·문단 구분자,
 * 양방향 제어 문자(U+061C, U+200E·200F, U+202A~202E, U+2066~2069), 보이지 않는 서식 문자(U+00AD, U+180E, U+200B~200D, U+2060~206F, U+FEFF),
 * 변형 선택자(U+180B~180D·180F, U+FE00~FE0F, U+E0100~E01EF), 태그 문자(U+E0000~E007F), 짝 없는 서로게이트.
 */
function isUnsafeTextCodePoint(codePoint: number): boolean {
  return (
    codePoint <= 0x1f ||
    (codePoint >= 0x7f && codePoint <= 0x9f) ||
    codePoint === 0xad ||
    codePoint === 0x61c ||
    (codePoint >= 0x180b && codePoint <= 0x180f) ||
    (codePoint >= 0x200b && codePoint <= 0x200f) ||
    codePoint === 0x2028 ||
    codePoint === 0x2029 ||
    (codePoint >= 0x202a && codePoint <= 0x202e) ||
    (codePoint >= 0x2060 && codePoint <= 0x206f) ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    codePoint === 0xfeff ||
    (codePoint >= 0xe0000 && codePoint <= 0xe007f) ||
    (codePoint >= 0xe0100 && codePoint <= 0xe01ef)
  );
}

/**
 * 파일에서 나온 한 줄짜리 문자열을 진단 문구나 터미널에 내도 안전하게 만든다. 위의 위험한 문자는 `\uXXXX`(소문자 16진 4자리, U+FFFF를 넘으면
 * `\u{…}`)로 바꾸고 나머지는 그대로 둔다. 결과에는 위험한 문자가 남지 않으므로 여러 번 적용해도 결과가 같다.
 */
export function escapeDiagnosticText(text: string): string {
  let result = "";
  for (const character of text) {
    const codePoint = character.codePointAt(0)!;
    if (!isUnsafeTextCodePoint(codePoint)) result += character;
    else if (codePoint <= 0xffff) result += `\\u${codePoint.toString(16).padStart(4, "0")}`;
    else result += `\\u{${codePoint.toString(16)}}`;
  }
  return result;
}

/** 앞쪽 `limit`개 코드 포인트만 남기고 넘으면 말줄임표를 붙인다. 앞쪽 `limit + 1`개(넘는지 알아보는 하나까지)만 훑으므로 비용이 `limit`에 비례한다. */
function truncateCodePoints(text: string, limit: number): string {
  let count = 0;
  let end = 0;
  for (const character of text) {
    if (count === limit) return `${text.slice(0, end)}…`;
    count += 1;
    end += character.length;
  }
  return text;
}

/**
 * 진단 메시지에 끼워 넣는 파일 속 문자열(판독기 오류 문구 등)은 `limit`개 코드 포인트로 자른 뒤 위험한 문자를 이스케이프한다(`escapeDiagnosticText`).
 * 자르기가 먼저라 문자열이 아무리 길어도 비용이 `limit`에 비례한다. 결과는 이스케이프 표기 때문에 `limit`개보다 길 수 있다(코드 포인트 하나가 최대 9자).
 */
export function clipDiagnosticText(text: string, limit = 80): string {
  return escapeDiagnosticText(truncateCodePoints(text, limit));
}

/**
 * 따옴표로 묶어 싣는 파일 속 문자열(진단 `path`의 레이어 이름 등): 자른 뒤 JSON 문자열로 쓰고(따옴표·역슬래시·C0 제어 문자·짝 없는 서로게이트는 JSON이
 * 이스케이프한다) 남은 위험한 문자를 이스케이프한다. 이름 속 역슬래시는 `\\`가 되므로 따옴표 안의 `\u…` 표기는 늘 이스케이프한 문자다.
 */
export function quoteDiagnosticText(text: string, limit = 80): string {
  return escapeDiagnosticText(JSON.stringify(truncateCodePoints(text, limit)));
}

/** 같은 코드의 진단을 목록에 싣는 최대 개수. 넘는 것은 세어 두었다가 코드마다 한 건으로 요약한다. */
export const CLIP_ISSUES_PER_CODE = 50;

/**
 * 진단 목록. 전체 길이(`max`)와 코드별 길이(`maxPerCode`)를 모두 제한한다: 레이어 수만 개가 같은 이유로 실패해도 서로 다른 진단이
 * 같은 코드의 반복에 밀려나지 않는다. 생략한 진단은 요약 항목으로 목록 끝에 붙는다. 요약 항목은 한도에 세지 않으며 그 수는 코드 종류 수로
 * 제한된다.
 */
export class ClipIssueList {
  private readonly items: FormatIssue[] = [];
  private readonly seenPerCode = new Map<string, number>();
  private readonly omittedPerCode = new Map<string, { scope: FormatIssue["scope"]; count: number }>();
  private dropped = 0;

  constructor(
    private readonly max: number,
    private readonly maxPerCode: number = CLIP_ISSUES_PER_CODE,
  ) {}

  add(scope: FormatIssue["scope"], code: string, message: string, path?: string): void {
    const seen = this.seenPerCode.get(code) ?? 0;
    this.seenPerCode.set(code, seen + 1);
    if (seen >= this.maxPerCode) {
      const omitted = this.omittedPerCode.get(code);
      if (omitted === undefined) this.omittedPerCode.set(code, { scope, count: 1 });
      else omitted.count += 1;
      return;
    }
    if (this.items.length >= this.max) {
      this.dropped += 1;
      return;
    }
    this.items.push(path === undefined ? { scope, code, message } : { scope, code, message, path });
  }

  /** 코드별로 `add`가 불린 총 횟수(코드당·전체 한도로 목록에서 빠진 것도 센다). */
  totals(): Record<string, number> {
    return Object.fromEntries(this.seenPerCode);
  }

  /** 생략한 진단이 있으면 코드별 요약과 전체 요약을 목록 끝에 붙여 돌려준다. */
  toArray(): FormatIssue[] {
    const result = [...this.items];
    for (const [code, omitted] of this.omittedPerCode) {
      result.push({
        scope: omitted.scope,
        code: "clip-issues-collapsed",
        message: `${code} 진단 ${omitted.count}건을 더 생략했다 (코드당 최대 ${this.maxPerCode}건)`,
      });
    }
    if (this.dropped > 0) {
      result.push({ scope: "container", code: "clip-issues-truncated", message: `진단 ${this.dropped}건을 생략했다 (한도 ${this.max}건)` });
    }
    return result;
  }
}
