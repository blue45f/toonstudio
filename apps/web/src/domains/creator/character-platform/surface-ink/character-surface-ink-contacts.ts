/**
 * 3D 펜선을 그리는 동안 캔버스에 함께 닿는 손가락 · 손바닥 · 펜의 교통정리(G03). 2D 캔버스와 같은 규칙을 쓴다 — 손가락
 * 획 도중 둘째 손가락이 닿으면 획을 버리고 두 손가락 화면 조작으로 넘기고, 펜(마우스) 획 도중 닿은 손바닥은 무시하며,
 * 펜은 손가락 · 손바닥보다 앞선다. 카메라가 어떤 접촉을 따라갈지는 카메라 입구(`character-camera-contacts`)가 맡는다.
 */

/** 새로 닿은 접촉을 어떻게 할지. */
export type CharacterSurfaceInkContactPlan =
  /** 획 · 지우기를 시작해 본다. */
  | "start"
  /** 카메라에 그대로 넘긴다. */
  | "camera"
  /** 아무도 받지 않는다(펜으로 긋는 동안 닿은 손바닥). */
  | "ignore"
  /** 손가락 획을 버리고 두 손가락을 모두 카메라에 넘긴다. */
  | "hand-over"
  /** 하던 획을 버리고 새 접촉으로 다시 시작한다. */
  | "take-over";

/**
 * 첫 손가락(isPrimary)은 다른 손가락이 하나도 없을 때만 생기고, 펜 · 마우스는 종류마다 하나뿐이다. 그러니 손가락 획 도중
 * 첫 손가락이, 펜 획 도중 펜이 새로 닿으면 앞선 접촉은 이미 떨어졌고 떼기만 놓친 것이다 — 사라진 접촉을 카메라에 넘기지
 * 않고 새로 시작한다.
 *
 * @param drawing 지금 획 · 지우기를 하고 있는 접촉. 없으면 null.
 * @param cameraBusy 카메라가 따라가는 접촉이 있는지.
 */
export function planCharacterSurfaceInkContact(
  drawing: Pick<PointerEvent, "pointerType"> | null,
  incoming: Pick<PointerEvent, "pointerType" | "isPrimary">,
  cameraBusy: boolean,
): CharacterSurfaceInkContactPlan {
  const touch = incoming.pointerType === "touch";
  if (!drawing) return touch && cameraBusy ? "camera" : "start";
  if (drawing.pointerType === "touch") return touch && !incoming.isPrimary ? "hand-over" : "take-over";
  if (touch) return "ignore";
  return incoming.pointerType === drawing.pointerType ? "take-over" : "camera";
}
