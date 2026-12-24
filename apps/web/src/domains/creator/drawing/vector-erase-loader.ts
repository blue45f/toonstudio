/**
 * «교점까지 지우기»의 계산 코드를 이 도구를 켤 때 불러온다. 교점 계산은 이 도구만 쓰므로
 * 편집기를 열 때 함께 받지 않는다.
 */
type StudioVectorErasePlanner =
  typeof import("./vector-erase-to-intersection-apply").planStudioVectorEraseToIntersectionApply;

let planner: StudioVectorErasePlanner | null = null;

/** 도구를 켤 때 부른다. 실패하면 기억하지 않으므로 다음에 누를 때 다시 불러온다. */
export async function loadStudioVectorErase(): Promise<void> {
  planner ??= (await import("./vector-erase-to-intersection-apply")).planStudioVectorEraseToIntersectionApply;
}

/** 불러왔으면 계산 함수를, 아직이면 null을 준다. */
export function readyStudioVectorErase(): StudioVectorErasePlanner | null {
  return planner;
}
