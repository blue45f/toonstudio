import { Component, type ReactNode } from "react";
import { creatorSub2StatusText } from "../status-i18n/studio-creator-sub2-status-i18n-r3c13b";

/** An optional readiness panel must never unmount the drawing document on failure. */
export class StudioOfflinePanelBoundary extends Component<
  { readonly children: ReactNode },
  { readonly failed: boolean; readonly dismissed: boolean }
> {
  state = { failed: false, dismissed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    if (this.state.dismissed) return null;
    return (
      <aside className="fixed bottom-[max(calc(var(--studio-canvas-bottom-inset,3.25rem)+0.75rem),calc(var(--studio-mobile-dock-measured-height,0px)+0.75rem))] right-[max(0.75rem,env(safe-area-inset-right))] z-40 max-w-[min(24rem,calc(100vw-max(1.5rem,env(safe-area-inset-left)+env(safe-area-inset-right))))] rounded-xl border border-line bg-panel p-3 text-xs text-fg shadow-lg"
        aria-label={creatorSub2StatusText("studio.creatorSub2.status.offline.boundary.ariaLabel", "오프라인 안내 로딩 실패")}>
        <p role="status">{creatorSub2StatusText("studio.creatorSub2.status.offline.boundary.loadFailed", "오프라인 준비 안내를 열지 못했어요. 편집기는 유지돼요. 원고 저장 상태는 저장센터에서 확인해 주세요.")}</p>
        <button type="button" className="mt-2 min-h-11 rounded-lg border border-line px-3"
          onClick={() => { this.setState({ dismissed: true }); }}>안내 닫기</button>
      </aside>
    );
  }
}
