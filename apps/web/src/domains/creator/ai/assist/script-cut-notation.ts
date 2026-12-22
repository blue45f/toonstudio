/**
 * 콘티 대본 한 줄(한 컷)을 말하는 사람, 대사, 나레이션, 효과음, 장면으로 나눈다.
 *
 * 나레이션과 지문을 적는 법은 작가마다 다르다. 콘티, AI에 보내는 인물 목록, 대사 바꾸기가 따로 읽으면 같은 줄을
 * 서로 다르게 보므로 모두 여기서 읽는다. 조각의 raw를 이으면 원래 줄이라, 대사만 바꾸고 나머지 글은 그대로 둘 수 있다.
 */

type TextKind = "scene" | "dialogue" | "narration" | "sound" | "aside";

export interface ScriptCutPart {
  /** number는 컷 번호, name은 '이름:', reply는 같은 컷에서 이어 말한 다른 인물의 대사, aside는 배경음악이나 메모다. */
  readonly kind: TextKind | "number" | "directive" | "name" | "reply";
  readonly raw: string;
  readonly text: string;
  readonly speaker?: string;
  /** 이름표에 함께 적은 지문. '민지(놀라며):'의 '놀라며'. */
  readonly note?: string;
  /** 뒤에 오는 글까지 묶는 이름표. '효과음: 쾅'의 '효과음'. ( )로 닫은 글에는 없다. */
  readonly label?: string;
  /** '민지(독백):'에서 속마음 표시를 뺀 이름표. 속마음을 소리 내어 하는 대사로 바꿀 때 쓴다. */
  readonly spokenName?: string;
}

export interface ScriptCut {
  readonly speaker?: string;
  readonly dialogue?: string;
  readonly replies: readonly { readonly speaker: string; readonly dialogue: string }[];
  readonly narration?: string;
  readonly sound?: string;
  /** 그림으로 그릴 글. 대사, 나레이션, 효과음, [ ] 지시는 들어가지 않는다. */
  readonly scene: string;
}

/** 대본 칸 아래에 보여 줄 표기 예시. 다른 언어로 옮기면 여기서 읽지 못하는 이름표가 되므로 번역하지 않는다. */
export const SCRIPT_NOTATION_EXAMPLES = {
  ko: { dialogue: "민지: 안녕?", innerVoice: "민지(속마음): 떨려.", narration: "나레이션: 그날 밤.", sound: "효과음: 쾅" },
  en: { dialogue: "Mia: Hi!", innerVoice: "Mia (thinking): I'm nervous.", narration: "Narration: That night.", sound: "SFX: Bang" },
} as const;

/** 인물이 아닌 이름표. 여기 없는 이름표는 인물 이름으로 읽는다. */
const LABELS: Readonly<Record<TextKind, string>> = {
  narration:
    "나레이션|내레이션|해설|독백|혼잣말|속마음|생각|자막"
    + "|na?|v\\.?o|voice ?over|narration|narrator|caption|thinking|thoughts?|inner voice|(?:inner )?monologue",
  sound: "효과음|의성어|sfx|sound",
  aside: "bgm|음악|배경 ?음악?|music|메모|참고|비고|제목|memo|note|title",
  scene:
    "장면|장소|배경|지문|상황|화면|동작|행동|액션|표정|카메라|앵글|구도|샷|연출|효과|시간|날씨|분위기|소품|의상|씬"
    + "|scene|setting|location|background|action|camera|shot|angle|time|visual|description",
  dialogue: "대사|말풍선|dialogue",
};
const KNOWN_LABEL = Object.values(LABELS).join("|");
const LABEL_KINDS = (Object.keys(LABELS) as TextKind[]).map((kind) => [kind, new RegExp(`^(?:${LABELS[kind]})$`, "iu")] as const);

/** 이름표의 종류. '나레이션 2'처럼 붙은 번호는 보지 않는다. 인물 이름이면 null이다. */
export function readLabelKind(label: string): TextKind | null {
  const word = label.trim().replace(/[\s\d.]+$/u, "");
  return LABEL_KINDS.find(([, words]) => words.test(word))?.[0] ?? null;
}

/** '(나레이션 글)'처럼 쌍점 없이 쓴 글. '(독백 톤으로)'나 '(NPC가 웃는다)'는 지문이다. */
const LOOSE_TAG = "(?:나레이션|내레이션|해설|독백|na?|효과음|sfx)\\s+(?!박스|상자|칸|위치|톤|느낌|말투|목소리|없이)";
/** 따옴표, [ ], ( ) 덩어리. 이름표가 붙은 ( )는 안에 따옴표나 괄호가 있어도 한 덩어리다. */
const CHUNK = new RegExp(
  `["“]([^"“”]+)["”]|\\[([^\\]]+)\\]|\\((\\s*(?:(?:${KNOWN_LABEL})\\s*[:：]|${LOOSE_TAG})(?:[^()]|\\([^()]*\\))*|[^()"“”]*)\\)`,
  "giu",
);

interface Tag {
  readonly kind: TextKind;
  /** 비어 있으면 뒤에 오는 글의 이름표다. '(독백) 왜 그랬을까.' */
  readonly text: string;
  readonly note?: string;
}

const LOOSE_NOTE = new RegExp(`^\\s*(?=(\\S+))${LOOSE_TAG}([\\s\\S]+)$`, "iu");

function readTag(content: string): Tag | null {
  const [, label = content, text = ""] = /^([^:：]+)[:：]([\s\S]*)$/u.exec(content) ?? [];
  const kind = readLabelKind(label);
  if (kind) return { kind, text: text.trim() };
  // '(독백, 작게)'처럼 다른 지문과 함께 적은 이름표.
  const notes = content.split(",");
  const rest = notes.filter((note) => !/^\s*(?:나레이션|내레이션|독백|혼잣말|속마음|생각)\s*$/u.test(note));
  return rest.length < notes.length ? { kind: "narration", text: "", note: rest.join(",").trim() } : null;
}

interface Chunk {
  readonly type: "text" | "quote" | "directive" | "paren" | "tag";
  readonly raw: string;
  readonly text: string;
  readonly tag?: Tag;
}

function splitChunks(source: string): Chunk[] {
  const chunks: Chunk[] = [];
  let from = 0;
  const pushText = (to: number) => {
    if (to > from) chunks.push({ type: "text", raw: source.slice(from, to), text: source.slice(from, to) });
  };
  for (const match of source.matchAll(CHUNK)) {
    const [raw, quote, bracket, paren = ""] = match;
    pushText(match.index);
    from = match.index + raw.length;
    if (quote !== undefined) {
      chunks.push({ type: "quote", raw, text: quote.trim() });
      continue;
    }
    const content = bracket ?? paren;
    const loose = bracket === undefined ? LOOSE_NOTE.exec(content) : null;
    const tag = loose ? { kind: readLabelKind(loose[1]!) ?? "narration", text: loose[2]!.trim() } : readTag(content);
    // [ ]는 연출 지시라 나레이션과 효과음만 글로 읽는다. '[배경: 노을]'은 지시로 남는다.
    if (tag && (bracket === undefined || tag.kind === "narration" || tag.kind === "sound")) {
      chunks.push({ type: "tag", raw, text: tag.text, tag });
    } else {
      chunks.push({ type: bracket === undefined ? "paren" : "directive", raw, text: content.trim() });
    }
  }
  pushText(source.length);
  return chunks;
}

const endsOpen = (text: string | undefined) => !text || /[\s.,!?…~。]$/u.test(text);
const startsOpen = (text: string | undefined) => !text || /^[\s.,!?…~。]/u.test(text);

/** 이름표와 바로 뒤의 글을 한 조각으로 묶는다. */
function withLabel(part: ScriptCutPart & { readonly label: string }, body: readonly ScriptCutPart[]): ScriptCutPart[] {
  const [first, ...rest] = body;
  return first?.kind === part.kind ? [{ ...part, raw: part.raw + first.raw, text: first.text }, ...rest] : [part, ...body];
}

/** 이름표 하나에 딸린 글을 조각으로 나눈다. named는 인물의 말이나 속마음이라 앞뒤 ( )가 지문이라는 뜻이다. */
function readBody(chunks: readonly Chunk[], kind: TextKind, named: boolean): ScriptCutPart[] {
  const tagAt = chunks.findIndex(({ tag }) => tag && !tag.text);
  const next = chunks[tagAt];
  if (next?.tag) {
    const { kind: tagKind, note } = next.tag;
    return [
      ...readBody(chunks.slice(0, tagAt), kind, named),
      ...withLabel(
        { kind: tagKind, raw: next.raw, text: "", note, label: next.raw.replace(/[()[\]]/gu, "").trim() },
        readBody(chunks.slice(tagAt + 1), tagKind, named),
      ),
    ];
  }
  // 따옴표로 감싼 글이 있으면 그 글만 대사이고 나머지는 장면이다. 나레이션은 전체를 따옴표로 감쌌을 때만 그렇다.
  // '나레이션: "괜찮아"라고 했다.'의 따옴표는 나레이션 안의 인용이다.
  const start = chunks.findIndex(({ type, raw }) => type === "quote" || (type === "text" && raw.trim()));
  const quoted = kind === "scene"
    || (kind === "dialogue" ? chunks.some(({ type }) => type === "quote") : chunks[start]?.type === "quote" && startsOpen(chunks[start + 1]?.raw));
  const spoken = kind === "scene" ? "dialogue" : kind;
  const isWord = ({ type, raw }: Chunk) => type === "text" && raw.trim().length > 0;
  const from = chunks.findIndex(isWord);
  const to = chunks.findLastIndex(isWord);
  return chunks.map((chunk, index): ScriptCutPart => {
    const { type, raw, text, tag } = chunk;
    const before = chunks[index - 1]?.raw;
    if (type === "directive") return { kind: "directive", raw, text };
    if (tag) return { kind: tag.kind, raw, text };
    if (type === "quote") return { kind: spoken, raw, text: quoted ? text : raw };
    const isNote = type === "paren" && endsOpen(before);
    // '카엘: (미안해.)'처럼 ( )만 있으면 속마음인지 지문인지 알 수 없어 적힌 대로 둔다.
    if (!quoted && !(isNote && named && from >= 0 && (index < from || index > to))) return { kind: spoken, raw, text: raw };
    return { kind: "scene", raw, text: isNote && startsOpen(chunks[index + 1]?.raw) ? text : raw };
  });
}

const HIDDEN = "\uFFFC";
const NAME_CHAR = `(?:[^:：()\\[\\]"“”.!?…。|/,${HIDDEN}]|\\.(?!\\s))`;
const NOTE_AND_COLON = `\\s*(?:([(\\[])${HIDDEN}*[)\\]]\\s*)?(?:(?<!\\d)[:：]|[:：](?!\\d))(?!//)(?:\\*\\*)?\\s*`;
/** 줄 맨 앞의 이름표. '민지, 준호:'처럼 함께 말하는 인물도 받는다. '3:15' 같은 시각은 이름표가 아니다. */
const FIRST_LABEL = new RegExp(
  `^(\\s*)((?:(?:Dr|Mrs?|Ms|Prof|St)\\.\\s*)?${NAME_CHAR}{1,20}?|[^\\s:：()\\[\\]"“”.,/${HIDDEN}]{1,10}(?:\\s*[,/&]\\s*[^\\s:：()\\[\\]"“”.,/${HIDDEN}]{1,10})+)${NOTE_AND_COLON}`,
  "u",
);
/** 문장이 끝난 뒤에 이어지는 이름표. '비가 온다. 민지: 안녕?' */
const NEXT_LABEL = new RegExp(`((?:[.!?…。~)\\]]|^(?:[^:：]|(?<=\\d)[:：](?=\\d))*,)\\s+|["”]\\s*|\\s[/|]\\s+)(${NAME_CHAR}{1,12}?)${NOTE_AND_COLON}`, "gu");
/** 앞에 붙은 글머리표, 컷 번호, 그리고 '대사: 민지: 안녕?'의 '대사:'. */
const CUT_NUMBER = new RegExp(
  [
    "^\\s*(?:[-*•]\\s+|#{1,6}\\s+|[①-⑳]\\s*",
    "(?:\\*\\*)?(?:(?:컷|씬|cut|panel|scene)\\s*#?\\s*\\d{1,3}|\\d{1,3}\\s*(?:컷|씬)|s?#\\s*\\d{1,3})(?:\\*\\*)?(?:\\s*[:：.)-](?:\\*\\*)?\\s*|\\s+|$)",
    "\\d{1,3}(?:[.)]\\s+|\\s*(?:화\\s*)?[:：](?!\\d)\\s*)",
    "(?:대사|dialogue)\\s*[:：]\\s*(?=[^\\s:：()\"“”.!?…][^:：()\"“”.!?…]{0,19}[:：](?!\\d)))",
  ].join("|"),
  "iu",
);
const LEADING_DIRECTIVE = /^\s*\[([^\]]+)\]\s*/u;

interface Label {
  readonly start: number;
  readonly end: number;
  readonly raw: string;
  readonly name: string;
  readonly note: string;
}

function findLabels(source: string): Label[] {
  // 따옴표와 괄호 안의 쌍점은 이름표가 아니다. 자리는 그대로 두고 글자만 가린다.
  const masked = source.replace(CHUNK, (chunk) => chunk[0] + HIDDEN.repeat(chunk.length - 2) + chunk.at(-1));
  const labels: Label[] = [];
  const push = (match: RegExpExecArray) => {
    const start = match.index + match[1]!.length;
    const end = match.index + match[0].length;
    const raw = source.slice(start, end);
    const note = match[3] ? /[([]([^)\]]*)[)\]]\s*[:：]\s*$/u.exec(raw)?.[1]?.trim() ?? "" : "";
    labels.push({ start, end, raw, name: match[2]!.replace(/^[\s·•*_@-]+|[\s*_]+$/gu, ""), note: match[3] === "[" && !readTag(note) ? "" : note });
  };
  const first = FIRST_LABEL.exec(masked);
  if (first) push(first);
  NEXT_LABEL.lastIndex = first?.[0].length ?? 0;
  for (let match = NEXT_LABEL.exec(masked); match; match = NEXT_LABEL.exec(masked)) {
    if (match[2]!.trim().split(/\s+/u).length <= 2) push(match);
  }
  return labels;
}

/** 한 줄을 조각으로 나눈다. */
export function scanScriptCut(cut: string): readonly ScriptCutPart[] {
  const parts: ScriptCutPart[] = [];
  let rest = cut;
  for (;;) {
    const directive = LEADING_DIRECTIVE.exec(rest);
    const lead = directive && splitChunks(directive[0].trim())[0]?.type === "directive" ? directive : CUT_NUMBER.exec(rest);
    if (!lead?.[0]) break;
    parts.push({ kind: lead === directive ? "directive" : "number", raw: lead[0], text: (lead[1] ?? lead[0]).trim() });
    rest = rest.slice(lead[0].length);
  }

  const labels = findLabels(rest);
  parts.push(...readBody(splitChunks(rest.slice(0, labels[0]?.start)), "scene", false));
  let speaker: string | undefined;
  labels.forEach(({ end, raw, name, note }, index) => {
    const body = splitChunks(rest.slice(end, labels[index + 1]?.start));
    const known = readLabelKind(name);
    if (known) {
      // '효과음(크게):'의 지문은 그림에 넣지 않는다.
      const kept = known === "narration" || known === "scene" ? note : "";
      parts.push(...withLabel({ kind: known, raw, text: "", note: kept, label: name }, readBody(body, known, known === "dialogue")));
      return;
    }
    const voice = readTag(note)?.kind === "narration" ? readTag(note) : null;
    const isReply = name !== speaker && (speaker !== undefined || parts.some(({ kind }) => kind === "dialogue"));
    speaker ??= isReply ? undefined : name;
    const lines = readBody(body, voice ? "narration" : "dialogue", true);
    parts.push(
      {
        kind: isReply ? "scene" : "name",
        raw,
        text: isReply ? "" : name,
        note: voice ? voice.note : note,
        spokenName: voice ? `${name}${voice.note ? `(${voice.note})` : ""}: ` : raw,
      },
      ...lines.map((part) => (isReply && part.kind === "dialogue" ? { ...part, kind: "reply" as const, speaker: name } : part)),
    );
  });
  return parts;
}

const tidy = (text: string) => text.replace(/\s+/gu, " ").trim();
/** 줄을 나누던 빗금과 짝이 맞지 않는 따옴표를 뗀다. */
export function tidyLine(text: string): string {
  const line = tidy(text).replace(/\s[/|]$/u, "");
  if (/^["“”]*$/u.test(line)) return "";
  return (line.match(/["“”]/gu)?.length ?? 0) % 2 === 0 ? line : line.replace(/^["“]|["”]$/u, "").trim();
}

function tidyScene(text: string): string {
  const scene = tidy(text).replace(/^[\s.,;:/|·—–-]+|[\s,;:/|·—–-]+$/gu, "");
  // 문장 부호나 '(E)' 같은 기호 하나만 남으면 그릴 글이 아니다.
  return /\p{L}/u.test(scene.replace(/(?<!\p{L})[A-Za-z](?!\p{L})/gu, "")) ? scene : "";
}

/** 조각에서 그림으로 그릴 글만 모은다. '민지(울면서):'나 '장면(밤):'처럼 이름표 옆에 적은 지문도 그릴 글이다. */
export function joinScene(parts: readonly ScriptCutPart[]): string {
  return tidyScene(
    parts
      .map(({ kind, text, note }) => {
        const body = kind === "scene" ? text : " ";
        return note ? ` ${note}${body.trim() ? `, ${body}` : " "}` : body;
      })
      .join(""),
  );
}

/** 한 줄을 읽는다. */
export function readScriptCut(cut: string): ScriptCut {
  const parts = scanScriptCut(cut);
  const join = (kind: ScriptCutPart["kind"]) => tidyLine(parts.map((part) => (part.kind === kind ? part.text : " ")).join("")) || undefined;
  const replies = new Map<string, string>();
  for (const { kind, speaker = "", text } of parts) {
    if (kind === "reply" && text.trim()) replies.set(speaker, `${replies.get(speaker) ?? ""} ${text}`);
  }
  return {
    speaker: parts.find(({ kind }) => kind === "name")?.text,
    dialogue: join("dialogue"),
    replies: [...replies].map(([speaker, dialogue]) => ({ speaker, dialogue: tidyLine(dialogue) })),
    narration: join("narration")?.replace(/^\(([^()]*)\)$/u, "$1"),
    sound: join("sound"),
    scene: joinScene(parts),
  };
}
