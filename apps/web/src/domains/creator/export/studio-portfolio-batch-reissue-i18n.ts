/**
 * 포트폴리오 일괄 재발급 예시 카드(REA 13회차)의 ko/en 문구 사전.
 *
 * 이 카드는 샘플 회차·샘플 철회 기록으로 계산한 예시를 보여 줄 뿐 실제 작품의 인증을 철회하거나 재발급하지 않으므로, 모든
 * 문구가 예시·시뮬레이션임을 밝힌다. 독자 배지 미리보기(studio-reader-trust-seal-preview-i18n)와 같은 지연 등록 패턴이다.
 * 화면은 `t(key, [값,] 한국어 기본 문구)`로 부르므로 키가 없어도 한국어가 보이고, 기본 문구는 아래 ko 값과 같아야 한다.
 * 카드 청크가 이 모듈을 side-effect import 해서 그 청크가 평가될 때 동기로 등록된다. 독자 페이지 번들에는 넣지 않는다.
 * 키 짝·자리표시·실제 참조·기본 문구 일치는 studio-portfolio-batch-reissue-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.portfolioBatchReissue.title": "예시 데이터로 본 포트폴리오 일괄 재발급",
  "studio.portfolioBatchReissue.status.scanned": "철회 감지 {revoked}/{total}화 · 유지 {active}화 · 실제 인증이 아니에요",
  "studio.portfolioBatchReissue.status.reissued": "재발급 시뮬레이션 완료 {reissued}/{total}화 · 실제 인증이 아니에요",
  "studio.portfolioBatchReissue.note": "샘플 회차 3개와 샘플 철회 기록으로 계산한 예시예요. 실제 작품의 인증을 철회하거나 재발급하지 않아요. 독자 페이지에는 운영자가 발급한 인증만 보여요.",
  "studio.portfolioBatchReissue.hash": "예시 배치 해시 · {hash}",
  "studio.portfolioBatchReissue.runButton": "영향 회차 일괄 재발급 시뮬레이션",
  "studio.portfolioBatchReissue.doneButton": "일괄 재발급 시뮬레이션 완료",
});

registerI18nLocaleEntries("en", {
  "studio.portfolioBatchReissue.title": "Portfolio batch reissue from sample data",
  "studio.portfolioBatchReissue.status.scanned": "{revoked}/{total} episodes revoked · {active} kept · Not a real certification",
  "studio.portfolioBatchReissue.status.reissued": "Reissue simulation done for {reissued}/{total} episodes · Not a real certification",
  "studio.portfolioBatchReissue.note": "This example is computed from three sample episodes and sample revocation records. It does not revoke or reissue any real certification. Reader pages only show certifications issued by an operator.",
  "studio.portfolioBatchReissue.hash": "Sample batch hash · {hash}",
  "studio.portfolioBatchReissue.runButton": "Simulate a batch reissue of affected episodes",
  "studio.portfolioBatchReissue.doneButton": "Batch reissue simulation done",
});
