# 다중 무료 스토리지 분산 정적 에셋 저장 아키텍처 (5-Lane)

- 상태: **`current`** (5-Lane 게이트웨이 코드·`.assetsignore` 중복 `i18n` 제외·용량 플래너 구현) / **`migration`** (단일 로케일 `i18n` 로더 전환 및 외부 레인 운영 환경변수 활성화 대기) / **`target`** (Backblaze B2·Hugging Face·ImageKit 실계정 버킷 연결 및 월별 실측)
- 기준일: **2026-12-21**
- 관련 정본: [`config/free-infrastructure-policy.json`](../../config/free-infrastructure-policy.json), [`deploy/cloudflare-static/src/asset-origin-lanes.ts`](../../deploy/cloudflare-static/src/asset-origin-lanes.ts), [`deploy/cloudflare-static/src/large-static-assets.ts`](../../deploy/cloudflare-static/src/large-static-assets.ts), [`scripts/sync-distributed-storage-lanes.mts`](../../scripts/sync-distributed-storage-lanes.mts)

## 1. 배경과 실측 현황 (`current`)

Cloudflare Static Assets 무료 플랜은 **배포당 파일 20,000개**, **단일 파일 25 MiB**가 상한이고, R2 Standard 무료 한도는 **월 10 GB-month**, **Class A 100만 회**, **Class B 1,000만 회**다. 저장소 `apps/web/public` 기준 실측(`2026-12-21`)은 다음과 같다.

| 항목 | 실측 수치 | 비고 |
| --- | ---: | --- |
| `apps/web/public` 전체 | 19,913개 / 5.37 GB (5,369,141,410 B) | 정적 자산 원본 전체 |
| `apps/web/public/i18n` 전체 | 7,745개 / 95 MB | 로케일 번들 + 분할 네임스페이스 |
| 단일 로케일 번들 (`i18n/{app,studio,admin}/*.json`) | 225개 | 배포 유지 대상 |
| 중복 분할 JSON (`i18n/{app,studio,admin}/*/*.json`) | 7,520개 | `.assetsignore` 제외 대상 |
| `deploy/cloudflare-static/wrangler.jsonc` `run_worker_first` | 77개 / 100개 상한 | 변경 없음 |

> **배포 순서 주의:** `.assetsignore`로 중복 분할 JSON 7,520개를 제외하기 전에 단일 로케일 번들 우선 로더(`apps/web/src/shared/lib/i18n-asset-loader.ts`, `apps/admin-web/src/domains/console/admin-i18n-loader.ts`)가 운영에 먼저 또는 함께 배포되어야 한다.

## 2. 5-Lane 라우팅 구조 (`current` 구현 / `target` 외부 레인 연결)

```mermaid
flowchart LR
  C["브라우저 요청"] --> W["Cloudflare Static Assets Gateway"]
  W --> G{"라이선스·비공개 판정 (fail-closed)"}
  G -->|"bundle-v2 / wasm-cas / search / sameOriginOnly"| R2["r2-primary (Cloudflare R2)"]
  G -->|"공개 허용 모델·CC0 (tag2pix, whisper, opencascade, ort-wasm, cc0-20260906)"| OC["open-cdn-origin (Hugging Face 등)"]
  G -->|"일반 공개 이미지"| IK["imagekit-origin (ImageKit 20GB 무료)"]
  G -->|"대형 바이너리·미디어"| B2["b2-origin (Backblaze B2 10GB 무료)"]
  OC --> EC["__lane-edge-cache/ 쉴드"]
  IK --> EC
  B2 --> EC
  EC -->|"429 / 403 / 404 / 5xx / timeout"| R2
  R2 -->|"staticFallback 경로"| SA["static-assets (Cloudflare Static Assets)"]
```

## 3. 레인별 무료 한도·역할·주의사항

무료 한도는 공급자가 공표한 수치 기준이며, **실제 계정별 청구·사용량은 별도로 실측해야 한다**(`실측 vs 공표 한도`).

| 레인 ID | 공급자 / 역할 | 공표 무료 한도 (십진) | 앱 안전 상한 | `apps/web/public` 플래너 실측 | 주의사항 |
| --- | --- | --- | --- | --- | --- |
| `static-assets` | Cloudflare Static Assets (HTML/JS/CSS/단일 `i18n`/소형 정적) | 배포당 20,000개, 파일당 25 MiB | 20,000개 / 25 MiB | 2,141개 / 528.52 MB (10.7%, 여유 17,859개) | 중복 `i18n` 7,520개(39.57 MB) 제외, 빌드 산출물(`dist/`)은 별도 합산 필요 |
| `r2-primary` | Cloudflare R2 (권위·비공개·`bundle-v2`·`wasm-cas`·`search`) | 10 GB-month, A 100만, B 1,000만 | 9.2 GB (`9_200_000_000 B`) | 0개 / 0 B (`public/` 외부 R2 직접 발행) | `sameOriginOnly`·`r2Only` 경로는 이 레인 전용 |
| `b2-origin` | Backblaze B2 (Cloudflare Bandwidth Alliance 이그레스 $0) | 10 GB 저장 무료 | 9.2 GB (`9_200_000_000 B`) | 827개 / 2.20 GB (22.0%, 여유 7.00 GB) | Class B/C 트랜잭션 보호를 위해 `__lane-edge-cache/` 쉴드 필수 |
| `open-cdn-origin` | Hugging Face / 공개 CDN (공개 모델·CC0) | 100 GB 참조 한도(공급자 정책 확인 필요) | 라이선스 allowlist | 1,144개 / 978.85 MB (1.0%, 여유 99.02 GB) | 직접 200 응답 원점만 사용(`redirect: "manual"`) |
| `imagekit-origin` | ImageKit (비공개·`bundle-v2` 제외 이미지) | 월 20 GB 대역폭 무료 | 이미지 확장자 전용 | 8,281개 / 1.63 GB (8.1%, 여유 18.37 GB) | `sameOriginResource` 경로는 응답 CORP 헤더를 재강제 |

## 4. 보안·라이선스 fail-closed 경계

1. **비공개·구매 번들 고정:** `/assets/studio/bundle-v2/`, `/assets/studio/wasm-cas/`, `/assets/search/`, `/api/`, `/private/`, `/assets/studio/private/`, `sameOriginOnly`, `r2Only` 경로는 `ASSET_LANE_ROUTING_JSON` 오버라이드가 있어도 `r2-primary` 밖으로 나가지 않는다.
2. **공개 CDN 허용 목록:** `open-cdn-origin`은 `tag2pix`, `whisper`, `opencascade`, `ort-wasm`, `/assets/studio/cc0-20260906/` 경로만 통과시킨다. 퍼센트 인코딩이나 `..` 경로 우회는 거부한다.
3. **금지·비보안 원점 차단:** 비-HTTPS, 자격증명 포함 URL, 쿼리/프래그먼트 포함 URL, 자기참조 원점, 퇴역 호스트(`vercel.app`, `onrender.com`, `supabase.co`, `neon.tech`, `oraclecloud.com`, 금지 클라우드 약어 호스트)는 무시하고 폴백한다.
4. **헤더 스트립:** 외부 오리진 호출 전 `Authorization`, `Proxy-Authorization`, `Cookie`, `x-user-*`, `x-admin-*`, `x-csrf-*`, `x-session-*`, IP·원점 비밀 헤더를 제거하고 `Range`, `If-Range`, `If-None-Match`, `If-Modified-Since`, `Accept`, (비-Range 시) `Accept-Encoding`만 전달한다.
5. **응답 계약 보존:** 모든 Worker 처리 에셋 응답에 `x-toonstudio-asset-lane`을 기록하며 기존 `x-toonstudio-large-asset-source` 계약(`r2` / `edge-cache`)은 그대로 유지한다. 외부 원점 응답에도 `Cross-Origin-Resource-Policy`와 보안 헤더를 정규화해 덮어쓴다.
6. **Edge Cache 쉴드:** `Range`가 없는 `immutable` GET 200 응답은 `__lane-edge-cache/<lane>/`에 저장한다(`.glb`/`.vrm`은 40자리 `RELEASE_SHA`로 네임스페이스 분리).

## 5. 운영 환경변수 목록 (값 미기재)

| 구분 | 변수 이름 | 설명 |
| --- | --- | --- |
| Worker 선택 원점 | `B2_PUBLIC_ASSET_ORIGIN` | Backblaze B2 공개 HTTPS 원점 |
| Worker 선택 원점 | `PUBLIC_OPEN_ASSET_ORIGIN` | 공개 라이선스 CDN HTTPS 원점 |
| Worker 선택 원점 | `IMAGEKIT_ASSET_ORIGIN` | ImageKit 공개 HTTPS 원점 |
| Worker 선택 라우팅 | `ASSET_LANE_ROUTING_JSON` | `{ "<pathPrefix>": ["open-cdn-origin", "b2-origin", "r2-primary", "static-assets"] }` 오버라이드 |
| B2 동기화 CLI | `B2_S3_ENDPOINT`, `B2_S3_REGION`, `B2_BUCKET_NAME`, `B2_KEY_ID`, `B2_APPLICATION_KEY` | `--execute --lane b2-origin` 실행 시에만 사용(AWS4-HMAC-SHA256 서명, 비밀값 출력 금지) |

선택 변수 4개(`B2_PUBLIC_ASSET_ORIGIN`, `PUBLIC_OPEN_ASSET_ORIGIN`, `IMAGEKIT_ASSET_ORIGIN`, `ASSET_LANE_ROUTING_JSON`)가 모두 비어 있으면 기존 R2·Static Assets 경로와 100% 동일하게 동작한다.

## 6. 용량 플래너·동기화 실행

```bash
# 기본 읽기 전용 계획 출력 (dist/ 우선, 없으면 apps/web/public/)
pnpm exec tsx scripts/sync-distributed-storage-lanes.mts --dry-run --json

# Backblaze B2 실제 업로드 (9.2 GB 하드캡 초과 시 첫 PUT 전 실패)
pnpm exec tsx scripts/sync-distributed-storage-lanes.mts --execute --lane b2-origin
```

## 7. 롤백 절차

1. **외부 레인 즉시 차단:** Worker 변수 `B2_PUBLIC_ASSET_ORIGIN`, `PUBLIC_OPEN_ASSET_ORIGIN`, `IMAGEKIT_ASSET_ORIGIN`, `ASSET_LANE_ROUTING_JSON`을 비우면 코드 재배포 없이 기존 `r2-primary` → `static-assets` 동작으로 즉시 복귀한다.
2. **특정 접두사만 우회:** `ASSET_LANE_ROUTING_JSON`에서 해당 접두사를 `["r2-primary", "static-assets"]`로 고정한다.
3. **`.assetsignore` 롤백:** 중복 `i18n` 제외에 문제가 생기면 `prepare-cloudflare-static-assets.mts`에서 `CLOUDFLARE_I18N_REDUNDANT_NAMESPACE_IGNORE_PATTERNS`를 제거하고 다시 빌드·배포한다(`apps/web/public/i18n/` 원본은 삭제되지 않았으므로 즉시 복구 가능).
4. **코드 롤백:** 직전 정상 40자리 `main` SHA로 수동 재배포한다(`AGENTS.md` 8절).
