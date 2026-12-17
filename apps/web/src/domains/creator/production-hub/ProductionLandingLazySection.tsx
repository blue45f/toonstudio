import { RefreshCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { announceStudioRenderFailure } from "@/shared/lib/render-failure-event";

interface LandingLazySectionErrorProps {
  readonly message: { readonly ko: string; readonly en: string };
  readonly className?: string;
  readonly onRetry: () => void;
}

function LandingLazySectionError({ message, className, onRetry }: LandingLazySectionErrorProps) {
  const bt = useBilingual("ProductionLandingPage");
  return (
    <div role="alert" className={`rounded-xl border border-line bg-panel p-3 ${className ?? "mt-3"}`}>
      <p className="text-xs leading-6 text-fg [word-break:keep-all]">
        {bt(message.ko, message.en)}
      </p>
      <button type="button" onClick={onRetry} className={buttonClass({ variant: "outline", size: "sm", className: "mt-2 min-h-11 gap-1.5" })}>
        <RefreshCw className="size-4" aria-hidden="true" /> {bt("다시 시도", "Try again")}
      </button>
    </div>
  );
}

export interface LandingLazySectionErrorBoundaryProps extends LandingLazySectionErrorProps {
  readonly surface: string;
  readonly children: ReactNode;
}

/**
 * 랜딩 지연 섹션 자리에서만 로드·렌더 오류를 잡는다. 경계가 청크 안에 있으면
 * 그 청크 로드 실패를 잡을 수 없어 랜딩에 둔다. 실패해도 랜딩의 다른 화면은
 * 그대로 쓴다. 재시도는 호출부가 새 지연 컴포넌트로 갈아 끼워야 실제로 다시
 * 시도된다(실패한 lazy는 같은 오류를 캐시한다).
 */
export class LandingLazySectionErrorBoundary extends Component<
  LandingLazySectionErrorBoundaryProps,
  { readonly failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    announceStudioRenderFailure({ surface: this.props.surface, error, componentStack: info.componentStack ?? null });
    if (import.meta.env.DEV) console.error("랜딩 지연 섹션 로드·렌더 오류:", error, info.componentStack);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <LandingLazySectionError
        message={this.props.message}
        className={this.props.className}
        onRetry={() => { this.setState({ failed: false }); this.props.onRetry(); }}
      />
    );
  }
}
