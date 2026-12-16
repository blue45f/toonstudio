const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u;
const NEEDS_QUOTES_RE = /[",\r\n]/u;
const EDGE_WHITESPACE_RE = /^\s|\s$/u;

export type CsvCellInput = string | number | boolean | null | undefined;

export interface CsvCellOptions {
  readonly sanitizeFormula?: boolean;
  readonly quoteWhitespace?: boolean;
}

export interface CsvSerializeOptions extends CsvCellOptions {
  readonly includeBom?: boolean;
  readonly lineEnding?: "\r\n" | "\n";
  readonly trailingNewline?: boolean;
}

export interface CsvDownloadOptions {
  readonly mimeType?: string;
  readonly revokeDelayMs?: number;
}

export interface CsvParseResult {
  readonly ok: boolean;
  readonly hadBom: boolean;
  readonly records: readonly (readonly string[])[];
  readonly errors: readonly string[];
}

/**
 * CSV 셀 값을 RFC-4180 규격으로 직렬화한다. 기본값으로 수식 인젝션(`=`, `+`, `-`, `@`, `\t`, `\r`)을 방어한다.
 */
export function escapeCsvCell(value: CsvCellInput): string {
  return formatCsvCell(value, {});
}

function formatCsvCell(value: CsvCellInput, options: CsvCellOptions): string {
  const raw = String(value ?? "");
  const sanitizeFormula = options.sanitizeFormula ?? true;
  const safe = sanitizeFormula && FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  const needsQuote =
    NEEDS_QUOTES_RE.test(safe) ||
    Boolean(options.quoteWhitespace && EDGE_WHITESPACE_RE.test(safe));
  if (!needsQuote) return safe;
  return `"${safe.replace(/"/gu, '""')}"`;
}

/**
 * 2차원 CSV 행 목록을 UTF-8 BOM·CRLF 옵션에 맞춰 문자열로 직렬화한다.
 */
export function serializeCsvRows(
  rows: readonly (readonly CsvCellInput[])[],
  options: CsvSerializeOptions = {},
): string {
  const includeBom = options.includeBom ?? true;
  const lineEnding = options.lineEnding ?? "\r\n";
  const lines = rows.map((cols) =>
    cols.map((cell) => formatCsvCell(cell, options)).join(","),
  );
  const body = options.trailingNewline
    ? `${lines.join(lineEnding)}${lineEnding}`
    : lines.join(lineEnding);
  return includeBom ? `\uFEFF${body}` : body;
}

/**
 * 헤더 행과 데이터 행 목록을 묶어 RFC-4180 CSV 문서로 생성한다.
 */
export function buildCsvDocument(
  headers: readonly CsvCellInput[],
  rows: readonly (readonly CsvCellInput[])[],
  options: CsvSerializeOptions = {},
): string {
  return serializeCsvRows([headers, ...rows], options);
}

function readQuotedCellSegment(
  input: string,
  startIndex: number,
): { readonly text: string; readonly nextIndex: number; readonly closed: boolean } {
  let index = startIndex;
  let text = "";
  while (index < input.length) {
    const ch = input[index];
    if (ch !== '"') {
      text += ch;
      index += 1;
    } else if (input[index + 1] === '"') {
      text += '"';
      index += 2;
    } else {
      return { text, nextIndex: index + 1, closed: true };
    }
  }
  return { text, nextIndex: index, closed: false };
}

function appendNonEmptyRow(records: string[][], row: string[]): void {
  if (row.some((value) => value.length > 0)) {
    records.push(row);
  }
}

interface CsvParserCursor {
  row: string[];
  cell: string;
  index: number;
  readonly records: string[][];
  readonly errors: string[];
}

function consumeQuotedCsvCell(input: string, state: CsvParserCursor): void {
  const quoted = readQuotedCellSegment(input, state.index + 1);
  state.cell += quoted.text;
  state.index = quoted.nextIndex;
  if (!quoted.closed) {
    state.errors.push("닫히지 않은 큰따옴표(\")가 있습니다. CSV 셀 따옴표 쌍을 확인해 주세요.");
  }
}

function commitCsvRow(input: string, state: CsvParserCursor): void {
  const ch = input[state.index];
  state.row.push(state.cell);
  state.cell = "";
  appendNonEmptyRow(state.records, state.row);
  state.row = [];
  state.index += ch === "\r" && input[state.index + 1] === "\n" ? 2 : 1;
}

function stepCsvParser(input: string, state: CsvParserCursor): void {
  const ch = input[state.index];
  if (ch === '"' && state.cell.length === 0) return consumeQuotedCsvCell(input, state);
  if (ch === "\r" || ch === "\n") return commitCsvRow(input, state);
  if (ch === ",") {
    state.row.push(state.cell);
    state.cell = "";
  } else {
    state.cell += ch;
  }
  state.index += 1;
}

/**
 * UTF-8 BOM, 다중 줄 따옴표 셀, 이스케이프 따옴표(`""`), CRLF/LF 줄바꿈을 지원하는 RFC-4180 CSV 파서.
 */
export function parseCsvRecords(rawInput: string): CsvParseResult {
  const hadBom = rawInput.startsWith("\uFEFF");
  const input = hadBom ? rawInput.slice(1) : rawInput;
  const state: CsvParserCursor = { row: [], cell: "", index: 0, records: [], errors: [] };
  while (state.index < input.length) {
    stepCsvParser(input, state);
  }
  if (state.cell.length > 0 || state.row.length > 0) {
    state.row.push(state.cell);
    appendNonEmptyRow(state.records, state.row);
  }
  return { ok: state.errors.length === 0, hadBom, records: state.records, errors: state.errors };
}

/**
 * 파일명에 안전한 ASCII/한글 슬러그 구간을 만든다.
 */
export function sanitizeCsvFilenameSegment(
  raw: string,
  fallback = "export",
  maxLength = 60,
): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]/gu, "")
    .replace(/\s+/gu, "-")
    .slice(0, maxLength);
  return cleaned || fallback;
}

/**
 * 직렬화된 CSV 문자열을 브라우저에서 안전하게 파일로 다운로드한다.
 */
export function downloadCsvFile(
  filename: string,
  csvContent: string,
  options: CsvDownloadOptions = {},
): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([csvContent], { type: options.mimeType ?? "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement("a"), {
    href: objectUrl,
    download: filename,
    rel: "noopener",
  });
  anchor.style.display = "none";
  document.body?.appendChild(anchor);
  anchor.click();
  anchor.remove();
  const delayMs = options.revokeDelayMs ?? 0;
  if (delayMs > 0) globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), delayMs);
  else URL.revokeObjectURL(objectUrl);
}
