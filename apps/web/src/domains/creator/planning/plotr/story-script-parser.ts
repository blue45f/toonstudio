import type { PlotrCutDialogue } from "./plotr-types";

export const STORY_CUT_MARKER = /^(?:\[\s*(?:컷|cut|panel)\s*(\d+)\s*\]|\[\s*(\d+)\s*컷\s*\]|(?:컷|cut|panel)\s*(\d+)\s*[:.：]|(\d+)[.)]\s+)\s*(.*)$/iu;
const SPEAKER = /^([\p{L}\p{M}\p{N} ._'’·-]{1,40})\s*[:：]\s*(.*)$/u;
const STAGING = /^(?:장면|장소|배경|카메라|구도|연출|효과음|효과|시간|컷\s*\d+|cut\s*\d+|panel\s*\d+)$/iu;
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

function parseBucket(lines: readonly string[], index: number, number?: number): StoryScriptBucket {
  const actionParts: string[] = [];
  const dialogues: PlotrCutDialogue[] = [];
  let openQuote = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { if (!openQuote) continue; }
    const previous = dialogues.at(-1);
    if (openQuote && previous) {
      const closed = /["”」』]\s*$/u.test(line);
      dialogues[dialogues.length - 1] = { ...previous, text: `${previous.text}\n${line.replace(/["”」』]\s*$/u, "")}` };
      openQuote = !closed;
      continue;
    }
    const parsed = readStorySpeaker(line);
    const narrated = /^\[(?:나레이션|내레이션|독백)\]\s*(.*)$/u.exec(line);
    if (parsed || narrated) {
      const body = parsed?.text ?? narrated?.[1] ?? "";
      openQuote = /^["“「『]/u.test(body) && !/["”」』]\s*$/u.test(body.slice(1));
      dialogues.push({ id: `dlg-${index + 1}-${dialogues.length + 1}`, speaker: parsed?.speaker ?? "", text: body.replace(/^["“「『]|["”」』]\s*$/gu, ""), kind: parsed && !parsed.narration ? "speech" : "narration" });
    } else if (/^["“「『].*["”」』]$/u.test(line)) {
      dialogues.push({ id: `dlg-${index + 1}-${dialogues.length + 1}`, speaker: "등장인물", text: line.slice(1, -1), kind: "speech" });
    } else actionParts.push(line);
  }
  return { ...(number !== undefined ? { number } : {}), actionParts, dialogues, source: lines.join("\n") };
}

export function parseStoryScriptBuckets(script: string, proseChunks: () => string[]): StoryScriptBucket[] {
  const lines = script.replace(/\r\n?/gu, "\n").split("\n");
  if (!lines.some((line) => STORY_CUT_MARKER.test(line.trim()))) return proseChunks().map((chunk, index) => parseBucket(chunk.split("\n"), index));
  const entries: { lines: string[]; number?: number }[] = [];
  let current: { lines: string[]; number?: number } = { lines: [] };
  for (const line of lines) {
    const marker = STORY_CUT_MARKER.exec(line.trim());
    if (marker) {
      if (current.number !== undefined) entries.push(current);
      const prelude = current.number === undefined ? current.lines : [];
      current = { number: Number(marker[1] ?? marker[2] ?? marker[3] ?? marker[4]), lines: [...prelude, marker[5] ?? ""] };
    } else current.lines.push(line);
  }
  if (current.number !== undefined || current.lines.some((line) => line.trim())) entries.push(current);
  if (entries.length > 2_000) throw new Error("한 문서는 2,000컷까지 편집할 수 있어요. 회차를 나눠 주세요.");
  return entries.map((entry, index) => parseBucket(entry.lines, index, entry.number));
}
