import { AlertTriangle, RotateCcw, X } from "lucide-react";
import type { ReactElement } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

export interface StudioMannequinViewportNoticesProps {
  readonly error: string | null;
  readonly webglContextLost: boolean;
  readonly sceneError: string | null;
  readonly onRetryWebgl: () => void;
  readonly onReturnTo2d: () => void;
}

/**
 * 뷰포트 상단 오류 안내 및 WebGL 컨텍스트 손실 복구 배너(포즈·체형 상태 비파괴).
 */
export function StudioMannequinViewportNotices({
  error,
  webglContextLost,
  sceneError,
  onRetryWebgl,
  onReturnTo2d,
}: StudioMannequinViewportNoticesProps): ReactElement | null {
  if (!error && (!webglContextLost || sceneError)) return null;
  return (
    <>
      {webglContextLost && !sceneError ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="studio-mannequin-webgl-recovery"
          className="pointer-events-auto absolute top-2 left-1/2 z-30 flex w-[min(92vw,28rem)] -translate-x-1/2 flex-col gap-2 rounded-2xl border border-warn/45 bg-panel/95 p-3 text-xs text-fg shadow-lg backdrop-blur-sm [word-break:keep-all]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="font-semibold text-fg">3D 화면 그래픽 연결이 잠시 끊어졌어요</p>
              <p className="text-[0.72rem] leading-relaxed text-fg-2">
                작업 중이던 관절 포즈와 체형 비율은 그대로 보관하고 있어요.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={onReturnTo2d}
              className={cn(buttonClass({ variant: "outline", size: "sm" }), "min-h-11 px-3 text-xs", STUDIO_FOCUS_RING)}
            >
              2D 원고로 복귀
            </button>
            <button
              type="button"
              onClick={onRetryWebgl}
              className={cn(buttonClass({ variant: "primary", size: "sm" }), "min-h-11 gap-1.5 px-3 text-xs", STUDIO_FOCUS_RING)}
            >
              <RotateCcw size={14} aria-hidden />
              <span>다시 연결 시도</span>
            </button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="pointer-events-auto absolute top-2 left-1/2 z-20 max-w-[min(92vw,32rem)] -translate-x-1/2 rounded-lg border border-warn/40 bg-panel/95 px-3 py-2 text-[0.72rem] leading-relaxed text-warn shadow-lg [word-break:keep-all]"
        >
          {error}
        </p>
      ) : null}
    </>
  );
}

export interface StudioMannequinModalCloseButtonProps {
  readonly disabled: boolean;
  readonly title?: string;
  readonly onClose: () => void;
}

export function StudioMannequinModalCloseButton({
  disabled,
  title,
  onClose,
}: StudioMannequinModalCloseButtonProps): ReactElement {
  return (
    <button
      type="button"
      onClick={onClose}
      disabled={disabled}
      title={title}
      className={buttonClass({ size: "icon", variant: "quiet", className: "min-h-11 min-w-11 pointer-coarse:size-11" })}
      aria-label="3D 데생 인형 닫기"
    >
      <X size={16} aria-hidden />
    </button>
  );
}
