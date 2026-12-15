import { hairClipSide } from "./studio-vrm-prop-anchors";
import { heldOn, holdingHand } from "./studio-vrm-prop-hands";

import type { PropInstance } from "./studio-vrm-props";

/** 착용하거나 옮긴 핀의 관자놀이만 비운다. 저장된 원고를 그대로 읽을 때는 호출하지 않는다. */
export function withoutReplacedHairClips(items: readonly PropInstance[], placed: PropInstance) {
  const side = hairClipSide(placed);
  return side ? items.filter(item => item.uid === placed.uid || hairClipSide(item) !== side) : items;
}

export function insertStudioVrmProp(items: readonly PropInstance[], item: PropInstance): PropInstance[] {
  return [...withoutReplacedHairClips(items, item), item];
}

export function updateStudioVrmProp(items: PropInstance[], uid: string, patch: Partial<PropInstance>): PropInstance[] {
  const current = items.find(item => item.uid === uid);
  if (!current) return items;
  const updated = { ...current, ...patch };
  const kept = hairClipSide(current) === hairClipSide(updated) ? items : withoutReplacedHairClips(items, updated);
  return kept.map(item => item === current ? updated : item);
}

export function restoredPropSelection(items: readonly PropInstance[], selected: string, next: readonly PropInstance[]): string | null {
  if (next.some(item => item.uid === selected)) return selected;
  const previous = items.find(item => item.uid === selected);
  const hand = previous && holdingHand(previous);
  if (hand) {
    const matches = heldOn(next, hand);
    return matches.length === 1 ? matches[0].uid : null;
  }
  const side = previous && hairClipSide(previous);
  return side ? next.find(item => hairClipSide(item) === side)?.uid ?? null : null;
}
