/**
 * 3D 펜선을 그리는 동안 캔버스에 함께 닿는 손가락 · 손바닥 · 펜의 교통정리(G03). 2D 캔버스와 같은 규칙을 쓴다 — 손가락
 * 획 도중 둘째 손가락이 닿으면 획을 버리고 두 손가락 화면 조작으로 넘기고, 펜(마우스) 획 도중 닿은 손바닥은 무시하며,
 * 펜은 손가락 · 손바닥보다 앞선다.
 *
 * 펜선은 포인터를 캡처 단계에서 가로채므로 카메라 조작기는 가로챈 접촉을 본 적이 없다. 그대로 두면 나중에 닿은 손가락을
 * 첫 손가락으로 알고 화면을 돌린다. 그래서 카메라에 넘길 손가락은 누름으로, 거둘 손가락은 취소로 조작기에 알린다.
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
  /** 손가락 · 손바닥 획을 버리고 새 접촉으로 다시 시작한다. */
  | "take-over";

/**
 * 첫 손가락(isPrimary)은 다른 손가락이 하나도 없을 때만 생긴다. 그러니 손가락 획 도중 첫 손가락이 새로 닿으면 앞선
 * 손가락은 이미 떨어졌고 떼기만 놓친 것이다 — 사라진 손가락을 카메라에 넘기지 않고 새로 시작한다.
 *
 * @param drawing 지금 획 · 지우기를 하고 있는 접촉. 없으면 null.
 * @param cameraTouches 카메라에 넘긴 채 아직 닿아 있는 손가락.
 */
export function planCharacterSurfaceInkContact(
  drawing: Pick<PointerEvent, "pointerType"> | null,
  incoming: Pick<PointerEvent, "pointerType" | "isPrimary">,
  cameraTouches: ReadonlySet<number>,
): CharacterSurfaceInkContactPlan {
  const touch = incoming.pointerType === "touch";
  if (!drawing) return touch && cameraTouches.size > 0 ? "camera" : "start";
  if (drawing.pointerType === "touch") return touch && !incoming.isPrimary ? "hand-over" : "take-over";
  return touch ? "ignore" : "camera";
}

/**
 * 카메라 조작기에 손가락 하나의 누름 · 취소를 알린다. 조작기는 캔버스가 아니라 캔버스를 감싼 요소에서 듣기 때문에 위로
 * 올라가는 이벤트여야 한다.
 */
export function notifyCharacterCameraTouch(
  canvas: HTMLCanvasElement,
  type: "pointerdown" | "pointercancel",
  pointerId: number,
  at: Pick<PointerEvent, "clientX" | "clientY">,
): void {
  canvas.dispatchEvent(new PointerEvent(type, {
    pointerId,
    pointerType: "touch",
    clientX: at.clientX,
    clientY: at.clientY,
    button: 0,
    buttons: type === "pointerdown" ? 1 : 0,
    bubbles: true,
    cancelable: true,
  }));
}
