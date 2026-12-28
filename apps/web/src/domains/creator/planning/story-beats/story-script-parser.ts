import type { PlotrCutDialogue } from "./story-beat-types";

export const STORY_CUT_MARKER = /^(?:\[\s*(?:컷|cut|panel)\s*(\d+)\s*\]|\[\s*(\d+)\s*컷\s*\]|(?:컷|cut|panel)\s*(\d+)\s*[:.：]|(\d+)(?:[.)]\s+|\s*컷\s*[:：]))\s*(.*)$/iu;
const SPEAKER = /^([\p{L}\p{M}\p{N} ._'’·-]{1,40})\s*[:：]\s*(.*)$/u;
const STAGING = /^(?:장면|장소|배경|카메라|구도|연출|효과음|효과|시간|컷\s*\d+|\d+\s*컷|cut\s*\d+|panel\s*\d+)$/iu;
const NARRATOR = /^(?:나레이션|내레이션|독백|혼잣말|narration|narrator)$/iu;

export function readStorySpeaker(line: string): { speaker: string; text: string; narration: boolean } | null {
  const match = SPEAKER.exec(line.trim());
  if (!match || STAGING.test((match[1] ?? "").trim())) return null;
  const speaker = (match[1] ?? "").trim();
  const body = (match[2] ?? "").trim();
  const narration = NARRATOR.test(speaker) || /^\((?:나레이션|내레이션|독백|혼잣말)\)/u.test(body);
  return { speaker: narration ? "" : speaker, text: body.replace(/^\((?:나레이션|내레이션|독백|혼잣말)\)\s*/u, ""), narration };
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

function closesQuote(text: string, quote: string): boolean {
  const end = QUOTE_ENDS[quote];
  const trimmed = text.trimEnd();
  if (!end || !trimmed.endsWith(end)) return false;
  if (quote !== '"') return true;
  let escapes = 0;
  for (let index = trimmed.length - 2; index >= 0 && trimmed[index] === "\\"; index -= 1) escapes += 1;
  return escapes % 2 === 0;
}

function readDialogue(line: string): { speaker: string; text: string; narration: boolean } | null {
  const spoken = readStorySpeaker(line);
  if (spoken) return spoken;
  const narrated = /^\[(?:나레이션|내레이션|독백)\]\s*(.*)$/u.exec(line);
  if (narrated) return { speaker: "", text: narrated[1] ?? "", narration: true };
  return QUOTE_ENDS[line[0] ?? ""] ? { speaker: "등장인물", text: line, narration: false } : null;
}

export function nextScriptQuote(line: string, current: string | null): string | null {
  if (current) return closesQuote(line, current) ? null : current;
  const body = readDialogue(line.trim())?.text ?? "";
  const start = body[0] ?? "";
  return QUOTE_ENDS[start] && !closesQuote(body.slice(1), start) ? start : null;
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
  for (const raw of lines) {
    const line = raw.trim();
    if (!line && !openQuote) continue;
    const previous = dialogues.at(-1);
    if (openQuote && previous) {
      const closed = closesQuote(line, openQuote);
      dialogues[dialogues.length - 1] = { ...previous, text: previous.text + "\n" + (closed ? line.slice(0, -1) : line) };
      if (closed) openQuote = null;
      continue;
    }
    const parsed = readDialogue(line);
    if (!parsed) { actionParts.push(line); continue; }
    const start = parsed.text[0] ?? "";
    const quoted = Boolean(QUOTE_ENDS[start]);
    const body = quoted ? parsed.text.slice(1) : parsed.text;
    const closed = quoted && closesQuote(body, start);
    openQuote = quoted && !closed ? start : null;
    dialogues.push({
      id: "dlg-" + (index + 1) + "-" + (dialogues.length + 1),
      speaker: parsed.speaker,
      text: closed ? body.slice(0, -1) : body,
      kind: parsed.narration ? "narration" : "speech",
    });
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
