import { AlertTriangle, ArrowLeft, RotateCcw, X } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function WebGlBlockedNotice({ onDismiss, onRetry, titleId, descriptionId }: {
  readonly onDismiss: () => void;
  readonly onRetry?: () => void;
  readonly titleId?: string;
  readonly descriptionId?: string;
}) {
  const bt = useBilingual("CharacterShaperLandingPage");
  return (
    <div role={onRetry ? undefined : "alert"} data-character-shaper-webgl="unsupported"
      className="mt-5 flex items-start gap-3 rounded-2xl border border-warn/45 bg-panel p-4 text-sm leading-relaxed text-fg-2">
      <AlertTriangle size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-warn" />
      <div className="min-w-0 flex-1 [word-break:keep-all]">
        <p id={titleId} className="font-semibold text-fg">{bt("이 브라우저에서는 3D 편집기를 열 수 없어요", "The 3D editor can't open in this browser")}</p>
        <p id={descriptionId} className="mt-1">
          {onRetry ? bt(
            "3D 화면에 필요한 그래픽 가속(WebGL 2)을 사용할 수 없어요. 브라우저의 하드웨어 가속을 켠 뒤 다시 시도하거나, 원고로 돌아가 작업을 이어가세요.",
            "The 3D view needs WebGL 2, which is unavailable. Enable hardware acceleration in your browser and retry, or return to your manuscript to continue.",
          ) : bt(
            "그래픽 가속(WebGL 2)을 사용할 수 없어요. 브라우저 설정에서 하드웨어 가속을 켜거나 최신 Chrome, Edge, Safari에서 다시 열어 주세요. 아래 사용 가이드와 FAQ는 계속 볼 수 있어요.",
            "Graphics acceleration (WebGL 2) isn't available. Turn on hardware acceleration in your browser settings or reopen in a recent Chrome, Edge, or Safari. The guide and FAQ below remain available.",
          )}
        </p>
        {onRetry ? <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={onRetry} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <RotateCcw size={16} aria-hidden="true" />{bt("다시 시도", "Try again")}
          </button>
          <button type="button" onClick={onDismiss} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-3 text-sm font-semibold text-on-accent hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <ArrowLeft size={16} aria-hidden="true" />{bt("원고로 돌아가기", "Back to the page")}
          </button>
        </div> : null}
      </div>
      {!onRetry ? <button type="button" onClick={onDismiss} aria-label={bt("안내 닫기", "Dismiss notice")}
        className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-3 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <X size={16} aria-hidden="true" />
      </button> : null}
    </div>
  );
}
