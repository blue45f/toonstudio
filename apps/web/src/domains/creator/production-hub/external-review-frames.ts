import type { ProductionExternalReviewView } from "./production-api";

export interface ReviewDraftPin {
  readonly submissionId: string;
  readonly imageIndex: number;
  readonly xPercent: number;
  readonly yPercent: number;
}

export interface ParsedResponsePin {
  readonly responseId: string;
  readonly number: number;
  readonly imageIndex: number;
  readonly xPercent: number;
  readonly yPercent: number;
  readonly cleanNote: string;
  readonly author: string;
}

/** 한 번에 크게 보여 줄 한 장. 그림이 없는 제출본도 한 장으로 센다. */
export interface ReviewFrame {
  readonly submission: ProductionExternalReviewView["submissions"][number];
  readonly submissionNumber: number;
  readonly imageIndex: number;
  readonly reference: string | null;
}

export function isWebUrl(value: string): boolean {
  return /^https?:\/\//iu.test(value);
}

export function isImageUrl(value: string): boolean {
  return isWebUrl(value) && /\.(png|jpe?g|gif|webp|avif|svg)(\?[^#]*)?(#.*)?$/iu.test(value);
}

export function reviewFrames(submissions: ProductionExternalReviewView["submissions"]): readonly ReviewFrame[] {
  return submissions.flatMap((submission, index): ReviewFrame[] => {
    const images = submission.evidenceRefs.filter(isImageUrl);
    const base = { submission, submissionNumber: index + 1 };
    return images.length > 0
      ? images.map((reference, imageIndex) => ({ ...base, imageIndex, reference }))
      : [{ ...base, imageIndex: 0, reference: null }];
  });
}
