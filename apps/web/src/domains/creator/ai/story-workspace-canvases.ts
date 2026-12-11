import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import {
  assertStoryWorkspaceBudget, createStoryWorkspaceDocument, STORY_CANVAS_LIMIT, STORY_CANVAS_NAME_LIMIT, storyCanvasContent,
  type StoryCanvasContent, type StoryCanvasList, type StoryWorkspaceDocument,
} from "./story-workspace-document";

export type StoryCanvasAction =
  | { kind: "new" | "duplicate" }
  | { kind: "rename"; name: string }
  | { kind: "trash" }
  | { kind: "select" | "restore" | "purge"; id: string };

export function storyCanvasList(document: StoryWorkspaceDocument): StoryCanvasList {
  return document.canvases ?? { activeId: "main", entries: [{ id: "main", name: "캔버스 1", trashed: false }] };
}

function availableName(list: StoryCanvasList, prefix: string): string {
  const names = new Set(list.entries.map((entry) => entry.name));
  if (!names.has(prefix)) return prefix;
  for (let i = 2; i <= STORY_CANVAS_LIMIT + 1; i += 1) {
    const candidate = `${prefix} ${i}`;
    if (!names.has(candidate)) return candidate;
  }
  throw new Error("새 캔버스 이름을 정할 수 없습니다.");
}

/** 활성 본문은 문서 최상위에 한 번만 둔다. 비활성 원고·휴지통까지 같은 SQLite 영수증으로 함께 저장한다. */
export function editStoryCanvas(document: StoryWorkspaceDocument, action: StoryCanvasAction): StoryWorkspaceDocument {
  const list = storyCanvasList(document);
  const current = list.entries.find((item) => item.id === list.activeId && !item.trashed);
  if (!current) throw new Error("현재 캔버스를 찾지 못했습니다.");
  const finish = (canvases: StoryCanvasList, body?: StoryCanvasContent): StoryWorkspaceDocument => {
    const next: StoryWorkspaceDocument = { ...document, ...body, version: 3, canvases, updatedAt: new Date().toISOString() };
    assertStoryWorkspaceBudget(next);
    return next;
  };
  if (action.kind === "rename") {
    const name = action.name.trim();
    if (!name || name.length > STORY_CANVAS_NAME_LIMIT) throw new Error("캔버스 이름은 1~60자로 입력해 주세요.");
    if (name === current.name) return document;
    if (list.entries.some((item) => item.name === name)) throw new Error("휴지통을 포함해 같은 이름의 캔버스가 있습니다.");
    return finish({ ...list, entries: list.entries.map((item) => item === current ? { ...item, name } : item) });
  }
  if (action.kind === "restore" || action.kind === "purge") {
    const target = list.entries.find((item) => item.id === action.id && item.trashed);
    if (!target) throw new Error("휴지통에서 해당 캔버스를 찾지 못했습니다.");
    return finish({ ...list, entries: action.kind === "purge"
      ? list.entries.filter((item) => item !== target)
      : list.entries.map((item) => item === target ? { ...item, trashed: false } : item) });
  }
  const outgoing = storyCanvasContent(document);
  const entries = list.entries.map((item) => item === current
    ? { ...item, content: outgoing, trashed: action.kind === "trash" } : item);
  if (action.kind === "new" || action.kind === "duplicate") {
    if (entries.length >= STORY_CANVAS_LIMIT) throw new Error("캔버스가 32개입니다. 백업 후 휴지통을 정리해 주세요.");
    const id = createSecureRandomUuid();
    const duplicate = action.kind === "duplicate";
    const name = availableName(list, duplicate ? `${current.name.slice(0, 50)} 복사본` : `캔버스 ${entries.length + 1}`);
    const next = duplicate ? storyCanvasContent(document) : storyCanvasContent({
      ...createStoryWorkspaceDocument(), font: document.font, agentCategory: document.agentCategory,
    });
    return finish({ activeId: id, entries: [...entries, { id, name, trashed: false }] }, next);
  }
  const target = action.kind === "select" ? entries.find((item) => !item.trashed && item.id === action.id)
    : entries.find((item) => !item.trashed);
  if (!target?.content) throw new Error("열 수 있는 다른 캔버스가 필요합니다.");
  if (target.id === current.id) return document;
  const active = { id: target.id, name: target.name, trashed: false };
  return finish({ activeId: target.id, entries: entries.map((item) => item === target ? active : item) }, target.content);
}
