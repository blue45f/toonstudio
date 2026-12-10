# 배경 저작 기능 통합 검증 기록

- 문서 상태: `current`
- 검증일: 2026-12-09
- 초기 통합 검증 소스: `0380e435d559ba73307419a0e2a1bceb9e36bcaa`
- 초기 통합 main 기준: `edd944f67059f3dc80bd0cb37c97e5bcff327734`
- 최신 통합 main 기준: `52fa90a7921f2bd8fe23e89e5cf9fbc21d3bc799`

이 기록은 복구·재구성한 배경 저작 코드의 실제 검사 범위를 설명한다. 분실한 이전 패치와 바이트가 같은 원본을 확보한 기록이 아니다. 기준 main과의 변경은 426파일, 21,546줄 추가·1,671줄 삭제였다. 이 문서 이후의 코드·실행기 변경은 별도 SHA와 결과로 추가해야 한다.

## 최근 통합 회귀와 정적 검사

`406fc3800fed882060829b4f17ef86efb98bd2d5`의 clean 작업본에서 변경된 Web/Desktop 회귀 **150개 파일·1,405개 검사**를 한 번에 실행했다. 전부 통과했고 실패·건너뜀은 0개다. 검사 시작·종료의 HEAD와 작업 상태가 같았다. 필수 CI 목록 1,269개 대상에 이 150개 파일을 모두 등록한 상태의 로컬 실행이며 원격 CI 결과가 아니다. 아래 수치는 서로 다른 부분 검사와 합산하지 않는다.

| 검사 | 해당 소스의 실제 결과 |
| --- | --- |
| 변경 기능 Vitest | 150개 파일·1,405개 통과, 단일 worker·파일 병렬 실행 없음 |
| CI 대상·분할·보조 화면 판정 Node | 45개 통과 |
| 변경 범위 typed ESLint | 478개 파일, 종료 코드 0 |
| 변경 범위 Secretlint | 504개 텍스트 파일, 종료 코드 0 |
| 구조·문서·소스 위치·앱 경계 | 전체 통과, 관리 문서 1,277개 |
| 소스 크기 | 19,046개 대상 통과, 신규 800줄 상한·기존 초과 파일 증가 금지 유지 |
| Studio 정적 진입 그래프 | 1,721개 모듈·17.52MiB, 허용 17.53MiB 이하, 금지 도메인 유입 0 |
| 유래 코드 격리 | 제품 파일 17,473개 대상 통과 |

Vitest의 Vite config loader 안내와 일부 Three 진단 메시지는 있었다. 전체 콘솔에 경고가 없었다는 뜻이나 전체 Web/API 타입·프로덕션 빌드 통과를 뜻하지 않는다.


이 소스는 배치 출력의 상위 복원 경계도 보호한다. 같은 작업의 정상 취소는 GPU 제출 완료 뒤 원본을 복원한다. 외부 장면 B 또는 새 controller·session이 들어오면 이전 작업이 새 문서·카메라·배경·선화 표시와 새 작업의 busy·progress·error를 덮지 않고 결과 게시를 중단한다. 실제 canonical ref와 세션 ref를 전달했으며, 배경도 해당 배치가 설치한 snapshot일 때만 정리한다. 관련 부분 회귀 4개 파일·27개는 위 1,405개와 중복되므로 더하지 않는다.

### 실제 화면에서 확인한 후속 보완

`a88d9bcbfb3c1f47808a4d95e17a18c98bbaad6e`에서는 실제 화면에서 찾은 작은 컨트롤과 배치 안내 가독성을 보완했다. 검색·계층·변환·카메라·프리셋·연결 라벨을 최소 44px로 맞추고, 객체 목록의 작업 버튼을 별도 행에 배치했다. 관련 6개 파일·47개 회귀, 소스 크기 검사와 정상 커밋 훅의 14개 코드 파일 ESLint·15개 파일 Secretlint가 통과했다.

실제 R3F Canvas는 `eventSource` host를 사용하므로, 배치 검사도 해당 host에 전달되는 실제 마우스·터치 입력으로 보완했다. 캔버스가 직접 DOM hit 대상이어야 한다는 이전 가정은 제거했고, 다른 컨트롤·overlay·inert는 계속 거부한다. 바닥에서 물체 표면으로 이동한 뒤 확정하고 한 번 undo하는 성공 조건은 유지했다. 스크린 리더용 설명문을 시각적 텍스트 잘림으로 오인하지 않도록 면적 0 CSS clip만 구분하며, 부분적으로 보이는 잘림과 20px 버튼은 별도 실제 Chromium 대조 검사에서 계속 실패 대상으로 검출했다.

`0e87d2f9b554471d29dd08245abdba4d08144438`에는 보조 검사 브라우저의 V8 heap 상한을 명시하고 실제 `jsHeapSizeLimit`을 기록하는 옵션을 추가했다. 기능·시간 제한·성공 판정은 그대로다. 잘못된 메모리 인자를 실행 전에 거부하는 검사를 포함해 Node 계약 46개와 정상 커밋 훅이 통과했다. 이 후속 변경의 검증은 앞선 406fc 소스에서 실행한 150개 회귀와 구분한다.

## 통과한 검사

정상 `pre-push` 하네스의 고속 검사를 그대로 실행했다. 검사 코드를 변경하거나 오류를 무시하는 옵션은 사용하지 않았다.

| 검사 | 실제 결과 |
| --- | --- |
| 하네스·이름·lockfile | 하네스 무결성, 전체 네이밍, 21개 lockfile importer 검사 통과 |
| 하네스·UI 계약 Node 회귀 | 15개 검사 통과 |
| 변경 범위 typed ESLint | 405개 파일 통과 |
| 변경 범위 Secretlint | 426개 텍스트 파일 통과 |
| 구조·문서·소스 위치·앱 경계 | 전체 검사 통과, 관리 문서 1,270개 |
| 소스 크기 | 대상 18,964개, 기존 초과 파일 증가 금지와 신규 800줄 상한 통과 |
| Studio 진입 그래프 | 정적 모듈 1,716개·17.46MiB, 허용 17.53MiB 이하, 금지 도메인 유입 0 |
| 유래 코드 격리 | 제품 파일 17,404개 대상 검사 통과 |
| workspace 연결 | 20개 패키지의 29개 의존성 연결 확인 |

최근 타입 진단 보완에 직접 대응한 회귀도 별도로 실행했다. 서로 겹치는 검사 수를 합산한 전체 성공 수치는 사용하지 않는다.

| 변경 | 실제 회귀 |
| --- | --- |
| 알파 그림자 그룹·단면·효과 WebGL 런타임 가드 | 3개 파일, 24개 통과 |
| 클립보드·출력 범위·선택 배치·WebGPU 캡처·배치 포인터의 엄격 테스트 입력 계약 | 5개 파일, 68개 통과 |
| 개인 재질 품질·자원 해제 반환 계약 | 1개 파일, 6개 통과 |

각 변경은 정상 커밋 훅을 통과한 뒤 통합했다. 실제 최종 소스를 읽는 별도 정적 검토에서도 클립보드의 취소 후 재시작, cache lease 소유권, 개인 재질 rollback, 단면 WebGL 가드의 새 결함은 발견하지 못했다. 이는 전체 앱에 결함이 없다는 증명이 아니다.

### 돌리 줌·보조 화면 실행기 통합 후 재검사

`0211f70d767f3c3ef0a6ae2cb85d99ffecb94bc1`의 clean 작업본에서 변경 범위 typed ESLint 433개 파일, Secretlint 457개 텍스트 파일과 `pnpm run validate:architecture`가 각각 종료 코드 0으로 끝났다. 문서 1,273개, 소스 크기 대상 18,975개, 유래 코드 격리 대상 17,411개를 검사했다. Studio 정적 진입 그래프는 1,716개 모듈·17.46MiB로 허용 17.53MiB 이하였다. 이 검사는 전체 타입·프로덕션 번들 검사를 포함하지 않는다.

### 후속 고도화: 고정점 드래그 돌리 줌

`6b7d971c541281a8684601eee691ec00e82a393a`에서 [고정점 드래그 돌리 줌](studio-bg3d-dolly-zoom.md)을 통합했다. 실제 모델·도형 표면, 화면 가장자리의 고정점 보존, 단일 명령 확정·취소, 키보드·터치 조작을 연결했다. 구현 검토에서 발견한 잠금 전환 시 미확정 카메라 잔류와 재질·페인트·복구·탐색 이력의 동기 편집 경계를 보완했다.

핵심·추가 경계 15개 파일/102개 검사와 탐색 경계 후속 5개 파일/19개 검사가 통과했다. 중복을 제외한 범위는 19개 파일/116개 검사다. 변경 TypeScript/TSX 38개 파일의 typed ESLint는 오류·경고 0개였으며, 정상 커밋 훅의 하네스·이름·lockfile·ESLint·39개 파일 Secretlint·커밋 메시지 검사도 통과했다. 전체 타입·실제 편집기 WebGL·실물 펜 검증을 뜻하지 않는다. 단일 원근 화면과 알파 픽셀 선택 등의 제한은 기능 문서에 명시했다.

### 후속 보완: 저품질 복구의 세션 상한

`a969f96d0`에서 저품질 복구 상태를 Canvas 밖의 편집 세션에 연결했다. 실제 기기 신호를 보존하면서 resize·Canvas 재생성·성능 governor의 회복 이후에도 DPR 최대 `0.75`, 한 번의 렌더 최대 `4,194,304`픽셀, 목표 FPS 최대 `30`, 그림자·안티앨리어싱 비활성 상한을 적용한다. 기존 설정이 더 낮으면 그 제한을 유지한다. 초기 문서가 `antialias:true`를 복원해도 실제 engine runtime과 Canvas 생성 입력에 상한을 적용한다. 닫기·다른 세션으로 전환할 때 세션 상한을 해제하며, 기존 복구 명령의 문서 렌더 설정 변경과 구분한다.

모델·템플릿 admission, 초기/재마운트 자산 복원, 연결된 컷 복원, 썸네일과 배치의 품질·환경 fingerprint에도 같은 상한을 전달한다. 타일 출력의 최종 이미지 크기는 기존 별도 상한을 유지하고 각 렌더·타일의 예산만 제한한다.

원본 작업 커밋 `6ed80c4d44ff6f775f8f19e4e088476f78980c69`에서 관련 회귀를 한 번에 실행해 **22개 파일/152개 검사**가 통과했다(`maxWorkers=1`, 파일 병렬 실행 없음). 변경 23개 파일의 typed ESLint와 정상 커밋 훅도 통과했다. GPU/R3F를 대체한 React 회귀와 실제 카메라·캡처 환경 계약 검사이며, 실제 GPU 화면 통과 증거는 아니다. 두 문서에서 실제 복구 버튼·SQLite·canvas 할당을 확인하는 보조 실행기는 `cfdc1b83b`에 통합했고 판정 계약 Node 8개가 통과했다. 실제 저품질 화면 실행 결과는 별도로 기록해야 한다.

### 후속 고도화: 출력 패스 미리보기와 촬영 취소

`6cd25624e701435e92e0f12b6ba0a94ee2b16352`에서 실제 프로덕션 패스 선택기에 [출력 패스 미리보기](studio-bg3d-output-preview.md)를 연결했다. 키보드·hover·터치 진입, 256px 촬영 묶음 재사용, 현재 출력 크롭, 저품질 상한, 환경·캐릭터 권위, 숨긴 탭의 취소와 픽셀 정리를 포함한다. 검토에서 확인한 크롭의 `lensShift` 자기취소와 캡처/편집 DPR 차이로 인한 캐시 자기무효화를 수정했다. 효과 전 RGBA와 6패스 원본을 LT Worker의 정확한 입력으로 전달하는 경계도 보완했다.

담당 작업본에서 중복을 제외한 관련 **9개 파일/109개 검사**가 통과했다. 최종 선택기 보완은 별도 7개 검사를 다시 통과했고, root 통합 커밋에서 변경 19개 코드 파일의 typed ESLint와 20개 파일 Secretlint를 포함한 정상 훅이 통과했다. 실제 브라우저/GPU 검증 통과를 뜻하지 않는다.

`3c766a284e7ffcd5dd78eb2ba2847fe1b4617dc1`에서 컷 썸네일도 실제 GPU 제출 완료 이후에만 구도·장면·촬영 잠금을 복원하도록 연결했다. 같은 Camera를 새 문서나 외부 편집이 재사용했다면 이전 투영창을 덮어쓰지 않는다. root에서 썸네일·저품질 캡처·출력 미리보기의 **3개 파일/43개 검사**를 한 번에 실행해 통과했고, 변경 2개 파일의 정상 커밋 훅도 통과했다.

최신 통합 main 기준은 `52fa90a7921f2bd8fe23e89e5cf9fbc21d3bc799`다. 변경된 Web/Desktop 회귀 140개 파일을 필수 CI 목록에 포함하도록 갱신했으며, CI 등록·실제 대상 수집·보조 화면 성공 판정의 Node 검사 **45개**가 통과했다. 이 수치는 원격 CI 실행 성공이나 140개 회귀의 전체 실행 결과를 뜻하지 않는다. 보조 화면에는 실제 beauty/depth 미리보기 픽셀 비교와 출력 선택 보존 검사를 추가했다.

### 후속 보완: GPU 제출·입력 잠금·실제 MSAA 설정

`92e731800bc561df5980776f9c6b955045a2465e`에서는 삽입·AI 참조·LT 미리보기·배치·타일 출력의 실제 GPU 제출 완료를 기다린 뒤 프레임·장면·잠금을 해제하도록 보완했다. 관련 19개 파일/201개 검사가 통과했다. `52649ce149ff53fb4f21f0dace9df119d9ed0c4d`에서는 같은 카메라에 외부 구도가 적용된 뒤 오래된 프레임 복원이 새 창을 덮지 않도록 보호하고, 출력 미리보기의 실제 GPU 임대 소유자만 모달 입력 잠금에서 예외로 두었다. 관련 카메라 6개 파일/67개와 기존 미리보기·썸네일 2개 파일/38개, 입력 경계의 5개 파일/고유 44개 검사가 통과했다. 이 검사 수들은 서로 겹치므로 전체 성공 수로 합산하지 않는다.

같은 커밋에서 beauty 캡처의 MSAA는 실제 `getContextAttributes().antialias`와 유효한 기기 샘플 한도만 따르도록 수정했다. Three renderer에 존재하지 않는 임의 `antialias` 속성을 더 이상 읽지 않으며, 저품질·context 확인 불가·잘못된 기기 한도에서는 추가 MSAA 버퍼를 만들지 않는다. 관련 캡처·효과 3개 파일/79개 검사가 통과했다. 정상 통합 커밋 훅의 typed ESLint 20개 코드 파일과 Secretlint 23개 파일도 통과했다.

## 실제 WebGL2 픽셀 검사

렌더러 타입 가드를 통합한 뒤 다음 명령을 다시 실행해 종료 코드 0과 `ok: true`, `errors: []`를 확인했다. 실행 위치는 저장소 루트다. 설치된 Chromium 경로를 환경에 맞춰 지정하며, 같은 프로세스에서 임시 서버와 브라우저를 열고 종료한다.

```bash
PLAYWRIGHT_EXECUTABLE_PATH=/tmp/chromium \
STUDIO_BG3D_IMAGE_PROBE_REPORT=/tmp/background-section-image-scope-probe.json \
pnpm_config_verify_deps_before_run=warn \
node e2e/run-studio-bg3d-image-character-probe.mjs
```

ANGLE SwiftShader WebGL2에서 투명·반투명 이미지, JPEG·WebP 해독, 그림자 구멍, depth·normal·6패스 alpha, 선택 객체 출력 범위, 세 활성 단면과 빈 내부 구멍을 확인했다. 전체 출력과 두 타일의 픽셀 차이는 0이었고, 캡처 후 clipping·이미지 방향·화면 그림자 상태가 복원됐다. 작은 실제 GPU 제출 검사이며 하드웨어 GPU·전체 편집기 화면 검사를 대신하지 않는다.

MSAA와 공유 프레임 소유권 보완을 포함한 `52649ce149ff53fb4f21f0dace9df119d9ed0c4d`에서도 이 실제 probe를 다시 실행했다. 종료 코드 0, `ok: true`, `errors: []`, 이미지 해독 오차 0, 단면과 객체 출력의 타일 픽셀 차이 0을 확인했다.

### 실제 브라우저의 촬영 입력 경계

제품 `StudioBg3dCaptureInteractionBoundary`를 직접 import하는 [작은 브라우저 probe](../../e2e/run-studio-bg3d-capture-interaction-probe.mjs)를 Chromium `158.0.8127.0`에서 실행했다. 제품 Vite 설정과 React Compiler를 사용했다. 1440×900 데스크톱과 375×812 모바일 각각 **12개 단계**가 통과했으며, 실제 제품 모듈 요청, 촬영 전후 같은 DOM 노드의 초점, 양방향 Tab 이동, 마우스·터치 클릭 차단과 해제, 추가된 형제 컨트롤 잠금, 허용 영역 0개·2개일 때 전체 잠금, 기존 inert 보존을 확인했다. 두 화면 모두 page/console/HTTP/request 오류는 0개였다.

검사 중 HEAD `52649ce149ff53fb4f21f0dace9df119d9ed0c4d`와 작업 상태, 제품 Boundary·fixture·실행기 SHA256이 유지됐다. `boundaryUiComplete: true`, 종료 코드 0이다. 수명 입력은 fixture가 명시적으로 제어하므로 실제 GPU 제출·lease hook·Modal 연결·전체 편집기·저장소·전체 CSS 검증을 뜻하지 않는다. `componentUiComplete`, `fullUiGateComplete`, `gpuRenderComplete`는 모두 false로 기록했다.

이후 정상 lint-staged가 fixture의 import 그룹 사이에 빈 줄 1바이트를 추가했다. 실행 원본은 보고서·backup stash·별도 추출 파일의 SHA256이 모두 일치하며, HEAD 406fc와의 정확한 diff도 이 한 줄뿐이었다. 제품 Boundary와 실행기 hash는 같고 fixture 동작·검증 조건은 동일하지만, 원본 보고서의 실행 SHA와 fixture hash를 최신 실행 결과로 바꾸지 않았다.

```bash
PLAYWRIGHT_EXECUTABLE_PATH=/tmp/chromium \
STUDIO_BG3D_CAPTURE_INTERACTION_OUTPUT=/tmp/toonstudio-bg3d-capture-interaction \
pnpm_config_verify_deps_before_run=warn \
node e2e/run-studio-bg3d-capture-interaction-probe.mjs
```

## 완료하지 못한 검사

### 전체 타입 검사

실행 위치는 저장소 루트이며, 다음은 원격 게시 없이 저장소의 정상 푸시 전 검사를 실행한 명령이다.

```bash
pnpm_config_verify_deps_before_run=warn \
TOONSTUDIO_TYPECHECK_HEAP_MB=3584 \
TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES=1048576 \
NODE_OPTIONS=--max-semi-space-size=4 \
MALLOC_ARENA_MAX=2 \
pnpm run harness:verify --pre-push
```

고속 검사는 모두 통과했지만 전체 Web 프로그램을 읽는 사전 단계에서 worker가 `SIGKILL`로 종료됐다. 하네스 종료 코드는 2이며 보고서는 `complete: false`다. 노출된 cgroup OOM 카운터가 없어 커널 OOM으로 단정하지 않는다. 전체 Web 타입·뒤따르는 API 타입·프로덕션 빌드·원격 CI 통과 결과는 없다.

이전에 변경 범위 검사에서 수집한 타입 진단 19개는 소스·테스트 계약으로 보완했다. 해당 변경 범위 검사도 전체 완료되지 않았으므로, 수정한 진단 수를 전체 타입 검사 성공으로 표현하지 않는다.

`4a3c35b71de14c1cd27bf691f8f5be05a2492984`에서 API도 별도로 `NODE_OPTIONS='--max-old-space-size=2560 --max-semi-space-size=4' pnpm --filter @webtoon-nest/api run typecheck`를 실행했다. 다른 검증 프로세스를 중단한 상태였지만 첫 `tsc -p tsconfig.json --noEmit`이 `Killed`, 종료 코드 137로 끝났다. 뒤의 두 tools 프로젝트는 실행되지 않았고 타입 진단은 출력되지 않았다. 이 작업은 API나 공유 패키지를 변경하지 않았지만, API 전체 타입 검사 통과를 확인한 것은 아니다.

### 실제 편집기 전체 화면

[`배경 편집기 실제 화면 검증`](../../e2e/studio-bg3d-editor-ui.md)의 제품 라우트·게스트·SwiftShader 경로를 사용했다. 첫 1440×900 진입 중 GPU 프로세스가 `exit_code=9`로 반복 종료됐고, 이어 전체 실행이 137로 종료됐다. 종료 전 `pageErrors`, `consoleErrors`, HTTP 오류는 각각 0이었지만 대화상자·엔진 전환에 도달하지 못했다. 데스크톱 전체 기능·375×812 모바일 검증은 완료하지 못했으며 `fullUiGateComplete` 통과 결과가 없다.

이전 실행에서 복원한 bootstrap과 offline drawing 정적 파일은 실제 추적 파일의 원본이다. 실행기의 오래된 메뉴 선택자와 게스트 인증 경로도 보완했다. 이 보완 사실만으로 화면 검증 통과를 선언하지 않는다.

`4a3c35b71de14c1cd27bf691f8f5be05a2492984`의 재검증은 Node heap 1024MiB, header warmup 0, 실제 Vite server/client `preTransformRequests: false`로 실행했다. React Compiler·제품 경로·검증 조건은 유지했다. 데스크톱은 첫 이동 중 약 11초에 `Page crashed`, 모바일은 대화상자를 기다리던 약 57초에 `Target crashed`로 끝났다. 실행기와 서버는 정상 종료해 `completed: true`, `sourceUnchanged: true` 보고서를 남겼으나 종료 코드는 1, `pass`와 `fullUiGateComplete`는 모두 false다. 화면 검사 전 종료돼 빈 품질 오류 목록이나 page/console/HTTP 오류 0건을 기능 통과로 해석하지 않는다. 같은 설정으로 추가 실행하지 않았으며, 메모리 절감량이나 탭 종료 원인은 확정하지 않았다.

### 실제 BG3D 컴포넌트 보조 화면

[`보조 화면 실행기`](../../e2e/studio-bg3d-component-ui.md)는 원고 host를 제외하고 제품 `StudioBackground3D`, 정본·History, 렌더러, SQLite Worker와 OPFS를 직접 연결한다. 제품 Vite 설정과 React Compiler를 유지하며, 전체 제품 라우트·부모 원고 삽입·로그인·팀 권한 검증을 대체하지 않는다. 실행기 판정 계약의 Node 검사 5개와 변경 6개 파일의 정상 커밋 훅을 통과했다.

`0211f70d767f3c3ef0a6ae2cb85d99ffecb94bc1`에서 기본 품질, Node heap 1024MiB로 실제 Chromium을 실행했다. 1440×900 데스크톱은 약 46초, 375×812 모바일은 약 9초에 실제 편집기 대화상자와 `WebGL2 초기화 중`까지 도달한 뒤 `Target crashed`로 끝났다. 요청한 모듈은 각각 1,577개·1,578개였으며, 두 화면 모두 실제 BG3D 대화상자가 표시되고 SQLite Worker 생성 이벤트와 URL이 관측됐다. `StudioCuttoonEditorHost` 요청은 0개였다. SQLite 초기화 성공·OPFS 저장 및 모델·재질·클립보드·재열기·실제 픽셀·접근성 검사는 완료하지 못했다.

실행기·서버는 정상 종료했으며 `completed: true`, `sourceUnchanged: true`, 종료 코드 1을 기록했다. `componentUiComplete`와 `fullUiGateComplete`는 모두 false다. 각 화면에서 누락된 추적 썸네일 17개에 해당하는 HTTP 404와 console 오류 17개가 확인됐다. 이후 해당 파일 17개를 정확한 Git 원본으로 복원하고 각 blob hash 일치를 확인했다. 정적 파일 복원만으로 화면 통과를 선언하지 않으며, 탭 종료 원인을 확정하지 않는다.

#### 저품질 복구 경로의 실제 실행

`406fc3800fed882060829b4f17ef86efb98bd2d5`에서는 저품질 profile로 두 화면 모두 실제 편집기·도형 생성·뷰포트 픽셀에 도달했다. 각 source 문서에서 실제 SQLite preference 저장·재조회, 제품의 저품질 복구·WebGL2 선택 버튼, OPFS와 Web Locks 기능을 확인했다. 첫 drawing buffer는 desktop 534×460/CSS 713×614, mobile 245×254/CSS 327×339.265625였고 실제 안티앨리어싱은 false였다. page/console/HTTP/request 오류는 0개였으나 복제 조준 검사의 잘못된 DOM hit 가정에서 실패했다. destination 문서·모델·개인 재질의 영속 복구는 아직 실행하지 못했다.

위 검사 코드와 접근성을 보완한 `a88d9bcbfb3c1f47808a4d95e17a18c98bbaad6e`의 재실행은 desktop의 카메라 패널 선택 중 `Target crashed`, mobile의 첫 이동 중 `Page crashed`로 끝났다. 소스는 유지됐지만 화면 검사를 수행하지 못했다. 브라우저 종료를 제품 예외나 커널 OOM으로 단정하지 않는다.

`0e87d2f9b554471d29dd08245abdba4d08144438`에서는 검사 서버 old-space 768MiB와 브라우저 old-space 512MiB·semi-space 4MiB, `MALLOC_ARENA_MAX=2`를 명시했다. 브라우저가 보고한 `jsHeapSizeLimit`은 553,000,000bytes였다. 두 화면에서 편집기·실제 도형·픽셀까지 다시 도달했고 페이지는 종료되지 않았다. 데스크톱 초기 작은 대상은 59개에서 0개로 줄었으며 배치 HUD 대비 위반·미확정도 0개였다. 남은 헤더 배경의 CSS 우선순위와 Tailwind `clip-path: inset(50%)` 보조 설명 판정은 별도로 확인했다.

이 실행에서는 실제 첫 조준 때 클립보드 미리보기가 자기 배치 도구를 외부 점유로 판정해 취소되는 제품 결함을 발견했다. 해당 단계 뒤의 재질·출력·새 문서 복구는 미실행이다. 자식 프로세스 RSS 합계의 관측 최대값은 2,125,400KiB이고 관측한 시스템 가용 메모리 최솟값은 2,885,272KiB였다. RSS 합계는 공유 페이지를 중복 집계할 수 있으며 프로세스 전체의 메모리 한도·이전 종료의 원인을 입증하지 않는다. 종료 코드 1, `completed: true`, `sourceUnchanged: true`이며 보조·전체 UI 완료는 모두 false로 유지했다.

후속 보완에서는 실제 에디터의 클립보드 가용성을 현재 `preview`의 출처·요청 ID와 연결했다. 자기 클립보드 배치가 켠 추론만 허용하고 측정·외부 미리보기·revision·modal session 변경은 계속 거부한다. 정상 확정 직후에도 마지막 완료 검사에는 해당 요청의 안정적인 ID를 사용하되, 미리보기 갱신·준비 알림·재확정에는 활성 ID를 별도로 요구한다. 실제 canonical·inference·smart placement·clipboard 훅과 History를 함께 사용한 회귀에서 수정 전 자기 취소와 `committed` 대신 `cancelled`로 끝나는 문제를 재현했다. 수정 후 관련 6개 파일·58개 검사, 변경 4파일 ESLint, CI·보조 판정 Node 46개와 소스 크기 19,048개 대상 검사가 통과했다. 새 연동 회귀는 필수 CI 목록에 등록했다. 실제 브라우저의 후속 실행은 별도로 판정한다.

## 원격 반영과 남은 기능

검증 당시 원격 push는 자동 승인 심사에서 공개 GitHub 게시에 대한 명시적 승인을 요구하며 실행 전에 차단했다. 커넥터나 별도 경로로 우회하지 않았다. PR 생성·승인·병합·운영 배포는 이루어지지 않았다. 이후 원격 작업은 실제 URL·40자리 SHA·CI 결과로 갱신해야 한다.

구현 범위와 남은 차이는 [공개 기능 대비 차이](studio-bg3d-public-feature-gaps.md)에 기록한다. 아직 모든 공개 동작이나 모든 PC·모바일·네이티브 환경의 동등성을 확인한 상태가 아니다.
