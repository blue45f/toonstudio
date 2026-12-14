import { Component, useEffect, useState, type ComponentProps, type ErrorInfo, type ReactNode } from "react";

import { useBilingual } from "../../shared/lib/i18n-bilingual-copy";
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

type RecoveryPanel = typeof import("./RuntimeRecoveryPanel").RuntimeRecoveryPanel;

// 오류 안내 자체를 받지 못해도 복구 동작은 남긴다. 정상 화면에서는 import를 시작하지 않는다.
function DeferredRecoveryPanel(props: ComponentProps<RecoveryPanel>) {
  const { analysis, reloading, studio, onRetry, onBrowserHelp } = props;
  const bt = useBilingual("RuntimeRecoveryPanel");
  const [Panel, setPanel] = useState<RecoveryPanel | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    void import("./RuntimeRecoveryPanel").then(
      ({ RuntimeRecoveryPanel }) => { if (active) setPanel(() => RuntimeRecoveryPanel); },
      () => { if (active) setLoading(false); },
    );
    return () => { active = false; };
  }, []);
  if (Panel) return <Panel {...props} />;
  const btn = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line-strong bg-panel px-4 py-3 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]";
  return (
    <section className="mx-auto w-full max-w-3xl px-4 py-10 [word-break:keep-all]" role={reloading ? "status" : "alert"} aria-busy={reloading || undefined}>
      <h2 className="text-xl font-semibold text-fg">{reloading ? bt("최신 버전으로 새로고침하는 중이에요…", "Refreshing to the latest version…") : bt("화면을 다시 열어 주세요", "Let's reopen this screen")}</h2>
      {!reloading ? <>
        <p className="mt-3 text-sm text-fg-2">{loading ? bt("복구 안내를 불러오고 있어요. 아래 동작은 지금 사용할 수 있어요.", "Loading recovery guidance. The actions below are available now.") : bt("복구 안내를 불러오지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.", "Recovery guidance could not load. Check your connection and try again.")}</p>
        {studio ? <p className="mt-3 text-sm text-fg-2">{bt("새로고침 전에 저장하지 않은 변경 사항이 있는지 확인해 주세요. 저장된 원고는 내 작업에서 다시 열 수 있어요.", "Check for unsaved changes before refreshing. Saved manuscripts can be reopened from My work.")}</p> : null}
        <div className="mt-6 flex flex-wrap gap-3">
          {analysis.type === "compatibility" ? <button type="button" className={btn} onClick={onBrowserHelp}>{bt("브라우저 업데이트 안내 보기", "Browser update guide")}</button> : null}
          <button type="button" className={btn} onClick={onRetry}>{analysis.type === "general" ? bt("다시 시도", "Try again") : analysis.type === "network" ? bt("연결 재시도", "Retry connection") : bt("새로고침", "Refresh")}</button>
          <a className={btn} href={studio ? "/studio" : "/"}>{studio ? bt("내 작업으로", "My work") : bt("홈으로", "Home")}</a>
        </div>
      </> : null}
    </section>
  );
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
        <DeferredRecoveryPanel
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
