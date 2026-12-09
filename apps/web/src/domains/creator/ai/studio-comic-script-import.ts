/** 명시적인 페이지·컷 원고만 읽는다. 원문 대사는 모델에 보내거나 자동 요약하지 않는다. */
export interface StudioComicScriptPanel {
  readonly sourcePage: number;
  readonly sourcePanel: number;
  readonly sourceText: string;
  readonly imagePrompt: string;
  readonly dialogue: string;
}

export type StudioComicScriptImport =
  | { readonly kind: "plain" }
  | { readonly kind: "invalid"; readonly issues: readonly { readonly line: number; readonly code: string; readonly message: string }[] }
  | { readonly kind: "structured"; readonly panels: readonly StudioComicScriptPanel[] };

export const STUDIO_COMIC_SCRIPT_LIMITS = Object.freeze({ characters: 12_000, panels: 24 });

const PAGE = /^(?:#{1,6}\s*)?(?:\[\s*)?(?:(?:page|페이지|쪽|ページ|trang)\s*([+-]?[0-9０-９]+)|([+-]?[0-9０-９]+)\s*(?:페이지|쪽|ページ))\s*\]?\s*(?:[:：.\-–—]\s*(.*))?$/iu;
const PANEL = /^(?:#{1,6}\s*)?(?:\[\s*)?(?:(?:panel|cut|컷|패널|장면|コマ|khung)\s*([+-]?[0-9０-９]+)|([+-]?[0-9０-９]+)\s*(?:컷|コマ))\s*\]?\s*(?:[:：.\-–—]\s*(.*))?$/iu;
const SCENE = /^(?:scene|visual|action|camera|background|shot|setting|description|sfx|sound|장면|그림|연출|행동|구도|배경|샷|카메라|동작|설명|묘사|효과음|画面|場面|描写|背景|cảnh|hình ảnh|hành động|bối cảnh)\s*[:：]\s?(.*)$/iu;
const SCENE_CONTEXT = /^(?:location|time|장소|시간|場所|時間|địa điểm|thời gian)\s*[:：]/iu;
const DIALOGUE = /^(?:dialogue|dialog|대사|대화|台詞|セリフ|対話|thoại|lời thoại)\s*[:：]\s?(.*)$/iu;
const NARRATION = /^(?:narration|caption|내레이션|나레이션|ナレーション|dẫn chuyện)\s*[:：]\s?(.*)$/iu;

function header(line: string) {
  // 헤더의 전각 숫자만 정규화한다. 대사·작가 원문의 Unicode와 공백은 보존한다.
  const normalized = line.trim().replace(/^(#{1,6}\s*)?\*\*(.*?)\*\*\s*$/u, "$1$2");
  const page = PAGE.exec(normalized);
  if (page) return { kind: "page" as const, number: Number((page[1] ?? page[2]).normalize("NFKC")), description: page[3] ?? "" };
  const panel = PANEL.exec(normalized);
  return panel ? { kind: "panel" as const, number: Number((panel[1] ?? panel[2]).normalize("NFKC")), description: panel[3] ?? "" } : null;
}

function parseBody(lines: readonly string[], heading: string) {
  const image: string[] = heading ? [heading] : [];
  const dialogue: string[] = [];
  let field: "image" | "dialogue" = "image";
  for (const line of lines) {
    const trimmed = line.trim();
    const scene = SCENE.exec(line.trimStart());
    const speech = DIALOGUE.exec(line.trimStart());
    const narration = NARRATION.exec(line.trimStart());
    if (scene) { field = "image"; if (scene[1]) image.push(scene[1]); }
    // 장소·시간은 그림 문맥에서만 메타데이터다. 명시적인 대사 안의 같은 화자 이름은 보존한다.
    else if (field === "image" && SCENE_CONTEXT.test(line.trimStart())) image.push(line);
    else if (speech) { field = "dialogue"; if (speech[1]) dialogue.push(speech[1]); }
    else if (narration) { field = "dialogue"; if (narration[1]) dialogue.push(`(${narration[1]})`); }
    else if (field === "dialogue" || /^\(.*\)$/u.test(trimmed) || /^[^:：\n]{1,60}[:：]\s*\S/u.test(trimmed)) {
      field = "dialogue"; dialogue.push(line);
    } else image.push(line);
  }
  const withoutOuterBlankLines = (values: string[]) => {
    while (values.length && values[0]?.trim() === "") values.shift();
    while (values.length && values.at(-1)?.trim() === "") values.pop();
    return values.join("\n");
  };
  return { imagePrompt: withoutOuterBlankLines(image), dialogue: withoutOuterBlankLines(dialogue) };
}

export function parseStudioComicScript(source: string): StudioComicScriptImport {
  const lines = source.split(/\r\n|\r|\n/u);
  if (!lines.some((line) => header(line))) return { kind: "plain" };
  const issues: { line: number; code: string; message: string }[] = [];
  if (source.length > STUDIO_COMIC_SCRIPT_LIMITS.characters) {
    return { kind: "invalid", issues: [{ line: 1, code: "source_too_long", message: "원고는 12,000자까지 가져올 수 있어요. 원문을 나눠서 입력해 주세요." }] };
  }
  const panels: StudioComicScriptPanel[] = [];
  const seen = new Set<string>();
  let page = 1;
  let sawPage = false;
  let current: { page: number; number: number; line: number; heading: string; header: string; body: string[] } | null = null;
  const finish = () => {
    if (!current) return;
    const body = parseBody(current.body, current.heading);
    if (!body.imagePrompt.trim() && !body.dialogue.trim()) issues.push({ line: current.line, code: "empty_panel", message: "내용이 없는 컷에 장면이나 대사를 입력해 주세요." });
    panels.push({ sourcePage: current.page, sourcePanel: current.number,
      sourceText: [current.header, ...current.body].join("\n"), ...body });
    current = null;
  };
  let lastNonempty = lines.length - 1;
  while (lastNonempty >= 0 && !lines[lastNonempty]?.trim()) lastNonempty--;
  const firstNonempty = lines.findIndex((line) => line.trim());
  const fenced = firstNonempty >= 0 && /^```(?:text|markdown|script)?\s*$/iu.test(lines[firstNonempty]?.trim() ?? "")
    && lines[lastNonempty]?.trim() === "```";

  lines.forEach((line, index) => {
    if (fenced && (index === firstNonempty || index === lastNonempty)) return;
    const mark = header(line);
    if (!mark) {
      if (current) current.body.push(line);
      else if (line.trim()) issues.push({ line: index + 1, code: "unassigned_content", message: "페이지 제목을 제외한 원문은 컷 아래에 넣어 주세요. 컷 밖의 내용을 버리지 않고 가져오기를 멈췄어요." });
      return;
    }
    finish();
    if (!Number.isSafeInteger(mark.number) || mark.number < 1 || mark.number > 9_999) {
      issues.push({ line: index + 1, code: "invalid_number", message: "페이지와 컷 번호는 1~9,999 사이의 정수로 입력해 주세요." });
      return;
    }
    if (mark.kind === "page") {
      if (sawPage && mark.number <= page) issues.push({ line: index + 1, code: "page_order", message: "페이지 번호가 중복되거나 이전으로 돌아갔어요." });
      page = mark.number; sawPage = true; return;
    }
    const key = `${page}:${mark.number}`;
    if (seen.has(key)) issues.push({ line: index + 1, code: "duplicate_panel", message: "같은 페이지에 동일한 컷 번호가 두 번 있어요." });
    seen.add(key);
    current = { page, number: mark.number, line: index + 1, heading: mark.description, header: line, body: [] };
  });
  finish();
  if (panels.length === 0) issues.push({ line: 1, code: "missing_panels", message: "페이지 아래에 컷 번호와 내용을 넣어 주세요." });
  if (panels.length > STUDIO_COMIC_SCRIPT_LIMITS.panels) issues.push({ line: 1, code: "too_many_panels", message: "한 번에 24컷까지 가져올 수 있어요. 원고를 나눠 주세요. 앞부분만 잘라 저장하지 않았어요." });
  return issues.length ? { kind: "invalid", issues } : { kind: "structured", panels };
}
