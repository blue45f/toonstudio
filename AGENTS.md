<!-- agent-harness:canonical -->
# ToonStudio 에이전트 하네스 및 작업 정책

이 파일은 저장소 전역의 **공통 작업 계약이자 단일 기준 문서**다. Claude, Codex, Copilot,
Cursor, Gemini, OpenCode용 어댑터는 이 문서를 다시 복제하지 않고 반드시 이 문서를 참조한다.
하위 디렉터리에 `AGENTS.md`가 있으면 루트 규칙에 해당 영역의 규칙을 추가 적용한다.

## 1. 지시 우선순위

1. 현재 대화에서 사용자가 명시한 요구와 제한
2. 수정 대상에 가장 가까운 `AGENTS.md`
3. 이 루트 `AGENTS.md`
4. accepted ADR, `ARCHITECTURE.md`, 운영 정책
5. 기타 설명 문서와 OpenWiki

서로 충돌하면 상위 지시를 따르고, 추측으로 충돌을 숨기지 않는다. 코드와 테스트가 문서와 다르면
**source/tests → accepted ADR → architecture docs → OpenWiki** 순서로 현재 사실을 판정한다.

## 2. 언어 및 기록 정책

- 커밋 제목·본문, PR/이슈 제목·본문, 신규·수정 문서, 코드 주석, 작업 결과 보고는 **한글을 기본값**으로 한다.
- Conventional Commits의 `type`과 `scope`, 코드 식별자, API 이름, 파일명, 명령어, 오류 원문,
  외부 제품명과 표준 용어는 원문을 유지한다.
- 외부 자동화, 라이선스, 생성 산출물 등 영어가 필수인 경우만 예외로 하고 이유를 PR에 남긴다.
- 문서는 현재 상태, 목표 상태, 마이그레이션 중 상태, 레거시 예외를 섞지 않고 명시적으로 구분한다.
- 날짜가 필요한 기록은 `오늘`, `최근` 대신 `YYYY-MM-DD` 절대 날짜를 사용한다.

## 3. 기본 작업 순서

1. `git status --short --branch`, 현재 브랜치와 worktree를 확인한다.
2. 이 파일과 수정 대상에 가장 가까운 `AGENTS.md`, 관련 source/tests/ADR을 읽는다.
3. 완료 조건과 검증 명령을 먼저 정하고, 사용자 요청 밖의 리팩터링은 분리한다.
4. 기존 패턴을 우선 재사용하고 가장 작은 응집도 높은 변경으로 구현한다.
5. 동작 변경에는 같은 변경 안에서 테스트 또는 검증 근거를 추가한다.
6. `pnpm harness:verify`와 영역별 검증을 실행하고 실제 결과를 기록한다.
7. 관련 없는 변경, 임시 파일, 생성물, 자격증명이 없는지 마지막으로 diff를 검토한다.

시작 진단은 `pnpm harness:doctor`, 하네스 구조 검증은 `pnpm harness:check`를 사용한다.

## 4. Git 및 커밋 정책

- 기본 형식은 `<type>(<scope>): <한글 요약>`이다. 예: `fix(studio): 레이어 선택 상태 복구`.
- 허용 type은 `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`,
  `style`, `test`다. type과 scope는 소문자 영문으로 유지한다.
- 하나의 커밋에는 하나의 논리적 변경만 담고, 제목은 결과를 명령형으로 설명한다.
- 공유 브랜치에서 임의 amend, rebase, reset, force push를 하지 않는다.
- `--no-verify`, CI 우회, 테스트 삭제·완화로 실패를 숨기지 않는다.
- `main` 직접 작업보다 목적이 드러나는 브랜치와 PR을 사용한다.
- PR 병합 자체는 배포가 아니다. 운영 배포는 `DEPLOY.md`의 상시 승인 범위(저장소 소유자 2026-10-16 결정) 안에서만 매번 승인 없이 수행하며, 범위 밖이거나 파괴적인 변경은 사용자의 명시적 승인이 필요하다.

## 5. 검증 기준

| 변경 종류 | 최소 검증 |
| --- | --- |
| 문서·정책만 변경 | `pnpm harness:check`, 변경 파일 Secretlint |
| JS/TS·설정·스크립트 | `pnpm harness:verify`와 관련 단위 테스트 |
| 앱 경계·패키지 구조 | 위 검증 + `pnpm validate:architecture` |
| 의존성·lockfile | 위 검증 + `pnpm audit:security`, `pnpm audit:licenses` |
| UI·접근성 | 관련 테스트 + 필요 시 `pnpm test:a11y`와 화면 증거 |
| API·DB·인증 | 관련 통합 테스트, migration/rollback 및 권한 경계 확인 |
| 운영 배포 | `DEPLOY.md`의 승인·SHA·롤백 절차 |

`pnpm harness:verify`는 변경 범위에 맞춰 빠른 게이트를 실행한다. 저장소 전체 보증이 필요하면
`pnpm verify:push` 또는 CI를 사용하며, 실행하지 않은 검증은 실행한 것처럼 보고하지 않는다.

## 6. 구현 원칙

- 타입 오류, lint 오류, 테스트 실패를 `any`, 광범위 ignore, 빈 catch, 테스트 skip으로 덮지 않는다.
- 공개 API와 데이터 계약은 입력 검증, 오류 경로, 호환성 영향을 함께 검토한다.
- 직접 import하는 패키지는 해당 workspace에 선언하고 lockfile을 수동 편집하지 않는다.
- 네트워크·파일·DB·브라우저 작업은 실패와 재시도를 명시적으로 처리하고 가능한 경우 dry-run을 둔다.
- 생성 파일과 소스 파일의 권위를 구분하고, 재생성 가능한 임시 산출물을 커밋하지 않는다.
- 사용자 데이터, 토큰, 키, 쿠키, 로컬 `.env` 값을 로그·문서·테스트 fixture에 넣지 않는다.
- REA(`reverse-engineer-anything`)를 통한 네이티브 바이너리·패키지 역공학 시 유료인 Hopper 대신 무료 오픈소스인 **Ghidra**(`provider_id: "ghidra"`, `--provider ghidra`, `REA_ANALYSIS_PROVIDER=ghidra`)를 기본 및 강제 분석 엔진으로 사용한다. MCP `open_binary` 호출 시 `provider_id: "ghidra"`를 명시하고, `hopper` 선택이나 `--install-hopper` 실행은 하지 않는다.

### 기능 중심 네이밍 및 다중 AI 규율 강제

- **기능 중심 파일·폴더·브러시 명명:** 새로 만드는 파일·폴더·식별자·브러시 표시 이름에는 작업 이력·웨이브(`wave`)·트랙(`trackN`)·단계(`phaseN`)·스프린트(`sprint`)·세대 홍보(`nextgen`)·날짜 스탬프(`YYYYMMDD`)·버전 표기(`V1~V9`)·경쟁사 제품 상표명을 넣지 않는다. 대신 역할·동작·질감이 드러나는 직관적인 이름을 사용한다(예: `tile-streaming-budget.ts`, `StudioAutoLayoutPanel.tsx`, `거친 4B 연필`).
- **자동 래칫 게이트 강제:** `scripts/check-naming-hygiene.mjs`와 `config/naming-hygiene-ratchet.json`이 기존 레거시 기준선 대비 신규 위반 1건이라도 늘어나면 커밋(`.husky/pre-commit`의 `--staged`)과 푸시·검증(`scripts/agent-harness.mjs verify`의 `--all`) 단계에서 즉시 차단한다. 레거시 파일을 정리한 뒤에는 `node scripts/check-naming-hygiene.mjs --tighten`으로 기준선을 아래로만 낮춘다.
- **인프라·배포 사전 조회 및 4단계 수명주기:** 인프라·시크릿·배포 작업을 시작하기 전에 `pnpm run deploy:doctor -- --json`과 `node scripts/deploy-secrets-map.mjs --json`으로 현행 자원·키 경계를 먼저 확인한다. 모든 인프라 단위는 4단계 수명주기(`active-core` / `optional-offload-lane` / `on-demand-burst-only` / `retired-forbidden`)를 준수하며, 퇴역(`retired-forbidden`) 공급자나 금지 명령은 재도입하지 않는다.

## 7. 아키텍처 및 OpenWiki 규칙

1. `ARCHITECTURE.md`의 현재 구조
2. `docs/architecture/modular-monorepo-target.md`의 마이그레이션 목표
3. 관련 ADR과 OpenWiki
4. 실제 source와 tests

위 자료를 함께 확인하되 최종 사실 판정은 source/tests 우선순위를 따른다.

- 논리적 도메인은 각 앱 내부에 유지하고 `packages/domains/*`를 선제적으로 만들지 않는다.
- `apps/web`, `apps/admin-web`, `apps/api`는 서로의 application source를 직접 import하지 않는다.
- Admin은 독립 배포 가능한 surface로 점진적으로 이동하며 기능을 한 번에 옮기지 않는다.
- 공통 DTO/schema는 실제 두 번째 소비자가 생긴 범위만 focused contracts package 후보로 승격한다.
- Studio는 일반 page CRUD보다 runtime authority와 기존 Studio core package 경계를 우선한다.
- `shared -> domains`, cross-domain deep import 레거시는 ratchet 증가를 막고 점진적으로 줄인다.
- OpenWiki 문서는 `current`, `migration`, `target`, `legacy exception` 상태를 구분한다.

## 8. 운영 및 배포 정책

### LLM 공통 배포 요약 카드
1. **단일 정본 매니페스트:** [`deploy/DEPLOY_MANIFEST.json`](deploy/DEPLOY_MANIFEST.json) (현역: Cloudflare `https://www.toonstudio.cloud` · 서울 onpod `https://toonstudio-api.onpod.ai` / `toonstudio-db`, 승인 정책: `deploy/STANDING_APPROVAL.json`)
2. **상태·변경 범위 JSON 브리핑:** `pnpm run deploy:doctor -- --json` (`activeInfra`·`retiredInfra`·`forbiddenCommands`·`changeScope`·`nextExactCommand`·`workflowDispatchCommand` 확인, 시크릿 출력 금지)
3. **클라우드 1줄 스마트 배포:** `gh workflow run cloud-production-deploy.yml -f mode=smart-release` (`web-only`·`api-only`·`dry-run` 지원, onpod 반영 시 `-f onpod_confirm=CONFIRM-ONPOD-TOONSTUDIO-API` 필수)
4. **로컬 웹 OAuth 자가치유:** 셸 `CLOUDFLARE_API_TOKEN` 충돌 시 `env -u CLOUDFLARE_API_TOKEN pnpm run deploy:web -- --wrangler-oauth` 실행
5. **퇴역·절대 금지:** `vercel`·`render`·`supabase` 재도입 금지, `onpod app deploy --attach-db`·`onpod app rollback`·`onpod app rm`·`onpod db rm` 금지 (API 교체·복구는 `onpod app update toonstudio-api --image ghcr.io/blue45f/toonspectrum-core-api:<40자리-sha>`만 허용)

이 정책은 이전의 main 자동 배포와 `[deploy]` 예외 지침을 대체한다.
세부 절차는 [`docs/operations/ai-deployment-quickstart.md`](docs/operations/ai-deployment-quickstart.md), `docs/operations/minimum-cost-deployment-policy.md`, `DEPLOY.md`를 따른다.

- 인프라의 위치·자원·비밀값 저장 위치·연결 경로에 대한 **현재 사실**은 [`docs/operations/infrastructure-map.md`](docs/operations/infrastructure-map.md)가 정본 지도다(결정 근거는 `docs/adr/0030-seoul-origin-hybrid-infrastructure.md`). 배포·DB·도메인·비밀값 작업 전에 먼저 읽고, 인프라를 바꾸는 변경은 같은 변경에서 이 지도를 고친다. 이 지도의 onpod 단위는 소유자가 2026-10-22 대화에서 승인했고 2026-10-23 컷오버를 마쳤다. 아직 상시 승인 범위(`deploy/STANDING_APPROVAL.json`) 밖이므로 onpod 앱 이미지 교체·환경변수·DNS·삭제·유료 전환은 지도 3·8절의 승인 항목을 따른다.
- PR 생성·병합·브랜치 정리는 그 자체로 배포가 아니다. 2026-10-16 저장소 소유자 결정으로 `deploy/STANDING_APPROVAL.json`이 유효한 현행 가동 단위(Cloudflare 정적 웹, apex 리다이렉트 Worker, Core API GHCR 컨테이너 이미지 생성; 파일 내 `render-core-api-image-deploy`는 2026-10-23 퇴역 기록이며 `production-database-migrations-additive`도 현행 onpod 단일 소유자 DB에는 미적용)는 매번 명시 승인 없이 수행한다. 배포 시점의 원격 `origin/main` 끝 SHA를 승인 SHA로 간주하고 필수 CI(core·verify) 녹색, 사전 검증 통과, 빌드 산출물(`dist/.vite/build-meta.json`)과 승인 SHA 일치, 롤백 대상 기록, 배포 후 스모크, 동일 SHA 중복 배포 금지(`.git/toonstudio-deploy-ledger` 및 GHCR 태그 중복 차단)를 지킨다. 범위 밖(onpod 앱 이미지 교체, 환경변수·시크릿·도메인·유료 플랜 변경, 파괴적 migration, `adopt`/`repair` 모드, 새 배포 단위)은 사용자의 별도 명시적 승인이 필요하다. 정적 웹은 2026-10-13 결정의 `deploy/cloudflare-static/STANDING_APPROVAL.json`도 계속 유효하며, 파일 삭제·파손 시 명시 승인 방식으로 fail-closed 복귀한다.
- Vercel 런타임·설정·배포 워크플로는 퇴역 상태이며 다시 추가하지 않는다.
- 승인한 40자리 main SHA 하나만 변경된 Cloudflare/onpod 배포 단위에 반영한다. 오프라인 preflight(`offline-contract-only`), 계획 프리뷰 아티팩트, 엣지 `/api/health/live` 200 응답만으로 운영 배포 완료를 보고하지 않는다.
- PR CI, core/verify, 테스트·보안·브랜치 보호는 유지하며 비용을 이유로 우회하지 않는다.
- 정적 웹은 검증된 `dist/`를 Cloudflare Static Assets에 수동 배포(`pnpm run deploy:web` 또는 로컬 `.env`가 없는 클라우드 환경에서는 `production-deploy` Environment가 연결된 수동 `workflow_dispatch` 전용 `.github/workflows/cloud-production-deploy.yml` / `pnpm run deploy:cloud -- --web`)하고, Core API는 `api-container-release`(또는 `cloud-production-deploy.yml`의 `build_api_image`)로 만든 GHCR 이미지를 별도 승인 후 onpod `toonstudio-api`에 이미지 지정 교체(`onpod app update --image` 또는 `pnpm run deploy:cloud -- --api-onpod --confirm-onpod`)로만 반영한다(`--attach-db` 및 `onpod app rollback` 금지, 인프라 지도 6.6절). Render는 2026-10-23 퇴역했다.
- 로컬 `.env.infrastructure.local`의 배포 필수 설정을 GitHub Actions `production-deploy` Environment(main 브랜치 전용)로 주입할 때는 `pnpm run deploy:auth:sync`를 사용하며, 전권 `ONPOD_TOKEN`·`ONPOD_DATABASE_URL*`·퇴역 공급자 키는 업로드하지 않고 `toonstudio-api` 전용 최소권한 키(`ONPOD_DEPLOY_TOKEN`)와 `DATABASE_URL`을 제외한 검증된 맵(`ONPOD_API_ENV_JSON`)만 단계별(step-scoped) 시크릿으로 주입한다.
- 원격 자동 source build, dashboard 자동 재배포, `push`/`pull_request`/`schedule`/`workflow_run` 자동 배포, `[deploy]` 예외, 동일 SHA 중복 배포·자동 재시도는 금지한다.
- Turbo/유료 동시 빌드/유료 러너/플랜 변경/자동 배포 재활성화는 별도 승인이 필요하다.
- 운영 도메인·데이터·환경변수는 단순 병합이나 배포의 일부로 임의 변경하지 않는다. DB migration은 추가형(새 테이블·인덱스·제약)만 `production-database-migrations.yml`의 `apply` 모드로 적용하고, 삭제·이름 변경·제약 강화는 expand/contract 로 나눠 별도 승인을 받는다.
- 실패하면 분석 후 중단하고 기존 정상 배포로의 롤백을 우선 검토한다.
- 결과에는 승인, SHA, 검증, 빌드 위치, 배포 ID/URL, 남은 비용을 구분해 기록한다.

## 9. 로컬 시크릿·토큰 저장 정책

- 사용자가 전달하거나 작업 중 발급·확인된 API 토큰, API 키, OAuth secret, private key, signing key, DB credential 등 실제 비밀값은 필요한 경우 로컬 전용 env/secret store에 즉시 저장하고 작업 중에는 값 자체를 다시 출력하지 않는다.
- ToonStudio 운영 기준의 기본 로컬 저장 위치는 .env.infrastructure.local이다. 민감값은 Git에 기록하지 않으며 해당 파일이 ignore 대상이고 로컬 전용 권한으로 유지되는지 확인한다.
- 코드·문서·테스트 fixture·로그·PR·커밋·채팅 결과에는 실제 비밀값을 넣지 않고 환경변수 이름 또는 마스킹된 상태만 사용한다.
- 이미 존재하는 provider secret은 재발급하거나 다른 저장소로 복사하지 않고 기존 secret store를 우선 사용한다. 값이 없으면 provider console/secret manager에서 발급한다.
- 플랫폼이 값을 읽을 때 가리거나 재발급하는 경우(예: onpod는 주입한 환경변수를 가려서 보여 주고 `--attach-db` 배포가 DB 비밀번호를 새로 발급한다) 로컬 저장소가 유일한 사본이다. 새로 만든 값은 만든 즉시 저장하고, 재발급이 일어나는 절차 뒤에는 같은 저장소로 동기화한다(절차: 인프라 지도 6.4절). 원격에만 있는 값은 삭제·중지 전에 확보 경로를 사용자와 정한다.
- 이 규칙은 향후 사용자가 전달하는 토큰·키값에도 동일하게 적용한다.

## 10. 완료 보고 형식

완료 보고에는 최소한 다음을 포함한다.

- 무엇을 왜 바꿨는지
- 실제 실행한 검증과 결과
- 커밋·PR·병합 상태
- 남은 위험, 실행하지 못한 검증, 배포 여부

불확실한 항목은 사실처럼 단정하지 않는다.
