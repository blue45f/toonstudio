import { withPlanningDocument } from "../studio-planning-document-store";
import { parsePlotrDocumentState, plotrStorageKey, STORY_DOCUMENT_MAX_CHARS } from "./plotr-device-store";
import type { PlotrDocumentState } from "./plotr-types";
import { storyDocumentContentKey, validateStoryDocument } from "./story-document-validation";

function key(projectId: string) { return `${plotrStorageKey(projectId)}:previous`; }

export async function readStoryDocumentBackup(projectId: string): Promise<PlotrDocumentState | null> {
  return withPlanningDocument("studio-plotr-workbenches", key(projectId), async (_store, raw) => {
    if (!raw) return null;
    const value = parsePlotrDocumentState(raw, projectId);
    if (!value) throw new Error("이전 콘티의 형식을 확인하지 못했어요. 백업 원본을 유지했어요.");
    return value;
  });
}

export async function saveStoryDocumentBackup(document: PlotrDocumentState): Promise<void> {
  const valid = validateStoryDocument(document);
  const backupKey = key(valid.projectId);
  await withPlanningDocument("studio-plotr-workbenches", backupKey, async (store) => {
    const raw = JSON.stringify(valid);
    if (raw.length > STORY_DOCUMENT_MAX_CHARS) throw new Error("이전 콘티가 백업 한도를 넘어요. 원본을 내보낸 뒤 회차를 나눠 주세요.");
    await store.set(backupKey, raw);
    const readback = parsePlotrDocumentState(await store.get(backupKey), valid.projectId);
    if (!readback || storyDocumentContentKey(readback) !== storyDocumentContentKey(valid)) throw new Error("이전 콘티 백업을 확인하지 못해 교체를 중단했어요.");
  });
}
