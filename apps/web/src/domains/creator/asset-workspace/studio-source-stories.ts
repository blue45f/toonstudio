import { storyWorkspaceStorageKey, type StoryWorkspaceDocument } from "../ai/story-workspace-document";
import { STORY_WORKSPACE_NAMESPACE, storyWorkspaceStorage } from "../ai/story-workspace-storage";
import { requireStudioEnumerableKeyValueDatabase } from "../storage/studio-local-conditional-writes";

export interface StorySource {
  readonly key: string;
  readonly revision: number;
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly cuts: ReadonlyArray<{ markerCode: string; description: string }>;
  readonly stale: boolean;
}

export function actorStoryPrefix(actor: string): string {
  const key = storyWorkspaceStorageKey(JSON.stringify(["stories", actor]).slice(0, -1) + ",");
  if (!key || !actor.trim() || actor === "guest") throw new Error("사용자 확인이 필요합니다.");
  return key;
}

export function projectSource(actor: string, key: string, revision: number, doc: StoryWorkspaceDocument): StorySource | null {
  if (!key.startsWith(actorStoryPrefix(actor))) return null;
  let scope: unknown;
  try { scope = JSON.parse(decodeURIComponent(key.slice("toonstudio:story-workspace:".length))); }
  catch { return null; }
  if (!Array.isArray(scope) || scope.length !== 4 || scope[0] !== "stories" || scope[1] !== actor
    || !scope.slice(2).every((id: unknown) => id === null || (typeof id === "string" && id.length > 0))
    || storyWorkspaceStorageKey(JSON.stringify(scope)) !== key) return null;
  if (doc.cloudBinding && (doc.cloudBinding.actorId !== actor || (scope[2] && scope[2] !== doc.cloudBinding.workId))) return null;
  const name = doc.canvases?.entries.find(canvas => canvas.id === doc.canvases?.activeId)?.name;
  const stale = doc.canvasText !== doc.splitSourceText;
  return {
    key, id: doc.id, revision, title: [doc.title.trim(), name].filter(Boolean).join(" · "), text: doc.canvasText,
    stale, cuts: stale ? [] : doc.cuts.map(({ markerCode, description }) => ({ markerCode, description })),
  };
}

/** 이 계정의 스토리즈 저장본만 확인한다. 대화·비활성 캔버스·개인 이력은 편집기에 전달하지 않는다. */
export async function listSourceStories(actor: string, query: string, after: string | undefined, current: () => boolean) {
  const prefix = actorStoryPrefix(actor);
  const { acquireStudioLocalDatabase } = await import("../workspace/local-database-runtime");
  const db = requireStudioEnumerableKeyValueDatabase(await acquireStudioLocalDatabase());
  const items: StorySource[] = [];
  let warnings = 0;
  let cursor = after;
  const needle = query.trim().toLowerCase();
  while (current()) {
    const rows = await db.kvList(STORY_WORKSPACE_NAMESPACE, { prefix, limit: 4, ...(cursor ? { afterKey: cursor } : {}) });
    for (const { key } of rows) {
      if (!current()) throw new DOMException("취소", "AbortError");
      if (!key.startsWith(prefix) || key === cursor) throw new Error("문서 목록의 저장 범위를 확인할 수 없습니다.");
      cursor = key;
      const snapshot = await storyWorkspaceStorage.read(key, current);
      if (!snapshot.document) { warnings++; continue; }
      const item = projectSource(actor, key, snapshot.receipt.storageRevision, snapshot.document);
      if (!item || (!item.title && !item.text.trim() && !item.cuts.length)) continue;
      if (!needle || item.title.toLowerCase().includes(needle) || item.text.toLowerCase().includes(needle)
        || item.cuts.some(cut => cut.description.toLowerCase().includes(needle))) {
        if (items.length === 4) return { items, next: items.at(-1)?.key, warnings };
        items.push(item);
      }
    }
    if (rows.length < 4) break;
  }
  return { items, next: undefined, warnings };
}

export async function sourceIsCurrent(actor: string, item: StorySource, current: () => boolean): Promise<boolean> {
  if (!item.key.startsWith(actorStoryPrefix(actor))) return false;
  const saved = await storyWorkspaceStorage.read(item.key, current);
  if (!saved.document || saved.receipt.storageRevision !== item.revision) return false;
  const live = projectSource(actor, item.key, item.revision, saved.document);
  return !!live && live.id === item.id && live.text === item.text && live.title === item.title
    && live.cuts.length === item.cuts.length && live.cuts.every((cut, index) => cut.description === item.cuts[index]?.description);
}

export function dialogueChoices(text: string): string[] {
  return text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean).map(line =>
    line.replace(/^[^:：\n]{1,24}[:：]\s*/u, "").replace(/^[“"](.+)[”"]$/u, "$1").trim()).filter(Boolean);
}
