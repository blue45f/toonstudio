import { Suspense, useMemo, useRef, useState } from "react";
import { useApp } from "@/shared/lib/store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import { sameStudioComicWorldDraftSource, type StudioComicWorldDraftSource } from "./studio-comic-world-draft";

const Review = lazyRetry(() => import("./StudioComicWorldDraftReview").then(module => ({ default: module.StudioComicWorldDraftReview })), "StudioComicWorldDraftReview");
type AuthScope = ReturnType<typeof captureStudioComicAuthScope>;

/** 실행 결과를 읽기만 하는 진입점. 장소 저장소는 사용자가 검토를 열 때 내려받는다. */
export function StudioComicWorldDraftButton({ source, disabled = false, authScope, label }: {
  readonly source: StudioComicWorldDraftSource;
  readonly disabled?: boolean;
  readonly authScope?: AuthScope;
  readonly label?: string;
}) {
  const bt = useBilingual("StudioComicWorldDraftButton");
  useApp(state => state.userId); useApp(state => state.authGeneration); useApp(state => state.sessionToken);
  const origin = useMemo(() => ({ id: source.id, auth: authScope ?? captureStudioComicAuthScope() }), [source.id, authScope]);
  const [review, setReview] = useState<{ readonly source: StudioComicWorldDraftSource; readonly auth: AuthScope; readonly serial: number } | null>(null);
  const serial = useRef(0);
  const [saved, setSaved] = useState(false);
  if (!studioComicAuthScopeIsCurrent(origin.auth)) return null;
  const visible = review && studioComicAuthScopeIsCurrent(review.auth) ? review : null;
  const stale = visible !== null && !sameStudioComicWorldDraftSource(visible.source, source);
  return <div className="min-w-0 space-y-3 [overflow-wrap:anywhere] [word-break:keep-all]">
    <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
      disabled={disabled || Boolean(visible && !stale)} onClick={() => {
        if (disabled || visible && !stale || !studioComicAuthScopeIsCurrent(origin.auth)) return;
        setReview({ source: { ...source }, auth: origin.auth, serial: ++serial.current }); setSaved(false);
      }}>{label ?? bt("장소 초안으로 검토", "Review as a place draft")}</button>
    {visible && <Suspense fallback={<p role="status" className="text-sm">{bt("장소 자료실을 여는 중…", "Opening the place library…")}</p>}>
      <Review key={visible.serial} source={visible.source} authScope={visible.auth}
        disabled={disabled || stale} isCurrent={() => !disabled && !stale && studioComicAuthScopeIsCurrent(visible.auth)}
        onClose={() => setReview(null)} onSaved={() => { setReview(null); setSaved(true); }} />
      {stale && <p role="alert" className="text-sm text-warn">{bt("검토 뒤 원문이나 그림이 바뀌었어요. 입력을 보존했으니 현재 결과에서 새 검토를 열어 주세요.", "The text or artwork changed after review. Your input is preserved; open a new review from the current result.")}</p>}
    </Suspense>}
    {saved && <p role="status" className="text-sm">{bt("장소 자료실에 사본을 저장했어요. 코믹의 대본 단계에서 이 작품에 사용할 장소로 선택해 주세요.", "A copy is saved in your place library. Select it for this comic in the script step.")}</p>}
  </div>;
}
