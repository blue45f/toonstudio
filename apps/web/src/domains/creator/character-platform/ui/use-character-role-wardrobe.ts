import { useEffect, useRef } from "react";

import { createWardrobeEquip, type WardrobeState } from "../../vrm/studio-vrm-wardrobe";
import { HAND_COMPARISON_PREFIX } from "../pose-document/character-hand-comparison";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterAuthoringSessionEdit } from "../application/character-authoring-authority";
import type { CharacterRoleLook } from "../sculpt-workspace/character-role-looks";
import type { CharacterAuthoringAuthorityHookResult } from "./use-character-authoring-authority";

interface WardrobeSession {
  readonly owner: CharacterAuthoringAuthorityHookResult["authority"];
  readonly baseline: WardrobeState;
  active: boolean;
  beforeCompare: WardrobeState | null;
}

// 같은 옷을 계속 입을 때는 사용자가 고른 품과 원단을 유지한다. 배역에는 상의나 겉옷 중 한 벌만 입힌다.
function dress(before: WardrobeState, look: CharacterRoleLook): WardrobeState {
  const next: WardrobeState = {};
  for (const key of ["top", "bottom", "shoes"] as const) {
    const slot = key === "top" ? look.top.slot : key;
    const item = look[key];
    const current = before[slot];
    const base = current?.itemId === item.itemId ? current : createWardrobeEquip(item.itemId);
    if (!base) throw new Error("배역에 맞는 의상을 찾지 못했어요.");
    next[slot] = { ...base, color: item.color, regions: item.regions };
  }
  return next;
}

/**
 * 원고의 상의 카드는 가장 바깥에 입은 옷만 나타낸다. 이너와 품·맞춤·원단은 기존 세션 이력에
 * 같은 명령으로 보관한다. 준비 중이거나 거절된 명령은 옷장에 쓰지 않는다.
 */
export function useCharacterRoleWardrobe(
  { authority, hydrated }: CharacterAuthoringAuthorityHookResult,
  { wardrobeState, setWardrobeState }: StudioVrmPoserHost,
) {
  const ref = useRef<WardrobeSession | null>(null);
  useEffect(() => {
    if (!hydrated || typeof setWardrobeState !== "function") return;
    if (ref.current?.owner !== authority) {
      ref.current = { owner: authority, baseline: wardrobeState ?? {}, active: false, beforeCompare: null };
    }
    const session = ref.current;
    // 눌러 비교는 이력을 남기지 않는다. 버튼 해제와 Esc 등 모든 미리보기 종료 경로에서 함께 복원한다.
    return authority.subscribe(() => {
      if (!session.active) return;
      const id = authority.getSnapshot().previewCommandId;
      const comparing = id?.startsWith("shaper.compare/") && !id.startsWith(HAND_COMPARISON_PREFIX);
      if (comparing && !session.beforeCompare) {
        session.beforeCompare = wardrobeState ?? {};
        setWardrobeState(session.baseline);
      } else if (!comparing && session.beforeCompare) {
        setWardrobeState(session.beforeCompare);
        session.beforeCompare = null;
      }
    });
  }, [authority, hydrated, wardrobeState, setWardrobeState]);

  return (change?: CharacterRoleLook | { readonly layers: WardrobeState }): CharacterAuthoringSessionEdit | undefined => {
    const session = ref.current;
    if (!session || session.owner !== authority || typeof setWardrobeState !== "function") {
      if (change) throw new Error("의상 편집기를 준비하고 있어요.");
      return undefined;
    }
    if (!change && !session.active) return undefined;
    const wasActive = session.active;
    const before: WardrobeState = session.beforeCompare ?? wardrobeState ?? {};
    const after = !change ? session.baseline : "layers" in change ? change.layers : dress(before, change);
    return {
      apply() { session.active = Boolean(change); setWardrobeState(after); },
      undo() { session.active = wasActive; setWardrobeState(before); },
    };
  };
}
