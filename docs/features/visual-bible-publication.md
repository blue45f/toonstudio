# 작품 기준의 원자 게시

`POST /api/studio-ai/comic-director/sessions/:sessionId/visual-bible`은 작품 기준을
현재 세션과 이력에 한 번에 저장한다. 이력만 추가하던 이전 동작은 더 이상 제공하지 않는다.
기존 PostgreSQL 테이블과 인덱스를 사용하므로 스키마 migration은 필요하지 않다.

## 요청과 응답

요청은 `expectedSessionRevision`, `payload`, 선택적인 `status`를 받는다.
`expectedSessionRevision`은 편집자가 기준으로 삼은 서버 세션 버전이며 필수다.
`status`는 `draft`, `recommended`, `approved`, `deprecated` 중 하나이고 기본값은 `draft`다.
클라이언트가 이력을 재조회했다는 이유만으로 요청의 기대 버전을 최신 버전으로 바꾸면 안 된다.

성공 응답은 HTTP 201이며 기존 이력 필드인
`id`, `sessionId`, `revision`, `status`, `sourceDigest`, `payload`, `createdAt`에
갱신된 전체 `session`을 추가한다. 이력의 `revision`과 세션의 `revision`은 별도 번호다.
`sourceDigest`는 서버가 게시 요청의 `payload`를 정규 직렬화한 SHA-256 값이다.
저장되는 기준의 `revision`, `status`, `updatedAt`은 서버의 이력 번호·상태·시각으로 정규화한다.

같은 트랜잭션에서 다음 변경을 수행한다.

1. 사용자 소유권과 기대 세션 버전을 검사한 뒤 세션 행을 잠근다.
2. 정규화한 기준을 이력과 `session.payload.visualBible`에 동일하게 저장한다.
3. 세션 버전을 1 올리고 갱신 시각을 기록한다. 원고·컷·후보·작업 정보는 보존한다.
4. 기존 active 승인을 superseded로 바꾸고 레거시 `session.payload.approval`을 지운다.

승인 생성도 같은 세션 행을 먼저 잠근다. 게시 중에 이전 세션 버전의 승인이 새로 생길 수 없다.
이력, 세션, 승인 중 한 단계라도 저장에 실패하면 전체를 롤백한다.

## 오류와 복구

- 인증 누락·만료·폐기된 자격 증명은 HTTP 401이다.
- 세션이 없거나 다른 사용자의 세션이면 HTTP 404이며 내용을 노출하지 않는다.
- 버전이 오래됐으면 HTTP 409와 `currentRevision`, `currentSession`을 반환한다.
  이력과 현재 기준은 바꾸지 않는다. 사용자의 미저장 편집을 보존한 채 최신 기준과 비교한다.
- 버전 누락·잘못된 상태·잘못된 payload는 HTTP 400이다.
  게시할 기준 자체와 기존 원고를 합친 세션 모두 UTF-8 JSON 2 MiB 이내여야 한다.
- 성공 응답이 유실된 후 같은 기대 버전으로 재전송하면 HTTP 409다.
  응답의 최신 세션을 확인하며, 새 버전으로 자동 재게시하지 않는다.

## 클라이언트 전환

웹과 서버는 [공용 입력·응답 계약](../../packages/contracts/src/studio-ai-comic-director-publication.ts)을 사용한다.
클라이언트는 게시 성공 뒤 응답의 `session`을 서버 정본으로 반영하며
다른 미저장 폼 필드는 기존 저장 동기화 규칙으로 유지한다.
기존 세션은 `payload.visualBible`을 우선 읽고, 없는 세션만 최근 이력으로 복원한다.

배포는 필수 기대 버전과 확장 응답을 이해하는 클라이언트·서버를 함께 전환한다.
구형 클라이언트의 버전 없는 게시는 HTTP 400으로 안전하게 실패하므로 화면 갱신이 필요하다.
호환성을 위해 무조건 게시 경로를 남기거나 서버에서 최신 버전을 대신 채우면 CAS가 무력화된다.
기존 이력은 보존하며 다음 게시부터 가장 큰 이력 번호 다음 값을 사용한다.

회귀 검증은 [실제 PostgreSQL·서명 HTTP 스위트](../../apps/api/src/modules/studio-ai/studio-ai-visual-bible-publication.integration.test.ts)와
[공용 입력·타입 계약](../../packages/contracts/src/studio-ai-comic-director-publication.test.ts)에서 수행한다.
