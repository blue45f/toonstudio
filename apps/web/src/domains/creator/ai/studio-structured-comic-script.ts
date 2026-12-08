import type { ScenarioSceneDraft, ScenarioScenesPlan } from "../studio-scenario-scenes";

export const STRUCTURED_COMIC_PANEL_LIMIT = 24;
export type StructuredComicScriptResult =
  | { readonly kind: "prose" }
  | { readonly kind: "invalid"; readonly error: string }
  | { readonly kind: "script"; readonly plan: ScenarioScenesPlan; readonly pageCount: number };

type ScriptPanel = { page: number; panel: number; lines: string[] };
const PAGE_HEADER = /^(?:(?:page|페이지|쪽|trang)\s*(\d+)|(\d+)\s*(?:페이지|쪽|ページ)|ページ\s*(\d+))\s*(?:[:：.\-–—]\s*(.*))?$/iu;
const PANEL_HEADER = /^(?:(?:panel|cut|컷|장면|コマ|khung)\s*(\d+)|(\d+)\s*(?:컷|コマ))\s*(?:[:：.\-–—]\s*(.*))?$/iu;
const DIRECTION_LABEL = /^(?:shot|camera|action|scene|setting|background|description|visual|location|sfx|sound|샷|카메라|구도|행동|동작|장면|배경|설명|묘사|효과음|장소|연출)\s*[:：]/iu;
const DIALOGUE_LABEL = /^(?:dialogue|대사|台詞|대화)\s*[:：]\s*/iu;
const SPEAKER_LINE = /^@?[\p{L}\p{N}_ .’'-]{1,80}\s*[:：]/u;

function headerText(line: string): string {
  return line.trim().replace(/^#{1,6}\s*/u, "").replace(/^\*\*(.*?)\*\*\s*$/u, "$1")
    .replace(/^\[(.*?)\]\s*$/u, "$1");
}

function sceneFromPanel(panel: ScriptPanel): ScenarioSceneDraft | null {
  const directions: string[] = [];
  const dialogue: string[] = [];
  let dialogueBlock = false;
  for (const source of panel.lines) {
    const line = source.trim();
    if (!line) continue;
    if (DIALOGUE_LABEL.test(line)) {
      const content = line.replace(DIALOGUE_LABEL, "");
      if (content) dialogue.push(content);
      dialogueBlock = true;
    } else if (DIRECTION_LABEL.test(line)) {
      directions.push(line);
      dialogueBlock = false;
    } else if (SPEAKER_LINE.test(line) || /^\(.*\)$/u.test(line)) {
      dialogue.push(line);
      dialogueBlock = true;
    } else if (dialogueBlock) {
      // 줄바꿈을 포함한 대사는 원문의 순서와 내용을 그대로 남긴다.
      dialogue.push(line);
    } else {
      directions.push(line);
    }
  }
  if (!directions.length && !dialogue.length) return null;
  return {
    beatType: "transition",
    summary: (directions[0] ?? dialogue[0] ?? "").slice(0, 240),
    imagePrompt: directions.join("\n"),
    dialogue: dialogue.join("\n"),
    sourceScript: { page: panel.page, panel: panel.panel },
  };
}

/** 명시적으로 번호를 붙인 원고만 읽는다. 산문은 기존 AI 구성 경로에 맡긴다. */
export function parseStudioStructuredComicScript(source: string): StructuredComicScriptResult {
  const panels: ScriptPanel[] = [];
  const preamble: string[] = [];
  let page = 1;
  let current: ScriptPanel | null = null;
  const seen = new Set<string>();
  for (const line of source.replace(/\r\n?/gu, "\n").split("\n")) {
    const header = headerText(line);
    const pageMatch = PAGE_HEADER.exec(header);
    if (pageMatch) {
      page = Number(pageMatch[1] ?? pageMatch[2] ?? pageMatch[3]);
      if (!Number.isSafeInteger(page) || page < 1 || page > 999) {
        return { kind: "invalid", error: "페이지 번호는 1~999 사이로 적어 주세요." };
      }
      current = null;
      if (pageMatch[4]) preamble.push(pageMatch[4]);
      continue;
    }
    const panelMatch = PANEL_HEADER.exec(header);
    if (panelMatch) {
      const number = Number(panelMatch[1] ?? panelMatch[2]);
      const key = `${page}:${number}`;
      if (!Number.isSafeInteger(number) || number < 1 || number > 999 || seen.has(key)) {
        return { kind: "invalid", error: "컷 번호를 확인해 주세요. 같은 페이지에서 컷 번호가 겹치면 안 돼요." };
      }
      seen.add(key);
      current = { page, panel: number, lines: panelMatch[3] ? [panelMatch[3]] : [] };
      panels.push(current);
      if (panels.length > STRUCTURED_COMIC_PANEL_LIMIT) {
        return { kind: "invalid", error: `한 번에 ${STRUCTURED_COMIC_PANEL_LIMIT}컷까지 가져올 수 있어요. 원고를 나누어 가져오세요.` };
      }
    } else if (current) current.lines.push(line);
    else if (line.trim()) preamble.push(line.trim());
  }
  if (!panels.length) return { kind: "prose" };
  const scenes: ScenarioSceneDraft[] = [];
  for (const panel of panels) {
    const scene = sceneFromPanel(panel);
    if (!scene) return { kind: "invalid", error: `${panel.page}페이지 ${panel.panel}컷에 장면 설명이나 대사를 적어 주세요.` };
    scenes.push(scene);
  }
  return {
    kind: "script",
    plan: { characterDescription: preamble.join("\n"), scenes },
    pageCount: new Set(panels.map(panel => panel.page)).size,
  };
}

export const STRUCTURED_COMIC_TEMPLATES = Object.freeze([
  { id: "page", ko: "페이지 원고", en: "Page script", text: "Page 1\nPanel 1\n배경: 아침의 작은 서점. 창문은 왼쪽에 있다.\n주인공: 오늘은 어떤 이야기를 만나게 될까?\n\nPanel 2\n구도: 오래된 책 한 권을 발견하는 손의 접사.\n주인공: 이 책에는 내 이름이 적혀 있어!" },
  { id: "vertical", ko: "세로 웹툰", en: "Vertical comic", text: "1페이지\n1컷\n배경: 비가 그친 버스 정류장.\n(오래 기다린 약속)\n\n2컷\n구도: 멀리서 다가오는 친구의 실루엣.\n친구: 많이 기다렸지?\n\n3컷\n구도: 두 사람이 나란히 걷는 뒷모습.\n주인공: 이제 가자." },
  { id: "four-panel", ko: "네 컷 원고", en: "Four-panel script", text: "Page 1\nPanel 1\n배경: 아침 식탁.\n주인공: 오늘은 일찍 출발해야지.\n\nPanel 2\n구도: 빈 가방을 살펴보는 주인공.\n주인공: 열쇠가 어디 있지?\n\nPanel 3\n구도: 집 안을 찾는 모습.\n(10분 뒤)\n\nPanel 4\n구도: 손에 꼭 쥐고 있던 열쇠의 접사.\n주인공: 처음부터 들고 있었네." },
]);
