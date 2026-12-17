import { planStudioHandPanInertiaFrame } from "./studio-hand-navigation-engine";

const MIN_FLICK_VELOCITY = 72;

/**
 * 손을 뗀 뒤 스크롤 뷰포트를 같은 속도로 이어 미끄러뜨린다(손바닥 도구와 같은 감쇠).
 * 움직임 줄이기에서는 바로 멈추고, 돌려받은 함수를 부르면 즉시 멈춘다(새 손이 닿는 순간).
 * React 상태는 건드리지 않는다. `onFrame`은 스크롤 위치 동기화처럼 가벼운 일만 맡긴다.
 */
export function startStudioScrollInertia(
  node: HTMLElement,
  velocityX: number,
  velocityY: number,
  onFrame?: () => void,
): () => void {
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (reduced || typeof globalThis.requestAnimationFrame !== "function") return () => {};
  if (Math.hypot(velocityX, velocityY) < MIN_FLICK_VELOCITY) return () => {};
  let vx = velocityX;
  let vy = velocityY;
  let previous = globalThis.performance.now();
  let frame = 0;
  node.dataset.studioHandPanInertia = "true";
  const stop = () => {
    if (frame) globalThis.cancelAnimationFrame(frame);
    frame = 0;
    delete node.dataset.studioHandPanInertia;
  };
  const tick = (timestamp: number) => {
    const plan = planStudioHandPanInertiaFrame({ velocityX: vx, velocityY: vy, elapsedMs: timestamp - previous, reducedMotion: false });
    previous = timestamp;
    const beforeLeft = node.scrollLeft;
    const beforeTop = node.scrollTop;
    node.scrollLeft += plan.deltaX;
    node.scrollTop += plan.deltaY;
    vx = node.scrollLeft !== beforeLeft ? plan.velocityX : 0;
    vy = node.scrollTop !== beforeTop ? plan.velocityY : 0;
    onFrame?.();
    if (plan.shouldContinue && (vx !== 0 || vy !== 0)) {
      frame = globalThis.requestAnimationFrame(tick);
      return;
    }
    stop();
  };
  frame = globalThis.requestAnimationFrame(tick);
  return stop;
}
