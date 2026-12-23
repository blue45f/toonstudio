/**
 * 관절 핸들을 끄는 동안 함께 닿는 손가락 · 손바닥 · 펜의 교통정리. 규칙은 3D 펜선 · 표면 드로잉과 같다.
 *
 * 핸들은 캔버스 위에 뜬 단추라 저마다 따로 끌기를 시작하고, 자기가 받은 누름을 카메라까지 올려 보내지 않는다. 핸들끼리 서로를
 * 모르면 펜으로 한 관절을 돌리는 동안 다른 핸들에 놓인 손바닥이 그 편집을 취소하고 엉뚱한 관절을 잠그며, 확대하려고 벌린 두
 * 손가락은 관절을 돌린다. 그래서 뷰포트에 닿는 누름을 핸들보다 먼저 듣고, 한 번에 한 접촉만 핸들을 끌게 한다.
 *
 * 누르는 범위는 보이는 점보다 넓어서, 휴대폰처럼 그림이 작으면 한 자리를 여러 핸들이 덮는다. 브라우저는 그중 카메라에 가까운 것을
 * 고르므로 발의 마름모 한가운데를 눌러도 앞에 있는 발끝이 돌아간다. 겹친 자리에서는 보이는 점이 가장 가까운 핸들을 잡게 한다.
 */
import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useRef } from "react";

import { characterCameraContacts } from "../character-platform/sculpt-workspace/character-camera-contacts";
import { admitCharacterViewportContact, consumeCharacterViewportContact } from "../character-platform/sculpt-workspace/character-viewport-contacts";

/**
 * 핸들을 누른 접촉으로 끌기를 시작한다. 끌기가 끝나면 돌려준 함수를 부른다.
 *
 * @param finish 핸들 밖에서 끌기를 끝낸다. 손을 뗐으면 확정하고, 취소됐거나 다른 접촉에 넘기면(cancelled) 시작 자세로 되돌린다.
 */
export type BeginStudioVrmJointHandleContact = (contact: PointerEvent, finish: (cancelled: boolean) => void) => () => void;

/** 지금 누를 수 있는 핸들 단추. */
const HANDLES = "[data-joint-control]:enabled, [data-ik-control]:enabled";

/** 그 자리를 덮은 핸들을 보이는 점이 가까운 것부터 늘어놓는다. */
function handlesUnder(viewport: HTMLElement, { clientX, clientY }: PointerEvent): HTMLElement[] {
  return [...viewport.querySelectorAll<HTMLElement>(HANDLES)].flatMap((handle) => {
    const { left, top, width, height } = handle.getBoundingClientRect();
    const [x, y] = [Math.abs(clientX - left - width / 2), Math.abs(clientY - top - height / 2)];
    return x < width / 2 && y < height / 2 ? [{ handle, distance: Math.hypot(x, y) }] : [];
  }).sort((a, b) => a.distance - b.distance).map(({ handle }) => handle);
}

/** @param active 핸들이 화면에 나와 있는지. */
export function useStudioVrmJointHandleContacts(active: boolean): BeginStudioVrmJointHandleContact {
  const canvas = useThree((state) => state.gl.domElement);
  const viewport: HTMLElement = useThree((state) => state.events).connected ?? canvas;
  /** 지금 핸들을 끄는 접촉과 그 마지막 이벤트. */
  const dragRef = useRef<{ contact: PointerEvent; readonly finish: (cancelled: boolean) => void } | null>(null);

  useEffect(() => {
    if (!active) return undefined;
    /** 브라우저가 고른 것보다 가까운 핸들이 있으면 누름을 그리로 다시 보낸다. */
    const handToNearest = (event: PointerEvent): boolean => {
      const target = event.target as Element;
      // 실행 취소처럼 핸들 위에 뜬 화면 단추를 누른 것은 그대로 둔다.
      if (target !== canvas && !target.closest(HANDLES)) return false;
      const [nearest] = handlesUnder(viewport, event);
      if (!nearest || nearest.contains(target)) return false;
      consumeCharacterViewportContact(event);
      nearest.dispatchEvent(new PointerEvent(event.type, event));
      return true;
    };
    const press = (event: PointerEvent) => {
      if (handToNearest(event)) return;
      const drag = dragRef.current;
      const plan = admitCharacterViewportContact(canvas, drag?.contact ?? null, event);
      if (plan === "hand-over" || plan === "take-over") drag?.finish(true);
      if (plan !== "camera") return;
      // 화면을 돌리던 손가락 곁에 둘째 손가락이 닿았다. 핸들에 닿기 전에 카메라에 넘겨야 핸들 위에서도 두 손가락으로 확대한다.
      // 펜으로 핸들을 끄는 중에 누른 마우스(또는 그 반대)는 카메라도 핸들도 받지 않는다.
      if (event.pointerType === "touch") characterCameraContacts(canvas)?.follow(event);
      consumeCharacterViewportContact(event);
    };
    const move = (event: PointerEvent) => {
      if (dragRef.current?.contact.pointerId === event.pointerId) dragRef.current.contact = event;
      if (event.buttons !== 0) return;
      // 누르지 않고 지나가는 마우스 · 펜에는 가장 가까운 핸들만 남긴다. 그래야 강조되는 핸들과 눌러서 잡히는 핸들이 같다.
      const [, ...farther] = handlesUnder(viewport, event);
      for (const handle of viewport.querySelectorAll<HTMLElement>(HANDLES)) handle.style.pointerEvents = farther.includes(handle) ? "none" : "auto";
    };
    viewport.addEventListener("pointerdown", press, true);
    viewport.addEventListener("pointermove", move, true);
    return () => {
      viewport.removeEventListener("pointerdown", press, true);
      viewport.removeEventListener("pointermove", move, true);
    };
  }, [active, canvas, viewport]);

  return useCallback((contact, finish) => {
    // 펜 · 마우스로 잡으면 먼저 닿아 있던 손바닥을 카메라가 놓게 한다. 놓지 않으면 편집을 마친 뒤 그 손바닥이 화면을 돌린다.
    characterCameraContacts(canvas)?.release();
    dragRef.current = { contact, finish };
    // 포인터 캡처가 없거나 핸들이 떼기를 놓쳐도 끌기가 남지 않게 한다.
    const lift = (event: PointerEvent) => {
      if (event.pointerId === contact.pointerId) finish(event.type === "pointercancel");
    };
    const interrupt = () => { finish(true); };
    window.addEventListener("pointerup", lift);
    window.addEventListener("pointercancel", lift);
    window.addEventListener("blur", interrupt);
    document.addEventListener("visibilitychange", interrupt);
    return () => {
      dragRef.current = null;
      window.removeEventListener("pointerup", lift);
      window.removeEventListener("pointercancel", lift);
      window.removeEventListener("blur", interrupt);
      document.removeEventListener("visibilitychange", interrupt);
    };
  }, [canvas]);
}

/**
 * 손가락으로 길게 눌러 뜬 메뉴 이벤트인지. 안드로이드는 누르고 있는 동안, 윈도는 뗄 때 보낸다. 손가락의 길게 누르기는 핸들이 직접
 * 재서 잠그므로, 이 이벤트로 한 번 더 뒤집으면 잠갔다가 바로 풀린다.
 */
export function isTouchContextMenu(event: MouseEvent): boolean {
  return (event as PointerEvent).pointerType === "touch";
}
