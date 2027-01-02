/** 스튜디오 잔여 화면 ko/en 문구 사전. 화면 기본 문구와 ko 값이 같아야 한다. */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "market.acquisition.pointAcquisitionPending": "이 계정의 소재 보관을 아직 확인하지 못했어요. 추가 결제 없이 보관 상태만 확인해요. 잠시 후 다시 확인해 주세요.",
  "market.acquisition.pointPurchaseFailed": "스튜디오 크레딧 결제를 마치지 못했어요. 네트워크와 로그인 상태를 확인해 주세요.",
  "market.acquisition.serverCreditSyncPending": "크레딧 결제는 완료됐지만 내 소재 보관 확정이 아직 끝나지 않았어요. 아래 ‘내 소재 보관 확인’을 눌러 이용권을 동기화해 주세요.",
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
  "market.acquisition.pointAcquisitionPending": "We could not confirm this asset in your library yet. This only checks storage, with no extra charge. Please check again in a moment.",
  "market.acquisition.pointPurchaseFailed": "The studio credit payment did not finish. Please check your connection and sign-in state.",
  "market.acquisition.serverCreditSyncPending": "The credit payment is complete, but confirming the asset in your library is not finished yet. Tap 'Check my library' below to sync your license.",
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
