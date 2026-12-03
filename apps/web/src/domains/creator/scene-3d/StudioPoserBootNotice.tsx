/**
 * `/studio/poser` 부팅 안내.
 *
 * 포저 패널은 무거운 3D 엔진을 직접 마운트해서, 준비되는 동안 뷰포트가 비어
 * 보인다. 패널이 이미 그리는 엔진 상태 배지(`data-engine-state`)를 관찰해
 * 준비 중일 때만 단계별 안내를 띄우고, 준비·오류가 되면 사라진다.
 *
 * 패널 파일(1,804줄)은 소스 크기 래칫 기준선을 넘겨 줄을 더할 수 없어서,
 * 패널에 prop을 추가하는 대신 배지의 DOM 계약을 읽는다. 배지가 아직
 * DOM에 없으면 준비 중으로 취급한다. 오류 상태는 패널 자체의 오류
 * 화면이 맡으므로 이 안내는 숨긴다.
 *
 * - 0초 "데생 인형을 불러오고 있어요" → 2.5초 "3D 장면을 준비하고 있어요"
 *   → 5초 "조금만 더 기다려 주세요".
 * - 10초가 넘으면 "오래 걸리고 있어요" 안내와 다시 준비하기·돌아가기 버튼을
 *   보여준다. 다시 준비하기는 패널을 다시 마운트해 엔진 초기화를 처음부터
 *   돌린다(페이지가 `key`로 제어한다).
 */
import { ArrowLeft, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactElement, type RefObject } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StudioPoserEngineState = "error" | "initializing" | "ready";

const ENGINE_STATUS_TESTID = "studio-poser-engine-status";

function readEngineState(container: HTMLElement | null): StudioPoserEngineState | null {
  const badge = container?.querySelector(`[data-testid="${ENGINE_STATUS_TESTID}"]`);
  const state = badge?.getAttribute("data-engine-state");
  if (state === "ready" || state === "error" || state === "initializing") return state;
  return null;
}

interface StudioPoserBootNoticeProps {
  /** 포저 패널을 감싼 래퍼. 배지를 이 안에서 찾는다. */
  readonly panelRef: RefObject<HTMLElement | null>;
  /** 엔진 초기화를 처음부터 다시 돌린다(페이지가 패널을 다시 마운트한다). */
  readonly onRetry: () => void;
  readonly onReturnToStudio: () => void;
}

export function StudioPoserBootNotice({
  panelRef,
  onRetry,
  onReturnToStudio,
}: StudioPoserBootNoticeProps): ReactElement | null {
  const bt = useBilingual("StudioPoserBootNotice");
  const [engineState, setEngineState] = useState<StudioPoserEngineState | null>(null);
  const [stage, setStage] = useState(0);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const container = panelRef.current;
    if (!container) return undefined;
    const sync = () => setEngineState(readEngineState(container));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(container, {
      attributes: true,
      attributeFilter: ["data-engine-state"],
      childList: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [panelRef]);

  useEffect(() => {
    const stageOneId = window.setTimeout(() => setStage(1), 2_500);
    const stageTwoId = window.setTimeout(() => setStage(2), 5_000);
    const slowId = window.setTimeout(() => setSlow(true), 10_000);
    return () => {
      window.clearTimeout(stageOneId);
      window.clearTimeout(stageTwoId);
      window.clearTimeout(slowId);
    };
  }, []);

  if (engineState === "ready" || engineState === "error") return null;

  const stageMessage = stage === 2
    ? bt("조금만 더 기다려 주세요 — 곧 열려요.", "Almost there — opening soon.")
    : stage === 1
      ? bt("3D 장면을 준비하고 있어요.", "Preparing the 3D scene.")
      : bt("데생 인형을 불러오고 있어요.", "Loading the mannequin.");

  return (
    <div
      data-testid="studio-poser-boot-notice"
      className="absolute inset-0 z-30 grid place-items-center bg-canvas/85 p-4"
    >
      <div className="w-full max-w-sm rounded-2xl border border-line bg-card/95 p-5 text-center shadow-lg">
        <span className="mx-auto grid size-10 place-items-center rounded-xl bg-accent-soft text-accent">
          <Loader2 size={20} className="animate-spin motion-reduce:animate-none" aria-hidden />
        </span>
        <p className="mt-3 text-sm font-bold text-fg [word-break:keep-all]">
          {bt("3D 포저 엔진 준비 중", "Preparing the 3D Poser engine")}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]" aria-live="polite">
          {stageMessage}
        </p>
        {slow ? (
          <>
            <p className="mt-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {bt(
                "오래 걸리고 있어요. 그래픽 초기화가 멈췄을 수 있어요.",
                "This is taking a while. Graphics setup may have stalled.",
              )}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                data-testid="studio-poser-boot-retry"
                onClick={onRetry}
                className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
              >
                <RefreshCw size={14} aria-hidden />
                {bt("다시 준비하기", "Try again")}
              </button>
              <button
                type="button"
                data-testid="studio-poser-boot-return-studio"
                onClick={onReturnToStudio}
                className={buttonClass({ size: "sm", variant: "solid", className: "min-h-11 gap-1.5" })}
              >
                <ArrowLeft size={14} aria-hidden />
                {bt("스튜디오로 돌아가기", "Back to Studio")}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
