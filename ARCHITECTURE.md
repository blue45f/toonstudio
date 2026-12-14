# ToonStudio 아키텍처

- 상태: **현재 구조 + 진행 중인 마이그레이션**
- 최종 갱신: **2026-12-14**
- 적용 범위: 저장소 구조, 애플리케이션 경계, 공유 패키지, 테스트·도구·문서 소유권

## 한눈에 보기 (2026-12-13 기준 확인 수치)

| 항목 | 수치 | 근거·비고 |
| --- | --- | --- |
| DB 마이그레이션 원장 | 164개 (`0001`~`0164`) | `scripts/production-database-migrations.manifest` 164행 (2026-12-13 실측) |
| 앱 | Web, Admin Web, API, Mobile, Desktop Sync, Brush Lab | `apps/` |
| 공유 패키지 | `contracts`, `core`, `play-core`, `product-tour-film`, `studio-*` | `packages/` |
| 교차 앱 소스 참조 | 0 (고정) | `validate-app-boundaries.mjs` ratchet |
| 새 소스 파일 상한 | 800줄 | `check-source-file-size.mjs` |

## 1. 권위 순서

ToonStudio는 **정식 오픈 전**이며 현재 형식과 구현 하나를 정본으로 삼는다. 과거 데이터 호환을
위한 이중 경로·자동 변환·재수출 shim은 기본 유지 대상이 아니다. 파일·폴더는 구현 세대나
작업 번호 대신 기능과 책임으로 명명한다. 세부 기준은
[명명과 호환 정책](docs/engineering/naming-and-compatibility.md)을 따른다.

아키텍처 사실이 충돌할 때는 다음 순서로 판단한다.

1. 실제 소스, `package.json`, workspace 설정과 테스트
2. 기계 검사 원장과 ratchet 설정
   - `config/architecture-boundary-ratchet.json`
   - `config/architecture-source-ratchet.json`
   - `packages/studio-engine-registry/src/renderer-roles.ts`
3. 이 문서와 `docs/architecture/`의 현재 문서
4. 승인된 ADR
5. 역사적 보고서·감사·벤치마크 문서
6. OpenWiki 탐색 문서

과거 설계안이나 보고서에 현재 소스와 다른 경로가 있으면 소스와 기계 원장을 우선한다.

## 2. 현재 저장소 지도

```text
apps/
  web/                    사용자·창작자용 Vite/React 웹 애플리케이션
  admin-web/              독립 관리자 웹 애플리케이션
  api/                    NestJS API 애플리케이션 (PostgreSQL 마이그레이션 0001~0164)
  mobile/                 Capacitor 기반 Android/iOS 래퍼
  desktop-sync/           로컬 폴더·클라우드 양방향 동기화 애플리케이션
  brush-lab/              브러시 엔진 실험 앱(독립 workspace, 배포 대상 아님)

services/
  creator-inference/      별도 배포하는 선택형 GPU 추론 서비스

packages/
  contracts/              실행 환경에 중립적인 교차 앱 계약
  core/                   기존 공용 순수 모델과 계약
  play-core/              플레이 기능 공용 코어
  product-tour-film/      제품 투어 영상 패키지
  studio-*/               Studio 문서·명령·엔진·포맷 경계

config/                   기계 판독 정책과 아키텍처 ratchet
data/                     검토된 카탈로그·에셋 릴리스 자료
deploy/                   Cloudflare·onpod·Coturn 등 배포 단위
scripts/                  저장소 횡단 생성·검증·운영 스크립트
tests/
  integration/            앱·패키지 사이 교차 경계 테스트
  benchmarks/             재현 가능한 성능·품질 비교
  corpus/                 테스트 코퍼스
  visual/                 시각·렌더링 검증

tools/                    제품 번들 밖의 제작·자동화·DCC 도구
docs/                     현재 문서, ADR, 아카이브(`docs/archive/`), 역사 기록과 검증 증거
openwiki/                 코드 탐색용 보조 문서
```

루트에는 workspace 설정, 공통 TypeScript·ESLint·Vitest·Playwright 오케스트레이션,
저장소 횡단 검증과 운영 문서만 둔다. 특정 애플리케이션의 실행 설정은 해당 앱이 소유한다.

## 3. 애플리케이션 소유권

### 3.1 Web

`apps/web`은 사용자·독자·창작자 브라우저 애플리케이션이다. 루트 `package.json`이 아직 Web의
의존성과 일부 명령을 함께 소유하지만, Web 전용 진입점과 설정은 앱 안에 있다.

```text
apps/web/
  index.html
  vite.config.ts
  config/                  Vite chunk·compiler 정책
  public/                  URL로 직접 제공되는 정적 자산
  tests/browser-fixtures/  Web 전용 브라우저 fixture
  tools/browser-harnesses/ Web 전용 브라우저 harness
  src/
    app/                    부트스트랩, 라우팅, 앱 셸, 전역 스타일
    domains/                제품 도메인과 capability
    platform/               HTTP, 브라우저, 저장소, 외부 서비스 adapter
    shared/                 도메인을 모르는 공용 UI·hook·탐색·SEO·순수 helper
```

`@/*`는 `apps/web/src/*`를 가리킨다.

### 3.2 Admin Web

`apps/admin-web`은 `@toonstudio/admin-web`이라는 독립 pnpm workspace package다. 자체 Vite,
TypeScript, Vitest, Playwright 설정과 `dist/` 출력을 소유한다.

```text
apps/admin-web/src/
  app/
  domains/
  platform/
  shared/
```

기존 `apps/web/src/domains/admin` 기능은 마이그레이션 부채다. 기능 단위로 route, API client,
번역, 테스트를 함께 옮긴다. Admin은 Web이나 API의 소스를 직접 import하지 않는다.

### 3.3 API

`apps/api`는 `@webtoon-nest/api` workspace package이며 NestJS HTTP/WebSocket, DB, 영속성,
외부 서비스 연동을 소유한다.

```text
apps/api/
  drizzle.config.ts
  src/
    app.module.ts·main.ts  Nest 모듈 조립과 운영 진입점
    modules/          기능 모듈과 HTTP/WebSocket 경계
    platform/         http(요청 경계)·adapters(외부 서비스·object storage)·database(schema·migration·seed)·federated-data-plane(현재 기본 비활성)
    realtime/         실시간 전송(Socket.IO 어댑터)
    runtime/          서버 실행 수명주기와 역할(role) 조립
    server/           modules/platform으로 소유권을 옮기는 잔여 유스케이스
    config/           서버 설정과 보안 정책
    logging/          허용 목록 로그 직렬화
```

`modules/studio-music/music-composition.ts`는 음악 생성 기능 모듈이 직접 소유한다.
Creator 커뮤니티의 schema 준비 검사는 읽기 전용이다. 테이블·제약·초기 데이터는
`platform/database`의 현재 schema, migration, 빈 DB bootstrap이 관리하며 요청 중 복구하지 않는다.

운영 진입점은 `apps/api/src/main.ts`다. `src/common`·`src/infrastructure`·`src/db` 루트는 새로 만들지 않는다
(근거: `docs/architecture/api-current-boundaries.md`). API의 교차 앱 계약은 공용 package가 소유하며,
Web 소스 직접 참조는 0으로 고정한다.

### 3.4 Mobile

`apps/mobile`은 Capacitor wrapper와 native project를 한 workspace에서 소유한다.

```text
apps/mobile/
  android/
  ios/
  shell/
  resources/
  scripts/
  capacitor.config.ts
```

native wrapper는 검토된 Web origin을 로드한다. 서명, 스토어 제출, 운영 origin 변경과 권한 변경은
빌드·머지와 별도의 승인 작업이다.

### 3.5 Desktop Sync

`apps/desktop-sync`는 로컬 폴더와 Google Drive·Dropbox·OneDrive 사이의 충돌 안전 동기화를
소유한다. 과거 별도 workspace였던 local agent는 `src/local-agent`로 통합했다.

```text
apps/desktop-sync/src/
  local-agent/       폴더 스캔, polling, append journal, upload grant
  cloud/             클라우드 provider adapter
  agent.ts           검증된 동기화 계획 실행
  planner.ts         양방향 비교와 충돌 분류
  conflict-*.ts      명시적 충돌 검토와 해결
```

### 3.6 실험 앱(labs)

상태: 현재 (`2026-11-27` 갱신). `apps/brush-lab`(`@toonstudio/brush-lab`)은 자체 Vite·TypeScript·Vitest 설정과 `dist/` 출력을 소유하는 독립 pnpm workspace 실험 앱이다.
구 `apps/character-lab`(`@toonstudio/character-lab`)은 화풍 팩 8종·27채널 OKLab 색 조화(`@toonstudio/studio-project-model/character-style`), 모듈형 키트·품질 게이트 계약(`@toonstudio/studio-project-model/character-kit`), Blender 제작 원본(`data/character-studio-assets/`)을 승격·이관하고 스튜디오 3D 캐릭터 셰이퍼(`/studio/character`)에 흡수한 뒤 `2026-11-27` 퇴역했다(보관 기록: `docs/archive/character-lab/README.md`).

```text
apps/brush-lab/         브러시 엔진 실험(studio-brush-platform, studio-engine-registry, studio-project-model), dev 4178 / preview 4179
```

- 서버 기능이 없는 정적 앱이며 운영 배포 대상이 아니다. `deploy/`와 배포 정책은 실험 앱을 다루지 않는다.
- `apps/web`, `apps/admin-web`, `apps/api`와 서로의 application source를 import하지 않는다. 공유 코드는
  `packages/*`의 공개 진입점만 사용한다. 제품 앱도 실험 앱 source를 import하지 않는다.
- `scripts/validate-app-boundaries.mjs`의 `characterLabToApps`, `brushLabToApps`, `appsToLabs` ratchet이
  교차 import를 0으로 고정한다.
- 각 앱의 `AGENTS.md`가 소유권과 최소 검증(`pnpm typecheck:<app>`, `pnpm test:<app>`, `pnpm build:<app>`)을
  정의한다. WebGPU 타입은 TypeScript 6 DOM lib이 제공하므로 `@webgpu/types`를 추가하지 않는다.
- 엔진 선택·물리·브러시 코어·상업 라이선스·승격 절차의 결정은 [ADR-0026](docs/adr/0026-labs-experimental-apps-engine-selection-and-promotion.md)이 기록한다. 근거는
  [엔진 대안 비교 보고서](docs/reports/character-lab-engine-alternatives-2026-10-01.md)와 참고 문헌 원장
  ([brush-lab](docs/engines/labs-brush-engine-references-2026-10-01.md), [character-lab](docs/engines/labs-character-engine-references-2026-10-01.md))이다.

## 4. 공유 패키지 원칙

애플리케이션은 필요한 좁은 공용 패키지를 향해 의존한다.

```text
apps/web           ─┐
apps/admin-web     ─┼──> packages/*
apps/api           ─┤
apps/brush-lab     ─┘  (실험 앱)
```

다음 규칙을 지킨다.

- 애플리케이션 소스는 다른 애플리케이션의 라이브러리가 아니다.
- `packages/*`는 `apps/*` 소스를 import하지 않는다.
- `packages/contracts`에는 React, DOM, NestJS, DB client, HTTP client, storage adapter를 넣지 않는다.
- 두 번째 실제 소비자가 없는 코드를 성급하게 패키지로 승격하지 않는다.
- `packages/domains/*`는 만들지 않는다. 도메인 구현은 해당 앱의 `domains`에 둔다.
- 공용 패키지를 앱 결합을 숨기는 우회 경로로 사용하지 않는다.

## 5. 앱 내부 의존성 방향

Web과 Admin의 기본 방향은 다음과 같다.

```text
app      -> domains, platform, shared
domains  -> 같은 domain, 명시적 public/integrations 경계, platform, shared
platform -> shared
shared   -> shared
```

금지 규칙:

- `shared -> domains`
- `platform -> domains`
- `shared -> app`
- 다른 domain의 내부 구현 deep import

도메인 간 호출이 필요하면 대상 domain의 `public` 또는 호출자 쪽 `integrations` 경계를 사용한다.
기존 Web deep import는 ratchet으로 측정하며 새 위반을 추가하지 않는다.

## 6. 교차 애플리케이션 테스트

한 앱이나 패키지의 테스트가 다른 앱 소스를 직접 검증해야 하면 구현 폴더에 두지 않는다.

```text
tests/integration/
  api-web/       API가 Web 계약·동작을 함께 검증하는 테스트
  web-api/       Web이 API 경계를 함께 검증하는 테스트
  package-web/   package와 Web의 실제 결합을 검증하는 테스트
```

앱 내부 테스트는 자기 앱의 경계만 검증한다. `scripts/validate-app-boundaries.mjs`는
`apps/*/src`와 `packages/*/src` 아래의 교차 앱 테스트를 허용하지 않는다.

## 7. Studio 경계

Studio는 일반 페이지 폴더보다 문서 권위와 수명주기를 우선한다.

- 현재 제품 경계: `docs/architecture/studio-current-boundaries.md`
- 렌더러 역할의 기계 원장: `packages/studio-engine-registry/src/renderer-roles.ts`
- 생성 문서: `docs/engines/renderer-roles.md`
- 관련 ADR: `docs/adr/0019-renderer-role-ledger-single-authority.md`

Studio를 단순히 `components/hooks/utils` 형태로 평탄화하거나 `packages/domains`로 옮기지 않는다.
문서, 명령, history, persistence, rendering, collaboration, durability, assets, tools 권위를 분리한다.

## 8. 설정 소유권

| 설정 | 소유자 |
| --- | --- |
| Web Vite | `apps/web/vite.config.ts` |
| Admin Vite/TS/Playwright | `apps/admin-web/` |
| Labs Vite/TS/Vitest | `apps/brush-lab/` |
| API Drizzle | `apps/api/drizzle.config.ts` |
| Mobile Capacitor/native | `apps/mobile/` |
| 저장소 공통 TypeScript/ESLint/Vitest/Playwright | 루트 |
| HTTP 응답 헤더 원장 | `config/http-response-headers.json` |
| Cloudflare 정적 배포 | `deploy/cloudflare-static/` |

루트 `vite.config.ts`, `drizzle.config.ts`, `capacitor.config.ts`, `android/`, `ios/`는 금지한다.

## 9. 현재 마이그레이션 부채

수치는 2026-11-22에 `config/architecture-source-ratchet.json`·`config/architecture-boundary-ratchet.json`·`scripts/source-file-size-baseline.json`의 상한을 읽고 `node scripts/validate-source-layout.mjs`·`node scripts/validate-app-boundaries.mjs`·`node scripts/check-source-file-size.mjs`로 다시 확인한 값이며 설정 파일이 최종 권위다(2026-11-22 실측: 대상 소스 14,305개, 800줄 초과 708개, 총 초과 355,686줄 / 기준선 360,065줄, `// @ts-nocheck` 0개). 미스테이징 이동과 신규 소스도 현재 작업트리에서 검사한다.

| 항목 | 현재 상한 |
| --- | ---: |
| API -> Web 직접 소스 참조 | 0 |
| Web `shared -> domains` | 0 |
| 소스 파일 `// @ts-nocheck` | 0 |
| Web cross-domain deep import | 0 |
| Creator domain 최상위 직접 파일 | 2,499 |
| Web에 남은 Admin 파일 | 57 |
| API `server` 파일 | 28 |
| API `platform/http` 파일 | 13 |
| API `platform/adapters` 파일 | 78 |
| API `platform/database` 파일 | 186 |
| `packages/core` 파일 | 148 |
| `lint:strict` 경고 예산 (`lintStrictMaxWarnings`) | 2,189 |

2026-10-30 협업 통합 후보의 DB 상한 170은 메인의 기존 167파일에 원고 획의 불변 migration
`0116_studio_review_comment_pen_strokes.sql`, 담당 편집 정책·영수증 migration
`0117_studio_scoped_write_policy.sql`, 정본 `schema/studio-scoped-write.schema.ts` 세 파일을 더한 값이다.
기존 AI migration 0114·0115와 해당 Drizzle 정의도 함께 보존한다.

Core의 139→148은 기존 공개 진입점 `@toonstudio/core/production` 아래의 순수 모듈 6개
(`review-policy`, `review-types`, `revision`, `submission`, `task-output-contract`, `task-output`)와
회귀 3개(`review-policy.test`, `studio-revision-coverage.test`, `task-output.test`)에 한정된다.
Web의 역할·검수·제출 화면과 API의 정책 검증·원자적 제출이 같은 모델을 소비한다. 기존 대형
`types.ts`는 범위 모델까지 분해한 뒤 1,558줄에서 1,471줄로 줄었고 공개 re-export를 유지한다.
새 모듈은 React·NestJS·DB·네트워크 구현을 소유하지 않는다. 이 수치는 여유 파일을 더하지 않은
통합 후보의 구조 계약이며, 실제 source-layout·경계 검사와 최종 병합 결과는 별도로 검증한다.
Creator 직하 상한은 2,499로 잠그며 신규 제한 편집·대본 모듈은 기존 capability 폴더에 둔다.

Studio의 동기 wire 검증은 `@toonstudio/core/production/scope`의 기존 범위 상수·타입·검증
함수만 사용한다. 원고 변환과 객체 식별자는 contracts의 `studio-crdt-authoring/page-reconcile`·
`studio-crdt-authoring/element-projection` 공개 경로에서 같은 함수를 직접 소비한다. 전체 Production
진입점과 전체 Authoring 진입점은 기존 소비자를 위해 유지하며, 새 공개 경로는 기존 파일에 연결한다.

다음 항목은 0으로 고정한다.

- Web -> Admin/API
- Admin -> Web/API
- packages -> apps
- Web `shared -> domains` (0건 달성 완료)
- Web cross-domain deep import (0건 달성 완료)
- Admin `shared -> domains`
- Admin cross-domain deep import
- 소스 파일 선두 `// @ts-nocheck` 지시문 (0건 달성 완료)
- 교차 앱 테스트의 앱·패키지 소스 내부 배치
- 제거한 루트 mobile/tool/config 경로의 재등장

예산을 맞추기 위해 ratchet을 올리지 않는다. 안정된 마이그레이션 조각이 완료될 때마다 실제 수치로
내린다.

## 10. 생성물과 임시 파일 정책

다음은 소스가 아니다.

- `dist/`, `coverage/`, `qa-results/`, `.qa/`, `artifacts/`
- Playwright screenshot·trace·브라우저 로그
- 일회성 진단 JSON, 임시 migration script, branch 복구 메모
- 생성 가능한 media output과 압축 백업

필요하면 CI artifact나 재현 가능한 명령으로 생성한다. 검토된 장기 에셋 릴리스 증거만
`data/asset-releases`에 둔다.

## 11. 문서 정책

문서는 `docs/README.md`의 분류를 따른다.

- 현재 문서에는 `현재`, `마이그레이션`, `목표`, `역사 자료` 상태를 명시한다.
- 과거 설계·감사 문서는 현재 구현을 덮어쓰지 않으며, 완료된 백로그·과거 사고/QA·시효 만료 계획서는 `docs/archive/`로 분리 보관한다.
- 실행 지시용 프롬프트, 임시 연구 메모, 유휴 worktree 정리 메모, 일회성 CI/PR 수정 메모, 중복 복사본은 유지 문서로 커밋하지 않는다.
- 문서 경로와 내부 링크는 `pnpm run validate:documentation`으로 검사한다.
- 한국어가 저장소 문서의 기본 언어다. 외부 원문·법적 고지·생성 파일은 예외다.

## 12. 검증 명령

```sh
pnpm run validate:documentation
pnpm run validate:architecture
pnpm run verify:toolchain-coverage
pnpm run typecheck
```

아키텍처 변경은 문서만 고치지 말고 ratchet, 테스트, 경로 원장과 함께 반영한다.

2026-11-04 직군별 원고 보호의 추가형 migration `0120_studio_role_pipeline_policy.sql`은
현재 172개 DB 소스에 SQL 한 파일만 더해 상한 173을 만든다. 기존 정책 행은 NULL 기본값으로
보존하고 프로젝트가 명시적으로 켜기 전에는 기존 ACL·담당 배정을 변경하지 않는다. 공통 효과
검증은 Web/API의 실제 두 소비자를 위해 contracts 공개 경계로 옮기고 API의 기존 진입점을 유지한다.

2026-11-05 사용자가 승인한 실제 6패스 CRDT·에셋 저장 계약의 추가형 migration
`0121_studio_bg3d_six_pass_bundle.sql`은 불변 이력을 지키기 위해 새 SQL 한 파일로 남긴다.
두 테이블의 Drizzle 정의는 기존 `studio-raster-asset.schema.ts`에 포함하여 DB 소스 상한은
173에서 174로 SQL 한 파일만 반영한다. Creator 직하·교차 앱·파일 크기 예산은 올리지 않는다.
이 승인은 코드·migration 파일·분리 로컬 DB 검증에 한정하며 운영 DB 적용·배포를 허가하지 않는다.

2026-11-18 관리자 통합 작업실은 전용 ORM 선언 `schema/admin-workspace.schema.ts`와
추가형 migration `0122_admin_workspace.sql`·`0123_admin_workspace_access.sql`을 함께 추가한다.
작업실의 DB 접근은 `modules/admin-workspace`가 소유하며 Admin/API가 공유하는 검증 계약만
runtime-neutral contracts에 둔다. 다른 파일 수·파일 크기·앱 경계 검사 기준은 유지한다.
비공개 사업·운영 원문은 공개 번들에 넣지 않고 인증된 관리자 JSON 가져오기로 전달한다.
이 범위는 소스 구현·검증·원격 main 병합이며 운영 DB 적용·배포·계정 변경을 실행하지 않는다.
2026-11-18 관리자 클라우드 작업 보드 통합은 추가형 migration
`0124_admin_cloud_workboard.sql` 한 파일을 추가한다.
본문·감사 이력·저장 재시도 영수증의 Drizzle 정의는 기존 `admin.schema.ts`에 포함한다.
공통 DTO와 검증 규칙은 Admin/API의 실제 두 소비자를 위해 contracts에 두고 앱 간 소스 참조를 만들지 않는다.
기존 사용자별 Sites 기록은 번들에 넣지 않으며 명시적 JSON 가져오기로만 전달한다.
이번 범위는 코드 구현·검증·원격 main 머지이며 운영 DB 적용·배포·계정 변경은 승인 대기로 남긴다.
2026-11-18 사업계획서 관리자 보드는 `apps/admin-web/src/domains/business-plan`과
`apps/api/src/modules/business-plan`이 화면과 저장을 각각 소유한다. 두 소비자가 공유하는
검증·DTO·빈 양식은 `@toonstudio/contracts/business-plan`의 공개 경계를 사용한다.
실제 사업자료·개인 링크는 소스에 포함하지 않고 인증된 관리자용 서버 기록으로만 저장한다.
추가형 `0125_admin_business_plan.sql`은 정본·불변 버전·감사·멱등 영수증을 추가하고,
`0126_admin_business_plan_access.sql`은 명시적 소유권·grant·접근 감사를 추가한다.
Drizzle 정의는 기존 `admin.schema.ts`에 둔다. 다른 소스·경계·파일 크기 예산은 올리지 않는다.
코드 병합은 운영 DB 적용이나 배포를 실행하지 않는다.

2026-11-18 통합 소스 기준은 추가형 migration 7개를 순서대로 유지한다.
`0122_admin_workspace.sql`, `0123_admin_workspace_access.sql`,
`0124_admin_cloud_workboard.sql`, `0125_admin_business_plan.sql`,
`0126_admin_business_plan_access.sql`, `0127_admin_ai_operations.sql`,
`0128_admin_nestjs_quality.sql`이다. 기존 0001~0121 SQL은 변경하지 않는다.
DB 파일 수는 기존 174 + 새 SQL 7 + 작업실 schema 1 - 기존 관리자 정적 검사 파일 1 = 181이다.
NestJS 보드가 정적 검사 SQL을 기존 `schema/admin.schema.ts`로 합친 구조를 재사용한다.
새 유료 자원이나 운영 DB 적용은 포함하지 않는다.

2026-11-20 상태: **migration — 제작 변경 보드의 네이티브 관리자 통합**.
`apps/admin-web/src/domains/production/changes`와 API의 `modules/admin-production-changes`가
화면과 서버 저장을 각각 소유한다. 두 앱은 `@toonstudio/contracts/admin-production-change`의
DTO·승인·상태 전이·증빙 최신성 규칙을 공유한다. 기존 CI·배포·인프라 기능은 복제하지 않는다.
현재 main의 추가형 SQL 0129~0131까지 DB 파일 수는 184이며, 이번 요청의 영속 저장을 위한
`0132_admin_production_changes.sql` 한 파일로 185가 된다. Drizzle 정의는 기존
`schema/admin.schema.ts`에 함께 두며 다른 소스·경계·파일 크기 상한은 유지한다.
운영 DB 적용·onpod 이미지 교체·외부 배포는 이 소스 통합으로 실행하지 않는다.
상태와 반영 절차는 [제작 변경 보드 운영 문서](docs/operations/admin-production-change-board.md)에 기록한다.

2026-11-22 상태: **current — 마이그레이션 133개 원장 정렬 및 CI·배포 가드 최적화**.
- DB 마이그레이션 원장은 `0133_production_division_os.sql`을 포함해 총 **133개** numbered SQL(`scripts/production-database-migrations.manifest` 133행 일치)이며, `apiDatabaseFiles` 상한 `185/185`와 기존 불변 SQL `0001`~`0132`를 유지한다. (`2026-10-29` 운영 onpod DB 조회 시점 113개 적용 이후의 `0114`~`0133` 운영 반영은 별도 승인 대기.)
- CI 큐·캐시 최적화: 비필수 보조 워크플로 25개를 `push: main`에서 분리해 오프피크 주간 분산 `schedule`·`workflow_dispatch`로 전환했고(기존 PR 게이트 유지, `scripts/ci-queue-and-typecheck-cache.test.mjs`), `scripts/typecheck-shards.mjs` 체크포인트 캐시·16GiB 힙 큐 백프레셔와 `scripts/lib/static-gen-cache.mjs` 기반 SHA-256 스킵 캐시(`catalog:gen`, `i18n:builtins:gen`)를 연동했다.
- 배포 안전 가드: `pnpm run deploy:cloud -- --smart` 변경 영역 자동 선별(`scripts/lib/deploy-change-scope.mjs`), 배포 전 드리프트 점검(`scripts/lib/deploy-preflight-drift.mjs`), 배포 직후 스모크·안전 롤백 명령 안내(`scripts/verify-production-post-deploy-smoke.mjs`)를 추가했다. 운영 배포와 인프라 변경은 별도 승인 절차를 따른다.

2026-11-24 상태: **migration — 1R 최종 제출 점검의 네이티브 관리자 통합**.
사용자가 요청한 개인별 제출 점검의 본문·불변 감사·멱등 영수증을 기존 운영 보드와 섞지 않고
보관하기 위해 `0134_admin_final_submission.sql` 한 파일을 추가한다. DB 접근과 권한 검증은
`modules/final-submission`이 소유하고, SQL은 [현재 API 경계](docs/architecture/api-current-boundaries.md)의
단일 migration 소유권 및 운영 러너의 경로·순서·전수 검증에 따라 `platform/database/migrations`에 둔다.
기존 불변 SQL `0001`~`0133`과 체크섬은 변경하지 않는다. 이미 승인된 전용 저장 기능에 필요한
필수 선언 파일 하나만 `apiDatabaseFiles`에 185→186으로 반영하며 여유 파일 수를 추가하지 않는다.
다른 소스·경계·파일 크기 예산, migration 경로·순서 검증과 CI 필수 게이트는 그대로 유지한다.
리뷰 DB 준비는 새 SQL과 여섯 개의 이력 보호 트리거를 함께 검증한다. 이 소스 구현과 격리 DB
검증은 운영 DB 적용·onpod 이미지 교체·실제 제출·원본 문서 수정의 승인을 포함하지 않는다.

2026-12-10 상태: **historical — 마이그레이션 원장 160개 확인**.
- DB 마이그레이션 원장은 `0160_comic_world_library.sql`을 포함해 총 **160개** numbered SQL
  (`scripts/production-database-migrations.manifest` 160행 일치)이다. 2026-11-22 기록의 133개는
  그 시점 스냅샷이며, 이후 `0134`~`0160` 27개가 추가됐다.
- 운영 DB 적용 현황은 이 원장 수와 같지 않다. 2026-10-29 조회(`0001`~`0113` 적용)는 오래된
  스냅샷이므로 현재 적용 상태는 배포 기록으로 별도 확인한다.
- `apiDatabaseFiles` 상한 등 ratchet 수치는 이 항목에서 바꾸지 않는다. ratchet 변경은
  `validate-app-boundaries.mjs`·`validate-source-layout.mjs` 실측과 함께 별도 반영한다.

2026-12-13 상태: **current — 마이그레이션 원장 164개 확인 및 통합 아틀리에 정본 정렬**.
- DB 마이그레이션 원장은 `0161_marketplace_review_attachment.sql`, `0162_marketplace_review_curation.sql`, `0163_classroom_conversations.sql`, `0164_community_post_attachments.sql` 4개를 더해 총 **164개** numbered SQL(`scripts/production-database-migrations.manifest` 164행 1:1 일치)이다.
- Web 라우트 권위(`apps/web/src/shared/lib/site-route-authority.ts` · `site-route-metadata.ts` · `route-titles.ts`)에 7대 핵심 허브(`/create`, `/my`, `/discover`, `/explore`, `/market`, `/community`, `/learn`)를 정식 등록하고, 제품 정본 문서(`PRODUCT.md`, `DESIGN.md`, `README.md`, `ARCHITECTURE.md`)를 단일 ToonStudio("살아있는 웹툰 아틀리에", 페이퍼 기본 테마, 5축 헤더·6대 균형 그룹 전체메뉴·단일 5단계 제작 공정) 기준으로 동기화했다.
- 운영 DB 적용 현황은 저장소 원장 수와 별도로 배포 기록에서 확인하며, ratchet 상한은 `config/architecture-*.json`을 최종 권위로 유지한다.
