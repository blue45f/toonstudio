import { canSendStudioComicWorldPlace, StudioComicWorldSelectionSchema,
  type StudioComicWorldDocument, type StudioComicWorldSelection } from "@toonstudio/contracts/studio-comic-world";
import type { StudioComicPlaceSnapshot, StudioComicScenePlaceSnapshot, StudioComicWorldLibrary } from "./studio-comic-world-scene";

export function hydrateStudioComicWorldSelection(value: unknown): StudioComicWorldSelection | undefined {
  const result = StudioComicWorldSelectionSchema.safeParse(value);
  return result.success ? result.data : undefined;
}

export function emptyStudioComicWorldSelection(ownerId: string | null): StudioComicWorldSelection {
  return { version: 1, ownerId, places: [], ruleIds: [] };
}

/** 선택 필드가 없던 세션도 계정 전체 규칙을 자동으로 가져오지 않는다. 기존 컷의 스냅샷은 유지한다. */
export function resolveStudioComicWorldSelection(library: StudioComicWorldLibrary, selection?: StudioComicWorldSelection,
  snapshot?: StudioComicPlaceSnapshot): StudioComicWorldDocument {
  if (!selection) return { version: 1, places: [], rules: [] };
  const parsed = hydrateStudioComicWorldSelection(selection);
  if (!parsed || parsed.ownerId !== library.ownerId) throw new Error("이 작품의 장소 선택 계정이 달라요. 현재 계정의 자료를 다시 선택해 주세요.");
  const places = parsed.places.map(binding => {
    const place = library.document.places.find(item => item.id === binding.id && item.instanceId === binding.instanceId);
    if (!place || !canSendStudioComicWorldPlace(place)) throw new Error("선택한 장소가 삭제·교체되었거나 사용 권한이 바뀌었어요. 이 작품의 장소 선택을 확인해 주세요.");
    return place;
  });
  const rules = parsed.ruleIds.map(id => {
    const rule = library.document.rules.find(item => item.id === id);
    if (!rule || !rule.active) throw new Error("선택한 규칙이 삭제되었거나 사용이 중지됐어요. 이 작품의 규칙 선택을 확인해 주세요.");
    return rule;
  });
  if (snapshot && !places.some(place => place.id === snapshot.placeId && place.instanceId === snapshot.instanceId)) {
    throw new Error("이 컷의 장소가 작품 선택에서 빠졌어요. 장소를 다시 선택하거나 컷에서 해제해 주세요.");
  }
  return { version: 1, places, rules };
}

function isAccountPlaceSnapshot(snapshot: StudioComicScenePlaceSnapshot): snapshot is StudioComicPlaceSnapshot {
  return "instanceId" in snapshot && "ownerId" in snapshot;
}

/** 필드 도입 전의 컷은 계정 장소만 선택 목록으로 이어받는다. 구형 바이블 장소는 계정 선택이 아니다. */
export function studioComicWorldSelectionForSession(ownerId: string | null,
  session: { readonly worldSelection?: StudioComicWorldSelection; readonly scenes: readonly { readonly worldPlaceSnapshot?: StudioComicScenePlaceSnapshot }[] }): StudioComicWorldSelection {
  if (session.worldSelection) return session.worldSelection;
  const places = new Map<string, { id: string; instanceId: string }>();
  for (const scene of session.scenes) {
    const snapshot = scene.worldPlaceSnapshot;
    if (snapshot && isAccountPlaceSnapshot(snapshot) && snapshot.ownerId === ownerId) {
      places.set(snapshot.placeId, { id: snapshot.placeId, instanceId: snapshot.instanceId });
    }
  }
  return { ...emptyStudioComicWorldSelection(ownerId), places: [...places.values()] };
}
