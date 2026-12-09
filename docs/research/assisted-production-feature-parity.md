# 제작 기능 대응 감사

- 작성일: 2026-12-09
- 상태: `current` 공개 UI·정적 분석·소스 호출 경로 감사 및 독립 구현. 실제 실행한 검증과 미확인 항목을 구분한다.
- ToonStudio 감사 초기 기준: `386be59055a6ee236aaccf84e87a9e24efeb2ee6`
- 목적: GlimNavi의 공개 제작 기능을 독립적인 동작 계약으로 정리하고 ToonStudio 실제 사용자 경로와 비교한다.

## 판정 기준

공개 화면에서 보이는 입력과 버튼, 클라이언트 정적 코드에서 확인한 연결, ToonStudio에 마운트된 UI와 호출 경로를 구분한다. 코드나 테스트 파일이 존재한다는 사실만으로 실제 공급자 생성·학습·저장 성공을 주장하지 않는다. 예제, 매개변수 제안, 엔진 내부 함수만 있는 경우에는 사용자 기능 완료로 세지 않는다.

이번 감사에서는 GlimNavi 공개 HTML·가이드와 공개 JavaScript 28개를 읽었다. 초기 3개에서 관측된 동일 출처 import 그래프를 확장하고 TypeScript AST로 28개 입력의 실제 구문 의존성을 대조했다. 범위와 제외 항목은 별도 manifest에 남겼다. 계정 로그인, 유료 생성, 학습, 비공개 서버 호출, 모델 품질 비교를 수행하지 않았다. ToonStudio 유료 공급자 호출도 실행하지 않았다. 아래의 기존 테스트는 근거 파일이며, 최종 실행 결과는 검증 기록에 별도로 남긴다.

## 공개 기능 목록과 ToonStudio 대응

표의 소스 경로는 별도 표시가 없으면 `apps/web/src/domains/creator/` 기준이다.

| 기능 | GlimNavi 공개 동작 | ToonStudio current: UI와 실제 연결 | target·남은 확인 |
| --- | --- | --- | --- |
| 작품 기획 | 작품 제목·장르·독자·소개·시놉시스·주제·인물·세계관, 대표 이미지 5MB | `studio-shell/StudioProjectLibraryPage` → 관리 페이지 → `useStudioProjectLibraryManagementController`로 작품 목록·복제·보관·휴지통·복원이 연결된다. `StudioProjectFeatureSuitePanel` → `StudioStoryDevelopmentPanel` → `studio-story-adaptation`은 로컬 기획 변환을 프로젝트에 반영한다. | 모든 기획 필드와 대표 이미지 제한의 일대일 동일성은 확인하지 않았다. 로컬 기획 변환을 LLM 각색으로 표시하지 않는다. |
| 회차·컷 관리 | 작품·회차·컷 목록·검색, 대사·효과음·콘티 상세·작업 파일 | production 라우트의 `ProductionEpisodeRoomPage` → `use-production-project-session` → `project-graph/studio-project-graph-client`와 API `studio-project-graph` 모듈로 연결된다. | 데모 어댑터의 예시와 서버 저장 성공을 구분한다. 실제 계정의 서버 왕복은 이번 감사 미실행이다. |
| AI 기획·각색 | 컷 설명·감정·배경·대사·연출 메모 | `StudioThreeDPreviewPanelStack` → `StudioScenarioAutoLayoutPanel`·`StudioAiComicDirectorPanel`의 생성 콜백 → `StudioCuttoonEditorHost` → `ai/studio-ai-client.generateScenarioScenes`. 디렉터 작업 API·승인 경로도 존재한다. | 실제 공급자 품질·과금·한도는 미검증이다. 스토리 기획의 로컬 변환과 이 LLM 경로를 분리한다. |
| 3D 콘티·포즈 | 마네킹·캐릭터 참조, GLB/FBX 리그, 원근·카메라·관절·프레임 조절, OpenPose, 캡처 생성·선화 전달 | `StudioThreeDPreviewPanelStack` 및 `scene-3d/StudioPoserPage` → `StudioMannequinPoserPanel` → scene handle의 `captureDataUrl` → 호스트 `onInsert`. 실제 캡처 삽입 경로가 있다. | 구성 브리프의 명시적 생성 클릭을 실제 포저 캡처 → 기존 참조 이미지 API → 디코딩 확인 → 안전 삽입으로 연결했다. 캡처 실패 시 참조 없는 생성으로 바꾸지 않으며 취소·120초 제한·문서 변경을 검사한다. GLB/FBX·OpenPose 등 모든 세부 옵션의 동등성은 별도 검증이 필요하다. |
| 캐릭터 참조 | 참조 이미지와 포즈를 사용한 일관성 생성 | `StudioAiToolPopoverBody` → `StudioAiCharacterConsistencyPanel` → 호스트 → `generateConsistentCharacterImage`. 이미지 역할 참조 API `generateImageWithRoleReferences`도 존재한다. | 참조 전달과 모델 결과의 실제 일관성 품질은 다른 판정 항목이다. 유료 실행은 미실행이다. |
| 그림체 학습·관리 | 5–20장의 PNG/JPG/GIF, 파일당 5MB, 그림체 생성·재학습·다운로드·휴지통 | 기존 실제 공급자 경로와 최신 메인의 계정별 학습 원장·weights 검증을 유지한다. `StudioAiLoraTrainingPanel` → 작업 manager → 업로드·접수·상태 조회 → 검증된 모델 생성으로 연결된다. | 가상 로컬 completed·LoRA URL·SVG 생성은 제거했다. 이전 로컬 프리셋은 실제 모델 및 조회·취소·복구 대상에서 제외한다. 소유 계정이 확인되지 않은 전역 기록은 원본을 보존하되 다른 계정에 상세 표시하거나 자동 이관하지 않는다. 실제 유료 학습은 미실행이다. |
| 드로잉·레이어 | 이동·리사이즈·브러시·채우기·지우개·스포이드, 순서·숨김·투명도·병합·추가·가져오기·삭제 | Studio 캔버스·레이어 편집과 `StudioInspectorImageToolsSection`의 브러시·채우기·선택·색 도구가 실제 선택 요소와 문서 변경에 연결된다. | 클린펜의 정확한 동작 및 Raw/합성 스포이드의 일대일 동일성은 이번 감사에서 확정하지 않았다. |
| 선화 | 모델 버전 선택, 업로드, 새 선화 레이어, 수정·재실행 | 인스펙터 → `StudioLineCleanupPanel` → `cleanupLineArt` → 선택 요소 `patchEl`. `StudioOnnxLineExtractPanel`도 별도 경로로 마운트된다. | 로컬 선화 정리와 타 서비스의 특정 AI 모델 버전을 동일한 것으로 간주하지 않는다. 공개 UI에서 v2.1·v2.2·v2.3 비활성 옵션이 관찰되었다. |
| 색 힌트 채색 | 낙서 힌트로 투명 선화와 밑색 레이어, 자동 실행·참조 색 팝업 | `StudioAutoColorHintsPanel` → `fill/studio-auto-color-hints-output` → 기존 단일 문서 commit으로 원본 숨김·밑색·투명 선화 PNG를 적용한다. 밑색과 선화의 `autoColorLayerPair`가 원본과 두 출력의 ID를 명시한다. | 두 번째 PNG 실패 시 부분 적용하지 않고 한 번의 undo로 복원한다. 관계는 공유 계약·JSON·ZIP·자동 저장·Web/서버 CRDT에 보존한다. 전체 복제·클립은 ID를 재매핑하고 부분 복사와 독립 AI·명암·OCR 백업은 오래된 관계를 제거한다. 외부 모델 품질 동등성은 미검증이다. |
| 참조 부위 팔레트 | 참조 이미지에서 팔레트 추출·부위 태그 수정, 최대 16개, 선화 자동 채색 | 기준에는 색 팔레트 추출과 AI 채색 UI가 각각 존재한다. 이번 변경은 `ai/reference-palette/StudioReferencePalettePanel`을 기존 채색 패널에 연결하고 부위별 색을 프롬프트에 보존한다. | 로컬 색 추출·기본 8부위(최대 16부위)의 수동 배정과 명시적으로 선택한 기존 AI 연결의 부위색 읽기를 구현했다. AI 결과는 초안이며 별도 적용을 눌러야 채색 지시에 반영한다. 일반 지시 편집과 무료·개인 키 경로에서 부위색 제약을 보존한다. 실제 유료 AI 호출은 미실행이다. |
| 참고 이미지 확대경 | 떠 있는 참고 창의 원본 픽셀 색 선택 | 기존 참고 보드의 정확한 원본 sampler에 `reference/useStudioReferenceLoupe`와 공용 확대경을 연결한다. 최대 11×11 원본 픽셀·좌표·HEX와 투명 픽셀을 보여 준다. | 마우스 hover는 색을 바꾸지 않고 클릭으로 선택한다. 터치는 기존 시작 시 선택을 유지하면서 이동한 마지막 픽셀을 놓을 때 반영한다. 모바일 공통 버튼 CSS의 터치 취소 문제를 이미지 버튼 경계에서 수정했고 실제 touchStart→Move→End, 종료·Escape·정본 불변을 검증했다. |
| 그림자·깊이 | 현재 합성 이미지를 입력하여 별도 AI 그림자 레이어 | `StudioImageAdjustmentsPanel` → `shading/StudioShadingAssistWiredPanel` → draft → `applyStudioShadingCommit`으로 연결된다. `useStudioShadingDepth`의 기존 Depth Anything 결과를 `StudioShadingDepthNormalProvider`가 원본 치수 RGB 노멀 PNG로 전달한다. | 사용자가 명시적으로 누를 때만 읽은 형태를 노멀 조명으로 옮긴다. 새 모델을 자동 실행하지 않으며 문서·페이지·선택·원본·권한 변경과 수동 업로드 이후의 오래된 결과를 거부한다. 외부 서비스 AI 그림자와 품질 동등성은 미확인이다. |
| 노멀맵·다중 광원 | Diffuse/Normal 입력·입체 보정, 광원 위치·타깃·밝기·각도·배경광, bake·undo/redo | `StudioNormalLightingPanel`·controls → 기존 worker 어댑터 → `applyStudioShadingCommit`을 실제 인스펙터에 연결했다. | 최대 8개 방향·점·스폿 광원, 8방향 프리셋, OpenGL/DirectX, 50단계 설정 undo/redo, 원본 보존 합성과 안전한 조건의 Multiply/Screen 출력이 동작한다. 문서 레시피·원본·노멀·출력 관계를 공유 계약·CRDT·JSON·자동 저장·자체 완결 ZIP에서 보존한다. 별도의 AI 노멀 생성 모델을 새로 제공한 것은 아니다. |
| 톤·라이브 명암 | 노멀 기반 8방향, Multiply/Screen 분리, 주·보조 타깃, 후면광·림광 | 기존 다중 광원 worker에 광원별 후면광·림광을 선택적으로 연결했다. 방향광 고도와 점·스폿 앞뒤 거리의 음수 값을 실제 입력할 수 있다. | 후면광·림광을 끄면 기존 출력과 fingerprint를 유지한다. 실제 미리보기·설정 및 문서 undo/redo를 데스크톱·모바일에서 확인했다. 별도 렌더러의 모든 톤 매개변수와 픽셀 동등성을 주장하지 않는다. |
| AI 조명 보정 | 선택 이미지에 방향·분위기를 지정해 생성 후 적용 | `StudioProductionWorkflowPanel` → `StudioFreeImageLayerEditDialog`의 조명 보정 → 기존 참조 이미지 API → 결과 미리보기 → 명시적 새 레이어 적용으로 연결했다. | 정사각 참조 패딩을 원래 치수로 복원하고 원본 알파·완전 투명 픽셀 RGB를 보존한다. 원본과 기존 소유 조명 출력은 숨겨 보존하며 한 번의 undo로 복구한다. 취소·닫기·잠금·문서 변경 뒤의 오래된 결과와 자동 적용을 차단한다. 실제 공급자 생성 품질·과금 검증은 미실행이다. |
| 단계 이동 | 기획 → 콘티 → 선화 → 채색 → 효과 | 이번 변경의 `ai/StudioProductionWorkflowPanel`을 `StudioAiToolPopoverBody`에 연결한다. 기존 기획·컷 구성·포저·선화 정리·색 힌트·참조 팔레트·깊이·노멀·레이어 편집으로 이동한다. | 다섯 단계에서 기존 도구를 열며 단계 선택 자체로 생성·문서 변경을 실행하지 않는다. 이미지가 필요한 도구는 기존 편집 권한과 선택 상태를 검사한다. 닫힌 인스펙터도 기존 데스크톱·모바일 열기 경로로 연결한다. 최종 실화면 결과는 아래 검증 기록에 남긴다. |
| 출력 | PNG, 원래 치수의 선택 이미지, 레이어 ZIP, PSD, 생성 결과 묶음 | 기존 PNG·PSD·CBZ·ORA·분할 출력에 `StudioImageLayerExportSection`을 연결했다. 선택 원본 크기 PNG, 숨김 이미지를 포함한 문서 크기 레이어 ZIP, 명시적 관계의 조명·채색 결과 ZIP을 제공한다. | 묶음 PNG는 원본 바이트를 보존하고 위치·크기·opacity·blend·클립은 manifest에 기록한다. 채색 묶음은 원본·밑색·선화의 동일 관계와 존재를 검사하며 이름으로 추정하지 않는다. 누락·자산 읽기 실패는 사유를 기록한다. 실제 데스크톱·모바일 파일 다운로드·픽셀·문서 불변 검증을 통과했다. |
| 저장·복구 | 생성 결과 저장 재시도, 작업 파일, 휴지통 복원 | 기존 collaboration wiring·autosave runtime·프로젝트 패키지 경로를 사용한다. 조명 레시피와 채색 관계를 JSON·자체 완결 ZIP·자동 저장·CRDT 계약에 보존한다. | 채색 결과의 실제 JSON 재가져오기·정본 동등성 및 한 번의 undo를 데스크톱·모바일에서 확인했다. 초기 백업 준비가 차단된 별도 시도는 아래 한계에 보존한다. 실제 계정의 원격 저장 왕복은 미실행이다. |
| 계정·지원·알림 | 로그인 세션, AI 데이터 동의, 알림 설정, 공지·FAQ·Q&A·게시판 | 계정 라우트의 설정·AI 설정·알림 설정, `NotificationCenterPage`·`NotificationSettingsPage`, `HelpCenterPage`·피드백, API customer-support 모듈이 있다. | 메뉴 존재와 제출 성공을 구분한다. 세션 철회·AI 데이터 동의·게시판 운영 흐름의 일대일 일치는 미확정이다. |
| 협업·리뷰 | 공개 작업실의 관리·공유 관련 UI | 호스트에서 실제 collaboration wiring·session runtime을 사용하고 project graph에 리뷰·승인·인계 계약이 있다. | 동시 접속·충돌·권한 통합 테스트는 이번 감사 미실행이다. 공개 경쟁 서비스의 서버 협업 방식은 확인 불가다. |

## REA 공개 JavaScript 분석 기록

분석 입력은 공개 HTML의 script src에서 선택한 같은 서비스의 파일 3개다. 원문은 임시 분석 디렉터리에만 보관하며 제품 코드에 복사하지 않는다.

| URL | 크기 | SHA-256 |
| --- | ---: | --- |
| https://glimnavi.com/assets/canvas-editor/main.js?v=lineart-v20-only-20261007 | 48,919 bytes | `b9f6abb3c8ffb7a61f146b8c854ee5840a9a2d6f7b013ee8c4d87c55eea9e6ca` |
| https://glimnavi.com/assets/autocolor/autocolor.page.js?v=debug | 59,611 bytes | `08d06b439ff1c19910c7397dc05b12eacdddb6358a2f6a65362b7dd09a55d696` |
| https://glimnavi.com/assets/lighting/lighting_tone_bridge.js?v=live | 71,647 bytes | `58844c2c2ef251b731a7b6d5cd4426c3a486222dbc0b7ae3008db94fedea5dd8` |

REA 6.9.0을 설치된 환경에서 실행했다. 실행 위치는 별도 임시 디렉터리이며 명령은 정적 분석 결과만 기록한다. 신규 설치·외부 스크립트 실행·생성 API 호출은 하지 않는다.

```sh
REA_ANALYSIS_PROVIDER=ghidra /Users/hjunkim/.local/bin/rea \
  analyze-javascript-application /private/tmp/toonstudio-public-feature-analysis/sources \
  --source-path canvas-editor/main.js \
  --source-path autocolor/autocolor.page.js \
  --source-path lighting/lighting_tone_bridge.js \
  --detail summary \
  --evidence_output /private/tmp/toonstudio-public-feature-analysis/evidence.json \
  --max-heap-mb 1024 --analysis-timeout-ms 30000 --format json
```

종료 코드 0, 약 20.7초, 3개 파일 180,177 bytes, 파싱 3·건너뜀 0·실패 0, AST 방문 26,579개, findings 113개를 기록했다. findings 수는 제품 기능 개수가 아니다. syntax 분석은 3개 모두 complete이나 application coverage는 **partial**, semantic coverage는 **unknown**이며 semantic unknown 11,464개가 남았다. 분석 잘림은 없었다. 선택하지 않은 import 파일·서버·모델 동작을 이 결과로 확정할 수 없다.

임시 기록: `source-manifest.json`, `analysis-command.json`, `summary.json`, `evidence.json`, `analysis.stderr.txt`. evidence는 38,254,717 bytes이며 분석 루트 artifact SHA-256은 `da97e2809e24700469f5547b22fdfdc651fa8dafa1a2ae2c3191b233ec004ecf`다. 재현 가능한 임시 원문·대형 evidence는 저장소 산출물에 넣지 않는다.

### 중간 import 그래프 분석(20개 입력)

관측된 동일 출처 정적 import/export 및 문자열 리터럴 import를 따라 기존 3개 사본과 추가 17개, 총 **20개 JavaScript · 409,426 bytes**를 분석했다. 입력 URL·크기·개별 SHA와 미수집 목록은 [공개 소스 인벤토리](assisted-production-public-source-manifest.json)에 기록했다. 기존 3개 원본은 SHA가 동일하며 덮어쓰지 않았다.

REA 6.9.0의 engine-free JavaScript 분석을 30초·1,024MB 한도로 실행해 exit 0, 20개 파싱 성공·실패 0, AST 57,981개·findings 215개를 확인했다. application·semantic coverage는 **partial**이며 의미 분석 결과는 예산으로 일부 잘렸다. 관측 내부 import 7개와 외부 CDN·계산 경로는 수집하지 않았다. findings는 기능 개수나 구현 동등성 점수가 아니다.

확장 입력 manifest의 SHA-256은 `ecad47c8b19d017f6ca856e78e788489620bcf02879237a887e69cb9ac96fa95`, REA subject digest는 `b2e00f1d4d2f6b3ceb4d6b89f7f8c8d1b1facb00d3e93e5c390baed46c0c2d24`다. 공개 스크립트는 실행하지 않았고 계정·생성·학습 API나 모델을 호출하지 않았다.

추가 계약은 다음과 같다.

- `assets/baseColor/flatcolor_client.js`의 local flatcolor는 밑색과 투명 선화 두 캔버스를 반환하며 호출부가 별도 레이어로 적용한다. 기존 원본과 채색 PNG 하나만 보관하는 경로와 구분한다.
- `assets/lighting/lighting_manager.js`는 최대 8개 광원과 적용 전 광원 설정 undo/redo를 관리한다. 문서에 조명을 적용한 뒤 되돌리는 것과 다른 기능이다.
- `assets/lighting/threejs_renderer.js`에는 후면 diffuse와 방향성 rim 항이 있다. ToonStudio 기존 worker와 수학이 다르므로 픽셀 동일성 또는 모든 후면광·림 제어의 동등성을 주장하지 않는다.
- `assets/canvas-editor/ai/ai-features.js`는 Normal 생성과 AI 조명 보정을 별도 SSE 작업으로 요청한다. 공개 클라이언트의 workflow 이름은 비공개 workflow JSON·가중치·학습 데이터나 생성 품질을 보여 주지 않는다.
- `assets/canvas-editor/utils/export-utils.js`의 합성 출력과 원래 치수의 활성 이미지 출력은 서로 다른 계약이다. 출력 기능의 이름만으로 모든 합성 경로를 동일하게 판정하지 않는다.

### 추가 수집과 구문 의존성 대조

<!-- LATEST_PUBLIC_ANALYSIS_START -->
기존 20개에 업로드·저장 재시도·참조 팝업·레이어 조작·조명 브리지 등 8개를 추가해 **28개 JavaScript · 478,983 bytes**를 분석했다. REA의 파싱 28개·실패 0, AST 68,294개·findings 308개이며 application coverage는 **partial**, semantic coverage는 **unknown**이다. 의미 분석의 unknown 28,105개가 남아 있으므로 이 수치로 전체 기능 동등성을 확정하지 않는다. 최신 evidence ID는 `ev_6f770d1c53ead7df283afcd892d7d60f20a2f854345c308fe81f01f3c4d048c7`, 분석 artifact SHA-256은 `6cef0e5d7a57a7e3dcaefb8d620397805267ef41404fc2991729819b391100ae`다.

TypeScript 6.0.3으로 공개 JavaScript를 실행하지 않고 `ImportDeclaration`·`ExportDeclaration`·문자열 리터럴 `import()`를 읽었다. 58개 구문 중 같은 출처 JavaScript 참조 50회·고유 URL 25개는 모두 수집한 28개 파일에 쿼리 문자열까지 일치한다. 이 구문 범위의 활성 미수집·파싱 오류·파일 SHA/크기 불일치는 0개다. 외부 CDN 참조는 8회·고유 URL 4개로 기록했으며 해당 패키지를 수집하거나 실행하지 않았다.

정규식이 주석 속 예제를 import로 잘못 읽었던 `/assets/lib_relight/three.module.js`와 `/assets/canvas-editor/demo/demo/sample-sets.js` 두 404는 활성 의존성에서 제외했다. 주석 오탐이며 서비스의 실제 연결 실패로 판정하지 않는다. HTML import map, require, worker, service worker, fetch/eval, 실행 시 만든 경로와 서버·모델 동작은 이 감사 범위에 포함하지 않는다. 최신 URL·바이트·SHA·제외 이유·분석 한계는 [공개 소스 인벤토리](assisted-production-public-source-manifest.json)에 보관한다.

추가 파일에서는 참조 이미지의 드래그·크기 조절·확대경·원본 픽셀색 선택, 레이어별 업로드·저장 직렬화·재시도, 원본 위치 보존 계약을 확인했다. ToonStudio 기존 참조 보드의 이동·크기 조절·파일 drop·회전·flip·원본 픽셀 스포이드와 정본 브러시 연결을 대조했다. 참조 확대경과 원본·밑색·선화 결과 묶음의 후속 상태는 구현 표와 최종 검증 기록에서 구분한다.
<!-- LATEST_PUBLIC_ANALYSIS_END -->

### 정적 분석으로 확인한 입출력 계약

- 캔버스 진입 모듈은 뷰어·레이어·업로드·그리기·단축키·AI·출력 모듈과 연결되고 제작 단계 사이에 캔버스·레이어 상태를 전달한다.
- 팔레트 선택의 `apiPalettesSelect({ refFile })` 입력은 참조 파일, `parts_csv`, `workflow_select` 등이다. 자동 채색의 `apiAutoColorSeed({ target, paletteJsonString })` 입력은 선화, `palette_json`, 워크플로 선택이다. 이는 호출 인자 계약이며 서버 성공을 뜻하지 않는다.
- `localColorize(lineartBlob, scribbleBlob)`와 확장 수집한 flatcolor 클라이언트는 밑색·투명 선화 출력 연결을 보여 준다. 실행하지 않은 하위 계산 모듈·서버 모델의 정확한 알고리즘과 품질은 확인하지 않았다.
- 자동 채색 모듈에는 흰색 투명화, 편집기로 레이어 전달, ZIP·PSD 및 일괄 출력 연결이 있다.
- 명암 브리지에는 광원 위치·방향·타깃·세기·반경·종류·색, ambient, 레이어 소유자·투명도·가시성·틴트, 감마·gain·threshold·mix·smooth·minArea 상태가 있다. Multiply/Screen 분리와 설정 저장·복원 연결을 확인했다. 별도 렌더러의 계산 결과는 검증하지 않았다.

## 공개 화면과 코드의 불일치

1. 홈페이지에는 기획·콘티가 Coming Soon으로 표시되지만 구체적인 제작 입력 화면이 공개되어 있다. 따라서 해당 기능을 모두 운영 완료로 판정하지 않는다.
2. 참조 자동 채색 UI는 선화 최대 1장을 안내하지만 선택한 JavaScript에는 `MAX_TARGETS_PER_BATCH = 5`가 있다. UI 제한·배포 코드·서버 제한이 일치하는지는 확인할 수 없다. 5장 서버 지원을 확정하지 않는다.
3. 그림체·작업실·계정 화면에 2025년 예시 데이터가 관찰되었다. 예시 화면이 계정 저장·학습·복구 성공의 근거는 아니다.
4. 화면의 모델 버전 명칭, 비활성 선택지, ToonStudio에 존재하는 같은 이름의 REA 제안 항목을 픽셀 처리 구현으로 간주하지 않는다. `ai/StudioRea15PlatformsWorkbenchPanel`과 `ai/assist/assist-rea15-webtoon-ecosystem-suite.ts`는 방향·파라미터 제안 경로이므로 실제 선화·채색 모델 완료 근거에서 제외했다.

## 독립 구현과 연결 상태

| 이번 변경 | 실제 연결과 동작 | 검증 상태 |
| --- | --- | --- |
| 부위별 참조 팔레트 | 로컬 참조 이미지 추출, 기본 8부위·최대 16부위, 현재 브러시 색 적용, 무료·개인 키 프롬프트의 부위색 보존 | 팔레트·AI 계약 8개 파일 78개 테스트 통과 |
| AI 부위색 읽기 | 사용자가 선택한 기존 AI 연결, 최대 1,024px 참조, 구조화된 부위·HEX 검증, 별도 초안 적용, 취소·오래된 결과 차단 | mock 계약과 실패·취소 테스트 통과; 실제 공급자 호출 미실행 |
| 투명 선화·밑색 분리 | 승인한 로컬 힌트로 두 PNG 생성, 원본 보존, 한 번의 문서 commit·undo, 중간 실패 시 부분 반영 금지 | 5개 파일 44개 테스트 통과 |
| 노멀맵 다중 광원 | 기존 worker·명암 commit, 최대 8광원, 8방향, OpenGL/DirectX, 원본 보존·분리 출력, 문서 레시피와 원본·노멀 참조 보관 | 최초 구현 47개 테스트 통과; 설정 history 추가 후 관련 6개 파일 34개 통과 |
| 조명 설정 undo/redo | 적용 전 50단계 설정 기록, 배경광·프리셋·광원 추가/삭제 포함, 문서 이동 시 이전 결과 거부 | 설정·문서 수명주기 테스트 통과 |
| 제작 단계 이동 | 기존 AI 도구 창의 기획·콘티·선화·채색·효과, 기존 도구 호출, 닫힌 인스펙터 열기, 스크롤 가능한 모바일 도구 창 | 최종 통합·실화면 기록은 아래에 남긴다 |
| 포저 캡처 참조 생성 | 명시적 생성 시 실제 캡처 바이트를 기존 참조 API에 전달, 실제 이미지 디코딩 뒤 안전 삽입 | 신규 19개 및 기존 포저 62개 테스트 통과 |
| 학습 완료 표시 정정 | 가상 로컬 완료·생성을 제거하고 실제 weights·계정 범위·lifecycle 검증과 결합한다. 전역 이전 기록은 다른 계정에 노출하지 않는다. | 초기 관련 22개 테스트 통과; 최신 메인 호환 후 3개 파일 39개 통과. 중복 합산하지 않는다. |
| 읽은 형태의 노멀 전달·후면광·림광 | 기존 깊이 결과 → RGB 노멀, 선택적 후면광·림광, 음수 숫자 입력, 공용 계약·워커·설정 기록 | 관련 단위 테스트와 실제 desktop 1440×900·touch mobile 375×812 두 시나리오 통과 |
| AI 조명 보정 | 기존 참조 생성 API, 원래 치수·알파 보존, 수동 미리보기 적용, 원본 보존·단일 undo, 취소·문서 수명주기 보호 | 관련 12개 파일 121개 단위 테스트 및 실제 desktop/mobile 4개 시나리오 통과. 공급자 응답은 fixture다. |
| 이미지·조명 결과 출력 | 정본 Skia 출력 경로의 레이어 PNG ZIP·원본 크기 PNG, 실제 조명 관계와 원본 PNG 바이트 보존 | 기본 출력 관련 74개, 조명 묶음 후속 34개 단위 테스트 및 실제 desktop/mobile 두 시나리오 통과. 중복 수치를 합산하지 않는다. |
| 채색 결과 관계·묶음 | 원본·밑색·선화 세 PNG의 명시적 관계, 저장·재열기·협업 왕복, 복제·클립·독립 백업의 ID 호환, 선택 결과 ZIP | 최종 관련 14개 파일 156개 단위 테스트 및 실제 desktop/mobile 두 시나리오 통과. 원본 PNG 바이트·색·알파·JSON 재열기·단일 undo를 검사했다. |
| 참고 원본 확대경 | 기존 픽셀 sampler·rAF preview store 사용, 마우스 hover/click 및 모바일 연속 터치, 원고·참고 배치 보존 | 실제 desktop/mobile 2개 시나리오 통과. 모바일 터치 취소를 재현한 뒤 `touchAction` 수정과 computed style·이벤트·최종 픽셀을 재검증했다. |

위 숫자는 각 작업 시점의 실제 실행 기록이며 서로 겹치는 테스트가 있어 단순 합산한 총계로 사용하지 않는다. 최종 통합 결과는 별도로 기록한다.

참조 팔레트의 부위 이름·색 배정, 광원 계산·문서 저장, 단계 이동은 ToonStudio의 기존 기능 계약을 사용해 독립적으로 구현했다. 타 서비스의 서버 워크플로 ID·가중치·학습 데이터·브랜드·화면 자산은 제품에 옮기지 않았다.

## 검증 기록

관련 테스트는 단순 UI 표시 외에 이미지 입출력, 원본 불변성, 한 번의 문서 적용·실행 취소, 문서·선택 변경 뒤 오래된 결과 차단, 공급자 오류·취소, 저장·재열기를 검사한다. 공급자 응답을 mock으로 검사한 결과는 실제 이미지 품질이나 학습 성공의 근거가 아니다.

<!-- FINAL_VALIDATION_START -->
2026-12-09에 수행한 검증 기록이다. 화면 검증은 고정한 제품 SHA별 독립 실행을 종합했으며, 하나의 전체 실행 결과로 표시하지 않는다. 이전 출력 시나리오의 재검증을 중복 계산하지 않은 고유 사례는 **12개**다.

| 실제 브라우저 범위 | 결과·제품 기준 | 확인한 계약 |
| --- | --- | --- |
| AI 조명 보정 | desktop/mobile 4개 통과 · `57d93a63a4d14b1ccc73ebb89045c7ca46f90928` | 실제 참조 요청의 치수·모델, 원본 알파와 투명 RGB, 수동 적용, 단일 undo/redo, 취소·늦은 응답·잠금, 44px·대비 |
| 깊이 노멀·후면광·림광 | desktop/mobile 2개 통과 · 같은 `57d93a63…` | 실제 깊이→RGB 노멀 전달, 음수 입력, 설정·문서 undo/redo, 터치·대비 |
| 참고 원본 확대경 | desktop/mobile 2개 통과 · `01d12d8fdb849ceec011e5f816f9b5f996aaa3d6` | 원본 픽셀·좌표·색상, hover 불변, 실제 touchStart→Move→End, 터치 취소 없음, 종료·Escape, 정본·배치 불변·대비 |
| 채색 결과 묶음 | desktop/mobile 각 사례 통과 · `02f9662f85e230382007ad415a18d2060870edca` | 원본·밑색·선화 PNG의 실제 바이트·알파·색과 관계, 출력 불변, 단일 undo, 실제 JSON 재열기·정본 동등성 |
| 이미지·조명 묶음 출력 | desktop/mobile 각 사례 통과 · 같은 `02f9662f…` | 원본 치수 PNG·숨김 레이어 ZIP 픽셀, 실제 노멀 업로드 뒤 source/composite/normal 세 PNG, 출력 전후 정본 불변 |

후속 6개 사례의 종합 기록은 `/private/tmp/toonstudio-final-followup-qa-result.json`이며, 선택한 사례의 전체 이름과 원래 report 통계·실패 이력을 함께 보관했다. 초기 AI·노멀 및 이전 출력 기록은 `/private/tmp/toonstudio-ai-relighting-qa-result.json`이다. QA 커밋은 `bccab83d0f21139ca7f9c6b0b2bc18c8f3969d1e`이며 임시 설정과 전용 Vite 서버를 정리했다.

- 최신 메인 LoRA 호환: 3개 파일 39개 테스트, 관련 ESLint 및 정상 commit hook 통과. 계정별 원장·실제 가중치 검증·늦은 응답 차단과 두 신규 공유 계약 export를 보존했다.
- 채색 관계·출력·복제·백업 호환: 14개 파일 156개 테스트 통과. 기존 테스트와 겹치므로 작업별 숫자를 단순 합산하지 않는다.
- 구조 검사: `57d93a63…`에서 전체 `validate:architecture`를 통과했다. 새 creator 루트 파일을 추가하지 않고 기존 폴더로 정리했으며 예산을 늘리지 않았다. 최종 메인 통합본의 전체 pre-push·타입·빌드는 이어서 기록한다.
- 전체 타입 검사: 이전 수동 실행은 inventory-preflight에서 SIGABRT로 끝나 Web/API 완료를 확인하지 못했다. 통과로 간주하지 않으며 정상 push hook의 전체 검증을 완료해야 한다.
- 이전 실패 관측: 한 초기 세션에서 저장된 그림 확인 실패로 JSON 백업이 차단됐다. 이후 모바일의 첫 백업 disabled 관측은 원인 설명·timing이 부족해 같은 원인으로 확정하지 않는다. 정상 초기화된 독립 실행에서 출력 계약은 통과했지만 초기 준비 문제의 수정 증거는 아니다. 저장 게이트·deadline을 완화하거나 강제 클릭하지 않았다.
- AI provider 응답은 HTTP fixture다. 실제 요청·픽셀 처리·문서 적용을 검사했으나 유료 생성·학습·모델 품질 비교는 미실행이다.
- axe 대비는 AI 대화상자·노멀 패널·표시된 참고 확대경 범위다. 채색·출력은 실제 화면 검토이며 해당 영역 전체에 대한 자동 대비 검사 통과로 확대하지 않는다.
- 원격 반영·운영 배포: 아직 완료하지 않았다. 코드 통합·로컬 검증·GitHub 필수 CI·운영 반영을 별도로 판정한다.
<!-- FINAL_VALIDATION_END -->

크레딧 가격·모델 품질·처리 시간·비공개 서버 동작은 공개 UI와 정적 분석으로 확정하지 않는다. 이 문서는 확인된 연결과 남은 차이를 추적하는 기준이다.

## 공개 확인 페이지

- [홈페이지](https://glimnavi.com/)
- [작품 기획](https://glimnavi.com/function-start.html), [컷 구성](https://glimnavi.com/function-step1.html), [3D 콘티](https://glimnavi.com/function-step2.html)
- [선화](https://glimnavi.com/function-step3.html), [색 힌트](https://glimnavi.com/function-step4.html), [참조 자동 채색](https://glimnavi.com/function-step4-autocolor.html)
- [그림자](https://glimnavi.com/function-step5-shadow-stage.html), [입체·조명](https://glimnavi.com/function-step5-complete.html), [톤 조정](https://glimnavi.com/function-step5-tone.html)
- [그림체 관리](https://glimnavi.com/picture-management.html), [작업실](https://glimnavi.com/my-studio.html), [보안](https://glimnavi.com/security.html)

공개 페이지 조회와 가이드 조사는 HTTP 200 응답을 기준으로 했다. 일부 페이지는 일반 웹 열기에서 실패했으나 Firecrawl의 캐시를 사용하지 않는 조회에서 200 응답을 확인했다.
