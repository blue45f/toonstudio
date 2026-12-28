/**
 * 소설 회차 분할·이월 문맥·디렉터 세션 생성 순수 모듈.
 *
 * 긴 소설 원고(최대 200,000자)를 AI 코믹 디렉터의 단일 회차 한도(12,000자) 아래로
 * 나누기 위해 화/장 헤딩을 우선 인식하고, 헤딩이 없거나 한 화가 길면
 * 장면 구분선·빈 줄·문장 경계 순으로 4,000~6,000자 단위로 분할한다(하드 상한 11,000자).
 */

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { createStudioAiComicDirectorSession, type StudioAiComicDirectorSessionDocument } from "../ai/studio-ai-comic-director-session";
import { STUDIO_COMIC_CONTEXT_LIMITS } from "../ai/studio-comic-session-context";
import { writeDirectorDeviceDraft } from "../ai/studio-director-device-draft";
import { NOVEL_SOURCE_MAX_CHARS, parseNovelToScriptDraft } from "./novel-convert";

export const NOVEL_EPISODE_SPLIT_TRIGGER_CHARS = 6_000;
export const NOVEL_EPISODE_TARGET_MIN_CHARS = 4_000;
export const NOVEL_EPISODE_TARGET_MAX_CHARS = 6_000;
export const NOVEL_EPISODE_HARD_MAX_CHARS = 11_000;

export type NovelEpisodeSplitReason = "heading" | "scene-boundary" | "single";

export interface NovelEpisodeChunk {
  readonly index: number;
  readonly id: string;
  readonly title: string;
  readonly sourceText: string;
  readonly charCount: number;
  readonly splitReason: NovelEpisodeSplitReason;
  readonly speakers: readonly string[];
  readonly locations: readonly string[];
}

export interface NovelEpisodeSplitResult {
  readonly status: "ok" | "empty" | "too-large";
  readonly episodes: readonly NovelEpisodeChunk[];
  readonly totalChars: number;
  readonly shouldUseQueue: boolean;
  readonly warnings: readonly string[];
}

export interface NovelCumulativeGlossary {
  readonly characters: readonly string[];
  readonly locations: readonly string[];
}

export interface NovelEpisodeCarryover {
  readonly sourceTitle: string;
  readonly recap: string;
  readonly endingState: string;
  readonly opening: string;
  readonly glossary: NovelCumulativeGlossary;
}

export interface BuildNovelEpisodeDirectorSessionInput {
  readonly episode: NovelEpisodeChunk;
  readonly carryover?: NovelEpisodeCarryover | null;
  readonly workId?: string | null;
  readonly remixSourceWorkId?: string | null;
  readonly actorId?: string | null;
  readonly sessionId?: string;
  readonly sourceSessionId?: string;
  readonly characterNotes?: string;
  readonly writeDraft?: typeof writeDirectorDeviceDraft;
}

const HEADING_LINE_RE =
  /^\s*(?:#{1,3}\s*)?(?:제?\s*\d{1,4}\s*[화장회부편]|[Ee]pisode\s*\d+|[Cc]hapter\s*\d+|Ep\.?\s*\d+|Ch\.?\s*\d+|프롤로그|에필로그|외전\s*\d*)(?:\s*[:.\-—–]\s*.*|\s+.*)?$/u;
const SCENE_DIVIDER_RE = /^\s*(?:\*{3,}|-{3,}|={3,}|#{3,}|◆+|◇+|■+|※+|~\s*~\s*~)\s*$/u;
const LOCATION_MARKER_RE = /(?:^|\n)\s*(?:\[([^\]\n]{2,40})\]|장소\s*:\s*([^\n]{2,40}))/gu;

function clampText(value: string, maxChars: number): string {
  const trimmed = value.trim();
  return trimmed.length <= maxChars ? trimmed : `${trimmed.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

function normalizeHeadingTitle(raw: string, fallbackIndex: number): string {
  return clampText(raw.replace(/^#{1,3}\s*/u, "").trim() || `${fallbackIndex}화`, STUDIO_COMIC_CONTEXT_LIMITS.sessionTitle);
}

interface RawSection {
  readonly title: string;
  readonly body: string;
  readonly fromHeading: boolean;
}

function splitByHeadings(text: string): RawSection[] {
  const sections: RawSection[] = [];
  let title = "";
  let fromHeading = false;
  let buffer: string[] = [];
  const flush = () => {
    const body = buffer.join("\n").trim();
    if (body) sections.push({ title, body, fromHeading });
    buffer = [];
  };
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (HEADING_LINE_RE.test(trimmed) && trimmed.length <= 100) {
      flush();
      title = trimmed;
      fromHeading = true;
    }
    buffer.push(line);
  }
  flush();
  return sections;
}

function splitIntoSceneUnits(body: string): string[] {
  const units: string[] = [];
  let buffer: string[] = [];
  let blankRun = 0;
  const flush = () => {
    const chunk = buffer.join("\n").trim();
    if (chunk) units.push(chunk);
    buffer = [];
    blankRun = 0;
  };
  for (const line of body.split("\n")) {
    if (SCENE_DIVIDER_RE.test(line)) { flush(); continue; }
    if (!line.trim()) {
      blankRun += 1;
      if (blankRun >= 2) { flush(); continue; }
      buffer.push("");
      continue;
    }
    blankRun = 0;
    buffer.push(line);
  }
  flush();
  return units;
}

function splitOversizedUnit(unit: string, hardMax: number): string[] {
  if (unit.length <= hardMax) return [unit];
  const paragraphs = unit.split(/\n{2,}/u).map((part) => part.trim()).filter(Boolean);
  if (paragraphs.length > 1) return packUnits(paragraphs, NOVEL_EPISODE_TARGET_MAX_CHARS, hardMax);
  const sentences = unit.split(/(?<=[.!?…。！？])\s+|\n/u).map((part) => part.trim()).filter(Boolean);
  if (sentences.length > 1) return packUnits(sentences, NOVEL_EPISODE_TARGET_MAX_CHARS, hardMax);
  const slices: string[] = [];
  for (let cursor = 0; cursor < unit.length; cursor += hardMax) {
    const piece = unit.slice(cursor, cursor + hardMax).trim();
    if (piece) slices.push(piece);
  }
  return slices;
}

function packUnits(units: readonly string[], targetMax: number, hardMax: number): string[] {
  const chunks: string[] = [];
  let current = "";
  const commit = () => { if (current.trim()) chunks.push(current.trim()); current = ""; };
  for (const rawUnit of units) {
    for (const piece of splitOversizedUnit(rawUnit, hardMax)) {
      if (!current) { current = piece; continue; }
      const joined = `${current}\n\n${piece}`;
      const exceedsHard = joined.length > hardMax;
      const meetsMinAndExceedsTarget = current.length >= NOVEL_EPISODE_TARGET_MIN_CHARS && joined.length > targetMax;
      const exceedsTargetHalf = joined.length > targetMax && current.length >= targetMax * 0.5;
      if (exceedsHard || meetsMinAndExceedsTarget || exceedsTargetHalf) {
        commit();
        current = piece;
      } else {
        current = joined;
      }
    }
  }
  commit();
  return chunks;
}

function extractLocations(sourceText: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  LOCATION_MARKER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LOCATION_MARKER_RE.exec(sourceText)) !== null) {
    const raw = (match[1] ?? match[2] ?? "").trim();
    if (!raw || raw.length < 2 || seen.has(raw)) continue;
    seen.add(raw);
    found.push(raw);
    if (found.length >= 24) break;
  }
  return found;
}

function buildChunk(index: number, title: string, sourceText: string, splitReason: NovelEpisodeSplitReason): NovelEpisodeChunk {
  const parsed = parseNovelToScriptDraft(sourceText);
  return {
    index,
    id: `episode-${index}`,
    title: normalizeHeadingTitle(title, index),
    sourceText,
    charCount: sourceText.length,
    splitReason,
    speakers: parsed.status === "ok" ? parsed.stats.speakers : [],
    locations: extractLocations(sourceText),
  };
}

/**
 * 소설 원고를 회차 목록으로 분할한다.
 * 화/장 헤딩을 우선 유지하고, 헤딩이 없거나 11,000자를 넘으면 장면 경계 기준으로 4,000~6,000자로 나눈다.
 */
export function splitNovelIntoEpisodes(source: string): NovelEpisodeSplitResult {
  const normalized = source.replace(/\r\n?/gu, "\n").trim();
  if (!normalized) {
    return { status: "empty", episodes: [], totalChars: 0, shouldUseQueue: false, warnings: ["분할할 소설 원고가 비어 있어요."] };
  }
  if (normalized.length > NOVEL_SOURCE_MAX_CHARS) {
    return {
      status: "too-large",
      episodes: [],
      totalChars: normalized.length,
      shouldUseQueue: false,
      warnings: [`원고가 최대 ${NOVEL_SOURCE_MAX_CHARS.toLocaleString("ko-KR")}자를 넘었어요. 파일이나 회차 단위로 나눠 붙여넣어 주세요.`],
    };
  }
  const sections = splitByHeadings(normalized);
  const episodes: NovelEpisodeChunk[] = [];
  const warnings: string[] = [];
  for (const section of sections) {
    const needsSubSplit =
      section.body.length > NOVEL_EPISODE_HARD_MAX_CHARS ||
      (!section.fromHeading && section.body.length > NOVEL_EPISODE_TARGET_MAX_CHARS);
    if (!needsSubSplit) {
      const reason: NovelEpisodeSplitReason = section.fromHeading || sections.length > 1 ? "heading" : "single";
      episodes.push(buildChunk(episodes.length + 1, section.title, section.body, reason));
      continue;
    }
    const packed = packUnits(splitIntoSceneUnits(section.body), NOVEL_EPISODE_TARGET_MAX_CHARS, NOVEL_EPISODE_HARD_MAX_CHARS);
    if (section.fromHeading && packed.length > 1) {
      warnings.push(`“${normalizeHeadingTitle(section.title, episodes.length + 1)}” 구간이 길어 장면 경계 기준으로 ${packed.length}개로 나눴어요.`);
    }
    packed.forEach((chunkText, partIndex) => {
      const baseTitle = section.title ? normalizeHeadingTitle(section.title, episodes.length + 1) : `${episodes.length + 1}화`;
      const partTitle = packed.length > 1 && section.title ? `${baseTitle} (${partIndex + 1}/${packed.length})` : baseTitle;
      episodes.push(buildChunk(episodes.length + 1, partTitle, chunkText, "scene-boundary"));
    });
  }
  return {
    status: "ok",
    episodes,
    totalChars: normalized.length,
    shouldUseQueue: normalized.length > NOVEL_EPISODE_SPLIT_TRIGGER_CHARS || episodes.length >= 2,
    warnings,
  };
}

function summarizeLines(text: string, take: "head" | "tail", maxLines: number): string {
  const lines = text.split(/\n+/u).map((line) => line.trim()).filter((line) => line.length > 0 && !SCENE_DIVIDER_RE.test(line));
  return (take === "head" ? lines.slice(0, maxLines) : lines.slice(-maxLines)).join(" ");
}

/** 대상 회차 직전까지의 누적 도감(인물·장소)과 이월 요약을 계산한다. */
export function buildNovelEpisodeCarryover(episodes: readonly NovelEpisodeChunk[], targetEpisodeIndex: number): NovelEpisodeCarryover {
  const safeIndex = Math.max(0, Math.min(targetEpisodeIndex, Math.max(0, episodes.length - 1)));
  const prior = episodes.slice(0, safeIndex);
  const current = episodes[safeIndex];
  const previous = prior.at(-1);
  const characters: string[] = [];
  const locations: string[] = [];
  const seenChars = new Set<string>();
  const seenLocs = new Set<string>();
  for (const episode of [...prior, ...(current ? [current] : [])]) {
    for (const speaker of episode.speakers) if (!seenChars.has(speaker)) { seenChars.add(speaker); characters.push(speaker); }
    for (const location of episode.locations) if (!seenLocs.has(location)) { seenLocs.add(location); locations.push(location); }
  }
  const recap = clampText(prior.map((ep) => `${ep.title}: ${clampText(summarizeLines(ep.sourceText, "head", 2), 200)}`).join("\n"), STUDIO_COMIC_CONTEXT_LIMITS.recap);
  const endingState = previous ? clampText(summarizeLines(previous.sourceText, "tail", 3), STUDIO_COMIC_CONTEXT_LIMITS.endingState) : "";
  const opening = current ? clampText(summarizeLines(current.sourceText, "head", 3), STUDIO_COMIC_CONTEXT_LIMITS.opening) : "";
  return {
    sourceTitle: clampText(previous?.title ?? current?.title ?? "이전 회차", STUDIO_COMIC_CONTEXT_LIMITS.title),
    recap,
    endingState,
    opening,
    glossary: { characters, locations },
  };
}

function directorComposeHref(sessionId: string, workId?: string | null, remixSourceWorkId?: string | null): string {
  const encoded = encodeURIComponent(sessionId);
  if (workId) return `/studio/work/${encodeURIComponent(workId)}/compose/${encoded}`;
  if (remixSourceWorkId) return `/studio/remix/${encodeURIComponent(remixSourceWorkId)}/compose/${encoded}`;
  return `/studio/compose/${encoded}`;
}

/** 선택한 회차로 AI 코믹 디렉터 세션 초안을 기기 저장소에 기록하고 compose 경로를 반환한다. */
export async function buildNovelEpisodeDirectorSession(
  input: BuildNovelEpisodeDirectorSessionInput,
): Promise<{ readonly session: StudioAiComicDirectorSessionDocument; readonly href: string }> {
  const { episode, carryover = null, workId = null, remixSourceWorkId = null, actorId = null } = input;
  if (episode.sourceText.length > STUDIO_COMIC_CONTEXT_LIMITS.story) {
    throw new Error("선택한 회차가 단일 회차 원고 한도(12,000자)를 넘어요.");
  }
  const sessionId = input.sessionId ?? createSecureRandomUuid("이 브라우저에서 새 연출 초안 ID를 만들 수 없어요.");
  const glossaryNotes = carryover
    ? [
        carryover.glossary.characters.length ? `등장인물: ${carryover.glossary.characters.join(", ")}` : "",
        carryover.glossary.locations.length ? `장소: ${carryover.glossary.locations.join(", ")}` : "",
      ].filter(Boolean).join("\n")
    : "";
  const characterDescription = clampText([input.characterNotes?.trim() ?? "", glossaryNotes].filter(Boolean).join("\n\n"), 4_000);
  const sourceSessionId = input.sourceSessionId && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u.test(input.sourceSessionId)
    ? input.sourceSessionId
    : "novel-episode-source";
  const previousEpisodeContext = carryover?.recap.trim()
    ? {
        sourceSessionId,
        sourceRevision: 1,
        sourceTitle: clampText(carryover.sourceTitle, STUDIO_COMIC_CONTEXT_LIMITS.title),
        recap: clampText(carryover.recap, STUDIO_COMIC_CONTEXT_LIMITS.recap),
        endingState: clampText(carryover.endingState, STUDIO_COMIC_CONTEXT_LIMITS.endingState),
        opening: clampText(carryover.opening, STUDIO_COMIC_CONTEXT_LIMITS.opening),
      }
    : undefined;
  const session = createStudioAiComicDirectorSession({
    id: sessionId,
    workId,
    remixSourceWorkId,
    title: clampText(episode.title, STUDIO_COMIC_CONTEXT_LIMITS.sessionTitle),
    entrySource: "episode-script",
    storyText: episode.sourceText,
    characterDescription,
    previousEpisodeContext,
  });
  const writeDraft = input.writeDraft ?? writeDirectorDeviceDraft;
  await writeDraft(session.id, null, JSON.stringify(session), actorId);
  return { session, href: directorComposeHref(session.id, workId, remixSourceWorkId) };
}
