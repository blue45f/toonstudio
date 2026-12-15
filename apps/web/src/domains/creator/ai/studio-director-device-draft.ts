import { useApp } from "@/shared/lib/store";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";
import { withPlanningDocument } from "../planning/studio-planning-document-store";
import { hydrateStudioAiComicDirectorSession, studioAiComicDirectorStorageKey, updateStudioAiComicDirectorSession, type StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";

type Session = StudioAiComicDirectorSessionDocument;
export class DirectorDeviceOpenFailure extends Error {}

export function directorDeviceDraftKey(id: string, actorId: string | null): string {
  const base = studioAiComicDirectorStorageKey(id);
  return actorId === null ? base : `${base}:actor:${encodeURIComponent(actorId)}`;
}

export async function readDirectorDeviceDraft(id: string, actorId = useApp.getState().userId) {
  return withPlanningDocument("studio-director-drafts", directorDeviceDraftKey(id, actorId), async (_store, raw) => {
    if (raw === null) return { raw, session: null };
    const session = hydrateStudioAiComicDirectorSession(JSON.parse(raw));
    if (!session || session.id !== id) throw Error("저장한 대본을 확인할 수 없어요.");
    return { raw, session };
  }).catch(async cause => {
    // 손상된 본문이나 실패한 이전을 새 대본으로 처리하지 않는다.
    try { await acquireStudioLocalDatabase(); }
    catch { throw new DirectorDeviceOpenFailure("대본 저장소가 열리지 않았어요.", { cause }); }
    throw cause;
  });
}

export async function writeDirectorDeviceDraft(id: string, expected: string | null, value: string, actorId = useApp.getState().userId, canWrite: () => boolean = () => true) {
  const key = directorDeviceDraftKey(id, actorId);
  await withPlanningDocument("studio-director-drafts", key, async (store, current) => {
    if (!canWrite()) throw Error("편집 계정이나 작업이 바뀌었어요. 새 화면에서 다시 시도해 주세요.");
    if (current === value) return;
    if (current !== expected) throw Error("다른 창에서 대본을 수정했어요.");
    await store.set(key, value);
  });
}

const reviewFields = ["scenes", "storyText", "jobs", "stage", "status", "baseDocumentRevision", "imageReferences", "visualBible"] as const;
const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const reviewEqual = (key: typeof reviewFields[number], a: unknown, b: unknown) => equal(
  key === "imageReferences" && a === undefined ? { version: 1, references: [] } : a,
  key === "imageReferences" && b === undefined ? { version: 1, references: [] } : b,
);

/** 패널이 고친 필드만 반영한다. 열린 뒤 다른 창이 같은 필드를 수정했으면 그 저장본을 보존한다. */
export async function saveReviewedDirectorSession(previous: Session, next: Session, actorId = useApp.getState().userId, canWrite: () => boolean = () => true): Promise<void> {
  if (previous.id !== next.id || previous.workId !== next.workId || previous.remixSourceWorkId !== next.remixSourceWorkId)
    throw Error("다른 작품의 검수예요.");
  const changed = reviewFields.filter(key => !reviewEqual(key, previous[key], next[key]));
  if (!changed.length) return;
  const key = directorDeviceDraftKey(next.id, actorId);
  await withPlanningDocument("studio-director-drafts", key, async (store, raw) => {
    if (!canWrite()) throw Error("편집 계정이나 작품이 바뀌었어요.");
    const prior = raw === null ? null : JSON.parse(raw);
    const saved = raw === null ? null : hydrateStudioAiComicDirectorSession(prior);
    if (raw !== null && (!saved || saved.id !== next.id || saved.workId !== next.workId ||
      saved.remixSourceWorkId !== next.remixSourceWorkId)) throw Error("검수할 대본의 작품을 확인해 주세요.");
    if (saved && changed.some(field => !reviewEqual(field, saved[field], previous[field]) && !reviewEqual(field, saved[field], next[field])))
      throw Error("다른 창에서 같은 검수 항목을 바꿨어요.");
    if (saved && changed.every(field => reviewEqual(field, saved[field], next[field]))) return;
    const patch = Object.fromEntries(changed.map(field => [field, next[field]]));
    const changesContent = changed.some(field => field === "scenes" || field === "storyText" || field === "visualBible" || field === "imageReferences");
    const updated = !saved ? next : changesContent ? updateStudioAiComicDirectorSession(saved, patch)
      : { ...saved, ...patch, updatedAt: next.updatedAt };
    await store.set(key, JSON.stringify({ ...updated, localCheckpoint: {
      dirty: true, remoteRevision: prior?.localCheckpoint?.remoteRevision ?? null,
    } }));
  });
}
