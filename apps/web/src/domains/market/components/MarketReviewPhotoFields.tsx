import { ImagePlus, LoaderCircle, RotateCcw, X } from "lucide-react";
import { useRef } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { MarketReviewPhotoDraft } from "../hooks/use-market-review-photo-draft";
import { REVIEW_PHOTO_FILE_ACCEPT } from "../models/market-review-photo";
import { MarketReviewPhotoImage } from "./MarketReviewPhotos";

export function MarketReviewPhotoFields({ draft, disabled }: { readonly draft: MarketReviewPhotoDraft; readonly disabled: boolean }) {
  const bt = useBilingual("MarketReviewPhotoFields");
  const input = useRef<HTMLInputElement>(null);
  const working = draft.photos.some((photo) => photo.status === "uploading" || photo.status === "queued" || photo.status === "removing");
  const issue = draft.issue === "too-many" ? bt("사진은 최대 5장까지 첨부할 수 있어요.", "You can attach up to five photos.")
    : draft.issue === "unsupported" ? bt("PNG, JPEG 또는 WebP 사진을 선택해 주세요.", "Choose PNG, JPEG, or WebP photos.")
      : draft.issue === "empty" ? bt("빈 파일은 첨부할 수 없어요.", "Empty files cannot be attached.")
        : draft.issue === "too-large" ? bt("사진 한 장은 5MB 이하(최대 4096px·419만 화소)여야 해요.", "Each photo must be 5 MB or smaller (max 4096px and 4.19 MP).")
          : draft.issue === "decode-failed" ? bt("WebP 이미지를 변환하지 못했어요. PNG 또는 JPEG 파일로 다시 선택해 주세요.", "Could not convert the WebP image. Try a PNG or JPEG file instead.")
            : draft.issue === "cleanup-failed" ? bt("임시 사진 정리를 확인하지 못했어요. 다시 시도해 주세요.", "Temporary photo cleanup could not be confirmed. Try again.")
              : draft.issue ? bt("이 브라우저에서 사진을 준비하지 못했어요.", "The browser could not prepare your photos.") : null;
  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-3 [word-break:keep-all]" disabled={disabled}>
      <legend className="px-1 text-xs font-semibold text-fg">{bt("사진 첨부", "Attach photos")} ({draft.photos.length}/5)</legend>
      <p className="text-xs leading-5 text-fg-2">{bt("PNG·JPEG·WebP(업로드 시 PNG 변환), 한 장당 5MB 이하로 최대 5장. 사진은 리뷰를 등록한 뒤 공개돼요.", "Up to five PNG, JPEG, or WebP (converted to PNG on upload) photos, each 5 MB or less. Photos become public when you submit the review.")}</p>
      <input ref={input} type="file" accept={REVIEW_PHOTO_FILE_ACCEPT} multiple aria-label={bt("리뷰 사진 파일 선택", "Choose review photo files")} className="sr-only" disabled={disabled || working || draft.photos.length >= 5} onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        void draft.addFiles(files);
      }} />
      <button type="button" onClick={() => input.current?.click()} disabled={disabled || working || draft.photos.length >= 5} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-2 whitespace-normal [word-break:keep-all]" })}><ImagePlus className="size-4" aria-hidden="true" />{bt("사진 선택", "Choose photos")}</button>
      {issue ? <div role="alert" className="text-xs leading-5 text-fg-2">{issue}{draft.issue === "cleanup-failed" ? <button type="button" onClick={() => void draft.retryCleanup()} className="ml-2 inline-flex min-h-11 items-center font-semibold text-accent underline">{bt("정리 다시 시도", "Retry cleanup")}</button> : null}</div> : null}
      {draft.photos.length > 0 ? <ul className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
        {draft.photos.map((photo, index) => <li key={photo.key} className="min-w-0 rounded-lg border border-line bg-panel/40 p-2">
          <div className="aspect-[4/3] overflow-hidden rounded-md bg-card"><MarketReviewPhotoImage key={photo.previewUrl} src={photo.previewUrl} label={bt(`선택한 사진 ${index + 1}`, `Selected photo ${index + 1}`)} /></div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
            {photo.status === "uploading" || photo.status === "queued" || photo.status === "removing" ? <span role="status" className="inline-flex items-center gap-1 text-xs text-fg-2"><LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />{bt("처리 중…", "Processing…")}</span>
              : <span className="text-xs text-fg-2">{photo.status === "ready" ? bt("첨부 준비 완료", "Ready to attach") : bt("업로드 실패", "Upload failed")}</span>}
            <button type="button" onClick={() => void draft.remove(photo.key)} disabled={disabled || photo.status === "removing"} aria-label={bt(`사진 ${index + 1} 제외`, `Remove photo ${index + 1}`)} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line bg-card text-fg-2"><X className="size-4" aria-hidden="true" /></button>
          </div>
          {photo.status === "error" ? <div className="mt-1 text-xs leading-5 text-fg-2"><p role="alert">{photo.error || bt("사진을 업로드하지 못했어요.", "The photo could not be uploaded.")}</p><button type="button" disabled={disabled || working} onClick={() => void draft.retry(photo.key)} className="mt-1 inline-flex min-h-11 items-center gap-1 font-semibold text-accent"><RotateCcw className="size-3.5" aria-hidden="true" />{bt("다시 업로드", "Retry upload")}</button></div> : null}
        </li>)}
      </ul> : null}
      {working ? <p role="status" className="text-xs text-fg-2">{bt("사진 전송을 마친 뒤 리뷰를 등록할 수 있어요.", "Wait for your photos to finish uploading before submitting.")}</p> : null}
    </fieldset>
  );
}
