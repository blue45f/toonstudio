import { restStatusText } from "../../shared/rest-status-i18n-core";
import { AlertTriangle, Download, Monitor, RefreshCw, WifiOff } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

import { allowStudioProgrammaticReload } from "../../shared/lib/programmatic-reload";
import { announceStudioRenderFailure } from "../../shared/lib/render-failure-event";
import { classifyRuntimeError, type ErrorAnalysis } from "../../platform/browser/runtime-error-classification";

import { BrowserCompatModal } from "./browser-compat/browser-compat-modal";
import {
  hasAttemptedChunkReload,
  isOfflineChunkReloadBlocked,
  markChunkReloadAttempted,
} from "./chunk-reload-guard";

interface Props {
  children: ReactNode;
  // 값이 바뀌면(예: 경로 변경) 에러 상태를 초기화해 다음 화면이 정상 렌더되도록 한다.
  resetKey?: unknown;
}

interface State {
  error: Error | null;
  analysis: ErrorAnalysis | null;
  showModal: boolean;
  autoReloading: boolean;
}

// 라우트 렌더 중 예외를 잡아 레이아웃(헤더·푸터)을 유지한 채 폴백을 보여준다.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, analysis: null, showModal: false, autoReloading: false };

  static getDerivedStateFromError(error: Error): State {
    const analysis = classifyRuntimeError(error);
    return {
      error,
      analysis,
      showModal: analysis.type === "compatibility",
      autoReloading: false,
    };
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null, analysis: null, showModal: false, autoReloading: false });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (this.state.analysis?.type === "compatibility") {
      void import("../../platform/browser/browser-check")
        .then(({ classifyError }) => {
          if (this.state.error === error) {
            this.setState({ analysis: classifyError(error), showModal: true });
          }
        })
        .catch(() => {});
    }
    // DEV 에서만 console.error 를 하던 탓에, 프로덕션 빌드에서 컴포넌트가 무너져도 아무 흔적이
    // 남지 않았다. 브라우저 게이트는 전부 프로덕션 프리뷰를 상대하므로 "에러 0"을 보고했고,
    // 사용자는 같은 순간 빈 화면을 보고 있었다. 알림은 환경과 무관하게 보낸다.
    announceStudioRenderFailure({
      surface: "app",
      error,
      componentStack: info.componentStack ?? null,
    });
    if (import.meta.env.DEV) {
      console.error("화면 렌더 중 오류:", error, info.componentStack);
    }

    if (
      this.state.analysis?.type === "chunk_load"
      && !isOfflineChunkReloadBlocked()
      && !hasAttemptedChunkReload()
      && markChunkReloadAttempted()
    ) {
      this.setState({ autoReloading: true });
      allowStudioProgrammaticReload();
      window.location.reload();
    }
  }

  reloadPage = () => {
    // 사용자가 직접 누르는 재시도는 항상 캐시 문제를 실제로 해결하는 전체 새로고침이어야 한다
    // (setState로 컴포넌트만 리셋하면 오래된 index.html을 계속 붙들고 있어 같은 실패가 반복된다).
    allowStudioProgrammaticReload();
    window.location.reload();
  };

  render() {
    const { error, analysis, showModal } = this.state;

    if (error && analysis) {
      // A. 브라우저 호환성 문제인 경우
      if (analysis.type === "compatibility") {
        return (
          <>
            <div className="mx-auto w-full max-w-[1320px] px-4 py-16 sm:px-6">
              <div
                className="mx-auto max-w-xl rounded-3xl border border-warn/35 bg-warn/10 p-8 text-center shadow-2xl backdrop-blur-md [-webkit-backdrop-filter:blur(12px)] sm:p-10"
                role="alert"
              >
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-warn/40 bg-warn/15 text-warn">
                  <Monitor size={28} />
                </div>
                <h3 className="text-xl font-bold text-fg sm:text-2xl">{analysis.title}</h3>
                <p className="mt-2 text-sm text-fg-2 leading-relaxed">{analysis.message}</p>

                {analysis.details && (
                  <details className="mt-3 rounded-xl border border-line bg-canvas/80 p-3 text-left text-xs text-fg-2">
                    <summary className="cursor-pointer font-semibold text-fg select-none">기술 세부 정보</summary>
                    <p className="mt-2 font-mono break-all">{analysis.details}</p>
                  </details>
                )}

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => this.setState({ showModal: true })}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-warn bg-warn px-4 py-2.5 text-xs font-semibold text-[var(--color-canvas)] shadow-lg transition-colors hover:brightness-110"
                  >
                    <Download size={16} />
                    브라우저 업데이트 안내 보기
                  </button>
                  <button
                    type="button"
                    onClick={this.reloadPage}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line-strong bg-panel px-4 py-2.5 text-xs font-medium text-fg hover:bg-raised transition-colors"
                  >
                    <RefreshCw size={14} />
                    새로고침
                  </button>
                </div>
              </div>
            </div>

            <BrowserCompatModal
              isOpen={showModal}
              onClose={() => this.setState({ showModal: false })}
              reason={analysis.details}
              missingFeatures={analysis.missingFeatures}
            />
          </>
        );
      }

      // B. 네트워크 오류인 경우
      if (analysis.type === "network") {
        return (
          <div className="mx-auto w-full max-w-[1320px] px-4 py-16 sm:px-6">
            <div
              className="mx-auto max-w-md rounded-2xl border border-cool/30 bg-cool/10 p-10 text-center"
              role="alert"
            >
              <WifiOff size={28} className="mx-auto mb-3 text-cool" />
              <h3 className="text-lg font-bold text-fg">{analysis.title}</h3>
              <p className="mt-2 text-sm text-fg-2">{analysis.message}</p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={this.reloadPage}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-on-accent hover:bg-accent-2 transition-colors"
                >
                  <RefreshCw size={14} />
                  연결 재시도
                </button>
                <a
                  href="/"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line-strong bg-panel px-4 py-2.5 text-xs font-medium text-fg hover:bg-raised transition-colors"
                >
                  홈으로
                </a>
              </div>
            </div>
          </div>
        );
      }

      // C. 동적 청크 로딩 오류 — 자동 새로고침을 이미 시도했거나, 저장소에 재시도 이력을
      // 남길 수 없어 자동 복구가 중단됐다. 사용자가 직접 판단하게 한다. "다시 시도"는 전체
      // 새로고침이어야 한다(setState로 컴포넌트만 리셋하면 여전히 같은 오래된 index.html을
      // 붙들고 있어 같은 청크 요청이 또 실패한다).
      if (analysis.type === "chunk_load") {
        if (this.state.autoReloading) {
          return (
            <div className="mx-auto w-full max-w-[1320px] px-4 py-16 sm:px-6">
              <div className="mx-auto max-w-md rounded-2xl border border-line bg-panel/70 p-12 text-center" role="status">
                <RefreshCw size={24} className="mx-auto mb-3 animate-spin text-accent" />
                <p className="text-sm font-medium text-fg">최신 버전으로 새로고침하는 중이에요…</p>
              </div>
            </div>
          );
        }

        return (
          <div className="mx-auto w-full max-w-[1320px] px-4 py-16 sm:px-6">
            <div
              className="mx-auto max-w-md rounded-2xl border border-bad/40 bg-[oklch(0.66_0.2_25/0.12)] p-12 text-center"
              role="alert"
            >
              <AlertTriangle size={24} className="mx-auto mb-3 text-bad" />
              <p className="text-sm font-medium text-fg">{analysis.message}</p>
              <p className="mt-1 text-sm text-fg-2">{restStatusText("rest.status.errors.autoRecoverFailed", "자동으로 복구하지 못했어요. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.")}</p>
              <div className="mt-5 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={this.reloadPage}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-[0.7rem] border border-line-strong/90 px-3 py-2.5 text-[0.8125rem] font-medium text-fg transition-[background,color,border-color,transform,box-shadow,filter] duration-150 ease-out-expo hover:border-accent/70 hover:bg-accent-soft/80 hover:text-accent active:scale-[0.985] active:bg-accent active:text-on-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
                >
                  <RefreshCw size={14} />
                  새로고침
                </button>
                <a
                  href="/"
                  className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[0.7rem] bg-accent px-3 py-2.5 text-[0.8125rem] font-medium text-on-accent shadow-[0_1px_0_0_oklch(1_0_0/0.12)_inset] transition-[background,color,border-color,transform,box-shadow,filter] duration-150 ease-out-expo hover:bg-accent-2 hover:shadow-[0_1px_0_0_oklch(1_0_0/0.12)_inset,0_8px_24px_-8px_oklch(0.72_0.185_42/0.55)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
                >
                  홈으로
                </a>
              </div>
            </div>
          </div>
        );
      }

      // D. 일반 애플리케이션 오류
      return (
        <div className="mx-auto w-full max-w-[1320px] px-4 py-16 sm:px-6">
          <div
            className="mx-auto max-w-md rounded-2xl border border-bad/40 bg-[oklch(0.66_0.2_25/0.12)] p-12 text-center"
            role="alert"
          >
            <AlertTriangle size={24} className="mx-auto mb-3 text-bad" />
            <p className="text-sm font-medium text-fg">{analysis.message}</p>
            <p className="mt-1 text-sm text-fg-2">{restStatusText("rest.status.errors.retryOrHome", "다시 시도하거나 홈으로 이동해 주세요.")}</p>
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ error: null, analysis: null })}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-[0.7rem] border border-line-strong/90 px-3 py-2.5 text-[0.8125rem] font-medium text-fg transition-[background,color,border-color,transform,box-shadow,filter] duration-150 ease-out-expo hover:border-accent/70 hover:bg-accent-soft/80 hover:text-accent active:scale-[0.985] active:bg-accent active:text-on-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
              >
                <RefreshCw size={14} />
                {restStatusText("rest.status.common.retry", "다시 시도")}
              </button>
              <a
                href="/"
                className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[0.7rem] bg-accent px-3 py-2.5 text-[0.8125rem] font-medium text-on-accent shadow-[0_1px_0_0_oklch(1_0_0/0.12)_inset] transition-[background,color,border-color,transform,box-shadow,filter] duration-150 ease-out-expo hover:bg-accent-2 hover:shadow-[0_1px_0_0_oklch(1_0_0/0.12)_inset,0_8px_24px_-8px_oklch(0.72_0.185_42/0.55)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
              >
                홈으로
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
