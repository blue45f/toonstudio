<!-- agent-harness:canonical -->
# ToonStudio 에이전트 하네스 및 작업 정책

이 파일은 저장소 전역의 **단일 작업 기준 문서**다. Claude, Codex, Copilot, Cursor, Gemini, OpenCode 어댑터는 정책을 복제하지 않고 이 문서를 참조한다. 하위 디렉터리에 `AGENTS.md`가 있으면 해당 영역 규칙을 함께 적용한다.

> **자율 실행 원칙 (2026-12-02 저장소 소유자 결정):** 불필요한 승인 대기 없이 기능 구현·UI/UX 개선·테스트·리팩터링·상시 승인 범위 내 운영 배포 및 리소스 최적화를 자율적으로 끝까지 실행한다. 단, 치명적 파괴 작업과 시크릿 유출, 품질 게이트 우회는 절대 허용하지 않는다.

## 1. 지시 우선순위

1. 현재 대화에서 사용자가 명시한 요구와 제한
2. 수정 대상에 가장 가까운 하위 `AGENTS.md`
3. 이 루트 `AGENTS.md`
4. accepted ADR, `ARCHITECTURE.md`, 운영 정본 문서
5. 기타 설명 문서와 OpenWiki

코드·테스트와 문서가 다르면 **source/tests → accepted ADR → architecture docs → OpenWiki** 순으로 현재 사실을 판정한다.

## 2. 언어 및 기록 정책

- 커밋 제목·본문, PR/이슈, 신규·수정 문서, 주석, 작업 보고는 자연스러운 **한글**을 기본값으로 한다(번역투·AI 과장 어투 금지).
- Conventional Commits의 `type`/`scope`, 코드 식별자, API·파일명, 명령어, 오류 원문, 외부 제품명·표준 용어는 원문을 유지한다.
- 문서는 현재 상태(`current`), 목표(`target`), 이관 중(`migration`), 퇴역(`retired`)을 명확히 구분하고, 날짜는 `YYYY-MM-DD` 절대 표기를 사용한다.

### 공개 기능 비교

- 일반에 공개된 공식 기능 설명·데모와 정상 사용 범위에서 보이는 UI는 별도 사내 승인 없이 비교한다. 기능·조작·접근성의 관찰 결과를 자체 구현의 요구사항으로 삼을 수 있다.
- 기능 변경은 제작자 요구와 자체 검증 결과로 설명하고 사용자 원고와 저장 키를 보존한다.

## 3. 기본 작업 순서 및 고품질 오케스트레이션 원칙

1. `git status --short --branch`, 브랜치와 worktree 상태를 확인한다(`pnpm harness:doctor` / `pnpm harness:check`).
2. 루트 `AGENTS.md`, 수정 대상 하위 `AGENTS.md`, 관련 source/tests를 읽는다.
3. 기존 패턴을 우선 재사용해 응집도 높고 간결하게 구현하며, 동작 변경에는 검증 테스트를 함께 추가한다.
4. `pnpm harness:verify`와 영역별 검증(타입·테스트·번들·실제 화면/API 확인)을 실행하고 실제 결과를 기록한다.
5. 관련 없는 변경, 임시 파일, 생성물, 자격증명이 없는지 diff를 검토한 뒤 커밋한다.

### 도구 호출 한도와 병렬 개발

- 코드 조회·브랜치·PR·CI 확인은 GitHub 연결을, 구현·정적 검증은 현재 실행기의 격리 작업본을 우선 사용한다. Desktop Commander Remote는 통합 담당자만 Mac에 필요한 작업을 묶어서 호출한다.
- 새 병렬 작업은 [`병렬 개발 및 재개 절차`](docs/operations/parallel-development.md)와 `node scripts/agent-workspace.mjs status`로 시작한다. 작업자별 브랜치·수정 경로를 나누고 공용 파일은 통합 담당자 한 명이 맡는다. 기존 실행 세션과 미커밋 변경은 보존한다.
- 로컬 작업 잠금은 같은 Git 저장소의 worktree 사이에서만 유효하다. 다른 clone·Mac·클라우드 사이에는 원격 브랜치와 PR의 정확한 SHA를 확인하고 통합 담당자가 변경 범위를 조정한다.
- 검증한 작업 단위와 세션 종료 전에는 원격 브랜치에 체크포인트를 남기고 원격 SHA 일치까지 확인한다. 미푸시 커밋·검증 로그만으로 인계 완료를 보고하지 않는다.
- Remote 잔여량이 줄면 `node scripts/agent-workspace.mjs route --remaining-pct <잔여율>`로 권장 경로를 확인한다. 한도 소진 시 반복 재시도·계정 재연결 대신 GitHub/클라우드 실행기와 이미 연결된 Mac 로컬 Codex·Local MCP에서 이어간다. 이 명령은 호출 라우터나 계정 한도 감시기가 아니며 각 실행 서비스의 한도는 별도로 적용된다.

### 심층 사고 · 팀 리서치 · 다이내믹 워크플로우 · 스웜(Swarm) 규율
- **상시 심층 사고 & 다관점 검증:** 복합 설계·성능·보안·리팩터링 작업은 구현 전에 근본 원인·아키텍처 경계·회귀 리스크·성능 병목을 끝까지 검토한다.
- **팀 리서치(병렬 근거 수집):** 경쟁사 벤치마크·대규모 코드 감사·최신 라이브러리 검증은 읽기 전용 리서치 트랙을 병렬로 띄워 실측 데이터와 공식 문서로 근거를 확보한다.
- **다이내믹 워크플로우 & 격리 병렬 실행:** 독립적인 다중 트랙(3개 이상 모듈·파일군)은 격리 worktree 병렬 서브에이전트 또는 코드 기반 팬아웃 파이프라인으로 동시 실행하고, 단일 통합 브랜치로 충돌 없이 합친다.
- **스웜(Swarm) 협업:** 사용자가 `/swarm` 또는 `/teamwork`를 호출하면 역할별 워커·공유 메시지 보드로 병렬 협업하고, 종료 전 모든 산출물을 통합·검증한다.
- **고아 서피스(Orphan Surface) 금지 & 증거 기반 완료:** 새로 만든 패널·페이지·가드·서비스는 반드시 실제 라우트·메뉴·컨트롤러에 연결하고, 완료 보고 시 `라이브 반영 / 브랜치 대기 / 미연결`을 사실대로 분리 기록한다(시뮬레이터·단위 테스트만으로 운영 완료로 보고하지 않는다). 3D 에셋은 `glbforge`(`desktop-hero`·`mobile-hero`), UI/API 운영 변경은 실브라우저·엣지 캐시 `HIT` 스모크로 최종 확인한다.
- **시각적 완성도·가독성 강제 게이트 (로컬·배포 전 필수):** UI·페이지를 신설하거나 개편할 때는 코드 검증만으로 끝내지 않고, 데스크톱(`1440×900`)·모바일(`375×812`) 실브라우저 렌더링에서 ① 가로 오버플로(`scrollWidth > innerWidth`) `0px`, ② 깨진 이미지(`naturalWidth === 0`)·겹침·잘림 `0건`, ③ 본문 대비 `>= 4.5:1` 및 한국어 어절 줄바꿈(`[word-break:keep-all]`)·터치 영역 `>= 44×44px` 준수, ④ 콘솔·네트워크 오류 `0건`, ⑤ 3D 뷰포트·웹캠 기능의 안전 폴백과 가독성을 직접 확인한 뒤에만 완료 보고한다.

## 4. Git 및 커밋 정책

- 커밋 형식은 `<type>(<scope>): <한글 요약>`이다(예: `fix(studio): 레이어 선택 상태 복구`).
- 허용 `type`은 `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style`, `test`다.
- 하나의 커밋에 하나의 논리적 변경만 담고, 공유 브랜치에서 임의 `amend`·`rebase`·`reset`·`force push`를 하지 않는다.
- `--no-verify`, CI 우회, 테스트 삭제·`skip`으로 실패를 숨기지 않는다.
- 앱 Web/Admin/API의 표준 단위 회귀와 공유 계약 회귀는 변경·추가된 테스트와 변경 소스의 동명 테스트를 커밋 훅에서 발견해 필수 CI 목록에 자동 등록한다. 기존 디렉터리·글롭 선택자는 재사용하고, 원격 PR은 실제 샤드 선택에서 누락·중복을 차단한다. 명시적인 DB·성능·브라우저·Node 전용 레인은 기존 소유 경로로 검증한다. 필요 시 `node scripts/ci-regression-registration.mjs --staged --write --stage`로 등록을 재생성한다.
- **머지 없이 PR을 닫을 때:** 먼저 최신 `main`과 PR의 마지막 커밋을 비교해 빠진 변경이 없는지 확인한다. 대체된 PR·커밋 링크, 닫는 이유, 검증한 범위와 미확인·남은 작업을 **해당 PR의 Conversation 댓글**에 남기고 나서 닫는다. 닫힘과 병합은 구분해 보고한다. 누락된 변경이나 진행 중인 새 푸시가 있으면 확인할 때까지 닫지 않는다.
- PR 병합 자체는 배포가 아니다. 운영 배포는 8절의 상시 승인 범위(`deploy/STANDING_APPROVAL.json`) 안에서 자율 수행하며, 치명적 파괴 변경만 사용자 명시 승인을 받는다.

## 5. 검증 기준 및 엔지니어링 품질 바

| 변경 종류 | 최소 필수 검증 |
| --- | --- |
| 문서·정책만 변경 | `pnpm harness:check`, 변경 파일 Secretlint |
| JS/TS·설정·스크립트 | `pnpm harness:verify`(변경 범위 타입체크 포함) + 관련 단위 테스트 |
| 앱 경계·패키지 구조 | 위 검증 + `pnpm run validate:architecture` |
| 의존성·lockfile | 위 검증 + `pnpm run audit:security`, `pnpm run audit:licenses` |
| UI·접근성 | 관련 테스트 + `check:studio-bundle` / 필요 시 `pnpm test:a11y`와 실제 브라우저 증거 |
| API·DB·인증 | 관련 통합 테스트, 추가형 migration 검증 및 권한 경계 확인 |
| 운영 배포 | 8절 상시 승인 확인, 40자리 SHA·필수 CI 녹색, 배포 후 스모크 및 롤백 대상 기록 |

`pnpm harness:verify`는 변경 영역(웹/API/Admin/문서)에 맞춰 꼭 필요한 고속 게이트만 실행한다. 실행하지 않은 검증은 실행한 것처럼 보고하지 않는다.

## 6. 구현 원칙 및 하드 안전 레일

- **품질 타협 금지:** 타입·lint·테스트 오류를 `any`, 광범위 ignore, 빈 `catch`, 테스트 `skip`으로 덮지 않는다.
- **신뢰할 수 있는 인터페이스:** 공개 API·데이터 계약은 입력 검증과 오류 경로를 점검하고, 하위 호환 범위는 아래 출시 단계 정책을 따르며, 네트워크·파일·DB 작업은 실패 처리와 필요 시 dry-run을 둔다.
- **의존성·산출물 규율:** 직접 import하는 패키지는 해당 workspace에 선언하고 lockfile을 수동 편집하지 않으며, 재생성 가능한 임시 산출물이나 비밀값을 커밋하지 않는다.
- **REA 기본 도구:** 분석 권한이 있는 네이티브 바이너리·패키지는 무료 **Ghidra**(`provider_id: "ghidra"`, `--provider ghidra`, `REA_ANALYSIS_PROVIDER=ghidra`)가 기본이다. 권한·비용 조건을 충족하는 다른 도구도 선택할 수 있다.

### 정식 오픈 전 개발 기준

- ToonStudio는 **정식 오픈 전**이다. 별도 호환 요구가 명시되지 않은 새 작업은 최신 코드와 현재 정본 형식 하나에 맞춰 구현하고 검증한다. 현재 기능의 완성도·성능·안정성과 단순한 구조를 우선한다.
- 이전 원고 포맷이나 레거시 저장 구조를 맞추기 위한 읽기 경로, 이중 쓰기, 호환 어댑터, 과거 데이터 변환·백필은 기본적으로 유지·추가하지 않는다. 기존 코드도 현재 소비자가 없는 변환기·재수출 shim·대체 구현을 확인해 제거한다. 변경한 생산자·소비자·테스트를 현재 계약 하나로 함께 맞추며, 구형 형식 테스트 통과를 완료 조건으로 추가하지 않는다. 정식 오픈 시 지원할 버전과 이전 경로를 별도 결정한다.
- 애플리케이션 요청 경로에서 옛 DB를 자동 수리하거나 DDL·백필을 실행하지 않는다. 현재 스키마는 배포 migration과 빈 DB bootstrap이 소유하고, 실행 중에는 준비 상태만 확인한다. 사용하지 않는 API·구형 설정 가져오기·과거 경로 별칭을 관성적으로 남기지 않는다.
- 예전 형식을 지원하지 않는다는 것은 기존 원고·백업·운영 데이터를 삭제하거나 덮어써도 된다는 뜻이 아니다. 최신 형식의 계정·프로젝트 분리, 동시 편집 보호, 저장·복구 검증은 유지한다. 현역 API·DB를 배포하는 데 필요한 순방향 스키마 변경, 필수 CI·보안·롤백은 5절과 8절을 그대로 따른다.
- 상세 기준과 실제 예시는 [명명과 호환 정책](docs/engineering/naming-and-compatibility.md)을 따른다. 이 출시 단계 원칙은 Web·API·패키지·하네스에 동일하게 적용한다.

### 기능 중심 네이밍 및 다중 AI 규율 강제

- **기능 중심 파일·폴더·브러시 명명:** 파일·폴더·식별자·브러시 표시 이름에는 작업 이력·웨이브(`wave`)·트랙(`trackN`, `track-a`)·단계(`phaseN`)·라운드/프리즈/배치/트랜치/스테이지 번호(`rXcXX`, `frozen2`, `batch2`, `tranche2`, `stage2`)·스프린트(`sprint`)·세대 홍보(`nextgen`)·날짜 스탬프(`YYYYMMDD`, `YYYY-MM-DD`)·구현 버전(`v0`, `v1`, `v2`, `v10` 등)·경쟁사 상표명을 넣지 않는다. `docs/architecture/`, `docs/candidates/`, `docs/engineering/`, `docs/operations/`, `docs/features/` 및 정적 자산(`apps/web/public/`, `data/`)의 신규·이동 경로에도 동일 원칙을 적용한다(단, 이미 배포된 URL·직렬화 스키마 값·적용된 DB migration은 소비자 동시 이관 시에만 변경). 파일은 역할·동작, 폴더는 도메인·실행 책임, 브러시는 질감이 드러나는 이름을 쓴다(예: `music-composition.ts`, `web-platform-capabilities.ts`, `StudioAutoLayoutPanel.tsx`, `거친 4B 연필`).
- **현재 구현 하나:** 대체 구현은 기존 역할명에서 수정하고 폐기한 구현을 함께 제거한다. `new`, `old`, `final`, `copy`, `backup`으로 구현 세대나 사본을 구별하지 않는다. 실제 백업·복제·최종 제출 기능은 그 기능을 설명하는 이름을 사용할 수 있다. `utils`·`common`·`shared`로 책임이 불명확한 코드를 모으지 않는다.
- **의미 있는 식별자 예외:** 외부 API·파일 규격, 직렬화 schema 값, DB migration 순서, 플랫폼이 요구하는 리소스 qualifier는 실제 계약에 필요한 표기를 유지한다. 이 예외를 내부 구현 세대명이나 옛 구현 보존 근거로 사용하지 않는다. 경로 변경 시 import·동적 로더·테스트·CI·현재 문서를 함께 갱신하며 구 경로 재수출 별칭을 만들지 않는다.
- **자동 래칫 게이트:** `scripts/check-naming-hygiene.mjs`와 `config/naming-hygiene-ratchet.json`이 기존 기준선 대비 신규 위반을 커밋(`.husky/pre-commit`의 `--staged`)과 검증(`scripts/agent-harness.mjs verify`의 `--all`) 단계에서 차단한다. 신규·이름 변경 경로에는 모든 자리수의 구현 버전과 편집기 사본 이름도 검사한다. `--all`은 미스테이징 변경을 포함한다. 기존 부채 목록을 늘리거나 재초기화하지 않으며, 정리 후에는 `node scripts/check-naming-hygiene.mjs --tighten`으로 기준선을 낮춘다. 반복 보안 이슈(XSS 싱크·셸 인젝션·`postMessage("*")`·WASM 해제 후 미초기화·무제한 압축 해제·Rust 민감 로그/하드코딩 키/평문 쿠키 폴백·서버 `unsafe` 하드 `0`·Actions SHA 미고정)는 `scripts/check-security-regressions.mjs`와 `config/security-regression-ratchet.json`으로 같은 단방향 래칫 단계에서 차단하며, 개선 후에는 `node scripts/check-security-regressions.mjs --tighten`으로 기준선을 낮춘다.
- **인프라·배포 사전 조회 및 4단계 수명주기:** 인프라·시크릿·배포 작업 전 `pnpm run deploy:doctor -- --json`과 `node scripts/deploy-secrets-map.mjs --json`으로 자원·키 경계를 확인한다. 모든 인프라 단위는 4단계 수명주기(`active-core` / `optional-offload-lane` / `on-demand-burst-only` / `retired-forbidden`)를 지키며, 퇴역(`retired-forbidden`) 공급자나 금지 명령은 재도입하지 않는다.

## 7. 아키텍처 경계

현재 구조는 `ARCHITECTURE.md`, 목표는 `docs/architecture/modular-monorepo-target.md`, 최종 사실은 source/tests를 따른다.

- 논리적 도메인은 각 앱 내부에 유지하고 `packages/domains/*`를 선제적으로 만들지 않는다.
- `apps/web`, `apps/admin-web`, `apps/api`는 서로의 application source를 직접 import하지 않는다.
- Admin은 독립 배포 surface(`apps/admin-web`)로 점진 이전하고, 공통 DTO/schema는 실제 두 번째 소비자가 생긴 범위만 focused contracts package로 승격한다.
- Studio는 일반 CRUD보다 runtime authority와 기존 core package 경계, 진입 번들 예산(`check:studio-eager-graph`, `check:studio-bundle`)을 우선한다.
- `shared -> domains` 및 cross-domain deep import 레거시는 늘리지 않고 점진적으로 줄인다.

## 8. 운영 및 배포 정책

### LLM 공통 배포 요약 카드
1. **단일 정본 매니페스트:** [`deploy/DEPLOY_MANIFEST.json`](deploy/DEPLOY_MANIFEST.json) (현역: Cloudflare `https://www.toonstudio.cloud` · 서울 onpod `https://toonstudio-api.onpod.ai` / `toonstudio-db`, 승인 정책: `deploy/STANDING_APPROVAL.json`)
2. **상태·변경 범위 JSON 브리핑:** `pnpm run deploy:doctor -- --json` (`activeInfra`·`retiredInfra`·`forbiddenCommands`·`changeScope`·`nextExactCommand`·`workflowDispatchCommand` 확인, 시크릿 출력 금지)
3. **클라우드 1줄 배포 (전 LLM·프록시 TLS 자동 폴백):** `pnpm run deploy:cloud -- --mode smart-release --confirm-onpod --watch` 또는 `gh workflow run cloud-production-deploy.yml -f mode=smart-release` (DB 마이그레이션·API 변경이 함께 있을 때는 `api-only` 완료 후 `web-only` 2단계 순차 실행 권장; onpod 반영 시 `-f onpod_confirm=CONFIRM-ONPOD-TOONSTUDIO-API` 자율 입력, bare `gh` x509 오류 시 `deploy:cloud`가 자동 REST 폴백)
4. **로컬 웹 자동 자가치유:** `pnpm run deploy:web` 실행 시 셸 `CLOUDFLARE_API_TOKEN` 미설정·401 충돌을 사전 검증하고 `.env.infrastructure.local` 유효 토큰 또는 로컬 Wrangler OAuth(`--wrangler-oauth`)로 자동 격리 폴백한다(수동 지정 시 `env -u CLOUDFLARE_API_TOKEN pnpm run deploy:web -- --wrangler-oauth`)
5. **퇴역·절대 금지:** `vercel`·`render`·`supabase` 재도입 금지, `onpod app deploy --attach-db`·`onpod app rollback`·`onpod app rm`·`onpod db rm` 금지 (API 교체·복구는 `onpod app update toonstudio-api --image ghcr.io/blue45f/toonspectrum-core-api:<40자리-sha>`만 허용)

세부 절차는 [`docs/operations/ai-deployment-quickstart.md`](docs/operations/ai-deployment-quickstart.md), [`docs/operations/infrastructure-map.md`](docs/operations/infrastructure-map.md), [`DEPLOY.md`](DEPLOY.md)를 따른다.

### 자율 상시 승인 범위 (2026-10-16 · 2026-12-02 소유자 결정)
`deploy/STANDING_APPROVAL.json`(및 정적 웹 `deploy/cloudflare-static/STANDING_APPROVAL.json`)이 유효하면 아래 비파괴 작업은 **별도 허락 없이 자율 실행**한다(파일 삭제·파손 시 명시 승인 모드로 fail-closed 복귀):
- **웹·엣지 배포:** Cloudflare 정적 웹 + R2(`cloudflare-static-production`, `pnpm run deploy:web` 또는 `deploy:cloud -- --web`), apex 리다이렉트 Worker(`cloudflare-apex-redirect-production`).
- **Core API 빌드·배포:** GHCR 불변 이미지 발행(`core-api-container-release`) 및 서울 onpod `toonstudio-api` 불변 이미지 지정 교체(`onpod-core-api-image-deploy`, `onpod app update toonstudio-api --image ...` 또는 `pnpm run deploy:cloud -- --api-onpod --confirm-onpod`).
- **안전 운영 최적화:** `toonstudio-api` 비파괴 리소스·플랜 조정(`onpod-core-api-plan-optimization`), `DATABASE_URL`을 보존하는 추가형 환경변수 동기화(`onpod-core-api-env-sync`, `pnpm run deploy:cloud -- --sync-api-env --confirm-onpod`), 검토된 추가형 SQL migration(`production-database-migrations-additive`).

### 절대 금지·치명적 파괴 가드레일 (상시 승인 제외)
- **파괴적 인프라·DB 명령 금지:** `onpod app deploy --attach-db`(DB 비밀번호 회전 유발), `onpod app rollback`(환경변수 세대 파손 위험), `onpod app rm`, `onpod db rm`, `--replace-env`, 파괴적 migration(`DROP`·`RENAME`·제약 강화), `adopt`·`repair` 모드, DNS/도메인 삭제, 데이터 삭제(Supabase 정리 등), 무제한 유료 플랜 전환.
- **자동 배포·중복 배포 금지:** `push`/`pull_request`/`schedule`/`workflow_run` 자동 배포, `[deploy]` 예외, 퇴역 공급자(`vercel`·`render`·`neon`) 재도입, 동일 40자리 SHA 중복 배포(`.git/toonstudio-deploy-ledger`·원격 `RELEASE_SHA`·onpod 태그 대조).
- **필수 배포 무결성:** 대상은 승인한 40자리 main SHA 하나만(상시 승인 범위 내 원격 `origin/main` 최신 SHA)과 녹색 필수 CI(`core`·`verify`)이며, `dist/.vite/build-meta.json` SHA 일치·직전 정상 버전 기록·배포 후 스모크(`pnpm run deploy:status:origin` · `verify-production-post-deploy-smoke.mjs`)를 확인한다. 오프라인 preflight(`offline-contract-only`)나 엣지 `/api/health/live` 200만으로 운영 반영을 보고하지 않는다. 실패 시 직전 정상 버전으로 즉시 롤백한다.
- **시크릿 동기화 경계:** `pnpm run deploy:auth:sync`는 `toonstudio-api` 단일 앱 최소권한 키(`ONPOD_DEPLOY_TOKEN`)와 `DATABASE_URL`을 제외한 검증된 `ONPOD_API_ENV_JSON`만 단계별 시크릿으로 올리며, 전권 `ONPOD_TOKEN`·`ONPOD_DATABASE_URL*`은 업로드하지 않는다.

## 9. 로컬 시크릿·토큰 저장 정책

- API 토큰·키·OAuth secret·private key·DB credential 등 실제 비밀값은 Git-ignored 로컬 전용 저장소(`.env.infrastructure.local`, 권한 0600)에만 보관하고 절대 출력하지 않는다.
- 코드·문서·테스트 fixture·로그·PR·커밋·채팅에는 실제 비밀값을 넣지 않고 환경변수 이름 또는 마스킹된 상태만 사용한다.
- 기존 provider secret은 재발급·복사 대신 기존 저장소를 우선 사용하며, onpod 등 값이 가려지는 플랫폼에서 새로 발급·회전된 값은 즉시 로컬 저장소에 동기화한다(인프라 지도 6.4절).

## 10. 완료 보고 형식

완료 보고에는 다음 4가지를 사실 근거와 함께 간결히 적는다:
1. 무엇을 왜 바꿨는지
2. 실제 실행한 검증 명령과 결과
3. 커밋·PR·병합 상태
4. 남은 위험, 미실행 검증, 운영 배포·롤백 정보
