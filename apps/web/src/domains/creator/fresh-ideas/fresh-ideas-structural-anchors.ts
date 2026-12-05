/**
 * Multimodal Structural Anchor Extractor (REQ-011 ~ REQ-020).
 * Extracts concrete structural metadata by source kind without external network calls:
 * - youtube-transcript: [MM:SS] / [HH:MM:SS] timestamped chapters
 * - sheet-csv: CSV or Markdown pipe-table headers & data row count
 * - meeting-transcript: Speaker turns ("발화자: ...")
 * - changelog-pr: Conventional commit items (feat/fix/perf/refactor) & #PR numbers
 * - community-comments: Reader pushback & question sentences
 */

import type { FreshIdeasSourceKind } from "./fresh-ideas-contracts";

export interface TranscriptChapterAnchor {
  readonly timestamp: string;
  readonly titleKo: string;
}

export interface TabularStructureSummary {
  readonly headers: readonly string[];
  readonly dataRowCount: number;
}

export interface SpeakerTurnAnchor {
  readonly speaker: string;
  readonly statementKo: string;
}

export interface MultimodalStructuralAnchors {
  readonly chapters: readonly TranscriptChapterAnchor[];
  readonly tabular: TabularStructureSummary | null;
  readonly speakerTurns: readonly SpeakerTurnAnchor[];
  readonly releaseItems: readonly string[];
  readonly readerObjections: readonly string[];
  readonly summaryBadgesKo: readonly string[];
}

export interface StructuralAnchorSourceInput {
  readonly title: string;
  readonly kind: FreshIdeasSourceKind;
  readonly content: string;
}

function parseTranscriptChapters(text: string): readonly TranscriptChapterAnchor[] {
  const results: TranscriptChapterAnchor[] = [];
  const seen = new Set<string>();
  const regex = /(?:\[|\b)(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|\b)\s*[-·:]?\s*([^\n[\]]{3,90})/gu;
  for (const match of text.matchAll(regex)) {
    const timestamp = match[1]?.trim();
    const rawLabel = match[2]?.replace(/\s+/gu, " ").trim();
    if (!timestamp || !rawLabel || seen.has(timestamp)) continue;
    seen.add(timestamp);
    results.push(Object.freeze({ timestamp, titleKo: rawLabel }));
    if (results.length >= 8) break;
  }
  return Object.freeze(results);
}

function parseMarkdownOrCsvTable(text: string): TabularStructureSummary | null {
  const lines = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  // 1) Markdown pipe table: | col1 | col2 |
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
    const dataRows = pipeLines.slice(1).filter((row) => !/^[\s|:-]+$/u.test(row));
    if (headers.length >= 2 && dataRows.length >= 1) {
      return Object.freeze({
        headers: Object.freeze(headers.slice(0, 8)),
        dataRowCount: dataRows.length,
      });
    }
  }

  // 2) Comma or tab-separated tabular lines
  const delimiter = lines.some((l) => l.includes("\t")) ? "\t" : ",";
  const csvCandidates = lines.filter((line) => {
    const parts = line.split(delimiter);
    return parts.length >= 3 && parts.length <= 14 && !/[.?!]$/u.test(line);
  });
  if (csvCandidates.length >= 2) {
    const headers = csvCandidates[0]!
      .split(delimiter)
      .map((cell) => cell.replace(/^"|"$/gu, "").trim())
      .filter(Boolean);
    if (headers.length >= 2) {
      return Object.freeze({
        headers: Object.freeze(headers.slice(0, 8)),
        dataRowCount: csvCandidates.length - 1,
      });
    }
  }

  return null;
}

function parseSpeakerTurns(text: string): readonly SpeakerTurnAnchor[] {
  const turns: SpeakerTurnAnchor[] = [];
  const lines = text.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
  const lineRe = /^(?:\[([가-힣A-Za-z0-9\s·_-]{2,20})\]|([가-힣A-Za-z0-9·_-]{2,16}(?:\s*(?:PD|작가|팀장|리드|어시|담당|PM|대표))?))\s*:\s*(.{6,180})$/u;
  const reservedPrefixes = new Set([
    "출처", "참고", "요약", "주제", "결론", "전제", "메모", "일시", "장소",
    "핵심", "문제", "원인", "대안", "비고", "링크", "제목",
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

function parseReleaseItems(text: string): readonly string[] {
  const items: string[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/u).map((l) => l.replace(/^[-*•]\s*/u, "").trim()).filter(Boolean);
  for (const line of lines) {
    if (
      /^(?:feat|fix|perf|refactor|chore|docs|test)(?:\([^)]+\))?:/iu.test(line) ||
      /#\d{2,6}\b/u.test(line)
    ) {
      const normalized = line.slice(0, 120);
      if (!seen.has(normalized)) {
        seen.add(normalized);
        items.push(normalized);
      }
    }
    if (items.length >= 8) break;
  }
  return Object.freeze(items);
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

export function extractMultimodalStructuralAnchors(
  sources: readonly StructuralAnchorSourceInput[],
): MultimodalStructuralAnchors {
  const fullContent = sources.map((s) => s.content).join("\n");
  const kinds = new Set(sources.map((s) => s.kind));

  const chapters = parseTranscriptChapters(fullContent);
  const tabular =
    kinds.has("sheet-csv") || fullContent.includes("|") || fullContent.includes("\t")
      ? parseMarkdownOrCsvTable(fullContent)
      : null;
  const speakerTurns = parseSpeakerTurns(fullContent);
  const releaseItems = parseReleaseItems(fullContent);
  const readerObjections =
    kinds.has("community-comments") || kinds.has("multi-doc") || kinds.has("meeting-transcript")
      ? parseReaderObjections(fullContent)
      : Object.freeze([]);

  const badges: string[] = [];
  if (chapters.length > 0) {
    badges.push(`타임코드 챕터 ${chapters.length}개 (${chapters[0]!.timestamp}~)`);
  }
  if (tabular) {
    badges.push(`표 열 ${tabular.headers.length}개(${tabular.headers.slice(0, 3).join("·")}) · 데이터 ${tabular.dataRowCount}행`);
  }
  if (speakerTurns.length > 0) {
    const distinctSpeakers = Array.from(new Set(speakerTurns.map((t) => t.speaker)));
    badges.push(`발화자 ${distinctSpeakers.length}명 · 발언 ${speakerTurns.length}건`);
  }
  if (releaseItems.length > 0) {
    badges.push(`릴리즈 변경점 ${releaseItems.length}건`);
  }
  if (readerObjections.length > 0) {
    badges.push(`현장 질문·반론 ${readerObjections.length}건`);
  }

  return Object.freeze({
    chapters,
    tabular,
    speakerTurns,
    releaseItems,
    readerObjections,
    summaryBadgesKo: Object.freeze(badges),
  });
}
