/**
 * 리퀴파이 패널 "변위 다듬기" 줄(원형 복원·변위 매끄럽게) 문구.
 *
 * 패널 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가
 * 등록되기 전이나 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_LIQUIFY_REFINE_I18N_KO = Object.freeze({
  "studio.liquifyRefine.heading": "변위 다듬기",
  "studio.liquifyRefine.reconstruct": "원형 복원",
  "studio.liquifyRefine.reconstructHint": "이 이미지에 쌓인 리퀴파이 변위 전체를 변형 강도만큼 원본 쪽으로 되돌립니다.",
  "studio.liquifyRefine.smooth": "변위 매끄럽게",
  "studio.liquifyRefine.smoothHint": "이 이미지에 쌓인 리퀴파이 변위 전체를 브러시 크기 규모로 고르게 펴 울퉁불퉁한 왜곡을 줄입니다.",
});

export const STUDIO_LIQUIFY_REFINE_I18N_EN = Object.freeze({
  "studio.liquifyRefine.heading": "Refine warp",
  "studio.liquifyRefine.reconstruct": "Reconstruct",
  "studio.liquifyRefine.reconstructHint": "Moves all liquify displacement on this image back toward the original by the strength amount.",
  "studio.liquifyRefine.smooth": "Smooth warp",
  "studio.liquifyRefine.smoothHint": "Evens out all liquify displacement on this image at the brush-size scale to soften lumpy distortion.",
});

registerI18nLocaleEntries("ko", STUDIO_LIQUIFY_REFINE_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_LIQUIFY_REFINE_I18N_EN);
