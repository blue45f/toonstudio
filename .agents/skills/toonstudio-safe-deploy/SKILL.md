---
name: toonstudio-safe-deploy
description: Cloudflare(www.toonstudio.cloud, R2, apex)와 서울 onpod(toonstudio-api, toonstudio-db) 운영 배포·검증·롤백 스킬. DEPLOY_MANIFEST.json과 STANDING_APPROVAL.json 정본, deploy:doctor -- --json 사전 브리핑, 파괴적 명령 차단, 배포 후 스모크와 엣지 캐시 HIT 검증을 수행한다.
---

# ToonStudio 안전 운영 배포·롤백 (`toonstudio-safe-deploy`)

이 스킬은 프로덕션 웹(`https://www.toonstudio.cloud`), R2 대형 공개 에셋(`toonspectrum-public-assets`), apex 리다이렉트(`https://toonstudio.cloud`), 서울 onpod Core API(`https://toonstudio-api.onpod.ai`)를 검증·배포·스모크·롤백할 때 사용한다.

- 단일 정본 매니페스트: `deploy/DEPLOY_MANIFEST.json`
- 상시 승인 정책: `deploy/STANDING_APPROVAL.json`, `deploy/cloudflare-static/STANDING_APPROVAL.json`
- 운영 정본 문서: `AGENTS.md` §8·§9, `docs/operations/ai-deployment-quickstart.md`, `docs/operations/infrastructure-map.md`, `DEPLOY.md`

## 1. 현행 인프라 · 4단계 수명주기 · 승인 경계

모든 인프라 단위는 `active-core` / `optional-offload-lane` / `on-demand-burst-only` / `retired-forbidden` 4단계 수명주기를 따른다.

| 구성 요소 | 서비스/식별자 | 위치·역할 | 승인 범위 |
| --- | --- | --- | --- |
| 웹 정적 + 엣지 | `toonspectrum-web` | Cloudflare Workers Static Assets (`https://www.toonstudio.cloud`) + R2 `toonspectrum-public-assets` | 상시 승인 (`cloudflare-static-production`) |
| Apex 리다이렉트 | `toonstudio-apex-redirect` | Cloudflare Worker (`https://toonstudio.cloud` → `www` 308) | 상시 승인 (`cloudflare-apex-redirect-production`) |
| Core API | `toonstudio-api` | 서울 onpod (`https://toonstudio-api.onpod.ai`), 이미지 `ghcr.io/blue45f/toonspectrum-core-api:<40자리-sha>` | 상시 승인 (`core-api-container-release`, `onpod-core-api-image-deploy`, `onpod-core-api-plan-optimization`, `onpod-core-api-env-sync`) |
| PostgreSQL 원장 | `toonstudio-db` | 서울 onpod PG 17 (`toonstudio-db.db.onpod.local:5432`, `single-owner`) | 추가형 SQL만 상시 승인(`production-database-migrations-additive`), 파괴적 변경은 명시 승인 필수 |
| 실시간·분석 | `toonspectrum-realtime` / `toonspectrum-analytics` | Cloudflare DO / D1 | **명시 승인 필수** (`explicit`) |
| 퇴역·미사용 | `vercel`, `render`, `neon`, `supabase`(미사용 예외) | **재도입·복구·임의 삭제 금지** (`retired-forbidden`) | 금지 |

> 상시 승인 JSON 파일이 삭제되거나 파손되면 즉시 명시 승인 모드로 fail-closed 복귀한다.

## 2. 배포 전 필수 사전 브리핑 (0바이트 시크릿 원칙)

인프라·시크릿·배포 작업 시작 전 반드시 아래 두 명령으로 현행 상태와 변경 범위를 확인한다. 실제 비밀값은 `.env.infrastructure.local`(권한 `0600`, Git-ignored)에만 보관하며 절대 출력하지 않는다.

```sh
# 1) 현행·퇴역 인프라, 금지 명령, 변경 범위, 다음 실행 명령 JSON 브리핑
pnpm run deploy:doctor -- --json

# 2) 비밀값 원문 0바이트 출력 시크릿 지문·계약·드리프트 점검
node scripts/deploy-secrets-map.mjs --json
node scripts/deploy-secrets-map.mjs --check-contract
```

## 3. 5단계 정본 배포·검증·롤백 절차

대상은 항상 **깨끗한 `origin/main` 끝의 소문자 40자리 SHA 1개**이며, 해당 SHA의 GitHub Actions 필수 CI(`core`, `verify`)가 모두 `completed` + `success`여야 한다.

### 단계 1 — 사전 정책·계약 검증
```sh
pnpm run deploy:verify
pnpm run deploy:preflight
```
`offline-contract-only`(`deploymentAuthorized: false`) 결과만으로 원격 CI 통과나 배포 승인을 주장하지 않는다.

### 단계 2 — 빌드 및 불변 산출물 확인
```sh
# 웹 빌드 + 번들·제품 투어 청크 게이트 (dist/.vite/build-meta.json 의 gitSha == HEAD 40자리 SHA 확인)
pnpm run build && pnpm run check:studio-bundle && pnpm run check:product-tour-remotion-chunks
```
Core API는 불변 태그 `ghcr.io/blue45f/toonspectrum-core-api:<40자리-sha>`만 사용한다(`:latest` 금지).

### 단계 3 — 운영 배포 (클라우드 1줄 스마트 배포 또는 로컬 실행)
```sh
# A) 클라우드 GitHub Actions 수동 워크플로 1줄 스마트 배포 (권장)
gh workflow run cloud-production-deploy.yml -f mode=smart-release
# 단위 지정 시:
gh workflow run cloud-production-deploy.yml -f mode=web-only
gh workflow run cloud-production-deploy.yml -f mode=api-only -f onpod_confirm=CONFIRM-ONPOD-TOONSTUDIO-API
gh workflow run cloud-production-deploy.yml -f mode=dry-run

# B) CLI 디스패처 연동
pnpm run deploy:cloud -- --status
pnpm run deploy:cloud -- --smart --watch
pnpm run deploy:cloud -- --web --watch
pnpm run deploy:cloud -- --api-onpod --confirm-onpod --watch
pnpm run deploy:cloud -- --sync-api-env --confirm-onpod

# C) 로컬 정적 웹 배포 (드라이런 → 운영; 셸 CLOUDFLARE_API_TOKEN 충돌 시 OAuth 자가치유)
pnpm run deploy:web:dry-run
pnpm run deploy:web
env -u CLOUDFLARE_API_TOKEN pnpm run deploy:web -- --wrangler-oauth

# D) 로컬 서울 onpod Core API 불변 이미지 교체 (직전 정상 40자리 SHA 먼저 기록!)
onpod app update toonstudio-api --image ghcr.io/blue45f/toonspectrum-core-api:<40자리-sha>
```

### 단계 4 — 배포 후 스모크 및 엣지 캐시 `HIT` 확인
```sh
# 1) 서울 onpod 원점 live/ready 200 확인
pnpm run deploy:status:origin

# 2) 운영 배포 직후 자동 스모크 (원점 live/ready + SPA 4경로 + /studio COOP/COEP 헤더)
node scripts/verify-production-post-deploy-smoke.mjs

# 3) 웹 변경 시 제품 투어 실재생 확인
pnpm run verify:product-tour-live

# 4) 엣지 경유 원점 인증·무인증 원점 차단·정적 자산 엣지 캐시 HIT 확인
curl -sS https://www.toonstudio.cloud/api/health/capabilities   # edgeOriginAuth === "enforced"
curl -sS -o /dev/null -w "%{http_code}\n" https://toonstudio-api.onpod.ai/api/auth/providers  # 403 확인
curl -sSI https://www.toonstudio.cloud/ | grep -iE "cf-cache-status|cache-control|cross-origin"
```
> `https://www.toonstudio.cloud/api/health/live`의 `200` 단독 응답은 엣지 Worker 자체 응답이므로 Core API 생존·운영 반영 증거로 보고하지 않는다. 실브라우저 렌더링과 `deploy:status:origin`·`verify-production-post-deploy-smoke.mjs`·엣지 `HIT`까지 확인한 뒤 라이브 반영으로 보고한다.

### 단계 5 — 장애 시 즉시 안전 롤백
```sh
# Core API 안전 롤백 (직전 정상 40자리 SHA 이미지로 지정 교체)
onpod app update toonstudio-api --image ghcr.io/blue45f/toonspectrum-core-api:<직전-정상-40자리-sha>

# 웹 Worker 안전 롤백 (컷오버 이전 70517470 이하 버전 절대 금지)
pnpm exec wrangler deployments list --name toonspectrum-web
pnpm exec wrangler versions deploy <직전-정상-version-id>@100 --name toonspectrum-web --yes
```
롤백 직후 반드시 단계 4 스모크를 재실행해 정상 복구를 확인한다.

## 4. 절대 금지 가드레일 (치명적 파괴 명령 차단)

- **금지 명령**: `onpod app deploy --attach-db`(DB 비밀번호 회전 유발), `onpod app rollback`(환경변수 세대 파손), `onpod app rm`, `onpod db rm`, `--replace-env`, 파괴적 DB migration(`DROP`·`RENAME`·제약 강화), `adopt`·`repair` 모드, DNS/도메인 삭제, 무제한 유료 플랜 전환.
- **퇴역 공급자 차단**: `vercel`, `render`, `neon`, 미사용 `supabase` 설정·워크플로·도메인 재도입 및 임의 삭제 금지.
- **자동·중복 배포 차단**: `push`/`pull_request`/`schedule`/`workflow_run` 자동 배포 금지, 동일 40자리 SHA 중복 배포 금지(`.git/toonstudio-deploy-ledger`·원격 `RELEASE_SHA` 대조).
- **시크릿 동기화 경계**: `pnpm run deploy:auth:sync`는 `ONPOD_DEPLOY_TOKEN`과 `DATABASE_URL`을 제외한 `ONPOD_API_ENV_JSON`만 단계별 시크릿으로 업로드한다. 전권 `ONPOD_TOKEN`·`ONPOD_DATABASE_URL*`은 절대 CI에 올리지 않는다.
