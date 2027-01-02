/** 스튜디오 잔여 화면 ko/en 문구 사전. 화면 기본 문구와 ko 값이 같아야 한다. */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.bg3d.camera.applyFailed": "카메라 구도를 적용하지 못했습니다.",
  "studio.bg3d.userTemplateLibrary.title": "내 템플릿",
  "studio.bg3d.verified.disclosureHint": "검증된 GLB 장면",
  "studio.bg3d.verified.title": "검증 모델 장면",
  "studio.clip.bubble": "말풍선 클립",
  "studio.clip.item": "내 클립",
  "studio.clip.name": "클립 이름을 정해주세요",
  "studio.clip.scene": "내 장면 클립",
  "studio.publish.series.cancelFailed": "예약 공개를 취소하지 못했어요.",
  "studio.publish.series.hiatusFailed": "휴재 상태를 바꾸지 못했어요.",
  "studio.publish.series.loadFailed": "연재 운영 정보를 불러오지 못했어요.",
});

registerI18nLocaleEntries("en", {
  "studio.bg3d.camera.applyFailed": "Could not apply the camera framing.",
  "studio.bg3d.userTemplateLibrary.title": "My templates",
  "studio.bg3d.verified.disclosureHint": "Verified GLB scene",
  "studio.bg3d.verified.title": "Verified model scenes",
  "studio.clip.bubble": "Bubble clip",
  "studio.clip.item": "My clip",
  "studio.clip.name": "Name the clip",
  "studio.clip.scene": "My scene clip",
  "studio.publish.series.cancelFailed": "Could not cancel the scheduled release.",
  "studio.publish.series.hiatusFailed": "Could not change the hiatus state.",
  "studio.publish.series.loadFailed": "Could not load series operations info.",
});
