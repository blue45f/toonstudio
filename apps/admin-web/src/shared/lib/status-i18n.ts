export type StatusStringKind = "loading" | "failure";

export interface StatusI18nViolation {
  readonly line: number;
  readonly kind: StatusStringKind;
  readonly rule: string;
  readonly snippet: string;
}

const LOADING_KO = /(?:로딩|불러오는 중|불러오기 중|가져오는 중|읽어오는 중|여는 중|로드 중|처리 중|저장 중|전송 중|업로드 중|다운로드 중)/;
const LOADING_EN = /\bloading\b/i;
const FAILURE_KO = /(?:실패|오류|에러|못했|못했습니다|불러오지 못|가져오지 못|저장하지 못|다시 시도|문제가 발생|문제가 생겼|읽을 수 없|열 수 없|찾을 수 없)/;
const FAILURE_EN = /\b(?:failed|failure|error|went wrong|could not|couldn't|unable to)\b/i;

const KEY_CALL_RE = /\bt\(\s*"[a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9_]+){2,}"/;
const BILINGUAL_RE = /\bt\(\s*"[^"]*[가-힣][^"]*"\s*,\s*"[^"]*[A-Za-z][^"]*"\s*\)/;
const REGISTER_RE = /(?:defineBilingualText|translateCurrentStaticSourceText)\s*\(/;
const DISPLAY_PROP_RE = /(?:loadingLabel|label|aria-label|title|placeholder|message|description|heading|errorText|emptyText)\s*(?:=|:)\s*(?:"([^"]*)"|'([^']*)'|\{\s*"([^"]*)"\s*\})/g;
const JSX_TEXT_RE = />\s*([^<>{}]+?)\s*</g;

export function statusStringKind(text: string): StatusStringKind | null {
  if (FAILURE_KO.test(text) || FAILURE_EN.test(text)) return "failure";
  if (LOADING_KO.test(text) || LOADING_EN.test(text)) return "loading";
  return null;
}

function isAllowedStatusLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.startsWith("//")
    || trimmed.startsWith("*")
    || trimmed.startsWith("/*")
    || line.includes("i18n-exempt")
    || line.includes("console.")
    || KEY_CALL_RE.test(line)
    || BILINGUAL_RE.test(line)
    || REGISTER_RE.test(line)
  );
}

function pushLineViolations(
  violations: StatusI18nViolation[],
  line: string,
  lineNumber: number,
  pattern: RegExp,
  rule: string,
): void {
  pattern.lastIndex = 0;
  for (const match of line.matchAll(pattern)) {
    const candidate = match[1] ?? match[2] ?? match[3] ?? "";
    const kind = statusStringKind(candidate);
    if (kind) violations.push({ line: lineNumber, kind, rule, snippet: candidate.slice(0, 60) });
  }
}

export function scanHardcodedStatusStrings(source: string): StatusI18nViolation[] {
  const violations: StatusI18nViolation[] = [];
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (isAllowedStatusLine(line)) continue;
    pushLineViolations(violations, line, i + 1, DISPLAY_PROP_RE, "display-prop");
    pushLineViolations(violations, line, i + 1, JSX_TEXT_RE, "jsx-text");
  }
  return violations;
}
