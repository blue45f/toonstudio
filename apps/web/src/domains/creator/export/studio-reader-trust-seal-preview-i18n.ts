/**
 * 독자 배지 미리보기 카드(REA 13회차)의 ko/en 문구 사전.
 *
 * 이 카드는 샘플 회차·참여자·현지화 트랙으로 계산한 예시를 보여 줄 뿐 실제 인증이 아니므로, 모든 문구가 예시·시뮬레이션임을
 * 밝힌다. REA 7~11과 같은 지연 등록 패턴이다. 화면은 `t(key, 한국어 기본 문구)`로 부르므로 키가 없어도 한국어가 보이고,
 * 기본 문구는 아래 ko 값과 같아야 한다(파생 매체 이름은 DERIVATIVE_IP_MEDIUM_LABELS가 기본 문구다). 카드 청크가 이 모듈을
 * side-effect import 해서 그 청크가 평가될 때 동기로 등록된다. 독자 페이지 번들과 스튜디오 JSON 팩에는 넣지 않는다.
 * 키 짝·자리표시·실제 참조·기본 문구 일치는 studio-reader-trust-seal-preview-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.trustSealPreview.title": "예시 데이터로 본 독자 배지 미리보기",
  "studio.trustSealPreview.status.example": "실제 인증이 아니에요",
  "studio.trustSealPreview.status.revoked": "철회 시뮬레이션 · 실제 인증이 아니에요",
  "studio.trustSealPreview.status.reissued": "재발급 시뮬레이션 · 실제 인증이 아니에요",
  "studio.trustSealPreview.note": "샘플 회차·참여자·현지화 트랙·성우 계약으로 계산한 예시예요. 사람 감수와 성우 동의는 실제 체크 상태와 상관없이 '확인됨'으로 넣은 예시 값이에요. 독자 페이지에는 운영자가 발급한 인증만 보여요.",
  "studio.trustSealPreview.badgeCaption": "독자에게 보일 모양(예시)",
  "studio.trustSealPreview.compactToggle": "카드용 컴팩트 배지 보기",
  "studio.trustSealPreview.revocationToggle": "폰트 만료 철회 시뮬레이션",
  "studio.trustSealPreview.revocationDetail": "외주 타이틀 폰트 연간 라이선스 만료 시뮬레이션",
  "studio.trustSealPreview.reissueButton": "대체 폰트로 재발급 시뮬레이션",
  "studio.trustSealPreview.reissuedBanner": "재발급 시뮬레이션 완료 ({label}) · 이전 {from} → {to}",
  "studio.trustSealPreview.derivativeCaption": "파생 IP 승계 판정(예시)",
  "studio.trustSealPreview.derivativePass": "{medium}: 예시 통과",
  "studio.trustSealPreview.derivativeBlocked": "{medium}: 예시 차단",
  "studio.trustSealPreview.hashes": "예시 해시 · 배지 {seal} · 파생 {derivative}",
  "studio.trustSealPreview.medium.movingtoonShortform": "숏폼 무빙툰",
  "studio.trustSealPreview.medium.merchandiseGoods": "굿즈·머천다이징",
  "studio.trustSealPreview.medium.novelization": "웹소설 노블라이즈",
  "studio.trustSealPreview.medium.videoAdaptation": "드라마·애니 영상화",
});

registerI18nLocaleEntries("en", {
  "studio.trustSealPreview.title": "Reader badge preview from sample data",
  "studio.trustSealPreview.status.example": "Not a real certification",
  "studio.trustSealPreview.status.revoked": "Revocation simulation · Not a real certification",
  "studio.trustSealPreview.status.reissued": "Reissue simulation · Not a real certification",
  "studio.trustSealPreview.note": "This example is computed from sample episodes, participants, localization tracks and a voice contract. Human post-editing and voice consent are filled in as \"confirmed\" sample values, whatever your actual checkboxes say. Reader pages only show certifications issued by an operator.",
  "studio.trustSealPreview.badgeCaption": "How readers would see it (example)",
  "studio.trustSealPreview.compactToggle": "Show the compact card badge",
  "studio.trustSealPreview.revocationToggle": "Simulate a font-expiry revocation",
  "studio.trustSealPreview.revocationDetail": "Simulated expiry of the outsourced title font's annual license",
  "studio.trustSealPreview.reissueButton": "Simulate a reissue with a replacement font",
  "studio.trustSealPreview.reissuedBanner": "Reissue simulation done ({label}) · previous {from} → {to}",
  "studio.trustSealPreview.derivativeCaption": "Derivative IP clearance (example)",
  "studio.trustSealPreview.derivativePass": "{medium}: example pass",
  "studio.trustSealPreview.derivativeBlocked": "{medium}: example block",
  "studio.trustSealPreview.hashes": "Sample hashes · badge {seal} · derivative {derivative}",
  "studio.trustSealPreview.medium.movingtoonShortform": "Short-form motion comic",
  "studio.trustSealPreview.medium.merchandiseGoods": "Goods and merchandise",
  "studio.trustSealPreview.medium.novelization": "Web novel adaptation",
  "studio.trustSealPreview.medium.videoAdaptation": "Drama and animation adaptation",
});
