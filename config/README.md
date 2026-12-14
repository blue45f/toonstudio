# `config/` 인덱스 — 설정 · 카탈로그 · Playwright · 환경변수 템플릿 지도

상태: **current** · 갱신일: **2026-12-01**

> 설정 문서가 코드와 다를 때는 이 인덱스가 아니라 실제 로더 코드·검증 테스트·배포 정본([`docs/operations/infrastructure-map.md`](../docs/operations/infrastructure-map.md))을 우선한다. 기계 판독용 전체 색인은 [`config/config-catalog.json`](./config-catalog.json)에 보관하며, `pnpm run check:package-scripts-catalog`로 JSON 구문과 등록 누락을 자동 검증한다.

## 1. 디렉터리 및 논리 그룹 구조

| 경로 / 논리 그룹 | 파일 수 | 역할 | 비고 |
| --- | ---: | --- | --- |
| `config/playwright/` | 29 | 특화 Playwright E2E·회귀 설정 29종 | 기본 [`playwright.config.ts`](../playwright.config.ts)만 루트 유지 |
| `config/env/` | 5 | 기능·운영·배포용 Git 추적 환경변수 템플릿 5종 | 기본 [`.env.example`](../.env.example)·공개 [`.env.production`](../.env.production)만 루트 유지 |
| `config/blender/` | 3 | Blender 5.x 캐릭터 파이프라인 설정·스키마 | `avatar-orion-production.json`, `reference-character.json`, 스키마 |
| `config/deployment/` | 1+ | 배포 프로파일별 환경·시크릿 계약 JSON | `environment-contract.json` 등 배포 계약 전용 디렉터리 |
| `ratchets` (`config/architecture-*.json`) | 2 | 앱 import 경계·소스 폴더 수·경고 예산 단방향 래칫 | 루트 고정 경로(CI·아키텍처 사실 테스트 직접 참조) |
| `governance-policy` (`config/*.json`) | 6 | 문서 권위, HTTP 보안 헤더, 마이그레이션 기준선, 무료 인프라·DB 연합, 본 카탈로그 | 루트 고정 경로(47+ 스크립트·테스트·워크플로 참조) |
| `creator-bundles` (`config/creator-bundle-*.json`) | 10 | 크리에이터 번들 권리 원장·인테이크·렌더 선별·씬 레시피 | 루트 고정 경로(아래 5.3절 보존 사유 참조) |
| `studio-media` (`config/*.json`) | 3 | 사이트 OST, 플라스티신 재질 소스, 스튜디오 제작 툴체인 | 루트 고정 경로(배포 변경 범위 감지기·툴체인 검증 참조) |

## 2. `config/playwright/` — 특화 Playwright 설정 (29개)

루트의 [`playwright.config.ts`](../playwright.config.ts)는 기본 진입점(`pnpm exec playwright test`, `pnpm run test:a11y`, `verify:studio-3d-visual`)을 담당한다.
나머지 29개 특화 설정(`playwright.*.config.{ts,mjs}`)은 `config/playwright/` 아래에 모아 관리한다.

- **경로 규칙**: Playwright는 `testDir`, `outputDir`, `globalSetup`, `reporter` 출력 경로와 `webServer.cwd`를 모두 **설정 파일이 있는 디렉터리(`config/playwright/`) 기준**으로 해석한다.
  - 따라서 `config/playwright/` 안의 모든 설정은 `testDir: "../../e2e"`(또는 `"../../apps/web/tools/browser-tests"`), `webServer.cwd: "../.."`(또는 `resolve(__dirname, "../..")`), 출력 경로 `"../../test-results/..."` / `"../../.qa/..."` / `"../../artifacts/..."`를 사용한다.
- **영역별 분류**:
  - **핵심 CI · 접근성 · 워크플로**: `playwright.a11y.config.ts`, `playwright.studio-editor-a11y.config.ts`, `playwright.production-workflows.config.ts`, `playwright.pigment-product.config.ts`, `playwright.non-studio.config.ts`, `playwright.feedback.config.ts`, `playwright.creator-hub.config.ts`, `playwright.references.config.ts`, `playwright.assets-layout.config.ts`, `playwright.promo.config.ts`
  - **스튜디오 3D · 런타임 · 회귀 게이트**: `playwright.bg3d-runtime.config.ts`, `playwright.hybrid-dcc-uv.config.ts`, `playwright.studio-3d-reference.config.ts`, `playwright.studio-3d-genre.config.ts`, `playwright.studio-mobile-authoring.config.ts`, `playwright.studio-production-followup.config.ts`, `playwright.studio-qa-helpers.config.ts`, `playwright.studio-web-authoring.config.ts`, `playwright.studio-data-persistence.config.ts`, `playwright.workspace.config.ts`
  - **마켓 · UX · 세미나 · 풀스택 스모크**: `playwright.market.config.ts`, `playwright.market-live.config.ts`, `playwright.mobile-ux.config.ts`, `playwright.sitewide-ux.config.ts`, `playwright.site-directory.config.ts`, `playwright.seminar.config.ts`, `playwright.title-reference.config.ts`, `playwright.usability.config.ts`, `playwright.local-fullstack.config.mjs`

## 3. `config/env/` — 환경변수 템플릿 지도 및 로컬 시크릿 관리

### 3.1 Git 추적 템플릿 (비밀값 0개)

| 파일 | 위치 | 용도 |
| --- | --- | --- |
| [`.env.example`](../.env.example) | 루트 유지 | 로컬 개발 기본 전체 환경변수 템플릿 |
| [`.env.production`](../.env.production) | 루트 유지 | Vite(`envDir: repositoryRoot`)가 직접 읽는 공개 브라우저 origin·플래그 전용 파일 |
| [`config/env/production.env.example`](./env/production.env.example) | `config/env/` | 운영 Core API·Realtime·스토리지 전체 변수 계약 템플릿 (`generic-separated` 기준) |
| [`config/env/deploy.env.example`](./env/deploy.env.example) | `config/env/` | 로컬 ↔ GitHub Actions `production-deploy` 클라우드 배포 변수·시크릿 이름 목록 |
| [`config/env/creator-resources.env.example`](./env/creator-resources.env.example) | `config/env/` | 크리에이터 리소스 외부 API 키(서버 전용) 템플릿 |
| [`config/env/fortune.env.example`](./env/fortune.env.example) | `config/env/` | 운세/공공데이터 연동 서버 전용 옵션 템플릿 |
| [`config/env/supporter.env.example`](./env/supporter.env.example) | `config/env/` | 자발적 운영비 후원 결제(Toss) fail-closed 옵션 템플릿 |
| `deploy/**/*.env.example` | 각 배포 단위 | 배포 단위별 전용 템플릿(`deploy/onpod/runtime.env.example`, `deploy/cloudflare-static/.env.example`, `deploy/backend-capabilities.env.example`, `deploy/integration-runtime-connectors.env.example`) |

### 3.2 로컬 비추적 시크릿 파일(`.env.*.local`) 수동 정리 기준 (`AGENTS.md` §9)

로컬 비추적 `.env*` 파일은 `.gitignore` 규칙으로 보호되며 자동화 도구가 삭제·수정·값 출력·Git 추가를 하지 않는다.
실제 파일 확인과 정리는 소유자가 주 작업트리 루트에서 아래 기준으로 판단한다(세부 키 역할 정본: [`docs/operations/infrastructure-map.md`](../docs/operations/infrastructure-map.md) 5절).

- **필수 보존 (삭제 금지)**
  - `.env.infrastructure.local` — 운영 인프라·배포 비밀의 유일한 주 로컬 저장소(권한 `0600` 유지).
  - `.env.render-backup-20261023.local` — 2026-10-23 Render 삭제 전 백업 원본(퇴역 Render 값의 유일한 사본).
  - `.env.local` — 로컬 개발·AI 토큰용 환경변수.
  - `.env.production.local` — 로컬 Vite 프로덕션 빌드 보강 공개 변수(`scripts/lib/deploy-auth-env.mjs` 참조).
  - `.env.mobile-qa.local` — 모바일 QA 로컬 환경용.
- **수동 정리 검토 대상 (키 누락 없음 확인 후 소유자 판단)**
  - `.env.infrastructure.local.bak-20261023-0408` — 2026-10-23 onpod 컷오버 직전 주 저장소 사본. 값을 출력하지 않고 키 이름만 대조해 누락이 없으면 삭제하거나 오프라인 암호화 백업으로 옮긴다.
  - `oauth-production.env`, `toonstudio-oauth-production.env` — 로컬 소셜 로그인 내보내기 파일이 남아 있다면 macOS Keychain 또는 `.env.infrastructure.local`에 반영됐는지 확인한 뒤 삭제를 검토한다.

## 4. 루트 설정 파일 통합·유지 기준

- **Knip 단일화**: [`knip.json`](../knip.json)으로 통합하고 미로드 중복 파일 `knip.jsonc`를 제거했다. `rules.cycles: "warn"`과 WASM 생성물 `ignoreFiles`는 `knip.json`에 병합했다.
- **OpenCode 단일화**: [`opencode.json`](../opencode.json)으로 통합하고 미표준 도트파일 `.opencode.jsonc`를 제거했다.
- **퇴역 `render.yaml` 루트 유지 사유**: Render 서비스는 2026-10-23 퇴역·삭제되었으나, 현재 7개 Vitest 계약·사실 검증 테스트(`production-domain.test.ts`, `engineering-talk-deck-content.test.ts`, `engineering-architecture-guide-runtime.facts.test.ts`, `engineering-architecture-guide-delivery.test.ts`, `engineering-seminar-lessons.test.ts`, `engineering-seminar.test.ts`, `engineering-library-guide-areas-b.test.ts`)와 공개 기술 페이지 근거 경로가 [`render.yaml`](../render.yaml)을 직접 읽고 검증한다. 테스트 완화를 금지하는 정책에 따라 역사 Blueprint 기록으로 루트에 유지한다.

## 5. 루트 `config/*.json` (21종) 그룹별 전체 인벤토리

### 5.1 아키텍처·레이아웃 래칫 (`ratchets`, 2종)

| 파일 | 역할 | 주요 소비 스크립트 |
| --- | --- | --- |
| [`architecture-boundary-ratchet.json`](./architecture-boundary-ratchet.json) | 앱·패키지·도메인 간 금지 cross-import 0건 래칫 | `pnpm run validate:app-boundaries` |
| [`architecture-source-ratchet.json`](./architecture-source-ratchet.json) | 소스 디렉터리 파일 수 및 `lint:strict` 경고 상한 원장 | `pnpm run validate:source-layout` |

### 5.2 거버넌스·인프라·헤더·문서 정책 (`governance-policy`, 6종)

| 파일 | 역할 | 주요 소비 스크립트 |
| --- | --- | --- |
| [`config-catalog.json`](./config-catalog.json) | `config/` 전체 JSON 분류·소유 목적·경로 고정 사유 기계 판독 원장 | `pnpm run check:package-scripts-catalog` |
| [`documentation-authority.json`](./documentation-authority.json) | 관리 문서 권위 분류·금지 경로·금지 표현 기준 원장 | `pnpm run validate:documentation` |
| [`http-response-headers.json`](./http-response-headers.json) | CSP·COOP/COEP·보안 HTTP 응답 헤더 단일 정본 | `pnpm run generate:cloudflare-static-rules` |
| [`production-migration-baseline.json`](./production-migration-baseline.json) | 운영 PostgreSQL 마이그레이션 SQL SHA-256 체크섬 기준 | `scripts/verify-production-release-compatibility.mjs` |
| [`free-database-federation.json`](./free-database-federation.json) | 무료 티어 데이터베이스 연합 라우팅·한도 정책 | `pnpm run verify:free-infrastructure` |
| [`free-infrastructure-policy.json`](./free-infrastructure-policy.json) | 무료 우선 인프라·트래픽·비용 가드레일 정책 | `pnpm run verify:free-infrastructure` |

### 5.3 크리에이터 번들 권리·인테이크·레시피 (`creator-bundles`, 10종)

> **루트 경로 고정 사유**: 아래 10개 JSON은 `apps/web/src/domains/creator/*`, `RIGHTS_PIN`(`apps/web/tools/browser-harnesses/plasticine-materials/lettuce-material-scenario.mjs`), SHA-256으로 봉인된 `docs/evidence/` 원장, 그리고 `creator-bundle-composite-ingest.json` 내부의 `configPath`·`recipe`·`configSha256` 해시가 고정 경로로 참조한다. 호환성 훼손을 막기 위해 파일 위치는 유지하고 [`config/config-catalog.json`](./config-catalog.json)의 `creator-bundles` 그룹으로 통합 색인한다.

| 파일 | 역할 | 주요 소비 스크립트 |
| --- | --- | --- |
| [`creator-bundle-pack-rights.json`](./creator-bundle-pack-rights.json) | 팩별 라이선스·상업 이용·서빙 허용 권리 원장 | `pnpm run verify:creator-bundle-pack-rights` |
| [`creator-bundle-render-selection.json`](./creator-bundle-render-selection.json) | 프리뷰 렌더 선별·모델 SHA-256 목록 | `pnpm run verify:creator-bundle-render-rights` |
| [`creator-bundle-scene-recipes.json`](./creator-bundle-scene-recipes.json) | 3D 씬 구성·렌더 레시피 | `scripts/render-creator-bundle-scenes.py` |
| [`creator-bundle-local-ingest.json`](./creator-bundle-local-ingest.json) | 로컬 번들 인제스트 기본 구성 | `scripts/rebuild-creator-bundle-local-ingest.mjs` |
| [`creator-bundle-local-ingest-additions.json`](./creator-bundle-local-ingest-additions.json) | 로컬 인제스트 추가 패치 정의 | `scripts/append-creator-bundle-local-ingest.mjs` |
| [`creator-bundle-atlas-intake.json`](./creator-bundle-atlas-intake.json) | 아틀라스 에셋 인테이크 레시피 | `scripts/rebuild-creator-bundle-composite-ingest.mjs` |
| [`creator-bundle-composite-ingest.json`](./creator-bundle-composite-ingest.json) | 로컬+아틀라스 복합 인제스트 매니페스트 | `scripts/lib/creator-bundle-native-release.mjs` |
| [`creator-bundle-luma-intake.json`](./creator-bundle-luma-intake.json) | Luma 계열 번들 인테이크 정의 | `docs/studio/creator-bundle-luma-intake-20261031.md` |
| [`creator-bundle-nature-luma-intake.json`](./creator-bundle-nature-luma-intake.json) | 자연·Luma 번들 인테이크 레시피 | `scripts/rebuild-creator-bundle-composite-ingest.test.mjs` |
| [`creator-bundle-nature-luma-composite-ingest.json`](./creator-bundle-nature-luma-composite-ingest.json) | 자연·Luma 복합 인제스트 매니페스트 | `scripts/lib/creator-bundle-native-release.mjs` |

### 5.4 스튜디오 미디어·재질·툴체인 (`studio-media`, 3종)

| 파일 | 역할 | 주요 소비 스크립트 |
| --- | --- | --- |
| [`site-original-ost.production.json`](./site-original-ost.production.json) | 사이트 오리지널 OST 운영 트랙 매니페스트 설정 | `scripts/generate-site-original-ost.mjs` |
| [`studio-plasticine-materials-source.json`](./studio-plasticine-materials-source.json) | 플라스티신 PBR 재질 채널·SHA-256 소스 레시피 | `scripts/prepare-studio-plasticine-materials.mjs` |
| [`studio-production-toolchain.json`](./studio-production-toolchain.json) | 스튜디오 제작 툴체인 표준 커버리지 선언 | `pnpm run verify:toolchain-coverage` |

## 6. 무결성 검증

```bash
pnpm run check:package-scripts-catalog
pnpm run test:package-scripts-catalog
```

위 게이트는 `config/` 하위 모든 `.json` 파일의 구문 유효성, 루트 `config/*.json`의 [`config-catalog.json`](./config-catalog.json) 누락 여부, `package.json` 스크립트 경로 존재 여부, 퇴역 공급자 스크립트 재유입 차단을 한 번에 확인한다.
