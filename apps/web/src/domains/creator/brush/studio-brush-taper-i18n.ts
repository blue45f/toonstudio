/**
 * 브러시 "테이퍼 세부 조정"의 획 진행 감쇠 문구(Procreate Stroke path › Fall Off)와 테이퍼 길이 연동 문구(Taper › Link Tip Sizes),
 * 펜 뗀 뒤 꼬리 문구.
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_TAPER_I18N_KO = Object.freeze({
  "studio.brushTaper.strokeFalloff": "획 진행 감쇠 (Fall Off)",
  "studio.brushTaper.linkLengths": "시작·끝 길이 연동",
  "studio.brushTaper.linkLengthsHint": "켜면 한쪽 길이를 움직일 때 다른 쪽도 같은 길이가 돼요.",
  "studio.brushTaper.liftTail": "펜 뗀 뒤 꼬리",
  "studio.brushTaper.liftTailHint":
    "움직이면서 펜을 떼면 선이 조금 더 이어지며 사라져요. 빨리 뗄수록 길고, 멈췄다 떼면 생기지 않아요. 필압을 타지 않는 브러시는 굵기가 그대로예요.",
  "studio.brushTaper.liftTailOff": "꺼짐",
});

export const STUDIO_BRUSH_TAPER_I18N_EN = Object.freeze({
  "studio.brushTaper.strokeFalloff": "Stroke fall-off",
  "studio.brushTaper.linkLengths": "Link tip sizes",
  "studio.brushTaper.linkLengthsHint": "When on, moving either length sets both to the same value.",
  "studio.brushTaper.liftTail": "Lift tail",
  "studio.brushTaper.liftTailHint":
    "Lift the pen while it is still moving and the line runs on a little and fades. Faster lifts make longer tails; stopping first makes none. Brushes that ignore pressure keep their width.",
  "studio.brushTaper.liftTailOff": "Off",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_TAPER_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_TAPER_I18N_EN);
