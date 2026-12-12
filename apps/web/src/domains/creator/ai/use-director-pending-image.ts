import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { ComicResult } from "../image-tools/comic-image-history";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";
import type { StudioDirectorDraftSync } from "./studio-director-draft-sync";

export interface ComicImageReview {
  item: ComicResult;
  issued: StudioAiComicDirectorSessionDocument;
}

export interface ComicImageRecovery {
  pending: ComicImageReview | null;
  preserve: (review: ComicImageReview | null) => void;
}

/** 계정·작품·원고별로 다시 생성되는 디렉터가 저장 전 이미지를 소유한다. */
export function useDirectorPendingImage(draft: StudioDirectorDraftSync) {
  const bt = useBilingual("StudioAiComicDirectorRoute");
  const [pending, setPending] = useState<ComicImageReview | null>(null);
  const live = useRef<ComicImageReview | null>(null);
  function preserve(review: ComicImageReview | null) {
    live.current = review;
    setPending(review);
  }
  useEffect(() => {
    const protectPendingDraft = (event: BeforeUnloadEvent) => {
      const state = draft.snapshot();
      if (!live.current && !state.saving && !state.storageFailed) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protectPendingDraft);
    return () => window.removeEventListener("beforeunload", protectPendingDraft);
  }, [draft]);
  // 다른 작업의 저장을 기다리는 동안에도 이미지가 도착할 수 있어 이동 직전에 확인한다.
  function mayLeave() {
    return !live.current || window.confirm(bt(
      "저장하지 못한 이미지가 사라집니다. 원고를 나갈까요?",
      "The unsaved image will be lost. Leave this draft?",
    ));
  }
  return { pending, preserve, mayLeave };
}
