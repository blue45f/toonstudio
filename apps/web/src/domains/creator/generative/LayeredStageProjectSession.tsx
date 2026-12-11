import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useInRouterContext, useSearchParams } from "react-router-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { LayeredStageWorkbenchActivity } from "./StudioLayeredStageWorkbench";

type Props = {
  readonly documentId: string;
  readonly onActivityChange?: ((activity: LayeredStageWorkbenchActivity) => void) | undefined;
  readonly children: (active: string, pending: boolean, report: (activity: LayeredStageWorkbenchActivity) => void, comicHandoffId?: string) => ReactNode;
};

export function LayeredStageProjectSession(props: Props) {
  return useInRouterContext() ? <RoutedSession {...props} /> : <DocumentSession {...props} />;
}

function RoutedSession(props: Props) {
  const [params] = useSearchParams();
  const requested = params.get("document");
  const invalid = Boolean(requested && !/^easy-comic-cut-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(requested));
  return <DocumentSession {...props} documentId={requested || props.documentId}
    invalid={invalid} comicHandoffId={requested && !invalid ? params.get("comicHandoff") ?? undefined : undefined} />;
}

/** 같은 계정 안에서 주소가 바뀌어도 이전 원고의 저장·가져오기가 끝날 때까지 편집기를 보존한다. */
function DocumentSession({ documentId, onActivityChange, children, invalid, comicHandoffId }: Props & {
  readonly invalid?: boolean;
  readonly comicHandoffId?: string;
}) {
  const bt = useBilingual("StudioLayeredStageWorkbench");
  const [active, setActive] = useState(documentId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = useRef<LayeredStageWorkbenchActivity | null>(null);
  const report = useCallback((activity: LayeredStageWorkbenchActivity) => {
    latest.current = activity;
    setBusy(activity.saving || activity.processing);
    setFailed(Boolean(activity.storageError));
    onActivityChange?.(activity);
  }, [onActivityChange]);
  const pending = active !== documentId;
  useLayoutEffect(() => {
    // 자식이 같은 렌더에서 저장을 시작하면 상태 갱신보다 layout effect 보고가 먼저 도착한다.
    const activity = latest.current;
    if (pending && !busy && !failed && !activity?.saving && !activity?.processing && !activity?.storageError) {
      setActive(documentId);
    }
  }, [documentId, pending, busy, failed]);
  if (!pending && invalid) return <p role="alert">{bt("컷 전용 원고 주소가 올바르지 않아요.", "The panel document address is invalid.")}</p>;
  return <>
    {pending && <div role="status" className="mb-3 rounded-xl border border-line bg-card p-3 text-sm text-fg">
      {failed ? bt("이전 작품의 원고를 저장하지 못했어요. 아래 원고를 PSD로 보관하거나 저장을 다시 시도해 주세요.",
        "The previous project could not be saved. Export the artwork below as a PSD or retry saving.")
        : bt("이전 작품의 작업이 끝나면 새 원고를 열어요.", "The new artwork will open when the previous project finishes.")}
      {failed && !busy && <button type="button" className="mt-2 block min-h-11 rounded-xl border border-line px-3 font-semibold"
        onClick={() => {
          if (window.confirm(bt("이전 원고의 저장되지 않은 변경을 닫고 새 작품으로 이동할까요?",
            "Close the unsaved changes in the previous artwork and switch projects?"))) {
            latest.current = null;
            setFailed(false); setActive(documentId);
          }
        }}>{bt("저장하지 않고 작품 전환", "Switch without saving")}</button>}
    </div>}
    {children(active, pending, report, pending ? undefined : comicHandoffId)}
  </>;
}
