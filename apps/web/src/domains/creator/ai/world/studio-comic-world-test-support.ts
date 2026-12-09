import { emptyStudioComicWorldDocument, type StudioComicWorldDocument, type StudioComicWorldPlace } from "@toonstudio/contracts/studio-comic-world";
import { emptyStudioComicWorldLocalSnapshot, StudioComicWorldLocalConflict, type StudioComicWorldLocalSnapshot, type StudioComicWorldLocalStore } from "./studio-comic-world-store";

export const worldPlace: StudioComicWorldPlace = {
  id: "harbor", instanceId: "51ac7f81-a9d2-4227-930b-b44e7db49209", name: "별빛 항구", aliases: ["항구"],
  description: "푸른 지붕과 낮은 선착장", visualAnchors: ["동쪽의 붉은 등대"], referenceImage: null,
  rightsStatus: "allowed", canSendToExternalProvider: true, active: true, locked: true,
  revision: 1, createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z",
};
export const worldDocument: StudioComicWorldDocument = { version: 1, places: [worldPlace], rules: [{ id: "sun", text: "태양은 둘이다.", active: true }] };

export function worldDeferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

export function worldMemoryStore(initial: readonly StudioComicWorldLocalSnapshot[] = []) {
  const documents = new Map(initial.map(snapshot => [snapshot.ownerId, snapshot]));
  const store: StudioComicWorldLocalStore = {
    read: async ownerId => documents.get(ownerId) ?? emptyStudioComicWorldLocalSnapshot(ownerId),
    write: async (next, expected, canWrite) => {
      if (!canWrite()) throw new Error("계정 변경");
      const current = documents.get(next.ownerId) ?? emptyStudioComicWorldLocalSnapshot(next.ownerId);
      if (expected !== current.localRevision) throw new StudioComicWorldLocalConflict(current);
      const saved = { ...next, localRevision: expected + 1 };
      documents.set(next.ownerId, saved); return saved;
    },
  };
  return { store, documents };
}

export const worldServer = (document = emptyStudioComicWorldDocument(), revision = 0) => ({ ownerId: "actor-a", revision, document, updatedAt: revision ? worldPlace.updatedAt : null });
