# ToonStudio 자동화 스크립트 유지보수 인덱스

기준일: `2026-12-01` (현재 상태)

이 디렉터리는 ToonStudio 저장소의 배포·인증, 아키텍처·래칫 검증, 타입·빌드·번들 게이트, 스튜디오 2D/3D/Blender 파이프라인, 테스트·QA, 문서·하네스 스크립트를 보관한다. 새 스크립트를 추가하거나 기존 스크립트를 수정할 때는 [`scripts/AGENTS.md`](./AGENTS.md)와 루트 [`AGENTS.md`](../AGENTS.md)를 함께 따른다.

- **기계 판독 카탈로그**: [`scripts/script-catalog.json`](./script-catalog.json) (6대 기능 카테고리·대표 진입점·20개 하위 디렉터리 원장)
- **대화형 `package.json` 탐색 CLI**: `pnpm run scripts:help` (`scripts/repo-scripts-catalog.mjs`, 339개 스크립트 10대 그룹 검색)
- **카탈로그·경로 무결성 게이트**: `pnpm run check:package-scripts-catalog` (`scripts/check-package-scripts-catalog.mjs`)

## 1. 디렉터리 구조 (최상위 + 20개 하위 디렉터리)

| 경로 | 상태 | 역할 | 비고 |
| --- | --- | --- | --- |
| `scripts/` (최상위) | active | `package.json`·GitHub Actions·운영 수동 실행용 CLI 진입점과 정책 단위 테스트 | 1회성 소스 패치·개인 경로 스크립트 금지 |
| `scripts/lib/` | active | 배포·래칫·위생 스캐너·번들·브라우저 하네스가 공유하는 재사용 순수 모듈 | 직접 실행보다 모듈 재사용 중심 |
| `scripts/blender/` | active | Blender 5.x 헤드리스 3D 자산 생성·정규화·시각 검증 파이프라인 | [`blender/source_assets/README.md`](./blender/source_assets/README.md) 참고 |
| `scripts/ux-audit/` | active | 멀티 라우트 시각·접근성·카피 UX 감사 모듈 | [`ux-audit/README.md`](./ux-audit/README.md) 참고 |
| `scripts/local-fullstack/` | active | 격리 PostgreSQL·API·Web 로컬 풀스택 기동·시드·스모크 러너 | `pnpm run local:test*` 연결 |
| `scripts/crawlers/` | active | 수동 카탈로그·연관 정보 수집 모듈 | 자동 스케줄 수집 워크플로 금지 |
| `scripts/seed/` | active | 개발·페르소나·마켓플레이스 시드 스크립트 | `pnpm run seed:market:dev` 등 |
| `scripts/dontdraw/` | active | 승인 자산 인테이크 및 권리·무결성 경계 검증 스크립트 | 권리 경계 테스트 포함 |
| `scripts/qa/` | active | 장시간 소크·크로스 브라우저 QA 설정과 러너 | 일회성 결과물은 커밋 금지 |
| `scripts/accessibility-sweep-20261107/` | active | 라우트 접근성 인벤토리·계약 회귀 스위트 | `scripts/ci-required-vitest-targets.txt` 등록 |
| `scripts/project-roundtrip-audit-20261107/` | active | 프로젝트 왕복 마이그레이션·장애 주입 회귀 테스트 | Vitest 수집 대상 유지 |
| `scripts/studio-hair-stack/` | active | 헤어 스택 접촉·측정·리뷰 보조 하네스 | 3D 헤어 품질 검증 지원 |
| `scripts/virtual-studio/` | active | 가상 스튜디오 LPC 캐릭터 빌드·테스트 및 스타일팩 재생성 맵 | 가상 스튜디오 자산 생성 지원 |
| `scripts/dev/` | active | 잠재 안료 혼합 비교·리포트 등 로컬 분석 도구 | 개발자 수동 실행 전용 |
| `scripts/studio-quality-assets-20260913/` | historical | 2026-09-13 2D/3D 자산 출처 원장·검증 도우미 | 이력·재현성 보존 |
| `scripts/experiments/` | historical | 2026-09-08 복구 실험 아카이브(`historical`) | [`experiments/recovered-20260908/README.md`](./experiments/recovered-20260908/README.md) 참고 |
| `scripts/__tests__/`, `scripts/tests/` | active | Node/Vitest 보조 단위·통합 테스트 스위트 | 정책·유틸 회귀 검증 |
| `scripts/fixtures/`, `scripts/data/`, `scripts/types/` | active | 테스트 픽스처, 정적 참조 데이터, 공용 `.d.ts` 선언 | 테스트·타입체크 지원 |

## 2. 6대 기능 카테고리별 진입점 (`scripts/script-catalog.json` 연동)

루트 [`package.json`](../package.json)의 339개 스크립트는 12개 논리 도메인 순서(`dev → build → deploy → harness → check/validate → lint/typecheck/quality → test → studio → audit → db/seed → mobile → verify/ci`)로 정렬되어 있으며, `scripts/` 핵심 진입점은 아래 6개 기능 카테고리로 분류한다.

### 2.1 배포 · 인증 · 클라우드 인프라 (`deploy-auth`)
- **주요 진입점**: `dispatch-cloud-deploy.mjs`, `deploy-cloudflare-static.mjs`, `setup-deploy-auth.mjs`, `deployment-preflight.mjs`, `verify-free-infrastructure-policy.mjs`, `verify-render-core-origin.mjs`, `verify-production-post-deploy-smoke.mjs`
- **추천 명령**:
  - `pnpm run deploy:doctor -- --json` / `pnpm run deploy:verify` / `pnpm run deploy:preflight`
  - `pnpm run deploy:web:dry-run` / `pnpm run deploy:web` / `pnpm run deploy:cloud`
  - `pnpm run deploy:auth:check` / `pnpm run deploy:auth:sync` / `pnpm run deploy:status:origin`
  - 세부 배포·승인 절차는 [`DEPLOY.md`](../DEPLOY.md)와 [`docs/operations/ai-deployment-quickstart.md`](../docs/operations/ai-deployment-quickstart.md)를 따른다.

### 2.2 아키텍처 · 래칫 · 저장소 위생 (`architecture-ratchet`)
- **주요 진입점**: `validate-architecture.mjs`, `validate-source-layout.mjs`, `validate-app-boundaries.mjs`, `check-source-file-size.mjs`, `check-studio-eager-graph.mjs`, `check-derived-code-isolation.mjs`, `check-unconnected-code.mjs`, `check-package-scripts-catalog.mjs`, `audit-repo-hygiene.mjs`
- **추천 명령**:
  - `pnpm run validate:architecture` / `pnpm run validate:app-boundaries` / `pnpm run validate:source-layout`
  - `pnpm run check:package-scripts-catalog` / `pnpm run test:package-scripts-catalog`
  - `pnpm run check:source-file-size` / `pnpm run check:studio-eager-graph` / `pnpm run check:derived-code-isolation` / `pnpm run check:unconnected-code:gate`
  - `pnpm run audit:repo-hygiene:check` / `pnpm run test:repo-hygiene`

### 2.3 타입 · 빌드 · 번들 · 공급망 (`typecheck-build-bundle`)
- **주요 진입점**: `typecheck-shards.mjs`, `type-coverage-shards.mjs`, `lint-changed.mjs`, `check-studio-bundle.mjs`, `check-product-tour-remotion-chunks.mjs`, `verify-static-csp.mjs`, `generate-third-party-notices.mjs`, `verify-pnpm-lockfile.mjs`, `verify-workspace-package-links.mjs`
- **추천 명령**:
  - `pnpm run lint:quick` / `pnpm run lint:strict` / `pnpm run typecheck`
  - `pnpm run build` / `pnpm run build:bundle` / `pnpm run check:studio-bundle`
  - `pnpm run verify:csp` / `pnpm run audit:licenses` / `pnpm run audit:security`

### 2.4 스튜디오 · 2D/3D 엔진 · 블렌더 (`studio-3d-blender`)
- **주요 진입점**: `verify-studio-engine.mjs`, `verify-studio-brushes.mts`, `verify-studio-hokusai-wasm.mjs`, `verify-studio-bg3d-webgpu-engine.mjs`, `repair-studio-vrm-models.ts`, `studio-toolchain-check.ts`, `generate-studio-renderer-roles.mts`
- **추천 명령**:
  - `pnpm run verify:studio-engine` / `pnpm run verify:studio-brushes` / `pnpm run verify:studio-hokusai-wasm`
  - `pnpm run verify:studio-3d-web-authoring` / `pnpm run verify:studio-3d-professional-foundation` / `pnpm run check:studio-vrm-assets`
  - `pnpm run verify:toolchain-coverage` / `pnpm run verify:creator-bundle-pack-rights`

### 2.5 테스트 · QA · 로컬 풀스택 (`test-qa`)
- **주요 진입점**: `run-changed-unit-tests.mjs`, `run-postgres-integration-tests.mjs`, `run-redis-integration-tests.mjs`, `local-test-stack.mjs`, `verify-local-full-stack.mjs`, `audit-sitewide-visual-ux.mjs`
- **추천 명령**:
  - `pnpm run test:fast` / `pnpm run test:a11y` / `pnpm run test:collab-stability`
  - `pnpm run local:test:check` / `pnpm run local:test:seed` / `pnpm run local:test:smoke`
  - `pnpm run test:postgres:integration` / `pnpm run test:redis:integration`

### 2.6 문서 · 하네스 · 카탈로그 · 보안 스캔 (`docs-harness`)
- **주요 진입점**: `agent-harness.mjs`, `validate-documentation.mjs`, `repo-scripts-catalog.mjs`, `generate-studio-manual.mjs`, `generate-i18n-builtins.mjs`, `build-static-catalog.ts`, `secretlint-files.mjs`, `prepare-git-hooks.mjs`
- **추천 명령**:
  - `pnpm run harness:doctor` / `pnpm run harness:check` / `pnpm run harness:verify`
  - `pnpm run scripts:help` / `pnpm run validate:documentation` / `pnpm run verify:studio-manual-docs`
  - `pnpm run verify:i18n-builtins` / `pnpm run quality:secrets:changed`

## 3. 스크립트 위생 유지 원칙

1. **1회성 패치·개인 경로 금지**: 특정 PR·릴리스에서 한 번 적용하고 끝난 소스 치환 패처나 개인 로컬 경로를 하드코딩한 스크립트는 커밋하지 않는다.
2. **표준 진입점 연결**: 재사용할 검증·운영 CLI는 `package.json` 또는 워크플로에 연결하고, 단독 수동 실행 도구라면 파일 상단 주석에 용도와 실행 명령을 명시한다.
3. **사전 무결성·위생 점검**: 스크립트나 `package.json`, `config/*.json`을 변경한 뒤에는 `pnpm run check:package-scripts-catalog`와 `pnpm run audit:repo-hygiene:check`로 죽은 경로·중복 별칭·고아 패처·껍데기 테스트·미등록 설정 JSON이 없는지 확인한다.
