/**
 * 글로벌 식자·번역팀용 대사표 CSV/JSON 양방향 일괄 교환 및 현지화 QA 엔진.
 *
 * - RFC-4180 준수 CSV 파서·직렬화기(한글 Excel·Google Sheets 호환 UTF-8 BOM `\uFEFF` 지원).
 * - 다중 줄 따옴표 셀, 이스케이프 따옴표(`""`), CRLF/LF 줄바꿈을 무손실로 왕복 처리한다.
 * - 영문·인도네시아어 길이 팽창(`> 1.45×`), 일본어 세로쓰기(`verticalJa`) 기호 회전,
 *   태국어 무띄어쓰기 줄바꿈, 누락 번역 수 및 말풍선 단위 Diff를 계산한다.
 */

export const DIALOGUE_TRANSLATION_STATUSES = [
  "draft",
  "translated",
  "reviewed",
  "locked",
] as const;

export type DialogueTranslationStatus = (typeof DIALOGUE_TRANSLATION_STATUSES)[number];

export interface DialogueExchangeRow {
  readonly cutId: string;
  readonly balloonId: string;
  readonly speaker: string;
  readonly sourceKo: string;
  readonly targetEn: string;
  readonly targetJa: string;
  readonly targetId: string;
  readonly targetVi: string;
  readonly targetTh: string;
  readonly sfxNote: string;
  readonly verticalJa: boolean;
  readonly status: DialogueTranslationStatus;
}

export const DIALOGUE_CSV_COLUMNS = [
  "cutId",
  "balloonId",
  "speaker",
  "sourceKo",
  "targetEn",
  "targetJa",
  "targetId",
  "targetVi",
  "targetTh",
  "sfxNote",
  "verticalJa",
  "status",
] as const;

export type DialogueCsvColumn = (typeof DIALOGUE_CSV_COLUMNS)[number];

export const TARGET_LOCALE_FIELDS = [
  { field: "targetEn", locale: "en", labelKo: "영어(EN)" },
  { field: "targetJa", locale: "ja", labelKo: "일본어(JA)" },
  { field: "targetId", locale: "id", labelKo: "인도네시아어(ID)" },
  { field: "targetVi", locale: "vi", labelKo: "베트남어(VI)" },
  { field: "targetTh", locale: "th", labelKo: "태국어(TH)" },
] as const;

export type TargetLocaleField = (typeof TARGET_LOCALE_FIELDS)[number]["field"];
export type TargetLocaleCode = (typeof TARGET_LOCALE_FIELDS)[number]["locale"];

export const LENGTH_EXPANSION_ALERT_RATIO = 1.45;
export const THAI_CONTINUOUS_RUN_THRESHOLD = 14;

export interface DialogueCsvExportOptions {
  readonly includeBom?: boolean;
  readonly lineEnding?: "\r\n" | "\n";
}

export interface DialogueCsvParseResult {
  readonly ok: boolean;
  readonly rows: readonly DialogueExchangeRow[];
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly hadBom: boolean;
}

export interface DialogueFieldChange {
  readonly field: DialogueCsvColumn;
  readonly before: string | boolean;
  readonly after: string | boolean;
}

export interface DialogueUpdatedEntry {
  readonly key: string;
  readonly cutId: string;
  readonly balloonId: string;
  readonly before: DialogueExchangeRow;
  readonly after: DialogueExchangeRow;
  readonly changedFields: readonly DialogueFieldChange[];
}

export interface DialogueExchangeDiff {
  readonly added: readonly DialogueExchangeRow[];
  readonly updated: readonly DialogueUpdatedEntry[];
  readonly unchanged: readonly DialogueExchangeRow[];
  readonly removed: readonly DialogueExchangeRow[];
  readonly mergedRows: readonly DialogueExchangeRow[];
  readonly addedCount: number;
  readonly updatedCount: number;
  readonly unchangedCount: number;
  readonly removedCount: number;
}

export type LocalizationWarningKind =
  | "length-expansion"
  | "ja-vertical-rotation"
  | "th-word-wrap";

export interface LocalizationQaWarning {
  readonly kind: LocalizationWarningKind;
  readonly severity: "warn" | "info";
  readonly cutId: string;
  readonly balloonId: string;
  readonly locale: TargetLocaleCode;
  readonly metricValue?: number;
  readonly messageKo: string;
}

export interface LocaleCoverageMetric {
  readonly locale: TargetLocaleCode;
  readonly field: TargetLocaleField;
  readonly labelKo: string;
  readonly filledCount: number;
  readonly missingCount: number;
  readonly completionPercent: number;
}

export interface DialogueLocalizationAudit {
  readonly totalBalloons: number;
  readonly totalMissingTranslations: number;
  readonly localeCoverage: readonly LocaleCoverageMetric[];
  readonly warnings: readonly LocalizationQaWarning[];
  readonly lengthExpansionCount: number;
  readonly verticalJaAdvisoryCount: number;
  readonly thaiWrapAdvisoryCount: number;
}

export const SAMPLE_DIALOGUE_EXCHANGE_ROWS: readonly DialogueExchangeRow[] = Object.freeze([
  {
    cutId: "CUT_001",
    balloonId: "B001",
    speaker: "서연",
    sourceKo: "잠깐, 거기 서!",
    targetEn: "Wait a second, stop right there immediately before the gate closes!",
    targetJa: "ちょっと、そこ止まってー！",
    targetId: "Tunggu sebentar, berhenti di situ sekarang juga sebelum gerbangnya tertutup!",
    targetVi: "Khoan đã, đứng lại đó!",
    targetTh: "เดี๋ยวก่อนหยุดอยู่ตรงนั้นนะอย่าเพิ่งขยับไปไหน",
    sfxNote: "구두 소리: 또각",
    verticalJa: true,
    status: "translated",
  },
  {
    cutId: "CUT_001",
    balloonId: "B002",
    speaker: "도현",
    sourceKo: "문 닫히기 전에\n이 파일부터 넘겨.",
    targetEn: "Hand over this file\nbefore it locks.",
    targetJa: "扉が閉まる前に\nこのファイルから渡して。",
    targetId: "Beri file ini\nsebelum pintu kunci.",
    targetVi: "Đưa tập tin này\ntrước khi cửa khóa lại.",
    targetTh: "ส่งไฟล์นี้มาก่อน ประตูจะปิด",
    sfxNote: "",
    verticalJa: true,
    status: "reviewed",
  },
  {
    cutId: "CUT_002",
    balloonId: "B003",
    speaker: "나레이션",
    sourceKo: "새벽 3시, 아카데미 중앙 홀.",
    targetEn: "3 AM, Academy Hall.",
    targetJa: "午前3時、アカデミー中央ホール…",
    targetId: "Jam 3, Aula Akademi.",
    targetVi: "3 giờ sáng, Đại sảnh Học viện.",
    targetTh: "",
    sfxNote: "정적 · 시계 초침",
    verticalJa: true,
    status: "draft",
  },
  {
    cutId: "CUT_003",
    balloonId: "B004",
    speaker: "서연",
    sourceKo: "이걸로 충분해.",
    targetEn: "This is enough.",
    targetJa: "これで十分だよ。",
    targetId: "",
    targetVi: "Thế này là đủ rồi.",
    targetTh: "แค่นี้ ก็พอแล้ว",
    sfxNote: "종이 스치는 소리: 사락",
    verticalJa: false,
    status: "locked",
  },
]);

function escapeCsvCell(value: string): string {
  const needsQuote = /[",\r\n]/u.test(value) || /^\s|\s$/u.test(value);
  if (!needsQuote) return value;
  return `"${value.replace(/"/gu, '""')}"`;
}

/**
 * 대사 행 배열을 RFC-4180 CSV 문자열로 직렬화한다.
 * 기본값으로 UTF-8 BOM(`\uFEFF`)과 CRLF(`\r\n`)를 포함해 한글 Excel과 Google Sheets 깨짐을 방지한다.
 */
export function exportDialogueToCsv(
  rows: readonly DialogueExchangeRow[],
  options: DialogueCsvExportOptions = {},
): string {
  const includeBom = options.includeBom ?? true;
  const lineEnding = options.lineEnding ?? "\r\n";

  const lines: string[] = [DIALOGUE_CSV_COLUMNS.join(",")];
  for (const row of rows) {
    const cells = DIALOGUE_CSV_COLUMNS.map((col) => {
      const raw = row[col];
      const text = typeof raw === "boolean" ? (raw ? "true" : "false") : String(raw ?? "");
      return escapeCsvCell(text);
    });
    lines.push(cells.join(","));
  }

  const body = `${lines.join(lineEnding)}${lineEnding}`;
  return includeBom ? `\uFEFF${body}` : body;
}

/**
 * RFC-4180 상태 머신 CSV 파서(다중 줄 따옴표, `""` 이스케이프, CRLF/LF 지원).
 */
function parseRawCsvRecords(input: string): {
  readonly records: readonly (readonly string[])[];
  readonly errors: readonly string[];
} {
  const records: string[][] = [];
  const errors: string[] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let index = 0;

  while (index < input.length) {
    const ch = input[index];

    if (inQuotes) {
      if (ch === '"') {
        const next = input[index + 1];
        if (next === '"') {
          cell += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      cell += ch;
      index += 1;
      continue;
    }

    if (ch === '"') {
      if (cell.length === 0) {
        inQuotes = true;
        index += 1;
        continue;
      }
      cell += ch;
      index += 1;
      continue;
    }

    if (ch === ",") {
      row.push(cell);
      cell = "";
      index += 1;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      row.push(cell);
      cell = "";
      if (row.some((value) => value.length > 0)) {
        records.push(row);
      }
      row = [];
      if (ch === "\r" && input[index + 1] === "\n") {
        index += 2;
      } else {
        index += 1;
      }
      continue;
    }

    cell += ch;
    index += 1;
  }

  if (inQuotes) {
    errors.push("닫히지 않은 큰따옴표(\")가 있습니다. CSV 셀 따옴표 쌍을 확인해 주세요.");
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.length > 0)) {
      records.push(row);
    }
  }

  return { records, errors };
}

function parseBooleanCell(raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  return (
    normalized === "true"
    || normalized === "1"
    || normalized === "yes"
    || normalized === "y"
    || normalized === "세로"
  );
}

function parseStatusCell(
  raw: string,
  rowNumber: number,
  warnings: string[],
): DialogueTranslationStatus {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return "draft";
  if ((DIALOGUE_TRANSLATION_STATUSES as readonly string[]).includes(normalized)) {
    return normalized as DialogueTranslationStatus;
  }
  warnings.push(`${rowNumber}행의 상태값("${raw.trim()}")을 인식하지 못해 "draft"로 보정했습니다.`);
  return "draft";
}

function resolveColumnIndexMap(headerRow: readonly string[]): Map<DialogueCsvColumn, number> {
  const lookup = new Map<string, DialogueCsvColumn>();
  for (const column of DIALOGUE_CSV_COLUMNS) {
    lookup.set(column.toLowerCase(), column);
  }
  const columnMap = new Map<DialogueCsvColumn, number>();
  headerRow.forEach((rawHeader, idx) => {
    const key = rawHeader.trim().toLowerCase();
    const matched = lookup.get(key);
    if (matched && !columnMap.has(matched)) {
      columnMap.set(matched, idx);
    }
  });
  return columnMap;
}

/**
 * RFC-4180 CSV 문자열을 `DialogueExchangeRow[]`로 파싱한다.
 */
export function parseDialogueFromCsv(csvText: string): DialogueCsvParseResult {
  const hadBom = csvText.startsWith("\uFEFF");
  const cleanText = hadBom ? csvText.slice(1) : csvText;

  if (!cleanText.trim()) {
    return {
      ok: false,
      rows: [],
      errors: ["CSV 내용이 비어 있습니다."],
      warnings: [],
      hadBom,
    };
  }

  const { records, errors: parseErrors } = parseRawCsvRecords(cleanText);
  const errors = [...parseErrors];
  const warnings: string[] = [];

  if (records.length === 0) {
    return { ok: false, rows: [], errors: ["유효한 CSV 행이 없습니다."], warnings, hadBom };
  }

  const headerRow = records[0];
  const colIndex = resolveColumnIndexMap(headerRow);
  const requiredHeaders: readonly DialogueCsvColumn[] = ["cutId", "balloonId", "sourceKo"];
  for (const required of requiredHeaders) {
    if (!colIndex.has(required)) {
      errors.push(`필수 헤더 컬럼 "${required}"이(가) 누락되었습니다.`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, rows: [], errors, warnings, hadBom };
  }

  const readCell = (record: readonly string[], column: DialogueCsvColumn): string => {
    const idx = colIndex.get(column);
    if (idx === undefined) return "";
    return record[idx] ?? "";
  };

  const rows: DialogueExchangeRow[] = [];
  for (let i = 1; i < records.length; i += 1) {
    const record = records[i];
    const rowNumber = i + 1;
    const cutId = readCell(record, "cutId").trim();
    const balloonId = readCell(record, "balloonId").trim();

    if (!cutId || !balloonId) {
      errors.push(`${rowNumber}행에 cutId 또는 balloonId가 비어 있습니다.`);
      continue;
    }

    rows.push({
      cutId,
      balloonId,
      speaker: readCell(record, "speaker").trim(),
      sourceKo: readCell(record, "sourceKo"),
      targetEn: readCell(record, "targetEn"),
      targetJa: readCell(record, "targetJa"),
      targetId: readCell(record, "targetId"),
      targetVi: readCell(record, "targetVi"),
      targetTh: readCell(record, "targetTh"),
      sfxNote: readCell(record, "sfxNote"),
      verticalJa: parseBooleanCell(readCell(record, "verticalJa")),
      status: parseStatusCell(readCell(record, "status"), rowNumber, warnings),
    });
  }

  return {
    ok: errors.length === 0,
    rows,
    errors,
    warnings,
    hadBom,
  };
}

export interface DialogueJsonExchangeEnvelope {
  readonly schema: "toonstudio.dialogue-exchange/1";
  readonly seriesTitle?: string;
  readonly episodeLabel?: string;
  readonly exportedAtIso: string;
  readonly rows: readonly DialogueExchangeRow[];
}

export function exportDialogueToJson(
  rows: readonly DialogueExchangeRow[],
  meta: { readonly seriesTitle?: string; readonly episodeLabel?: string } = {},
): string {
  const envelope: DialogueJsonExchangeEnvelope = {
    schema: "toonstudio.dialogue-exchange/1",
    ...(meta.seriesTitle ? { seriesTitle: meta.seriesTitle } : {}),
    ...(meta.episodeLabel ? { episodeLabel: meta.episodeLabel } : {}),
    exportedAtIso: new Date().toISOString(),
    rows,
  };
  return `${JSON.stringify(envelope, null, 2)}\n`;
}

export function parseDialogueFromJson(jsonText: string): DialogueCsvParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {
      ok: false,
      rows: [],
      errors: ["JSON 형식을 해석할 수 없습니다. 구문 오류를 확인해 주세요."],
      warnings: [],
      hadBom: false,
    };
  }

  const rawRows = Array.isArray(parsed)
    ? parsed
    : (typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { rows?: unknown }).rows))
      ? (parsed as { rows: unknown[] }).rows
      : null;

  if (!rawRows) {
    return {
      ok: false,
      rows: [],
      errors: ["JSON 최상위가 배열이거나 `rows` 배열 필드를 포함해야 합니다."],
      warnings: [],
      hadBom: false,
    };
  }

  const rows: DialogueExchangeRow[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  rawRows.forEach((item, idx) => {
    if (!item || typeof item !== "object") {
      errors.push(`${idx + 1}번째 항목이 객체가 아닙니다.`);
      return;
    }
    const obj = item as Record<string, unknown>;
    const cutId = typeof obj.cutId === "string" ? obj.cutId.trim() : "";
    const balloonId = typeof obj.balloonId === "string" ? obj.balloonId.trim() : "";
    if (!cutId || !balloonId) {
      errors.push(`${idx + 1}번째 항목에 cutId 또는 balloonId가 없습니다.`);
      return;
    }
    const rawStatus = typeof obj.status === "string" ? obj.status : "draft";
    rows.push({
      cutId,
      balloonId,
      speaker: typeof obj.speaker === "string" ? obj.speaker : "",
      sourceKo: typeof obj.sourceKo === "string" ? obj.sourceKo : "",
      targetEn: typeof obj.targetEn === "string" ? obj.targetEn : "",
      targetJa: typeof obj.targetJa === "string" ? obj.targetJa : "",
      targetId: typeof obj.targetId === "string" ? obj.targetId : "",
      targetVi: typeof obj.targetVi === "string" ? obj.targetVi : "",
      targetTh: typeof obj.targetTh === "string" ? obj.targetTh : "",
      sfxNote: typeof obj.sfxNote === "string" ? obj.sfxNote : "",
      verticalJa: typeof obj.verticalJa === "boolean"
        ? obj.verticalJa
        : parseBooleanCell(String(obj.verticalJa ?? "")),
      status: parseStatusCell(rawStatus, idx + 1, warnings),
    });
  });

  return { ok: errors.length === 0, rows, errors, warnings, hadBom: false };
}

function rowKey(row: Pick<DialogueExchangeRow, "cutId" | "balloonId">): string {
  return `${row.cutId}::${row.balloonId}`;
}

/**
 * 기존 대사표와 외부 반입 대사표 사이의 말풍선 단위 Diff(`added / updated / unchanged / removed`)를 계산한다.
 * 일괄 반영 시 누락된 기존 말풍선이 의도치 않게 삭제되지 않도록 `mergedRows`에 기존 항목을 보존한다.
 */
export function diffDialogueExchangeRows(
  currentRows: readonly DialogueExchangeRow[],
  incomingRows: readonly DialogueExchangeRow[],
): DialogueExchangeDiff {
  const currentMap = new Map<string, DialogueExchangeRow>();
  for (const row of currentRows) {
    currentMap.set(rowKey(row), row);
  }

  const incomingMap = new Map<string, DialogueExchangeRow>();
  for (const row of incomingRows) {
    incomingMap.set(rowKey(row), row);
  }

  const added: DialogueExchangeRow[] = [];
  const updated: DialogueUpdatedEntry[] = [];
  const unchanged: DialogueExchangeRow[] = [];
  const removed: DialogueExchangeRow[] = [];

  for (const incoming of incomingRows) {
    const key = rowKey(incoming);
    const existing = currentMap.get(key);
    if (!existing) {
      added.push(incoming);
      continue;
    }

    const changedFields: DialogueFieldChange[] = [];
    for (const column of DIALOGUE_CSV_COLUMNS) {
      if (existing[column] !== incoming[column]) {
        changedFields.push({
          field: column,
          before: existing[column],
          after: incoming[column],
        });
      }
    }

    if (changedFields.length === 0) {
      unchanged.push(incoming);
    } else {
      updated.push({
        key,
        cutId: incoming.cutId,
        balloonId: incoming.balloonId,
        before: existing,
        after: incoming,
        changedFields,
      });
    }
  }

  for (const existing of currentRows) {
    if (!incomingMap.has(rowKey(existing))) {
      removed.push(existing);
    }
  }

  const updatedLookup = new Map(updated.map((entry) => [entry.key, entry.after]));
  const mergedRows: DialogueExchangeRow[] = [
    ...currentRows.map((row) => updatedLookup.get(rowKey(row)) ?? row),
    ...added,
  ];

  return {
    added,
    updated,
    unchanged,
    removed,
    mergedRows,
    addedCount: added.length,
    updatedCount: updated.length,
    unchangedCount: unchanged.length,
    removedCount: removed.length,
  };
}

/**
 * 세로 스크롤 웹툰 말풍선 기준 시각 폭을 추정한다.
 * 전각(한글·한자·가나) = 1.0, 라틴·숫자 = 0.55, 공백·문장부호 = 0.35 단위로 합산한다.
 */
export function estimateBalloonVisualWidth(text: string): number {
  const normalized = text.replace(/\r?\n/gu, " ").trim();
  if (!normalized) return 0;

  let width = 0;
  for (const ch of normalized) {
    if (/\s/u.test(ch)) {
      width += 0.35;
    } else if (/[\u1100-\u11FF\u3040-\u30FF\u3130-\u318F\u4E00-\u9FFF\uAC00-\uD7AF\uFF00-\uFFEF]/u.test(ch)) {
      width += 1.0;
    } else if (/[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF]/u.test(ch)) {
      width += 0.55;
    } else if (/[\u0E00-\u0E7F]/u.test(ch)) {
      // 태국어 조합 성조·모음 기호는 폭 0에 가깝고 자음·독립 모음은 약 0.55
      width += /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/u.test(ch) ? 0 : 0.55;
    } else {
      width += 0.35;
    }
  }
  return Number(width.toFixed(2));
}

const JA_VERTICAL_ROTATION_PATTERN = /(?:ー|—|--|\.{3}|…|~|〜|「|」|『|』|\(|\)|!\?|!!|\?\?|[A-Za-z0-9]{2,})/gu;
const THAI_UNBROKEN_SEGMENT_PATTERN = /[\u0E00-\u0E7F]+/gu;

function countThaiVisibleClusters(segment: string): number {
  let count = 0;
  for (const ch of segment) {
    if (!/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/u.test(ch)) {
      count += 1;
    }
  }
  return count;
}

/**
 * 다국어 식자·번역 품질 지표와 경고(길이 팽창·일본어 세로 회전·태국어 줄바꿈·누락 번역)를 산출한다.
 */
export function auditLocalizationMetrics(
  rows: readonly DialogueExchangeRow[],
): DialogueLocalizationAudit {
  const warnings: LocalizationQaWarning[] = [];
  const missingByField: Record<TargetLocaleField, number> = {
    targetEn: 0,
    targetJa: 0,
    targetId: 0,
    targetVi: 0,
    targetTh: 0,
  };

  for (const row of rows) {
    for (const spec of TARGET_LOCALE_FIELDS) {
      if (!row[spec.field].trim()) {
        missingByField[spec.field] += 1;
      }
    }

    const koWidth = estimateBalloonVisualWidth(row.sourceKo);

    // 1. 영어·인도네시아어 세로 말풍선 폭 팽창 경고 (> 1.45×)
    if (koWidth > 0) {
      const expansionTargets: readonly {
        readonly locale: "en" | "id";
        readonly labelKo: string;
        readonly text: string;
      }[] = [
        { locale: "en", labelKo: "영어(EN)", text: row.targetEn },
        { locale: "id", labelKo: "인도네시아어(ID)", text: row.targetId },
      ];

      for (const target of expansionTargets) {
        const trimmed = target.text.trim();
        if (!trimmed) continue;
        const targetWidth = estimateBalloonVisualWidth(trimmed);
        const ratio = Number((targetWidth / koWidth).toFixed(2));
        if (ratio > LENGTH_EXPANSION_ALERT_RATIO) {
          warnings.push({
            kind: "length-expansion",
            severity: "warn",
            cutId: row.cutId,
            balloonId: row.balloonId,
            locale: target.locale,
            metricValue: ratio,
            messageKo: `${row.cutId}/${row.balloonId} ${target.labelKo} 시각 폭이 원문 대비 ${ratio.toFixed(2)}배(안전선 ${LENGTH_EXPANSION_ALERT_RATIO}배 초과)입니다. 줄바꿈·폰트 축소 또는 축약 번역을 검토하세요.`,
          });
        }
      }
    }

    // 2. 일본어 세로쓰기(verticalJa) 기호·장음·숫자 회전 안내
    if (row.verticalJa && row.targetJa.trim()) {
      const matches = [...row.targetJa.matchAll(JA_VERTICAL_ROTATION_PATTERN)].map((m) => m[0]);
      if (matches.length > 0) {
        const uniqueTokens = [...new Set(matches)].slice(0, 4).join(" ");
        warnings.push({
          kind: "ja-vertical-rotation",
          severity: "info",
          cutId: row.cutId,
          balloonId: row.balloonId,
          locale: "ja",
          messageKo: `${row.cutId}/${row.balloonId} 일본어 세로 식자 기호(${uniqueTokens}) 회전·세로중가로(縦中横) 적용을 확인하세요.`,
        });
      }
    }

    // 3. 태국어(targetTh) 무띄어쓰기 줄바꿈 경고
    if (row.targetTh.trim()) {
      const segments = row.targetTh.match(THAI_UNBROKEN_SEGMENT_PATTERN) ?? [];
      let longestRun = 0;
      for (const seg of segments) {
        const visibleCount = countThaiVisibleClusters(seg);
        if (visibleCount > longestRun) longestRun = visibleCount;
      }
      if (longestRun >= THAI_CONTINUOUS_RUN_THRESHOLD) {
        warnings.push({
          kind: "th-word-wrap",
          severity: "warn",
          cutId: row.cutId,
          balloonId: row.balloonId,
          locale: "th",
          metricValue: longestRun,
          messageKo: `${row.cutId}/${row.balloonId} 태국어 연속 구간(${longestRun}음절)에 공백·제로폭 공백(U+200B)이 없어 좁은 말풍선에서 단어가 깨질 수 있습니다.`,
        });
      }
    }
  }

  const totalBalloons = rows.length;
  const localeCoverage: LocaleCoverageMetric[] = TARGET_LOCALE_FIELDS.map((spec) => {
    const missingCount = missingByField[spec.field];
    const filledCount = Math.max(0, totalBalloons - missingCount);
    const completionPercent = totalBalloons > 0
      ? Math.round((filledCount / totalBalloons) * 100)
      : 100;
    return {
      locale: spec.locale,
      field: spec.field,
      labelKo: spec.labelKo,
      filledCount,
      missingCount,
      completionPercent,
    };
  });

  const totalMissingTranslations = localeCoverage.reduce(
    (sum, item) => sum + item.missingCount,
    0,
  );

  return {
    totalBalloons,
    totalMissingTranslations,
    localeCoverage,
    warnings,
    lengthExpansionCount: warnings.filter((w) => w.kind === "length-expansion").length,
    verticalJaAdvisoryCount: warnings.filter((w) => w.kind === "ja-vertical-rotation").length,
    thaiWrapAdvisoryCount: warnings.filter((w) => w.kind === "th-word-wrap").length,
  };
}
