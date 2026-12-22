import { RefreshCw } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface RefreshProps {
  readonly refreshing: boolean;
  readonly saving: boolean;
  readonly onRefresh: () => Promise<void>;
}

/** 저장이 실패하면 화면 위에, 평소에는 "제작 도구" 안에 놓인다. */
export function ProductionRefreshButton({ refreshing, saving, onRefresh, className }: RefreshProps & { readonly className?: string }) {
  const bt = useBilingual("ProductionSessionStatus");
  return <button type="button" disabled={refreshing || saving} onClick={() => void onRefresh()}
    className={cn("inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-card px-3 font-semibold focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50", className)}>
    <RefreshCw size={15} aria-hidden="true" />
    {refreshing ? bt("최신 상태 확인 중…", "Refreshing…") : bt("최신 상태 확인", "Refresh project")}
  </button>;
}

export function ProductionSessionStatus({ revision, ...refresh }: RefreshProps & { readonly revision: number }) {
  const bt = useBilingual("ProductionSessionStatus");
  return <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel p-3 text-xs text-fg-2">
    <p>{bt("저장된 버전", "Saved revision")} r{revision} · {bt("다른 탭에서 바뀌거나 다시 접속하면 최신 상태를 확인해요.", "Refreshes on tab updates and reconnect.")}</p>
    <ProductionRefreshButton {...refresh} />
  </div>;
}
