/**
 * 레이어 혼합 모드 선택지 중 더하기(발광) 문구(CSP·ibisPaint 의 Add (Glow)).
 *
 * 인스펙터 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도
 * 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_LAYER_BLEND_I18N_KO = Object.freeze({
  "studio.layerBlend.addGlow": "더하기(발광) (Add (Glow))",
});

export const STUDIO_LAYER_BLEND_I18N_EN = Object.freeze({
  "studio.layerBlend.addGlow": "Add (Glow)",
});

registerI18nLocaleEntries("ko", STUDIO_LAYER_BLEND_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_LAYER_BLEND_I18N_EN);
