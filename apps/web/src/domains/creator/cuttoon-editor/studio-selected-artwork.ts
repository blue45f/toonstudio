import { useApp } from "@/shared/lib/store";
import type { StudioArtworkSelection } from "./studio-artwork-selection";

/** 원고의 같은 레이어를 계속 가리키는 동안만 원본을 임시 분석에 쓸 수 있다. */
export function captureStudioArtworkValidity(
  selection: StudioArtworkSelection,
  read: () => StudioArtworkSelection | null,
) {
  const valid = selection.captureValidity();
  const generation = useApp.getState().authGeneration;
  return () => {
    const now = read();
    const { userId, authGeneration } = useApp.getState();
    return !!now && !now.locked && authGeneration === generation
      && now.ownerId === selection.ownerId && now.ownerId === userId
      && now.documentKey === selection.documentKey && now.pageId === selection.pageId
      && now.elements === selection.elements && now.groups === selection.groups
      && now.hidden === selection.hidden && now.pixels === selection.pixels
      && now.ids.length === selection.ids.length && now.ids.every((id, i) => id === selection.ids[i]) && valid();
  };
}
