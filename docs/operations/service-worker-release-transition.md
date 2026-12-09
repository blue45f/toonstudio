# Service Worker 배포 전환 검증

- 상태: `migration`
- 기준일: 2026-12-10
- 추적: [KAN-33](https://blue45f-1781926536822.atlassian.net/browse/KAN-33)
- 승인·배포 정본: [AGENTS.md](../../AGENTS.md), [운영 배포 빠른 시작](ai-deployment-quickstart.md)

## 목적과 완료 경계

오래 열린 A 문서가 B 배포 이후 처음 방문한 화면의 A 청크를 요청하는 조건을 검사한다. `/studio`의 HTTP 200, 업데이트 토스트 표시, 로컬 오류 fixture 통과만으로 운영 전환을 완료 처리하지 않는다.

| 증거 | 검사 대상 | 이 증거만으로 확인하지 않는 범위 |
| --- | --- | --- |
| 기존 SW 오류 계약 | 실제 제품 SW, A/B manifest, HTML·404·보존·설치 거부 | 사용자 화면 복구, 운영 청크 보존 |
| 실제 업데이트 UI fixture | 제품 등록 코드·저장 안전 판정, 나중에/새로고침, A/B controller와 문서 | 전체 Studio 라우트, OPFS 원고 영속성, 실기기 WebView |
| HTTP 운영 전환 | 승인 SHA, SW/manifest/진입 HTML, 모든 Vite JS/CSS의 실제 바이트, 구 청크 보존, 누락 자산 404 | React 화면 렌더링, 사용자 원고의 저장·재열기 |
| 실제 원고·기기 검수 | 테스트 원고 저장·재열기, 주요 경로 조작, iOS/Android WebView | 별도 실행 증거가 필요함 |

`verify-studio-service-worker-deploy-boundary.mjs`는 의도한 청크 실패를 올바르게 감지해도 시나리오를 통과로 기록한다. 그 결과는 오류 계약 검증이며, 삭제된 구 청크가 로드되거나 사용자 화면이 복구됐다는 뜻이 아니다.

## 자동 배포 경로의 강제 검사

클라우드 `cloud-deploy-cloudflare.mjs`와 로컬 `deploy-cloudflare-static.mjs`는 같은 HTTP 검사 CLI를 사용한다.

정본 클라우드 workflow는 publication 전에 실제 업데이트 UI fixture를 WebKit·Chromium으로 실행하고, 실패하면 배포 단계를 시작하지 않는다. 로컬 배포 전에도 아래 브라우저 회귀를 실행한다.

1. 새 `dist`의 SHA, SW buildId, Vite import 참조, JS/CSS 파일을 읽고 해시를 고정한다.
2. 배포 전 운영 metadata·manifest·SW·HTML과 전체 Vite JS/CSS를 읽어 `web-before.json`에 기록한다. 목표 SHA가 이미 운영 중이면 전환 증거 생성을 거부한다.
3. 클라우드는 이전 Worker UUID·SHA·단일 버전 100% 활성 상태도 확인하고 롤백 정보를 먼저 기록한다. 시크릿 동기화·R2·Worker 게시는 캡처가 성공한 뒤에만 실행한다.
4. 배포 후 클라우드 Worker의 실제 SHA, 변경된 버전 ID, 단일 버전 100% 트래픽을 확인한다.
5. 새 산출물과 이전 JS/CSS를 일반 URL 및 고유 query를 붙인 재검증 요청으로 검사한다. 같은 URL의 바이트 변경, redirect, 404, HTML 응답, MIME 불일치를 실패 처리한다.
6. 없는 `.js`와 `.css`는 **비HTML 404 + `Cache-Control: no-store`**여야 한다. HTML·SW·metadata·manifest 및 주요 Studio 경로에는 장기/immutable 캐시를 허용하지 않는다.
7. 새 metadata를 다시 읽어 검사 도중 배포가 바뀌지 않았는지 확인한다. HTTP 검사와 기존 스모크가 성공한 후에만 클라우드 성공 output을 기록한다. 로컬 완료 원장 역시 HTTP 검사 뒤에 기록한다.

오프라인 dry-run에는 운영 캡처를 넣지 않는다. 같은 SHA를 다시 조회한 결과를 A→B 전환 성공으로 사용하지 않는다. 서로 다른 SHA라도 자산이 동일할 수 있으므로 SW buildId가 반드시 달라야 한다고 요구하지는 않는다.

### 검증 목록과 제한

- Vite 전체 manifest의 JS/MJS와 CSS, imports/dynamicImports 참조를 검사한다. main entry만 추출하거나 일정 개수의 청크만 표본으로 고르지 않는다.
- SW와 `build-meta.json`의 buildId를 대조하고, 배포 전후 로컬 산출물 전체 검사 목록·해시의 일치도 확인한다.
- `/`, `/studio`, `/studio/companion/workspace`, `/studio/companion/review`, `/studio/lift3d`, `/studio/projects`, `/studio/qa-not-found`의 HTML을 새 index 바이트와 비교한다. 이는 HTTP 셸 검사이며 실제 화면 준비 상태 검사가 아니다.
- 공개 origin의 응답을 일반 URL과 캐시 우회 query로 확인한다. 모든 CDN 지역이나 비공개 원본 서버를 직접 검사한 증거로 확대하지 않는다.
- 동시 요청 6개, 요청별 기본 20초, 단계 전체 10분, 응답별 24MiB, 누적 1GiB, 자산 8,192개 제한을 둔다. 한도를 넘으면 표본 통과로 바꾸지 않고 실패한다.
- snapshot은 2시간 이내, 같은 origin이어야 한다. snapshot/report에는 응답 본문이나 인증 토큰을 저장하지 않는다. 증거 파일은 서명된 공급망 증명서가 아니다.

## 실행 명령

저장소 루트에서 Node 24 이상으로 실행한다. 다음 HTTP 명령은 GET 조회와 로컬 증거 저장만 수행하며 배포·원고 쓰기를 실행하지 않는다. 상대 파일 경로는 호출 위치와 관계없이 저장소 루트 기준이다.

### 현재 운영의 읽기 점검

```bash
node scripts/verify-web-release-transition.mjs audit \
  --report artifacts/cloud-deploy/web-audit.json
```

`audit`는 현재 metadata·manifest·SW·HTML 계약과 누락 자산 응답을 확인한다. 이전 배포가 없으므로 구 청크 보존이나 전체 자산 바이트 검증 완료로 표시하지 않는다.

### 배포 전후 증거

승인한 40자리 main SHA의 검증된 `dist`가 필요하다. 실제 배포는 기존 승인·필수 CI·롤백 정책을 통과한 정본 실행기가 수행한다. 아래 두 명령만 실행해 배포가 완료되지는 않는다.

```bash
node scripts/verify-web-release-transition.mjs capture \
  --dist dist --sha "$RELEASE_SHA" \
  --snapshot artifacts/cloud-deploy/web-before.json \
  --report artifacts/cloud-deploy/web-capture.json

# 정본 실행기의 배포가 끝난 뒤 같은 산출물과 snapshot으로 검사한다.
node scripts/verify-web-release-transition.mjs verify \
  --dist dist --sha "$RELEASE_SHA" \
  --snapshot artifacts/cloud-deploy/web-before.json \
  --report artifacts/cloud-deploy/web-transition.json
```

`capture`의 `--previous-sha`는 제어면에서 확인한 이전 SHA를 추가로 고정한다. `--base-url`은 HTTPS origin 또는 로컬 회귀용 loopback만 허용한다. 외부 manifest 경로·credentials·경로 이동·redirect는 허용하지 않는다.

### 로컬 회귀

```bash
node --test scripts/web-release-transition.test.mjs \
  scripts/web-release-transition-cli.test.mjs \
  scripts/web-release-deploy-gates.test.mjs

node scripts/verify-studio-service-worker-deploy-boundary.mjs \
  --browser webkit --report artifacts/cloud-deploy/sw-boundary.json

node scripts/verify-studio-service-worker-update-flow.mjs \
  --browser webkit --report artifacts/cloud-deploy/sw-update-flow.json
```

브라우저 fixture에는 저장소에 고정한 Vite/Playwright와 해당 브라우저가 필요하다. WebKit 엔진 실행을 iOS WKWebView 실기기 검사로 기록하지 않는다.

제품 적용 함수는 waiting Worker가 `activated` 상태가 되고 현재 controller가 된 뒤에 새로고침한다. 10초 제한·폐기 실패 시 현재 문서를 유지하며, 전환을 기다리는 사이 생긴 미저장 작업도 reload 직전에 재검사한다. A/B fixture의 등록 클라이언트는 모두 현재 후보 소스를 사용한다. 이미 열려 있는 운영 탭의 옛 등록 코드까지 첫 전환에서 수정됐다고 주장하지 않으며, 그 탭에는 구 청크 보존 및 실제 전환 세션 검증이 계속 필요하다.

## 실패 처리와 원고 검수

검사 실패 시 종료 코드 1과 실패 JSON을 남긴다. 클라우드 workflow는 실패한 web job에서도 기존 롤백 artifact에 snapshot·capture·transition·Worker 상태를 함께 보존한다. 실패를 `continue-on-error`, 과거 실행 성공, 성공 HTTP status만으로 덮지 않는다.

배포 전 실패는 publication을 시작하지 않는다. 배포 후 실패는 운영 전환 완료로 처리하지 않고 `cloudflare-rollback.json`에 기록한 이전 버전으로 기존 복구 절차를 수행한다. 이 검증기는 자동 롤백을 실행하지 않는다. 실제 복구 담당자는 `previousVersionId`가 확인된 상태에서만 기존 `wrangler versions deploy <previousVersionId>@100 --name toonspectrum-web --yes` 절차를 사용하고 복구 후 스모크를 다시 확인한다. DB나 사용자 원고를 되돌리는 작업은 포함하지 않는다.

KAN-33 종료 전에는 별도 테스트 계정과 원고로 A 상태의 탭을 유지한 채 B 배포를 관측해야 한다. 저장 중·미동기화 상태에서 업데이트가 차단되는지, 저장 완료 후 한 번만 새로고침되는지, 원고를 다시 열어 내용이 같은지 확인한다. 이어 다섯 문제 경로에서 실제 조작 가능한 화면을 확인하고 WebKit·Chromium 및 실기기 WebView의 미검증 범위를 구분해 기록한다.

## 2026-12-10 운영 읽기 결과

2026-12-10 02:21 KST의 공개 HTTPS 조회에서 다음을 확인했다. 실제 운영 배포 전환은 수행하지 않았다.

| 항목 | 관측 |
| --- | --- |
| 운영 web SHA | `946caebc817e3fb91917531e36f34b15f87cf52b` |
| SW/metadata buildId | `765800519308` |
| Vite 목록 | JS/MJS 3,767개, CSS 220개, dynamic import 파일 1,633개. 전체 다운로드 검증을 완료한 수치가 아님 |
| 없는 JS 및 CSS | 둘 다 HTTP 200, `text/html`, `public, max-age=31536000, immutable`, 공개 edge 응답 `HIT` |
| 새 audit 판정 | 실패, 종료 코드 1 |

이 결과로 운영의 누락 자산 응답 계약이 아직 충족되지 않았음을 확인했다. 이전 JS/CSS의 장기 보존 정책과 실제 A→B 전환은 별도 완료 조건이다. 검증 코드 추가나 PR 병합을 운영 장애 해결 완료로 기록하지 않는다.

## 근거

- [기존 SW 배포 경계 PR #2834](https://github.com/blue45f/toonstudio/pull/2834)
- [Cloudflare: 버전 불일치와 정적 자산](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/)
- [Cloudflare: Static Assets](https://developers.cloudflare.com/workers/static-assets/)

Cloudflare의 선택된 Worker 버전에 없는 파일은 이전 배포의 캐시가 존재하더라도 현재 자산으로 취급되지 않는다. CDN 캐시가 구 청크 보존을 보장한다는 가정을 하지 않는다.
