import { randomUUID } from "node:crypto";

import {
  StudioComicWorldDocumentSchema,
  type StudioComicWorldDocument,
  type StudioComicWorldPlace,
} from "@toonstudio/contracts/studio-comic-world";

export class ComicWorldDocumentValidationError extends Error {}

function placeContent(place: StudioComicWorldPlace): string {
  const { instanceId: _instance, revision: _revision, createdAt: _created, updatedAt: _updated, ...content } = place;
  return JSON.stringify(Object.entries(content).sort(([a], [b]) => a.localeCompare(b)));
}

/** 기대 자료실 버전의 CAS를 확인한 트랜잭션 안에서만 호출한다. */
export function normalizeComicWorldDocument(
  requested: StudioComicWorldDocument,
  previous: StudioComicWorldDocument,
  now: string,
  instanceId: () => string = randomUUID,
): StudioComicWorldDocument {
  const existing = new Map(previous.places.map((place) => [place.id, place]));
  const places = requested.places.map((place): StudioComicWorldPlace => {
    const prior = existing.get(place.id);
    if (!prior) return { ...place, instanceId: instanceId(), revision: 1, createdAt: now, updatedAt: now };
    const changed = placeContent(place) !== placeContent(prior);
    if (changed && prior.revision === 2_147_483_647) {
      throw new ComicWorldDocumentValidationError("장소 버전 상한을 넘겨 저장할 수 없어요.");
    }
    return {
      ...place, instanceId: prior.instanceId, createdAt: prior.createdAt,
      revision: prior.revision + (changed ? 1 : 0), updatedAt: changed ? now : prior.updatedAt,
    };
  });
  const normalized = StudioComicWorldDocumentSchema.safeParse({ ...requested, places });
  if (!normalized.success) throw new ComicWorldDocumentValidationError("서버 기준을 반영한 자료실의 형식이나 크기를 확인해 주세요.");
  return normalized.data;
}
