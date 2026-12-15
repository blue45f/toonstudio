import { withPlanningDocument } from "../studio-planning-document-store";
import type { PlotrDocumentState } from "./story-beat-types";

const STORY_DOCUMENT_INDEX_KEY = "toonstudio:story-document-index";
const STORY_DOCUMENT_INDEX_MAX_CHARS = 8 * 1024 * 1024;

export type StoryDocumentSource = Pick<PlotrDocumentState, "projectId" | "title" | "updatedAtIso"> & {
  readonly assetCount: number;
};

function isStoryDocumentSource(entry: unknown): entry is StoryDocumentSource {
  return !!entry && typeof entry === "object"
    && "projectId" in entry && typeof entry.projectId === "string" && !!entry.projectId && entry.projectId.length <= 256
    && "title" in entry && typeof entry.title === "string"
    && "assetCount" in entry && typeof entry.assetCount === "number" && Number.isInteger(entry.assetCount) && entry.assetCount >= 0
    && "updatedAtIso" in entry && typeof entry.updatedAtIso === "string" && Number.isFinite(Date.parse(entry.updatedAtIso));
}

function parseIndex(raw: string | null): StoryDocumentSource[] {
  if (raw === null) return [];
  if (raw.length > STORY_DOCUMENT_INDEX_MAX_CHARS) throw new Error("기기 콘티 목록이 읽기 한도를 넘었어요.");
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || !rows.every(isStoryDocumentSource)) throw new Error("기기 콘티 목록의 형식을 확인하지 못했어요.");
  return rows.map(({ projectId, title, assetCount, updatedAtIso }) => ({ projectId, title, assetCount, updatedAtIso }));
}

export function describeStorySource(document: PlotrDocumentState): StoryDocumentSource {
  return { projectId: document.projectId, title: document.title, updatedAtIso: document.updatedAtIso, assetCount: document.assets.length };
}

export async function readStoryDocumentIndex(): Promise<readonly StoryDocumentSource[]> {
  return withPlanningDocument("studio-plotr-workbenches", STORY_DOCUMENT_INDEX_KEY, async (_store, raw) => parseIndex(raw));
}

export async function rememberStorySource(source: StoryDocumentSource): Promise<void> {
  await withPlanningDocument("studio-plotr-workbenches", STORY_DOCUMENT_INDEX_KEY, async (store, raw) => {
    const entries = parseIndex(raw);
    const previous = entries.find((entry) => entry.projectId === source.projectId);
    if (!previous && source.assetCount === 0) return;
    if (previous && (Date.parse(previous.updatedAtIso) > Date.parse(source.updatedAtIso)
      || (previous.title === source.title && previous.assetCount === source.assetCount))) return;
    const next = JSON.stringify([...entries.filter((entry) => entry.projectId !== source.projectId), source]);
    if (next.length > STORY_DOCUMENT_INDEX_MAX_CHARS) throw new Error("기기 콘티 목록이 저장 한도를 넘었어요.");
    await store.set(STORY_DOCUMENT_INDEX_KEY, next);
  });
}
