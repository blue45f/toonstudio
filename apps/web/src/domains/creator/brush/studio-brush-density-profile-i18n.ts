/**
 * 브러시 "테이퍼 세부 조정"의 거리 농도 곡선 문구.
 *
 * 컨트롤 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_DENSITY_PROFILE_I18N_KO = Object.freeze({
  "studio.brushDensityProfile.toggleLabel": "거리 농도 곡선",
  "studio.brushDensityProfile.toggleHint": "그은 거리에 따라 시작·중간·끝 농도를 부드럽게 이어요. 도장을 찍지 않는 매끈한 펜 같은 브러시에는 적용되지 않아요.",
  "studio.brushDensityProfile.startLabel": "시작 농도",
  "studio.brushDensityProfile.middleLabel": "중간 농도",
  "studio.brushDensityProfile.endLabel": "끝 농도",
  "studio.brushDensityProfile.middlePositionLabel": "중간 지점",
  "studio.brushDensityProfile.endDistanceLabel": "끝 지점 거리",
  "studio.brushDensityProfile.jitterLabel": "농도 무작위",
  "studio.brushDensityProfile.unitHint": "거리는 브러시 크기의 배수로 재요. 중간 지점은 끝 지점까지 거리의 비율이고, 끝 지점을 지나면 끝 농도를 유지해요.",
  "studio.brushDensityProfile.jitterHint": "농도 무작위는 도장마다 곡선보다 덜 흐려지는 쪽으로만 흔들려요. 같은 획은 다시 열어도 똑같이 재현돼요.",
  "studio.brushDensityProfile.falloffNote": "획 진행 감쇠도 켜져 있어서 두 효과가 곱해져요.",
});

export const STUDIO_BRUSH_DENSITY_PROFILE_I18N_EN = Object.freeze({
  "studio.brushDensityProfile.toggleLabel": "Distance density curve",
  "studio.brushDensityProfile.toggleHint": "Blends start, middle and end density smoothly along the drawn distance. Brushes that do not stamp, such as Smooth pen, are not affected.",
  "studio.brushDensityProfile.startLabel": "Start density",
  "studio.brushDensityProfile.middleLabel": "Middle density",
  "studio.brushDensityProfile.endLabel": "End density",
  "studio.brushDensityProfile.middlePositionLabel": "Middle point",
  "studio.brushDensityProfile.endDistanceLabel": "End point distance",
  "studio.brushDensityProfile.jitterLabel": "Density jitter",
  "studio.brushDensityProfile.unitHint": "Distance is measured in brush sizes. The middle point is a share of the end distance; past the end point the end density holds.",
  "studio.brushDensityProfile.jitterHint": "Density jitter only moves each stamp toward less fading than the curve. The same stroke replays identically.",
  "studio.brushDensityProfile.falloffNote": "Stroke fall-off is also on, so the two effects multiply.",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_DENSITY_PROFILE_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_DENSITY_PROFILE_I18N_EN);
