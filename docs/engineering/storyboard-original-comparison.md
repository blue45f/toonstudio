# 복구 원본과 현재 기능 대조

- 상태: `current` — 2026-12-09 읽기 감사. 후속 제품 보정·검증 진행 중.
- 최신 진행: [콘티 제작 기능 복구와 검증](./storyboard-production-workflow.md)

- 복구 원본 HEAD: `020b76099faaedb31f8acaca4853017f57afc1cf`
- 현재 읽기 기준 HEAD: `bf145f0de209715a41346cd36deefa08687793cc`
- 80개 원본의 SHA-256을 비교 manifest와 다시 대조했다. 28개 경로 부재 / 52개 내용 변경을 기능 누락으로 일괄 해석하지 않았다.
- 이 감사는 읽기 전용이다. 새로운 단위·타입·브라우저 실행 결과가 아니며 과거 원본의 PASS 수치를 현재 코드로 전이하지 않는다.

## 확정한 복구 대상

| ID | 구분 | 실제 차이 | 최소 보정 |
| --- | --- | --- | --- |
| R1 | data-association-regression | 번호 없는 컷의 순번 ID를 내용 정체성으로 사용하여 앞 삽입/삭제 뒤 원본 이미지·참조를 다른 컷에 붙일 수 있음. 원문 수정 시 기존 수동 대사/구도 보존도 해제됨. | 유일 명시 번호 또는 유일한 원문/안정 내용으로 매칭. 모호함은 자동 연결 금지, unmatched ID 충돌 회피, parser 기반과 사용자 수정 구별. 백업·복원함 계약 유지. |
| R2 | visible-handoff-regression | 2D 새 페이지 인계에서 컷 테두리 frame과 SFX text가 사라져 제작 메모에만 남음. | 기존 document authority append 경로 안에 편집 가능한 frame/text 요소만 추가. 원본/대사/Undo/중복 방지/권한 유지. |
| R3 | asset-identity-regression | 실제 다른 작품 소재 병합의 NFKC·공백 축약·case 정규화가 빠져 동일 소재를 중복 추가함. | category+정규화 이름으로 매칭, 기존 ID/이미지/수동 메모 보호, 새 소재 UUID 유지. |
| R4 | legacy-export-entry-regression | 바이블 패널 PNG 버튼이 전체컷 실제 생성 이미지 출력 대신 첫 4컷의 도형 구도를 그리는 구형 renderer로 되돌아감. 별도 전체 이미지 출력기는 현재 정상 존재. | 검증된 현재 downloadStoryImages 또는 exportStoryImages 경로를 재사용하며 전체컷·취소·오류 상태 표시. 구도 전용 old helper는 실제 생성 이미지 출력으로 오인되지 않게 보호. |
| R5 | script-input-and-copy-regression | 장르·대상 독자·단편/연재 범위 입력이 빠지고 분량 표시는 5/6컷인데 실제 요청은 8/16컷. | 기존 helper fields 입력 재연결, 실제 4/8/16 요청과 UI 일치, 진행 상태 명시. |
| R6 | camera-geometry-inconsistency | 인라인 derive는 이전 컷 없이 cross 음수만으로 경고하며 방위각 부호를 섞어 같은 반구도 좌/우가 달라짐. 현재 연속컷 audit 기하는 이미 별도로 정상 경로. | 공통 배우 축 부호 거리와 반구 비교 재사용. 첫 컷/축 위/겹친 배우 무경고, 같은 반구/반대 반구 회귀. |
| R7 | result-description-regression | 실제 AI 대본 후보 버튼이 즉시 비주얼 생성으로 표시되고 제작지시서 JSON이 분리 레이어 결과처럼 불림. | AI 대본 초안→검토/적용→컷 생성 단계와 제작지시서 JSON을 정확하게 표시. 실제 PSD 생성 경로는 기존 출력기 사용. |

R1–R7은 현재 계약을 유지하는 후속 복구 범위다. 이 읽기 감사 시점에는 보정 소스를 통합하거나 실행하지 않았다. 구현·검증 상태는 콘티 제작 기능 검증 문서에서 별도로 갱신한다.

## 이미 대체된 핵심 경로

| 기존 기능 | 현재 대응 | 판단 |
| --- | --- | --- |
| 원고 load/save·손상 원본·실패 재시도 | plotr-device-store, use-story-document, story-document-validation, StoryDocumentSaveStatus | 순차 저장, authoritative read, dirty 외부 이벤트 차단, 손상 원본 보존 유지 |
| 원고 교체 전 durable undo | story-document-history, use-story-document-replacement, StoryDocumentSaveStatus | 저장→다시 읽기→내용/guard 검사→commit 유지. 최신 30일 이미지 CAS 복원함은 추가 기능 |
| 실제 프로젝트 소재 가져오기 | StoryProjectAssetImport, story-project-assets | 실제 active 프로젝트 읽기·원본 보호·빈 정보 채우기·UUID 존재. R3 정규화만 보정 |
| 이미지 업로드 | StoryAssetImageInput, StoryAssetImageImport, story-image-raster | PNG/JPEG/WebP 서명·크기·실디코딩·취소·지문 검사. 다중 24장 지원 추가 |
| 소재 먼저/최대 3개 동시/빈 컷 24개/실패 재시도 | use-story-image-generation, story-image-provider, story-image-generation | 구형 story-image-batch에 대응. durable image manager/queue는 별도 확장 |
| 생성/수정/여러 컷 참조/화풍 | PlotrCutStripAndAssetsPane, story-image-generation, StoryStyleReferencePanel | 실제 provider 입력과 참조·원본 보존. style recipe/LoRA는 추가 기능 |
| 이미지·효과·식자 preview | StoryCutImagePreview, story-image-export-renderer | 파일 출력과 같은 Canvas 합성기. 구형 DOM layers 부재는 기능 누락 아님 |
| PNG/JPG/개별·정사각·2×2 ZIP/PDF/래스터 PSD | StoryImageExportControls, story-image-export, story-export-raster | 8형식 전체컷 경로 유지. 원본 SHA ZIP·4K 예산·unsigned 출처는 추가. R4는 별도 옛 버튼만 해당 |
| 2D 새 페이지 인계 | StoryNativeEditorHandoffControl, StoryNativeEditorHandoff, story-native-editor-handoff, story-native-editor-pages, StudioEditorRoute | 실제 document authority append/Undo, 원본·대사·제작 메모, 계정/프로젝트/문서 검사. R2 요소만 누락 |
| 모션 인계·새로고침 복구 | use-story-motion-handoff, story-motion-and-layered-export, story-motion-preview-raster, MotionDeviceEpisodeLoader, motion-webtoon-device-storage | 새 UUID, 저장 성공 뒤 URL, SQLite metadata+CAS 원본, 기존 모션 편집본 보존 |
| 기하학적 180° 연속컷 점검 | story-camera-axis, auditReverseShotAxis | 실제 배우 축 비교/반사 존재. 인라인 derive의 R6만 불일치 |
| 대본 AI 초안/재작성/분석 | story-script-assistance, use-story-script-assistance, StoryScriptCandidatePanel | 실제 요청·후보 검토·번호/지문 검사 유지. R5 입력, R7 결과 설명만 보정 |

## 구형 계약을 되살리지 않는 경계

- 구형 `story-document-index`는 session-only/미등록 프로젝트도 탐색했다. 현재는 실제 active 프로젝트 목록이 가져오기 권한의 기준이다. 정상 작품 가져오기 기능은 존재하므로 orphan index를 통째로 되살리지 않는다. 다만 미등록 문서 발견 기능까지 동등하다고 주장하지 않는다.
- old scriptSource 객체를 현재 문자열 schema에 덮어쓰거나 옛 auth/storage/handoff 계약을 재도입하지 않는다. 재분해 보정은 현 정본의 타입과 저장·30일 복원함 경계를 유지한다.
- `storyboard-image-workflow-browser.mjs`의 과거 단일 라우트 하네스는 현재 story-workbench/image-generation/image-export/motion 및 별도 UI 하네스로 분화되었다. 각 최신 report의 실제 scope를 사용한다.
- 외부 공급자 실생성 품질, GPU 런타임, native AAC encoder 가용성, production required gates는 별도의 운영 검증 경계이며 이 80파일 복구로 해결되었다고 하지 않는다.

## 전체 경로 대응

각 행의 현재 소스 SHA-256과 원본 SHA-256은 [파일별 대응·해시](./storyboard-original-comparison.json)에 저장했다.

| 원본 경로 | 현재 대응 경로 | 분류 / 관련 발견 |
| --- | --- | --- |
| `creator/motion-webtoon/MotionWebtoonDeviceHandoff.test.tsx` | creator/motion-webtoon/motion-episode-storage.test.tsx<br>scripts/motion-dialogue-browser.mjs | test-counterpart-read-only  |
| `creator/motion-webtoon/MotionWebtoonDeviceHandoff.tsx` | creator/motion-webtoon/MotionDeviceEpisodeLoader.tsx<br>creator/motion-webtoon/MotionWebtoonPage.tsx | renamed-or-consolidated  |
| `creator/motion-webtoon/MotionWebtoonPage.tsx` | creator/motion-webtoon/MotionWebtoonPage.tsx | same-path-current-contract  |
| `creator/motion-webtoon/motion-webtoon-device-storage.test.ts` | creator/motion-webtoon/motion-episode-storage.test.tsx | test-counterpart-read-only  |
| `creator/motion-webtoon/motion-webtoon-device-storage.ts` | creator/motion-webtoon/motion-webtoon-device-storage.ts | same-path-current-contract  |
| `creator/motion-webtoon/use-motion-episode-autosave.ts` | creator/motion-webtoon/use-motion-episode-autosave.ts | same-path-current-contract  |
| `creator/planning/plotr/PlotrCharacterConsistencySheet.tsx` | creator/planning/plotr/PlotrCharacterConsistencySheet.tsx | confirmed-regression-proposal-authorized R4 |
| `creator/planning/plotr/PlotrConsistencyAssetStrip.tsx` | creator/planning/plotr/PlotrConsistencyAssetStrip.tsx | same-path-current-contract  |
| `creator/planning/plotr/PlotrCutStripAndAssetsPane.tsx` | creator/planning/plotr/PlotrCutStripAndAssetsPane.tsx | same-path-current-contract  |
| `creator/planning/plotr/PlotrIdeaToWebtoonBar.tsx` | creator/planning/plotr/PlotrIdeaToWebtoonBar.tsx | confirmed-regression-proposal-authorized R7 |
| `creator/planning/plotr/PlotrScriptHelperDrawer.tsx` | creator/planning/plotr/PlotrScriptHelperDrawer.tsx | confirmed-regression-proposal-authorized R5 |
| `creator/planning/plotr/PlotrStoryAtelierWorkbench.test.tsx` | creator/planning/plotr/PlotrStoryAtelierWorkbench.test.tsx | test-counterpart-read-only  |
| `creator/planning/plotr/PlotrStoryAtelierWorkbench.tsx` | creator/planning/plotr/PlotrStoryAtelierWorkbench.tsx | same-path-current-contract  |
| `creator/planning/plotr/PlotrTensionAndStylePanel.tsx` | creator/planning/plotr/PlotrTensionAndStylePanel.tsx | same-path-current-contract  |
| `creator/planning/plotr/PlotrVisualCutPreviewCard.tsx` | creator/planning/plotr/PlotrVisualCutPreviewCard.tsx | same-path-current-contract  |
| `creator/planning/plotr/StoryAssetImageInput.tsx` | creator/planning/plotr/StoryAssetImageInput.tsx | same-path-current-contract  |
| `creator/planning/plotr/StoryAssetImportPanel.tsx` | creator/planning/plotr/StoryProjectAssetImport.tsx<br>creator/planning/plotr/story-project-assets.ts | renamed-or-consolidated  |
| `creator/planning/plotr/StoryCutPreviewLayers.tsx` | creator/planning/plotr/StoryCutImagePreview.tsx<br>creator/planning/plotr/story-image-export-renderer.ts | renamed-or-consolidated  |
| `creator/planning/plotr/StoryDocumentRecoveryControl.tsx` | creator/planning/plotr/StoryDocumentSaveStatus.tsx<br>creator/planning/plotr/use-story-document-replacement.ts | renamed-or-consolidated  |
| `creator/planning/plotr/StoryDocumentSaveStatus.tsx` | creator/planning/plotr/StoryDocumentSaveStatus.tsx | same-path-current-contract  |
| `creator/planning/plotr/StoryEditorHandoffControl.tsx` | creator/planning/plotr/StoryNativeEditorHandoffControl.tsx | renamed-or-consolidated  |
| `creator/planning/plotr/StoryEditorHandoffReceiver.tsx` | creator/planning/plotr/StoryNativeEditorHandoff.tsx | renamed-or-consolidated  |
| `creator/planning/plotr/StoryImageExportControls.test.tsx` | creator/planning/plotr/StoryImageExportControls.test.tsx | test-counterpart-read-only  |
| `creator/planning/plotr/StoryImageExportControls.tsx` | creator/planning/plotr/StoryImageExportControls.tsx | same-path-current-contract  |
| `creator/planning/plotr/StoryImageGenerationStatus.tsx` | creator/planning/plotr/StoryImageGenerationStatus.tsx | same-path-current-contract  |
| `creator/planning/plotr/StoryScriptCandidatePanel.tsx` | creator/planning/plotr/StoryScriptCandidatePanel.tsx | same-path-current-contract  |
| `creator/planning/plotr/StoryStyleReferencePanel.tsx` | creator/planning/plotr/StoryStyleReferencePanel.tsx | same-path-current-contract  |
| `creator/planning/plotr/StoryThreeDBlockingStrip.tsx` | creator/planning/plotr/StoryThreeDBlockingStrip.tsx | same-path-current-contract  |
| `creator/planning/plotr/StoryVisualControlCards.tsx` | creator/planning/plotr/StoryVisualControlCards.tsx | same-path-current-contract  |
| `creator/planning/plotr/StoryVisualFormatCards.tsx` | creator/planning/plotr/StoryVisualFormatCards.tsx | confirmed-regression-proposal-authorized R7 |
| `creator/planning/plotr/plotr-consistency-and-batch.ts` | creator/planning/plotr/plotr-consistency-and-batch.ts | confirmed-regression-proposal-authorized R3 |
| `creator/planning/plotr/plotr-device-store.ts` | creator/planning/plotr/plotr-device-store.ts | same-path-current-contract  |
| `creator/planning/plotr/plotr-genre-templates.ts` | creator/planning/plotr/plotr-genre-templates.ts | same-path-current-contract  |
| `creator/planning/plotr/plotr-script-cut-engine.ts` | creator/planning/plotr/plotr-script-cut-engine.ts | confirmed-regression-proposal-authorized R1 |
| `creator/planning/plotr/plotr-story-atelier.css` | creator/planning/plotr/plotr-story-atelier.css | same-path-current-contract  |
| `creator/planning/plotr/plotr-types.ts` | creator/planning/plotr/plotr-types.ts | same-path-current-contract  |
| `creator/planning/plotr/plotr-visual-canvas-export.ts` | creator/planning/plotr/plotr-visual-canvas-export.ts | confirmed-regression-proposal-authorized R4 |
| `creator/planning/plotr/plotr-visual-consistency.test.tsx` | creator/planning/plotr/plotr-visual-consistency.test.tsx | test-counterpart-read-only  |
| `creator/planning/plotr/story-asset-image-input.ts` | creator/planning/plotr/story-image-raster.ts | renamed-or-consolidated  |
| `creator/planning/plotr/story-asset-import-sources.ts` | creator/planning/plotr/StoryProjectAssetImport.tsx<br>creator/studio-project-library-reader.ts | discovery-policy-narrowed  |
| `creator/planning/plotr/story-asset-import.test.tsx` | creator/planning/plotr/StoryProjectAssetImport.test.tsx | test-counterpart-read-only  |
| `creator/planning/plotr/story-atelier-cleanroom-extensions.test.tsx` | creator/planning/plotr/story-atelier-cleanroom-extensions.test.tsx | test-counterpart-read-only  |
| `creator/planning/plotr/story-atelier-presets-and-blocking.ts` | creator/planning/plotr/story-atelier-presets-and-blocking.ts | confirmed-regression-proposal-authorized R6 |
| `creator/planning/plotr/story-camera-axis.test.ts` | creator/planning/plotr/story-script-production.test.ts | test-counterpart-read-only  |
| `creator/planning/plotr/story-camera-axis.ts` | creator/planning/plotr/story-camera-axis.ts | confirmed-regression-proposal-authorized R6 |
| `creator/planning/plotr/story-cut-preview.test.tsx` | creator/planning/plotr/story-image-rendering.test.ts<br>scripts/story-image-export-browser.mjs | test-counterpart-read-only  |
| `creator/planning/plotr/story-cut-reconciliation.ts` | creator/planning/plotr/story-cut-reconciliation.ts | confirmed-regression-proposal-authorized R1 |
| `creator/planning/plotr/story-document-history.test.tsx` | creator/planning/plotr/story-document-storage.test.ts | test-counterpart-read-only  |
| `creator/planning/plotr/story-document-history.ts` | creator/planning/plotr/story-document-history.ts | same-path-current-contract  |
| `creator/planning/plotr/story-document-index.ts` | creator/planning/plotr/StoryProjectAssetImport.tsx<br>creator/studio-project-library-reader.ts | discovery-policy-narrowed  |
| `creator/planning/plotr/story-document-storage.test.ts` | creator/planning/plotr/story-document-storage.test.ts | test-counterpart-read-only  |
| `creator/planning/plotr/story-document-validation.ts` | creator/planning/plotr/story-document-validation.ts | same-path-current-contract  |
| `creator/planning/plotr/story-editor-handoff-copy.ts` | creator/planning/plotr/StoryNativeEditorHandoff.tsx<br>creator/planning/plotr/StoryNativeEditorHandoffControl.tsx | renamed-or-consolidated  |
| `creator/planning/plotr/story-editor-handoff-model.ts` | creator/planning/plotr/story-native-editor-handoff.ts | renamed-or-consolidated  |
| `creator/planning/plotr/story-editor-handoff.test.tsx` | creator/planning/plotr/story-native-editor-handoff.test.ts<br>scripts/story-workbench-browser.mjs | test-counterpart-read-only  |
| `creator/planning/plotr/story-editor-handoff.ts` | creator/planning/plotr/story-native-editor-handoff.ts | renamed-or-consolidated  |
| `creator/planning/plotr/story-editor-page-import.ts` | creator/planning/plotr/story-native-editor-pages.ts | confirmed-regression-proposal-authorized R2 |
| `creator/planning/plotr/story-image-batch.test.ts` | creator/planning/plotr/use-story-image-generation.test.tsx<br>creator/planning/plotr/story-image-provider.test.ts | test-counterpart-read-only  |
| `creator/planning/plotr/story-image-batch.ts` | creator/planning/plotr/use-story-image-generation.ts<br>creator/planning/plotr/story-image-provider.ts | renamed-or-consolidated  |
| `creator/planning/plotr/story-image-export-renderer.ts` | creator/planning/plotr/story-image-export-renderer.ts | same-path-current-contract  |
| `creator/planning/plotr/story-image-export.test.ts` | creator/planning/plotr/story-image-export.test.ts | test-counterpart-read-only  |
| `creator/planning/plotr/story-image-export.ts` | creator/planning/plotr/story-image-export.ts | same-path-current-contract  |
| `creator/planning/plotr/story-image-generation-i18n.ts` | creator/planning/plotr/story-image-copy.ts | renamed-or-consolidated  |
| `creator/planning/plotr/story-image-generation.test.ts` | creator/planning/plotr/story-image-generation.test.ts | test-counterpart-read-only  |
| `creator/planning/plotr/story-image-generation.ts` | creator/planning/plotr/story-image-generation.ts | same-path-current-contract  |
| `creator/planning/plotr/story-image-model.ts` | creator/planning/plotr/story-image-model.ts | same-path-current-contract  |
| `creator/planning/plotr/story-image-workflow.test.tsx` | creator/planning/plotr/PlotrStoryAtelierWorkbench.test.tsx<br>creator/planning/plotr/use-story-image-generation.test.tsx<br>scripts/story-image-generation-browser.mjs | test-counterpart-read-only  |
| `creator/planning/plotr/story-motion-and-layered-export.ts` | creator/planning/plotr/story-motion-and-layered-export.ts | same-path-current-contract  |
| `creator/planning/plotr/story-motion-device-handoff.ts` | creator/planning/plotr/story-motion-and-layered-export.ts<br>creator/planning/plotr/story-motion-preview-raster.ts<br>creator/planning/plotr/use-story-motion-handoff.ts | renamed-or-consolidated  |
| `creator/planning/plotr/story-script-assistance.test.tsx` | creator/planning/plotr/story-script-production.test.ts<br>creator/planning/plotr/PlotrStoryAtelierWorkbench.test.tsx | test-counterpart-read-only  |
| `creator/planning/plotr/story-script-assistance.ts` | creator/planning/plotr/story-script-assistance.ts | confirmed-regression-proposal-authorized R5 |
| `creator/planning/plotr/use-story-document-replacement.ts` | creator/planning/plotr/use-story-document-replacement.ts | same-path-current-contract  |
| `creator/planning/plotr/use-story-document.ts` | creator/planning/plotr/use-story-document.ts | same-path-current-contract  |
| `creator/planning/plotr/use-story-image-generation.test.tsx` | creator/planning/plotr/use-story-image-generation.test.tsx | test-counterpart-read-only  |
| `creator/planning/plotr/use-story-image-generation.ts` | creator/planning/plotr/use-story-image-generation.ts | same-path-current-contract  |
| `creator/planning/plotr/use-story-script-assistance.ts` | creator/planning/plotr/use-story-script-assistance.ts | same-path-current-contract  |
| `creator/studio-router/routes/StudioEditorRoute.tsx` | creator/studio-router/routes/StudioEditorRoute.tsx | same-path-current-contract  |
| `docs/engineering/storyboard-production-workflow.md` | docs/engineering/storyboard-production-workflow.md | historical-evidence-replaced  |
| `scripts/storyboard-browser-layout.mjs` | scripts/story-image-export-contrast.mjs<br>scripts/story-workbench-browser.mjs<br>scripts/story-image-export-browser.mjs | historical-evidence-replaced  |
| `scripts/storyboard-image-workflow-browser.mjs` | scripts/story-workbench-browser.mjs<br>scripts/story-image-generation-browser.mjs<br>scripts/motion-dialogue-browser.mjs<br>scripts/story-image-export-browser.mjs | historical-evidence-replaced  |
