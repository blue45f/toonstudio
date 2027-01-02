# 계정 삭제 데이터 분류표 (초안)

상태: draft — 법률 검토 전. 보관 기간은 확정값이 아니다. 익명화 스냅샷 중
즉시 스크럽 목록과 증거성 보관 후 스크럽 목록은 아래와 같이 확정해
워커에 반영했다.
근거: `docs/operations/delegated-decisions.md`의 계정 삭제 결정.

## 현재 동작

탈퇴 시 사용자 행을 tombstone으로 익명화하고(이름·이메일·비밀번호·프로필·
연령 확인 기록 제거, 세션 버전 증가), OAuth 연결·세션·개인 클라우드 연결·
일회용 인증 토큰을 즉시 삭제한다. 파기 작업(`account_deletion_job`,
마이그레이션 0184)에 등록해 30일 안 파기를 목표로 한다.
사용자 행을 지우지 않으므로 FK cascade는 발동하지 않으며, 아래 분류에 따라
워커가 단계적으로 처리한다. 분류 확정 전에는 하드 삭제를 켜지 않는다.

## 분류

| 분류 | 대상 | 처리 |
| --- | --- | --- |
| 즉시 삭제 | OAuth 연결, 세션, 개인 클라우드 연결, 인증 토큰, 연령 확인 기록, 캐릭터 챗 프로필·tombstone, 개발자 API 키·사용 기록 | 탈퇴 시점 삭제 또는 인증 차단 후 워커 삭제 |
| 익명화 보관 | 공개 글·댓글, 팀 제작 기록 | '탈퇴한 사용자'로 귀속 유지 |
| 익명화 스냅샷 즉시 스크럽 | 아래 확정 목록의 이름·연락 이메일 스냅샷 | 워커가 본인 행만 플레이스홀더·빈 값으로 바꾸거나 삭제 |
| 증거성 보관 후 스크럽 | 신고 `evidenceSnapshot`, 모더레이션 `publisherIdSnapshot`·`packagePublisherIdSnapshot`, `admin_audit_logs` | 보관 기간 분류 확정 전까지 스크럽하지 않음. 작업이 `blocked(awaiting_classification)`으로 남는 이유 |
| 법정·정산 보관 | 주문, 지갑 원장, 정산, 신고 기록 | 기간 TBD (법률 검토), 기간 후 파기 |
| 공유·조직 | 다른 구성원이 있는 조직의 대표, 마켓 판매 중 상품, 미정산 잔액 | 사전 조건: 이전·정리 전 탈퇴 차단 (`GET /me/account/deletion-readiness`, 삭제 시 409) |
| 오브젝트 스토리지 | 작품 에셋, 첨부, 음성 해설 | 삭제 큐로 처리, 실패 재시도 |
| 사적 데이터 | 서재(별점·컬렉션), 개인 설정, 검색·캐시 | 워커 1단계 삭제 대상 |

## 워커 단계

1. 즉시 삭제 잔존물 정리: 연결·세션·개인 클라우드·인증 토큰·캐릭터 챗
   프로필을 다시 지운다. (구현: `account-deletion-purge.ts`, 시간당 실행)
2. 사적 데이터 삭제: 서재 별점·읽기 상태·구독·컬렉션·소장 목록, 협업
   선호, 사업자 프로필을 지운다. (구현)
3. 익명화 스냅샷 스크럽: 아래 확정 목록을 본인 행만 정리한다. (구현)
4. 오브젝트 스토리지 삭제 큐 처리. (미구현)
5. 사용자 행 하드 삭제는 restrict FK가 분류표로 해소된 뒤에만. (미구현)

1~3단계까지 끝난 작업은 완료(done)가 아니라
`blocked(awaiting_classification)`으로 남긴다. 증거성 항목(신고
`evidenceSnapshot`, 모더레이션 `publisherIdSnapshot`·
`packagePublisherIdSnapshot`, `admin_audit_logs`)의 보관 기간 분류가
확정되지 않았고 오브젝트 스토리지·하드 삭제 단계가 남아 있어, 완료로
오인하지 않기 위해서다. 실패는 최대 5회까지 재시도한다.

### 익명화 스냅샷 즉시 스크럽 확정 목록

사용자 행 tombstone과 별개로 다른 테이블에 복사된 이름·연락 이메일을
워커가 본인 행만 정리한다. 전부 멱등하고, 테이블이 없으면 건너뛴다.
스키마 제약(NOT NULL·길이 검사)에 따라 플레이스홀더, 빈 값, 행 삭제
중 가능한 방식을 골랐다.

| 대상 | 처리 |
| --- | --- |
| `creator_profile` 본인 행 | 행 삭제 (표시 이름·소개·정산 핸들 포함) |
| `creator_work_review_feedback.reviewerName` | 본인 행(`reviewerUserId` 일치)만 '탈퇴한 사용자'. 게스트 이름은 유지 |
| `production_stage_gate.lead_reviewer_name`, `production_stage_gate_round.submitted_by_name`, `production_stage_gate_decision.reviewer_name` | 본인 행만 '탈퇴한 사용자' |
| `studio_space_poll.creatorName` | 본인 행만 '탈퇴한 사용자' |
| `studio_space_poll_vote.voterName` | 본인 행만 NULL (투표 집계는 유지) |
| `creator_ip_proposal.contactEmail` | 발신 본인 행만 빈 값 (제안 기록은 상대 업무 기록이라 유지) |
| `creator_support_offer` 본인 행 | 행 삭제. `contactEmail`이 NOT NULL + 길이 검사라 비울 수 없고 비공개 제안이라 삭제 |
| `education_institution.contactEmail` | 소유 본인 행만 빈 값. 기관 행 삭제 시 반·과제가 cascade로 사라지므로 행은 유지 |

증거성 항목은 이 목록에 넣지 않는다. 신고 기록의 `evidenceSnapshot`
(`member_message_report`), 모더레이션 결정의 `publisherIdSnapshot`과
신고의 `packagePublisherIdSnapshot`
(`creator_marketplace_package_moderation` 계열), `admin_audit_logs`의
`adminId`·`adminEmail`·`details`는 보관 후 스크럽으로 분류하고, 보관
기간이 확정될 때까지 그대로 둔다.

혼자 쓰는 조직은 옮길 상대가 없어 차단하지 않고 경고만 하며, 파기 단계에서
정리한다. 조직 풀 잔액·예약이 남아 있거나 팀 구독·청구·SSO 기록이 있는 조직은
보관 정책 확정 전까지 지우지 않는다. 조직 행 삭제의 FK cascade가
법정·정산 기록까지 지우기 때문이다. 개인 크레딧 잔액도 경고만 한다. 제공자 연동 해지 웹훅으로
시작된 삭제는 사전 조건 검사를 거치지 않는다.

## 미결정

- 법정·정산 보관 기간, 백업·로그 잔존 기간.
- 오브젝트 스토리지 처리 순서.
- 증거성 항목(신고·모더레이션 스냅샷, 감사 로그)의 보관 기간과 스크럽 시점.
