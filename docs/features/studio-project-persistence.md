# 프로젝트 기획·생성 문서 서버 저장

상태: `current` — 서버·공유 계약·웹 클라이언트 구현, 운영 DB 적용 전.
확인일: 2026-12-16.

기획·생성 화면의 문서 다섯 가지를 프로젝트 단위로 서버에 저장한다.
각 문서는 소유자 계정과 프로젝트 ID를 함께 키로 가지며, 웹 모델이 쓰는
데이터 모양을 공유 계약이 그대로 검사한다.

| 문서 | 경로 | 저장 문서 모양 |
| --- | --- | --- |
| 구조 지도 | `story-structure-map` | `{version: 1, nodes, relations}` |
| 장면 카드 | `scene-cards` | `{version: 1, cards}` |
| 단계 파이프라인 | `story-stage-pipeline` | `{version: 1, workId, stages}` |
| 후보 결정 | `candidate-decisions` | `{version: 1, groups}` |
| 정체성 앵커 바이블 | `identity-anchor-bible` | `{version: 1, anchors}` |

## HTTP 계약

- `GET /api/studio/projects/:projectId/<문서>`는
  `{ownerId, projectId, revision, document, updatedAt}`를 반환한다.
  처음 조회하면 revision 0의 빈 문서를 반환하며 DB 행을 만들지 않는다.
- `PUT`은 `{expectedOwnerId, baseRevision, document}`를 받는다.
  처음 저장하는 baseRevision은 0이고, 이후에는 편집의 기준이 된 서버 버전을 보낸다.
  성공하면 revision이 1 오른 전체 스냅샷을 반환한다.
- 로그인하지 않으면 401, 요청을 시작한 계정이 바뀌면 403
  `project_document_owner_changed`다.
- 오래된 버전은 409 `project_document_revision_conflict`와 본인의 `latest`를 반환한다.
  클라이언트는 초안을 보존하고 최신 문서로 자동 덮어쓰거나 자동 재저장하지 않는다.
- 형식·상한·규칙 오류는 400 `invalid_project_document`다.
  단계 파이프라인의 `workId`가 프로젝트와 다르면 400 `pipeline_work_mismatch`다.
- 응답은 `Cache-Control: private, no-store, max-age=0`이다.
  게스트 문서는 기기 로컬이 정본이며 이 경계를 쓰지 않는다.

문서 규칙은 공유 계약이 소유한다
([기획 문서 계약](../../packages/contracts/src/studio-planning-persistence.ts),
[생성 문서 계약](../../packages/contracts/src/studio-creation-persistence.ts)).
구조 지도는 부모 순환과 끊긴 연결을, 장면 카드는 번호 연속과 템플릿 비트
중복을, 단계 파이프라인은 승인 전 단계 건너뛰기(stale 표시 예외)와
사유 없는 수정 요청을, 후보 결정은 묶음마다 채택 하나를, 정체성 앵커는
호출명 중복을 각각 거절한다. 문서 하나는 2 MiB 이하로 저장한다.

## 저장 구조

마이그레이션 `0165_studio_project_persistence.sql`이 문서별 테이블 다섯 개를
추가형으로 만든다. 각 테이블은 `(owner_id, project_id)` 기본 키, revision,
JSONB 문서, 생성·수정 시각을 가진다. 앱을 되돌려도 테이블과 문서는 남는다.

문서는 소유자 계정에만 붙는다. 팀 공유 프로젝트의 공동 편집은 기존 협업
경로가 맡고, 이 저장소는 개인 프로젝트 문서의 기기 간 동기화를 맡는다.

## 영역 댓글

팀 댓글 앵커에 `region` 종류를 더했다
(마이그레이션 `0166_studio_team_comment_region_anchor.sql`).
영역은 페이지 기준 0..1 정규화 사각형 `{type: "region", pageId, x, y, width, height}`이며,
한 변이 0.01보다 작으면 영역이 아니라 핀(`point`)으로 본다.
기존 page·frame·element·point 앵커는 그대로 통과한다.
웹 댓글 계약과 팀 댓글 API·DB 제약이 같은 기준을 쓴다.

## 남은 연결 (target)

- 기획·생성 화면 패널을 웹 클라이언트
  (`apps/web/src/domains/creator/project/studio-project-persistence-client.ts`)에
  연결해 기기 로컬 저장과 병행하거나 대체하기. 충돌 시 보관할 버전을 고르는
  화면이 함께 필요하다.
- 영역 댓글을 캔버스에서 드래그로 만들고 사각형으로 그리는 화면 연결.
- 팀 공유 프로젝트에서 문서를 함께 편집하는 권한 모델. 지금은 소유자만 읽고 쓴다.
