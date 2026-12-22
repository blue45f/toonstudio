import { readStorySpeaker } from "../../planning/story-beats/story-script-parser";

/**
 * 콘티 대본의 줄 읽기.
 *
 * 대본은 한 줄이 한 컷이다. AI가 쓴 연출 지시를 그대로 붙이면 그 줄도 그릴 컷이 되고 마지막 컷까지 바뀐다.
 * 그래서 지시는 ※로 시작하는 작업 메모로 넣고, 컷을 세거나 그림 설명을 만들 때는 메모를 건너뛴다.
 */
const NOTE_MARK = /^\s*(?:※|\/\/)\s*/u;

export function isScriptNote(line: string): boolean {
  return NOTE_MARK.test(line);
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

/** 메모에 적은 글. 표시는 뺀다. */
export function readScriptNotes(script: string): string[] {
  return script.split("\n").filter(isScriptNote).map(stripNoteMark).filter(Boolean);
}

/** 메모를 뺀 대본. 장면 글만 받아 쓰는 도구에 넘긴다. 컷을 나누는 빈 줄은 남긴다. */
export function stripScriptNotes(script: string): string {
  return script.split("\n").filter((line) => !isScriptNote(line)).join("\n");
}

/** 컷 줄만 바꾼다. 메모와 빈 줄, 바꾸지 않은 컷은 그대로 둔다. */
export function mapScriptCuts(script: string, map: (cut: string, index: number, total: number) => string): string {
  const total = readScriptCuts(script).length;
  let index = -1;
  return script
    .split("\n")
    .map((line) => {
      if (!isScriptCut(line)) return line;
      index += 1;
      const cut = line.trim();
      const next = map(cut, index, total);
      return next === cut ? line : next;
    })
    .join("\n");
}

const QUOTE_OR_DIRECTIVE = /(["“][^"”]*["”])|\[[^\]]+\]/gu;

/**
 * 대본 줄에서 [ ] 연출 지시를 뺀 본문. 지시는 샷·앵글에만 쓰고 대사·나레이션·말풍선에는 넣지 않는다.
 * 따옴표 안의 [ ](시스템창·스킬 이름 대사)는 대사로 남기고, 따옴표 밖에서 시작한 [ ]만 뺀다(그 안의 따옴표도 함께).
 */
export function stripBracketDirectives(line: string): string {
  return line
    .replace(QUOTE_OR_DIRECTIVE, (_match, quoted?: string) => quoted ?? " ")
    .replace(/\s+/gu, " ")
    .trim();
}

/** 같은 장면을 가리키는지 견주는 값. 메모나 [ ] 지시만 더한 대본은 앞서 받은 AI 결과가 그대로 맞는다. */
export function scriptCutsId(script: string): string {
  return readScriptCuts(script).map(stripBracketDirectives).join("\n");
}

const NARRATION = /\((?:나레이션|독백|해설|N)[:：]?[^)]+\)/gu;
/** 앞에 [ ] 지시가 붙을 수 있는 '이름: 대사' 줄. */
const SPOKEN_CUT = /^((?:\[[^\]]+\]\s*)*)([^:：\n(["“\]]{1,20}[:：])\s*(.*)$/u;

function rewriteCut(cut: string, text: string, kind: "dialogue" | "narration"): string {
  const tidy = (parts: readonly string[]) => parts.join(" ").replace(/\s+/gu, " ").trim();
  const written = kind === "narration" ? `(나레이션: ${text})` : `"${text}"`;
  let placed = false;
  const line = cut.replace(NARRATION, " ").replace(QUOTE_OR_DIRECTIVE, (match, quoted?: string) => {
    if (!quoted) return match;
    if (placed) return " ";
    placed = true;
    return written;
  });
  const [, lead = "", label = "", rest = ""] = SPOKEN_CUT.exec(line) ?? [];
  const speaker = readStorySpeaker(label);
  if (!speaker) return tidy(placed ? [line] : [line, written]);
  // 나레이션 앞에 화자 이름이 남으면 그 인물의 대사로 읽힌다.
  const name = kind === "dialogue" && speaker.speaker ? label : "";
  if (placed) return tidy([lead, name, rest]);
  const acting = name ? (/^(?:\([^)]*\)\s*)*/u.exec(rest)?.[0] ?? "") : "";
  return tidy([lead, name, acting, written, ...(rest.match(/\[[^\]]+\]/gu) ?? [])]);
}

/** 고른 컷의 대사를 새 글로 바꾼다. 그 컷이 없으면 대본을 그대로 돌려준다. */
export function replaceCutDialogue(
  script: string,
  cutNumber: number,
  text: string,
  kind: "dialogue" | "narration" = "dialogue",
): string {
  return mapScriptCuts(script, (cut, index) => (index === cutNumber - 1 ? rewriteCut(cut, text, kind) : cut));
}
