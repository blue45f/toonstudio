/**
 * 픽셀 붓의 "펜 필압" 칸(`StudioRetouchPressureControls`) 문구.
 *
 * 패널 청크가 평가될 때 ko/en 을 등록한다. 화면은 `t(key, 한국어 문구)` 로 부르므로 등록되기 전에도 한국어가 보인다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const RETOUCH_PRESSURE_I18N_KO = Object.freeze({
  "studio.retouchPressure.heading": "펜 필압",
  "studio.retouchPressure.size": "크기",
  "studio.retouchPressure.sizeLabel": "필압으로 크기 조절",
  "studio.retouchPressure.sizeTip": "세게 누를수록 붓이 커져요.",
  "studio.retouchPressure.strength": "세기",
  "studio.retouchPressure.strengthLabel": "필압으로 세기 조절",
  "studio.retouchPressure.strengthTip": "세게 누를수록 효과가 세져요.",
  "studio.retouchPressure.minimum": "살짝 눌렀을 때",
  "studio.retouchPressure.hint": "펜으로 그을 때만 달라져요. 마우스와 손가락은 늘 고른 크기와 세기로 그어요.",
});

export const RETOUCH_PRESSURE_I18N_EN = Object.freeze({
  "studio.retouchPressure.heading": "Pen pressure",
  "studio.retouchPressure.size": "Size",
  "studio.retouchPressure.sizeLabel": "Pressure controls size",
  "studio.retouchPressure.sizeTip": "The harder you press, the larger the brush.",
  "studio.retouchPressure.strength": "Strength",
  "studio.retouchPressure.strengthLabel": "Pressure controls strength",
  "studio.retouchPressure.strengthTip": "The harder you press, the stronger the effect.",
  "studio.retouchPressure.minimum": "At a light touch",
  "studio.retouchPressure.hint": "Only pens change it. A mouse or finger always draws at the chosen size and strength.",
});

registerI18nLocaleEntries("ko", RETOUCH_PRESSURE_I18N_KO);
registerI18nLocaleEntries("en", RETOUCH_PRESSURE_I18N_EN);
