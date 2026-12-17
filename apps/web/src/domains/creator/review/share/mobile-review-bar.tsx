/**
 * 모바일 검토·승인 하단 바(M9). 휴대폰에서 컷 이동, 핀 댓글, 승인/수정요청
 * 위치로 바로 가게 한다. 모든 버튼은 44px 이상이다.
 */
export function StudioMobileReviewBar({
  canPrev,
  canNext,
  canComment,
  canDecide,
  pinArmed,
  onPrev,
  onNext,
  onTogglePin,
  onGoComment,
  onGoDecision,
}: {
  readonly canPrev: boolean;
  readonly canNext: boolean;
  readonly canComment: boolean;
  readonly canDecide: boolean;
  readonly pinArmed: boolean;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onTogglePin: () => void;
  readonly onGoComment: () => void;
  readonly onGoDecision: () => void;
}) {
  const button =
    "min-h-11 flex-1 rounded-lg border border-line bg-card px-2 text-xs font-bold text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40";
  return (
    <nav
      aria-label="모바일 검토 도구"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 px-3 pt-2 backdrop-blur lg:hidden"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex max-w-7xl gap-1.5">
        <button type="button" className={button} disabled={!canPrev} onClick={onPrev}>이전</button>
        <button type="button" className={button} disabled={!canNext} onClick={onNext}>다음</button>
        {canComment ? (
          <button
            type="button"
            className={`${button} ${pinArmed ? "border-accent bg-accent-soft text-accent" : ""}`}
            aria-pressed={pinArmed}
            onClick={onTogglePin}
          >
            {pinArmed ? "위치 찍기" : "핀 댓글"}
          </button>
        ) : null}
        {canComment ? (
          <button type="button" className={button} onClick={onGoComment}>댓글</button>
        ) : null}
        {canDecide ? (
          <button
            type="button"
            className={`${button} border-accent bg-accent text-on-accent`}
            onClick={onGoDecision}
          >
            결정하기
          </button>
        ) : null}
      </div>
    </nav>
  );
}
