/**
 * 출력 크기 문제(`characterOutputSizeIssue`)를 화면 문구로 바꾼다. 출력 크기 설정의 상태 줄과 출력 도크의
 * 내보내기 거절 문구가 같은 문구를 쓴다. 숫자는 한도 상수만 넣으므로 번역 키 수가 늘지 않는다.
 */
import { useCallback } from "react";

import type { CharacterOutputSizeIssue } from "./character-output-size";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function useCharacterOutputSizeIssueText(): (issue: CharacterOutputSizeIssue) => string {
  const bt = useBilingual("CharacterOutputSizeIssue");
  return useCallback((issue: CharacterOutputSizeIssue) => {
    switch (issue.code) {
      case "not-whole-pixels":
        return bt("가로와 세로는 1px 이상의 정수로 적어 주세요.", "Enter whole numbers of at least 1px for width and height.");
      case "png-edge":
        return bt(
          `PNG는 한 변이 ${issue.limit}px 이하여야 해요. 크기를 줄여 주세요.`,
          `PNG sides must be ${issue.limit}px or less. Make the size smaller.`,
        );
      case "png-pixels":
        return bt(
          `PNG는 전체 ${issue.limit.toLocaleString("en-US")}픽셀 이하여야 해요. 크기를 줄여 주세요.`,
          `PNG can have at most ${issue.limit.toLocaleString("en-US")} pixels in total. Make the size smaller.`,
        );
      case "psd-edge":
        return bt(
          `PSD는 긴 변이 ${issue.limit}px 이하여야 해서 이 크기로는 내보내지 않아요. 크기를 줄이거나 PNG로 저장해 주세요.`,
          `PSD is limited to ${issue.limit}px on the long edge, so this size is not exported as PSD. Make it smaller or save a PNG.`,
        );
      case "psd-min-width":
        return bt(
          `PSD는 가로가 ${issue.limit}px 이상이어야 해요. 가로를 늘려 주세요.`,
          `PSD width must be at least ${issue.limit}px. Make it wider.`,
        );
    }
  }, [bt]);
}
