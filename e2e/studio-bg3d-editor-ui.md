# 배경 편집기 실제 화면 검증

- 상태: `migration`
- 기록일: 2026-12-09
- 범위: 로컬에서 실제 제품 라우트와 Three 뷰포트를 조작하는 데스크톱·모바일 검증

## 실행

저장소 루트에서 실행한다. `STUDIO_BG3D_UI_SOURCE_ROOT`는 검증 대상 소스이며, 실행기를 다른 worktree에 두어도 대상의 Vite 설정과 소스를 사용한다. 설치나 프로덕션 빌드는 실행하지 않는다.

```bash
PLAYWRIGHT_EXECUTABLE_PATH=/tmp/chromium \
STUDIO_BG3D_UI_SOURCE_ROOT=/absolute/path/to/toonstudio \
STUDIO_BG3D_UI_URL=http://127.0.0.1:5261 \
STUDIO_BG3D_UI_OUTPUT=/tmp/toonstudio-background-editor-ui \
STUDIO_BG3D_UI_SCOPE=full \
STUDIO_BG3D_UI_AUTH=guest \
STUDIO_BG3D_UI_TIMEOUT_MS=600000 \
NODE_OPTIONS=--max-old-space-size=1536 \
node e2e/run-studio-bg3d-editor-ui-local.mjs
```

로컬 실행기는 같은 Node 실행에서 Vite 서버와 Playwright를 열고 `finally`에서 둘 다 닫는다. exec마다 localhost가 분리되는 환경에서도 별도 공개 서버나 터널이 필요 없다. 이미 같은 실행 환경에서 준비한 서버가 있으면 `run-studio-bg3d-editor-ui.mjs`를 직접 사용한다. 서버 준비를 확인한 뒤 브라우저를 연다.

로컬 실행기는 Vite의 `server.preTransformRequests`를 `false`로 설정한다. 브라우저가 요청하기 전 HTML·정적 import의 선행 변환을 중지하며, 실제 요청의 변환과 프로젝트 React Compiler·제품 코드·검증 기준은 유지한다. 서버와 client 환경에 최종 적용된 값을 실행 로그에 기록한다. 선행 작업의 동시 시작을 줄이는 설정이며 메모리 절감량이나 전체 화면 통과는 아직 입증하지 않았다. 직접 실행기에 별도 서버를 연결한 경우에는 해당 서버의 설정을 확인해야 한다.

`STUDIO_BG3D_UI_SCOPE=start`는 편집기 진입, 사용자가 직접 고르는 WebGL2 엔진, 헤더·전체 레이아웃, 도형 추가와 실제 캔버스 픽셀까지만 검사한다. 기본 초기 제한 시간은 화면 크기당 90초이며, 콜드 변환에는 명시적으로 300초 등을 지정한다. `STUDIO_BG3D_UI_DEVICE=desktop` 또는 `mobile`로 한 화면만 실행할 수 있다. 지정하지 않으면 1440×900, 375×812를 순차 실행한다.

## 실제 조작과 증거

전체 범위는 다음 순서를 사용한다.

1. `/studio/bg3d` → 정밀 편집 → 사용 가능한 `WebGL2로 계속` 복구 버튼 → 카메라 컷 → 세부 전문가 도구 전체 열기 → WebGL2 선택 확인 → 실제 상자 추가와 합성 프레임 캡처
2. 선택 객체의 `Ctrl+D` → 실제 배치 미리보기 → 표면 클릭 또는 모바일 탭·확정 → 장면 undo 한 번. DOM의 실제 outliner ID 집합이 원래대로 돌아와야 한다.
3. 검증기가 직접 그린 투명 PNG를 파일 입력에 전달 → 이미지 캐릭터 가져오기 → 실제 재질 슬롯 선택
4. 공유 재질 편집 → 개인 재질 저장·이름 변경·선택 모델 전체 적용·목록 재조회
5. 초점 거리의 `빈 값 → 0.5` 입력과 DoF·Bloom·색 보정 켜기 → 채운 단면 추가 → 실제 컷 썸네일 촬영
6. 브라우저의 기본 `copy`/`paste` 이벤트와 OS 클립보드로 복사 → 원본 탭 종료 → 같은 브라우저·다른 문서 탭에서 원본 모델을 OPFS에서 다시 읽어 붙여넣기

모델 로드, CAS, SQLite, GLB 생성, 렌더, 클립보드 데이터, 재질 적용, 캡처와 undo는 모의하지 않는다. PNG 생성만 검증용 입력을 만드는 과정이다. 원본 탭은 새 문서 탭을 열기 전에 닫아 두 개의 큰 편집기가 동시에 메모리를 점유하지 않도록 한다.

각 단계의 시작·완료·오류를 `report.json`에 기록하고 영역별 스크린샷을 남긴다. 전체 페이지 가로 오버플로, 깨진 이미지, 활성 조작 요소의 실제 44×44px 크기, 가로 잘림 후보를 검사한다. 네이티브 checkbox/radio는 연결된 label의 클릭 영역을 측정한다. 현재 열린 영역에만 axe의 대비·버튼 이름·label 검사를 순차 실행하고, 자동 판정 불가 항목도 남긴다. 캔버스는 Playwright 합성 PNG를 해독해 단색 여부를 확인한다. 이 통계가 개별 shader의 정확한 픽셀 결과를 대신하지는 않는다.

## 결과 해석

- 기본 인증 모드는 실제 제품이 지원하는 게스트다(`STUDIO_BG3D_UI_AUTH=guest`). 원격 realtime origin과 dev proxy를 비운 로컬 설정에서 제품의 게스트 transport·개인 재질함(`owner: guest`)·OPFS를 그대로 사용한다. 가짜 입장권이나 WebSocket 성공은 제공하지 않는다. 로그인 계정·서버 저장은 검증하지 않는다.
- `STUDIO_BG3D_UI_AUTH=fixture`는 명시적인 인증 actor fixture다. 로그인 사용자의 auth-ticket 요청은 현재 제품 계약상 local-only 환경에서도 필요하며, 제공하지 않은 요청은 503으로 남겨 무오류 gate를 통과시키지 않는다. 역할 작업공간의 두 GET만 실제 정규화 계약에 맞는 빈 읽기 응답을 제공하고 PUT은 성공 처리하지 않는다.
- console error, HTTP 오류, 실패 요청, page error의 원문을 기록한다. 의도한 API 503과 실제 모듈·정적 자산 실패를 구분한다. 임의 API에 빈 성공 객체를 돌려주거나 오류를 전부 제외하지 않는다.
- Chromium과 renderer 이름, SwiftShader 여부를 기록한다. 이 실행기의 소프트웨어 GPU 결과를 native GPU 검증으로 표현하지 않는다.
- 시작·끝 Git SHA와 작업 상태가 달라지면 같은 소스 검증으로 통과시키지 않는다.
- `pass`는 요청한 자동 검사 범위의 결과다. `fullUiGateComplete`는 두 화면 크기의 `full` 범위를 완료하고 자동 검사·console 오류 0건·API 오류 0건을 충족하며 대비의 수동 검토 항목이 없을 때만 참이다. `full` 실행의 종료 코드도 이 전체 gate를 따른다. API fixture의 실제 서비스 검증이나 전체 타입·빌드·CI·배포 게이트를 뜻하지 않는다.
- 잠재적인 겹침·잘림과 시각적 완성도는 스크린샷도 직접 검토한다. 무대의 실제 패스별 픽셀 검증은 별도 image-character/render-effects probe를 사용한다.

## 최초 실행에서 확인한 제한

2026-12-09의 `89a10911b` 로컬 초기 검사는 첫 BG3D 대화상자 표시 전에 90초 제한에 도달했다. Vite와 Chromium 접속은 성공했고 page error는 0이었다. sparse checkout에서 빠진 `/bootstrap-compat.js`, `/bootstrap-theme.js`, `/offline-draw/bootstrap.js`가 각각 404와 console error를 발생시켰다. 세 파일은 HEAD에서 추적되며 통합 담당자가 원본을 복원했다. 이번 결과를 화면 검증 통과로 기록하지 않는다. 최종 통합 소스와 충분한 콜드 로딩 예산에서 다시 실행해야 한다.

`77c2b25e`의 300초 초기 재검사는 실제 대화상자·정밀 모드까지 진입했지만, 통합 무대에서 전문가 전체 도구를 먼저 열지 않은 실행기의 선택자 때문에 실패했다. `desktop-failure.png`에는 실제 무대와 사용자가 누를 수 있는 `WebGL2로 계속`이 표시됐다. page error는 0이며 `/offline-draw/cache.js` 404 1건과 명시하지 않은 auth-ticket·역할 설정 fixture 503이 기록됐다. 후속 실행기는 실제 전문가 도구 진입, 게스트 경로, 비동기 재질 저장 완료 확인을 사용한다. 이 재검사 역시 렌더·전체 UI 통과 근거가 아니다.
