/**
 * 누른 채 끌어 선택 상자를 그렸는지 무대마다 적어 둔다.
 *
 * 잠긴 요소를 눌러 선택 상자를 시작하면, 놓을 때 그 요소의 click이나 tap이 따라온다. 이 둘은 «끌지 않고 뗐다»는 뜻으로 선택을 하나로 좁히거나 바꾸므로,
 * 선택 상자로 고른 것을 덮어쓴다. Konva는 요소를 끌 때만 둘을 내지 않는다.
 */
import type { StudioKonvaEventLike, StudioStageLike } from "./studio-stage-handle-types";

const STAGES_WITH_MARQUEE = new WeakSet<StudioStageLike>();

/** 새로 누르기 시작했다. */
export function beginStudioMarqueePress(stage: StudioStageLike | null): void {
  if (stage) STAGES_WITH_MARQUEE.delete(stage);
}

/** 이번 누름으로 선택 상자를 그렸다. */
export function noteStudioMarqueeDrawn(stage: StudioStageLike | null): void {
  if (stage) STAGES_WITH_MARQUEE.add(stage);
}

/** 선택 상자를 그리고 놓은 데서 따라온 click이나 tap인지. */
export function isStudioMarqueeRelease(event: Pick<StudioKonvaEventLike<unknown>, "type" | "target">): boolean {
  if (event.type !== "click" && event.type !== "tap") return false;
  const stage = event.target.getStage();
  return stage !== null && STAGES_WITH_MARQUEE.has(stage);
}
