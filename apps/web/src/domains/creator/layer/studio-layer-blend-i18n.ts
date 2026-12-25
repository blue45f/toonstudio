/**
 * 레이어 혼합 모드 선택지 중 번역 키로 읽는 문구. 더하기(발광)은 CSP·ibisPaint 의 Add (Glow) 이고, 반전은 아래에 보이는 색을 뒤집는다.
 *
 * 인스펙터 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도
 * 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_LAYER_BLEND_I18N_KO = Object.freeze({
  "studio.layerBlend.addGlow": "더하기(발광) (Add (Glow))",
  "studio.layerBlend.invert": "반전 (Invert)",
  "studio.layerBlend.invertTip": "아래에 보이는 색을 뒤집어요. 밝은 곳과 어두운 곳을 함께 지나는 효과선에 좋아요. 이 레이어의 색은 쓰지 않아요.",
});

export const STUDIO_LAYER_BLEND_I18N_EN = Object.freeze({
  "studio.layerBlend.addGlow": "Add (Glow)",
  "studio.layerBlend.invert": "Invert",
  "studio.layerBlend.invertTip": "Flips the colors you see underneath. Good for effect lines that cross light and dark areas. This layer's own color is not used.",
});

registerI18nLocaleEntries("ko", STUDIO_LAYER_BLEND_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_LAYER_BLEND_I18N_EN);
