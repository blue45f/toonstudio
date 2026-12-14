# 공개 참여 응답 저장

독자 설문, 작가 설문, 소식 신청을 로그인 없이 접수한다. 공개 계약은 `@toonstudio/contracts/community-participation`이며 질문 키·선택지·길이·연령·동의 검증을 웹과 API가 공유한다. 운영 환경에 테스트 응답을 넣거나 이메일을 발송하지 않는다.

## HTTP 계약

전역 API 접두사 `/api` 아래에서 다음 경로를 제공한다.

| 경로 | 요청 및 응답 |
| --- | --- |
| `GET /community/participation/status` | DB 테이블과 필수 열이 조회 가능한 경우 `{available:true, privacyVersion, retentionDays:180}`. DB 또는 스키마 오류는 503. |
| `GET /community/participation/summary` | 팀 협업 설문 5개 항목의 익명 합산 요약(`source:"self-reported-survey"`). 연락처·자유입력·ID는 읽지 않으며 응답 5건 미만에서는 항목별 분포를 `null`로 숨긴다. DB 오류는 503. |
| `POST /community/participation` | `submissionId` UUID, `withdrawalToken` 64자리 소문자 hex, 역할·연령·동의·선택 응답. 저장 후 `{accepted:true,receiptId:submissionId}`. |
| `POST /community/participation/withdraw` | `{submissionId,withdrawalToken}`. 일치하는 철회 키로 원문을 지운 뒤 `{withdrawn:true,receiptId:submissionId}`. 이미 철회한 올바른 영수증도 성공. 잘못된 ID와 키는 동일한 404. |
| `GET /admin/community-participation?limit=50&before=<receiptId>` | 기존 서명 세션과 활성 관리자·운영자 역할을 확인한 후 `{items:[{receiptId,payload,createdAt,expiresAt}]}`. `limit`은 1–100. 마지막 항목의 영수증 ID를 다음 페이지 커서로 사용한다. |

공개 응답·관리자 목록 모두 `Cache-Control: no-store`를 사용한다. POST는 기존 `x-toonstudio-csrf: 1`과 허용된 Origin을 요구한다. 검증된 헤더 세션을 쓰는 서버 호출은 기존 CSRF 규칙을 따른다. 평문 `x-user-id`는 전역 세션 미들웨어가 제거하므로 관리자 권한이 되지 않는다.

## 입력·동의·연령

- `reader`, `creator`의 개별 질문은 건너뛸 수 있다. `updates`는 이메일 소식 신청만 받는다.
- `consent.storage`는 `true`, `consent.version`은 현재 공개 정책 버전이어야 한다.
- 연락 정보는 별도 `consent.contact: true`와 만 14세 이상에 해당하는 연령 응답이 필요하다. `under14`, `undisclosed`는 연락 정보가 있으면 400으로 거절한다.
- 독자·소식 신청은 이메일만 받는다. 작가는 선택적으로 이메일·필명·포트폴리오·작품 설명을 남길 수 있다. 포트폴리오는 사용자명·비밀번호가 없는 HTTPS URL이어야 하며 서버에서 열지 않는다.
- 미등록 필드는 중첩 객체까지 거절한다. 텍스트는 길이를 제한하고 앞뒤 공백을 제거한다. 이메일은 소문자로, 복수 선택은 중복 제거 후 정렬한다. HTML 실행은 하지 않는다.
- Express 파서와 서비스 모두 본문을 UTF-8 16 KiB로 제한한다. 기존의 신뢰 프록시 판별을 거친 클라이언트별 한도는 접수 시간당 10회, 철회 시간당 20회, 상태 분당 60회다. 한도는 프로세스별이며 영구 IP 기록은 남기지 않는다.

## 영속성·철회·보관

`public.community_participation`에는 정규화한 응답 JSON, 접수 ID, 철회 키의 SHA-256, 응답의 HMAC-SHA-256, 생성·만료·삭제 시각을 저장한다. HMAC 키는 무작위 철회 키이므로 키 원문 없이 삭제 후 응답 해시를 사전 대입하기 어렵다. 원문 철회 키, 세션, IP를 저장하지 않는다. 키는 브라우저가 생성하고 사용자가 영수증으로 보관한다. 사용자 입력과 DB 오류의 detail은 로그에 넣지 않는다.

같은 ID·동일한 정규화 응답·동일한 철회 키는 DB 충돌 행 잠금 아래에서 같은 영수증을 반환한다. 다른 내용 또는 철회·만료된 ID는 409다. ID 재사용으로 원문이 덮어써지거나 삭제된 응답이 복원되지 않는다. 관리자 목록에는 키 해시와 HMAC이 포함되지 않는다.

철회는 응답 JSON 전체를 `NULL`로 만들고 삭제 시각을 남긴다. 중복 접수와 철회 재시도를 안전하게 처리하기 위한 ID·해시·시각만 남는다. 만료 기간은 생성 후 180일이며 조회에서는 만료 즉시 제외한다. 백엔드 시작 시와 매시간 만료 원문을 지우므로 실제 정리에는 최대 한 주기의 지연이 있을 수 있다. 백엔드가 중단된 기간의 만료 원문은 다음 시작 때 정리한다. 이 기능은 운영 DB 원문에 적용되며 기존 DB 백업의 보관 정책을 바꾸지 않는다.

## 배포·복구

추가 migration은 `apps/api/src/platform/database/migrations/0158_community_participation.sql`이다. 기존 데이터가 있는 DB와 빈 테이블 상태에서 재실행해도 응답을 보존한다. PUBLIC에는 권한을 주지 않는다. 요청 경로에는 DDL이 없다. API 롤아웃 전 migration을 적용한다. 준비 상태 목록에 테이블이 포함되어 있으므로 스키마 누락 서버는 준비 완료로 표시하지 않는다.

기존 `0155_studio_layered_stage_job.sql`, `0156_studio_scenario_project.sql`이 파일로는 존재하지만 운영 manifest에 빠져 있던 항목도 순서대로 등록했다. 둘은 소유자별 생성 결과·시나리오 원고·실행 영수증 테이블과 인덱스를 추가하고 PUBLIC 권한을 제거한다. 기존 테이블 데이터 수정·삭제는 없다. 복구 때는 이전 앱으로 되돌리고 새 테이블·원문은 보존한다. 별도 런타임 DB 역할을 사용하면 기존 migration 운영 절차대로 해당 역할의 필요한 SELECT/INSERT/UPDATE 권한을 확인한다.

## 검증

계약 테스트는 잘못된 값·동의·연령·역할별 필드 경계를 검증한다. 서비스 테스트는 정규화·해시·멱등성·저장 실패를 검증한다. 실제 Nest/Express HTTP 테스트는 CSRF·위조 세션·관리자 권한·본문 한도·요청 한도를 검증한다.

실제 Postgres 검증은 운영 URL을 사용하지 않고 명시한 격리 테스트 DB만 사용한다. 임의 이름 스키마를 생성하고 그 스키마 안에서 신규/재실행 migration, 공개 권한, 동시 접수, 철회, 보관 만료, 페이지 커서, 저장 실패를 검사한 후 제거한다.

```sh
TEST_DATABASE_URL='<격리된 localhost 테스트 DB URL>' node_modules/.bin/vitest run apps/api/src/modules/community-participation/community-participation.repository.integration.test.ts
```

로컬 URL을 지정하지 않으면 Postgres 전용 스위트는 명시적으로 건너뛴다. CI에서는 URL이 없으면 실패한다. 전체 Postgres 통합 러너에도 이 스위트를 등록했다. 독립 HTTP·계약·서비스 테스트는 외부 DB 없이 실행한다.
