# 잔여 제작 기능 통합

- 상태: `migration` — 소스 통합과 집중 회귀·패널·엔진 검사 증거 확보. 최종 통합 게이트는 아직 완료되지 않았다.
- 기준일: 2026-12-10.
- 구현 시작 main: `227919985f8553d6b10f17049a392afceb0fedb9`.
- 통합 검증 기준 main: `f82fb1c7c8adbc656d55438e1a1d5f3b2429eafc`.
- 현재 로컬 변경 경로는 181개이며, `docs/` 4개를 제외한 소스 경로는 177개다. 이전 176개 소스와 제품 검사 스크립트 최초 추가 후 177개 소스의 Cloud/Mac 지문 일치는 각각 이력으로 보존한다. 커밋 lint 수정 후 최신 177개 소스와 최종 커밋의 일치는 아직 확인 대기다.
- 기존 조사·초기 구현: [스토리·3D 장면·에디터 제작 흐름](story-scene-editor-authoring.md).
- 문서·협업 계약: [에디터 문서 계약](editor-document-contract-gaps.md).
- 실행 이력: [검증 결과 JSON](story-scene-editor-validation.json). 기존 최상위 영수증과 이번 `continuations` 기록을 구분한다.

## current — 이번에 연결한 기능

| 영역 | 동작과 저장 |
| --- | --- |
| 스토리즈 표지 | PNG·JPEG·WebP 실제 디코딩, 교체·제거·설명, 마지막 선택만 적용. 2MiB 입력, 16MP 디코딩, 최대 변 2048px. 기존 작품 미디어 저장 경로 재사용. |
| 질문·수정 대화 | 생성·질문·수정 요청 구분, 최근 40개 대화. 질문은 본문을 바꾸지 않고 수정안은 검토 후 적용. 본문이 바뀌었다 돌아오는 경우에도 오래된 수정안은 거절. |
| 본문 버전 | 적용·복원 전 원문과 직접 보관한 본문을 최근 10개 유지. 표지·설정·대화는 본문 복원으로 지우지 않음. |
| 스토리 보존 | v2 백업과 v1 이관, 총 8MiB 한도, 서버 표지도 실제 바이트로 백업. 다른 탭 충돌과 손상 원본 보존. |
| 서버 작품 | 별도 draft Work 생성, 기존 작품은 소유자·revision 확인 후 원래 baseRevision으로 저장. 공개 story는 허용 필드만 포함하고 개인 대화·본문 버전은 제외. |
| 게시·공유·리메이크 | 저장→동일 revision 릴리스→승인→게시 응답 확인 후 링크 표시. 게시 취소, 공개 원작의 리메이크 허용 확인, 새 작품으로 연결. 운영 게시 실행은 아직 하지 않음. |
| 독립 스토리 라우트 | `/studio/stories`, 작품·원작에 결박된 경로, 실제 작품 관리·공개 독자와 연결. 캔버스 페이지와 텍스트 작품을 구분. |
| 에디터 생성 원본 | 말풍선·연결 말풍선·16파트 캐릭터 삽입 후 선택 Inspector에서 재편집. 위치·크기·반전·출처 보존, 최신 선택·권한 재확인. |
| 네이티브 컷 | 꼭짓점·모서리 반경을 원본으로 보관하고 실제 polygon frame과 컷 폴더를 한 번에 커밋. |
| 실제 대지 | 9종 프리셋·직접 입력, 페이지별 폭, 1920×1080 절대 크기. 저장·협업·포인터·가이드·화면 맞춤·출력 연결. |
| 이미지 소비 경계 | 생성 원본을 렌더링·썸네일·픽셀 편집·개별 출력·Skia PNG 준비 경로에서 읽고 임대를 해제. |
| 3D 출력 검증 | 기존 실제 Three 캡처와 LT·PNG·PSD Worker를 연결한 파일 왕복 검사. 포즈·카메라 북마크 복원과 PSD 각 레이어 픽셀 확인. |

AI 제작 방식은 기존 provenance 5개 항목을 재사용한다. AI 수정안을 실제 본문에 적용하면 직접 제작 상태를 AI 보조 제작으로 바꾸며, 사용자가 게시 전에 확인할 수 있다. 공개 문서는 일반 텍스트로 렌더하여 본문에 포함된 HTML을 실행하지 않는다.

## 실제 실행한 검사

아래 실행은 각각 당시의 작업 스냅샷을 검증했다. 서로 중복되는 파일·테스트가 있어 개수를 합산하지 않는다. 기존 JSON의 41파일·334개 통과는 이전 기준 커밋의 영수증으로 그대로 보존한다. 이번 결과나 최종 통합본의 통과 수로 바꾸어 기록하지 않는다.

| 실행 | 실제 결과 | 후속 상태와 한계 |
| --- | --- | --- |
| 초기 원본·페이지·협업·UI 회귀 | 19파일·195개 통과 | 후속 Stories와 이미지 소비자 수정 전 스냅샷. |
| 스토리·서버·3D 관련 첫 추가 검사 | 27파일·209개 중 207개 통과, 2개 실패 | 새 테스트의 frame fixture와 오류 문구 기대값을 수정했다. 최초 실패 기록은 유지한다. |
| 수정 파일·Skia·개별 이미지 소비자 재실행 | 9파일·88개 통과 | 앞선 실패 2개가 포함된 파일을 재실행했다. 앞선 27파일 전체의 재실행으로 표시하지 않는다. |
| API 경계·Stories 첫 집중 실행 | **5파일·46개 중 45개 통과, 1개 실패** | scoped 경계에서 실제 공유 projection 버그를 발견해 수정했다. Stories publication 13개와 lifecycle 9개는 이 실행에서 통과한 45개의 부분집합이다. 46개 전체 통과로 기록하지 않는다. |
| API 경계 후속 재실행 | **3파일·29개 통과** | REST 14개, scoped 12개, visibility 3개. 실제 projection 수정 후 재검증한 결과이며 운영 계정의 게시 성공과 구분한다. |
| 지연 로딩·라우트 첫 회귀 | **9파일·149개 중 148개 통과, 1개 실패** | manifest 테스트가 기존 route family 9개를 기대해 새 Stories를 포함한 10개와 불일치했다. 명시적 family 목록과 Stories owner 검증으로 고쳤다. 아래 구조 검사에서 manifest 50개가 통과했으며, 최초 149개 실행의 실패는 그대로 보존한다. |
| 구조·라우트 후속 검사 | **9파일·198개 중 197개 통과, 1개 실패** | manifest 50개를 포함한 다른 8파일은 통과했다. 포인터 경계 테스트의 예전 `CANVAS_W` 소스 기대값이 실제 페이지 크기 바인딩과 불일치해 실패했다. |
| 포인터 경계 수정 후 재실행 | **1파일·2개 통과, 8.0초** | 실제 페이지 바인딩과 실행 순서를 검증하도록 fixture를 수정한 뒤 통과했다. 로그 식별자 끝부분은 `pointer-boundary-final.log`다. 앞선 198개를 전체 통과로 바꾸거나 재실행 2개를 합산하지 않는다. |

### 제작 패널 브라우저와 대비 검사

실제 제작 패널의 동작 검사는 데스크톱 1440×900·모바일 375×812에서 통과했다. 표지·본문 저장 후 새로고침, 질문·수정안 명시 적용·버전 복원·백업, 벡터 재편집·합집합, v7 프로젝트 왕복과 실제 SVG Worker 출력을 확인했다. 두 뷰포트의 레이아웃 검사에서 가로 넘침 0px, 깨진 이미지 0, 검사한 조작 영역 44px 이상, 콘솔·요청 실패 0을 기록하고 이미지 캡처를 검토했다.

이전 대비 실행은 **두 뷰포트 × dark/light × `prefers-contrast: no-preference/more`의 8개 설정**에서 통과했다. 당시 `axe`의 `color-contrast` 규칙에서 Story 51개·Editor 39개 노드가 통과했다. 자동 판정에 남은 네이티브 select 8개는 실제 계산된 전경·배경색으로 직접 확인했으며, 그 실행의 최소 대비는 **16.0247:1**, 수동 확인 후 미해결 항목은 0개였다. 자동 판정의 `incomplete` 원본을 0으로 바꾸거나 모든 axe 규칙·제품 전체 접근성 검사를 완료했다고 표현하지 않는다.

모든 런타임 수정 후의 **`browser-final2` 실행은 35.08초에 통과**했다. 같은 2개 뷰포트·2개 테마·2개 대비 설정에서 실제 UI·소스 command·Worker를 사용했다. 최신 원시 보고서를 다시 읽어 page error·console error·failed request가 모두 0임을 확인했다. 각 설정의 Story·Editor 결과는 위반과 미해결 항목이 모두 없고, `color-contrast` 통과 노드는 각각 51개·39개다. 네이티브 select는 각 설정에서 수동 보완했으며 최신 원시 측정의 최소 대비는 **16.024703087632705:1**이었다. 이 값은 이전 수치를 옮긴 것이 아니라 최신 보고서에서 재확인한 결과다. 네이티브 select의 고유 요소 수는 별도로 확정하지 않는다. 로그 식별자 끝부분은 `browser-final2.log`다.

이 검사는 실제 UI·문서·Paper 기하 엔진·출력 Worker를 별도 검사 화면에 연결한다. AI 응답은 고정 입력이며 유료 생성이나 실서버 게시를 호출하지 않는다. 실제 제품 라우트와 전체 Host의 진입·권한·서버 저장 체인은 별도 검증 대상이다. 검사 범위는 [브라우저 스크립트](../../scripts/studio-authoring-browser-smoke.mjs)에 명시한다.

### 실제 제품 라우트의 제한적 smoke

최종 제품 실행은 **35.41초·exit 0**, `frontendOutcome=passed-limited-smoke`, `serverOutcome=not-verified`다. 데스크톱 1440×900·모바일 375×812 각각의 Stories·Canvas·BG3D **6개 케이스에서 22개 단계가 모두 통과**했다. 가로 넘침과 깨진 이미지는 없었으며, 검사에서 소유한 브라우저는 종료했다. 이는 실제 제품 Host에 진입해 아래 동작을 확인한 결과다.

| 영역 | 두 뷰포트에서 확인한 동작 | 확인하지 않은 범위 |
| --- | --- | --- |
| Stories | 로컬 저장, 새로고침 후 제목·본문 유지, v2 JSON 백업의 본문 검증. `cloudBinding=null`. | 계정 기반 서버 저장·게시·공개 독자 왕복. |
| Canvas | 실제 UI에서 리사이저를 열고 **`1920×1080 · 16:9` 요약 표시** 확인. 데스크톱은 레이어 버튼, 모바일은 더보기→레이어 속성 보기로 진입한 뒤 페이지→배경 종이 질감→리사이저 동선 사용. | 모든 대지 크기·편집 도구·출력·협업의 전체 조합. |
| BG3D | 두 뷰포트에서 WebGPU ready. 실제 canvas 크기는 데스크톱 963×682, 모바일 339×522. | 이 실행의 픽셀 정확성, Host 출력 버튼과 실제 계정 장면 저장·복구. |

**오류를 모두 0으로 기록하지 않는다.** 결과 순서대로 원시 `runtimeErrors` 개수는 **[2, 4, 3, 2, 4, 3]**이며 모두 정확한 로컬 origin의 `GET /api/health/capabilities` 또는 `POST /api/studio-realtime/tickets` 404 응답에 대응하는 console 오류로 확인되어 `staticPreviewOnlyErrors`로 분류됐다. 원시 배열과 HTTP 상태·console 기록을 그대로 보존했고, 분류 후 각 케이스의 `frontendErrors=[]`, 버린 runtime 오류는 0개다. 다른 프런트엔드 오류는 실패 조건이다. 별도 analytics·AI status HTTP 404도 원시 기록에 남긴다.

요청 중단 개수 **[201, 345, 362, 205, 349, 349]** 역시 결과 순서대로 보존했다. 새로고침·컨텍스트 종료에 따른 요청 중단에는 공유 collector의 기존 규칙을 적용하며, 이를 요청 실패가 전혀 없었다는 표현으로 바꾸지 않는다.

최초 제품 실행은 **34.05초·exit 1**이었다. 당시 6개 라우트 열림·넘침과 깨진 이미지 없음, Stories 로컬 보존·백업, BG3D 준비는 확인했지만 Canvas 2개 케이스는 복구 완료 전 버튼을 조회해 크기 변경을 실행하지 못했다. readiness 대기와 실제 UI 진입 동선을 수정한 후 최종 실행이 통과했으며, 최초 실패 기록은 보존한다.

최종 원시 결과는 `/Users/hjunkim/Documents/Codex/story-scene-production-route-evidence-final/result.json`, SHA256 **`d5302ba5b0ce94ec94522a4c21ec9a467e07b262e87b37c1eec682b7ec09cf76`**다. 영수증의 UTC 시각은 `05:35:41.276Z`–`05:36:16.217Z`이며, 프로세스 실행 시간 35.41초와 구분해 보존한다. [제품 검사 스크립트](../../scripts/studio-authoring-product-smoke.mts)의 최초 저장본은 실행 본문을 보존하고 검토 초안 header만 설명으로 바꾼 SHA256 **`4b2a9ec3ac6f96a385dbe2871513f60a15514fb1a0c270406dcff8cb7f99c516`**이었다. 커밋 lint에서 사용하지 않는 helper를 발견한 뒤 `clickVisible`·`Locator` type을 제거하고, 저장소 기본 경로를 `process.cwd()` 대신 `import.meta.url` 기준으로 바꿨다. 최신 스크립트 SHA256은 **`4cc0424722f890a1ed4fb25ec3a380d6d922ce28443d0932fe0e23ee2d583b38`**다. 실제 smoke에서는 저장소 경로 환경변수를 명시했으므로 기본값 변경에 의존하지 않았으며, 최신 수정본을 새로 실행한 결과로 앞선 영수증을 재표기하지 않는다.

### 실제 3D 엔진·출력 파일 검사

실제 Three WebGL2 캡처와 LT·PNG·PSD Worker를 사용해 **320×180 PNG 5개와 PSD 1개·3레이어를 생성하고 다시 열었다.** PNG는 `beauty`, `lt-composite`, `color`, `main-line`, `depth`다. beauty PNG와 모든 PSD 레이어, 포즈·카메라 북마크 복원에서 관찰된 픽셀 차이는 0이다. 나머지 PNG 4개는 생성·디코딩·크기를 확인했으며 모든 패스의 픽셀 동일성을 주장하지 않는다.

PSD는 실제 파서로 다시 열어 각 레이어의 픽셀과 표시·불투명도·혼합 상태를 확인했다. 이 결과는 [엔진·파일 검사 스크립트](../../scripts/studio-scene-artifact-smoke.mjs)의 범위이며, 전체 제품 Host에서 출력 버튼을 조작하거나 실제 계정의 장면 저장·복구를 검증한 결과로 확대하지 않는다.

### 게이트 결과와 중단 이력

| 항목 | 현재 기록 |
| --- | --- |
| 전체 타입 이전 실행 | **324.59초 뒤 취소, exit 143.** 검사 완료 결과가 없으므로 통과나 진단 0으로 기록하지 않는다. |
| eager graph 이전 실패 | 총 정적 도달 원본 **18,427,519B**, 허용 **18,377,723B**로 **49,796B 초과·실패**. Radiance를 사용자 의도 시점에 로드하는 수정의 실제 측정 감소량은 **0B**였다. 이 측정 이력은 보존한다. |
| 타입 추출 후 eager graph | **실측 통과, exit 0, 6,894ms.** 1,739모듈·**18,370,549B**, 허용 **18,377,723B**, 여유 **7,174B**. `lazyInvalidated=0`, `opaqueDynamic=0`. 영수증은 `story-scene-authoring-eager-final-measurement.json`이다. |
| 라우트·포인터 기대값 수정 | manifest **50개 통과**는 후속 구조 검사에 포함된다. 포인터 fixture 수정 후 별도 **1파일·2개 통과**도 확인했다. 최초 실행의 실패 개수는 유지한다. |
| 정상 하네스 `final5` | **251.05초, exit 2.** lint 175파일, Secretlint, 문서·레이아웃(creator 루트 2,507파일), 파일 크기, eager graph, architecture, derived isolation은 통과했다. 전체 Web 타입의 자동 heap **3,904MiB**·샤드 **2MiB** 실행은 전체 프로그램 preflight에서 **SIGABRT**로 중단됐다. 진단 출력 전이며, 뒤에 예정된 API 타입·변경 단위 테스트는 실행되지 않았다. |
| 전체 Web 타입 재시도 | **471.99초, exit 2.** 자동 조정을 끈 **8GiB heap·단일 worker·2MiB 소스 한도** 재시도도 whole-program/preflight에서 **SIGABRT**로 중단됐다. 전체 타입 완료 결과는 없으며, 같은 명령 체인의 후속 API 검사는 실행되지 않았다. 전체 Web 타입 통과는 계속 미확인이다. 다른 타입 worker가 없는 상태를 확인했으며, 정상 push 단계에 계획한 12GiB 재시도는 아직 시작하지 않았다. |
| 별도 전체 API 타입 | **69.02초, exit 0.** `NODE_OPTIONS=--max-old-space-size=2048 pnpm --filter @webtoon-nest/api run typecheck`를 독립 실행하여 API·브라우저 작업 세션·Postgres tools의 3개 tsconfig 모두 통과했다. 중단된 Web 명령 체인에서 실행된 결과와 구분한다. |
| Production bundle 빌드 | **483.56초, exit 0.** `pnpm run build:bundle` 통과. 이 명령의 빌드 성공을 전체 Web 타입 또는 정상 하네스 통과로 확대하지 않는다. |
| Studio bundle 검사 | **0.96초, exit 0.** `pnpm run check:studio-bundle` 구조 검사 통과. 기존 저장소 설정에서 크기 ratchet은 비활성 상태이며, 이번 변경으로 해제한 것이 아니다. 참조 한도 초과 telemetry는 25개 중 15개로 별도 보존한다. |
| 실제 제품 라우트 | **제한적 smoke 통과**, 6개 케이스·22개 단계·35.41초·exit 0. 실제 Host의 위 동작은 확인했으나 실서버 연동과 전체 Host 기능 범위는 미검증이다. |
| 정상 커밋·push·PR·CI | 정상 커밋 시도는 **24.66초·exit 1**. 새 제품 smoke 스크립트의 미사용 `clickVisible` helper에서 ESLint `no-unused-vars` 1건으로 거절됐고 lint-staged는 원상 복구했다. 기존 제품 런타임 오류가 아니다. helper와 경로 기본값을 수정했으며, 다음 정상 커밋·push·PR·CI는 `pending`이다. |

첫 정상 커밋 실패의 원본 로그·영수증은 보존하고, 보존용 이름 `story-scene-authoring-normal-commit-attempt1.log`·`story-scene-authoring-normal-commit-attempt1-receipt.json`으로도 남겼다. 재시도는 별도 attempt2 기록으로 구분할 예정이다.

현재 production bundle에서 보고한 크기는 다음과 같다. 단위는 KiB이며 행 사이에 포함 관계가 있으므로 합산하지 않는다. 기준선 비교 telemetry는 **27 within·7 improved·0 regressed·0 unbaselined**였다. 구조 검사 통과를 모든 참조 크기 한도 충족으로 표현하지 않는다.

| 번들 집계 | 청크 수 | raw KiB | gzip KiB |
| --- | ---: | ---: | ---: |
| Studio | 545 | 7,538.6 | 2,502.4 |
| StudioPage | — | 2,473.0 | 766.8 |
| afterApp | 491 | 6,478.6 | 2,150.7 |
| app | 54 | 1,060.0 | 351.7 |

타입 재시도 로그는 `story-scene-authoring-full-web-types.log`, 영수증은 `story-scene-authoring-full-types-final-receipt.json`이다. 독립 API 로그는 `story-scene-authoring-api-types-independent.log`, 영수증은 `story-scene-authoring-api-types-independent-receipt.json`이다. 빌드·번들 결과는 `story-scene-authoring-build-receipt.json`에 기록됐다. 출력에 함께 나타나는 **2026-10-01 runtime eager 수치는 과거 기준 자료**이며 이번 실행에서 새로 측정한 결과로 사용하지 않는다.

재실행에 사용하는 명령 형식은 다음과 같다. 명령의 기재 자체가 최종 실행 완료 영수증은 아니다.

```bash
STUDIO_BROWSER_EXECUTABLE=/path/to/chrome node scripts/studio-authoring-browser-smoke.mjs
STUDIO_CHROME_PATH=/path/to/chrome node scripts/studio-scene-artifact-smoke.mjs
pnpm harness:verify --base=f82fb1c7c8adbc656d55438e1a1d5f3b2429eafc
TOONSTUDIO_TYPECHECK_AUTO_TUNE=0 TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES=2097152 pnpm run typecheck:web --heap-mb 8192 --worker-concurrency 1
NODE_OPTIONS=--max-old-space-size=2048 pnpm --filter @webtoon-nest/api run typecheck
pnpm run build:bundle
pnpm run check:studio-bundle
```

브라우저 결과 위치는 `artifacts/studio-authoring/browser-smoke.json`, 3D 결과 위치는 `artifacts/studio-scene-artifacts/scene-artifacts.json`이다. 해당 디렉터리의 원고·SVG·PNG·PSD·스크린샷 및 파일 SHA256을 실행 스냅샷에 연결한다. 아직 확정하지 않은 실행 시각·로그·최종 소스 해시는 JSON에서 `null`로 유지하고 통합 담당자가 실제 영수증으로 채운다.

소스 지문은 `git diff --name-only -z HEAD`와 추적되지 않은 파일 목록의 합집합에서 `docs/`를 제외하고 경로순 정렬한 `[상대 경로, 파일 바이트 SHA256]` 배열을 공백 없는 UTF-8 JSON으로 직렬화하여 계산한다. 삭제 경로는 `null`, 심볼릭 링크는 링크 대상 문자열의 바이트를 사용한다. 다음 세 스냅샷을 구분하며 경로별 값과 비교 근거를 JSON continuation에 보존한다.

| 스냅샷 | 비문서 경로 수 | 정규화 SHA256 | Cloud/Mac 비교 |
| --- | ---: | --- | --- |
| 제품 검사 스크립트 추가 전 | 176 | `933b4e68eec6d8025058d614ffb0705e43c0fec19d76377219191e0f2949c9d5` | 당시 직접 읽기 일치 |
| 제품 검사 스크립트 최초 추가 후 | 177 | `f47453c8d7e778966033bccb9b17aa5f8bea52d0876258d93112218cef6b26e4` | 181개 경로 Mac 전달 후, staging 이전 PID 12403에서 직접 읽기 일치 |
| 커밋 lint 수정 후 현재 | 177 | `1edacad5e7fabccc5a302904e7ff2bd9d138f39e4cd99d034e65059d72ee2ef6` | Cloud만 확인, 최신 Mac 전달·재해시 대기 |

최신 행 목록은 `/workspace/scratch/8e303f8c9282/authoring-latest-source-fingerprint.json`이다. 이전 두 번의 일치를 최신 수정본 일치로 확대하지 않는다. 최종 커밋 일치와 검사 전체 기간의 불변성도 아직 미확인이다.

## target — 남은 확인과 적용 상태

원본 Tooning Plus의 로그인 후 스토리즈·3D 스튜디오·에디터 내부 동작은 현재 연결에서 대조하지 못했다. 이전 Mac REA의 공개 페이지·로그인 모달 관찰 성공은 기존 기록으로 보존한다. 작업용 CDP 연결 실패와 originating browser context 오류는 해당 연결 경로의 한계이며, REA 전체가 작동하지 않는다는 뜻으로 표현하지 않는다.

최신 CoreGraphics의 Tooning 제목 대상 조회는 일치 0개였다. 이는 해당 조회에서 조작 대상을 찾지 못한 결과이며, 사용자의 로그인·로그아웃 상태를 입증하지 않는다.

추가 REA 읽기 확인에서 **6.9 도움말은 정상**이었다. CDP 63456을 통한 정확한 origin `https://plus.tooning.io` 조회는 `provider_unavailable`·`endpoint_unreachable`, exit 1이었다. Tooning 표식 주 Chrome 프로세스 일치는 0개였고 targetId·windowId를 확보하지 못해 인증된 내부 화면을 관찰하지 못했다. 이는 로그아웃 판정이 아니다. 다른 9224 세션·프로필·쿠키에는 접근하지 않았다.

실서버 계정의 저장·릴리스 게시·표지 저장소·복구·팀 권한, 위 제한적 smoke를 넘어선 전체 Host 동선, 전체 Web 타입·정상 하네스·최신 소스 및 최종 커밋 무결성·원격 CI·운영 반영은 각각 추가 증거가 필요하다. 실제 제품 라우트의 제한적 smoke, 독립 전체 API 타입, production bundle 빌드와 번들 구조 검사는 위의 실행 범위에서 통과했다. 테스트 환경의 API 경계 통과와 실제 엔진 출력도 해당 범위 안에서 보고한다. 공개 자료와 확인된 요구를 바탕으로 자체 구현했지만, 원본의 인증된 전체 기능·오류·내보내기·협업과 동등함을 입증한 상태는 아니다.
