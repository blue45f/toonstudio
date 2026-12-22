/**
 * 캐릭터 화면에 그리거나 칠하는 동안 함께 닿는 손가락 · 손바닥 · 펜의 교통정리. 3D 펜선과 표면 드로잉이 같이 쓴다.
 * 2D 캔버스와 같은 규칙이다 — 손가락 획 도중 둘째 손가락이 닿으면 획을 버리고 두 손가락 화면 조작으로 넘기고,
 * 펜(마우스) 획 도중 닿은 손바닥은 무시하며, 펜은 손가락 · 손바닥보다 앞선다.
 */

import { characterCameraContacts } from "./character-camera-contacts";

/** 새로 닿은 접촉을 어떻게 할지. */
export type CharacterViewportContactPlan =
  /** 획 · 지우기 · 채우기를 시작해 본다. */
  | "start"
  /** 카메라에 그대로 넘긴다. */
  | "camera"
  /** 아무도 받지 않는다(펜 · 마우스가 닿아 있는 동안 닿은 손바닥). */
  | "ignore"
  /** 손가락 획을 버리고 두 손가락을 모두 카메라에 넘긴다. */
  | "hand-over"
  /** 하던 획을 버리고 새 접촉으로 다시 시작한다. */
  | "take-over";

/**
 * 첫 손가락(isPrimary)은 다른 손가락이 하나도 없을 때만 생기고, 펜 · 마우스는 종류마다 하나뿐이다. 그러니 손가락 획 도중
 * 첫 손가락이, 펜 획 도중 펜이 새로 닿으면 앞선 접촉은 이미 떨어졌고 떼기만 놓친 것이다 — 사라진 접촉을 카메라에 넘기지
 * 않고 새로 시작한다. 첫 손가락이 닿았는데 카메라가 이미 누군가를 따라가고 있으면, 그것은 화면을 쥔 펜 · 마우스다.
 *
 * @param drawing 지금 획 · 지우기 · 채우기를 하고 있는 접촉. 없으면 null.
 * @param cameraBusy 카메라가 따라가는 접촉이 있는지.
 */
export function planCharacterViewportContact(
  drawing: Pick<PointerEvent, "pointerType"> | null,
  incoming: Pick<PointerEvent, "pointerType" | "isPrimary">,
  cameraBusy: boolean,
): CharacterViewportContactPlan {
  const touch = incoming.pointerType === "touch";
  if (!drawing) {
    if (!touch || !cameraBusy) return "start";
    return incoming.isPrimary ? "ignore" : "camera";
  }
  if (drawing.pointerType === "touch") return touch && !incoming.isPrimary ? "hand-over" : "take-over";
  if (touch) return "ignore";
  return incoming.pointerType === drawing.pointerType ? "take-over" : "camera";
}

/**
 * 편집 도구가 캔버스에 새로 닿은 접촉을 캡처 단계에서 받아 카메라와 나눈다. 도구는 돌려받은 계획대로 하던 것을 그만두거나
 * 새로 시작하기만 하면 된다. 무시하거나 카메라에 넘긴 누름은 3D 장면까지 올라가지 않는다 — 올라가면 그 자리의 손목 표식
 * 같은 손잡이까지 눌러 포즈를 바꾼다.
 *
 * @param drawing 지금 획 · 지우기 · 채우기를 하고 있는 접촉의 마지막 이벤트. 없으면 null.
 */
export function admitCharacterViewportContact(
  canvas: HTMLCanvasElement,
  drawing: PointerEvent | null,
  incoming: PointerEvent,
): CharacterViewportContactPlan {
  const camera = characterCameraContacts(canvas);
  camera?.settle(incoming);
  const plan = planCharacterViewportContact(drawing, incoming, camera?.busy() ?? false);
  if (drawing && plan === "hand-over") {
    camera?.follow(drawing);
    camera?.follow(incoming);
  }
  if (plan === "ignore" || plan === "hand-over") consumeCharacterViewportContact(incoming);
  return plan;
}

/** 편집 도구가 가져간 포인터 이벤트를 카메라와 3D 장면에 알리지 않는다. */
export function consumeCharacterViewportContact(event: PointerEvent): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}
