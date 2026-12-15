import { withPlanningDocument } from "../studio-planning-document-store";
import { parsePlotrDocumentState, plotrStorageKey, STORY_DOCUMENT_MAX_CHARS } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyDocumentContentKey, validateStoryDocument } from "./story-document-validation";

function key(projectId: string) { return `${plotrStorageKey(projectId)}:previous`; }

export async function readStoryDocumentBackup(projectId: string): Promise<PlotrDocumentState | null> {
  const normalized = projectId.trim() || "default";
  const corrupt = () => new Error("이전 콘티의 형식을 확인하지 못했어요. 백업 원본을 유지했어요.");
  return withPlanningDocument("studio-plotr-workbenches", key(normalized), async (store, raw) => {
    if (raw !== null) {
      const value = parsePlotrDocumentState(raw, normalized);
      if (!value) throw corrupt();
      return value;
    }
    // 이전 작업본의 백업 키와 원문을 그대로 보존한다.
    const legacy = await store.get(`toonstudio:story-document-recovery:${encodeURIComponent(normalized)}`);
    if (legacy === null) return null;
    if (legacy.length > STORY_DOCUMENT_MAX_CHARS) throw corrupt();
    try {
      const envelope: unknown = JSON.parse(legacy);
      if (!envelope || typeof envelope !== "object"
        || !("schemaVersion" in envelope) || envelope.schemaVersion !== 1
        || !("projectId" in envelope) || envelope.projectId !== normalized
        || !("document" in envelope)) throw corrupt();
      return validateStoryDocument(envelope.document, normalized);
    } catch {
      throw corrupt();
    }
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
