# ToonStudio 배포 가이드

> **AI·운영자 빠른 진입 정본:** 검증·빌드·배포·상태 확인·롤백의 표준 `deploy:*` 명령과 성공 판정·금지 사항 요약은 [AI·운영자 정본 배포 안내](docs/operations/ai-deployment-quickstart.md)를 먼저 확인합니다.
> 로컬·클라우드 설정 계약과 읽기 전용 preflight: [배포 환경 계약](docs/operations/deployment-environment-contract.md). 현재 onpod와 generic-separated 예제는 서로 다른 프로필이다.
> **2026-09-15 사용자 정책:** 자동 빌드·배포 금지. PR 병합은 배포 승인이 아닙니다.
> 승인한 main SHA의 변경 배포 단위만 각 단위의 승인 범위에 따라 수동 반영합니다.
> 현재 배포 위치는 Cloudflare와 onpod이며 Vercel·Render 런타임은 퇴역했습니다.
> [최소 비용 배포 정책](docs/operations/minimum-cost-deployment-policy.md)이 이전 자동 배포 지침을 대체합니다.

> **2026-10-23 인프라 변경 및 2026-12-02 상시 승인 확대:** Core API는 onpod `toonstudio-api`(서울), PostgreSQL 원장은 onpod `toonstudio-db`로 옮겼고 Render `toonspectrum-core-api`는 삭제했다. 현재 사실·절차는 [인프라 지도](docs/operations/infrastructure-map.md)가 정본이다. 이 문서의 Render·Supabase·과거 Neon 서술은 퇴역 기록이다. 2026-12-02 저장소 소유자 결정으로 onpod Core API 비파괴 이미지 교체·안전 플랜 최적화·비파괴 환경변수 동기화도 상시 승인 범위(`deploy/STANDING_APPROVAL.json`)에 포함됐다.

> 상태: **current** — 2026-12-04 [API 배포 기록](https://github.com/blue45f/toonstudio/actions/runs/47244062674)에서 이미지 `1aa32026d922bf7ead8914059254a2f430b278ae`, 추가형 마이그레이션 20건, API 환경 동기화를 확인했다. 11:04 KST 직접 조회에서 원점·엣지 readiness 200과 기능 상태 11개 `available`, 11:06 KST [읽기 전용 감사](https://github.com/blue45f/toonstudio/actions/runs/47248951197)에서 마이그레이션 154건 적용·미적용 0건을 확인했다. 이 배포의 Cloudflare 웹·apex 작업은 건너뛰었다. 배포 범위와 TLS·제품 검증의 한계는 [인프라 지도 4.1절](docs/operations/infrastructure-map.md#41-api-자원-배분과-지원-종료-후-비용-검토)을 따른다.

기본 운영 권위는 무료 우선으로 분리합니다. Cloudflare Static Assets가 SPA와 정적 카탈로그를
직접 제공하고, 최소 Worker gateway는 API·Socket.IO·OG crawler 경로만 검토된 Core API origin으로
전달합니다. 동적 원장은 onpod PostgreSQL `toonstudio-db`, Core API는 onpod `toonstudio-api`입니다.
Cloudflare Durable Objects는 Studio의 임시 실시간 상태를, R2는 대형 공개 에셋을 담당합니다.
Upstash·B2·Supabase 연동 설정이 저장소에 있다는 사실만으로 해당 서비스가 운영 중임을 뜻하지 않습니다.
Supabase 저장소는 컷오버 기록에서 비활성(`SUPABASE_OBJECT_STORAGE_ENABLED=false`)이며 Neon은 삭제됐습니다.
현재 연결 경로와 구성요소별 상태·롤백은 [인프라 지도](docs/operations/infrastructure-map.md)를 따릅니다.

한 제공자가 다른 제공자의 전체 폴백이 되지는 않습니다. 각 workload는 하나의 authority를 가지며,
동등 계약·quota snapshot·복구 절차가 검증되지 않은 공급자에는 자동으로 쓰지 않습니다.

| 레이어 | 스택 | 기본 호스트 | 배포 산출물 |
| --- | --- | --- | --- |
| 프론트 | Vite + React SPA | Cloudflare Static Assets | `dist/` |
| 카탈로그 | 정적 스냅샷 | Cloudflare Static Assets | `apps/web/public/data/*.json` |
| Edge gateway | Cloudflare Worker | Cloudflare | 동적 경로만 Core API로 전달 |
| Core API | NestJS | onpod `toonstudio-api`(서울, Pro 공개 사양 2 vCPU·4 GB, single·always-on; 2026-12-04 조회) | 인증·ACL·거래·원장 transaction |
| DB | PostgreSQL | onpod `toonstudio-db`(서울, Dev·PG 17; 2026-12-04 구성 조회) | 동적 데이터 + checksum migration 원장 |
| Studio realtime | Durable Objects | Cloudflare | presence·comment invalidation·screen-share signaling |
| 분산 제한/조정 | Redis | Upstash(선택) | auth rate-limit·lease·coordination |
| 대형 공개 에셋 | object storage | Cloudflare R2 | Worker의 `LARGE_ASSETS` binding |
| 선택형 private object storage | 목적별 private buckets | Supabase/R2/B2 연동 구현 | 실제 활성 여부는 인프라 지도와 기능별 설정 확인 |
| 개인 프로젝트 | OPFS/로컬/BYOS | 사용자 기기·저장소 | 운영자 중앙 저장 최소화 |

2026-12-04 11:04 KST에 API의 Pro 상시 가동 구성과 DB의 Dev 플랜·연결 한도 30개를 다시 확인했다. 공개 플랜 JSON의 월 730시간 환산 표시액(2026-12-04 09:11 KST 조회)은 Pro 103,950원, 검토 후보 Standard(1 vCPU·2 GB) 42,525원이다. 이는 비교 기준이며 실제 사용액·청구액·달성한 절감액이 아니다. 단일 앱의 Pro→Standard 축소는 마지막 확인에서 지원 경로를 확정하지 못했으므로 미적용 후보로 유지한다. DB의 공급자 용량 표시 97 GB나 사용률을 논리 DB 크기로 해석하지 않는다. 백업 설정과 실제 복원 성공도 구분한다. 관측 시각·OOM 이력·리소스 조정 조건은 [인프라 지도 4절](docs/operations/infrastructure-map.md#4-onpod-자원-대장)을 따른다.

`render.yaml`은 **퇴역한 Blueprint**이며 현재 운영 배포 명세가 아닙니다. 이 파일은 두 런타임을 정의합니다. `toonspectrum-core-api`는
`API_RUNTIME_ROLE=full`인 동적 HTTP 권위이고, `toonspectrum-studio-live`는 선택형 Socket.IO
폴백입니다. 정적 gateway의 `CORE_API_ORIGIN`은 readiness를 통과한 Core 서비스만 가리켜야 하며,
실시간 전용 origin이나 정적 사이트 자신을 지정하면 안 됩니다.

### 과거 운영 검증 스냅샷 (2026-09-16, 컷오버 이전)

- production DB `0001`~`0058` exact ledger와 runtime capability 검증 완료
- Cloudflare realtime `realtime.toonstudio.cloud` custom hostname/DNS/TLS 활성; `workers.dev`는 독립 canary·rollback으로 유지
- Upstash coordination과 Supabase private buckets 활성
- Google OAuth production callback 수정·검증 완료
- AI provider production secret·budget/failover 값은 다음 승인 배포 반영 대기

## 0. 준비물

- Node 24.16+와 pnpm 11 (`corepack enable` 권장)
- Cloudflare 계정과 수동 배포 권한
- onpod Core API 앱의 승인된 이미지 교체 권한(인프라 지도 3·6.6·8절)
- DB 작업 시 onpod PostgreSQL 접속 권한. 비밀값 위치와 동기화는 인프라 지도 5·6.4절을 따릅니다.
- 소셜 로그인 실연동 시 Google Cloud / Kakao Developers / Naver Developers / GitHub OAuth App

## 1. 로컬 검증

```bash
pnpm install
pnpm catalog:gen
pnpm run verify
```

`pnpm catalog:gen`은 `apps/api/data/catalog.json.gz`를 읽어 `apps/web/public/data/*.json`과 `apps/web/public/data/ranking/*.json`을 만듭니다. 이 산출물은 빌드 시 다시 생성되며, 랭킹 기본 뷰는 `disableLive=true` 스냅샷 산식으로 사전 계산됩니다.

## 2. 정적 웹과 Core API 배포

정적 웹의 현행 진입점은 저장소 루트에서 실행하는 아래 명령 하나입니다. `onpod-current`
프로필로 기존 Core API origin을 선택하고 웹 빌드·정적 에셋 준비·R2 동기화·Worker 배포를
순서대로 수행합니다. Git push나 PR 병합으로 실행되지 않으며, 운영 웹과 공개 에셋을 변경합니다.

```bash
pnpm run deploy:web
```

먼저 저장소 루트에서 `pnpm run deploy:doctor`를 실행합니다. 원격 main SHA, 해당 SHA의 필수 CI, GitHub 배포 환경, 이 컴퓨터의 Wrangler 로그인으로 접근한 Worker 버전·R2 객체 목록의 HTTP 상태가 표시됩니다. 이 조회는 운영 리소스를 변경하지 않습니다.

- 로컬 Wrangler에서 Worker·R2가 모두 200이면 `pnpm run deploy:web:dry-run -- --wrangler-oauth`로 산출물을 점검하고, 아래 배포 조건을 충족한 뒤 `pnpm run deploy:web -- --wrangler-oauth`를 실행합니다. 계정 ID는 셸, 현재 체크아웃의 `.env.infrastructure.local`, 연결된 정본 체크아웃 순으로 찾습니다. 기존 셸 토큰을 갱신하거나 GitHub에 로컬 로그인 정보를 등록할 필요가 없습니다.
- GitHub의 `production-deploy` 환경에 웹 배포 시크릿을 등록한 팀은 `pnpm run deploy:cloud -- --web --watch`를 사용합니다. 요청한 실행의 링크를 즉시 표시하고 해당 실행이 실패하면 명령도 실패로 끝납니다. 연결이 끊겼을 때는 출력된 링크에서 진행 상황을 확인합니다.

명령을 실행하기 전에 아래 조건을 모두 확인합니다. 세부 명령과 성공 판정은
[정본 배포 안내의 5단계](docs/operations/ai-deployment-quickstart.md#2-5단계-정본-진입-명령--성공-판정--금지-사항)에만 모아 둡니다.

- 검토된 clean `main`의 40자리 SHA가 배포 시점 `origin/main` 끝과 같고, 그 SHA의 필수 CI `core`·`verify`가 모두 성공해야 합니다. 로컬 커밋·오프라인 점검만으로 대체하지 않습니다.
- `pnpm run deploy:verify`, 웹 빌드와 번들 검사, `pnpm run deploy:web:dry-run`을 통과해야 합니다. 정적 웹 목적의 환경 점검은 `pnpm run deploy:preflight --operation static-deploy --unit static-worker`입니다. `offline-contract-only`는 원격 권한·배포 완료를 뜻하지 않습니다.
- 인증에는 배포용 `CLOUDFLARE_API_TOKEN`·`CLOUDFLARE_ACCOUNT_ID` 또는 위에서 지정한 로컬 Wrangler 로그인을 사용합니다. 두 경로 모두 `toonspectrum-web` 코드·Static Assets 배포와 `toonspectrum-public-assets` 객체 목록 조회·업로드 권한이 필요합니다. 진단의 HTTP 200은 조회 결과이며 실제 쓰기 결과는 배포 기록에서 확인합니다.
- 직전 정상인 **컷오버 이후** Worker 버전 ID를 기록하고, 동일 SHA의 로컬 배포 원장이 없는지 확인합니다. 배포 후에는 원점 준비성·에지 출처 인증·주요 화면·로그인·제품 투어·Studio 격리 검증을 수행합니다. 실패하면 기록한 정상 Worker 버전으로 복구하고 상태 검증을 다시 수행합니다.

실제 비밀값은 기존 승인된 secret store에서 필요한 세션으로만 주입합니다. 로컬 env·Keychain을
복사하거나 값을 채팅·명령 인자에 쓰지 않습니다. 권한이 없으면 위 명령과 미충족 조건을 전달하고
중단합니다. 이 웹 배포에는 onpod 이미지 교체·DB·DNS·기존 runtime secret 변경이 필요하지 않습니다.

`deploy:web`과 호환 진입점 `cloudflare:static:deploy`는 같은
`scripts/deploy-cloudflare-static.mjs`를 사용합니다. 기존 CI·하네스의 호환 스크립트 이름은
유지하며, 현재 운영 안내에는 프로필을 포함하는 `deploy:*` 이름을 사용합니다. 배포 스크립트는
다음 조건이 맞지 않으면 빌드·R2 동기화·Worker 배포 전에 중단합니다.

- `TOONSPECTRUM_MANUAL_DEPLOY_APPROVAL=cloudflare-static-production` — 사용자의 별도 명시적 승인 뒤에만 설정합니다. 상시 승인 파일(`deploy/cloudflare-static/STANDING_APPROVAL.json`)이 유효하면 이 변수 없이 배포합니다.
- 수동 승인 방식을 쓸 때 `TOONSPECTRUM_APPROVED_MAIN_SHA`는 사용자가 승인한 `main` 커밋의 **소문자 40자리 16진수** SHA입니다.
  `$(git rev-parse HEAD)`로 자동 채우면 승인 절차가 의미를 잃으므로 승인된 값을 그대로 입력합니다.
- 현재 브랜치가 `main`입니다.
- 작업 트리가 깨끗합니다(`git status --porcelain`이 비어 있음).
- 수동 승인 방식에서는 `git rev-parse HEAD`가 `TOONSPECTRUM_APPROVED_MAIN_SHA`와 같습니다. 상시 승인 방식에서도 위의 원격 `origin/main`·CI 확인은 생략하지 않습니다.
- `--skip-build`로 사전 빌드 산출물을 재사용할 때는 `dist/.vite/build-meta.json`의 `gitSha`가 현재 `HEAD`와 정확히 일치해야 합니다(구버전 `dist/` 배포 차단).
- 로컬 배포 원장(`.git/toonstudio-deploy-ledger/cloudflare-static/<sha>.json`)에 동일 SHA 완료 기록이 없어야 하며, 배포 시 Worker 변수 `RELEASE_SHA`에 승인된 40자리 SHA를 함께 바인딩합니다.

### 2.1 로컬 `.env`가 없는 클라우드 환경에서의 배포 (GitHub Actions 연동, 2026-11-16)

Codex Cloud, GitHub Codespaces, 원격 컨테이너, 모바일/웹 브라우저처럼 `.env.infrastructure.local`과 macOS Keychain Wrangler 로그인이 없는 클라우드 환경에서도 동일하게 배포할 수 있도록, 로컬 설정을 GitHub Actions `production-deploy` Environment(`main` 브랜치 전용)에 주입해 재사용합니다. 자동 배포(`push`·`pull_request`·`schedule`·`workflow_run`)는 계속 금지되며, 수동 `workflow_dispatch` 전용 정본 워크플로([`cloud-production-deploy.yml`](.github/workflows/cloud-production-deploy.yml))만 허용됩니다.

```bash
# [로컬 PC 1회 준비] 앱 전용 onpod 키 발급 + 로컬 env 설정들을 GitHub `production-deploy` Environment에 주입 (비밀값 미출력)
pnpm run deploy:auth -- --provision-onpod-key
pnpm run deploy:auth:sync

# Cloudflare 정적 웹·R2 클라우드 배포용 API 토큰 최초 1회 등록 (표준 입력으로 전달)
pnpm run deploy:auth -- --set-cloudflare-token --sync-github

# [로컬 env가 없는 아무 클라우드 환경에서 실행]
pnpm run deploy:cloud -- --status                           # origin/main SHA, 필수 CI(core·verify), 시크릿 준비 상태 + 변경 영역 진단
pnpm run deploy:cloud -- --smart --watch                    # 변경 영역(web/api/apex)만 자동 선별 배포 (무변경 단위 안전 건너뛰기)
pnpm run deploy:cloud -- --dry-run                          # 운영 미변경 클라우드 빌드·드라이런 실행
pnpm run deploy:cloud -- --web --watch                      # Cloudflare 정적 웹 + R2 배포 (상시 승인 범위)
pnpm run deploy:cloud -- --api-image --watch                # Core API 불변 GHCR 이미지 발행 (상시 승인 범위)
pnpm run deploy:cloud -- --api-onpod --confirm-onpod        # 서울 onpod(toonstudio-api) 이미지 교체 (2026-12-02 상시 승인, 안전 확인 문구 입력)
pnpm run deploy:cloud -- --sync-api-env --confirm-onpod     # ONPOD_API_ENV_JSON을 onpod에 반영 (2026-12-02 상시 승인, DATABASE_URL 보존)
```

- `2026-11-22` 보강: `scripts/lib/deploy-change-scope.mjs` 기반 `--smart` 선별 실행, `scripts/lib/deploy-preflight-drift.mjs` 드리프트 점검(마이그레이션 매니페스트·상시 승인·`build-meta.json`·env 키 존재 여부), `node scripts/verify-production-post-deploy-smoke.mjs` 배포 직후 스모크·안전 롤백 명령 안내 가드를 함께 지원합니다.
- 정본 `deploy:cloud -- --api-onpod --confirm-onpod` 경로는 이미지 교체 전에 추가형 DB 마이그레이션을 검사하고 필요한 항목을 적용한다. API 환경 동기화 전용 경로도 같은 마이그레이션 검사·필요 적용을 수행한다. `api-only`는 DB 무변경을 뜻하지 않는다. API 환경 동기화는 별도 선택이며, `--sync-api-env` 또는 workflow 입력 `sync_api_env_onpod=true`를 선택한 실행은 그 변경도 기록한다.
- 운영 읽기 전용 감사는 수동 `onpod-admin-readonly-audit.yml`에 현재 main의 정확한 `release_sha`를 전달한다. Pro 같은 실행 중인 단일 상시 가동 유료 앱은 `allow_paid_running_app=true`를 명시해야 하며 기본값은 `false`다. 이 허용은 재기동·플랜 변경·DB 변경을 포함하지 않는다([인프라 지도 6.5절](docs/operations/infrastructure-map.md#65-배포-확인)).

보안·비용 경계:
- 전권 `ONPOD_TOKEN`, `ONPOD_DATABASE_URL*`, 퇴역 공급자 키, 개발용 `VITE_*` 비밀은 GitHub에 업로드하지 않으며 `toonstudio-api` 단일 앱 범위·90일 만료 키(`ONPOD_DEPLOY_TOKEN`)와 `DATABASE_URL`을 제외한 검증된 `ONPOD_API_ENV_JSON`만 `gh secret set`(표준 입력 파이프)으로 등록합니다.
- 모든 시크릿은 잡 전체 `env`나 `pnpm install` 단계에 노출하지 않고 실제 사용하는 단계(`step.env`)에만 전달합니다(`scripts/workflow-secret-scope.test.mjs`).
- 3.5 GB 규모의 `dist/` 전체를 GitHub 아티팩트 스토리지에 올리지 않고 단일 잡 안에서 빌드·검증·배포를 마쳐 아티팩트 과금 위험을 차단하며, 원격 활성 Worker `RELEASE_SHA` 및 onpod 실행 이미지 태그를 대조해 동일 SHA 중복 배포를 자동 차단합니다.

### 상시 승인 모드 (2026-10-13 저장소 소유자 결정)

매 릴리스 명시적 승인 없이 배포할 수 있다. `deploy/cloudflare-static/STANDING_APPROVAL.json`의
`scope`가 `cloudflare-static-production`이면 HEAD를 승인 SHA로 간주하고, 적용 사실과 HEAD SHA를
배포 로그에 남긴다. `main`·깨끗한 작업 트리·헤더/에셋 검증 게이트는 그대로 유지된다. 파일이
없거나 JSON·scope가 깨지면 기존 명시 승인 방식으로 fail-closed 복귀한다. 상시 승인을 거두려면
파일을 삭제하면 된다.

### 상시 승인 범위 확대 (2026-10-16 · 2026-12-02 저장소 소유자 결정)

"허락 없이 필요한 배포·최적화를 자율적으로 진행할 수 있게 해 달라"는 저장소 소유자 결정(2026-10-16 최초 도입, 2026-12-02 서울 onpod 비파괴 운영 확대)에 따라 `deploy/STANDING_APPROVAL.json`의 `scopes`에 적힌 배포 단위는 매 릴리스 별도 승인 대기 없이 자율 실행한다. 이 파일이 없거나 JSON이 깨지면 모든 단위가 명시 승인 방식으로 fail-closed 복귀하고, 상시 승인을 거두려면 파일을 삭제하면 된다. 퇴역한 Render(`render-core-api-image-deploy`)는 2026-12-02 목록에서 제거했다.

| scope | 배포 단위와 절차 | 롤백 |
| --- | --- | --- |
| `cloudflare-static-production` | 위 "정적 웹" 절차(`pnpm run deploy:web` 또는 `pnpm run deploy:cloud -- --web --watch`) | 컷오버 이후 직전 Worker 버전으로 `wrangler versions deploy` |
| `cloudflare-apex-redirect-production` | `pnpm run verify:cloudflare-apex-redirect` 통과 후 `wrangler versions upload` → `wrangler versions deploy <version-id>@100 --yes` (`deploy/cloudflare-apex-redirect/README.md`) | 직전 Worker 버전 |
| `core-api-container-release` | `api-container-release.yml` 또는 `cloud-production-deploy.yml`에 `origin/main` 끝의 40자리 SHA를 넣어 GHCR 이미지(`ghcr.io/blue45f/toonspectrum-core-api:<sha>`)를 1회 발행한다 | 해당 없음(불변 이미지 생성) |
| `onpod-core-api-image-deploy` | 서울 onpod `toonstudio-api`에 검증된 불변 GHCR 이미지를 이미지 지정 교체(`onpod app update toonstudio-api --image ghcr.io/blue45f/toonspectrum-core-api:<40자리-sha>` 또는 `pnpm run deploy:cloud -- --api-onpod --confirm-onpod --watch`). `--confirm-onpod` / `CONFIRM-ONPOD-TOONSTUDIO-API`는 실수 방지 안전 확인 문구로 상시 승인 범위 내에서 자율 입력한다. **`--attach-db`, `onpod app rollback`, `onpod app rm`, `onpod db rm`은 절대 금지** | 직전 정상 이미지 SHA로 같은 `onpod app update toonstudio-api --image` 명령 실행 |
| `onpod-core-api-plan-optimization` | `toonstudio-api` 메모리·컴퓨트 병목 해소를 위한 비파괴 플랜·리소스 조정. 실제 사용량·목표 용량·예산과 공급자가 지원하는 동일 앱 변경 경로를 먼저 확인한다. 단일 앱 Pro→Standard는 지원 미확인 상태이며 파괴적 재생성(`--attach-db`·`rm`)으로 우회하지 않는다 | 공급자가 지원하는 이전 플랜 복귀 경로를 변경 전에 확인한다. 이미지 복구가 플랜 복구를 보장하지 않는다 |
| `onpod-core-api-env-sync` | 검증된 비파괴 런타임 환경변수 추가·동기화(`pnpm run deploy:cloud -- --sync-api-env --confirm-onpod` 또는 `onpod app env set`). **`DATABASE_URL` 덮어쓰기 및 `--replace-env` 전체 초기화 금지** | 직전 정상 키 값으로 개별 `onpod app env set` 복구 |
| `production-database-migrations-additive` | 추가형 SQL migration만 적용(새 테이블·인덱스·제약·트리거). 삭제·이름 변경·제약 강화 등 파괴적 migration과 `adopt`·`repair` 모드는 제외 | 추가형이라 구 runtime과 호환되며, 되돌림이 필요하면 별도 롤백 SQL 검토 |

> 주의: 과거 Neon·분리 역할 전제 워크플로(`production-database-migrations.yml`)는 현행 onpod 단일 소유자 DB에 그대로 실행하지 않는다(인프라 지도 7.2·8절). onpod DB 스키마 적용은 검토된 추가형 SQL 절차만 따른다.

상시 승인 단위의 공통 실행 조건과 순서는 다음과 같다.

1. 대상은 배포 시점 `origin/main` 끝의 40자리 SHA 하나이며 필수 CI(`core`·`verify`)가 그 SHA에서 녹색이어야 한다. 같은 SHA의 중복 배포·자동 재시도는 하지 않는다.
2. 순서는 추가형 migration(해당 시 SQL 검증) → Core API 불변 GHCR 이미지 발행 → 서울 onpod `toonstudio-api` 이미지 지정 교체 → 정적 웹(`toonspectrum-web`) → apex Worker이며, 배포 단위 사이에 `pnpm run deploy:status:origin`·`verify-production-post-deploy-smoke.mjs` 스모크를 확인한다.
3. 직전 정상 버전(컷오버 `8d9e24ee` 이후 Worker 버전 ID, 직전 `toonstudio-api` 이미지 SHA)을 배포 전에 기록하고, 스모크가 실패하면 즉시 그 버전으로 되돌린다.
4. **치명적 파괴 작업은 여전히 금지·별도 승인 대상**이다: `onpod app deploy --attach-db`, `onpod app rollback`, `onpod app rm`, `onpod db rm`, `--replace-env`, 파괴적 DB migration(`DROP`·`RENAME`·제약 강화), `adopt`·`repair` 모드, DNS/도메인 변경, 데이터 삭제(Supabase 정리 등), 무제한 유료 플랜 전환.
5. GitHub 환경 보호 설정은 저장소 소유자 통제 아래 그대로 유지한다. 안전 확인 문구(`CONFIRM-ONPOD-TOONSTUDIO-API`, 추가형 migration의 `NO-STUDIO-WRITERS`)는 상시 승인 범위 내에서 실수 방지 확인 절차로 자율 입력하고 배포 기록에 남긴다.
6. 결과에는 적용된 상시 승인 scope, 40자리 SHA, 검증 결과, 배포 ID/URL, 롤백 대상을 구분해 기록한다.

Core API의 환경변수 이름과 계약은 `config/env/production.env.example`을 참조하고, onpod 주입·저장 위치는
인프라 지도 5·6.3절을 따릅니다. 예제는 활성 기능이나 실제 키의 유효성을 증명하지 않습니다. `CORE_API_ORIGIN`은
credential, path, query가 없는 별도 HTTPS origin이어야 하며 readiness와 origin provenance 검사를 통과해야 합니다.
상시 플랫폼 헬스체크는 DB를 깨우지 않는 `/api/health/live`만 사용합니다. DB·스키마를 확인하는
`/api/health/ready`는 수동 릴리스 게이트와 배포 후 점검에서만 호출하여 DB를 불필요하게 깨우거나 무료 한도를
소모하지 않습니다. 이 규칙은 과거 Neon Free의 scale-to-zero와 월간 CU-hour 한도를 기준으로 정했고, 현재
`render.yaml`도 같은 정책으로 `/api/health/live`만 상시 probe로 씁니다.
프런트의 상대경로 `/api/...`는 Cloudflare gateway를 통해 동일 origin 경험을 유지합니다.
`/market/library`, `/market/publish` 같은 SPA 화면은 Worker를 실행하지 않고 Static Assets가
처리하며, `/market`, `/market/browse`, `/market/resource/:id`의 crawler HTML만 OG endpoint로 갑니다.

## 3. OAuth 콜백

운영 정본은 `https://www.toonstudio.cloud`입니다. 아래 값을 Core API 환경변수와 각 OAuth
콘솔에 동일하게 등록합니다.

```env
OAUTH_REDIRECT_BASE_URL=https://www.toonstudio.cloud
WEB_APP_BASE_URL=https://www.toonstudio.cloud
```

콘솔 등록 URI:

- Google: `https://www.toonstudio.cloud/api/auth/oauth/google/callback`
- Kakao: `https://www.toonstudio.cloud/api/auth/oauth/kakao/callback`
- Naver: `https://www.toonstudio.cloud/api/auth/oauth/naver/callback`
- GitHub: `https://www.toonstudio.cloud/api/auth/oauth/github/callback`

Google Identity Services의 승인된 JavaScript origin에는
`https://www.toonstudio.cloud`를 등록합니다. apex는 앱 실행 전에 정본으로 308
리다이렉트하므로 OAuth 기준 URL은 www 하나로 유지합니다.

카카오는 REST API 키와 client secret, 네이버는 로그인 애플리케이션의 Client ID/Secret,
GitHub는 OAuth App의 Client ID/Secret을 Core API에 주입합니다. 자세한 콘솔 신청·동의항목·
검증 절차는 [`docs/social-login-provider-setup.md`](docs/social-login-provider-setup.md)를 따릅니다.
운영에서 자격 증명이 없는 카카오·네이버·GitHub 공급자는 로그인 화면에서 숨기며,
데모 로그인은 비운영 환경에서 명시적으로 활성화한 경우에만 노출합니다.

## 4. 데이터 갱신

기본 사용자 경로는 검토된 정적 카탈로그입니다. 배포된 API와 GitHub Actions에는 크롤 실행 경로가
없으며, 데이터는 아래 수동 절차로만 바뀝니다.

1. 로컬에서 플랫폼별 robots.txt·이용약관·API 정책·호출량 제한을 확인한다.
2. `pnpm catalog:update:manual`을 실행해 수집 결과를 기존 `apps/api/data/catalog.json.gz`에 병합하고
   `apps/web/public/data/*.json`을 다시 만든다.
3. `git diff --stat`과 작품 수·플랫폼별 건수·샘플 상세를 검토한다. 관련 정보가 필요하면
   `pnpm related:update:manual`도 별도로 실행한다.
4. 검토된 파일만 커밋하고 Cloudflare 정적 배포와 API 재배포에 포함한다.

운영 서버는 번들된 gz 파일을 부팅 시 한 번 읽습니다. 실행 중 파일 교체, DB 스냅샷 갱신,
`/api/catalog/ingest/*` 또는 `/api/catalog/refresh` 호출로 반영하는 경로는 없습니다.

## 5. 배포 후 점검

- 제품 투어 Remotion 게이트(정적 웹 배포 시): `docs/operations/product-tour-remotion-release-gate.md`의
  G5-1·G5-2를 배포 직후 실행한다 — `node scripts/verify-product-tour-live.mjs`로 Remotion 재생
  (MP4 폴백 아님)·내레이션·자막·챕터를 확인하고 결과를 기록한다. 청크 단일 인스턴스(G5-3)는
  CI core 잡이 빌드 직후에 본다.
- 프론트 도메인 접속 → 홈/검색/랭킹이 로드되는지 확인.
- `GET https://<domain>/api/auth/providers`가 200인지 확인.
- `GET https://<domain>/api/ranking?axis=popular&period=daily&limit=5`가 `meta.source="formula-api"`와 스냅샷 산식 fallback reason을 반환하는지 확인.
- 표지 프록시(`/api/cover?u=...`)가 이미지를 반환하거나 안전하게 폴백하는지 확인.
- 로그인/리뷰/커뮤니티 기능이 DB 연결로 동작하는지 확인.
- 에지 출처 인증 확인: `GET https://<domain>/api/health/capabilities` 응답의 `edgeOriginAuth`가 `enforced`인지 확인합니다.
  `disabled`이면 Core API 원본이 Cloudflare 게이트웨이를 거치지 않은 직접 요청도 모두 처리합니다. 이때는 승인된 절차에 따라 Core API의
  `CLOUDFLARE_EDGE_ORIGIN_SECRET`(앞뒤 공백 없는 32바이트 이상)과 게이트웨이 Worker의 `CORE_ORIGIN_SECRET`을 같은 값으로 설정하고
  해당 runtime을 수동 재배포합니다(값은 출력하지 않습니다). 원본 주소로 직접 `GET /api/auth/providers`를 보내 HTTP 403
  (`Trusted edge origin is required`)인지도 확인합니다. 서버 시작 로그의 "에지 출처 인증이 꺼져 있습니다" 경고가 같은 상태를 알립니다.
  규칙과 상태 응답 노출 결정은 [`docs/operations/production-environment.md`](docs/operations/production-environment.md#에지-출처-인증)를 따릅니다.

## 6. Studio 실시간 권위와 선택형 Socket.IO 폴백

현재 가동 기록은 인프라 지도를 우선합니다. 아래 별도 Render runtime·분리 역할 DB·Blueprint 절차는 **legacy exception**(컷오버 이전 구성 또는 선택형 설계)이며 현재 운영 배포를 증명하지 않습니다. `toonspectrum-studio-live`는 지도 기준 생성된 적이 없습니다. 보안·권한 검증 계약은 보존하되 이 절의 Render·DB 명령을 onpod에 그대로 적용하지 않습니다.

현재 ephemeral realtime production 정본은 Cloudflare Durable Objects의
`realtime.toonstudio.cloud` custom domain입니다. `workers.dev` origin은 독립 canary와
rollback 확인용으로 계속 활성화하며, 둘 중 어느 경로도 영구 작품 원장으로 사용하지 않습니다.
Cloudflare는 presence, comment invalidation, screen-share signaling을
역할별 ticket으로 처리하며 raster pixel, 작품 ACL, 음성 media 권위가 아닙니다.

로그인한 사용자가 저장된 작품을 다시 편집하고 서버에 저장하려면 CRDT 변경을 영속 저장하는
Socket.IO 권위 서버가 필요합니다. Cloudflare presence나 local/P2P 전달은 이 저장 확인을
대신하지 않습니다. 컷오버 이전의 별도 장기 실행 Nest 설계는 Render runtime을 대상으로 했습니다. 이 경로는
Cloudflare 권위를 자동으로 바꾸거나 저장 확인을 생략하지 않습니다.

`render.yaml`의 Nest 프로세스는 전체 모듈 그래프를 재사용하지만
`API_RUNTIME_ROLE=studio-live`가 공개 표면을 다음으로 제한합니다.

- `GET /api/health/live`, `GET /api/health/ready`: 운영 probe
- `/socket.io`: Studio 실시간 협업 연결
- 그 밖의 `/api/*`: 일반 API로 처리하지 않음

`toonspectrum-core-api`는 일반 HTTP 권위이고 `toonspectrum-studio-live`는 Socket.IO 전용입니다.
Cloudflare의 `CORE_API_ORIGIN`은 전자를, 선택적인 `REALTIME_API_ORIGIN` 또는 프런트의
`VITE_STUDIO_LIVE_ORIGIN`은 후자를 가리킵니다. 두 runtime role을 서로 바꾸거나 하나의 무료
인스턴스에 이중 권위로 합치지 않습니다.

### 실시간 협업 Socket.IO를 별도 장기 실행 서버에 배포할 때

Core API와 실시간 runtime은 서로 다른 역할을 유지합니다.
실시간 협업만 별도 Render/Fly 등 승인된 장기 실행 Nest 서버로 보낼 수 있도록 프런트 빌드에
별도 origin을 지정합니다. SPA의 일반 HTTP API는 Cloudflare gateway가 Render Core API로 전달합니다.

```env
# Vite 빌드 시 공개되는 값 — 경로가 아닌 https origin
VITE_STUDIO_LIVE_ORIGIN=https://realtime.toonstudio.cloud

# 장기 실행 Nest 서버의 비공개 환경변수
STUDIO_LIVE_CLUSTER_ADAPTER=postgres
STUDIO_LIVE_POSTGRES_URL=postgresql://USER:PASSWORD@DIRECT_HOST/toonstudio?sslmode=verify-full&channel_binding=require
STUDIO_LIVE_POSTGRES_POOL_MAX=2
API_CORS_ALLOWED_ORIGINS=https://www.toonstudio.cloud,https://toonstudio.cloud

# 검증된 원형 펜 래스터 CRDT 파일럿 — 프런트/서버를 같은 릴리스에서 함께 활성화
VITE_STUDIO_RASTER_CRDT_AUTO_PUBLICATION=verified-renderer-handoff-v1
STUDIO_RASTER_ASSET_ADMISSION=verified-renderer-handoff-v1
```

프로세스를 트래픽에 연결하기 전에 numbered SQL migration 전체를
`scripts/production-database-migrations.manifest` 순서로 적용해야 합니다. `0023`의
`toonspectrum_ops.deployment_migration` 원장은 각 파일의 SHA-256 checksum과 적용 상태를 보존해
이미 적용한 과거 constraint/index migration을 다음 release에서 다시 실행하지 않습니다. 운영 DB의
기본 경로는
[production-database-migrations.yml](.github/workflows/production-database-migrations.yml)
수동 실행입니다. 저장소 `production-database` Environment에 required reviewer와
`PRODUCTION_DATABASE_DIRECT_URL` secret, `PRODUCTION_RUNTIME_DATABASE_ROLE` variable을 설정하고,
검토한 정확한 40자리 release SHA와 확인 문구를 입력합니다. direct URL의 사용자는 DDL 전용
migrator이고 variable은 Render 앱이 실제 사용하는 별도 최소권한 PostgreSQL role입니다.
두 role이 같거나 runtime role이 migrator를 상속하면 runner가 DDL 전에 거부합니다. runtime
role은 `LOGIN`, 현재 DB `CONNECT`, `public` schema `USAGE`가 있어야 하며 superuser/CREATEROLE이면
안 됩니다. CREATEDB/REPLICATION/BYPASSRLS 같은 elevated role flag도 허용하지 않습니다.

secret은 credentialed direct endpoint여야 하며 query에는
`sslmode=verify-full&channel_binding=require`만 허용합니다. URL parser는 protocol·authority·
canonical effective hostname을 확인하고, pooler/pgbouncer hostname 및 `host`, `hostaddr`,
`service`, `port`, `user`, `dbname`, `options` 같은 libpq override를 거부합니다. DB secret은
checkout/action이 아니라 URL 검증·migration·capability 검증 step에만 주입됩니다.
runner는 runtime role에서 `toonspectrum_ops` schema와 ledger/lock table의 모든 권한을 회수하고,
최종 verifier는 runtime role이 해당 객체의 owner가 아니며 `USAGE`/`CREATE` 및
`SELECT`/`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`REFERENCES`/`TRIGGER` 권한을 갖지 않는지
구조적으로 재확인합니다.

이 검사는 ops 원장을 앱에서 격리하는 release boundary이며 product DML 권한을 자동으로
과다 부여하지 않습니다. 인프라 준비 단계에서 runtime role에 현재 API가 사용하는 public
relation/sequence의 필요한 `SELECT`/`INSERT`/`UPDATE`/`DELETE`만 별도 GRANT하고, 실제 runtime
`DATABASE_URL` 세션의 `SELECT current_user`가 `PRODUCTION_RUNTIME_DATABASE_ROLE`과 exact
match하는지 required reviewer가 먼저 확인해야 합니다. dummy role 이름으로 ops ACL gate를
대리 통과시키면 안 됩니다. 이어서 같은 runtime 연결로 `/api/health/ready`, 로그인, 저장, 협업,
댓글, Marketplace publish canary를 통과시켜야 합니다. 이 identity+DML canary가 끝나지 않으면
migration이 성공해도 runtime release는 승인하지 않습니다.

workflow mode는 다음처럼 분리됩니다.

- `adopt` + `ADOPT-TOONSPECTRUM-MIGRATION-HISTORY`: 기존 무원장 DB가 reviewed production
  baseline인 0019까지 실제 도달했는지 relation·constraint/index·0017 cutover marker로 먼저
  증명합니다. 증명된 0001~0019는 SQL을 재실행하지 않고 exact checksum과 `adopted` provenance를
  기록하며, 0020~0022와 0024~0025를 genuine pending으로 실행하고 0023 bootstrap을 기록합니다.
- `apply` + `APPLY-TOONSPECTRUM-PRODUCTION-MIGRATIONS`: 원장 이후 새 pending migration만
  실행합니다. 과거 migration은 checksum만 확인하고 건너뜁니다.
- `repair` + `REPAIR-TOONSPECTRUM-MIGRATION-STATE`: 원인을 확인한 운영자가 중단된
  `applying`/`failed` 상태와 stale runner lock을 명시적으로 복구할 때만 사용합니다. 원장이
  없거나 누락된 history/pending row에는 사용할 수 없으므로 adoption/apply의 우회 경로가
  아닙니다. durable lock이 있으면 DB 원장에서 확인한 exact 64자리 `ownerToken`을
  `stale_lock_owner_token` input으로 함께 전달해야 하며, DB 획득 시각이 60분 이상 지난 lock만
  같은 token을 조건으로 원자적 compare-and-delete합니다. 신선한 lock이나 token 불일치는
  fail-closed입니다.

workflow는 production DDL concurrency를 1로 고정하고 manifest가 모든 numbered migration과
정확히 일치하는지 확인합니다. 끝에서는 현재 API health-readiness가 요구하는 relation 전체,
comment reanchor, Marketplace generated search/GIN opclass, `pg_trgm`, `0017` cutover marker,
manifest checksum 원장과 runner-lock 해제를 구조적으로 검증합니다. 이미 provision된 운영 DB
upgrade 전용이므로 base relation이 없으면 DDL 전에 실패하며, 새 production DB bootstrap은 별도
승인 작업으로 먼저 완료해야 합니다. 앱의 build/start/health 명령에서는 DDL이나
`drizzle-kit push`를 실행하지 않습니다.

현행 정적 웹 배포 명령과 승인·SHA·CI·롤백 조건은
[2. 정적 웹과 Core API 배포](#2-정적-웹과-core-api-배포)로 모았습니다. 유효한 상시 승인 파일은
매 릴리스 approval 문자열을 대체하지만 clean `main`·정확한 SHA·필수 CI 조건을 대체하지 않습니다.
PR 생성, main merge, scheduled catalog commit 자체로는 배포되지 않습니다.

`main`은 브랜치 보호로 PR 전용이며 CI의 `core` 체크(lint·typecheck·회귀 5샤드·직렬 성능
회귀·접근성 스모크·빌드·DB 검수 불변식) 성공이 머지 조건입니다. `core`는 병렬 잡 `lint`·
`typecheck`·`static`(회귀 샤드)·`serial`·`a11y`·`build`·`database`의 결과를 합칩니다. 릴리스
체크 `verify`는 `core` 성공만 요구합니다. 관리자 우회는 배포 우회가 아니며, 우회 커밋 역시 별도 수동
릴리스 전에는 운영에 반영되지 않습니다. 우회 이유는 PR이나 커밋 본문에 기록하고 다음 PR에서
필수 검증을 다시 녹색으로 돌립니다.

다음 migration 순서는 **legacy exception — 컷오버 이전 분리 역할·Render 구성 기록**입니다.
현재 onpod DB에 실행하지 않으며 현행 절차·승인은 인프라 지도를 먼저 확인합니다.
기록상의 migration을 동반하는 release는 expand/contract 두 번의 reviewed merge로 나눕니다. 자동 배포가
없어졌으므로 migration과 runtime 순서를 명시적으로 제어할 수 있지만, release migration workflow는
release SHA가 이미 `origin/main`의 ancestor일 것을 요구합니다. 기존 runtime이 migration 동안 계속
서비스하므로 expand migration은 구 runtime과도 호환되어야 합니다.

migration을 동반하는 수동 release 순서는 다음과 같습니다. Render는 `autoDeployTrigger: off`를
유지합니다.

1. backward-compatible expand runtime과 migration을 포함한 reviewed commit을 `main`에 merge합니다.
   merge만으로 어떤 공급자에도 배포되지 않습니다.
2. 현재 runtime과 새 runtime이 모두 사용할 수 있는 add-only migration인지 다시 확인합니다. 삭제,
   rename, stricter constraint처럼 구 runtime을 깨는 변경은 이 단계에 포함하지 않습니다.
3. 필요한 Studio writer drain과 운영 승인 후
   `production-database-migrations.yml`을 merge된 정확한 SHA로 실행합니다. 최초 원장 채택은
   `adopt`, 이후는 `apply`를 선택하고, 요구되는 writer 확인 문구를 입력합니다.
4. migration과 full capability verification이 녹색이면 Cloudflare static dry-run, Core API canary,
   realtime canary를 같은 SHA 기준으로 실행합니다.
5. 정적 웹과 Core API의 변경된 배포 단위만 수동 배포하고 health, 로그인 cookie, OAuth callback,
   asset upload, Socket.IO/DO reconnect, OG crawler HTML을 검사합니다.
6. 직전 release로 rollback할 수 있는 상태를 유지한 채 관찰한 다음, 구 schema 호환 경로 제거와
   destructive DDL은 별도 contract release로 진행합니다. 구 binary가 완전히 사라진 뒤에만 안전합니다.

migration·realtime 계약을 건드리지 않는 순수 프론트엔드 release도 자동 배포되지 않습니다. 검증된
SHA를 수동 정적 배포하여 비용과 릴리스 횟수를 통제합니다. exact 명령, quota 정책, custom-domain
전환과 rollback은 [`docs/FREE_INFRASTRUCTURE.md`](docs/FREE_INFRASTRUCTURE.md)를 따릅니다.

PostgreSQL adapter는 listener와 publisher를 동시에 확보하기 때문에 풀 최솟값이 2이며, `pooler`
호스트나 PgBouncer transaction endpoint는 사용할 수 없습니다. 원격/운영 URL은
`sslmode=verify-full`과 `channel_binding=require`를 각각 정확히 한 번 명시해야 합니다. URL
query는 node-postgres/libpq 해석이 authority·credential·routing을 덮어쓰지 못하도록 이 두 키
외에는 허용하지 않으며, 평문 연결은 production이 아닌 명시적 loopback 테스트 모드에만
허용됩니다. 부팅
사전검사는 별도 세션의 nonce `pg_notify`가 실제 listener에
도착하는지, attachment 임시 행의 `INSERT → SELECT(bytea) → DELETE` 권한과 롤백 정리를 확인한 뒤에만
트래픽을 받습니다.

애플리케이션은 `@socket.io/postgres-adapter`의 cluster/heartbeat semantics를 사용하되, 패키지의
fire-and-forget PubSub lifecycle은 사용하지 않습니다. 로컬 transport가 `/`와 `/studio-live`의 실제
`LISTEN` 완료를 기다린 뒤에만 ready를 기록하고, 동적 namespace 실패나 연결 단절 시 checked-out
client를 폐기한 후 전체 채널을 재구독합니다. 종료는 pending connect/init과 진행 중 작업을 회수하고
PubSub listener를 닫은 다음 pool을 닫습니다. 장기 실행 서버에는 그래도 프로세스 재시작 정책과
교차 노드 broadcast/RPC 모니터링을 두고, adapter 버전 변경 시 CI의 2-node integration을 재검증하세요.

래스터 CRDT의 두 토큰은 비밀이 아니라 정확한 운영 opt-in입니다. 둘 중 하나라도 누락되면 원형 펜
자동 타일 게시가 실행되지 않으며 기존 Yjs 벡터 원본이 계속 화면·내보내기의 권위가 됩니다. 활성화한
배포에서는 먼저 실제 PostgreSQL migration과 래스터 에셋 업로드 권한을 확인하고, 두 브라우저에서
동일 획의 `append → broadcast → replay → handoff`와 스크롤·내보내기 즉시 벡터 복구를 점검하세요.

### Render 무료 Blueprint와 운영 승격 게이트

현재 `render.yaml`의 `plan: free`는 무료 우선 best-effort 운영 등급입니다. Core API의 기능 권위로
사용할 수 있지만 SLA를 제공하지 않으며, 다음 제약 때문에 always-on 응답 시간이나 수평 확장이 필요한
서비스 등급과는 맞지 않습니다
([Render Free 공식 문서](https://render.com/docs/free)).

- inbound HTTP 요청이나 기존 WebSocket의 메시지가 15분 동안 없으면 spin down하고, 다음 요청의
  cold start는 약 1분 걸릴 수 있습니다.
- workspace 전체에서 월 750 free instance-hours를 소진하면 다음 달까지 무료 서비스가
  suspend될 수 있습니다.
- 단일 인스턴스만 허용되어 수평 확장과 다중 인스턴스 장애 검증을 할 수 없습니다.
- 무료 web service에는 `preDeployCommand`를 설정할 수 없습니다.

무료 Render Core API는 Cloudflare 정적·edge liveness와 결합한 best-effort 운영 권위로 사용합니다.
다만 SLA, 짧은 첫 응답, 다중 인스턴스 또는 상시 WebSocket이 요구되면 유료 always-on Render나
동등한 호스트로 별도 승인 승격하고 direct PostgreSQL, health probe, 재시작 정책과 교차 노드
integration을 다시 검증해야 합니다. Cloudflare가 정적·R2·liveness를 계속 담당하므로 승격 시에도
프런트와 파일 트래픽을 Core 호스트로 되돌리지 않습니다.

Render의 [pre-deploy command](https://render.com/docs/deploys#pre-deploy-command)는 유료 web
service에서 build 이후, 새 버전 시작 이전에 별도
인스턴스로 실행되며 실패하면 새 배포를 중단하고 마지막 성공 버전을 유지하므로 migration 경계로
사용할 수 있습니다. 다만 운영에서는 아래 두 DDL writer 중 **정확히 하나만** 선택합니다.

1. 기본: GitHub의 승인형
   [production-database-migrations.yml](.github/workflows/production-database-migrations.yml)을
   먼저 실행하고 구조 검증 성공 후 Render release를 승인합니다.
2. 유료 Render 대안: 동일한 checksum-led runner의 `apply`와 full capability verifier를
   `preDeployCommand`에서 실행하고 GitHub migration 실행 경로는 사용하지 않습니다. 해당 Render
   service만 sole writer여야 하며 자동 `drizzle-kit push`, start-command migration, 다른 호스트의
   pre-deploy를 모두 금지합니다. 최초 `adopt`나 `repair`는 pre-deploy 자동 경로에서 실행하지
   않습니다.

현재 무료 Blueprint에는 지원되지 않는 `preDeployCommand`를 일부러 넣지 않았습니다. 유료 플랜
전환과 DDL writer 변경은 비용·운영 경계를 바꾸므로 별도 리뷰에서 함께 승인해야 합니다.
