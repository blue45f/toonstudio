/**
 * 웹소설 원작 → 웹툰 각색 압축기 & 내면 독백(Inner Monologue) 시각 연기 외현화(Show-Don't-Tell) 엔진.
 *
 * - 웹소설 특유의 3문장 이상 연속 서술·내면 심리 독백("생각했다", "깨달았다", "느꼈다" 등)으로 인해
 *   웹툰 컷이 사각 내레이션 캡션 벽(Caption Wall)으로 덮이는 현상을 선할당 `Float64Array` 밀도 버퍼로 진단한다.
 * - 인물 대사(`"..."` 또는 `화자: ...`)는 단 한 글자도 바꾸지 않고 100% 보존하면서,
 *   과밀 심리 서술을 인서트 클로즈업 시각 연기 지문(시선·손끝·소품·호흡)과 짧은 여운 캡션으로 분해한다.
 */
import type { PlotrOutputFormat } from "./story-beat-types";

export interface CutMonologueDensityEntry {
  readonly blockNumber: number;
  readonly narrationSentenceCount: number;
  readonly dialogueLineCount: number;
  readonly mentalVerbCount: number;
  readonly captionCharCount: number;
  readonly isCaptionWall: boolean;
}

export interface WebnovelAdaptationAuditReport {
  readonly blocks: readonly CutMonologueDensityEntry[];
  readonly captionWallBlockNumbers: readonly number[];
  readonly totalMentalVerbCount: number;
  readonly narrationToDialogueRatio: number;
  readonly showDontTellScore: number;
  readonly summaryKo: string;
}

const MENTAL_VERB_RE =
  /생각했|느꼈|깨달았|기억났|짐작했|확신했|후회했|다짐했|속으로|마음속|머릿속|눈치챘/gu;

const DIALOGUE_LINE_RE =
  /^\s*(?:[가-힣A-Za-z0-9_·\s]{1,14}\s*:\s*(?!\/\/).+|["“『].+["”』])\s*$/u;

const CUT_HEADER_RE = /^\s*\[(?:컷|CUT|장면)\s*\d+[^\]]*\]/iu;

function splitScriptIntoBlocks(rawScript: string): string[][] {
  const trimmed = rawScript.trim();
  if (!trimmed) return [];
  const lines = trimmed.split(/\r?\n/u);
  const blocks: string[][] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (CUT_HEADER_RE.test(line)) {
      if (current.some((l) => l.trim().length > 0)) blocks.push(current);
      current = [line];
    } else if (!line.trim() && current.length >= 3) {
      blocks.push(current);
      current = [];
    } else {
      current.push(line);
    }
  }
  if (current.some((l) => l.trim().length > 0)) blocks.push(current);
  return blocks;
}

function countSentences(text: string): number {
  const parts = text
    .split(/(?<=[.?!…])\s+/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return Math.max(1, parts.length);
}

/**
 * 원고 블록별 내레이션 캡션 벽 여부와 내면 심리 동사 밀도를 선할당 `Float64Array`로 감사한다.
 */
export function auditWebnovelMonologueDensity(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): WebnovelAdaptationAuditReport {
  const rawBlocks = splitScriptIntoBlocks(rawScript);
  const n = rawBlocks.length;
  if (n === 0) {
    return {
      blocks: [],
      captionWallBlockNumbers: [],
      totalMentalVerbCount: 0,
      narrationToDialogueRatio: 0,
      showDontTellScore: 100,
      summaryKo: "대본이 비어 있어 내면 독백 밀도를 진단하지 않았어요.",
    };
  }

  const wallCharThreshold = format === "promo-shorts" || format === "cuttoon" ? 68 : 95;
  const narrBuf = new Float64Array(n);
  const dlgBuf = new Float64Array(n);
  const mentalBuf = new Float64Array(n);
  const charBuf = new Float64Array(n);

  let totalNarrChars = 0;
  let totalDlgChars = 0;
  let totalMentalVerbCount = 0;

  for (let i = 0; i < n; i += 1) {
    const lines = rawBlocks[i]!;
    let narrSentences = 0;
    let dlgLines = 0;
    let mentalCount = 0;
    let narrChars = 0;

    for (const line of lines) {
      const clean = line.trim();
      if (!clean || CUT_HEADER_RE.test(clean)) continue;
      if (clean.startsWith("[인서트 클로즈업:")) continue;

      if (DIALOGUE_LINE_RE.test(clean) && !/^\s*\(?(?:나레이션|내레이션|독백)\)?/u.test(clean)) {
        dlgLines += 1;
        totalDlgChars += clean.length;
      } else {
        narrSentences += countSentences(clean);
        narrChars += clean.replace(/\s+/gu, "").length;
        const matches = clean.match(MENTAL_VERB_RE);
        if (matches) mentalCount += matches.length;
      }
    }

    narrBuf[i] = narrSentences;
    dlgBuf[i] = dlgLines;
    mentalBuf[i] = mentalCount;
    charBuf[i] = narrChars;
    totalNarrChars += narrChars;
    totalMentalVerbCount += mentalCount;
  }

  const blocks: CutMonologueDensityEntry[] = [];
  const captionWallBlockNumbers: number[] = [];

  for (let i = 0; i < n; i += 1) {
    const narrS = narrBuf[i]!;
    const dlgL = dlgBuf[i]!;
    const mentalC = mentalBuf[i]!;
    const cChars = charBuf[i]!;
    const isWall =
      cChars >= wallCharThreshold ||
      (narrS >= 3 && dlgL === 0) ||
      (mentalC >= 2 && cChars >= 52);
    if (isWall) captionWallBlockNumbers.push(i + 1);

    blocks.push({
      blockNumber: i + 1,
      narrationSentenceCount: narrS,
      dialogueLineCount: dlgL,
      mentalVerbCount: mentalC,
      captionCharCount: cChars,
      isCaptionWall: isWall,
    });
  }

  const narrationToDialogueRatio = Number(
    (totalNarrChars / Math.max(1, totalNarrChars + totalDlgChars)).toFixed(2),
  );
  const rawScore =
    100 - captionWallBlockNumbers.length * 19 - Math.min(24, totalMentalVerbCount * 5);
  const showDontTellScore = Math.max(15, Math.min(100, Math.round(rawScore)));

  const summaryKo =
    captionWallBlockNumbers.length > 0
      ? `독백 캡션 벽 ${captionWallBlockNumbers.length}구간 · 심리 서술어 ${totalMentalVerbCount}회 · 시각화 ${showDontTellScore}점`
      : `시각 외현화(Show-Don't-Tell) ${showDontTellScore}점 · 캡션 벽 0구간`;

  return {
    blocks,
    captionWallBlockNumbers,
    totalMentalVerbCount,
    narrationToDialogueRatio,
    showDontTellScore,
    summaryKo,
  };
}

export interface ExternalizedMonologueResult {
  readonly transformedScript: string;
  readonly externalizedBlockCount: number;
  readonly insertedVisualCueCount: number;
  readonly beforeReport: WebnovelAdaptationAuditReport;
  readonly afterReport: WebnovelAdaptationAuditReport;
}

const VISUAL_ACTING_CUE_BY_KEYWORD: readonly {
  readonly pattern: RegExp;
  readonly cueKo: string;
}[] = [
  { pattern: /후회|다짐|결심|주먹/u, cueKo: "[인서트 클로즈업: 하얗게 질리도록 말아 쥔 손등과 짧은 호흡 정지]" },
  { pattern: /기억|과거|회상|떠올/u, cueKo: "[인서트 클로즈업: 흔들리는 동공 위로 겹쳐지는 빛무리 디졸브]" },
  { pattern: /의심|짐작|눈치|거짓/u, cueKo: "[인서트 클로즈업: 상대의 미세한 손끝 경직을 포착하는 시선 이동]" },
  { pattern: /두려|공포|소름|불안/u, cueKo: "[인서트 클로즈업: 가늘게 떨리는 속눈썹과 차갑게 식은 손끝]" },
];

function selectVisualInsertCue(text: string, idx: number): string {
  for (const entry of VISUAL_ACTING_CUE_BY_KEYWORD) {
    if (entry.pattern.test(text)) return entry.cueKo;
  }
  return idx % 2 === 0
    ? "[인서트 클로즈업: 말없이 굳어지는 눈매와 반 박자 멈춘 손끝]"
    : "[인서트 클로즈업: 찻잔 수면에 번지는 미세한 파문과 시선 교차]";
}

/**
 * 모든 발화 대사 원문은 100% 보존한 채, 과밀 내면 독백·심리 서술 블록을
 * 인서트 클로즈업 시각 연기 지문과 핵심 1문장 여운 캡션으로 압축·외현화한다.
 */
export function externalizeInnerMonologueToVisualActing(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): ExternalizedMonologueResult {
  const beforeReport = auditWebnovelMonologueDensity(rawScript, format);
  if (beforeReport.captionWallBlockNumbers.length === 0) {
    return {
      transformedScript: rawScript,
      externalizedBlockCount: 0,
      insertedVisualCueCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const rawBlocks = splitScriptIntoBlocks(rawScript);
  const wallSet = new Set(beforeReport.captionWallBlockNumbers);
  const outBlocks: string[] = [];
  let externalizedBlockCount = 0;
  let insertedVisualCueCount = 0;

  for (let i = 0; i < rawBlocks.length; i += 1) {
    const lines = rawBlocks[i]!;
    if (!wallSet.has(i + 1)) {
      outBlocks.push(lines.join("\n"));
      continue;
    }

    const headerLines: string[] = [];
    const dialogueLines: string[] = [];
    const narrationChunks: string[] = [];

    for (const line of lines) {
      const clean = line.trim();
      if (!clean) continue;
      if (CUT_HEADER_RE.test(clean)) {
        headerLines.push(clean);
      } else if (
        DIALOGUE_LINE_RE.test(clean) &&
        !/^\s*\(?(?:나레이션|내레이션|독백)\)?/u.test(clean)
      ) {
        dialogueLines.push(line);
      } else {
        narrationChunks.push(clean);
      }
    }

    const mergedNarr = narrationChunks.join(" ");
    const sentences = mergedNarr
      .split(/(?<=[.?!…])\s+/u)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    // 심리 서술 동사 어미를 간결한 시각 캡션 어조로 압축하고 핵심 첫 문장만 캡션으로 유지
    const leadCaption = (sentences[0] ?? mergedNarr)
      .replace(/라고\s*생각했다\.?/gu, "였다.")
      .replace(/것을\s*깨달았다\.?/gu, "순간이었다.")
      .replace(/마음속으로\s*다짐했다\.?/gu, "눈빛이 단단히 잠겼다.")
      .slice(0, 52)
      .trim();

    const visualCue = selectVisualInsertCue(mergedNarr, i);
    const rebuilt: string[] = [
      ...headerLines,
      visualCue,
      ...(leadCaption ? [`(독백 캡션) ${leadCaption}`] : []),
      ...dialogueLines,
    ];

    outBlocks.push(rebuilt.join("\n"));
    externalizedBlockCount += 1;
    insertedVisualCueCount += 1;
  }

  const transformedScript = outBlocks.join("\n\n");
  return {
    transformedScript,
    externalizedBlockCount,
    insertedVisualCueCount,
    beforeReport,
    afterReport: auditWebnovelMonologueDensity(transformedScript, format),
  };
}

/**
 * 웹소설 원작 각색 시 블록별 내면 독백 밀도와 시각 외현화 판정표를 `.md`로 직렬화한다.
 */
export function exportWebnovelAdaptationDiffReportMd(
  episodeTitle: string,
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): string {
  const report = auditWebnovelMonologueDensity(rawScript, format);
  const lines: string[] = [
    `# ${episodeTitle.trim() || "회차 대본"} · 웹소설 원작 각색 압축 & 내면 독백 시각화 검수표`,
    "",
    `- 시각 외현화(Show-Don't-Tell) 점수: **${report.showDontTellScore}점** (${report.summaryKo})`,
    `- 서술:대사 글자 비중: ${Math.round(report.narrationToDialogueRatio * 100)}% 서술`,
    "",
    "| 구간 | 서술 문장 수 | 대사 줄 수 | 내면 심리 동사 | 캡션 글자수 | 판정 |",
    "| --- | --- | --- | --- | --- | --- |",
  ];

  for (const b of report.blocks) {
    lines.push(
      `| #${b.blockNumber} | ${b.narrationSentenceCount}문장 | ${b.dialogueLineCount}줄 | ${b.mentalVerbCount}회 | ${b.captionCharCount}자 | ${b.isCaptionWall ? "캡션 벽 분할 권장" : "시각 호흡 적정"} |`,
    );
  }
  return lines.join("\n");
}
