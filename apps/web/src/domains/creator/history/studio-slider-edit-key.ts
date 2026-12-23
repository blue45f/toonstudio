/** 이만큼 쉬었다가 다시 움직이면 새로 끈 것으로 본다. */
const PAUSE_MS = 1_000;

let control: EventTarget | null = null;
let movedAt = 0;
let drags = 0;

/**
 * 슬라이더나 색 상자를 끄는 동안의 변경을 되돌리기 한 단계로 묶는 이름. 다른 데서 온 변경이면 null.
 * 슬라이더는 끄는 내내 값을 보낸다. 값마다 한 단계씩 쌓으면 Ctrl+Z를 수십 번 눌러야 끌기 전으로 돌아간다.
 */
export function studioSliderEditKey(event: Event | undefined = globalThis.event): string | null {
  if (!event || !(event.target instanceof HTMLInputElement)) return null;
  const { target } = event;
  if (target.type !== "range" && target.type !== "color") return null;
  const now = performance.now();
  if (target !== control || now - movedAt > PAUSE_MS) drags += 1;
  control = target;
  movedAt = now;
  return `slider:${drags}`;
}
