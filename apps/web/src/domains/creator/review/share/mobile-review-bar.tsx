import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/**
 * 휴대폰 아래 줄. 바닥글을 가리지 않도록 본문 끝까지만 붙어 다닌다. 쪽을 넘기고, 의견이나 결정 자리로 바로 간다. 핀 찍기는 의견 칸 옆에 있다.
 */
export function StudioMobileReviewBar({
  canPrev,
  canNext,
  canComment,
  canDecide,
  onPrev,
  onNext,
  onGoComment,
  onGoDecision,
}: {
  readonly canPrev: boolean;
  readonly canNext: boolean;
  readonly canComment: boolean;
  readonly canDecide: boolean;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onGoComment: () => void;
  readonly onGoDecision: () => void;
}) {
  const bt = useBilingual("StudioMobileReviewBar");
  const button =
    "min-h-11 flex-1 rounded-lg border border-line bg-card px-2 text-xs font-bold text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40";
  return (
    <nav
      aria-label={bt("모바일 검토 도구", "Mobile review tools")}
      className="sticky z-40 mx-4 mt-6 rounded-2xl border border-line bg-panel p-2 lg:hidden"
      style={{ bottom: "calc(var(--site-bottom-tabs-height, env(safe-area-inset-bottom)) + 0.5rem)" }}
    >
      <div className="mx-auto flex max-w-7xl gap-1.5">
        <button type="button" className={button} disabled={!canPrev} onClick={onPrev}>{bt("이전", "Back")}</button>
        <button type="button" className={button} disabled={!canNext} onClick={onNext}>{bt("다음", "Next")}</button>
        {canComment ? (
          <button type="button" className={button} onClick={onGoComment}>{bt("의견 쓰기", "Comment")}</button>
        ) : null}
        {canDecide ? (
          <button
            type="button"
            className={`${button} border-accent bg-accent text-on-accent`}
            onClick={onGoDecision}
          >
            {bt("결정하기", "Decide")}
          </button>
        ) : null}
      </div>
    </nav>
  );
}
