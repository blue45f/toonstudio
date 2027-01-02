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
| 오브젝트 스토리지 | 작품 에셋, 첨부, 음성 해설 | 삭제 큐 1단계(derived/export·첨부) 구현. source는 정책 확정 전까지 blocked |
| 사적 데이터 | 서재(별점·컬렉션), 개인 설정, 검색·캐시 | 워커 1단계 삭제 대상 |

## 워커 단계

1. 즉시 삭제 잔존물 정리: 연결·세션·개인 클라우드·인증 토큰·캐릭터 챗
   프로필을 다시 지운다. (구현: `account-deletion-purge.ts`, 시간당 실행)
2. 사적 데이터 삭제: 서재 별점·읽기 상태·구독·컬렉션·소장 목록, 협업
   선호, 사업자 프로필을 지운다. (구현)
3. 익명화 스냅샷 스크럽: 아래 확정 목록을 본인 행만 정리한다. (구현)
4. 오브젝트 스토리지 삭제 큐 처리. (1단계 구현: 아래 절)
5. 사용자 행 하드 삭제는 restrict FK가 분류표로 해소된 뒤에만. (미구현)

1~3단계까지 끝난 작업은 완료(done)가 아니라
`blocked(awaiting_classification)`으로 남긴다. 증거성 항목(신고
`evidenceSnapshot`, 모더레이션 `publisherIdSnapshot`·
`packagePublisherIdSnapshot`, `admin_audit_logs`)의 보관 기간 분류가
확정되지 않았고 오브젝트 스토리지 source·하드 삭제 단계가 남아 있어,
완료로 오인하지 않기 위해서다. 실패는 최대 5회까지 재시도한다.

### 오브젝트 스토리지 삭제 큐 1단계

구현: `account-object-deletion.ts`(등록·워커),
`account-object-deletion-inventory.ts`(출처 인벤토리 정본),
마이그레이션 0189 `account_object_deletion_job`.

- 등록: 탈퇴 tombstone 트랜잭션 안에서 출처별 객체 주소를 스냅샷으로
  남긴다. 참조 행이 후속 단계에서 cascade로 사라져도 주소를 잃지
  않는다. 등록 실패 시 tombstone까지 롤백된다. 객체 동일성은
  (providerId, purpose, objectPath)이고, 복제본은 제공자별 행이다.
- 유예: 서명 읽기 URL 최대 수명인 24시간이 지나기 전에는 클레임하지
  않는다.
- 참조 재검사: 원격 삭제 직전에 전 출처 활성 참조를 다시 센다.
  내용 주소 객체는 제공자를 가리지 않고 purpose+digest로 세므로,
  다른 작품·구매자 소장본(`creator_asset_artifact`)·팀 공동 소유·
  미리보기 고정(`studio_revision_blob`) 참조가 하나라도 남으면
  시도 횟수를 소모하지 않고 7일 뒤로 미룬다. 참조가 0건일 때만
  원장 행을 `deleting`+토큰으로 전이해 새 참조 등록을 막고 원격
  삭제한다. 이미 없는 객체(404)는 크래시 복구 포함 성공으로 본다.
- 실패: 지수 백오프(5분에서 두 배씩, 최대 24시간)로 최대 8회까지
  재시도하고, 소진하면 `blocked(remote_delete_failed)`로 남긴다.
  관리자 재큐잉은 source·정책 blocked를 풀지 않는다.
- 첨부류(`community_post_attachment`,
  `creator_marketplace_review_attachment`): 전용 R2 객체를 직접
  지우지 않고 행을 `deleting`으로 전이하고 글·후기 결합을 풀어 기존
  `claimCleanup`/`finishCleanup` 루프가 lease 토큰으로 삭제하게 한다.
  큐 작업은 첨부 행이 `deleted`가 된 뒤 완료된다.

출처별 처리:

| 출처 | 소유자 판정 | 처리 |
| --- | --- | --- |
| `creator_work_asset_storage_reference` | 본인 작품 | 참조 0건 대기. 타인 작품에 본인이 만든 참조는 팀 공동 소유로 등록하지 않음 |
| `creator_work_publication_media` | 본인 작품 | 참조 0건 대기(export) |
| `creator_asset_storage_replica` | 본인 작품 객체의 복제본 | 제공자별 행, 참조 0건 대기 |
| `studio_review_voice_note`, `studio_recording_booth_asset`, `production_episode_voice_commentary` | 작성자 본인 | 본인 행 소프트 삭제 후 타 출처 참조 0건일 때 삭제 |
| `studio_bg3d_bundle_artifact` | 본인 작품 | source 전용이라 blocked 등록 |
| `community_post_attachment`, `creator_marketplace_review_attachment` | 소유자 본인 | deleting 전이 후 기존 정리 루프 |
| `creator_asset_artifact`, `creator_asset_rights_evidence`, `admin_production_change_capture` | 마켓·증빙·운영 | 등록하지 않음. 참조 검사에만 포함해 보존 |
| `studio_blob` | 리비전 그래프 경유 | blocked(`awaiting_blob_locator_classification`). objectKey가 임의 문자열이라 위치를 확정할 수 없음. 미리보기 고정 참조는 검사에 포함 |
| `studio_virtual_space_custom_furniture` | 본인 | blocked(`awaiting_furniture_locator_classification`). providerId/purpose 미기록 |
| `studio_3d_generation_artifacts` | 작업 소유자 | blocked(`awaiting_3d_artifact_erasure_path`). 바이트가 DB에 있고 object_key는 정본 포트 객체가 아님 |

source purpose 정책: 원본 객체는 `SOURCE_DELETE_FORBIDDEN`과 DB
체크로 이중 금지돼 있다. 이 금지를 우회하는 특권 삭제 경로는 만들지
않는다. source 객체는 큐에 `blocked(awaiting_source_erasure_policy)`
로 명시 등록만 하고 워커가 클레임하지 않으며 원격 호출을 하지
않는다. 마이그레이션 체크 제약도 source 행이 blocked 외 상태가 되는
것을 막는다. 원본 파기는 보관 의무·권리 증빙·구매자 소장본과의
관계를 정한 정책 결정과 전용 경로가 생긴 뒤 별도 단계로 다룬다.
그때까지 탈퇴자의 원본 객체는 남으며, 이 사실은 완료로 보고하지
않는다.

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
- source purpose 원본 객체 파기 정책과 전용 경로.
- `studio_blob`·가상 공간 가구·3D 아티팩트의 객체 위치 분류와 파기 경로.
- 증거성 항목(신고·모더레이션 스냅샷, 감사 로그)의 보관 기간과 스크럽 시점.
