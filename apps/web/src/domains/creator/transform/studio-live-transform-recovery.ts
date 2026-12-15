import { studioSingleObjectDragLayerRecoveryPendingForElement } from "../workspace/single-object-drag-layer";

// 캔버스와 필요할 때 로드하는 변형 도구가 같은 복구 상태를 동기적으로 확인한다.
const STUDIO_KONVA_TRANSFORM_RECOVERY_INITIAL_DELAY_MS = 16;
const STUDIO_KONVA_TRANSFORM_RECOVERY_MAX_DELAY_MS = 1_000;
interface StudioKonvaTransformCleanupRecovery {
  readonly elementId: string;
  readonly recover: () => boolean;
}

const pendingStudioKonvaTransformRecoveries = new Set<StudioKonvaTransformCleanupRecovery>();
let studioKonvaTransformRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
let studioKonvaTransformRecoveryDelayMs = STUDIO_KONVA_TRANSFORM_RECOVERY_INITIAL_DELAY_MS;

function requestStudioKonvaTransformRecoveryPass(): void {
  if (studioKonvaTransformRecoveryTimer !== null || pendingStudioKonvaTransformRecoveries.size === 0) {
    return;
  }
  try {
    studioKonvaTransformRecoveryTimer = globalThis.setTimeout(() => {
      studioKonvaTransformRecoveryTimer = null;
      for (const recovery of [...pendingStudioKonvaTransformRecoveries]) {
        if (recovery.recover()) pendingStudioKonvaTransformRecoveries.delete(recovery);
      }
      if (pendingStudioKonvaTransformRecoveries.size === 0) {
        studioKonvaTransformRecoveryDelayMs = STUDIO_KONVA_TRANSFORM_RECOVERY_INITIAL_DELAY_MS;
        return;
      }
      studioKonvaTransformRecoveryDelayMs = Math.min(
        STUDIO_KONVA_TRANSFORM_RECOVERY_MAX_DELAY_MS,
        studioKonvaTransformRecoveryDelayMs * 2,
      );
      requestStudioKonvaTransformRecoveryPass();
    }, studioKonvaTransformRecoveryDelayMs);
    const timer: unknown = studioKonvaTransformRecoveryTimer;
    if (timer && typeof timer === "object" && "unref" in timer && typeof timer.unref === "function") {
      timer.unref();
    }
  } catch {
    studioKonvaTransformRecoveryTimer = null;
  }
}

/** 변형 준비 중 실패해 호출자에게 정리 책임을 넘길 수 없을 때 복구 작업을 보관한다. */
export function retainStudioKonvaTransformCleanupRecovery(
  elementId: string,
  cleanup: () => void,
): void {
  const recovery: StudioKonvaTransformCleanupRecovery = {
    elementId,
    recover: () => {
      try {
        cleanup();
        return true;
      } catch {
        return false;
      }
    },
  };
  pendingStudioKonvaTransformRecoveries.add(recovery);
  requestStudioKonvaTransformRecoveryPass();
}

/**
 * 준비에 실패하면 페이지 잠금은 먼저 풀린다. 레이어와 미리보기 정리가 모두 끝날 때까지
 * 드래그와 변형 손잡이 조작이 같은 요소를 다시 점유하지 않도록 막는다.
 */
export function studioKonvaDrawTransformRecoveryPendingForElement(
  elementId: string,
): boolean {
  return studioSingleObjectDragLayerRecoveryPendingForElement(elementId)
    || [...pendingStudioKonvaTransformRecoveries].some(
      (recovery) => recovery.elementId === elementId,
    );
}
