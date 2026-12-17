---
name: toonstudio-api-contracts
description: Nest Core API(apps/api), PostgreSQL 17 추가형 마이그레이션, fail-closed Admin 경계(apps/admin-web 및 이관 중인 web admin), @toonstudio/contracts 승격 규칙을 적용·검증하는 백엔드·계약 스킬.
---

# ToonStudio Core API · DB 마이그레이션 · Admin · 공유 계약 (`toonstudio-api-contracts`)

이 스킬은 `apps/api`(`@webtoon-nest/api`), `apps/admin-web`(`@toonstudio/admin-web`), `apps/web/src/domains/admin`, `packages/contracts`(`@toonstudio/contracts`), PostgreSQL 스키마·마이그레이션 및 교차 앱 API 계약을 변경할 때 사용한다.

- 정책 정본: `AGENTS.md` §7, `apps/api/AGENTS.md`, `apps/admin-web/AGENTS.md`, `ARCHITECTURE.md`, `packages/contracts/README.md`
- 교차 경계 테스트 위치: `tests/integration/web-api/`, `tests/integration/api-web/`

## 1. 모노레포 앱 경계 및 디렉터리 규칙

1. **교차 앱 소스 직접 import 금지**: `apps/api`, `apps/web`, `apps/admin-web`은 서로의 application source를 직접 import하지 않는다(`apiToWebContract: 0` 고정).
2. **선제적 도메인 패키지 금지**: `packages/domains/*`를 미리 만들지 않는다. 논리 도메인은 각 앱 내부에 둔다.
3. **API 표준 디렉터리 구조 유지**: `apps/api/src/` 아래에 `common/`, `infrastructure/`, `db/` 루트를 새로 만들지 않는다.
   - `modules/`: 기능 모듈, HTTP Controller, WebSocket Gateway
   - `platform/`: `http`(요청 경계), `adapters`(외부 서비스·오브젝트 스토리지), `database`(schema·migrations·seed), `federated-data-plane`(기본 비활성)
   - `realtime/`: Socket.IO 어댑터 등 실시간 전송
   - `runtime/`, `config/`, `logging/`: 서버 수명주기, 설정·보안 정책, 허용 목록 로깅

## 2. Nest Core API 입력 검증 · 인증/인가 · 보안 규칙

- **컨트롤러 경계 검증**: 모든 외부 입력(body, query, params, header, WebSocket payload)은 컨트롤러·게이트웨이 진입 경계에서 `zod`/`nestjs-zod`로 엄격 검증한다. 내부 서비스가 미검증 입력을 암묵적으로 신뢰하게 두지 않는다.
- **모델 분리**: 요청/응답 DTO, 검증 schema, 도메인 event, Drizzle persistence model을 한 타입으로 뭉개지 않는다.
- **인증(AuthN)과 인가(AuthZ) 분리**: 세션·토큰 확인(인증)과 역할·리소스 소유권 검사(인가: 관리자·소유자·일반 사용자)를 명시적으로 분리한다. 브라우저 상태나 UI presence를 서버 권한의 대체 증거로 쓰지 않는다.
- **안전 로깅 및 외부 호출 회복력**: 사용자 원문 입력·토큰·쿠키·개인정보는 로그에 남기지 않고 마스킹한다. 외부 HTTP/스토리지 호출에는 timeout, 명시적 오류 매핑, 재시도 안전성(idempotency)을 설계한다.
- **계약 변경**: 정식 오픈 전 기준([AGENTS.md 6절](../../../AGENTS.md), [명명과 호환 정책](../../../docs/engineering/naming-and-compatibility.md))에 따라 현재 계약 하나로 생산자·소비자·검증 schema·테스트를 같은 변경에서 바꾼다.

## 3. PostgreSQL 17 추가형 마이그레이션 규칙

운영 원장은 서울 onpod PostgreSQL 17(`toonstudio-db`, `DATABASE_RUNTIME_ROLE_MODE=single-owner`)이다.

- **추가형(Additive) DDL만 허용**:
  - 허용: 새 테이블 생성(`CREATE TABLE IF NOT EXISTS`), nullable 또는 안전한 기본값이 있는 컬럼 추가(`ADD COLUMN`), 비차단 인덱스 추가, 새 제약 조건의 단계적 도입.
  - 금지(상시 승인 제외·명시 승인 필수): `DROP TABLE`/`DROP COLUMN`, `RENAME`, 기존 데이터를 깨는 `NOT NULL`·타입 축소·강한 제약 즉시 추가.
- **요청 중 임의 DDL 금지**: HTTP/WS 요청 핸들러에서 자동 스키마 생성·수정에 의존하지 않는다.
- **이중 환경 적용성 검증**: 모든 마이그레이션(`apps/api/src/platform/database/migrations/`)은 **완전 빈 DB**와 **기존 운영 스키마 상태** 양쪽에서 재실행해도 안전(idempotent)해야 하며 롤백/복구 경로를 함께 검토한다.

## 4. Fail-Closed Admin 경계 및 `apps/admin-web` 이전

- **Fail-Closed 원칙**: Admin 모든 라우트·화면·API 엔드포인트는 인증 실패, 역할 불일치, 세션 만료, 권한 확인 오류 시 **기본 거부(fail-closed)** 처리한다.
- **파괴적 운영 작업 보호**: 계정 정지, 데이터 삭제, 정산·플랜·모드 전환 등 파괴적 작업은 반드시 대상·영향 범위·명시적 확인 단계·성공/실패 피드백·감사 로그 기록을 갖춘다.
- **독립 표면(`apps/admin-web`) 이전**: 기존 `apps/web/src/domains/admin`을 늘리지 않고 기능 단위로 route, API client, i18n, 테스트를 `apps/admin-web`으로 이전한다. Admin 콘솔 정보 구조는 4개 운영 아코디언 그룹(실시간 지표와 트래픽 / 회원과 커뮤니티·신고 / 요금과 정산·후원 / 운영 모드와 보안·감사)을 따른다.

## 5. `@toonstudio/contracts` 승격 기준

`packages/contracts`는 둘 이상의 배포 가능한 앱이 실제로 공유하는 좁은 계약만 담는다.

- **승격 조건**: 실제 **두 번째 소비자 앱**(예: `apps/api` + `apps/web`, 또는 `apps/api` + `apps/admin-web`)이 생겼을 때만 승격한다.
- **허용 내용**: 런타임 중립 DTO 타입, Zod schema, protocol 상수, 순수 validation 함수.
- **절대 금지**: React, DOM/브라우저 API, NestJS, DB client, HTTP client, storage adapter, 앱 내부 source import. UI 헬퍼는 소유 앱에 남긴다.

## 6. 실무 즉시 실행 검증 명령

```sh
# 1) 앱 경계·아키텍처·계약 무결성 검증
pnpm run validate:app-boundaries
pnpm run validate:architecture

# 2) Core API 타입체크 및 프로덕션 빌드(런타임 import·법무 정책 포함)
pnpm --filter @webtoon-nest/api run typecheck
pnpm --filter @webtoon-nest/api run build

# 3) Admin 독립 앱 타입체크 · 단위 테스트 · 독립 빌드 · E2E
pnpm run typecheck:admin
pnpm run test:admin
pnpm run build:admin
pnpm run test:admin:e2e

# 4) DB · Redis 통합 테스트 및 변경 범위 하네스 검증
pnpm run test:postgres:integration
pnpm run test:redis:integration
pnpm harness:verify
```

## 7. 체크리스트 및 절대 금지 가드레일

- [ ] 성공 경로 외에 인증 실패(401), 권한 부족(403), 잘못된 입력(400/422), 저장소 오류(5xx) 테스트를 추가했는가
- [ ] 마이그레이션이 추가형이며 빈 DB와 기존 DB 모두에서 재실행 안전한가
- [ ] Admin 신규/수정 기능이 fail-closed 권한 검사와 감사 기록을 포함하는가
- [ ] `@toonstudio/contracts` 신규 export에 실제 두 번째 소비자가 있고 런타임 의존성이 0건인가
- [ ] `apps/web` ↔ `apps/api` ↔ `apps/admin-web` 간 직접 소스 import가 0건인가

### 금지 사항
- `apps/api`나 `apps/admin-web`에서 타 앱의 `src/` 파일을 상대 경로·별칭으로 직접 import하지 않는다.
- 테스트 실패나 권한 오류를 빈 `catch`, `any`, 임시 권한 우회 플래그로 덮지 않는다.
- 운영 DB에 파괴적 마이그레이션이나 미검증 `db:push`를 직접 실행하지 않는다.
