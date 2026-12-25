import { STUDIO_WRITER_ROOM_LIMITS } from "../studio-writer-room";

// ---------------------------------------------------------------------------
// 타입
// ---------------------------------------------------------------------------

export type NovelSpeakerSource = "explicit" | "inferred" | "manual" | "unknown";
export type NovelCutKind = "action" | "dialogue";

export interface NovelDraftCut {
  id: string;
  kind: NovelCutKind;
  text: string;
  /** 대사 컷의 화자 이름. 지문 컷과 화자 미상 대사에서는 null. */
  speaker: string | null;
  speakerSource: NovelSpeakerSource;
}

export interface NovelDraftScene {
  id: string;
  /** 장면 표지에서 온 제목. 없으면 빈 문자열 (표시는 "장면 N" 폴백). */
  title: string;
  cuts: NovelDraftCut[];
}

export interface NovelScriptDraft {
  scenes: NovelDraftScene[];
}

export type NovelParseStatus = "ok" | "empty" | "too-large";

export interface NovelParseStats {
  sourceChars: number;
  sceneCount: number;
  cutCount: number;
  dialogueCount: number;
  actionCount: number;
  unknownSpeakerCount: number;
  /** 등장 순서대로의 화자 이름 목록 (미상 제외). */
  speakers: string[];
}

export interface NovelParseResult {
  status: NovelParseStatus;
  draft: NovelScriptDraft;
  stats: NovelParseStats;
  warnings: string[];
}

// ---------------------------------------------------------------------------
// 상수
// ---------------------------------------------------------------------------

/** 입력 상한 — 작가실 문서 직렬화 예산(2MB)과 정합하는 보수적 한계. 넘으면 자르지 않고 거부한다. */
export const NOVEL_SOURCE_MAX_CHARS = 200_000;

/** 지문 컷 1개의 목표 최대 길이. 문장 경계에서만 자른다. */
const ACTION_CUT_MAX_CHARS = 280;

export const DIALOGUE_TEXT_MAX = STUDIO_WRITER_ROOM_LIMITS.maxDialogueLength;
export const SCENE_SUMMARY_MAX = STUDIO_WRITER_ROOM_LIMITS.maxTextLength;
export const SCENE_HEADING_MAX = STUDIO_WRITER_ROOM_LIMITS.maxShortTextLength;

/** 이름으로 볼 수 없는 단어 — 화자 후보에서 제외한다. */
const SPEAKER_STOPWORDS = new Set([
  "그녀",
  "그대",
  "자신",
  "누구",
  "모두",
  "순간",
  "그때",
  "이때",
  "바로",
  "정말",
  "프롤로그",
  "에필로그",
  "시간",
  "세상",
  "생각",
  "마음",
]);

/** 발화 동사 어간 — 이름+조사 뒤 일정 거리 안에 있으면 그 이름을 화자로 추정한다. */
const SPEECH_VERB_STEMS = [
  "말했",
  "말하",
  "물었",
  "대답했",
  "외쳤",
  "소리쳤",
  "소리 질렀",
  "속삭였",
  "중얼거렸",
  "되물었",
  "덧붙였",
  "이어 말",
] as const;

const QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["“", "”"],
  ["‘", "’"],
  ["「", "」"],
  ["『", "』"],
  ['"', '"'],
  ["'", "'"],
];

// ---------------------------------------------------------------------------
// id 생성
// ---------------------------------------------------------------------------

export type NovelIdFactory = () => string;

/** 결정적 기본 id 생성기 — 호출 순서대로 novel-1, novel-2, … 를 돌려준다. */
export function createNovelIdFactory(prefix = "novel"): NovelIdFactory {
  let counter = 0;
  return () => {
    counter += 1;
    return `${prefix}-${counter}`;
  };
}

// ---------------------------------------------------------------------------
// 문장 분리
// ---------------------------------------------------------------------------

const SENTENCE_RE = /[^.!?…\n]+[.!?…]+["'”’」』)]*\s*|[^.!?…\n]+$/g;

export function splitSentences(text: string): string[] {
  const matches = text.match(SENTENCE_RE) ?? [];
  return matches.map((sentence) => sentence.trim()).filter((sentence) => sentence.length > 0);
}

/** 지문을 문장 단위로 묶어 최대 길이를 넘지 않는 덩어리로 나눈다. 긴 단일 문장은 공백 경계에서 자른다. */
function chunkActionText(text: string): string[] {
  const sentences = splitSentences(text);
  const chunks: string[] = [];
  let current = "";
  const flush = () => {
    if (current) {
      chunks.push(current);
      current = "";
    }
  };
  for (const sentence of sentences) {
    if (sentence.length > ACTION_CUT_MAX_CHARS) {
      flush();
      let rest = sentence;
      while (rest.length > ACTION_CUT_MAX_CHARS) {
        const cut = rest.lastIndexOf(" ", ACTION_CUT_MAX_CHARS);
        const at = cut > ACTION_CUT_MAX_CHARS / 2 ? cut : ACTION_CUT_MAX_CHARS;
        chunks.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) current = rest;
      continue;
    }
    const joined = current ? `${current} ${sentence}` : sentence;
    if (joined.length > ACTION_CUT_MAX_CHARS) {
      flush();
      current = sentence;
    } else {
      current = joined;
    }
  }
  flush();
  return chunks;
}

/** 대사 상한을 넘는 긴 대사를 문장 경계에서 나눈다. */
export function chunkDialogueText(text: string): string[] {
  if (text.length <= DIALOGUE_TEXT_MAX) return [text];
  const chunks: string[] = [];
  let current = "";
  for (const sentence of splitSentences(text)) {
    const joined = current ? `${current} ${sentence}` : sentence;
    if (joined.length > DIALOGUE_TEXT_MAX && current) {
      chunks.push(current);
      current = sentence;
    } else {
      current = joined;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [text.slice(0, DIALOGUE_TEXT_MAX)];
}

// ---------------------------------------------------------------------------
// 화자 추정
// ---------------------------------------------------------------------------

/**
 * 이름+조사 패턴. 조사 뒤에 연결 어미(며·고·자·서)가 바로 붙으면 조사가 아니라
 * 어미의 일부이므로 후보에서 제외한다 — 예: "헐떡이며"의 "이"를 조사로 오인하면
 * "헐떡"이 화자로 둔갑한다.
 */
const NAME_TOKEN_RE = /([가-힣]{2,5})(이|가|은|는|도)(?![며고자서])/g;

/**
 * 지문 덩어리에서 "이름 + 조사 … 발화 동사" 패턴으로 화자를 찾는다.
 * preferLast가 참이면 따옴표에 가장 가까운(마지막) 후보를, 거짓이면 첫 후보를 쓴다.
 * 이름 후보가 발화 동사와 무관하게 등장만 한 경우(예: "민준은 방에 있었다")는 잡지 않는다 —
 * 동사가 일정 거리 안에 있을 때만 추정한다.
 */
function findAttributedSpeaker(chunk: string, preferLast: boolean): string | null {
  if (!chunk) return null;
  const candidates: string[] = [];
  for (const match of chunk.matchAll(NAME_TOKEN_RE)) {
    const name = match[1];
    if (!name || SPEAKER_STOPWORDS.has(name)) continue;
    const after = chunk.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 22);
    if (SPEECH_VERB_STEMS.some((stem) => after.includes(stem))) {
      candidates.push(name);
    }
  }
  if (candidates.length === 0) return null;
  return preferLast ? candidates[candidates.length - 1]! : candidates[0]!;
}

const EXPLICIT_PREFIX_RE = /^([가-힣]{2,5})\s*[:：]\s*(.*)$/;

/** 문서 전체에서 `이름:` 접두사가 반복 등장하는 이름을 모은다 (각본식 표기 판정용). */
export function collectRepeatedPrefixNames(text: string): Set<string> {
  const counts = new Map<string, number>();
  for (const line of text.split("\n")) {
    const match = EXPLICIT_PREFIX_RE.exec(line.trim());
    if (match?.[1] && !SPEAKER_STOPWORDS.has(match[1])) {
      counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
    }
  }
  const names = new Set<string>();
  for (const [name, count] of counts) {
    if (count >= 2) names.add(name);
  }
  return names;
}

// ---------------------------------------------------------------------------
// 장면 분리
// ---------------------------------------------------------------------------

interface RawScene {
  title: string;
  paragraphs: string[];
}

const DIVIDER_LINE_RE = /^\s*([*\-|_=~#]{3,})\s*$/;
const HEADING_LINE_RE = /^#{1,3}\s+(.+)$/;
const CHAPTER_LINE_RE =
  /^\s*(제\s?\d+\s?[장화막](?:[.\s:：].{0,30})?|\d{1,3}\s?[장화](?:[.\s].{0,30})?)$/;
const NUMBER_ONLY_LINE_RE = /^\s*\d{1,4}\s*[.)]\s*$/;

/**
 * 원문을 장면 단위 문단 묶음으로 나눈다.
 * 장면 경계: 표지 줄(구분자·헤딩·장/화 표지·번호 단독 줄), 빈 줄 2개 이상 연속.
 * 빈 줄 1개는 같은 장면 안의 문단 구분이다.
 */
export function splitRawScenes(text: string): RawScene[] {
  const scenes: RawScene[] = [];
  let title = "";
  let paragraphs: string[] = [];
  let paragraphLines: string[] = [];
  let blankRun = 0;

  const flushParagraph = () => {
    const paragraph = paragraphLines.join(" ").replace(/\s+/g, " ").trim();
    paragraphLines = [];
    if (paragraph) paragraphs.push(paragraph);
  };
  const flushScene = (nextTitle: string) => {
    flushParagraph();
    if (paragraphs.length > 0 || title) {
      scenes.push({ title, paragraphs });
    }
    paragraphs = [];
    title = nextTitle;
  };

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      blankRun += 1;
      if (blankRun >= 2) {
        flushScene("");
        blankRun = 0;
      } else {
        flushParagraph();
      }
      continue;
    }
    blankRun = 0;

    const heading = HEADING_LINE_RE.exec(line);
    if (heading?.[1]) {
      flushScene(heading[1].trim());
      continue;
    }
    if (DIVIDER_LINE_RE.test(line) || NUMBER_ONLY_LINE_RE.test(line)) {
      flushScene("");
      continue;
    }
    if (CHAPTER_LINE_RE.test(line)) {
      flushScene(line);
      continue;
    }
    paragraphLines.push(line);
  }
  flushScene("");
  if (scenes.length === 0) scenes.push({ title: "", paragraphs: [] });
  // 마지막 flushScene이 만든 빈 꼬리 장면 제거
  return scenes.filter((scene, index) => scene.paragraphs.length > 0 || scene.title || index === 0);
}

// ---------------------------------------------------------------------------
// 문단 → 컷 분리
// ---------------------------------------------------------------------------

interface QuoteSegment {
  kind: "quote";
  text: string;
  /** 따옴표 바로 앞 지문 (화자 추정용). */
  before: string;
  /** 따옴표 바로 뒤 지문의 첫 문장 (화자 추정용). */
  after: string;
}

type Segment = { kind: "narration"; text: string } | QuoteSegment;

/** 문단을 지문/따옴표 구간으로 나눈다. 닫히지 않은 따옴표는 지문으로 남긴다. */
function segmentParagraph(paragraph: string): Segment[] {
  const segments: Segment[] = [];
  let narration = "";
  let index = 0;

  const pushNarration = () => {
    const text = narration.trim();
    narration = "";
    if (text) segments.push({ kind: "narration", text });
  };

  while (index < paragraph.length) {
    const char = paragraph[index]!;
    const pair = QUOTE_PAIRS.find(([open]) => open === char);
    if (pair) {
      const [open, close] = pair;
      const end = paragraph.indexOf(close, index + open.length);
      if (end > index + open.length) {
        const content = paragraph.slice(index + open.length, end).trim();
        if (content) {
          const before = narration;
          pushNarration();
          segments.push({ kind: "quote", text: content, before, after: "" });
          index = end + close.length;
          continue;
        }
      }
    }
    narration += char;
    index += 1;
  }
  pushNarration();

  // 따옴표 뒤 지문의 첫 문장을 after로 연결한다 (화자 추정용).
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    if (segment?.kind !== "quote") continue;
    const next = segments[i + 1];
    if (next?.kind === "narration") {
      const firstSentence = splitSentences(next.text)[0] ?? next.text;
      segment.after = firstSentence;
    }
  }
  return segments;
}

/** 문단 하나를 컷 배열로 변환한다. */
export function paragraphToCuts(
  paragraph: string,
  repeatedPrefixNames: ReadonlySet<string>,
  createId: NovelIdFactory
): NovelDraftCut[] {
  const cuts: NovelDraftCut[] = [];
  let rest = paragraph;
  let explicitSpeaker: string | null = null;

  const prefix = EXPLICIT_PREFIX_RE.exec(rest);
  if (prefix?.[1] && prefix[2] !== undefined) {
    const name = prefix[1];
    const remainder = prefix[2].trim();
    const startsWithQuote = QUOTE_PAIRS.some(([open]) => remainder.startsWith(open));
    if (startsWithQuote) {
      explicitSpeaker = name;
      rest = remainder;
    } else if (repeatedPrefixNames.has(name) && remainder) {
      // 각본식 단독 표기 — 따옴표 없는 대사 줄.
      for (const chunk of chunkDialogueText(remainder)) {
        cuts.push({
          id: createId(),
          kind: "dialogue",
          text: chunk,
          speaker: name,
          speakerSource: "explicit",
        });
      }
      return cuts;
    }
  }

  for (const segment of segmentParagraph(rest)) {
    if (segment.kind === "narration") {
      for (const chunk of chunkActionText(segment.text)) {
        cuts.push({
          id: createId(),
          kind: "action",
          text: chunk,
          speaker: null,
          speakerSource: "unknown",
        });
      }
      continue;
    }
    let speaker: string | null = null;
    let source: NovelSpeakerSource = "unknown";
    if (explicitSpeaker) {
      speaker = explicitSpeaker;
      source = "explicit";
      explicitSpeaker = null;
    } else {
      const fromBefore = findAttributedSpeaker(segment.before, true);
      const fromAfter = fromBefore ? null : findAttributedSpeaker(segment.after, false);
      const found = fromBefore ?? fromAfter;
      if (found) {
        speaker = found;
        source = "inferred";
      }
    }
    for (const chunk of chunkDialogueText(segment.text)) {
      cuts.push({
        id: createId(),
        kind: "dialogue",
        text: chunk,
        speaker,
        speakerSource: speaker ? source : "unknown",
      });
    }
  }
  return cuts;
}

// ---------------------------------------------------------------------------
// 파서 본체
// ---------------------------------------------------------------------------

export interface ParseNovelOptions {
  createId?: NovelIdFactory;
}
