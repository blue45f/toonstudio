import type { PlotrCutDialogue } from "./story-beat-types";

export const STORY_CUT_MARKER = /^(?:\[\s*(?:컷|cut|panel)\s*(\d+)\s*\]|\[\s*(\d+)\s*컷\s*\]|(?:컷|cut|panel)\s*(\d+)\s*[:.：]|(\d+)(?:[.)]\s+|\s*컷\s*[:：]))\s*(.*)$/iu;
const SPEAKER = /^([\p{L}\p{M}\p{N} ._'’·-]{1,40})([（(][^()（）\r\n]{1,80}[)）])?\s*[:：]\s*(.*)$/u;
const STAGING = /^(?:장면|장소|배경|카메라|구도|연출|효과음|효과|시간|컷\s*\d+|\d+\s*컷|cut\s*\d+|panel\s*\d+)$/iu;
const NARRATOR = /^(?:나레이션|내레이션|독백|혼잣말|narration|narrator)$/iu;

interface ScriptSpeaker {
  readonly speaker: string;
  readonly text: string;
  readonly narration: boolean;
  readonly direction?: string;
}

export function readStorySpeaker(line: string): ScriptSpeaker | null {
  const match = SPEAKER.exec(line.trim());
  if (!match || STAGING.test((match[1] ?? "").trim())) return null;
  const speaker = (match[1] ?? "").trim();
  const body = (match[3] ?? "").trim();
  const narration = NARRATOR.test(speaker) || /^\((?:나레이션|내레이션|독백|혼잣말)\)/u.test(body);
  const speech = body.replace(/^\((?:나레이션|내레이션|독백|혼잣말)\)\s*/u, "");
  const leading = /^[（(][^()（）\r\n]{1,80}[)）]\s*(?=["“「『])/u.exec(speech)?.[0] ?? "";
  const direction = [match[2], leading.trim()].filter(Boolean).join(" ");
  return { speaker: narration ? "" : speaker, text: speech.slice(leading.length), narration, ...(direction && { direction }) };
}

export interface StoryScriptBucket {
  readonly number?: number;
  readonly actionParts: string[];
  readonly dialogues: PlotrCutDialogue[];
  readonly source: string;
}

export function summarizeStoryScriptCut(bucket: StoryScriptBucket, orderIndex: number): string {
  return bucket.actionParts.join(" ").trim() || bucket.dialogues[0]?.text || `${orderIndex + 1}번 장면`;
}

export const QUOTE_ENDS: Readonly<Record<string, string>> = { '"': '"', "“": "”", "「": "」", "『": "』" };

/** 닫는 따옴표 뒤에 지문이 와도 대사는 그 앞에서 끝난다. */
export function quoteEndIndex(text: string, quote: string, start = 0) {
  const end = QUOTE_ENDS[quote];
  if (!end) return -1;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "\\") { i++; continue; }
    if (text[i] === end) return i;
  }
  return -1;
}

/** 앞줄에서 이어진 대사가 닫힌 자리에서도 지문과 새 화자를 찾는다. */
function readSpeakerTurns(text: string, continued: string | null) {
  const parts: string[] = [];
  let quote = continued;
  let start = 0, cursor = 0;
  while (cursor < text.length) {
    if (!quote) {
      const char = text.charAt(cursor++);
      if (char === "\\") { cursor++; continue; }
      if (!QUOTE_ENDS[char]) continue;
      quote = char;
    }
    const end = quoteEndIndex(text, quote, cursor);
    if (end < 0) break;
    quote = null;
    cursor = end + 1;
    // 화자 이름과 괄호 지문만 살펴보고, 퇴장 같은 지문은 앞 대사에 남긴다.
    const next = text.slice(cursor, cursor + 256).split("\n", 1)[0] ?? "";
    const aside = /^\s*(?:[（(][^()（）\r\n]{1,80}[)）]\s*)*/u.exec(next)?.[0] ?? "";
    if (readStorySpeaker(next.slice(aside.length))) {
      cursor += aside.length;
      parts.push(text.slice(start, cursor).trimEnd());
      start = cursor;
    }
  }
  const last = text.slice(start);
  parts.push(last);
  // 일반 지문 속 따옴표까지 다음 줄의 대사로 간주하지 않는다.
  if (quote && !(continued && start === 0) && !readDialogue(last.trim())?.text.startsWith(quote)) quote = null;
  return { parts, quote };
}

export function splitStorySpeakers(text: string) {
  return readSpeakerTurns(text, null).parts;
}

function readDialogue(line: string): ScriptSpeaker | null {
  const spoken = readStorySpeaker(line);
  if (spoken) return spoken;
  const narrated = /^\[(?:나레이션|내레이션|독백)\]\s*(.*)$/u.exec(line);
  if (narrated) return { speaker: "", text: narrated[1] ?? "", narration: true };
  return QUOTE_ENDS[line[0] ?? ""] ? { speaker: "등장인물", text: line, narration: false } : null;
}

export function nextScriptQuote(line: string, current: string | null): string | null {
  return readSpeakerTurns(line, current).quote;
}

/** 기획에서 사건을 끼워 넣을 때 화자부터 닫는 따옴표까지 한 줄로 다룬다. */
export function readStoryScriptLines(source: string) {
  const lines: { start: number; text: string; dialogue: boolean }[] = [];
  let start = 0, offset = 0;
  let quote: string | null = null;
  for (const line of source.split("\n")) {
    const end = offset + line.length;
    const content = quote ? line : STORY_CUT_MARKER.exec(line.trim())?.[5] ?? line;
    const next = nextScriptQuote(content, quote);
    // 작성 중인 대사가 닫히지 않은 경우에는 뒤의 장면 제목을 숨기지 않는다.
    if (next && end === source.length) {
      for (const part of source.slice(start).split("\n")) {
        lines.push({ start, text: part, dialogue: Boolean(readDialogue(part.trim())) });
        start += part.length + 1;
      }
    } else if (!next) {
      const dialogue = Boolean(quote || readDialogue(content.trim()));
      lines.push({ start, text: source.slice(start, end), dialogue });
      start = end + 1;
    }
    offset = end + 1;
    quote = next;
  }
  return lines;
}

function parseBucket(lines: readonly string[], index: number, number?: number): StoryScriptBucket {
  const actionParts: string[] = [];
  const dialogues: PlotrCutDialogue[] = [];
  let openQuote: string | null = null;
  function quotation(body: string, quote: string) {
    const end = quoteEndIndex(body, quote);
    openQuote = end < 0 ? quote : null;
    if (end < 0) return body;
    const direction = body.slice(end + 1).trim();
    if (direction) actionParts.push(direction);
    return body.slice(0, end);
  }
  function append(raw: string) {
    const line = raw.trim();
    if (!line && !openQuote) return;
    const previous = dialogues.at(-1);
    if (openQuote && previous) {
      dialogues[dialogues.length - 1] = { ...previous, text: previous.text + "\n" + quotation(line, openQuote) };
      return;
    }
    const parsed = readDialogue(line);
    if (!parsed) { actionParts.push(line); return; }
    if (parsed.direction) actionParts.push(parsed.direction);
    const start = parsed.text[0] ?? "";
    const text = QUOTE_ENDS[start] ? quotation(parsed.text.slice(1), start) : parsed.text;
    dialogues.push({
      id: "dlg-" + (index + 1) + "-" + (dialogues.length + 1),
      speaker: parsed.speaker,
      text,
      kind: parsed.narration ? "narration" : "speech",
    });
  }
  for (const line of lines) {
    for (const part of readSpeakerTurns(line, openQuote).parts) append(part);
  }
  return { ...(number !== undefined ? { number } : {}), actionParts, dialogues, source: lines.join("\n") };
}

export function parseStoryScriptCutBody(source: string): StoryScriptBucket {
  return parseBucket(source.split("\n"), 0);
}

/** 열린 여러 줄 대사 안의 컷 표기는 원문으로 남기고 실제 경계만 한 번 읽는다. */
export function scanStoryScript(script: string): StoryScriptBucket[] | null {
  const entries: { lines: string[]; number?: number }[] = [];
  let current: { lines: string[]; number?: number } = { lines: [] };
  let openQuote: string | null = null;
  let foundMarker = false;
  for (const line of script.replace(/\r\n?/gu, "\n").split("\n")) {
    const marker = openQuote ? null : STORY_CUT_MARKER.exec(line.trim());
    if (marker) {
      foundMarker = true;
      if (current.number !== undefined) entries.push(current);
      const number = Number(marker[1] ?? marker[2] ?? marker[3] ?? marker[4]);
      if (!Number.isSafeInteger(number)) throw new Error("컷 번호는 안전하게 읽을 수 있는 정수로 입력해 주세요.");
      const prelude = current.number === undefined ? current.lines : [];
      const rest = marker[5] ?? "";
      current = { number, lines: [...prelude, rest] };
      openQuote = nextScriptQuote(rest, null);
    } else {
      current.lines.push(line);
      openQuote = nextScriptQuote(line, openQuote);
    }
  }
  if (!foundMarker) return null;
  if (current.number !== undefined || current.lines.some((line) => line.trim())) entries.push(current);
  if (entries.length > 2_000) throw new Error("한 문서는 2,000컷까지 편집할 수 있어요. 회차를 나눠 주세요.");
  return entries.map((entry, index) => parseBucket(entry.lines, index, entry.number));
}

export function storyScriptCutNumbers(script: string): readonly number[] {
  return (scanStoryScript(script) ?? []).flatMap((bucket) => bucket.number === undefined ? [] : [bucket.number]);
}

export function parseStoryScriptBuckets(script: string, proseChunks: () => string[]): StoryScriptBucket[] {
  const explicit = scanStoryScript(script);
  if (explicit) return explicit;
  const chunks = proseChunks();
  if (chunks.length > 2_000) throw new Error("한 문서는 2,000컷까지 편집할 수 있어요. 회차를 나눠 주세요.");
  return chunks.map((chunk, index) => parseBucket(chunk.split("\n"), index));
}
