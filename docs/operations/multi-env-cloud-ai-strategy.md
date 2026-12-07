# 멀티 클라우드 · 다중 ENV · 무과금 AI 구독 풀 및 모노레포 캐시 전략

- **작성/갱신일:** 2026-12-07
- **기준 상태:** 현재 구현(Current)과 운영 목표(Target)를 구분해 기술하며, 단일 배포 정본은 [`deploy/DEPLOY_MANIFEST.json`](../../deploy/DEPLOY_MANIFEST.json)과 [`deploy/STANDING_APPROVAL.json`](../../deploy/STANDING_APPROVAL.json)을 따른다.

---

## 1. 멀티 클라우드 · 엣지 장애 조치 토폴로지 (Current)

ToonStudio는 현역 허용 공급자(`Cloudflare Static + R2 + Workers AI + D1`, `Seoul onpod toonstudio-api`, `onpod toonstudio-db`, `GCP Cloud Run / Firestore / BigQuery Sandbox`, `Upstash`)만 사용하며, 매니페스트 상 퇴역 공급자는 재도입하지 않는다.

| 계층 | 현역 인프라 | 담당 모듈 / 계약 | 자동 장애 조치 · 안전 경계 |
|---|---|---|---|
| **정적 웹 · 엣지 실드** | Cloudflare Static + R2 | [`deploy/cloudflare-static/edge-api-lane-router.mjs`](../../deploy/cloudflare-static/edge-api-lane-router.mjs)<br>[`deploy/cloudflare-static/edge-cache-coalescer.mjs`](../../deploy/cloudflare-static/edge-cache-coalescer.mjs) | 공개 읽기(`edge-public-read`: 카탈로그·랭킹·탐색)에 정규화 Singleflight(`buildEdgeSingleflightKey`) + SWR + `stale-if-error`(`evaluateStaleIfErrorWindow`) 적용.<br>인증·세션·결제·`/api/health/ready`·`/api/health/capabilities`·인코딩 경로 우회(`%2e`, `%2f`, `//`)는 `private, no-store`로 100% fail-closed 격리. |
| **코어 API · 상태 저장 DB** | Seoul `onpod toonstudio-api` + `toonstudio-db` | [`apps/api/src/modules/health/health.service.ts`](../../apps/api/src/modules/health/health.service.ts) | `checkReadiness()` 5초 성공 캐시 + Singleflight + 비정상 시 캐시 즉시 초기화 + `UPSTASH_COORDINATION_TIMEOUT_MS` 유한 타임아웃(100~5,000ms)으로 지연 고착 차단. |
| **연합 데이터 플레인** | Cloudflare D1 · Turso · GCP Firestore/BigQuery · MotherDuck | [`apps/api/src/platform/federated-data-plane/federated-data-plane-routing.ts`](../../apps/api/src/platform/federated-data-plane/federated-data-plane-routing.ts)<br>[`apps/api/src/platform/federated-data-plane/federated-data-plane-failover.ts`](../../apps/api/src/platform/federated-data-plane/federated-data-plane-failover.ts) | `allowReadFallback: true`(`public-catalog-read`, `analytics-read`)는 `FederatedDataPlaneCircuitBreaker`(지수 백오프 + bounded half-open jitter + 단일 프로브 슬롯)로 복제본·Primary DB 읽기 폴백.<br>`allowReadFallback: false`(인증 `identity-*`, 결제 `commerce-*`, 원장 `critical-ledger-*`, 알림·쓰기)는 복제본·폴백을 금지하고 fail-closed 종료. |
| **분산 조정 · 레이트 리밋** | Upstash Redis | `apps/api/src/platform/adapters/upstash-coordination/` | 프로덕션 인증·분산 제한 시 도달성 검증을 readiness 조건으로 강제. |
| **동적 서비스 · 보조 런타임** | GCP Cloud Run / Firestore | [`scripts/provision-gcp-free-data-plane.mjs`](../../scripts/provision-gcp-free-data-plane.mjs) | `firestore-notifications` 권위 경로 및 `analytics-read`(`bigquery-analytics`) 읽기 풀 연동. |

---

## 2. 다중 ENV (`local` / `preview` / `production`) 검증·정규화 규칙 (Current)

[`scripts/multi-env-dynamic-deploy.mjs`](../../scripts/multi-env-dynamic-deploy.mjs)의 `validateAndNormalizeDeployEnvironment`와 `--env <env> --validate-env` 플래그는 배포 전 환경변수를 시크릿 유출 없이 검증·정규화한다.

1. **환경별 기본 정규화 계약:**
   - `local`: `PUBLIC_SITE_URL=http://127.0.0.1:4173`, `API_ORIGIN=http://127.0.0.1:3001`, `AUTH_RATE_LIMIT_MODE=local`, `FEDERATED_DATA_PLANE_ENABLED=false` (loopback 허용).
   - `preview`: `PUBLIC_SITE_URL=https://preview.toonstudio.cloud`, `API_ORIGIN=https://preview-api.toonstudio.cloud`, `AUTH_RATE_LIMIT_MODE=distributed` (`https://` 강제, loopback·와일드카드 CORS 차단).
   - `production`: `PUBLIC_SITE_URL=https://www.toonstudio.cloud`, `API_ORIGIN=https://toonstudio-api.onpod.ai`, `AUTH_RATE_LIMIT_MODE=distributed` (`https://` 강제, loopback·와일드카드 CORS 차단, `--strict-secrets` 시 `DATABASE_URL`·`CLOUDFLARE_EDGE_ORIGIN_SECRET`·`AUTH_JWT_SECRET`·`UPSTASH_COORDINATION_*` 형식·길이 검증).
2. **시크릿 유출 차단 (Zero Echo):**
   - `VITE_*` / `PUBLIC_*` 변수에 `*SECRET*`, `*TOKEN*`, `*PASSWORD*`, `*DATABASE_URL*`, DB 접속 URI, JWT(`eyJ...`), `Bearer ` 패턴이 들어가면 즉시 `CLIENT_BUNDLE_SECRET_LEAK`로 실패한다.
   - `redactEnvironmentValue`가 모든 민감 키와 자격증명 포함 URL을 `[REDACTED:configured]`로 치환하며, 검증 실패(`valid === false`) 시 `normalizedPublicEnv`는 `null`을 반환해 잘못된 설정이 전파되지 않게 막는다.
   - 로컬 실제 시크릿은 Git-ignored `.env.infrastructure.local`(권한 `0600`)에만 보관한다.

---

## 3. AI 구독 풀 무과금 분배 및 런타임 무료 AI 가중 스케줄링 (Current & Target)

### 3.1 개발·검증 AI 구독 풀 무과금 분산 원칙 (Target / 운영 규율)

종량제 추가 API 과금 없이 이미 보유한 정액 구독 한도 안에서 역할을 분산해 작업 처리량을 극대화한다.

| 구독 풀 | 주력 할당 작업 | 병렬/부하 분산 기준 |
|---|---|---|
| **Google AI Pro/Ultra (Gemini / Antigravity)** | 모노레포 광역 탐색, UI/PDF/브라우저 시각 감사, 다중 파일 리팩터링, 장문 컨텍스트 분석 | 큰 문맥(코드+문서+스크린샷) 기반 설계·대규모 스웜 조율 우선 배정 |
| **Claude Pro/Max (Claude Code)** | 복잡한 도메인 불변식 구현, 타입·보안 경계 감사, 정밀 패치·단위 테스트 설계 | 코어 API 인증/결제/CRDT 아키텍처 변경 및 리뷰 게이트 우선 배정 |
| **ChatGPT / Codex (구독 CLI)** | 독립 워커 슬라이스 구현, 셸·CI·모노레포 스크립트 보강, 내구성 테스트 작성 | 격리 worktree 병렬 작업과 반복 테스트 스위트 생성에 분산 |
| **Grok / xAI** | 2차 관점 반증, 장애 시나리오 브레인스토밍, 단발 요약·카피 점검 | 주력 구독 쿨다운 또는 긴급 대안 아이디어 검증 시 보조 배정 |
| **Cloudflare / onpod** | 정적 웹·엣지 캐시 실드 서빙(`Cloudflare`)과 상태 저장 코어 실행(`onpod`) | 공개 읽기를 엣지로 흡수해 `onpod` CPU/RAM 점유를 최소화 |

- 구독 쿼터 소진 또는 속도 제한 징후가 보이면 작업 성격을 유지한 채 여유 풀로 스웜 워커 모델을 전환(`swarm model`)하고, 추가 종량 과금 키는 비활성화 상태를 유지한다.

### 3.2 제품 런타임 무료 서버 AI 스케줄러 (Current)

- [`apps/api/src/modules/studio-ai/openai-assist/studio-free-ai-weighted-scheduler.ts`](../../apps/api/src/modules/studio-ai/openai-assist/studio-free-ai-weighted-scheduler.ts)와 `studio-free-ai-provider-catalog.ts`가 무료 클라우드 풀(`Cloudflare Workers AI`, `Gemini Free`, `Groq`, `GitHub Models`, `Mistral`, `SambaNova` 등)에 `costGuaranteedZeroUsd: 0`, `paidBillingBlocked: true`를 강제한다.
- 선택 점수는 잔여 쿼터 비율(`0.65`)과 EWMA 응답 속도 점수(`0.35`)의 가중합으로 계산하고, 연속 실패 시 지수 백오프 회로 차단기와 PII 우회 응답 캐시(`StudioFreeAiResponseCache`)로 낭비 호출을 막는다.
- 엣지 라우터는 `/api/studio/ai/*`·`/api/studio-ai/*` 추론 경로를 `edge-ai-assist` 레인으로 격리해 공개 읽기 캐시와 분리한다.

---

## 4. 모노레포 (`pnpm` + `turbo.json`) 병렬 캐시 감사·진단 (Current)

1. **`turbo.json` 최적화 내역:**
   - `globalDependencies`: `pnpm-workspace.yaml`, `.node-version`, `.npmrc`, `tsconfig.json`, `tsconfig.*.json`만 추적해 문서 수정이 전체 워크스페이스 캐시를 깨지 않게 분리했다.
   - `globalPassThroughEnv`: `CI`, `GITHUB_ACTIONS`, `NODE_OPTIONS`, `FORCE_COLOR`, `NO_COLOR`, `TZ`, `LANG`, `LC_ALL`, `TERM`, `PNPM_HOME` 등 비비밀 실행 환경만 통과시켜 시크릿 해시 오염을 방지했다.
   - `build`: `inputs`에서 `**/*.md`와 `src/**/*.test.*`·`src/**/*.spec.*`를 제외하되 `@webtoon-nest/api` 빌드가 참조하는 `$TURBO_ROOT$/scripts/verify-*.mjs`, `stage-api-workspace-runtime*`를 포함했고, `outputs`에서 추적 정적 자산 `public/**`를 제거했다.
   - `typecheck`: `--noEmit` 기반 검사 태스크에 맞춰 `outputs: []`로 불필요한 아티팩트 경고를 없애고 `.md`를 입력에서 제외해 문서 변경 후에도 캐시 HIT가 유지된다.
   - `test`: `passThroughEnv`로 `TEST_DATABASE_URL`, `DATABASE_URL`, `VITEST_*`, `PLAYWRIGHT_*`, `TOONSTUDIO_DEPLOY_ENV`를 안전하게 전달한다(유료 원격 캐시 미사용, 선제적 `packages/domains/*` 생성 금지).
2. **모노레포 진단 명령어:**
   - 캐시 입력/환경변수 드라이런: `pnpm exec turbo run typecheck --filter=@toonstudio/contracts --dry=json`
   - 로컬 캐시 재현 확인: `pnpm exec turbo run typecheck --filter=@toonstudio/contracts` (2회차 `FULL TURBO` HIT)
   - 아키텍처 경계·문서·네이밍 위생 점검: `pnpm run validate:architecture`, `pnpm run validate:documentation`, `node scripts/check-naming-hygiene.mjs --all`
   - 다중 ENV 검증 프리뷰: `node scripts/multi-env-dynamic-deploy.mjs --env production --validate-env --github-matrix`
