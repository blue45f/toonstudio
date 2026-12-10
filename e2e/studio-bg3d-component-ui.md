# 배경 편집기 컴포넌트 보조 화면 검증

- 상태: `migration`
- 기록일: 2026-12-09
- 목적: 전체 원고 host를 부팅하기 어려운 실행 환경에서 새 BG3D 기능의 실제 UI·저장소 연결을 추가로 확인한다.
- 원제품 `/studio/bg3d` 전체 화면 검증의 미통과 상태를 바꾸지 않는다.

## 실제 실행 경계

[로컬 실행기](run-studio-bg3d-component-ui-local.mjs)는 검사 대상 저장소의 실제 `apps/web/vite.config.ts`를 읽는다. 제품 소스 파일을 수정하거나 별도 번들을 만들지 않고, `/studio/bg3d-component-fixture` HTML과 [TSX 진입점](fixtures/studio-bg3d-component-ui.tsx)만 Vite에 공급한다. 동일 client 변환과 React Compiler, CSS, public 자산, module Worker 처리 및 Studio COOP/COEP middleware를 사용한다. `server.preTransformRequests=false`와 header warmup `0`은 선행 변환을 줄이기 위한 실행 설정이며 메모리 감소를 보증하지 않는다.

진입점은 실제 `StrictMode`, `BrowserRouter`, `SessionProvider`, `StudioDocumentRuntimeBoundary`, `StudioBackground3D`를 마운트한다. 정본, History, Canvas, 렌더러, GLB 가져오기, 모델 캐시, 재질 편집, CAS, SQLite, OPFS, Web Locks를 대체하지 않는다. 제품과 같은 전역 스타일과 테마 bootstrap을 사용하며 fixture 안내만 inline style로 표시한다. 서비스 워커는 기존 UI 검증처럼 Playwright가 차단한다.

`document` query는 중복과 잘못된 값을 거절하고, 안정적인 문서·게스트 scope를 만든다. `recoveryScope`는 `null`, recovery validator는 `false`다. 부모 원고 수신자가 없으므로 `onInsert`는 `false`로 거절한다. 로그인·팀 권한·부모 원고 삽입·문서의 영구 저장·실제 서버 API·프로덕션 빌드·CI·배포는 검사 범위 밖이다. 모달 닫기·다시 열기의 메모리 draft를 영구 저장 성공으로 보고하지 않는다.

## 실행

통합된 소스를 동결하고 다른 큰 검사가 종료된 뒤 한 번 실행한다. 새 실행마다 다른 출력 폴더를 사용해 실패 증거를 보존한다. 서버와 브라우저는 같은 Node 프로세스가 소유하며, 화면 크기마다 Chromium을 닫고 다음 검사를 시작한다. 브라우저 설치나 전체 제품 빌드는 실행하지 않는다.

```bash
PLAYWRIGHT_EXECUTABLE_PATH=/tmp/chromium \
STUDIO_BG3D_UI_SOURCE_ROOT=/absolute/path/to/toonstudio \
STUDIO_BG3D_UI_URL=http://127.0.0.1:5261 \
STUDIO_BG3D_UI_OUTPUT=/tmp/toonstudio-background-component-ui \
STUDIO_BG3D_UI_AUTH=guest \
STUDIO_BG3D_UI_TIMEOUT_MS=600000 \
NODE_OPTIONS=--max-old-space-size=1024 \
node e2e/run-studio-bg3d-component-ui-local.mjs
```

데스크톱 1440×900, 모바일 375×812를 순서대로 검사한다. 이 실행기에는 부분 검사 결과를 전체 완료로 표시하는 모드가 없다. 작은 sparse worktree에서 실행기를 관리해도 `STUDIO_BG3D_UI_SOURCE_ROOT`가 실제 제품 소스와 Vite 설정을 소유한다.

### 명시적인 저품질 복구 프로필

기본 profile은 `default`이며 위 명령과 기존 전체 화면 실행기의 동작은 바뀌지 않는다. 제품의 실제 저품질 복구 경로를 검증할 때에만 다음 환경 변수를 추가한다.

```bash
STUDIO_BG3D_COMPONENT_UI_PROFILE=low-quality
```

이 설정은 source와 destination 각 페이지의 fixture에 `profile=low-quality`를 전달한다. 모달을 열기 전에 실제 제품 `acquireProductStudioUiPreferencesRepository()`에서 이전 엔진 선호를 읽고, WebGPU를 저장한 뒤 재조회한다. 저장·재조회가 실패하면 모달을 열지 않는다. 저장소·GPU·capability는 모의하지 않는다. 이 명시적인 테스트 사전 설정은 source가 저장한 WebGL2 선호로 destination이 즉시 고품질 Canvas를 시작하는 것을 방지한다. 제품에 영속 저품질 preference가 있다는 뜻은 아니다.

이후 각 페이지에서 실제 **“품질 낮춰 다시 열기” → “WebGL2로 계속”** 버튼을 누른다. 실제 WebGPU가 지원되어 차단 화면이 나타나지 않으면 이 복구 시나리오를 통과시키지 않으며, capability나 내부 상태를 변경해 버튼을 만들어 내지 않는다. source 페이지는 복사 후 닫고 같은 browser context의 새 destination 페이지를 열기 때문에 OS clipboard와 실제 CAS/SQLite가 유지된다.

보고서의 `qualitySessions`에는 각 문서 scope, preference의 이전 값·재조회 값, 제품 버튼의 조작 시작·완료, 첫 화면과 기능 조작 후의 실제 품질을 기록한다. 제품 viewport의 recovery cap·DPR와 실제 WebGL context, canvas 크기, drawing buffer 크기, CSS 크기 및 두 축의 비율을 읽는다. cap `<=0.75`와 최종 DPR 곱에 따른 실제 할당을 확인하며, 정수 픽셀과 CSS 소수점 사이의 반올림은 1px만 허용한다.

저품질 profile에서도 모든 모델·개인 재질·clipboard·OPFS·단면·후처리·컷 썸네일·접근성 검사를 유지한다. 보고서의 `qualityExclusions`에는 **일반 품질·원래 해상도, 안티앨리어싱·MSAA 화질, 그림자가 켜진 화질**이 검증 범위 밖이라고 기록한다. 저품질 검사의 성공이 일반 품질이나 전체 제품 route의 성공으로 바뀌지 않는다. 메모리 절감량과 충돌 해소 여부는 실제 실행 전에는 확인되지 않은 상태다.

검사 환경의 메모리 조건을 명시적으로 제한하려면 `STUDIO_BG3D_UI_BROWSER_HEAP_MB=512`를 지정할 수 있다. 허용 범위는 256~4096MiB 정수이며 생략하면 Chromium 기본값을 유지한다. 지정한 값은 브라우저 V8의 old-space 상한과 4MiB semi-space 인자로 전달하고, 보고서에 요청한 값과 실제 페이지의 `jsHeapSizeLimit`을 남긴다. Vite의 `NODE_OPTIONS` 상한과 별개이며 프로세스 전체 RSS·GPU 메모리의 상한은 아니다. 제품 기능이나 성공 판정, 제한 시간은 바꾸지 않는다. 이 조건의 검사는 일반 브라우저 성능을 입증하지 않는다.

## 기능과 지속성 증거

[기존 제품 UI 조작 helper](helpers/studio-bg3d-editor-ui-journey.mjs)를 재사용해 실제 WebGL2 선택, 도형 생성, 복제 미리보기·면 조준·확정·undo, 직접 만든 투명 PNG 가져오기, 표면 재질 변경, 개인 재질 저장·이름 변경·전체 적용, DoF·Bloom·색 보정, 채운 단면, 실제 컷 썸네일을 확인한다. 실제 viewport 픽셀 변화도 기록한다.

OS 클립보드의 기본 이벤트로 선택을 복사하고 제품 codec으로 모델 node와 원본 attachment hash가 포함됐는지 확인한 뒤 원본 페이지를 닫는다. 같은 브라우저의 새로운 페이지에서 다른 문서 scope를 열어 모델을 다시 읽고 붙여넣으며, 실제 선택 모델의 재질 표면도 요구한다. 개인 재질의 저장한 이름을 다시 조회한 뒤, 새 문서의 모델 색상을 바꾸고 저장 재질을 실제 적용해 원래 색상과 viewport 픽셀 변화를 확인한다. 이 적용은 제품 `withSource()`의 원본 CAS 재검증을 거치므로, 목록 manifest 조회만으로 재질 복구를 통과시키지 않는다.

출력 미리보기는 실제 `웹툰 프로 툴 → 원고 출력 → 프로덕션 PNG 패스` 패널에서 연다. 데스크톱은 실제 Tab 키로 눈 버튼에 진입해 촬영 후에도 초점이 유지되는지 확인한 뒤 hover로 패스를 바꾼다. 모바일은 눈 모양 버튼을 터치한다. 원본 렌더·깊이 두 canvas의 실제 2D 픽셀을 읽어 크기·비어 있지 않은 픽셀·서로 다른 SHA-256, 출력 checkbox 선택 보존을 검사한다. 데스크톱은 눈 버튼으로 결과를 고정한 뒤 공통 화면 검사를 수행하므로 포인터를 치우는 checkpoint가 hover를 닫지 않는다. 마지막으로 미리보기 닫기와 해당 영역의 접근성을 확인한다. 256px 화면 미리보기 증거이며 파일 내보내기나 전체 해상도 품질 검사를 대신하지 않는다.

`navigator.storage.getDirectory`, Web Locks, secure context, cross-origin isolation과 실제 SQLite Worker 생성을 함께 관측한다. 모델이 첫 페이지에서 보이거나 primitive 개수만 증가한 결과를 지속성 검사의 통과로 표시하지 않는다.

모든 모듈 요청 URL을 기록하며 실제 `StudioBackground3D`와 `useStudioBg3dEditor` 로드를 요구한다. `StudioCuttoonEditorHost` 요청이 있으면 큰 host를 제외한 검사로 인정하지 않는다. 전체 정본 문서의 원고 저장은 부모 편집기가 없으므로 이 증거로 주장하지 않는다.

## 결과 판정

보고서는 `kind: bg3d-component-ui`이며 `componentUiComplete`와 실패 이유를 기록한다. **`fullUiGateComplete`는 항상 `false`다.** 두 화면의 필수 조작·실제 저장소 재조회·source 불변·정본 editor 모듈·원고 host 제외·44px·overflow·깨진 이미지·가림·가로 잘림·대비·console·network 검사가 모두 통과해야 보조 검사만 완료로 표시한다. 대비 자동 판정 불가와 화면별 제한 시간 초과도 완료로 처리하지 않는다.

알려진 게스트 API는 기존 명시적 fixture를 사용하고, 알 수 없는 API는 503으로 실패한다. 그 오류를 성공 응답으로 바꾸거나 판정에서 지우지 않는다. 결과에는 로그, 단계별 JSON, 스크린샷, renderer와 소프트웨어 GPU 여부를 남긴다. SwiftShader 결과는 native GPU 검증이 아니다.

[판정 계약 회귀](helpers/studio-bg3d-component-ui-contract.test.mjs)는 빈 검사·부분 검사·원고 host 포함·저장소 증거 누락·화면 오류·console 및 fixture 오류가 통과로 바뀌지 않는지 확인한다. 선택적 저품질 profile에서는 두 페이지의 실제 제품 조작·SQLite 사전 설정·cap·drawing buffer·화질 제외의 누락도 실패시킨다. 이 회귀 자체가 실제 브라우저 UI 성공을 증명하지는 않는다.

```bash
node --test e2e/helpers/studio-bg3d-component-ui-contract.test.mjs
```

이 문서는 보조 검증 실행에 대한 `reference` 문서다. `config/documentation-authority.json`의 운영 정본 등록 대상이 아니며, 기존 전체 화면 검증기는 수정하지 않는다.
