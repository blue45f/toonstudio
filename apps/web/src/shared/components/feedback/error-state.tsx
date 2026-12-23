import { RefreshCw } from "lucide-react";
import { useState } from "react";

import { LAYOUT_UI_TYPE } from "@/shared/components/layout/layout-tokens";
import { useRoutePlate } from "@/shared/components/manuscript/core/route-plate";
import { BrokenPanelGlyph } from "@/shared/components/manuscript/states/BrokenPanelGlyph";
import { SpotGlyph } from "@/shared/components/manuscript/states/SpotGlyph";
import { buttonClass } from "@/shared/components/ui/button-utils";
import type { ErrorCopy } from "@/shared/language/error-pattern";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

// 데이터 로드 실패 시 페이지들이 공통으로 쓰는 에러 안내 + 재시도 블록.
// role="alert"로 등장 시점에 스크린리더에 실패를 즉시 공지한다.
// 빨간 면 대신 뽑힌 전선에 감긴 갈매기가 "끊겼다"를 그림으로 말한다. 받은 문구는 고치지 않고 그대로 보인다.
// 새 표면은 원인+다음 행동이 강제되는 GuidedErrorState를 쓴다 (shared/language/error-pattern).
export function ErrorState({
  title,
  message,
  cause,
  nextStep,
  dataSafetyNote,
  onRetry,
  className,
}: {
  title: string;
  message?: string | null;
  /** 무엇이 왜 안 됐는지. message보다 우선한다. */
  cause?: string;
  /** 사용자가 지금 바로 할 수 있는 다음 행동 */
  nextStep?: string;
  /** 입력·작업 데이터가 어떻게 됐는지 */
  dataSafetyNote?: string;
  onRetry?: () => void;
  className?: string;
}) {
  const t = useT();
  const plate = useRoutePlate();
  const [artFailed, setArtFailed] = useState(false);

  return (
    <div
      data-slot="error-state"
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-1 rounded-2xl border border-line bg-panel p-4 text-left sm:p-5 [&>:not([data-art])]:col-start-2",
        className
      )}
      role="alert"
    >
      {/* 연결이 끊겨 그림도 못 받으면 코드로 그린 끊긴 컷이 자리를 지킨다. */}
      <span data-art="" className="row-span-5 block w-20 overflow-hidden rounded-xl sm:w-28">
        {artFailed ? (
          <BrokenPanelGlyph size={64} plate={plate} className="mx-auto w-14" />
        ) : (
          <img
            src="/brand/ink-tide/states/offline.webp"
            alt=""
            width={560}
            height={560}
            decoding="async"
            className="aspect-square h-auto w-full object-cover"
            onError={() => setArtFailed(true)}
          />
        )}
      </span>
      <p className={cn("text-base", LAYOUT_UI_TYPE.title)}>{title}</p>
      <p className={LAYOUT_UI_TYPE.body}>{cause ?? message ?? t("common.retry.all")}</p>
      {dataSafetyNote ? (
        <p className={cn("flex items-start gap-1.5", LAYOUT_UI_TYPE.body)}>
          <span aria-hidden="true" className="mt-0.5 inline-flex text-fg-3">
            <SpotGlyph id="feature-auth" size={20} />
          </span>
          {dataSafetyNote}
        </p>
      ) : null}
      {nextStep ? <p className="mt-1 text-sm font-medium text-fg [word-break:keep-all]">{nextStep}</p> : null}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className={buttonClass({ size: "sm", variant: "outline", className: "mt-3 min-h-11 gap-1.5 justify-self-start" })}
        >
          <RefreshCw size={14} aria-hidden="true" />
          {t("common.retry.short")}
        </button>
      )}
    </div>
  );
}

/**
 * 에러 문형(원인+다음 행동+데이터 안전)이 타입으로 강제되는 변형.
 * 새 에러 표면은 이쪽을 쓴다 — copy를 ErrorCopy로 넘겨야 컴파일된다.
 */
export function GuidedErrorState({
  title,
  copy,
  onRetry,
  className,
}: {
  title: string;
  copy: ErrorCopy;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <ErrorState
      title={title}
      cause={copy.cause}
      nextStep={copy.action}
      dataSafetyNote={copy.dataSafety}
      onRetry={onRetry}
      className={className}
    />
  );
}
