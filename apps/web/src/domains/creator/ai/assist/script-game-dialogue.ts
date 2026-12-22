/**
 * 콘티 대본을 게임·비주얼노벨에서 쓰는 대사 파일로 옮긴다.
 *
 * 대본에 적힌 글만 옮기고 새로 짓지 않는다. 그림과 소리는 만들 수 없으므로 연출, 장면, 효과음은 넣을 자리를
 * 알 수 있게 주석으로 남긴다. Ren'Py의 글자 규칙은 공식 문서의 "Escape Characters"를 따른다.
 * https://www.renpy.org/doc/html/text.html#escape-characters
 */
import { isScriptNote, stripNoteMark } from "./script-cut-lines";
import { joinScene, scanScriptCut, tidyLine, type ScriptCutPart } from "./script-cut-notation";

import { buildCsvDocument } from "@/shared/lib/csv";

type GameDialogueKind = "dialogue" | "thought" | "narration" | "sound" | "scene" | "direction" | "note";

export interface GameDialogueLine {
  /** 메모처럼 컷이 아닌 줄은 null이다. */
  readonly cut: number | null;
  readonly kind: GameDialogueKind;
  readonly speaker?: string;
  readonly text: string;
}

/** 주석에 적을 말. 화면 언어에 맞춰 부르는 쪽이 정한다. */
export interface GameDialogueLabels {
  readonly intro: string;
  readonly cut: string;
  readonly direction: string;
  readonly scene: string;
  readonly sound: string;
}

/** 인물 이름과 함께 적었을 때 그 인물의 속마음으로 읽는 이름표. '나레이션'이나 '자막'은 해설이다. */
const THOUGHT_LABEL = /독백|혼잣말|속마음|생각|thinking|thought|monologue|inner voice/iu;

const BLANK: ScriptCutPart = { kind: "aside", raw: "", text: "" };

function readCut(line: string, cut: number): GameDialogueLine[] {
  const parts = scanScriptCut(line);
  const spoken: GameDialogueLine[] = [];
  let speaker: string | undefined;
  /** 마지막으로 말한 인물. 대사 뒤에 붙은 '(작게)'는 이 인물의 연기 지문이다. */
  let voice: string | undefined;
  let joined = false;

  const direct = (text: string, actor?: string) => {
    spoken.push({ cut, kind: "direction", ...(actor ? { speaker: actor } : {}), text });
    joined = false;
  };
  const speak = (kind: GameDialogueKind, text: string, actor?: string) => {
    const last = spoken.at(-1);
    if (last?.kind === kind && last.speaker === actor) {
      // 한 사람이 이어 말한 글은 한 줄이다. 바로 붙어 있던 조각은 띄어쓰기를 더하지 않는다.
      spoken[spoken.length - 1] = { ...last, text: `${last.text}${joined ? "" : " "}${text}` };
    } else {
      spoken.push({ cut, kind, ...(actor ? { speaker: actor } : {}), text });
    }
    joined = true;
  };

  const sceneParts = parts.map((part, index) => {
    const { kind, raw, text, label, note } = part;
    if (kind === "scene" && text.trim() && !(voice && /^\s*\(.*\)\s*$/u.test(raw))) {
      joined = false;
      return part;
    }
    if (kind === "name") voice = speaker = text;
    if (kind === "scene") {
      // 이어 말하는 인물의 이름표에는 이름이 없고 바로 뒤의 대사에 있다. '도윤(웃으며): 응.'의 '웃으며'.
      if (text.trim()) direct(text, voice);
      else if (note) direct(note, parts[index + 1]?.speaker);
      else joined = false;
    } else if (note) {
      direct(note, kind === "name" ? speaker : undefined);
    }
    if (kind === "number" || kind === "directive" || kind === "name" || kind === "scene" || !text.trim()) {
      joined = false;
    } else if (kind === "reply") {
      voice = part.speaker;
      speak("dialogue", text, voice);
    } else if (kind === "narration") {
      const thought = speaker && (!label || THOUGHT_LABEL.test(label));
      speak(thought ? "thought" : kind, text, thought ? speaker : undefined);
    } else if (kind === "aside") {
      speak("note", raw.replace(/^\s*[([]|[)\]]\s*$/gu, ""));
    } else {
      speak(kind, text, kind === "dialogue" ? speaker : undefined);
    }
    return BLANK;
  });

  const directions = parts.flatMap(({ kind, text }) => (kind === "directive" && text ? [text] : []));
  const scene = joinScene(sceneParts);
  return [
    ...(directions.length ? [{ cut, kind: "direction" as const, text: directions.join(", ") }] : []),
    ...(scene ? [{ cut, kind: "scene" as const, text: scene }] : []),
    ...spoken.flatMap((entry) => {
      const text = tidyLine(entry.text);
      return text ? [{ ...entry, text }] : [];
    }),
  ];
}

/** 대본을 적힌 순서대로 읽는다. 한 줄이 한 컷이고, 메모 줄은 컷으로 세지 않는다. */
export function readGameDialogue(script: string): GameDialogueLine[] {
  let cut = 0;
  return script.split("\n").flatMap((raw): GameDialogueLine[] => {
    const line = raw.trim();
    if (!line) return [];
    if (!isScriptNote(line)) return readCut(line, (cut += 1));
    const note = stripNoteMark(line);
    return note ? [{ cut: null, kind: "note", text: note }] : [];
  });
}

/** Ren'Py가 명령으로 읽는 글자를 화면에 그대로 나오게 한다. */
function renpyString(text: string): string {
  const escaped = text.replace(/[\\"]/gu, "\\$&").replace(/[%[{【]/gu, "$&$&");
  return `"${escaped}"`;
}

const oneLine = (text: string) => text.replace(/\s+/gu, " ").trim();

export function toRenpyScript(
  lines: readonly GameDialogueLine[],
  { title, labels, sceneAsText }: { readonly title: string; readonly labels: GameDialogueLabels; readonly sceneAsText: boolean },
): string {
  const names = [...new Set(lines.flatMap(({ speaker }) => (speaker ? [speaker] : [])))];
  const variable = new Map(names.map((name, index) => [name, `c${index + 1}`]));

  const say = ({ kind, speaker, text }: GameDialogueLine): string => {
    if (kind === "scene" && sceneAsText) return renpyString(text);
    if (kind === "direction" || kind === "scene" || kind === "sound") return `# ${labels[kind]}: ${text}`;
    if (kind === "note") return `# ${text}`;
    if (kind === "narration") return renpyString(text);
    if (!speaker) return renpyString(`“${text}”`);
    return `${variable.get(speaker)} ${renpyString(kind === "thought" ? `(${text.replace(/^\(([^()]*)\)$/u, "$1")})` : text)}`;
  };

  const body: string[] = [];
  let cut: number | null = null;
  for (const line of lines) {
    if (line.cut !== null && line.cut !== cut) {
      if (body.length > 0) body.push("");
      body.push(`    # ${labels.cut} ${line.cut}`);
      cut = line.cut;
    }
    body.push(`    ${say(line)}`);
  }

  return [
    ...(oneLine(title) ? [`# ${oneLine(title)}`] : []),
    `# ${oneLine(labels.intro)}`,
    "",
    ...names.map((name) => `define ${variable.get(name)} = Character(${renpyString(name)})`),
    ...(names.length ? [""] : []),
    "label start:",
    ...body,
    "",
    "    return",
    "",
  ].join("\n");
}

/** 게임 엔진과 표 프로그램이 함께 읽는 표. 첫 줄 이름과 종류는 엔진에서 골라 쓰기 쉽게 영어로 둔다. */
export function toDialogueCsv(lines: readonly GameDialogueLine[]): string {
  return buildCsvDocument(
    ["id", "cut", "type", "speaker", "text"],
    lines.map(({ cut, kind, speaker, text }, index) => [`line-${String(index + 1).padStart(4, "0")}`, cut, kind, speaker, text]),
  );
}
