/**
 * 브러시 "색상 변화 및 지터"의 펜 입력 → 색 슬라이더 문구(Procreate Color Pressure·Color Tilt·Color barrel roll).
 *
 * 지연 로드되는 섹션 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나
 * 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_BRUSH_INPUT_COLOR_I18N_KO = Object.freeze({
  "studio.brushInputColor.title": "펜 입력 → 색",
  "studio.brushInputColor.hint": "필압·기울기·펜 회전에 따라 한 획 안에서 색이 바뀌어요. 필압은 중간 세기에서, 기울기·회전은 펜을 세웠을 때 고른 색 그대로예요.",
  "studio.brushInputColor.pressure": "필압",
  "studio.brushInputColor.tilt": "기울기",
  "studio.brushInputColor.twist": "펜 회전",
  "studio.brushInputColor.hue": "색조",
  "studio.brushInputColor.saturation": "채도",
  "studio.brushInputColor.lightness": "밝기",
  "studio.brushInputColor.secondary": "보조색",
});

export const STUDIO_BRUSH_INPUT_COLOR_I18N_EN = Object.freeze({
  "studio.brushInputColor.title": "Pen input → colour",
  "studio.brushInputColor.hint": "Pressure, tilt and barrel rotation change the colour within a stroke. Medium pressure, an upright pen and no rotation keep the chosen colour.",
  "studio.brushInputColor.pressure": "Pressure",
  "studio.brushInputColor.tilt": "Tilt",
  "studio.brushInputColor.twist": "Barrel rotation",
  "studio.brushInputColor.hue": "Hue",
  "studio.brushInputColor.saturation": "Saturation",
  "studio.brushInputColor.lightness": "Lightness",
  "studio.brushInputColor.secondary": "Secondary colour",
});

registerI18nLocaleEntries("ko", STUDIO_BRUSH_INPUT_COLOR_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_BRUSH_INPUT_COLOR_I18N_EN);
