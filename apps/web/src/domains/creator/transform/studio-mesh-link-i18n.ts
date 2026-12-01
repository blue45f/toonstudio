/**
 * 메시 변형 제어점 연동 문구(MediBang Paint "[PC] Using Mesh Transformation" › Vertical Link·Horizontal Link).
 *
 * 인스펙터·캔버스 오버레이 청크가 평가될 때 ko/en 을 동기 등록한다. 화면은 `t(key, 한국어 폴백)` 으로 부르므로 키가 등록되기
 * 전이나 누락돼도 한국어 문구가 보인다. 두 로케일의 키 목록은 시험이 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_MESH_LINK_I18N_KO = Object.freeze({
  "studio.meshWarp.linkGroup": "제어점 연동",
  "studio.meshWarp.linkVertical": "세로 연동",
  "studio.meshWarp.linkHorizontal": "가로 연동",
  "studio.meshWarp.linkHint": "세로 연동은 같은 세로줄, 가로 연동은 같은 가로줄의 제어점을 함께 움직여요.",
});

export const STUDIO_MESH_LINK_I18N_EN = Object.freeze({
  "studio.meshWarp.linkGroup": "Control point links",
  "studio.meshWarp.linkVertical": "Vertical link",
  "studio.meshWarp.linkHorizontal": "Horizontal link",
  "studio.meshWarp.linkHint": "Vertical link moves the whole column and horizontal link the whole row of control points together.",
});

registerI18nLocaleEntries("ko", STUDIO_MESH_LINK_I18N_KO);
registerI18nLocaleEntries("en", STUDIO_MESH_LINK_I18N_EN);
