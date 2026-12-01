/**
 * 혼색 브러시 패널의 희석·물감 양·결 깊이·물감 흐림·흐림 무작위·섞기 무작위 슬라이더 문구(Procreate Wet Mix › Dilution·Charge·
 * Grade·Blur·Blur Jitter·Wetness Jitter).
 *
 * 패널 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기 전이나 누락돼도 한국어
 * 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_WET_MIX_TEXTURE_I18N_KO = Object.freeze({
  "studio.wetMixTexture.dilution": "희석",
  "studio.wetMixTexture.charge": "물감 양",
  "studio.wetMixTexture.grade": "결 깊이",
  "studio.wetMixTexture.blur": "물감 흐림",
  "studio.wetMixTexture.blurJitter": "흐림 무작위",
  "studio.wetMixTexture.wetnessJitter": "섞기 무작위",
});

export const STUDIO_WET_MIX_TEXTURE_I18N_EN = Object.freeze({
  "studio.wetMixTexture.dilution": "Dilution",
  "studio.wetMixTexture.charge": "Paint charge",
  "studio.wetMixTexture.grade": "Texture grade",
  "studio.wetMixTexture.blur": "Paint blur",
  "studio.wetMixTexture.blurJitter": "Blur jitter",
  "studio.wetMixTexture.wetnessJitter": "Mix jitter",
});

registerI18nLocaleEntries("ko", STUDIO_WET_MIX_TEXTURE_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_WET_MIX_TEXTURE_I18N_EN);
