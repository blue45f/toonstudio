# 제작 기능 대응 감사

- 작성일: 2026-12-09
- 상태: `current` 공개 UI·정적 분석·소스 호출 경로 감사 및 독립 구현. 실제 실행한 검증과 미확인 항목을 구분한다.
- ToonStudio 감사 초기 기준: `386be59055a6ee236aaccf84e87a9e24efeb2ee6`
- 목적: GlimNavi의 공개 제작 기능을 독립적인 동작 계약으로 정리하고 ToonStudio 실제 사용자 경로와 비교한다.

> **현재 체크포인트:** 선택형 셀 명암·작은 점 정리·여덟 방향 통합 프리셋을 구현했고 단위 13파일·120/120을 통과했다. CI 시작 설정도 수정했다. main 통합 뒤 저장·안내 회귀 6파일·119/119와 아키텍처를 통과했고, 후속 `bcb151ff…` 통합의 기획·명암 영역 회귀 5파일·62/62도 통과했다. **실제 UI 44사례·전체 타입·필수 원격 CI·운영 배포는 미완료다.** 아래 ‘셀 명암 후속 체크포인트’가 현재 판정이며 이전 절의 공개·병합·실패 기록은 당시 SHA의 역사적 근거다.

## 판정 기준

공개 화면에서 보이는 입력과 버튼, 클라이언트 정적 코드에서 확인한 연결, ToonStudio에 마운트된 UI와 호출 경로를 구분한다. 코드나 테스트 파일이 존재한다는 사실만으로 실제 공급자 생성·학습·저장 성공을 주장하지 않는다. 예제, 매개변수 제안, 엔진 내부 함수만 있는 경우에는 사용자 기능 완료로 세지 않는다.

이번 감사에서는 GlimNavi 공개 HTML·가이드와 공개 JavaScript 28개를 읽었다. 초기 3개에서 관측된 동일 출처 import 그래프를 확장하고 TypeScript AST로 28개 입력의 실제 구문 의존성을 대조했다. 범위와 제외 항목은 별도 manifest에 남겼다. 계정 로그인, 유료 생성, 학습, 비공개 서버 호출, 모델 품질 비교를 수행하지 않았다. ToonStudio 유료 공급자 호출도 실행하지 않았다. 아래의 기존 테스트는 근거 파일이며, 최종 실행 결과는 검증 기록에 별도로 남긴다.

## 공개 기능 목록과 ToonStudio 대응

표의 소스 경로는 별도 표시가 없으면 `apps/web/src/domains/creator/` 기준이다.

| 기능 | GlimNavi 공개 동작 | ToonStudio current: UI와 실제 연결 | target·남은 확인 |
| --- | --- | --- | --- |
| 작품 기획 | 작품 제목·장르·독자·소개·시놉시스·주제·인물·세계관, 대표 이미지 5MB | `studio-shell/StudioProjectLibraryPage` → 관리 페이지 → `useStudioProjectLibraryManagementController`로 작품 목록·복제·보관·휴지통·복원이 연결된다. `StudioProjectFeatureSuitePanel` → `StudioStoryDevelopmentPanel` → `studio-story-adaptation`은 로컬 기획 변환을 프로젝트에 반영한다. 추가 연결: `production-hub/ProductionProjectCoverSettings`의 PNG 준비·명시 표지 저장과 `ProductionBriefAudienceSettings`의 장르·독자 새 초안 저장. | 표지 준비·수동 저장·장르/독자 취소·정규화·승인 원본 보존은 desktop/mobile 2 PASS. 다른 모든 기획 필드와 공개 서비스의 대표이미지 세부 제한까지 일대일 동일하다고 확인한 것은 아니다. 실서버 표지 변환·DB 인가는 HTTP fixture UI 근거와 구분한다. |
| 회차·컷 관리 | 작품·회차·컷 목록·검색, 대사·효과음·콘티 상세·작업 파일 | production 라우트의 `ProductionEpisodeRoomPage` → `use-production-project-session` → `project-graph/studio-project-graph-client`와 API `studio-project-graph` 모듈로 연결된다. | 데모 어댑터의 예시와 서버 저장 성공을 구분한다. 실제 계정의 서버 왕복은 이번 감사 미실행이다. |
| AI 기획·각색 | 컷 설명·감정·배경·대사·연출 메모 | `StudioThreeDPreviewPanelStack` → `StudioScenarioAutoLayoutPanel`·`StudioAiComicDirectorPanel`의 생성 콜백 → `StudioCuttoonEditorHost` → `ai/studio-ai-client.generateScenarioScenes`. 디렉터 작업 API·승인 경로도 존재한다. | 실제 공급자 품질·과금·한도는 미검증이다. 스토리 기획의 로컬 변환과 이 LLM 경로를 분리한다. |
| 3D 콘티·포즈 | 마네킹·캐릭터 참조, GLB/FBX 리그, 원근·카메라·관절·프레임 조절, OpenPose, 캡처 생성·선화 전달 | `StudioThreeDPreviewPanelStack` 및 `scene-3d/StudioPoserPage` → `StudioMannequinPoserPanel` → scene handle의 `captureDataUrl` → 호스트 `onInsert`. 실제 캡처 삽입 경로가 있다. 추가 연결: 현재/측면/직교 카메라의 OpenPose PNG 내보내기와 명시 생성 시 pose 참조 전달. `scene-3d/imported-rig`의 매핑 리그·정본 제어/skin 보조 모듈은 단계별 통합 중. | 캡처 실패 시 참조 없는 생성으로 바꾸지 않는 가드와 취소·120초 제한·문서 변경 검사는 유지한다. OpenPose는 desktop/mobile 2 PASS 및 실제 PNG 6개 다운로드로 확인했다. GLB/FBX 매핑 리그는 Phase2B 7 suites·32 tests PASS이나 실제 파일/UI·장면 교체·저장 복원은 미완료이며 임의 리그 전체 지원으로 확대하지 않는다. |
| 캐릭터 참조 | 참조 이미지와 포즈를 사용한 일관성 생성 | `StudioAiToolPopoverBody` → `StudioAiCharacterConsistencyPanel` → 호스트 → `generateConsistentCharacterImage`. 이미지 역할 참조 API `generateImageWithRoleReferences`도 존재한다. | 참조 전달과 모델 결과의 실제 일관성 품질은 다른 판정 항목이다. 유료 실행은 미실행이다. |
| 그림체 학습·관리 | 5–20장의 PNG/JPG/GIF, 파일당 5MB, 그림체 생성·재학습·다운로드·휴지통 | 기존 실제 공급자 경로와 최신 메인의 계정별 학습 원장·weights 검증을 유지한다. `StudioAiLoraTrainingPanel` → 작업 manager → 업로드·접수·상태 조회 → 검증된 모델 생성으로 연결된다. | 가상 로컬 completed·LoRA URL·SVG 생성은 제거했다. 이전 로컬 프리셋은 실제 모델 및 조회·취소·복구 대상에서 제외한다. 소유 계정이 확인되지 않은 전역 기록은 원본을 보존하되 다른 계정에 상세 표시하거나 자동 이관하지 않는다. 실제 유료 학습은 미실행이다. |
| 드로잉·레이어 | 이동·리사이즈·브러시·채우기·지우개·스포이드, 순서·숨김·투명도·병합·추가·가져오기·삭제 | Studio 캔버스·레이어 편집과 `StudioInspectorImageToolsSection`의 브러시·채우기·선택·색 도구가 실제 선택 요소와 문서 변경에 연결된다. 추가 연결: 원고 스포이드의 표시색/현재 레이어/최상위 레이어·평균·제외 옵션을 정본 채집에 연결하고, 클린펜의 로컬 Skia 처리→원본 보존·숨김+새 PNG 단일 commit을 연결. | 원고 스포이드 desktop/mobile 2 PASS(실제34요청·브러시 RGB·문서 불변), 클린펜 동일 실행 desktop/mobile 2 PASS(native721×480·영역 밖 RGBA 변경0·alpha·단일 Undo/Redo)를 확인했다. 모든 특수효과와 공개 Raw/클린펜 세부 동작의 일대일 동일성까지 확대하는 주장은 아니다. |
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
| 표지·기획의 명시 저장 | `ProductionProjectCoverSettings`의 파일 준비→미리보기→명시 저장, `ProductionBriefAudienceSettings`의 취소·정규화·새 draft 저장으로 승인된 기존 개요를 보존. | desktop/mobile 2 PASS; 준비 PNG2회·수동 저장4회·reload 확인. 서버 준비/저장은 HTTP fixture 경계. |
| 원고 스포이드의 샘플링 설정 | 표시색/현재/최상위 source, 정확한 픽셀·3×3·11×11, 잠금 제외·숨김·투명 처리와 실제 브러시색·자동 복귀를 정본 host에 연결. | desktop/mobile 2 PASS;34요청 중28 sampled·6 empty; 원고 불변 확인. |
| OpenPose 조건 PNG 출력 | 실제 포저의 현재/측면/직교 카메라 PNG 다운로드와 명시 생성 요청의 pose 참조 전달·응답 이미지 삽입. | desktop/mobile 2 PASS; 실제 다운로드 PNG6개·픽셀/치수/alpha·카메라 변화·단일 Undo/Redo. AI 요청·응답은 HTTP fixture로 검증했으며 유료 provider 추론은 실행하지 않았다. |
| 가져온 휴머노이드의 수학·소유권 | 실제 bound Bone 매핑·rest 축 보정·정본 IK 길이·skin 선택 및 소유권/rollback 보조 모듈. | Phase2B 7 suites·32 tests PASS. 실제 GLB/FBX 파일/UI·장면 교체·저장 복원은 통합 중이며 브라우저 완료0개. |
| 클린펜의 실제 이미지 작업 | 실제 파일·mouse/touch·로컬 Skia 처리 후 원본 보존·숨김+새 PNG를 한 commit으로 적용. 신규 지우개 획의 정본 압력 메타데이터도 보완. | 동일 실행 desktop/mobile 2 PASS; native721×480·영역 밖 RGBA 변경0·alpha·로컬 Undo/취소·단일 문서 Undo/Redo. 통합 후8개 파일70개 단위 PASS; AI 호출 없음. |

위 숫자는 각 작업 시점의 실제 실행 기록이며 서로 겹치는 테스트가 있어 단순 합산한 총계로 사용하지 않는다. 최종 통합 결과는 별도로 기록한다.

참조 팔레트의 부위 이름·색 배정, 광원 계산·문서 저장, 단계 이동은 ToonStudio의 기존 기능 계약을 사용해 독립적으로 구현했다. 타 서비스의 서버 워크플로 ID·가중치·학습 데이터·브랜드·화면 자산은 제품에 옮기지 않았다.

## 검증 기록

관련 테스트는 단순 UI 표시 외에 이미지 입출력, 원본 불변성, 한 번의 문서 적용·실행 취소, 문서·선택 변경 뒤 오래된 결과 차단, 공급자 오류·취소, 저장·재열기를 검사한다. 공급자 응답을 mock으로 검사한 결과는 실제 이미지 품질이나 학습 성공의 근거가 아니다.

<!-- FINAL_VALIDATION_START -->

<!-- FINAL_VALIDATION_BASELINE_NOTE -->
> 다음 기존 기록은 당시 완료한 12개 UI 사례와 각 실행의 기준선이다. 기존 단위·구조·타입 검사 및 한계 기록을 보존한다. 최신 추가 결과와 합산 기준은 이 블록 끝의 ‘2026-12-09 추가 검증’에 적는다.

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

<!-- FINAL_VALIDATION_ADDITIONS_START -->
### 2026-12-09 추가 검증과 현재 완료 범위

**완료된 고유 브라우저 사례는 20개다.** 기존 12개 기준선에 OpenPose 2개, 원고 스포이드 2개, 표지·기획 2개, 클린펜 2개를 추가한 수치다. 데스크톱과 실제 touch mobile은 별도 사례로 센다. 같은 spec·test title·viewport의 재실행은 추가하지 않으며, 이 20개가 하나의 최종 통합 SHA에서 한 번에 실행됐다는 뜻은 아니다.

| 추가 기능군 | 실제 결과와 검증 범위 | 실행한 제품·증거 |
| --- | --- | --- |
| 원고 스포이드 | 데스크톱·모바일 **2 PASS**. 화면별17개, 총 **34개 요청:28 sampled·6 empty**. 표시색/현재 레이어/최상위 레이어, 정확한 픽셀·3×3·11×11 평균, 잠금 제외·숨김·투명 처리, 실제 브러시 RGB와 자동 복귀·문서 불변을 확인했다. | 제품 `f97c1a19785f264c640dbb939a875bd9a3033a25`, spec SHA `db4524b48b2b1aec1e2625714b1c8648e34f1e889f04872aa2e2f01b10b33848`; `/private/tmp/toonstudio-eyedropper-popup-browser-report.json` 및 `-run.json`. |
| 프로젝트 표지·기획 | 데스크톱·모바일 **2 PASS**. 최종 import 정렬본 실행18.896초. PNG 준비2회, 명시 저장4회. 실제 파일 chooser·multipart PNG bytes·투명/반투명 RGBA 미리보기, 자동 저장 없음, 명시 표지 저장·reload, 장르/독자 취소·정규화·새 draft 저장·승인된 원본 개요 보존을 확인했다. | 같은 제품 `f97c1a19785f264c640dbb939a875bd9a3033a25`, spec SHA `bafdb21220a1546794a7363f734655fd9d8077d4721e3628e57a26869aa10e56`; `/private/tmp/toonstudio-production-cover-planning-visual-native-details-imports-browser-report.json`. |
| OpenPose | 데스크톱·모바일 **2 PASS**, 약64초. 화면별 현재/측면/직교 PNG3개, 총 **실제 PNG 다운로드6개**. signature·header/decoded 치수·viewport 비율 오차<0.01·전체 alpha255·검은 픽셀>50%·색 픽셀>20·카메라 변경 후 pixel SHA 변화를 확인했다. 명시 생성 전에는 생성 요청0이며, 생성 요청의 pose 참조 픽셀·prompt와 fixture 결과의 단일 Undo/Redo 삽입을 확인했다. | 제품 `5a971914d1e17188eb5812c29586ccda0f8df06d`, base `342a232425fe7034c59fe973f8fa09b20a8a21f2`, spec SHA `bf5e6365774695d3b9a490bfc67480cd90cd93ee9f0b65e02de106a0c0ebfe06`; `/private/tmp/toonstudio-openpose-5a971914d1e1-followup-ui-20261209T091650775084Z-result.json`. |
| 클린펜 | **동일 실행 desktop/mobile 2 PASS**,132.996초, 재시도·skip0, source/server stable. 실제 파일 입력·mouse/touch·Skia와 native PNG 다운로드 **721×480**을 확인했다. 수정 영역 밖 RGBA 변경0, alpha, 원본 자산 보존·원본 숨김+새 PNG 단일 commit/Undo/Redo, 로컬 획 Undo·취소 시 문서 불변을 검사했다. | 제품 `0e0bd38ac3f36b3a05ad3b40e5b3bc5fee9b1791`, base `99963404e7af91d8357a7007d2125e3a337051bd`, spec SHA `41d000a96982b5632727a74214a6749b622b68172a4db912bd9b1bc5561bde56`; `/private/tmp/toonstudio-clean-pen-image-ui-20261209T092846059855Z-result.json` 및 `-playwright.json`. |

표지·기획의 새 UI에는 **대비 검사4범위, 실제 버튼44px 검사8개, 가로 넘침0 확인4지점, 스크린샷4개**의 증거가 있다. Axe violations는0이며, gradient 때문에 남은 **raw incomplete12개는 실제 computed 색·텍스트 Range·불투명 배경과 합성 범위의 보수적 대비 하한으로12개 모두 해소했고 unresolved는0**이다. 각 하한은4.5 이상이다. 닫힌 native details의 내용은 첫 summary 바깥·실제 content-visibility:hidden·checkVisibility false가 모두 확인된 경우만 페인트 후보에서 제외한다. 이를 Axe incomplete 자체가0이었다고 표현하지 않는다. 범위는 실제 기본 테마와 화면별 사용한 버튼4개이며, 모든 테마·모든 입력의 접근성을 검증한 것은 아니다. OpenPose assist의 Axe 근거는 violations0이며 incomplete0까지 확인한 것은 아니다.

스포이드·표지/기획 QA4파일은 `e7c0ceff367b80254ba1595ea097fc2aa1d680f0`에 정상 커밋됐다. helper17개 PASS, ESLint `--max-warnings=0`, diff 검사와 정상 hook을 통과했고 작업본은 clean이었다. 루트에는 `ee881c846a016dae22668691e10ee2ab318c32f6`로 통합됐다. 이 커밋 식별자와 실제 브라우저 제품 기준 `f97c1a…`는 구분한다. 증거 요약은 `/private/tmp/toonstudio-assisted-qa-finalize-native-details-imports-result.json`이다. import 정렬 전 동일 두 사례19.25초 PASS와 이후 린트 경고3개로 중단한 기록은 보존했으며, 이를 추가 사례로 합산하지 않는다.

기존 AI4개도 최신 main 호환 제품 `b232dc8e72ad5b2ba4fa8cc3ea24de2b4d459541`에서 데스크톱2개와 실제 모바일 메뉴 경로 보완 후 모바일2개로 다시 통과했다. 서로 다른 두 실행의 결과이며, 같은4개 사례의 재검증이다. `/private/tmp/toonstudio-ai-policy-regression-result.json`을 별도 근거로 보존한다.

클린펜의 초기 픽셀 실패는 실제 제품 결함이었다. 새 지우개 획에 정본 `pressureModel: "linear-full-v1"`이 빠져 입력48px가 pressure1에서 레거시 공식의81.6px로 넓어졌다. 새 획의 메타데이터만 보완했으며 전역 레거시 공식, 기대 bounding box, 영역 밖 RGBA·alpha assertion은 완화하지 않았다. 해당 실패와 모바일 닫기 selector 실패 기록을 보존한다. 최종 코드 통합 후 루트 `7dc8bbb3dae914f07aa56bd581e848e5631aea4f`에서8개 파일·70개 단위 검사도 통과했고 작업본은 clean이었다. `/private/tmp/toonstudio-root-clean-pen-integration-result.json` 및 `-unit-report.json`을 근거로 둔다. 표지 준비 API14개와 OpenPose179개의 별도 단위 근거도 있으며, 다른 실행과 중복될 수 있으므로 누적 합산하지 않는다.

#### 계속 진행 중인 범위

| 범위 | 현재 실제 근거 | 완료 집계와 남은 검증 |
| --- | --- | --- |
| 매핑한 휴머노이드 리그 | Phase2B **7 suites·32 tests PASS**,4.31초, 소유 파일 ESLint/diff PASS. 기준 `118ede6c4897339934b00c7dff0ed02b1501e0cf`+검증한 미커밋 manifest. 실제 skin/control 초기 일치, 루트 변환·관절·손목 skin, 측정 IK 길이, 소유권·실패 복구를 검증했다. | 실제 GLB/FBX 파일 가져오기·장면 교체·저장 복원·브라우저 raycast/포징 UI는 연결·검증 중이며 브라우저 완료 사례0개. `/private/tmp/toonstudio-mapped-humanoid-phase2b-20261209T092025988265Z-result.json`. 이전 Phase2A30 PASS/배치1 FAIL과 초기2.3배 좌표 진단은 보존했다. |

#### 증거 경계

- **실제 PNG와 생성 서버를 구분한다.** 기존 이미지·조명 내보내기와 이번 OpenPose·클린펜은 실제 다운로드 파일을 확인하는 경로다. 표지 사례는 업로드 원본 bytes와 브라우저 미리보기 픽셀을 확인하며, 해당 스펙이 native PNG 다운로드를 추가 검증한 것은 아니다.
- **HTTP fixture는 UI와 요청 계약의 근거다.** 표지 준비·프로젝트 읽기/저장 및 AI 이미지 응답을 fixture로 제공했다. 실제 서버 이미지 변환·DB 쓰기·인가, 유료 AI provider의 품질·비용·완료는 이 실행에서 검증하지 않았다. OpenPose는 직접 만든 파란256px 응답 PNG를 사용했고 외부 provider POST/ONNX 요청은0이었다. 클린펜은 guest/offline HTTP fixture와 로컬 Skia만 사용했으며 AI·유료 추론을 호출하지 않았다. 실제 앱 store를 주입하거나 완료 상태를 가장하지 않았다.
- OpenPose의 관절별 좌표 일치는 pure/model/scene 단위 근거이며, 브라우저 E2E가 관절별 오차를 측정한 것은 아니다. 이 결과를 OpenPose JSON 가져오기나 임의 GLB/FBX 리그 전체 지원으로 확대하지 않는다.
- 초기 `autosaveCheckFailed`로 JSON 백업이 비활성화됐던 관측은 해결됐다고 판정하지 않는다. 이후 준비 경로에서 반복되지 않았다는 사실과 근본 원인 해결은 구분한다.
- 기존 LoRA39/color156 등의 단위 기록, 당시 architecture 결과와 typecheck OOM·미push/미deploy 기록은 원래 실행 기준으로 보존한다. 반복·부분 중첩된 단위 수를 누적 합산하지 않는다. 최종 통합 전체 타입·번들·CI·배포 결과는 이 UI·보조 모듈 검증과 별도로 확인해야 한다.
<!-- FINAL_VALIDATION_ADDITIONS_END -->

<!-- FINAL_RELEASE_BASELINE_NOTE -->
앞선 추가 검증 블록은 고유 화면 20개의 고정 기록이다. 최신 합계와 마감 상태는 다음 최종 통합 검증 블록을 따른다.

<!-- FINAL_RELEASE_EVIDENCE_START -->
### 최종 통합 검증 상태

문서 작성 시점의 상태다. 최종 결과는 PR의 정확한 HEAD별 검증 근거를 따른다.

기존 20개는 앞선 기록의 서로 다른 tested SHA에서 확인한 고유 화면 사례다. 재실행은 추가하지 않는다. 현재 완료 합계는 **22개**이며, 최종 통합 SHA 하나에서 모두 재실행했다는 뜻은 아니다.

| 항목 | 실제 상태 | 근거 |
| --- | --- | --- |
| 매핑 리그 단위 | 210/210 PASS, failed/pending/failed suite 모두 0; source stable | `/private/tmp/toonstudio-mapped-root-whitespace-v2-20261209T123206988589Z-result.json` |
| 매핑 리그 브라우저 | desktop/touch mobile 2 PASS, 재시도·skip·실패 0, 추가 고유 사례 2개 | `/private/tmp/toonstudio-mapped-humanoid-ui-20261209T121507258677Z-result.json` |
| 매핑 리그 커밋 근거 | PASS | `6bad352ff40ee69cdbae6d048161017aa1d809dc` |
| 전체 타입 | 대기 | 증거 대기 |
| 프로덕션 번들 | 대기 | 증거 대기 |
| 정상 push | 대기 | 증거 대기 |
| 원격 CI | 대기 | 증거 대기 |
| 운영 배포 | 미실행 | 증거 대기 |

매핑 리그 단위 210개·23파일은 `0610f35d5aa4e2a22ed5d956fe4cf0736a042314`에서 실제 실행한 결과다. 이후 세 파일의 공백 수정은 `/private/tmp/toonstudio-mapped-root-whitespace-v2-20261209T123206988589Z-ast-proof.json`의 AST·파싱된 토큰·문자열 동일성과 기존 사례 ID 대조를 근거로 결과를 유지했다. 공백 후속에서 단위·변경 타입·브라우저를 재실행하지 않았다. 원실행 결과: `/private/tmp/toonstudio-mapped-root-integration-20261209T121712323937Z-result.json`.

단위 수는 원실행 결과이며 이전 32개·181개·187개 또는 다른 기능 단위에 누적 합산하지 않는다. 단위 원본: `/private/tmp/toonstudio-mapped-root-integration-20261209T121712323937Z-unit-report.json`.

매핑 리그의 실제 browser tested HEAD: `6bad352ff40ee69cdbae6d048161017aa1d809dc`, spec SHA256: `c66607eb9fb1743d9f97109641f479730c39f7d791ab3366ecc76f2c94d0c7cc`. 실제 파일 입력·관절 설정·PNG skin mask·JSON/재열기 범위이며, 이 결과를 실제 mesh ray-pick·IK handle drag 검증으로 확대하지 않는다.

OpenPose의 현재·측면·직교 PNG는 실제 포저의 카메라·관절로 만든 다운로드 6개를 검사했다. 생성 경로는 브라우저가 보낸 `/api/studio-ai/images` 요청을 HTTP fixture로 가로채 포즈 참조 픽셀·prompt를 확인하고, 직접 만든 파란 256px PNG 응답을 삽입해 단일 Undo/Redo를 검사했다. 유료 provider 요청이나 실제 모델 추론·생성 품질은 검증하지 않았다. 관절별 좌표 일치는 별도 pure/model/scene 단위 근거이며 이 브라우저 검사의 측정 항목이 아니다.

기존 HTTP fixture 경계, 초기 autosaveCheckFailed 관측 미해결, 기본 테마의 제한된 대비·44px 근거는 유지한다. 최종 타입·번들·push·CI·배포는 각 행의 실제 완료 상태로 구분한다.
<!-- FINAL_RELEASE_EVIDENCE_END -->
<!-- FINAL_VALIDATION_END -->

<!-- CURRENT_CLOUD_CHECKPOINT_START -->
## 클라우드 재구성 체크포인트 (2026-12-09, migration)

현재 작업본은 공개된 `b6c4d87c74ce8275f7341ed6654666847e1e4502`에 작성한 후보 원문을 적용해 클라우드에서 재구성했다. Mac의 비공개 작업본은 변경하지 않았으며 그 미공개 커밋을 클라우드 Git 이력의 조상으로 사용하지 않았다. 최종 선택 단위 실행은 **제품·테스트 149파일의 고정 manifest**를 대상으로 했고 실행 전후 원문이 같았다. 이후 문서·workflow 추가로 전체 변경 파일 수는 늘어날 수 있다.

**b6의 과거 전체 gate와 현재 검증을 구분한다.** 정상 hook으로 완료한 Web **35,253/35,253·진단 0**, API 타입 검사 **3개**, build·bundle·정상 push PASS는 **b6에만 귀속**된다. 과거 결과 `/private/tmp/toonstudio-assisted-final-gates-20261209T141331975846Z-result.json`과 snapshot의 SHA는 [검증 원장](assisted-production-validation-evidence.json)의 `currentCheckpoint.historicalPublishedBase`에 보존했다. 이 Mac 증거는 이전에 통합 담당자가 확인했으며 이번 문서 작업에서 다시 읽지 않았다. 현재 클라우드 후속 변경의 전체 타입·빌드·push 성공으로 전용하지 않는다.

### 새로 통합한 구현 범위

다음은 실제 제품·테스트 원문을 통합한 상태다. 새 UI의 브라우저 검증 완료를 뜻하지 않는다.

| 범위 | 현재 구현과 경계 |
| --- | --- |
| 명암 적용 영역 | 기존 라소 래스터와 배경 제외를 명암 출력 알파에 연결했다. 문서·인스턴스 변경 및 A→B→A 이동의 오래된 영역을 거부한다. |
| 노멀 정면 보정·디테일 | 읽은 형태의 RGB 노멀 생성에 로컬 보정 옵션을 연결했다. 두 옵션 기본 off, 원본 마스크 밖 보존, 취소·늦은 결과 보호를 유지한다. 별도의 사설 AI 노멀 모델 구현으로 표현하지 않는다. |
| 원근·손 참조 | 원근 강도 0–200%, 단순/만화 프로필과 실제 포저·skin 처리를 연결했다. 명시 생성 시 주참조와 좌우 손 확대 묶음의 PNG 2장을 전달한다. 실제 유료 추론 품질은 미검증이다. |
| 채색 입력·결과 | 인물 밑색·배경 밑색·투명 선화의 3레이어 관계, 기본 수동 적용, 선택적 자동 적용과 완료한 획만 처리하는 경로를 통합했다. 문서 관계와 단일 commit/Undo를 보존한다. |
| 실제 AI 원고 입력·선화 | 선택 이미지/보이는 원고의 실제 PNG를 선화·그림자 참조 요청에 연결하고 기본/원본 보존 선화를 구분했다. 원본 보존은 실제 요청 지시와 원본에 맞춘 픽셀 처리에 반영되며, 권한·취소·문서 세대 및 수동 결과 적용 경계를 유지한다. |
| 로컬 초기 복구 | bare `/studio/canvas`도 지연된 OPFS·SQLite·journal 저장본을 끝까지 보호하도록 보완했다. work/remix/shared/live 및 불완전 project/document 조합의 제외 조건은 유지한다. |

### 현재 실행 근거

| 항목 | 실제 결과와 한계 | 근거 |
| --- | --- | --- |
| 최종 선택 단위 통합 | **88파일·733/733 PASS**, failed/pending/todo 0, 99.03초, sourceStable=true·149파일. 저장소 전체 단위 실행은 아니다. | `/tmp/toonstudio-final-targeted-unit-result.json`, `/tmp/toonstudio-final-targeted-unit.json` |
| 이전 단위 실패와 수정 | 최초 63파일·496개 중 494 PASS·실제 포저 skin 비례 assertion 2 FAIL. 수정 뒤 관련 22파일·168/168 PASS. 최초 실패를 삭제하거나 환경 실패로 바꾸지 않는다. | `followup-unit.json`, `perspective-followup-unit.json` |
| bare 복구 회귀 | 5파일·74/74 PASS. 수정 전 조건을 복원한 음성 대조에서 OPFS/SQLite/journal의 **실제 저장 payload assertion 3개가 실패**했다. 로딩·URL 오류를 음성 증거로 세지 않는다. | `bare-recovery-green.json`, `bare-recovery-negative.json` |
| 명암·노멀 후속 | 10파일·64/64 PASS. 다른 단위 실행과 중복되므로 별도 누적 합산하지 않는다. | `/tmp/toonstudio-shading-normal-followup-unit.json` |
| 구조·정적 검사 | 전체 architecture PASS는 통합 담당자 관측값이다. 별도 정적 보고서의 소유 파일 lint·파일 크기·소스 배치·eager graph·dynamic imports·diff 6단계는 모두 exit 0으로 확인했다. | `cloud-static-report.json`; 전체 architecture의 별도 보고서 경로는 미전달 |
| harness·변경 타입 | 초기 changed-type inventory에서 **SIGKILL**, harness exit 2. 타입 보고서는 `complete:false`이고 진단이 기록되지 않았다. 이는 분석 완료나 타입 오류 0의 증거가 아니다. | `/tmp/toonstudio-harness-verified-candidate-result.json`, 동명 `.log` |
| 새 UI 실행 | **5개 spec·16사례 작성·목록 확인**, 실제 PASS **0**. 첫 실행은 브라우저 실행 파일 부재로 환경 실패 1, 나머지 15는 시작하지 못했다. 공식 다운로드도 HTTP 403으로 차단됐다. | `/tmp/toonstudio-browser-first.json`, 동명 `.log`; 다운로드 403은 통합 담당자 관측 |
| 최신 main·CI·배포 | `0427b3d812d1ec500595abd78281722996b01f06` main 통합 전 체크포인트다. 새 workflow 공개·필수 CI·병합·배포는 대기이며 PR은 검증 대기 draft 상태다. | 현 실행의 base는 b6와 고정 manifest이며 이후 병합 SHA의 검증으로 재사용하지 않는다. |

원본 보고서의 전체 경로·SHA·크기와 관측 주체는 검증 원장의 `currentCheckpoint`에 기록했다. **733은 위 선택 단위 통합 실행 한 번의 수치**이며 이전 496·168·74·64나 과거 테스트 수를 더한 값이 아니다. 이전 완료 UI 22개는 당시 tested SHA의 역사적 근거로 유지하고, 새 16사례를 완료 수에 더하지 않는다. 새 spec은 `studio-ai-drawing-layer`(8), `studio-auto-color-workflow`(2), `studio-depth-normal-refinement`(2), `studio-perspective-hand-reference`(2), `studio-shading-region`(2)이다.

최신 main은 613파일 변경과 Host·GeneratedClipEditor 겹침을 포함하는 것으로 통합 담당자가 확인했다. 병합 뒤에는 달라진 원문과 정확한 SHA로 검증을 다시 판정해야 한다. 이번 bare 복구의 음성 대조는 해당 지연 복구 조건을 증명하며, 과거 모든 `autosaveCheckFailed` 관측의 원인이 해결됐다고 확정하지 않는다. 전체 타입·실제 데스크톱/모바일 화면·빌드/번들·정상 push·필수 CI·운영 반영은 각 단계의 실제 근거가 생길 때 갱신한다.
<!-- CURRENT_CLOUD_CHECKPOINT_END -->

크레딧 가격·모델 품질·처리 시간·비공개 서버 동작은 공개 UI와 정적 분석으로 확정하지 않는다. 이 문서는 확인된 연결과 남은 차이를 추적하는 기준이다.

<!-- CURRENT_MAIN_INTEGRATION_CHECKPOINT_BEGIN -->
## 최신 main 통합 체크포인트 (2026-12-10 KST, migration)

이 절은 공개 체크포인트 `7e334351309b8800ea401c97e3195298975c82bf`에서 만든 별도 작업본에 main `0427b3d812d1ec500595abd78281722996b01f06` 변경을 합친 뒤의 증거다. 기존 클라우드 작업본(`24eb…`)과 Mac 비공개 작업본은 보존했다. Mac 미공개 커밋을 클라우드 이력의 조상으로 사용하지 않았다. 아래 검사 당시 `HEAD`는 공개된 부모 `7e334351…`이며, **통합 원문은 아직 병합 commit이나 원격 공개 상태가 아니다.** 검사한 index tree와 이후 발행할 commit SHA를 구분한다.

다섯 충돌은 양쪽 동작과 회귀를 보존해 해결했고, 읽기 확인 시 unmerged index는 0개였다. `packages/contracts/package.json`은 양쪽 export를 보존해 **132개**로 통합했으며 export 외 필드는 같았다. 충돌 파일 목록과 확인 범위는 [검증 원장](assisted-production-validation-evidence.json)의 `currentIntegrationCheckpoint.mergeResolution`에 남겼다.

### 통합 뒤 실제 실행과 수정 순서

| 순서·범위 | 실제 결과 | 검사 대상과 원문 근거 |
| --- | --- | --- |
| 병합 원문 선택 단위 | **103파일·926/926 PASS**, failed/pending/todo 0, 165.53초. sourceStable=true, manifest 789경로. 저장소 전체 단위 실행은 아니다. | index tree `77a66583d877da7a8f98b9c826cfbbddca06fa15`; `/tmp/toonstudio-post-merge-unit-result.json`, `-unit.json` |
| 최초 통합 architecture | **실제 실패**, exit 1. eager 정적 도달 원본 18,386,008 B가 허용 18,377,723 B를 **8,285 B 초과**했다. | 같은 tree; `/tmp/toonstudio-post-merge-architecture-result.json`, `.log` |
| eager 경계 수정 | Host의 참조 팔레트 prompt 합성을 **이미 존재하는 AI 이미지 실행기의 사용자 의도 지연 경계**로 옮겼다. 새 지연 import를 추가하거나 기준선을 늘리지 않았다. 이미지·문서·mutation ticket 캡처, 승인·취소·결과 적용 경계는 유지했다. | 두 파일 후보 `/tmp/toonstudio-eager-colorize-intent-candidate.json`; candidate SHA `b79afee187c95f2b145541eb18ecee0e96c701ea6904699ebb4c98354cf146f5` |
| 경계 수정 뒤 좁은 회귀 | **4파일·53/53 PASS**, failed/pending/todo 0, 6.59초. prompt·팔레트·기존 실행기 회귀다. | `/tmp/toonstudio-eager-intent-unit.json`, `-validation.json`; sourceStable=true, baselineUnchanged=true |
| 경계 수정 뒤 전체 architecture | `pnpm run validate:architecture` **exit 0**, 13.96초. 정적 도달 **1,732모듈·17.52 MiB**, 금지 도메인 도달 0, 지연 무효화 0. eager 검사는 정적 import 검사이며 빌드는 실행하지 않는다. | 수정 뒤 index tree `4621deeddb1853f588958bc5a30c997fb01a67f7`; `/tmp/toonstudio-eager-intent-architecture.log` |

926 실행은 2026-12-10 03:14:59–03:17:44 KST(2026-12-09 18:14:59–18:17:44 UTC)이며 JSON 보고서 SHA는 `21cba11f1004b3f3774de065eeb3480ce2be9fbfb6bfe9bc383b9ab6ead3dac2`다. **926은 eager 수정 전, 53은 수정 뒤의 별도 범위**다. 이를 합산해 979개 고유 통과 또는 최종 전체 통과라고 기록하지 않는다. 최초 architecture 실패 원문을 보존하며 환경 문제로 바꾸지 않는다. 모든 보고서의 경로·SHA·크기와 관측 주체는 원장의 `currentIntegrationCheckpoint`에 기록했다.

### 실제 UI와 필수 CI의 남은 증거

기존 `core → verify`의 제작 E2E config는 이번 역사적 10개 spec을 선택하지 않는다. 따라서 새 5개 spec만 확인하는 별도 lane을 넘어 **기존 10개·26사례 + 신규 5개·16사례 = 15개 spec·42사례**를 같은 최종 HEAD의 필수 reusable CI에서 확인하는 후보를 작성 중이다. 데스크톱 1440×900과 터치 375×812에 각각 21사례가 선언되어 있으며, 제목은 모두 기존 `1440px`/`375px` 판별식과 맞는다. 통합 담당자가 정본 `playwright.config.ts`·Chromium으로 실행한 **`--list`는 exit 0, 3.59초, 15파일·42사례**를 확인했다(`/tmp/toonstudio-42-ui-list-result.json`). 해당 기록의 `browserExecution:false`처럼 이는 목록 확인이며 실제 브라우저 실행·성공이 아니다. 후보의 적용·공개·CI 성공을 선반영하지 않는다.

역사적 완료 22사례와 기존 파일 전체 26사례의 차이는 `studio-production-workflow.spec.ts` 때문이다. 과거 22에는 그 파일의 depth→normal 시험 2사례만 포함됐고, 전체 파일은 세 시험×두 viewport로 6사례다. 기존 자동채색 v1 결과 ZIP, 이미지·조명 출력, OpenPose, 표지·기획, AI 조명 취소, mapped humanoid, loupe·스포이드·클린펜의 최종 HEAD 회귀를 유지한다. 새 채색 v2 시험으로 기존 배경 없는 v1 출력 검증을 대신하지 않는다. PNG 수나 GLB·FBX 형식 수로 시험 수를 늘리지 않는다.

현재 통합본의 **실제 완료 UI는 0사례**다. 기존 Chromium 부재·공식 다운로드 HTTP 403, 초기 전체 타입 inventory의 SIGKILL·`complete:false` 기록은 앞 체크포인트에 보존한다. 전체 Web/API 타입·정본 pre-push·빌드/번들·필수 CI·원격 통합본·PR 병합·운영 배포는 실제 성공 근거를 확인할 때 갱신한다. b6의 Web 35,253/API 3/build/bundle/push PASS, 과거 UI 22, main 통합 전 733은 각 당시 원문에만 귀속한다. 후속 문서·CI 편집이나 발행될 commit을 이번 architecture 또는 선택 단위 검사로 자동 인증하지 않는다.
### 필수 UI 연결의 적용과 계약 검사

후속 편집에서 `typecheck → assisted-ui → core → verify`를 연결했다. 새 reusable workflow는 같은 caller `github.sha`의 브라우저만 담당하고 기존 전체 Web/API 타입 명령·예산과 기존 8개 필수 lane, a11y 35분을 보존했다. 15파일42사례·화면별21사례·단일 Chromium·재시도0·실패/생략/중복/누락0·소스 불변을 요구한다.

실제 작업본에서 **Node 5파일69/69 PASS와 Vitest 1파일56/56 PASS**를 확인했고 관련8파일은 실행 중 같았다(`/tmp/toonstudio-required-ci-validation.json`). 첫 시도는 sparse 작업본에 Linux PNG2개가 없고 Vitest 전용 파일을 Node로 호출해 68통과/2실패였다. 공개 HEAD/index와 같은 PNG blob을 복원하고 정본 runner로 실행해 해결했으며 제품이나 기대값은 바꾸지 않았다. 이 계약 검사125개는 실제 화면42개나 전체 타입 성공 수가 아니다. 위의 후보 준비 설명은 이전 관측이며, 현재 연결은 로컬 적용·계약 확인까지 끝나고 원격 CI 실행은 대기한다.

<!-- CURRENT_MAIN_INTEGRATION_CHECKPOINT_END -->

<!-- CURRENT_PUBLISHED_CHECKPOINT_BEGIN -->
## 공개 체크포인트와 병합 관측 (2026-12-10 KST, migration)

앞의 미공개 작업본 기록 이후 정상 로컬 commit 두 개와 원격 공개 두 개를 확인했다. 로컬 commit hook은 통과했고 전후 tree가 같았다. 통합 담당자는 원격 시작점 `7e334351309b8800ea401c97e3195298975c82bf`에 대한 strict lease와 `force:false`를 사용한 뒤 공개 SHA·tree를 readback으로 확인했다. 문서 작성자는 로컬 JSON·로그를 읽었으며 원격 공개·PR 상태의 관측 주체는 통합 담당자다.

| 범위 | 정상 로컬 commit | 공개 commit | 원문 tree |
| --- | --- | --- | --- |
| main `0427b3d8…`와 제작 보조 기능·필수 UI 연결 통합 | `1bc3c4b74a430d87dee99db5b457a002078a1065` | `9dacf9fa76e6f5b3ededcdcba5f1fa77526b12d4` | `9dbe57ed147042008551949f1bb42d1707a02bb7` |
| 최신 main `969463ca…` 추가 통합 | `6f182edf73f52ab4a76f6ac763861f32b6c19c8d` | `195b7476410f3bac23460fd0ce2f8bf4f3aff45d` | `062fae53176517a7a509c38527c4c42a41475276` |

정상 로컬 commit 결과는 각각 exit 0·22.13초와 exit 0·3.49초이며 모두 sourceStable=true다. 근거는 `/tmp/toonstudio-integration-normal-commit-result.json`과 `/tmp/toonstudio-latest-main-normal-commit-result.json` 및 각 `.log`다. 이는 **로컬 commit hook의 성공**이며 아래 전체 pre-push 성공을 뜻하지 않는다. 원격 공개 준비 payload도 보존했지만 payload 파일 자체를 원격 쓰기 성공 증거로 간주하지 않는다.

### 최신 원문의 정본 pre-push 결과

main `969463ca76d8bc84e711eff9c8774f8c746283b9`의 JSDoc 파싱·worker GC 개선까지 통합한 뒤 같은 정본 `pnpm run harness:verify --pre-push`를 실행했다. **71.14초 뒤 exit 2**, sourceStable=true·추적 변경 없음이다. 하네스·네이밍·변경 lint·시크릿 검사·전체 architecture·workspace links를 지난 뒤, 전체 TypeScript 프로그램 inventory/preflight에서 **SIGKILL**로 중단됐다. 전체 타입 보고서는 `complete:false`이며 **diagnostics 필드가 없다**. 이를 타입 오류 0 또는 분석 완료로 표현하지 않는다. 뒤에 연결된 API 타입 검사도 이 실행에서는 도달하지 못했다.

실행 구간은 2026-12-10 03:41:15–03:42:26 KST(2026-12-09 18:41:15–18:42:26 UTC)다. 정본 로그의 당시 메모리는 가용 5.9 GiB/전체 9.7 GiB였고 worker heap은 8192→4800 MB, shard 상한은 4.0 MiB로 자동 조정됐다. 검사 범위나 예산을 수동으로 완화하지 않았다. 이 실행의 eager 정적 그래프는 1,732모듈·17.52 MiB·금지 도메인 도달 0으로 통과했다. 결과 `/tmp/toonstudio-latest-main-prepush-result.json`의 SHA는 `1bc13bdd0dbc74ac3975ddb2ba18acadcf8fcd1c334121c843230c804386253b`이며 동명 `.log`를 보존한다.

### PR 병합과 검증·배포의 구분

[PR #3418](https://github.com/blue45f/toonstudio/pull/3418)은 **2026-12-10 03:46:05 KST(2026-12-09 18:46:05 UTC)**에 이미 병합됐고 main은 `3eadefa294bb3d6cd5c84cc33638ca8fa8402bf0`로 관측됐다. 통합 담당자는 merge 호출을 수행하지 않았다. 외부 동작 또는 앞서 설정된 자동 병합으로 관측했으며 구체적인 실행 주체는 이 기록에서 확정하지 않는다. draft로 돌리려던 요청은 이미 merged 상태에서 일반 오류를 반환했다.

이 병합 전에 새 실제 UI가 실행되거나 필수 CI 성공이 확인된 것은 아니다. 이후 main CI와 assisted workflow 두 run은 시작 단계에서 실패했으며 다른 workflow는 대기로 관측됐다. 같은 최종 HEAD의 `typecheck → assisted-ui → core → verify` 실제 성공을 확인해야 한다. **42사례는 15개 spec의 목록 확인까지이며 실제 완료 UI는 0사례**다. 로컬 pre-push 미완료와 원격 공개·PR 병합 사실을 각각 유지한다. **운영 배포는 수행하지 않았다.** main 병합을 운영 반영이나 전체 검증 완료로 기록하지 않는다.

### CI 시작 실패와 확인한 설정 오류

main `3eadefa2…`의 [CI run 48377836304](https://github.com/blue45f/toonstudio/actions/runs/48377836304)와 [assisted workflow run 48377833213](https://github.com/blue45f/toonstudio/actions/runs/48377833213)은 모두 **completed·failure**로 끝났다. 통합 담당자가 확인한 원본 run 데이터에서는 created/updated 시각이 같고 job/check 실행 기록이 없었다. 이를 브라우저나 제품 assertion 실패로 세지 않으며 실제 UI 완료는 여전히 0이다. raw run 데이터는 담당자 세션 store에 있고 이 문서 작성자에게 별도 로컬 보고서 경로는 제공되지 않았다.

별도로 `.github/workflows/studio-assisted-production.yml`의 `jobs.verify.env.ASSISTED_EVIDENCE_DIR`가 `${{ runner.temp }}`를 사용하는 **설정 오류를 확인했다.** [GitHub 공식 context availability 표](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability)는 job-level env에서 runner context를 허용하지 않으며 step-level env에서는 허용한다. 이 규칙은 공식 페이지를 직접 읽어 확인했다. 다만 connector의 check-suites URL 미지원과 공개 run 페이지 접근 불가로 **run annotations는 읽지 못했으며**, 서비스가 반환한 정확한 오류 문구나 유일한 실패 원인을 annotations로 확인했다고 표현하지 않는다.

통합 담당자는 실행 단계에서 `GITHUB_ENV`로 증거 경로를 설정하고 필요한 runner context를 step env에 두도록 수정 중이다. 기존 필수 gate와 42사례 검증을 유지하는 수정이며, 수정본 적용·공개·재실행 성공을 이 기록에 선반영하지 않는다. 다른 workflow의 queued 상태를 이 두 run의 현재 상태로 덮어쓰지 않는다.

### 확인된 잔여 구현

명암 결과의 **셀 톤 처리**와 **전체 방향 명암 프리셋**은 독립 후보를 구현 중이다. 이번 공개 체크포인트에 적용·UI 검증을 마친 기능으로 세지 않는다. 그 밖의 공개 서비스 모든 매개변수·모델 품질과 일대일 동등하다고 확대하지 않는다. 후보 적용·실제 픽셀 처리·단일 commit/Undo·데스크톱/모바일 결과는 후속 원문과 실행 근거가 생길 때 갱신한다.

새 원장 항목은 `currentPublishedCheckpoint`이며 `latestCheckpoint`가 이를 가리킨다. 기존 `currentCheckpoint`, `currentIntegrationCheckpoint`, 정상 b6 전체 gate·과거 UI 22·선택 단위 733/926/53·CI 계약·42 목록 기록은 원래 내용과 적용 범위를 보존했다. 서로 다른 실행을 합산하거나 최신 공개 commit·main에 재귀속하지 않는다.
<!-- CURRENT_PUBLISHED_CHECKPOINT_END -->

<!-- CURRENT_CEL_LIGHTING_CHECKPOINT_BEGIN -->
## 셀 명암 후속 체크포인트 (2026-12-09 UTC, migration)

이 절은 위 공개 체크포인트 뒤의 **구현·선택 검증 결과**다. 전체 기능 내재화 완료, 현재 전체 타입 성공, 실제 UI 성공, 운영 배포를 뜻하지 않는다. 이전 42사례 목록·733/926/53 단위 결과와 b6·22 UI 이력은 당시 원문에 남기며 합산하지 않는다.

### 구현한 사용자 동작

- 기존 연속 조명을 기본으로 보존한다. 기존 문서에 `cel` 설정을 자동으로 추가하지 않으며, 셀 모드 꺼짐과 혼합 0은 기존 워커 출력을 그대로 사용한다.
- 셀 모드를 켜면 그림자·중립·빛 분류와 두 색, 경계 부드러움, 명암 곡선, 광량 보정, 혼합을 조절한다. 작은 점 정리는 원래 분류의 8이웃을 한 번 읽어 적용하므로 지운 픽셀이 다음 픽셀의 이웃을 연쇄 변경하지 않는다.
- 여덟 방향 셀 프리셋은 하나의 광원·주변광·톤을 한 번에 바꾸고 설정 실행 취소 한 번으로 되돌린다. 기존 방향 버튼의 동작은 보존한다.
- 기존 lazy 패널·미리보기·취소·정본 적용·작품 JSON·자동 저장·CRDT 설정 경로를 사용한다. 원본·워커 버퍼·알파를 보존하며 두 pass는 16,384픽셀마다 양보와 취소를 확인한다. 기존 4MP·최대 변 16,384 입력 한도는 유지한다.
- 새 실제 화면 회귀는 다운로드 PNG, 프리셋 및 원고 Undo/Redo, 실제 JSON 재가져오기, 두 화면의 접근성·넘침·오류를 검사하도록 연결했다. **목록 확인이 완료됐으며 실제 브라우저 실행은 아직 없다.**

### 실제 실행한 검사와 범위

| 검사 | 결과 | 구분 |
| --- | --- | --- |
| 셀·노멀·기존 조명 단위 | 13파일·120/120 PASS, 15.42초, sourceStable | 새 UI·픽셀 계산·worker·계약·history; 전체 타입과 별개 |
| CI 및 필수 gate 계약 | 70/70 PASS, 4.59초 | 44개 결과 판정·누락·중복·실패 거부 및 기존 gate 유지 |
| 단위 실행 목록 계약 | 34/34 PASS, 6.05초 | 13개 shading 파일이 필수 foundation에 정확히 한 번 포함 |
| lint·Secretlint·하네스 무결성 | PASS | 당시 변경 16개 코드·17개 텍스트; 정상 commit hook도 별도 통과 |
| Playwright 목록 | 16파일·44사례, 화면별22, 3.63초 | **실제 실행 0**; 셀 명암 1파일·2사례 추가 |
| main 통합 뒤 저장·복원·기술 안내 | 6파일·119/119 PASS, 15.22초 | 위 120개와 24사례가 겹치므로 합산하지 않음 |
| main 통합 뒤 CI 연결 | 8/8 PASS, 1.56초 | 위 70개와 겹치는 후속 검사 |
| 전체 아키텍처 | main 전17.48초·통합 뒤18.05초 PASS | eager1,732모듈, 기존 baseline 불변 |

첫 단위 실행은 **119/120 PASS·실패1·unhandled1**이었다. 넓은 이미지의 취소 시험이 fake timer의 다음 callback 진행 뒤 취소해서 손상된 두 번째 묶음을 먼저 읽었다. 처리 시작 직후 abort timer를 예약하고 pending의 양쪽 결과를 즉시 수집하도록 시험을 수정했다. `AbortError`, 뒤쪽 손상 픽셀을 읽기 전에 중단, 원본 버퍼 불변 조건은 유지했다. 이후 해당 11개와 전체 관련 120개가 통과했다. 최초 실패를 삭제하거나 제품 검증 기준을 완화하지 않았다.

### CI 수정 및 통합 provenance

`runner.temp`를 step env에서 읽고 `GITHUB_ENV`로 후속 단계에 증거 경로를 전달하도록 수정했다. 최종 `always` 단계에도 독립 step env를 둔다. 변경범위 하네스8.31초와 정상 commit4.4초를 통과했으며 원래 잘못된 job env를 거부하는 회귀를 추가했다. **GitHub에서 새 workflow가 시작·완료됐다는 증거는 아직 없다.** 필수 `typecheck → assisted-ui → core → verify`와 기존 실패 판정·예산을 유지한다.

| 정상 로컬 commit | 원격 준비 commit 객체 | 일치 확인한 tree |
| --- | --- | --- |
| `2b13ef3c77a62c1c8cf6df7c08add3255106e62d` | `02adba304aee3f120320f5b775b6638faee20bcd` | `a782c44d1540c3edc33c4df54dcd2fa18a8268cd` |
| `9364cd1e4a23acb79b21b41b73a490d675bebda7` | `1ec018552244521cc827ca37f6860303b0f79137` | `9bf46135b71365a29021f07ee736e9a92c79bf3f` |
| `53ce191957fe0eaa91f0282b5c4ff1e2d544d39c` | `6cd1a20c26a21a75cb6cd506090381bad5de61e0` | `a13b9a30bff017229f2aa045caa57c165d1ed881` |

마지막 정상 로컬 commit은 main `e658045f26601a816a331ae068fcf99e9233cc33`을 충돌 없이 통합한 결과다. 필수 단위 대상1,154개와 E2E **스펙 파일134개**를 실제 집계로 기술 안내에 반영했다. 스펙 파일 수를 실행 사례 수로 사용하지 않는다. feature와 merge commit hook은 각각6.01초·5.15초 PASS, sourceStable이다. 한 차례 공간 부족으로 `git add`가 실패한 뒤, 이전에 만든 깨끗한 작업본의 ignored 의존성만 정리해 복구했으며 추적 소스·커밋·검증 로그는 보존했다.

원격 객체는 정확한 tree와 parent를 GET으로 확인했다. **이 문서 작성 시점에는 새 branch ref와 PR이 아직 없으므로 객체 생성을 branch 공개로 세지 않는다.** 후속 `feat/studio-cel-tone-lighting` PR을 초안으로 만들고 실제 ref readback과 같은 CI SHA의 전체 타입·44사례 완료를 확인해야 한다. 운영 배포는 수행하지 않았다.

실행 원문과 SHA256은 JSON 원장의 `currentCelLightingCheckpoint`에 기록했다. 핵심 원문은 `/tmp/toonstudio-cel-lighting-unit-final-result.json`, `/tmp/toonstudio-cel-lighting-unit-final.json`, `/tmp/toonstudio-cel-ci-manifest-final-result.json`, `/tmp/toonstudio-cel-main-integration-unit-result.json`, `/tmp/toonstudio-cel-main-architecture-result.json`이다. 전체 타입 inventory의 이전 SIGKILL 및 공식 Chromium 다운로드403 환경 제약도 그대로 남긴다. 비공개 모델과 모든 매개변수·출력 품질의 일대일 동등성을 주장하지 않는다.
### 게시 전 병행 main 수정 추가 통합

이 기록을 준비하던 중 main이 `bcb151ffe778eeb3aaa8ff4a31957dea566fb4c4`로 전진해 공개 변경 6파일을 추가 병합했다. 병행 수정의 `RUNNER_TEMP` 기반 초기 단계와 실제 셸 회귀를 보존하면서 이 브랜치의 step env·44사례·13개 필수 단위 파일도 유지했다. AI 장면의 `sourceScript` 출처 타입, 명암 영역 시험의 Testing Library 지원 옵션, 실제 배포 안내 계약도 원문대로 보존했다.

후속 검사는 **기획·명암 영역·배치 5파일62/62 PASS(11.29초)**, **CI·배포 계약20/20 PASS(2.05초)**, **eager PASS(2.59초)**이고 sourceStable이다. 이 결과는 위 실행들과 합산하지 않는다. 관련 원문은 `/tmp/toonstudio-cel-followup-main-unit-result.json`과 `/tmp/toonstudio-cel-followup-main-contract-result.json`이다. 해당 main의 CI run `48384829312`는 대기로 관측했으며 새 작업 브랜치의 전체 타입·실제44 UI 완료 증거로 사용하지 않는다.

<!-- CURRENT_CEL_LIGHTING_CHECKPOINT_END -->

## 공개 확인 페이지

- [홈페이지](https://glimnavi.com/)
- [작품 기획](https://glimnavi.com/function-start.html), [컷 구성](https://glimnavi.com/function-step1.html), [3D 콘티](https://glimnavi.com/function-step2.html)
- [선화](https://glimnavi.com/function-step3.html), [색 힌트](https://glimnavi.com/function-step4.html), [참조 자동 채색](https://glimnavi.com/function-step4-autocolor.html)
- [그림자](https://glimnavi.com/function-step5-shadow-stage.html), [입체·조명](https://glimnavi.com/function-step5-complete.html), [톤 조정](https://glimnavi.com/function-step5-tone.html)
- [그림체 관리](https://glimnavi.com/picture-management.html), [작업실](https://glimnavi.com/my-studio.html), [보안](https://glimnavi.com/security.html)

공개 페이지 조회와 가이드 조사는 HTTP 200 응답을 기준으로 했다. 일부 페이지는 일반 웹 열기에서 실패했으나 Firecrawl의 캐시를 사용하지 않는 조회에서 200 응답을 확인했다.
