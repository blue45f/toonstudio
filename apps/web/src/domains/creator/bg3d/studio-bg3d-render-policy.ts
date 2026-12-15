export type StudioBg3dFrameLoop = "always" | "demand";

export interface StudioBg3dRenderActivity {
  readonly modelAnimationPlaying: boolean;
  readonly physicsPlaying: boolean;
  /** An event-driven gesture, not an animation clock. Drei invalidates on every control change. */
  readonly transforming: boolean;
  readonly capturing: boolean;
  /** 단일 시점의 원고 삽입은 별도 렌더 타깃에 직접 그린다. */
  readonly insertingSingleView?: boolean;
  readonly batchRendering: boolean;
}

/**
 * Static composition, including a held gizmo, is event-driven. A change event requests the next
 * frame; repeatedly rendering an unchanged pose only backs up slow WebGPU queues. Time-varying
 * work still receives continuous frames, even when a transform gesture is active alongside it.
 */
export function resolveStudioBg3dFrameLoop(
  activity: StudioBg3dRenderActivity,
): StudioBg3dFrameLoop {
  // 저장·GPU 읽기·PNG 인코딩을 기다리는 동안 같은 뷰포트를 매 프레임 다시 그리지 않는다.
  const liveCapture = activity.capturing && !activity.insertingSingleView;
  return activity.modelAnimationPlaying || activity.physicsPlaying
    || liveCapture || activity.batchRendering ? "always" : "demand";
}
