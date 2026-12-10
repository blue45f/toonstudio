# 잔여 제작 기능 통합

**2026-12-10 · 원격 push 전 기록** — 기준 main `24e9c52747ff507f8eac2e60d589830a9384f46c`까지의 변경을 작업 브랜치에 통합했다. 로컬 통합 커밋은 `3d79f96f6d3c990b827694cd2c2717f1717b6214`이며 정상 훅을 거쳐 **38.95초·exit 0**으로 완료했다. 작업 트리는 깨끗했고 훅이 바꾼 소스는 0개였다. 이 문서의 상태는 `migration`이다. 이후 원격 브랜치·PR·CI 상태는 해당 PR에서 추적한다.

## current — 스토리 저장·복구와 페이지 폭

기준 main이 `5f45d082`에서 27개 커밋 전진했다. 병합 전 `merge-tree`에서 확인한 `StudioStoryWorkspace.tsx`, `StudioStoryWorkspace.lifecycle.test.tsx`, `useStoryWorkspace.ts`, `packages/contracts/package.json`의 충돌 4개를 해결했다. 계약 패키지의 양쪽 내보내기를 모두 유지했다.

- 서버의 저장 응답이 유실되면 다시 읽어 확인한다. SQLite 저장 컨트롤러가 처리 중인 작업과 종료 저장을 함께 관리하고 정상 저장·재시도에서 `cloudBinding`을 보존한다.
- 복구 원문을 별도로 보관하고 사용자가 명시적으로 전환하기 전에 이동용 백업을 만든다. A에서 B로 복구한 뒤 확인 읽기에 실패한 경우 사용자가 선택할 때까지 이전 A의 재시도가 SQLite의 B를 덮지 못하게 한다.
- `story`와 `stories` 모두 인증 상태를 반영한다. `creative-workspace-story-browser`에서 생성 설정의 검색 범위를 `story-generation-settings`로 한정했다.
- 파일 이미지 추가·선화 추적은 실제 페이지 폭을 사용한다. 100px·1920px를 확인했고 폭이 없으면 720px를 사용한다. 가져오기 대기 중 로컬 또는 원격에서 폭이 바뀌면 이전 크기 기준의 결과를 적용하지 않는다.

| 실행 시점 | 결과 | 확인한 범위 |
| --- | --- | --- |
| 스토리 통합 후, 폭 수정 전 | **11파일·157개 통과** · exit 0 · 68.32초 · Vitest 65초 | `useStoryWorkspace`, SQLite 컨트롤러, 공개 UI, 저장·복구 등 |
| 같은 시점의 실제 제작 패널 | **exit 0 · 53.29초** | 실제 SQLite Worker·OPFS, 데스크톱·모바일의 저장·재열기·백업·벡터 편집·대비 검사. AI 응답만 고정 |
| 폭 관련 파일 4개 반영 후 | **5파일·104개 통과** · exit 0 · 43.09초 | 이미지 추가·선화 추적의 페이지별 폭과 가져오기 대기 중 변경 거절 |

검사 범위가 겹쳐 개수를 합산하지 않는다. 스토리 검사와 패널의 index tree는 `de123e7feb485cfeefc68bab4503791a32243617`다. 패널의 원시 보고서 SHA256은 `96398aa94388cbe08c0406ef8821fb1cf795567d9522bf62382c84c1f189696f`로 이전과 같았다. 회귀 실행 이름은 각각 `story-scene-authoring-reconciled-tests`와 `story-scene-authoring-reconciled-width`다.

정상 통합 커밋의 부모는 `74de8adfb84f7b79ed463ab71a6dbd78ef6d62fb`와 위 기준 main이다. 커밋 전후 트리는 모두 `7d646cd1495f5877b9c15d975717fc1cd9e77d25`다. 기준 main 대비 195개 변경 경로 중 191개가 비문서 경로이며 Mac 소스 지문은 `b656e84e141887fdfcbfbf77ade0c881a839440750f950364503e9c49df5a12c`다. 경로별 근거는 `/Users/hjunkim/Documents/Codex/story-scene-authoring-reconciled-source-manifest.json`에 있다.

**검증 경계** — `74de8adf`의 게이트는 새 충돌 해결을 위해 4,607/35,901개 파일에서 중단했다. 부분 진단 0개, 725.66초·exit 143이며 전체 통과 판정은 없다. `3d79f96f`의 전체 타입·정상 게이트 완료 결과는 이 기록에 포함되지 않는다. 제품 빌드·번들·실제 제품 라우트의 마지막 실행은 `a468b85f` 기준이다. 당시 타입 표기의 JavaScript 동일성 검사는 뒤이어 변경한 SQLite·페이지 폭 동작까지 검증하지 않는다.

[실행별 JSON 기록](story-scene-editor-validation.json)의 `story-local-store-integration` 안에서 마지막 `checkpointUpdates` 항목이 이 기록의 기준점이다. 이전 상태 값은 관찰 당시 이력이다.

## 이전 통합 이력 — 5f45d082 기준

- 구현 시작 main: `227919985f8553d6b10f17049a392afceb0fedb9`.
- 구현 커밋: `478284c52b859f7b6cfa4ac0919236a446524aea`.
- 통합한 main: `5f45d082f7fef8175a846aa210520dacf68ecfbb`. 이전 검증 기준 `f82fb1c7c8adbc656d55438e1a1d5f3b2429eafc` 이후 18개 커밋을 포함한다.
- 로컬 통합 커밋: `a468b85f5f9c6570b00d50af8929978058311d6c`. 두 부모는 구현 커밋과 위 main이다. **작업 브랜치의 로컬 통합이며 main 브랜치 병합·원격 업로드·운영 배포는 아니다.**
- 당시 로컬 HEAD: `74de8adfb84f7b79ed463ab71a6dbd78ef6d62fb` — 전체 타입 진단 수정 후 정상 훅으로 만든 커밋이다. 훅이 바꾼 소스는 0개였다.
- 당시 Mac의 통합 기준 main 대비 변경 경로는 190개, 비문서 경로는 186개다. 소스 지문은 `9b71bc80ad02c4636b9df276987dec385bd89900e615ad2d7ee4c4bb5e473355`다. 앞선 통합 커밋의 189개·185개 경로와 지문은 이력으로 보존한다. Cloud 전체 트리와 Mac 통합본의 일치를 주장하지 않는다.
- 기존 조사·초기 구현: [스토리·3D 장면·에디터 제작 흐름](story-scene-editor-authoring.md).
- 문서·협업 계약: [에디터 문서 계약](editor-document-contract-gaps.md).
- 실행 이력: [검증 결과 JSON](story-scene-editor-validation.json). 최상위 영수증과 이전 continuation은 그대로 보존하고, 최신 통합 결과는 `story-local-store-integration` continuation에 추가했다.

### 5f45d082에서 적용한 저장·복구 계약

main에 추가된 SQLite 저장·종료·복구 처리를 기준으로 기존 스토리 표지·대화·본문 버전·서버 게시 기능을 연결했다. 두 충돌 파일을 해결한 뒤 AI 내부 17개 파일을 반영했다. `StudioStoryStorageStatus.tsx`와 게시·저장 결합 회귀 파일은 새로 추가했다. 기존 복구 원문 형식·namespace·해시 ID와 종료 저장 큐는 유지한다.

| 경계 | 통합 후 동작 |
| --- | --- |
| 정상 저장과 복구 | 정상 SQLite 읽기·저장에서는 v2 문서의 서버 연결과 개인 기록을 보존한다. legacy 가져오기와 출처 불명 복구에서는 외부 연결을 제거하며 원문은 남긴다. |
| 작품 전용 기록 복사 | 해당 작품의 종료 저장이 끝날 때까지 기다린다. 실제 발급 영수증으로만 CAS를 수행하고, 기존 원고나 다른 writer의 변경을 임의로 덮어쓰지 않는다. |
| 저장 응답 유실 | 첫 CAS 전에 원래 영수증을 보관하여 저장 완료 응답과 확인 읽기가 모두 실패해도 자신의 미확정 저장만 재확인한다. |
| 서버 작품 재열기 | SQLite 최초 읽기 이후 원격 작품을 확인한다. 사용자가 편집하거나 명시적으로 복구한 원고는 자동으로 교체하지 않는다. 서버 진입 중에도 저장 상태·재시도·원본 다운로드·복구 선택을 사용할 수 있다. |
| 저장 후 이동 | 로컬 보존 완료를 기다린 뒤 전체 문서를 비교한다. 캐시 대기 중 대화나 본문 버전만 수정해도 자동 이동을 보류하고 현재 화면을 유지한다. |
| 늦은 비동기 응답 | 문서 교체 세대와 실제 인증 세대를 확인한다. 같은 ID 원고를 복원하거나 계정이 A→B→A로 바뀐 뒤 도착한 응답이 연결·캐시·릴리스를 되살리지 못한다. |

### 전체 게이트 실패와 타입 수정 후 재검증

`a468b85f5f9c6570b00d50af8929978058311d6c`와 소스 지문 `13c64e08a422164384cbe584d9b91d3c277f086a3a4554ac631715082ec153cd`에서 실행한 첫 정상 `pnpm run harness:verify --pre-push`는 **1,591.14초·exit 1**로 완료했다. Web 타입 검사는 **35,901/35,901개 파일·진단 8개**, `complete=true`, `finalSnapshot.fastVerified=true`이며 실행 중 소스는 바뀌지 않았다. 완료된 실패 결과이며, 뒤에 연결된 API 타입·변경 단위 테스트는 이 실패 체인에서 실행되지 않았다.

| 진단 위치 | 수 | 수정 내용 |
| --- | ---: | --- |
| `MarketReviewCurationControl.test.tsx` | 1 | 통합 main에서 들어온 테스트의 오류 kind를 실제 offline 계약에 맞춤. |
| `studio-authoring-source-sync.test.ts` | 3 | 빈 CRDT baseline의 `never` 추론을 명시적 타입으로 보완. |
| `studio-authoring-source-commands.test.ts` | 2 | 말풍선 fixture의 union `params`를 타입·helper로 한정. |
| `studio-authoring-insertion.ts` | 1 | `name` 메타데이터를 포함하는 실제 반환 타입 `Extract<El, { type: "image" }>`을 사용. |
| `studio-procedural-source-transition.test.ts` | 1 | 이미지 fixture의 `name` 메타데이터 타입을 보완. |

수정한 5개 파일 중 4개는 테스트이며, 생산 코드 변경은 삽입 함수의 타입 표기다. **TypeScript 6.0.3으로 수정 전후를 변환한 JavaScript가 동일**했고 SHA256은 `8c516bea8397901e76fb263c625d0c3bc4aec9e5a24fd8e490ebfacf5545d3a7`다. 근거는 `story-scene-authoring-type-fixes-runtime-equivalence.json`에 있다. 이 확인으로 생산 런타임 변경이 없음을 확인했으며, 기존 빌드 증거는 그대로 사용하되 `74de8adf`에서 새 빌드를 실행했다고 표시하지 않는다.

타입 수정 후 집중 회귀는 **4파일·29개 통과, exit 0**다. commands 10개·market 10개·live 4개·transition 5개이며, 전체 실행 **12.96초**와 Vitest 보고 **10.54초**를 구분한다. 로그·보고서·영수증의 공통 이름은 `story-scene-authoring-type-fixes-tests`다. 정상 수정 커밋은 **7.40초·exit 0**, HEAD `74de8adfb84f7b79ed463ab71a6dbd78ef6d62fb`이며 훅의 소스 변경은 0개였다.

`74de8adf`의 정상 게이트는 16GiB heap·단일 worker·2MiB 소스 샤드로 실행했다. `24e9c527`과 충돌 4개를 확인해 **4,607/35,901개 파일·부분 진단 0개에서 중단**했고 725.66초·exit 143을 기록했다. 저장 보고서의 SHA256은 `ab275cb1d66410b556a6a1574f7dc116fa3987ffff3cd9d58f716d132644bc4f`, 실행 이름은 `story-scene-authoring-type-fixes-pre-push-gates`다. 당시 186개 비문서 경로 지문은 `story-scene-authoring-type-fixes-source-manifest.json`에 있다.

첫 전체 Web 결과는 `/Users/hjunkim/Documents/Codex/story-scene-authoring-main-integration-web-types.json`, SHA256 `6d4278ab88dd1f7f7b04d30caa8187c1f115a4318c0c411a344d9560aaf0f3ff`다. 해당 타입 입력 지문은 `9066a991471533addbf2d223b41d3593fc09edcac6e4b72834a8ac310903ce6b`이며 정상 하네스 로그는 `story-scene-authoring-main-integration-pre-push-gates.log`다. JSON의 기존 시작 시점 기록은 보존하고 같은 continuation에 완료 실패·수정·재실행 기록을 추가했다. 현재 상태는 마지막 `checkpointUpdates` 항목에서 확인한다.

### 통합 단계와 타입 수정 후 실행한 검사

| 실행 | 결과 | 검증 범위 |
| --- | --- | --- |
| 고정 lockfile 설치 | `pnpm install --offline --frozen-lockfile`, **exit 0·4.46초** | 5f45d082의 의존성 설치. |
| 저장·복구·게시·UI 집중 회귀 | **10파일·127개 통과, exit 0·15.99초** | 단일 worker. SQLite·종료 저장·캐시·표지·대화·본문 버전·publication-storage 8사례와 페이지 크기 fixture. |
| 실제 제작 패널 브라우저 | **exit 0·12.57초** | 실제 SQLite Worker·OPFS, 저장 후 재열기, 표지·대화·버전·백업, 벡터 편집·v7 왕복·SVG Worker. AI 응답만 고정 입력. |
| 대비·레이아웃 | 두 뷰포트 × dark/light × 기본/높은 대비 통과 | Story 53개·Editor 39개 노드씩 `color-contrast` 통과. 위반·미해결 0, 수동 보완한 네이티브 select의 최소 대비 **16.024703087632705:1**. |
| 독립 코드 검토 | 새로 확정할 P0/P1 문제 없음 | 저장 영수증·CAS·종료 큐·복구·인증·이동 경계의 정적 검토. 실행·타입 검사 결과로 확대하지 않는다. |
| 정상 통합 커밋 | **exit 0·18.55초** | 정상 훅 사용. 커밋 `a468b85f5f9c6570b00d50af8929978058311d6c`, 작업 트리 clean, 훅의 소스 변경 0개. |
| 최신 production build | **exit 0·504.55초** | 위 통합 커밋의 제품 빌드와 postbuild 라이선스 목록 614항목·CSP inline hash 1개 검사 통과. |
| 최신 번들 구조 | **별도 실행 exit 0·2.86초** | 빌드 wrapper 종료 후 정상 명령으로 따로 확인. 기존 비활성 크기 ratchet과 비차단 관찰 15건 유지. |
| 최신 실제 제품 라우트 | **6케이스·22단계, exit 0·검사 106.22초** | preview·wrapper 포함 109.22초. 정상 Vite API 프록시·오프라인 fallback 설정에서 제한적 smoke 통과, 실서버 미검증. |
| 첫 전체 Web 타입·정상 하네스 (`a468b85f`) | **실패, 35,901/35,901개·진단 8개** | 정상 하네스 1,591.14초·exit 1. 이후 API 타입·변경 단위 검사는 실행되지 않음. |
| 타입 수정 집중 회귀 | **4파일·29개, exit 0·12.96초** | Vitest 10.54초. commands 10·market 10·live 4·transition 5. |
| 정상 타입 수정 커밋 | **exit 0·7.40초** | `74de8adf`, 정상 훅 사용·훅의 소스 변경 0개. |
| 전체 타입·정상 하네스 (`74de8adf`) | **중단, exit 143·725.66초** | 4,607/35,901개 파일·부분 진단 0개. 새 main 충돌 해결을 위해 중단. |
| 정상 push·원격 SHA·PR·CI | **대기** | 완료 결과 없음. |

집중 테스트의 시작·종료 index tree는 모두 `b2a79372c0051e5cc5a644e05fdfe2237f244f0f`였다. 로그·JSON 보고서·영수증 이름은 `story-scene-authoring-main-integration-tests-attempt1`이다. 실행은 통합 커밋 생성 전이므로 실행 당시 HEAD와 최종 커밋을 JSON에서 구분한다.

당시 패널의 page error·console error·failed request는 각각 0이며, 데스크톱 1440×900·모바일 375×812에서 가로 넘침 0px·깨진 이미지 0·작은 조작 영역 검사에서 위반 0이었다. 통합 담당자가 두 Stories 스크린샷을 열어 읽기 상태와 잘림·겹침이 없음을 확인했다. 네이티브 검사에서는 1920×1080, 프로젝트 v7, 연결 말풍선 원본, 프레임 좌표 88개와 커밋 3회를 확인했다. 전체 접근성 규칙이나 전체 제품 Host의 실서버 흐름을 검사한 결과는 아니다.

당시 패널 보고서는 `artifacts/studio-authoring/browser-smoke.json`, SHA256 `96398aa94388cbe08c0406ef8821fb1cf795567d9522bf62382c84c1f189696f`다. 로그·영수증 이름은 `story-scene-authoring-main-integration-browser-attempt1`이며, 실행 스크립트 SHA256은 `17857d643d18dde948b1c57222f56085a1351e76404c17342a9d068177ae15cb`다. 검사 스크립트는 제품 설정과 같이 SQLite를 사전 번들링에서 제외하여 ESM 옆의 실제 WASM을 읽는다.

통합 커밋 당시 Mac의 185개 비문서 경로 지문은 `story-scene-authoring-main-integration-source-manifest.json`에 있다. 커밋 전 index tree는 `5a41f89194d7ad3a4df2c14f9d2fdf0f9c11c587`였으며, 정상 커밋 뒤에도 소스 지문 `13c64e08a422164384cbe584d9b91d3c277f086a3a4554ac631715082ec153cd`가 유지됐다. 이 지문은 통합 main 대비 변경 파일을 경로순으로 정렬한 `[상대 경로, 바이트 SHA256]` 배열의 공백 없는 UTF-8 JSON SHA256이다.

### a468b85f에서 완료한 빌드와 실제 제품 라우트

통합 커밋 `a468b85f5f9c6570b00d50af8929978058311d6c`의 `pnpm run build:bundle`은 **exit 0·504.55초**에 완료했다. postbuild에서는 라이선스 목록의 pnpm 항목 614개와 CSP의 해시된 inline block 1개 검사가 통과했다. 빌드 성공 영수증을 기록한 뒤 원래 DC 세션의 부모가 종료되어 wrapper가 끝났으므로, 빌드와 번들 게이트 전체 명령 체인이 한 번에 완료됐다고 기록하지 않는다. `pnpm run check:studio-bundle`은 **별도 정상 실행에서 exit 0·2.86초**로 통과했다.

빌드 메타데이터의 Git SHA는 위 통합 커밋과 같고 build ID는 `9278b0249bd4`다. 메타데이터 파일 SHA256은 `35797209ac783a27f83d53603f9d91499f2e50fb04e89f00804db5b8590f7941`이다. 두 실행의 영수증은 `story-scene-authoring-main-integration-build-receipt.json`에, 로그는 각각 `story-scene-authoring-main-integration-production-build.log`·`story-scene-authoring-main-integration-bundle-gate.log`에 있다.

| 최신 번들 집계 | 청크 수 | raw KiB | gzip KiB |
| --- | ---: | ---: | ---: |
| Studio | 545 | 7,534.6 | 2,501.1 |
| StudioPage | — | 2,473.0 | 766.8 |
| afterApp | 491 | 6,478.6 | 2,150.7 |
| app | 54 | 1,056.0 | 350.4 |

집계에는 포함 관계가 있으므로 합산하지 않는다. 기준선 비교는 **27 within·7 improved·0 regressed·0 unbaselined**다. 크기 ratchet은 기존 비활성 설정을 유지했으며 비차단 참조 크기 관찰 15건을 보존한다. 출력의 **2026-10-01 runtime eager 수치는 재측정하지 않았다.**

최신 실제 제품 라우트 검사는 **6케이스·22단계 모두 통과**, `frontendOutcome=passed-limited-smoke`, `serverOutcome=not-verified`다. 검사 프로세스는 **106.22초**, preview와 wrapper를 포함한 전체 실행은 **109.22초**, exit code는 0이었다. 원시 보고서의 관찰 시각은 **2026-12-10 15:50:08.791–15:51:52.978 KST**(`06:50:08.791Z`–`06:51:52.978Z`)이며 실행 시간 수치와 구분한다.

| 영역 | 데스크톱·모바일에서 확인한 동작 | 범위 제한 |
| --- | --- | --- |
| Stories | 실제 SQLite 저장, 새로고침 후 제목·본문 유지, v2 백업 | 실서버 저장·게시 왕복은 미검증. |
| Canvas | 실제 Host의 대지 크기 요약 `1920×1080` | 모든 편집·출력 조합은 미검증. |
| BG3D | 두 뷰포트 모두 WebGPU ready, canvas 963×682·339×522, 폴백 표시 없음 | 이 실행의 픽셀 정확성은 미검증. |

담당자가 이 실행의 기존 데스크톱·모바일 BG3D·Canvas 캡처를 열어 BG3D의 에셋 미선택 상태 시작 격자·조작 UI와 Canvas의 `1920×1080` 요약·크기 입력란을 확인했으며, 별도 재실행이나 3D 자산 배치 검증은 아니다.

각 케이스의 가로 넘침·깨진 이미지와 원시 `runtimeErrors`·console 오류·HTTP 실패·요청 실패는 모두 0이다. preview 전용 오류·프런트엔드 오류·버린 진단도 각 케이스에서 0으로 확인했다. 소유한 검사 브라우저를 닫고 preview(port 50868, PID 57929)를 종료했다.

**이번 preview는 정상 Vite 설정의 API 프록시와 오프라인 fallback을 포함한다.** `vite preview --config apps/web/vite.config.ts`와 기존 `createLocalApiProxyConfig`를 사용했고 브라우저에서 고정한 응답은 `GET /api/auth/session`의 게스트 응답뿐이었다. 원시 오류 0은 이 설정에서의 관찰이며 실제 백엔드 저장·게시 성공을 입증하지 않는다. 이전 API 없는 정적 서버 실행의 404·요청 중단 기록은 아래 이력에 그대로 보존했다.

원시 제품 보고서의 `expectedBuildShaVerified`는 **false 그대로**다. 외부 Python wrapper가 preview 시작 전에 `dist/.vite/build-meta.json`의 Git SHA와 대상 커밋의 일치를 확인한 근거를 별도로 기록했으며 원시 필드를 수정하지 않았다.

최신 원시 결과는 `/Users/hjunkim/Documents/Codex/story-scene-production-route-evidence-main-integration/result.json`, SHA256은 `27a2a2d0d3b2334d99ae5e350a89aab270d6d0ae307a54deab96f5663177f6b4`다. 실행 영수증은 `story-scene-authoring-main-integration-product-routes-receipt.json`이다.

### 정상 커밋과 전체 타입의 후속 이력

이전 구현의 두 번째 정상 커밋은 **exit 0·6.17초**, 커밋 `478284c52b859f7b6cfa4ac0919236a446524aea`로 완료했다. 훅 적용 후 177개 소스 지문은 `a6359a31780a144d3a7d7ad3c224e19fda0372b3aae9859e58a2d0e643d4af74`였고 당시 Cloud/Mac 일치를 확인했다. 첫 커밋의 lint 실패 기록은 별도로 남긴다.

정상 push의 12GiB 타입 검사는 preflight와 **216/35,877개 파일**까지 진행한 뒤 자원 설정 조정을 위해 중단했다. 당시 관찰 진단은 0개였으며 전체 통과 결과는 아니다. 16GiB 실행은 **7,487/35,877개 파일·진단 1개**에서 최신 main 통합을 위해 중단했다. 진단은 `studio-page-canvas-size.test.ts`의 legacy fixture에 대한 `TS2559`였다. `PageState` 타입을 명시해 수정했고, 실제 `canvasW` 필드를 추가하거나 제품의 fallback 동작을 바꾸지 않았다. 관련 런타임 22개 검사는 위 127개 실행에 포함되어 통과했지만, 최신 전체 타입 통과는 아직 확인하지 않았다.

두 실행 모두 정상 push 완료 전 중단했으며 원격 브랜치를 만들지 않았다. 입력이 바뀐 최신 통합본에 이전 타입 진행 수를 재사용해 완료로 기록하지 않는다. 로그는 각각 `story-scene-authoring-normal-push-12g-interrupted.log`, `story-scene-authoring-normal-push-16g.log`이며 부분 checkpoint도 보존했다.

## current — 이번에 연결한 기능

| 영역 | 동작과 저장 |
| --- | --- |
| 스토리즈 표지 | PNG·JPEG·WebP 실제 디코딩, 교체·제거·설명, 마지막 선택만 적용. 2MiB 입력, 16MP 디코딩, 최대 변 2048px. 기존 작품 미디어 저장 경로 재사용. |
| 질문·수정 대화 | 생성·질문·수정 요청 구분, 최근 40개 대화. 질문은 본문을 바꾸지 않고 수정안은 검토 후 적용. 본문이 바뀌었다 돌아오는 경우에도 오래된 수정안은 거절. |
| 본문 버전 | 적용·복원 전 원문과 직접 보관한 본문을 최근 10개 유지. 표지·설정·대화는 본문 복원으로 지우지 않음. |
| 스토리 보존 | SQLite 영수증·CAS·종료·복구 계약, v2 백업과 v1 이관, 총 8MiB 한도, 서버 표지 바이트 백업. 정상 저장의 서버 연결과 개인 기록 보존. |
| 서버 작품 | 별도 draft Work 생성, 기존 작품은 소유자·revision 확인 후 원래 baseRevision으로 저장. 공개 story는 허용 필드만 포함하고 개인 대화·본문 버전은 제외. |
| 게시·공유·리메이크 | 저장→동일 revision 릴리스→승인→게시 응답 확인 후 링크 표시. 게시 취소, 공개 원작의 리메이크 허용 확인, 새 작품으로 연결. 운영 게시 실행은 아직 하지 않음. |
| 독립 스토리 라우트 | `/studio/stories`, 작품·원작에 결박된 경로, 실제 작품 관리·공개 독자와 연결. 캔버스 페이지와 텍스트 작품을 구분. |
| 에디터 생성 원본 | 말풍선·연결 말풍선·16파트 캐릭터 삽입 후 선택 Inspector에서 재편집. 위치·크기·반전·출처 보존, 최신 선택·권한 재확인. |
| 네이티브 컷 | 꼭짓점·모서리 반경을 원본으로 보관하고 실제 polygon frame과 컷 폴더를 한 번에 커밋. |
| 실제 대지 | 9종 프리셋·직접 입력, 페이지별 폭, 1920×1080 절대 크기. 저장·협업·포인터·가이드·화면 맞춤·출력 연결. |
| 이미지 소비 경계 | 생성 원본을 렌더링·썸네일·픽셀 편집·개별 출력·Skia PNG 준비 경로에서 읽고 임대를 해제. |
| 3D 출력 검증 | 기존 실제 Three 캡처와 LT·PNG·PSD Worker를 연결한 파일 왕복 검사. 포즈·카메라 북마크 복원과 PSD 각 레이어 픽셀 확인. |

AI 제작 방식은 기존 provenance 5개 항목을 재사용한다. AI 수정안을 실제 본문에 적용하면 직접 제작 상태를 AI 보조 제작으로 바꾸며, 사용자가 게시 전에 확인할 수 있다. 공개 문서는 일반 텍스트로 렌더하여 본문에 포함된 HTML을 실행하지 않는다.

## 이전 기준의 실행 이력

아래는 최신 main 통합 전의 실행 이력이다. 각 실행은 당시의 작업 스냅샷을 검증했으며 현재 통합본의 결과는 앞 절에 따로 기록한다. 서로 중복되는 파일·테스트가 있어 개수를 합산하지 않는다. 기존 JSON의 41파일·334개 통과는 이전 기준 커밋의 영수증으로 그대로 보존한다. 이번 결과나 최종 통합본의 통과 수로 바꾸어 기록하지 않는다.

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

최신 main 통합 전의 **`browser-final2` 실행은 35.08초에 통과**했다. 같은 2개 뷰포트·2개 테마·2개 대비 설정에서 실제 UI·소스 command·Worker를 사용했다. 그 시점의 원시 보고서를 다시 읽어 page error·console error·failed request가 모두 0임을 확인했다. 각 설정의 Story·Editor 결과는 위반과 미해결 항목이 모두 없고, `color-contrast` 통과 노드는 각각 51개·39개다. 네이티브 select는 각 설정에서 수동 보완했으며 그 실행의 원시 측정 최소 대비는 **16.024703087632705:1**이었다. 이 값은 해당 실행의 원시 보고서에서 재확인한 결과다. 네이티브 select의 고유 요소 수는 별도로 확정하지 않는다. 로그 식별자 끝부분은 `browser-final2.log`다.

이 검사는 실제 UI·문서·Paper 기하 엔진·출력 Worker를 별도 검사 화면에 연결한다. AI 응답은 고정 입력이며 유료 생성이나 실서버 게시를 호출하지 않는다. 실제 제품 라우트와 전체 Host의 진입·권한·서버 저장 체인은 별도 검증 대상이다. 검사 범위는 [브라우저 스크립트](../../scripts/studio-authoring-browser-smoke.mjs)에 명시한다.

### 실제 제품 라우트의 제한적 smoke

통합 전 최종 제품 실행은 **35.41초·exit 0**, `frontendOutcome=passed-limited-smoke`, `serverOutcome=not-verified`다. 데스크톱 1440×900·모바일 375×812 각각의 Stories·Canvas·BG3D **6개 케이스에서 22개 단계가 모두 통과**했다. 가로 넘침과 깨진 이미지는 없었으며, 검사에서 소유한 브라우저는 종료했다. 이는 실제 제품 Host에 진입해 아래 동작을 확인한 결과다.

| 영역 | 두 뷰포트에서 확인한 동작 | 확인하지 않은 범위 |
| --- | --- | --- |
| Stories | 로컬 저장, 새로고침 후 제목·본문 유지, v2 JSON 백업의 본문 검증. `cloudBinding=null`. | 계정 기반 서버 저장·게시·공개 독자 왕복. |
| Canvas | 실제 UI에서 리사이저를 열고 **`1920×1080 · 16:9` 요약 표시** 확인. 데스크톱은 레이어 버튼, 모바일은 더보기→레이어 속성 보기로 진입한 뒤 페이지→배경 종이 질감→리사이저 동선 사용. | 모든 대지 크기·편집 도구·출력·협업의 전체 조합. |
| BG3D | 두 뷰포트에서 WebGPU ready. 실제 canvas 크기는 데스크톱 963×682, 모바일 339×522. | 이 실행의 픽셀 정확성, Host 출력 버튼과 실제 계정 장면 저장·복구. |

**오류를 모두 0으로 기록하지 않는다.** 결과 순서대로 원시 `runtimeErrors` 개수는 **[2, 4, 3, 2, 4, 3]**이며 모두 정확한 로컬 origin의 `GET /api/health/capabilities` 또는 `POST /api/studio-realtime/tickets` 404 응답에 대응하는 console 오류로 확인되어 `staticPreviewOnlyErrors`로 분류됐다. 원시 배열과 HTTP 상태·console 기록을 그대로 보존했고, 분류 후 각 케이스의 `frontendErrors=[]`, 버린 runtime 오류는 0개다. 다른 프런트엔드 오류는 실패 조건이다. 별도 analytics·AI status HTTP 404도 원시 기록에 남긴다.

요청 중단 개수 **[201, 345, 362, 205, 349, 349]** 역시 결과 순서대로 보존했다. 새로고침·컨텍스트 종료에 따른 요청 중단에는 공유 collector의 기존 규칙을 적용하며, 이를 요청 실패가 전혀 없었다는 표현으로 바꾸지 않는다.

최초 제품 실행은 **34.05초·exit 1**이었다. 당시 6개 라우트 열림·넘침과 깨진 이미지 없음, Stories 로컬 보존·백업, BG3D 준비는 확인했지만 Canvas 2개 케이스는 복구 완료 전 버튼을 조회해 크기 변경을 실행하지 못했다. readiness 대기와 실제 UI 진입 동선을 수정한 후 최종 실행이 통과했으며, 최초 실패 기록은 보존한다.

최종 원시 결과는 `/Users/hjunkim/Documents/Codex/story-scene-production-route-evidence-final/result.json`, SHA256 **`d5302ba5b0ce94ec94522a4c21ec9a467e07b262e87b37c1eec682b7ec09cf76`**다. 영수증의 UTC 시각은 `05:35:41.276Z`–`05:36:16.217Z`이며, 프로세스 실행 시간 35.41초와 구분해 보존한다. [제품 검사 스크립트](../../scripts/studio-authoring-product-smoke.mts)의 최초 저장본은 실행 본문을 보존하고 검토 초안 header만 설명으로 바꾼 SHA256 **`4b2a9ec3ac6f96a385dbe2871513f60a15514fb1a0c270406dcff8cb7f99c516`**이었다. 커밋 lint에서 사용하지 않는 helper를 발견한 뒤 `clickVisible`·`Locator` type을 제거하고, 저장소 기본 경로를 `process.cwd()` 대신 `import.meta.url` 기준으로 바꿨다. 당시 hook 적용 전 스크립트 SHA256은 **`4cc0424722f890a1ed4fb25ec3a380d6d922ce28443d0932fe0e23ee2d583b38`**였다. 실제 smoke에서는 저장소 경로 환경변수를 명시했으므로 기본값 변경에 의존하지 않았으며, 최신 수정본을 새로 실행한 결과로 앞선 영수증을 재표기하지 않는다.

### 실제 3D 엔진·출력 파일 검사

실제 Three WebGL2 캡처와 LT·PNG·PSD Worker를 사용해 **320×180 PNG 5개와 PSD 1개·3레이어를 생성하고 다시 열었다.** PNG는 `beauty`, `lt-composite`, `color`, `main-line`, `depth`다. beauty PNG와 모든 PSD 레이어, 포즈·카메라 북마크 복원에서 관찰된 픽셀 차이는 0이다. 나머지 PNG 4개는 생성·디코딩·크기를 확인했으며 모든 패스의 픽셀 동일성을 주장하지 않는다.

PSD는 실제 파서로 다시 열어 각 레이어의 픽셀과 표시·불투명도·혼합 상태를 확인했다. 이 결과는 [엔진·파일 검사 스크립트](../../scripts/studio-scene-artifact-smoke.mjs)의 범위이며, 전체 제품 Host에서 출력 버튼을 조작하거나 실제 계정의 장면 저장·복구를 검증한 결과로 확대하지 않는다.

### 이전 게이트 결과와 중단 이력

| 항목 | 당시 기록 |
| --- | --- |
| 전체 타입 이전 실행 | **324.59초 뒤 취소, exit 143.** 검사 완료 결과가 없으므로 통과나 진단 0으로 기록하지 않는다. |
| eager graph 이전 실패 | 총 정적 도달 원본 **18,427,519B**, 허용 **18,377,723B**로 **49,796B 초과·실패**. Radiance를 사용자 의도 시점에 로드하는 수정의 실제 측정 감소량은 **0B**였다. 이 측정 이력은 보존한다. |
| 타입 추출 후 eager graph | **실측 통과, exit 0, 6,894ms.** 1,739모듈·**18,370,549B**, 허용 **18,377,723B**, 여유 **7,174B**. `lazyInvalidated=0`, `opaqueDynamic=0`. 영수증은 `story-scene-authoring-eager-final-measurement.json`이다. |
| 라우트·포인터 기대값 수정 | manifest **50개 통과**는 후속 구조 검사에 포함된다. 포인터 fixture 수정 후 별도 **1파일·2개 통과**도 확인했다. 최초 실행의 실패 개수는 유지한다. |
| 정상 하네스 `final5` | **251.05초, exit 2.** lint 175파일, Secretlint, 문서·레이아웃(creator 루트 2,507파일), 파일 크기, eager graph, architecture, derived isolation은 통과했다. 전체 Web 타입의 자동 heap **3,904MiB**·샤드 **2MiB** 실행은 전체 프로그램 preflight에서 **SIGABRT**로 중단됐다. 진단 출력 전이며, 뒤에 예정된 API 타입·변경 단위 테스트는 실행되지 않았다. |
| 전체 Web 타입 재시도 | **471.99초, exit 2.** 자동 조정을 끈 **8GiB heap·단일 worker·2MiB 소스 한도** 재시도도 whole-program/preflight에서 **SIGABRT**로 중단됐다. 전체 타입 완료 결과는 없으며, 같은 명령 체인의 후속 API 검사는 실행되지 않았다. 전체 Web 타입 통과는 계속 미확인이다. 이 당시에는 다른 타입 worker가 없는 상태를 확인했고 12GiB 재시도는 계획 단계였다. 이후 12GiB·16GiB 실행과 중단 결과는 앞 절에 기록했다. |
| 별도 전체 API 타입 | **69.02초, exit 0.** `NODE_OPTIONS=--max-old-space-size=2048 pnpm --filter @webtoon-nest/api run typecheck`를 독립 실행하여 API·브라우저 작업 세션·Postgres tools의 3개 tsconfig 모두 통과했다. 중단된 Web 명령 체인에서 실행된 결과와 구분한다. |
| Production bundle 빌드 | **483.56초, exit 0.** `pnpm run build:bundle` 통과. 이 명령의 빌드 성공을 전체 Web 타입 또는 정상 하네스 통과로 확대하지 않는다. |
| Studio bundle 검사 | **0.96초, exit 0.** `pnpm run check:studio-bundle` 구조 검사 통과. 기존 저장소 설정에서 크기 ratchet은 비활성 상태이며, 이번 변경으로 해제한 것이 아니다. 참조 한도 초과 telemetry는 25개 중 15개로 별도 보존한다. |
| 실제 제품 라우트 | **제한적 smoke 통과**, 6개 케이스·22개 단계·35.41초·exit 0. 실제 Host의 위 동작은 확인했으나 실서버 연동과 전체 Host 기능 범위는 미검증이다. |
| 정상 커밋·push·PR·CI | 정상 커밋 시도는 **24.66초·exit 1**. 새 제품 smoke 스크립트의 미사용 `clickVisible` helper에서 ESLint `no-unused-vars` 1건으로 거절됐고 lint-staged는 원상 복구했다. 기존 제품 런타임 오류가 아니다. helper와 경로 기본값을 수정한 뒤 두 번째 정상 커밋은 통과했다. 후속 정상 push의 중단과 현재 원격 미반영 상태는 앞 절에 기록했다. |

첫 정상 커밋 실패의 원본 로그·영수증은 보존하고, 보존용 이름 `story-scene-authoring-normal-commit-attempt1.log`·`story-scene-authoring-normal-commit-attempt1-receipt.json`으로도 남겼다. 두 번째 시도는 별도 attempt2 로그·영수증으로 구분했으며 6.17초·exit 0 결과를 앞 절과 새 continuation에 추가했다.

이전 main 기준 production bundle에서 보고한 크기는 다음과 같다. 단위는 KiB이며 행 사이에 포함 관계가 있으므로 합산하지 않는다. 기준선 비교 telemetry는 **27 within·7 improved·0 regressed·0 unbaselined**였다. 구조 검사 통과를 모든 참조 크기 한도 충족으로 표현하지 않는다.

| 번들 집계 | 청크 수 | raw KiB | gzip KiB |
| --- | ---: | ---: | ---: |
| Studio | 545 | 7,538.6 | 2,502.4 |
| StudioPage | — | 2,473.0 | 766.8 |
| afterApp | 491 | 6,478.6 | 2,150.7 |
| app | 54 | 1,060.0 | 351.7 |

타입 재시도 로그는 `story-scene-authoring-full-web-types.log`, 영수증은 `story-scene-authoring-full-types-final-receipt.json`이다. 독립 API 로그는 `story-scene-authoring-api-types-independent.log`, 영수증은 `story-scene-authoring-api-types-independent-receipt.json`이다. 빌드·번들 결과는 `story-scene-authoring-build-receipt.json`에 기록됐다. 출력에 함께 나타나는 **2026-10-01 runtime eager 수치는 과거 기준 자료**이며 이번 실행에서 새로 측정한 결과로 사용하지 않는다.

이전 실행에 사용한 명령 형식은 다음과 같다. 이전 base·heap 값을 최신 통합본의 완료 영수증으로 해석하지 않는다.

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

소스 지문은 `git diff --name-only -z HEAD`와 추적되지 않은 파일 목록의 합집합에서 `docs/`를 제외하고 경로순 정렬한 `[상대 경로, 파일 바이트 SHA256]` 배열을 공백 없는 UTF-8 JSON으로 직렬화하여 계산한다. 삭제 경로는 `null`, 심볼릭 링크는 링크 대상 문자열의 바이트를 사용한다. 다음 세 이전 스냅샷을 구분하며 경로별 값과 비교 근거를 JSON continuation에 보존한다.

| 스냅샷 | 비문서 경로 수 | 정규화 SHA256 | Cloud/Mac 비교 |
| --- | ---: | --- | --- |
| 제품 검사 스크립트 추가 전 | 176 | `933b4e68eec6d8025058d614ffb0705e43c0fec19d76377219191e0f2949c9d5` | 당시 직접 읽기 일치 |
| 제품 검사 스크립트 최초 추가 후 | 177 | `f47453c8d7e778966033bccb9b17aa5f8bea52d0876258d93112218cef6b26e4` | 181개 경로 Mac 전달 후, staging 이전 PID 12403에서 직접 읽기 일치 |
| 커밋 lint 수정 후, hook 전 | 177 | `1edacad5e7fabccc5a302904e7ff2bd9d138f39e4cd99d034e65059d72ee2ef6` | 당시 Cloud만 확인, 후속 정상 커밋 결과는 앞 절 참조 |

이전 행 목록은 `/workspace/scratch/8e303f8c9282/authoring-latest-source-fingerprint.json`에 보존했다. 이후 구현 커밋의 177개 지문과 5f45d082 통합 커밋의 185개 지문은 앞 절에 구분한다. 새 Mac 통합 지문을 Cloud 전체 트리 일치로 확대하지 않는다.

## target — 남은 확인과 적용 상태

앞선 REA 연결에서는 Tooning Chrome의 별도 작업 탭을 열고 공개 Plus 화면과 스토리즈 진입을 확인했다. `https://plus.tooning.io/stories`에서 ‘시작하기’를 누른 뒤 **‘투닝 플러스 통합 로그인’ 화면을 관찰**했다. 새 탭 로그인을 사용자에게 비동기로 요청했으며, 이 기록 시점에는 후속 응답이 없다. 기존 다른 페이지는 변경하지 않았다.

최신 로그인 화면의 REA 증거는 `ev_e908066387c01f8b0c126b530e78b877fb2cca7a90edc01678dd3ffef25e3770`이며 관찰 시각은 **2026-12-10 15:26:48 KST**(`2026-12-10T06:26:48.699Z`)다. 원시 파일 `/Users/hjunkim/Documents/Codex/story-scene-authoring-original-plus-stories-login-rea.json`의 SHA256은 `f59f757c1630a605d00fe84d54a479428593f44b54aa42266ad1ab886ecbc5bd`다. 공개 첫 화면의 증거 ID·해시도 새 JSON continuation에 보존했다.

성공한 공개·로그인 화면 관찰에는 CDP 59859의 작업 탭 `B9C685C4778AB19FC306EEEB3B5E0008`을 사용했다. **이후 같은 CDP를 다시 읽을 때 `ECONNREFUSED`가 발생했고, Browser 확장 재시도는 originating browser context가 필요하다는 응답을 반환했다. 현재 해당 작업 탭에는 다시 접근하지 못한 상태**이며 비동기 로그인 요청의 후속 응답도 없다. 앞선 CDP 63456의 `provider_unavailable`·`endpoint_unreachable`, CoreGraphics의 일치 0개와 이전 context 오류도 이력으로 보존한다. 공개 화면의 과거 관찰 성공과 현재 연결 제한을 구분하며 인증된 내부 기능은 여전히 미확인이다. 사용자가 앞서 로그인한 세션의 로그아웃이나 REA 전체 장애를 뜻하지 않는다. 다른 9224 세션의 프로필·쿠키에는 접근하지 않았다.

`a468b85f`의 전체 Web 진단 8개에 대응해 5개 파일을 수정했다. 이후 `74de8adf`에서 진행한 검사는 새 main 충돌 해결을 위해 중단했다. `3d79f96f`의 전체 Web/API 타입·변경 단위 검사·정상 게이트 완료 결과는 push 전 기록에 포함되지 않는다. 후속 원격 SHA와 CI 상태는 PR에서 추적한다.

실제 계정의 저장·표지·릴리스 게시·복구·팀 권한과 전체 Host 동선, 원본의 로그인 후 스토리즈·3D 스튜디오·에디터 기능 대조도 남아 있다. 공개 자료와 확인된 요구를 바탕으로 자체 구현했지만, 인증된 원본의 모든 기능·오류·출력·협업과 동등함을 입증한 상태는 아니다. **현재 결과는 작업 브랜치의 로컬 구현·통합·검증이며 원격 main 반영과 운영 배포는 수행하지 않았다.**
