/** 주소를 바꿔 비우는 검색창은 한두 프레임 늦게 비워진다. 반 초쯤까지만 기다린다. */
const FRAMES_TO_WAIT = 30;

/**
 * 검색창의 지우기(×)를 누르면 단추가 사라지면서 초점이 본문으로 빠진다.
 * 그때만 검색창으로 돌려줘, 지운 자리에서 바로 이어 적게 한다.
 */
export function returnFocusToClearedSearch(event: Event): void {
  const button = event.target instanceof Element ? event.target.closest("button") : null;
  if (!button?.querySelector(".lucide-x")) return;
  const field = button.parentElement?.querySelector<HTMLInputElement>('input[type="search"]');
  if (!field?.value) return;
  let frames = FRAMES_TO_WAIT;
  const settle = () => {
    if (button.isConnected || field.value) {
      frames -= 1;
      if (frames > 0) requestAnimationFrame(settle);
      return;
    }
    if (document.activeElement === document.body) field.focus({ preventScroll: true });
  };
  requestAnimationFrame(settle);
}
