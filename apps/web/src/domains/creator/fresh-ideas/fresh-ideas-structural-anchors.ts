/**
 * Multimodal Structural Anchor Extractor (REQ-011 ~ REQ-020).
 * Extracts concrete structural metadata by source kind without external network calls:
 * - youtube-transcript: [MM:SS] / [HH:MM:SS] timestamped chapters + tension pivot chapter
 * - sheet-csv: CSV or Markdown pipe-table headers, data row count & peak numeric outlier cell
 * - meeting-transcript: Speaker turns ("발화자: ...") & direct priority clash synthesis
 * - changelog-pr: Conventional commits, Breaking/Feat/Fix/Perf bullets & #PR numbers
 * - community-comments: Reader pushback & question sentences
 * - visual-diagram: Arrow state/process flows ("A -> B -> C" / "A → B → C", REQ-020)
 * - self-past-post: 2018~2025 -> 2026 temporal delta refresh signal
 */

import type { FreshIdeasSourceKind } from "./fresh-ideas-contracts";

export interface TranscriptChapterAnchor {
  readonly timestamp: string;
  readonly titleKo: string;
  readonly isPivot?: boolean;
}

export interface TabularStructureSummary {
  readonly headers: readonly string[];
  readonly dataRowCount: number;
  readonly peakCellSummaryKo: string;
}

export interface SpeakerTurnAnchor {
  readonly speaker: string;
  readonly statementKo: string;
}

export interface ReleaseChangeBreakdown {
  readonly breakingCount: number;
  readonly featCount: number;
  readonly fixCount: number;
  readonly perfCount: number;
}

export interface MultimodalQuickPreset {
  readonly id: "csv-table" | "youtube-chapters" | "changelog-pr" | "visual-diagram";
  readonly badgeKo: string;
  readonly kind: FreshIdeasSourceKind;
  readonly titleKo: string;
  readonly contentKo: string;
}

export interface MultimodalStructuralAnchors {
  readonly chapters: readonly TranscriptChapterAnchor[];
  readonly pivotChapter: TranscriptChapterAnchor | null;
  readonly tabular: TabularStructureSummary | null;
  readonly speakerTurns: readonly SpeakerTurnAnchor[];
  readonly speakerClashSummaryKo: string;
  readonly releaseItems: readonly string[];
  readonly releaseBreakdown: ReleaseChangeBreakdown | null;
  readonly readerObjections: readonly string[];
  readonly diagramFlows: readonly string[];
  readonly temporalRefreshSummaryKo: string;
  readonly summaryBadgesKo: readonly string[];
}

export interface StructuralAnchorSourceInput {
  readonly title: string;
  readonly kind: FreshIdeasSourceKind;
  readonly content: string;
  readonly publishedYear?: number;
}

export const MULTIMODAL_QUICK_PRESETS: readonly MultimodalQuickPreset[] = Object.freeze([
  {
    id: "csv-table",
    badgeKo: "정량 CSV 표 프리셋",
    kind: "sheet-csv",
    titleKo: "주간 70컷 공정별 소요시간·반려율 정량 시트",
    contentKo: [
      "공정,소요시간,반려율",
      "콘티,110,12",
      "선화보정,285,44",
      "식자검수,95,18",
    ].join("\n"),
  },
  {
    id: "youtube-chapters",
    badgeKo: "타임코드 자막 프리셋",
    kind: "youtube-transcript",
    titleKo: "웹툰 연출 디렉터 토크 자막 로그",
    contentKo: [
      "[00:00] 도입 훅과 첫 스크롤 시선 고정",
      "[03:40] 하지만 클로즈업 외곽선이 얇아지면 하이라이트 몰입이 급락한다",
      "[08:15] 3컷 압축 리듬 실전 체크리스트",
    ].join("\n"),
  },
  {
    id: "changelog-pr",
    badgeKo: "릴리즈 PR 노트 프리셋",
    kind: "changelog-pr",
    titleKo: "스튜디오 에디터 릴리즈 노트 #3280",
    contentKo: [
      "- Breaking: 구형 외곽선 캐시 포맷 제거 (#3280)",
      "- Feat: 375px 세로 스크롤 밀도 가드 추가",
      "- Fix: 말풍선 줄바꿈 떨림 패치",
    ].join("\n"),
  },
  {
    id: "visual-diagram",
    badgeKo: "도식 흐름 프리셋",
    kind: "visual-diagram",
    titleKo: "주간 연재 선화·식자 파이프라인 흐름도",
    contentKo: [
      "콘티 확정 -> 3D 카메라 배치 -> 선화 보정 -> 말풍선 식자",
      "하지만 선화 보정 단계에서 반려 시 콘티 확정으로 역방향 재검수 루프가 발생한다.",
    ].join("\n"),
  },
]);

const PIVOT_KEYWORD_RE = /하지만|그러나|반전|병목|이탈|문제|실패|급락|역설|반면|오히려/u;

function parseTranscriptChapters(text: string): readonly TranscriptChapterAnchor[] {
  const results: TranscriptChapterAnchor[] = [];
  const seen = new Set<string>();
  const regex = /(?:\[|\b)(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|\b)\s*[-·:]?\s*([^\n[\]]{3,90})/gu;
  for (const match of text.matchAll(regex)) {
    const timestamp = match[1]?.trim();
    const rawLabel = match[2]?.replace(/\s+/gu, " ").trim();
    if (!timestamp || !rawLabel || seen.has(timestamp)) continue;
    seen.add(timestamp);
    results.push(
      Object.freeze({
        timestamp,
        titleKo: rawLabel,
        isPivot: PIVOT_KEYWORD_RE.test(rawLabel),
      }),
    );
    if (results.length >= 8) break;
  }
  return Object.freeze(results);
}

function findPeakCellSummary(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  let bestVal = -Infinity;
  let bestSummary = "";
  for (const cells of rows) {
    const rowLabel = cells[0]?.trim() || "핵심 행";
    for (let colIdx = 1; colIdx < Math.min(cells.length, headers.length); colIdx += 1) {
      const rawCell = cells[colIdx]?.replace(/[,%\s]/gu, "") ?? "";
      const num = Number(rawCell);
      if (Number.isFinite(num) && rawCell.length > 0 && num > bestVal) {
        bestVal = num;
        bestSummary = `${rowLabel} · ${headers[colIdx]} ${cells[colIdx]?.trim()}`;
      }
    }
  }
  return bestSummary;
}

function parseMarkdownOrCsvTable(text: string): TabularStructureSummary | null {
  const lines = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const pipeLines = lines.filter((line) => line.includes("|") && line.split("|").length >= 3);
  if (pipeLines.length >= 2) {
    const parseCells = (row: string) =>
      row
        .replace(/^\|/u, "")
        .replace(/\|$/u, "")
        .split("|")
        .map((c) => c.trim())
        .filter((c) => c.length > 0);
    const headers = parseCells(pipeLines[0]!);
    const dataRows = pipeLines
      .slice(1)
      .filter((row) => !/^[\s|:-]+$/u.test(row))
      .map(parseCells);
    if (headers.length >= 2 && dataRows.length >= 1) {
      const clampedHeaders = Object.freeze(headers.slice(0, 8));
      return Object.freeze({
        headers: clampedHeaders,
        dataRowCount: dataRows.length,
        peakCellSummaryKo: findPeakCellSummary(clampedHeaders, dataRows),
      });
    }
  }

  const delimiter = lines.some((l) => l.includes("\t")) ? "\t" : ",";
  const csvCandidates = lines.filter((line) => {
    const parts = line.split(delimiter);
    return parts.length >= 3 && parts.length <= 14 && !/[.?!]$/u.test(line);
  });
  if (csvCandidates.length >= 2) {
    const splitRow = (row: string) =>
      row
        .split(delimiter)
        .map((cell) => cell.replace(/^"|"$/gu, "").trim())
        .filter(Boolean);
    const headers = splitRow(csvCandidates[0]!);
    const dataRows = csvCandidates.slice(1).map(splitRow);
    if (headers.length >= 2 && dataRows.length >= 1) {
      const clampedHeaders = Object.freeze(headers.slice(0, 8));
      return Object.freeze({
        headers: clampedHeaders,
        dataRowCount: dataRows.length,
        peakCellSummaryKo: findPeakCellSummary(clampedHeaders, dataRows),
      });
    }
  }

  return null;
}

function parseSpeakerTurns(text: string): readonly SpeakerTurnAnchor[] {
  const turns: SpeakerTurnAnchor[] = [];
  const lines = text.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
  const lineRe =
    /^(?:\[([가-힣A-Za-z0-9\s·_-]{2,20})\]|([가-힣A-Za-z0-9·_-]{2,16}(?:\s*(?:PD|작가|팀장|리드|어시|담당|PM|대표))?))\s*:\s*(.{6,180})$/u;
  const reservedPrefixes = new Set([
    "출처", "참고", "요약", "주제", "결론", "전제", "메모", "일시", "장소",
    "핵심", "문제", "원인", "대안", "비고", "링크", "제목", "Breaking", "Feat", "Fix", "Perf",
  ]);

  for (const line of lines) {
    const m = lineRe.exec(line);
    if (!m) continue;
    const speaker = (m[1] ?? m[2] ?? "").trim();
    const statementKo = (m[3] ?? "").trim();
    if (!speaker || !statementKo || reservedPrefixes.has(speaker)) continue;
    turns.push(Object.freeze({ speaker, statementKo }));
    if (turns.length >= 8) break;
  }
  return Object.freeze(turns);
}

function parseReleaseItemsAndBreakdown(text: string): {
  readonly items: readonly string[];
  readonly breakdown: ReleaseChangeBreakdown | null;
} {
  const items: string[] = [];
  const seen = new Set<string>();
  let breakingCount = 0;
  let featCount = 0;
  let fixCount = 0;
  let perfCount = 0;
  const lines = text.split(/\r?\n/u).map((l) => l.replace(/^[-*•]\s*/u, "").trim()).filter(Boolean);

  for (const line of lines) {
    const isBreaking = /^(?:breaking(?:\s+change)?|major)(?:\([^)]+\))?:/iu.test(line);
    const isFeat = /^feat(?:\([^)]+\))?:/iu.test(line);
    const isFix = /^fix(?:\([^)]+\))?:/iu.test(line);
    const isPerf = /^perf(?:\([^)]+\))?:/iu.test(line);
    const isOtherCommit = /^(?:refactor|chore|docs|test)(?:\([^)]+\))?:/iu.test(line) || /#\d{2,6}\b/u.test(line);

    if (isBreaking || isFeat || isFix || isPerf || isOtherCommit) {
      if (isBreaking) breakingCount += 1;
      if (isFeat) featCount += 1;
      if (isFix) fixCount += 1;
      if (isPerf) perfCount += 1;
      const normalized = line.slice(0, 120);
      if (!seen.has(normalized)) {
        seen.add(normalized);
        items.push(normalized);
      }
    }
    if (items.length >= 8) break;
  }

  const hasTyped = breakingCount + featCount + fixCount + perfCount > 0;
  return {
    items: Object.freeze(items),
    breakdown: hasTyped
      ? Object.freeze({ breakingCount, featCount, fixCount, perfCount })
      : null,
  };
}

function parseReaderObjections(text: string): readonly string[] {
  const objections: string[] = [];
  const sentences = text
    .split(/(?<=[.?!。])\s+|\r?\n+/u)
    .map((s) => s.replace(/^[-*•>]\s*/u, "").trim())
    .filter((s) => s.length >= 10 && s.length <= 160);

  for (const sentence of sentences) {
    if (
      sentence.endsWith("?") ||
      /하지만|그런데|반면|아쉬운|문제는|어렵|부담|막히|왜\s|안\s*들어온|멈추/u.test(sentence)
    ) {
      objections.push(sentence);
    }
    if (objections.length >= 5) break;
  }
  return Object.freeze(objections);
}

function parseDiagramFlows(text: string): readonly string[] {
  const flows: string[] = [];
  for (const line of text.split(/\r?\n/u)) {
    if (!/(?:->|→|⇒)/u.test(line)) continue;
    const steps = line
      .split(/\s*(?:->|→|⇒)\s*/u)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length <= 48);
    if (steps.length >= 2) flows.push(steps.join(" → "));
    if (flows.length >= 4) break;
  }
  return Object.freeze(Array.from(new Set(flows)));
}

function detectTemporalRefreshSignal(sources: readonly StructuralAnchorSourceInput[], fullText: string): string {
  const explicitPastYear = sources
    .map((s) => s.publishedYear)
    .find((yr): yr is number => typeof yr === "number" && yr >= 2018 && yr <= 2025);
  const yearMatch = /(201[89]|202[0-5])\s*년/u.exec(
    `${sources.map((s) => s.title).join(" ")}\n${fullText}`,
  );
  const pastYear = explicitPastYear ?? (yearMatch?.[1] ? Number(yearMatch[1]) : null);
  if (!pastYear && !sources.some((s) => s.kind === "self-past-post")) return "";
  const labelYear = pastYear ? `${pastYear}년` : "과거 발행본";
  return `${labelYear} 기준 전제를 2026년 현재 제작·자동화 기준선으로 재검증`;
}

export function extractMultimodalStructuralAnchors(
  sources: readonly StructuralAnchorSourceInput[],
): MultimodalStructuralAnchors {
  const fullContent = sources.map((s) => s.content).join("\n");
  const kinds = new Set(sources.map((s) => s.kind));

  const chapters = parseTranscriptChapters(fullContent);
  const pivotChapter = chapters.find((ch) => ch.isPivot) ?? (chapters.length >= 2 ? chapters[1]! : chapters[0] ?? null);
  const tabular =
    kinds.has("sheet-csv") || fullContent.includes("|") || fullContent.includes("\t") || /,.*,/.test(fullContent)
      ? parseMarkdownOrCsvTable(fullContent)
      : null;
  const speakerTurns = parseSpeakerTurns(fullContent);
  const distinctSpeakers = Array.from(new Set(speakerTurns.map((t) => t.speaker)));
  const speakerClashSummaryKo =
    distinctSpeakers.length >= 2
      ? `${distinctSpeakers[0]} ↔ ${distinctSpeakers[1]} 관점 교차 (${speakerTurns[1]!.statementKo.slice(0, 44)})`
      : "";

  const { items: releaseItems, breakdown: releaseBreakdown } = parseReleaseItemsAndBreakdown(fullContent);
  const readerObjections =
    kinds.has("community-comments") || kinds.has("multi-doc") || kinds.has("meeting-transcript")
      ? parseReaderObjections(fullContent)
      : Object.freeze([]);
  const diagramFlows = parseDiagramFlows(fullContent);
  const temporalRefreshSummaryKo = detectTemporalRefreshSignal(sources, fullContent);

  const badges: string[] = [];
  if (chapters.length > 0) {
    badges.push(
      pivotChapter
        ? `타임코드 챕터 ${chapters.length}개 (전환 ${pivotChapter.timestamp})`
        : `타임코드 챕터 ${chapters.length}개 (${chapters[0]!.timestamp}~)`,
    );
  }
  if (tabular) {
    const peakSuffix = tabular.peakCellSummaryKo ? ` · 피크 ${tabular.peakCellSummaryKo}` : "";
    badges.push(
      `표 열 ${tabular.headers.length}개(${tabular.headers.slice(0, 3).join("·")}) · 데이터 ${tabular.dataRowCount}행${peakSuffix}`,
    );
  }
  if (speakerTurns.length > 0) {
    badges.push(`발화자 ${distinctSpeakers.length}명 · 발언 ${speakerTurns.length}건`);
  }
  if (releaseItems.length > 0) {
    const breakingTag =
      releaseBreakdown && releaseBreakdown.breakingCount > 0
        ? ` (Breaking ${releaseBreakdown.breakingCount})`
        : "";
    badges.push(`릴리즈 변경점 ${releaseItems.length}건${breakingTag}`);
  }
  if (readerObjections.length > 0) {
    badges.push(`현장 질문·반론 ${readerObjections.length}건`);
  }
  if (diagramFlows.length > 0) {
    badges.push(`도식 흐름 ${diagramFlows.length}건 (${diagramFlows[0]})`);
  }
  if (temporalRefreshSummaryKo) {
    badges.push(temporalRefreshSummaryKo);
  }

  return Object.freeze({
    chapters,
    pivotChapter,
    tabular,
    speakerTurns,
    speakerClashSummaryKo,
    releaseItems,
    releaseBreakdown,
    readerObjections,
    diagramFlows,
    temporalRefreshSummaryKo,
    summaryBadgesKo: Object.freeze(badges),
  });
}
