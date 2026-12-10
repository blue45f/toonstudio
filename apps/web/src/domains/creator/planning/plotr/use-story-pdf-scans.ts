import { useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  assertManuscriptImportActive, type StoryPdfScanControls, type StoryPdfScanReview,
} from "./story-manuscript-import";

export type ScanStep =
  | { kind: "choice"; pages: readonly number[]; hasText: boolean; accept: (choice: "recognize" | "text-only") => void }
  | { kind: "review"; result: StoryPdfScanReview; accept: (text: string) => void };

export function useStoryPdfScans(setStatus: (text: string) => void) {
  const t = useBilingual("studio.storyImport");
  const [step, setStep] = useState<ScanStep | null>(null);

  function controls(signal: AbortSignal): StoryPdfScanControls {
    // 요청을 바꾸거나 화면을 떠나면 선택 대기도 같은 신호로 종료한다.
    function request<T>(status: string, create: (accept: (value: T) => void) => ScanStep): Promise<T> {
      assertManuscriptImportActive(signal);
      return new Promise((resolve, reject) => {
        let settled = false;
        const clear = () => {
          settled = true;
          signal.removeEventListener("abort", abort);
          setStep((shown) => shown === pending ? null : shown);
        };
        const abort = () => {
          clear();
          reject(new DOMException("Manuscript import canceled", "AbortError"));
        };
        const pending = create((value) => {
          if (settled || signal.aborted) return;
          clear();
          resolve(value);
        });
        signal.addEventListener("abort", abort, { once: true });
        setStep(pending);
        setStatus(status);
      });
    }
    return {
      choose: (pages, hasText) => request<"recognize" | "text-only">(
        t("텍스트가 없는 쪽을 찾았어요.", "Some pages have no text layer."),
        (accept) => ({ kind: "choice", pages, hasText, accept }),
      ),
      progress: (page, total) => {
        if (!signal.aborted) setStatus(
          t("기기에서 글자를 읽고 있어요.", "Recognizing text on this device.") + " " + page + " / " + total,
        );
      },
      review: (result) => request<string>(
        t("원본과 대조하고 틀린 부분을 고쳐 주세요.", "Check the result against the original and correct any mistakes."),
        (accept) => ({ kind: "review", result, accept }),
      ),
    };
  }
  return { step, controls };
}
