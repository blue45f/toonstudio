import { Component, type ErrorInfo, type ReactNode } from "react";

import { allowStudioProgrammaticReload } from "../../shared/lib/programmatic-reload";
import { announceStudioRenderFailure } from "../../shared/lib/render-failure-event";
import { classifyRuntimeError, type ErrorAnalysis } from "../../platform/browser/runtime-error-classification";

import { BrowserCompatModal } from "./browser-compat/browser-compat-modal";
import { RuntimeRecoveryPanel } from "./RuntimeRecoveryPanel";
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
      && !this.state.analysis.requiresManualReload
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

  retryRender = () => {
    this.setState({ error: null, analysis: null, showModal: false, autoReloading: false });
  };

  render() {
    const { error, analysis, showModal, autoReloading } = this.state;
    if (!error || !analysis) return this.props.children;
    const pathname = typeof window === "undefined" ? "" : window.location.pathname ?? "";
    const studio = /^\/(?:studio|create)(?:\/|$)/u.test(pathname);
    return (
      <>
        <RuntimeRecoveryPanel
          analysis={analysis}
          reloading={autoReloading}
          studio={studio}
          onRetry={analysis.type === "general" ? this.retryRender : this.reloadPage}
          onBrowserHelp={() => this.setState({ showModal: true })}
        />
        {analysis.type === "compatibility" ? <BrowserCompatModal
          isOpen={showModal}
          onClose={() => this.setState({ showModal: false })}
          reason={analysis.details}
          missingFeatures={analysis.missingFeatures}
        /> : null}
      </>
    );
  }
}
