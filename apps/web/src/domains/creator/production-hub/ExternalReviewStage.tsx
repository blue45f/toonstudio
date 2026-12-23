import { ChevronLeft, ChevronRight, FileCheck2 } from "lucide-react";
import { useState, type KeyboardEvent, type MouseEvent } from "react";

import { EmptyTeach } from "@/shared/components/library-view-empty";
import type { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, type useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { EvidenceImage } from "./ExternalReviewEvidenceImage";
import type { ReviewFrame, ParsedResponsePin, ReviewDraftPin } from "./external-review-frames";

import "./guest-page.css";

/** 제출본 한 장을 크게 보여 주는 무대. 핀은 이 그림 위에 찍는다. */
export function ExternalReviewStage({
  frames, frame, position, watermark, placingPin, selectedPin, parsedPins, t, bt, statusLabel, onMove, onPlacePin, onMovePinWithKeyboard,
}: {
  readonly frames: readonly ReviewFrame[];
  readonly frame: ReviewFrame | null;
  readonly position: number;
  readonly watermark: string | null;
  readonly placingPin: boolean;
  readonly selectedPin: ReviewDraftPin | null;
  readonly parsedPins: readonly ParsedResponsePin[];
  readonly t: ReturnType<typeof useT>;
  readonly bt: ReturnType<typeof useBilingual>;
  readonly statusLabel: string;
  readonly onMove: (next: number) => void;
  readonly onPlacePin: (submissionId: string, imageIndex: number, event: MouseEvent<HTMLButtonElement>) => void;
  readonly onMovePinWithKeyboard: (submissionId: string, imageIndex: number, event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  // 핀 자리를 고르기 시작할 때 한 번만 초점을 옮긴다. 긴 원고에서 화면이 튀지 않게 한다.
  const [focusSurface] = useState(() => (node: HTMLButtonElement | null) => { node?.focus({ preventScroll: true }); });
  if (!frame) return <EmptyTeach icon={FileCheck2} title={t("extreview.empty.title")} desc={t("extreview.empty.desc")} />;

  const { submission, imageIndex, reference } = frame;
  const pinHere = selectedPin?.submissionId === submission.id && selectedPin.imageIndex === imageIndex ? selectedPin : null;
  return (
    <section aria-label={t("extreview.submissions.label")}>
      <div className="guest-stage__caption">
        <h2 className="min-w-0 truncate text-base font-bold">{submission.deliverable?.type ?? t("extreview.submission.noDeliverable")}</h2>
        <span className="shrink-0 text-sm text-fg-2">{statusLabel}</span>
        {frames.length > 1 ? (
          <div className="guest-stage__turn">
            <button type="button" className="guest-stage__arrow" disabled={position === 0} onClick={() => onMove(position - 1)} aria-label={bt("앞 장", "Previous")}>
              <ChevronLeft aria-hidden="true" />
            </button>
            <span className="tabular-nums" aria-live="polite">{position + 1}/{frames.length}</span>
            <button type="button" className="guest-stage__arrow" disabled={position === frames.length - 1} onClick={() => onMove(position + 1)} aria-label={bt("다음 장", "Next")}>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
      <div className="guest-stage__sheet">
        {reference ? (
          <a href={reference} target="_blank" rel="noopener noreferrer" className="block" aria-label={t("extreview.evidence.openOriginal", { n: imageIndex + 1 })}>
            <EvidenceImage key={reference} reference={reference} index={imageIndex} />
          </a>
        ) : (
          <div className="guest-stage__blank"><FileCheck2 aria-hidden="true" /></div>
        )}
        {reference && placingPin ? (
          <button
            type="button"
            ref={focusSurface}
            data-extreview-pin-surface={`${submission.id}:${imageIndex}`}
            aria-label={formatI18nTemplate(
              bt("이미지 {v0} 핀 위치 선택. 방향키로 옮기고 Enter로 확정해요", "Place feedback pin on image {v0}. Move with arrow keys, confirm with Enter"),
              { v0: String(imageIndex + 1) },
            )}
            onClick={(event) => onPlacePin(submission.id, imageIndex, event)}
            onKeyDown={(event) => onMovePinWithKeyboard(submission.id, imageIndex, event)}
            className="guest-stage__surface"
          />
        ) : null}
        {reference ? parsedPins.filter((pin) => pin.imageIndex === imageIndex).map((pin) => (
          <span key={pin.responseId} className="guest-stage__pin" style={{ left: `${pin.xPercent}%`, top: `${pin.yPercent}%` }} title={`${pin.author} · ${pin.xPercent}% ${pin.yPercent}%`}>
            {pin.number}
          </span>
        )) : null}
        {reference && pinHere ? (
          <span data-extreview-draft-pin-marker="true" aria-hidden="true" className="guest-stage__pin" data-draft="true" style={{ left: `${pinHere.xPercent}%`, top: `${pinHere.yPercent}%` }}>+</span>
        ) : null}
        {watermark ? (
          <div data-testid="extreview-dynamic-watermark" className="guest-stage__watermark" aria-hidden="true">
            <strong>REVIEW</strong>
            <span>{watermark}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}
