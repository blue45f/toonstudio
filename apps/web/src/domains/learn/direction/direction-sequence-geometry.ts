export function sequenceReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 컷의 실제 표시 위치를 기준으로 현재 읽는 장면을 선택한다. */
export function nearestSequenceBeat(center: number, boxes: readonly { top: number; height: number }[]): number {
  let closest = 0;
  let distance = Number.POSITIVE_INFINITY;
  boxes.forEach((box, index) => {
    const next = Math.abs(center - (box.top + box.height / 2));
    if (next < distance) { distance = next; closest = index; }
  });
  return closest;
}

