import { readLabelKind, readScriptCut, scanScriptCut, type ScriptCutPart } from "./script-cut-notation";

/**
 * 콘티 대본의 줄 읽기.
 *
 * 대본은 한 줄이 한 컷이다. AI가 쓴 연출 지시를 그대로 붙이면 그 줄도 그릴 컷이 되고 마지막 컷까지 바뀐다.
 * 그래서 지시는 ※로 시작하는 작업 메모로 넣고, 컷을 세거나 그림 설명을 만들 때는 메모를 건너뛴다.
 * 작가가 음악이나 메모, 제목만 적은 줄도 같은 메모로 본다.
 */
const NOTE_MARK = /^\s*(?:※|\/\/)\s*/u;

/** 'BGM: 피아노'나 '제목: 첫눈'처럼 그릴 장면도 말풍선도 없는 줄. '3컷: (BGM: 멈춤)'처럼 번호를 붙였으면 작가가 정한 컷이다. */
function isAsideOnly(line: string): boolean {
  const parts = scanScriptCut(line);
  return parts.some(({ kind }) => kind === "aside") && parts.every(({ kind, raw }) => kind === "aside" || !/[\p{L}\p{N}]/u.test(raw));
}

export function isScriptNote(line: string): boolean {
  return NOTE_MARK.test(line) || isAsideOnly(line);
}

function isScriptCut(line: string): boolean {
  return line.trim().length > 0 && !isScriptNote(line);
}

/** 메모 표시를 뗀 글. */
export function stripNoteMark(line: string): string {
  return line.replace(NOTE_MARK, "").trim();
}

/** 대본에 넣을 메모 한 줄. 여러 줄로 온 글은 한 줄로 잇는다. 그러지 않으면 둘째 줄부터 컷이 된다. */
export function toScriptNote(text: string): string {
  const body = stripNoteMark(text.trim().replace(/\s*\n\s*/gu, " "));
  return body ? `※ ${body}` : "";
}

/** 컷이 되는 줄. 빈 줄과 메모는 뺀다. */
export function readScriptCuts(script: string): string[] {
  return script.split("\n").filter(isScriptCut).map((line) => line.trim());
}

/** 메모에 적은 글과 바로 뒤에 오는 컷의 번호. 뒤에 컷이 없으면 번호는 null이다. 표시는 뺀다. */
export function readPlacedScriptNotes(script: string): { readonly note: string; readonly nextCut: number | null }[] {
  const total = readScriptCuts(script).length;
  let cuts = 0;
  return script.split("\n").flatMap((line) => {
    if (isScriptCut(line)) cuts += 1;
    const note = isScriptNote(line) ? stripNoteMark(line) : "";
    return note ? [{ note, nextCut: cuts < total ? cuts + 1 : null }] : [];
  });
}

/** 메모에 적은 글. 표시는 뺀다. */
export function readScriptNotes(script: string): string[] {
  return readPlacedScriptNotes(script).map(({ note }) => note);
}

/** 메모를 뺀 대본. 장면 글만 받아 쓰는 도구에 넘긴다. 컷을 나누는 빈 줄은 남긴다. */
export function stripScriptNotes(script: string): string {
  return script.split("\n").filter((line) => !isScriptNote(line)).join("\n");
}

const tidy = (text: string) => text.replace(/\s+/gu, " ").trim();

/** 고른 컷의 줄만 바꾼다. 메모와 빈 줄, 다른 컷은 그대로 둔다. */
export function mapScriptCut(script: string, cutNumber: number, map: (cut: string) => string): string {
  let seen = 0;
  return script
    .split("\n")
    .map((line) => {
      if (!isScriptCut(line)) return line;
      seen += 1;
      if (seen !== cutNumber) return line;
      const cut = line.trim();
      const next = tidy(map(cut));
      return next === tidy(cut) ? line : next;
    })
    .join("\n");
}

/**
 * 대본 줄에서 [ ] 연출 지시를 뺀 본문. 지시는 샷·앵글에만 쓰고 대사·나레이션·말풍선에는 넣지 않는다.
 * 따옴표 안의 [ ](시스템창·스킬 이름 대사)와 [나레이션: 글]은 지시가 아니라 글이므로 남긴다.
 */
export function stripBracketDirectives(line: string): string {
  return tidy(scanScriptCut(line).map(({ kind, raw }) => (kind === "directive" ? " " : raw)).join(""));
}

/** 같은 장면을 가리키는지 견주는 값. 메모나 [ ] 지시만 더한 대본은 앞서 받은 AI 결과가 그대로 맞는다. */
export function scriptCutsId(script: string): string {
  return readScriptCuts(script).map(stripBracketDirectives).join("\n");
}

/**
 * 컷의 대사나 나레이션만 새 글로 바꾼다. 같은 종류의 글이 있으면 그 글만 바꾸고, 없으면 다른 종류의 글 자리에 넣는다.
 * 장면, [ ] 지시, 다른 인물의 대사는 그대로 둔다.
 */
function rewriteCut(cut: string, text: string, kind: "dialogue" | "narration"): string {
  const parts = scanScriptCut(cut);
  const has = (wanted: ScriptCutPart["kind"]) => parts.some((part) => part.kind === wanted);
  const target = has(kind) ? kind : kind === "dialogue" ? "narration" : "dialogue";
  const written = kind === "narration" ? ` (나레이션: ${text}) ` : ` "${text}" `;
  // 나레이션 앞에 화자 이름이 남으면 그 인물의 속마음으로 읽힌다.
  const keepsName = kind === "dialogue" || (target === "narration" && has("dialogue"));
  const line: string[] = [];
  let placed = false;
  /** 바꿀 글이 없던 컷에서 새 대사가 들어갈 자리. '카엘: (한숨) [롱 샷]'은 (한숨) 뒤다. */
  let slot = -1;
  parts.forEach((part, index) => {
    const note = part.note ? ` (${part.note}) ` : " ";
    if (part.kind === target) {
      line.push(note, placed ? " " : written);
      placed = true;
      return;
    }
    if (part.kind === "name") {
      const isEmptied = placed && parts.slice(index + 1).find(({ kind: next }) => /^(?:dialogue|narration|name)$/u.test(next))?.kind === target;
      line.push(!keepsName || isEmptied ? note : target === "narration" && kind === "dialogue" ? part.spokenName ?? part.raw : part.raw);
      if (keepsName && slot < 0) slot = line.length;
      return;
    }
    // '효과음: 쾅'은 줄 끝까지가 효과음이라 뒤에 대사를 붙이려면 괄호로 닫아야 한다.
    const isOpen = part.label && (part.kind === "sound" || part.kind === "aside");
    line.push(isOpen ? ` (${part.label}: ${part.text.trim()}) ` : part.raw);
    if (slot === line.length - 1 && /^\s*(?:\(|$)/u.test(part.raw)) slot = line.length;
  });
  if (!placed) line.splice(kind === "dialogue" && slot >= 0 ? slot : line.length, 0, written);
  return tidy(line.join(""));
}

/** 통째로 큰따옴표에 싸여 온 글이면 따옴표를 벗긴다. */
export function unwrapQuotes(text: string): string {
  return text.trim().replace(/^["“]([^"“”]*)["”]$/u, "$1").trim();
}

/** 대사 안에 큰따옴표가 남으면 대본에서 대사가 거기서 끝난 것으로 읽힌다. */
const toQuotableDialogue = (text: string) => unwrapQuotes(text).replace(/["“”]/gu, "'");

/** 장면과 대사를 한 컷짜리 줄로 쓴다. 장면을 [ ]에 넣으면 연출 지시로 읽혀 그림 설명에서 빠지므로 ( ) 지문으로 적는다. */
export function writeScriptCut({ scene, speaker, line }: Readonly<Record<"scene" | "speaker" | "line", string>>): string {
  const setting = scene.replace(/[()[\]]/gu, "").trim();
  if (!line) return setting;
  const parts = !speaker.trim() || readLabelKind(speaker) === "narration"
    ? [setting, `(${/\p{Script=Hangul}/u.test(line) ? "나레이션" : "Narration"}: ${line.replace(/[()]/gu, "")})`]
    : [`${speaker}:`, setting && `(${setting})`, `"${toQuotableDialogue(line)}"`];
  return parts.filter(Boolean).join(" ");
}

/** 고른 컷의 대사를 새 글로 바꾼다. 그 컷이 없으면 대본을 그대로 돌려준다. */
export function replaceCutDialogue(
  script: string,
  cutNumber: number,
  text: string,
  kind: "dialogue" | "narration" = "dialogue",
): string {
  const written = kind === "dialogue" ? toQuotableDialogue(text) : text;
  return mapScriptCut(script, cutNumber, (cut) => rewriteCut(cut, written, kind));
}

/** 컷에 적힌 대사 전부. 두 사람이 말하면 둘 다 잇는다. 나레이션은 대사로 보지 않는다. */
function readCutDialogue(cut: string): string {
  const { dialogue = "", replies } = readScriptCut(cut);
  return [dialogue, ...replies.map((reply) => reply.dialogue)].join(" ");
}

/** 띄어쓰기와 문장 부호, (작게) 같은 지문은 빼고 견준다. */
const comparableDialogue = (text: string) => text.replace(/\([^)]*\)|[\p{P}\p{S}\s]/gu, "");

/**
 * 고쳐 쓴 대사를 넣을 컷 번호. 앞에 적은 대사부터 찾아서 AI가 알려 준 컷에 있으면 그 컷, 아니면 그 대사가 있는 단 한 컷을 고른다.
 * 그 컷의 대사 전부와 같을 때만 고른다. 짐작한 컷을 바꾸면 작가가 쓴 다른 대사가 사라진다.
 */
export function findDialogueCut(script: string, lines: readonly string[], expectedCut: number): number | null {
  const dialogues = readScriptCuts(script).map((cut) => comparableDialogue(readCutDialogue(cut)));
  for (const line of lines.map(comparableDialogue)) {
    if (!line) continue;
    if (dialogues[expectedCut - 1] === line) return expectedCut;
    const found = dialogues.flatMap((dialogue, index) => (dialogue === line ? [index + 1] : []));
    if (found.length === 1) return found[0]!;
  }
  return null;
}
