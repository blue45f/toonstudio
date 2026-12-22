/** 표면 드로잉(브러시 · 채우기 · 스포이드)이 캔버스에 닿은 접촉을 카메라와 나누는 방법. 규칙은 3D 펜선과 같다. */
import { characterCameraContacts } from "../character-platform/sculpt-workspace/character-camera-contacts";
import { admitCharacterViewportContact } from "../character-platform/sculpt-workspace/character-viewport-contacts";

/**
 * 이 접촉으로 칠하기 · 채우기를 시작한다. 펜 · 마우스면 먼저 닿아 있던 손바닥을 카메라가 놓게 하고, 손가락이면 카메라도 계속
 * 쥐고 있게 해 둘째 손가락이 닿을 때 함께 확대한다.
 */
export function beginStudioVrmTexturePaintContact(canvas: HTMLCanvasElement, contact: PointerEvent): PointerEvent {
  if (contact.pointerType !== "touch") characterCameraContacts(canvas)?.release();
  return contact;
}

/**
 * 캔버스에 새 접촉이 닿았다. 그 때문에 칠하기 · 채우기를 그만둬야 하면 그만둘 접촉을, 아니면 null 을 돌려준다.
 *
 * @param painting 칠하거나 채우려고 누르고 있는 접촉의 마지막 이벤트. 없으면 null.
 */
export function interruptedStudioVrmTexturePaint(
  canvas: HTMLCanvasElement,
  painting: PointerEvent | null,
  incoming: PointerEvent,
): PointerEvent | null {
  const plan = admitCharacterViewportContact(canvas, painting, incoming);
  // 채우거나 저장하는 동안에는 카메라가 꺼져 있어 누름을 듣지 못한다. 그사이 댄 손가락을 넘겨 두면 켜지는 대로 따라간다.
  // 펜 · 마우스는 보조 키에 맞는 버튼 동작이 정해진 뒤에 들어야 하므로, 카메라가 제 차례에 듣게 둔다.
  if (!painting && incoming.pointerType === "touch") characterCameraContacts(canvas)?.follow(incoming);
  return plan === "hand-over" || plan === "take-over" ? painting : null;
}
