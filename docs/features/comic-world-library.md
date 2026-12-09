# 계정 세계관 자료실

상태: `current` — 서버·공유 계약 구현, 운영 DB 적용 전.
검토일: 2026-12-09.

세계관 자료실은 개인 계정의 장소와 공통 규칙을 보관한다.
캐릭터 자료실, 작품 원고, 회차별 Visual Bible과 각각 별도 정본이다.
자료실을 저장해도 기존 회차의 원고·컷·바이블을 갱신하지 않는다.

## HTTP 계약

- `GET /api/me/comic-world`는 현재 인증 계정의 `{ownerId, revision, document, updatedAt}`를 반환한다.
  처음 조회하면 revision 0의 빈 문서를 반환하며 DB 행을 만들지 않는다.
- `PUT /api/me/comic-world`는 `{expectedOwnerId, baseRevision, document}`를 받는다.
  처음 저장하는 baseRevision은 0이고, 이후에는 편집의 기준이 된 서버 버전을 보낸다.
- 성공은 HTTP 200이며 정규화한 전체 정본을 반환한다. 자료실 revision은 1 증가한다.
- 인증 누락·폐기 자격 증명은 401, 요청을 시작한 계정이 바뀌면 403 `world_owner_changed`다.
- 오래된 버전은 409 `world_revision_conflict`와 해당 계정의 `latest`를 반환한다.
  클라이언트는 사용자의 초안을 보존하고 최신 정본으로 자동 덮어쓰거나 자동 재저장하지 않는다.
- 형식·상한·권리 설정 오류는 400 `invalid_world_document`다.
  저장 실패나 읽을 수 없는 서버 문서는 빈 자료실 또는 저장 성공으로 바꾸지 않는다.

세션 인증과 CSRF는 기존 API 경계를 그대로 사용한다.
응답은 `Cache-Control: private, no-store, max-age=0`이다.
기기의 초안은 명시적인 계정 저장 전에는 계정 자료로 취급하지 않는다.

## 문서와 장소 정본

문서는 `{version: 1, places, rules}`다. 장소는 최대 64개, 규칙은 최대 32개다.
장소에는 이름, 별칭 최대 8개, 설명, 시각 고정 요소, 선택 이미지,
권리 상태, 외부 전송 동의, 활성·잠금 상태를 보관한다.
전체 UTF-8 JSON은 8 MiB, 이미지 참조 문자열은 2 MiB 이하다.
`blob:` 주소와 SVG를 담은 data 주소는 영속 이미지 참조로 받지 않는다.
정확한 필드와 문자 상한은 [공유 계약](../../packages/contracts/src/studio-comic-world.ts)을 따른다.

서버는 자료실 CAS를 확인한 뒤 기존 장소 ID와 비교해 메타데이터를 정한다.

1. 새 장소는 서버 UUID `instanceId`, revision 1, 서버 생성·수정 시각을 받는다.
2. 기존 장소의 내용·권리·활성·잠금이 달라지면 장소 revision을 1 올린다.
   기존 instanceId와 createdAt은 보존하고 updatedAt만 바꾼다.
3. 내용이 같으면 장소 메타데이터를 그대로 둔다. 클라이언트가 보낸 번호·시각으로 정본을 바꾸지 않는다.
4. 장소를 삭제한 뒤 같은 ID를 재사용하면 새 instanceId를 받는다.
   이전 컷의 장소와 새 장소를 ID나 revision 1만으로 같은 것으로 취급하면 안 된다.

잠금은 외부 전송 권한이 아니다. 잠긴 장소도 권리를 철회하거나 비활성화할 수 있다.
`rightsStatus`가 `allowed`이고 명시적인 `canSendToExternalProvider`가 참일 때만
외부 전송을 허용할 수 있으며, 현재 활성 상태도 함께 검사해야 한다.

## 컷에 사용하는 경계

프런트는 컷의 내용 snapshot과 현재 전송 권한을 구분한다.
snapshot에는 소유 계정, 장소 ID, instanceId, 장소 버전과 선택 당시의 내용을 기록한다.
라이브러리 변경은 기존 컷을 자동 재작성하지 않는다. 최신 내용을 반영하려면 사용자가 명시적으로 적용한다.
생성 직전에는 같은 계정·인스턴스가 남아 있는지, 현재 활성·권리가 허용되는지 확인한다.
선택 당시 참조 이미지가 교체·철회됐으면 오래된 이미지의 전송도 허용하지 않는다.
계정에 새 장소를 저장할 때에는 서버 정본의 instanceId를 받은 뒤 컷에 선택한다.

## 데이터베이스 적용과 복구

`0160_comic_world_library.sql`은 기존 자료를 건드리지 않는 추가형·재실행 안전 migration이다.
기존 `0157_custom_voice.sql`과 `0158_community_participation.sql` 뒤에 캐릭터 자료실 `0159_character_canon_library.sql`,
세계관 자료실 `0160_comic_world_library.sql` 순서로 적용한다. 두 자료실 SQL 본문은 번호 조정으로 바뀌지 않는다.
운영 migration·빈 DB bootstrap·관리형 준비·readiness 검증에 같은 테이블·권한 계약을 등록한다.
역할 분리 배치의 런타임 역할은 SELECT/INSERT와 revision·document·updatedAt의 UPDATE만 허용한다.
소유 계정·생성 시각 변경, 직접 DELETE, TRUNCATE, 권한 재부여는 허용하지 않는다.
현재 onpod의 명시적 `single-owner` 배치는 이 역할 분리 ACL을 적용한 것으로 해석하지 않는다.
이 배치에서도 API의 서명 계정·expectedOwnerId·SQL owner 조건·revision CAS 검사는 그대로 적용된다.

API를 배포하기 전에 해당 migration과 권한 검증을 완료해야 한다.
앱을 이전 버전으로 돌릴 때에는 테이블과 저장된 문서를 보존한다.
행 삭제나 문서 재작성으로 복구하지 않으며, 이 변경은 운영 DB에 적용했다는 보고가 아니다.

실제 DB·서명 쿠키·CSRF·CAS·저장 실패 회귀는
[통합 테스트](../../apps/api/src/modules/me/me-comic-world.integration.test.ts)에서 검증한다.
