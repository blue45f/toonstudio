import type { StudioKonvaEventLike } from "./studio-stage-handle-types";

/**
 * 두 번 눌러 글을 고치기. 캔버스 라이브러리의 더블클릭만으로는 두 경우를 놓친다.
 * - 고르지 않은 글자는 한 장으로 그려 두고 눌림은 대신 받는 도형 하나가 받는다. 누르는 순간 진짜 글자로 바뀌므로
 *   두 번의 눌림이 서로 다른 도형의 것이 된다.
 * - 첫 눌림으로 요소를 고르는 동안 화면이 멈추면 두 번째 눌림이 늦게 처리돼 때를 넘긴다.
 * 그래서 요소의 이름과 실제로 누른 시각으로 센다. 화면이 멈췄으면 고른 모습이 보인 때부터 센다.
 */
const DOUBLE_PRESS_MS = 600;

let last: { readonly id: string; at: number } | null = null;
let openedAt: number | null = null;

/** 대신 받는 도형이 이 요소의 눌림을 받았다. `at`은 입력이 일어난 시각(`event.timeStamp`)이다. */
export function noteStudioPress(id: string, at: number): void {
  const press = { id, at };
  last = press;
  if (typeof requestAnimationFrame === "function") requestAnimationFrame((shown) => { press.at = Math.max(press.at, shown); });
}

/** 고르고, 두 번 누르면 `onEdit`을 부르는 요소의 손잡이. */
export function studioDoublePressProps(id: string, onSelect: (event: never) => void, onEdit: () => void) {
  const press = (at: number) => {
    if (last?.id !== id || at - last.at > DOUBLE_PRESS_MS) return noteStudioPress(id, at);
    last = null;
    openedAt = at;
    onEdit();
  };
  // 라이브러리가 같은 눌림을 더블클릭으로도 알리면 두 번 열지 않는다.
  const twice = (event?: StudioKonvaEventLike<Event>) => { if (event?.evt?.timeStamp !== openedAt) onEdit(); };
  return {
    onClick: (event: StudioKonvaEventLike<MouseEvent>) => { if (event.evt.button === 0) press(event.evt.timeStamp); },
    onTap: (event?: StudioKonvaEventLike<TouchEvent>) => {
      onSelect(event as never);
      press(event?.evt?.timeStamp ?? performance.now());
    },
    onDblClick: twice,
    onDblTap: twice,
  };
}
