import { Component, Suspense, type ErrorInfo, type ReactNode } from "react";

import { useStoreSelector } from "../state/createStore";
import type { LazyPanelId, PanelDockStore } from "./panelDockStore";
import { LAZY_PANEL_REGISTRY } from "./panelRegistry";

interface PanelErrorBoundaryProps {
  readonly panelId: LazyPanelId;
  readonly onReset: () => void;
  readonly children: ReactNode;
}

interface PanelErrorBoundaryState {
  readonly hasError: boolean;
}

class PanelErrorBoundary extends Component<PanelErrorBoundaryProps, PanelErrorBoundaryState> {
  override state: PanelErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PanelErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error UI provides explicit recovery without collapsing the active canvas editor.
  }

  override componentDidUpdate(prevProps: PanelErrorBoundaryProps): void {
    if (prevProps.panelId !== this.props.panelId && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        role="alert"
        className="rounded-lg border border-destructive/40 bg-background p-4 text-sm text-foreground"
      >
        <p className="font-medium [word-break:keep-all]">패널을 불러오지 못했어요. 다시 시도해 주세요.</p>
        <button
          type="button"
          className="mt-2 min-h-11 rounded-md border border-border px-3 py-1.5 text-xs font-medium"
          onClick={() => {
            this.setState({ hasError: false });
            this.props.onReset();
          }}
        >
          다시 열기
        </button>
      </div>
    );
  }
}

export interface PanelDockProps {
  readonly store: PanelDockStore;
  readonly resolvePanelProps?: (id: LazyPanelId) => Record<string, unknown>;
}

export function PanelDock({ store, resolvePanelProps }: PanelDockProps) {
  const activePanelId = useStoreSelector(store, (s) => s.activeLazyPanel);
  if (!activePanelId) return null;
  const descriptor = LAZY_PANEL_REGISTRY[activePanelId];
  const PanelComponent = descriptor.Component;
  const props = resolvePanelProps ? resolvePanelProps(activePanelId) : {};

  return (
    <PanelErrorBoundary panelId={activePanelId} onReset={() => store.openLazyPanel(null)}>
      <Suspense
        fallback={(
          <div className="p-3 text-xs text-muted-foreground" aria-busy="true">
            {descriptor.label} 불러오는 중…
          </div>
        )}
      >
        <PanelComponent {...props} />
      </Suspense>
    </PanelErrorBoundary>
  );
}
