/** 고른 것 가운데 합칠 컷 둘을 찾는다. 모양을 계산하기 전에 알 수 있는 것만 보므로, 단추를 그릴 때도 쓴다. */
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";

import type { El } from "../studio-element-model";

export type StudioCutElement = Extract<El, { type: "frame" }>;

/** 합칠 수 없는 까닭: 컷 둘이 아님, 잠김, 숨김, 서로 다른 배경 그림이 들어 하나를 버려야 함. */
export type StudioCutMergeGate = "pick-two" | "locked" | "hidden" | "backgrounds";

export function studioCutMergeGateCopy(reason: StudioCutMergeGate): string {
  const say = (ko: string, en: string): string => translateBilingualPair("studio.cutMerge", ko, en);
  switch (reason) {
    case "pick-two": return say(
      "합칠 컷 두 개를 함께 고르세요. Shift를 누른 채 하나씩 누르거나, 레이어에서 둘을 골라도 돼요.",
      "Select the two cuts to merge. Hold Shift and click each one, or select both in Layers.",
    );
    case "locked": return say("잠긴 컷이 있어요. 잠금을 푼 뒤 합쳐 주세요.", "One of the cuts is locked. Unlock it, then merge.");
    case "hidden": return say("숨긴 컷이 있어요. 레이어에서 다시 보이게 한 뒤 합쳐 주세요.", "One of the cuts is hidden. Show it in Layers, then merge.");
    case "backgrounds": return say(
      "두 컷에 서로 다른 배경 그림이 들어 있어요. 합치면 하나를 버려야 해서 합치지 않아요.",
      "The two cuts hold different background pictures. Merging would drop one of them, so they stay separate.",
    );
  }
}

export const isStudioCutElement = (element: El): element is StudioCutElement => element.type === "frame";

/** 컷을 둘러 고르면 안의 그림도 함께 골라지므로, 고른 것 가운데 컷만 센다. */
export function pickStudioCutsToMerge(
  elements: readonly El[], groups: readonly LayerGroup[], selectedIds: readonly string[],
): readonly [StudioCutElement, StudioCutElement] | StudioCutMergeGate {
  const chosen = new Set(selectedIds);
  const [first, second, ...more] = elements.filter(isStudioCutElement).filter(({ id }) => chosen.has(id));
  if (!first || !second || more.length > 0) return "pick-two";
  if ([first, second].some((cut) => isEffectivelyLocked(cut, groups))) return "locked";
  if ([first, second].some((cut) => isEffectivelyHidden(cut, groups))) return "hidden";
  if (first.bg && second.bg && first.bg !== second.bg) return "backgrounds";
  return [first, second];
}
