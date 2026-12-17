import { Check, Copy, Monitor, PenTool, RefreshCw, WifiOff } from "lucide-react";
import { useId, useState } from "react";

import type { ErrorAnalysis } from "@/platform/browser/runtime-error-classification";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { restStatusText } from "@/shared/rest-status-i18n-core";

interface RuntimeRecoveryPanelProps {
  readonly analysis: ErrorAnalysis;
  readonly reloading: boolean;
  readonly studio: boolean;
  readonly onRetry: () => void;
  readonly onBrowserHelp: () => void;
}

const ACTION_CLASS = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]";

function buildErrorSummary(analysis: ErrorAnalysis, studio: boolean): string {
  const pathname = typeof window === "undefined" ? "" : window.location.pathname ?? "";
  const lines = [
    `surface: ${studio ? "studio" : "web"}`,
    `type: ${analysis.type}`,
    `path: ${pathname || "/"}`,
    `online: ${typeof navigator === "undefined" ? "unknown" : String(navigator.onLine)}`,
  ];
  if (analysis.details) {
    lines.push(`detail: ${analysis.details.slice(0, 240)}`);
  }
  return lines.join("\n");
}

/** 오류가 나도 현재 작업의 맥락과 다음 행동을 같은 위치에서 안내한다. */
export function RuntimeRecoveryPanel({ analysis, reloading, studio, onRetry, onBrowserHelp }: RuntimeRecoveryPanelProps) {
  const bt = useBilingual("RuntimeRecoveryPanel");
  const titleId = useId();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const compatibility = analysis.type === "compatibility";
  const network = analysis.type === "network";
  const chunk = analysis.type === "chunk_load";
  const Icon = network ? WifiOff : compatibility ? Monitor : RefreshCw;
  const title = reloading
    ? bt("최신 버전으로 새로고침하는 중이에요…", "Refreshing to the latest version…")
    : compatibility
      ? bt("브라우저 기능을 확인해 주세요", "Check your browser support")
      : network
        ? bt("연결을 확인해 주세요", "Check your connection")
        : chunk
          ? bt("작업 화면을 불러오지 못했어요", "We couldn't load this workspace")
          : bt("화면을 다시 열어 주세요", "Let's reopen this screen");
  const description = reloading
    ? bt("작업 화면에 필요한 파일을 다시 불러오고 있어요.", "Reloading the files needed for your workspace.")
    : compatibility
      ? bt("현재 브라우저에서 필요한 그래픽 또는 웹 기능을 사용할 수 없어요. 브라우저를 업데이트하거나 다른 브라우저에서 열어 주세요.", "This browser cannot use the graphics or web features needed. Update your browser or open this page in another browser.")
      : network
        ? bt("인터넷 연결이 불안정하거나 서버와 통신할 수 없어요.", "The connection is unstable or the server cannot be reached.")
        : chunk
          ? bt("화면에 필요한 파일을 받지 못했어요. 연결을 확인한 뒤 새로고침해 주세요.", "Some files did not load. Check your connection, then refresh the page.")
          : bt("화면을 표시하는 중 예상치 못한 문제가 발생했어요.", "Something went wrong while displaying this screen.");

  const handleCopySummary = async () => {
    const ok = await copyText(buildErrorSummary(analysis, studio));
    setCopyState(ok ? "copied" : "failed");
  };

  return (
    <section className="mx-auto flex min-h-[min(65dvh,36rem)] w-full max-w-3xl items-center px-4 py-10 sm:px-6" aria-labelledby={titleId}>
      <div className="w-full min-w-0 rounded-2xl border border-line bg-panel p-6 sm:p-9" role={reloading ? "status" : "alert"} aria-busy={reloading || undefined}>
        <div className="mb-6 flex items-center gap-3 border-b border-line pb-5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <Icon size={21} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <p className="text-sm font-medium text-fg-2 [word-break:keep-all]">{studio ? bt("툰스튜디오 작업실", "ToonStudio workspace") : bt("툰스튜디오", "ToonStudio")}</p>
        </div>
        <h2 id={titleId} className="text-xl font-semibold leading-snug tracking-tight text-fg [overflow-wrap:anywhere] [word-break:keep-all] sm:text-2xl">{title}</h2>
        <p className="mt-3 max-w-prose text-sm leading-7 text-fg-2 [overflow-wrap:anywhere] [word-break:keep-all]">{description}</p>
        {reloading ? (
          <div className="skeleton mt-6 h-3 w-2/3 rounded motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <>
            {chunk ? <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">{analysis.requiresManualReload
              ? bt("현재 화면은 자동으로 새로고침하지 않았어요.", "This screen has not been refreshed automatically.")
              : restStatusText("rest.status.errors.autoRecoverFailed", "자동으로 복구하지 못했어요. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.")}</p> : null}
            {!studio && analysis.type === "general" ? (
              <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">
                {restStatusText("rest.status.errors.retryOrHome", "다시 시도하거나 홈으로 이동해 주세요.")}
              </p>
            ) : null}
            {studio ? <p className="mt-3 border-l-2 border-line-strong pl-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">{network || chunk || compatibility
              ? bt("새로고침 전에 저장하지 않은 변경 사항이 있는지 확인해 주세요. 저장된 원고는 내 작업에서 다시 열 수 있어요.", "Check for unsaved changes before refreshing. Saved manuscripts can be reopened from My work.")
              : bt("저장된 원고는 내 작업에서 다시 확인할 수 있어요.", "You can find saved manuscripts in My work.")}</p> : null}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {compatibility ? <button type="button" onClick={onBrowserHelp} className={`${ACTION_CLASS} bg-accent text-on-accent hover:bg-accent-2`}>
                {bt("브라우저 업데이트 안내 보기", "Browser update guide")}
              </button> : null}
              <button type="button" onClick={onRetry} className={`${ACTION_CLASS} ${compatibility ? "border border-line-strong bg-panel text-fg hover:bg-raised" : "bg-accent text-on-accent hover:bg-accent-2"}`}>
                {network ? bt("새로고침해 다시 연결", "Refresh to reconnect") : chunk || compatibility ? bt("새로고침", "Refresh") : restStatusText("rest.status.common.retry", "다시 시도")}
              </button>
              <a href={studio ? "/studio" : "/"} className={`${ACTION_CLASS} border border-line bg-panel text-fg hover:bg-raised`}>
                {studio ? bt("내 작업으로", "My work") : bt("홈으로", "Home")}
              </a>
              {network || chunk ? (
                <a href="/offline-draw/" className={`${ACTION_CLASS} border border-line bg-panel text-fg hover:bg-raised`}>
                  <PenTool size={16} strokeWidth={1.7} aria-hidden="true" />
                  {bt("오프라인 그림판 열기", "Open offline sketchpad")}
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className={`${ACTION_CLASS} border border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg`}
              >
                {copyState === "copied" ? (
                  <Check size={16} strokeWidth={1.8} className="text-good" aria-hidden="true" />
                ) : (
                  <Copy size={16} strokeWidth={1.7} aria-hidden="true" />
                )}
                {copyState === "copied"
                  ? bt("오류 요약 복사됨", "Error summary copied")
                  : copyState === "failed"
                    ? bt("복사 실패 · 다시 시도", "Copy failed · Try again")
                    : bt("오류 요약 복사", "Copy error summary")}
              </button>
            </div>
            {compatibility && analysis.details ? <details className="mt-6 border-t border-line pt-2 text-sm text-fg-2">
              <summary className="min-h-11 cursor-pointer rounded py-3 font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{bt("기술 세부 정보", "Technical details")}</summary>
              <p className="pb-3 font-mono text-xs leading-6 [overflow-wrap:anywhere]">{analysis.details}</p>
            </details> : null}
          </>
        )}
      </div>
    </section>
  );
}
