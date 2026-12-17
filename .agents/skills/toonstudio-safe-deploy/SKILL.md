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

## 3. 배포·검증·롤백 절차

정본은 [AI 배포 빠른 시작](../../../docs/operations/ai-deployment-quickstart.md) 2절의 5단계 표(검증·빌드·배포·상태 확인·롤백)와 `AGENTS.md` 8절이다. 배포·롤백 명령은 이 파일에 다시 적지 않는다.

배포 후에는 정적 자산 엣지 캐시도 확인한다.

```sh
curl -sSI https://www.toonstudio.cloud/ | grep -iE "cf-cache-status|cache-control|cross-origin"
```

## 4. 절대 금지 가드레일 (치명적 파괴 명령 차단)

- **금지 명령**: `onpod app deploy --attach-db`(DB 비밀번호 회전 유발), `onpod app rollback`(환경변수 세대 파손), `onpod app rm`, `onpod db rm`, `--replace-env`, 파괴적 DB migration(`DROP`·`RENAME`·제약 강화), `adopt`·`repair` 모드, DNS/도메인 삭제, 무제한 유료 플랜 전환.
- **퇴역 공급자 차단**: `vercel`, `render`, `neon`, 미사용 `supabase` 설정·워크플로·도메인 재도입 및 임의 삭제 금지.
- **자동·중복 배포 차단**: `push`/`pull_request`/`schedule`/`workflow_run` 자동 배포 금지, 동일 40자리 SHA 중복 배포 금지(`.git/toonstudio-deploy-ledger`·원격 `RELEASE_SHA` 대조).
- **시크릿 동기화 경계**: `pnpm run deploy:auth:sync`는 `ONPOD_DEPLOY_TOKEN`과 `DATABASE_URL`을 제외한 `ONPOD_API_ENV_JSON`만 단계별 시크릿으로 업로드한다. 전권 `ONPOD_TOKEN`·`ONPOD_DATABASE_URL*`은 절대 CI에 올리지 않는다.
