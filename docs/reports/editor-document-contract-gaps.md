# 에디터 대지·컷·SVG 재편집의 문서 계약 공백

- 상태: `migration` — 기존 편집·저장 경로를 재사용하기 위한 조사 기록.
- 연결·확장 계획과 수락 시나리오의 상태: `target` — 구현·검증 완료 주장이 아니다.
- 기준일: 2026-12-10.
- 조사 기준 소스: `de10ab412485d9c0288087f84f0973e5f0daca63`.
- 범위: 9종 대지 프리셋, 네이티브 클리핑 컷, 삽입 SVG의 말풍선·캐릭터 재편집 원본.

**이 문서의 후속 연결 코드는 아직 구현하지 않았다. 원본 서비스 로그인 후 실제 편집 동작 대조를 기다리는 상태다.** REA 공개 랜딩·로그인 모달 관찰과 인증 후 에디터 기능 확인은 구분한다. 아래 `current`는 ToonStudio 소스의 현재 계약이며 원본 서비스와의 기능 동등성 확인이 아니다.

## 1. 대지 프리셋과 실제 페이지 리사이즈

### current — UI·문서 계약

현재 동선은 말풍선 도구의 [StudioBubbleToolPopoverBody][bubble-entry] → [StudioSmartBubbleCharacterPanel][smart-panel] → `editableCut` 탭이다.
`artboardPreset`, `customWidthPx`, `customHeightPx`는 패널 로컬 상태이며 크기 적용 콜백은 없다. 현재 9종 규격은 [ED_ARTBOARD_PRESETS][smart-engine]에 정의되어 있다.

| 프리셋 | 소스에 정의된 폭×높이(px) |
| --- | --- |
| Webtoon | 700×2000 |
| Naver | 690×2000 |
| Kakao | 720×2000 |
| A4 / A3 / A2 | 595×842 / 842×1191 / 1191×1684 |
| SocialMedia / Presentation | 1080×1080 / 1920×1080 |
| Custom | 기본 800×2400, 입력 폭 100–4000·높이 100–30000 |

이 표는 현 소스의 카탈로그 값이다. 원본 서비스나 각 플랫폼의 최신 공식 규격을 검증한 표가 아니다.
실제 [PageState][page-state]에는 `canvasH`만 있고 페이지별 폭 필드가 없다. [STUDIO_CANVAS_WIDTH][canvas-width]는 **720px 고정**이며 [CRDT 페이지 속성][page-payload]도 `canvasH`만 허용한다.

### migration — 재사용 경로

배경 도구 `bgFill`은 [StudioSceneToolPopoverBody][scene-entry]에서 [StudioCanvasResizer][canvas-resizer]를 이미 실제 원고 명령에 연결한다. [Host의 현재 명령][host]은 다음과 같다.

- `setCanvasH` → `updateActivePage({ canvasH })` → `commitPages`.
- `applyMagicResizePreset` → `presetCanvasSize(preset, CANVAS_W)` → `computeMagicResize`.
- 마지막 결과는 `commit(nextElements, { canvasH })`로 요소와 높이를 한 undo 항목에 넣는다.
- [studio-magic-resize][magic-resize]의 `reposition`·`scaleToFit` 순수 함수를 재사용할 수 있다.

### target — 연결 범위와 실제 차단 조건

1. 9종 값을 `MagicResizePreset.aspectW/aspectH`로 연결하면 현재 원고의 **비율**을 변경할 수 있다.
2. 이 경로의 1920×1080 선택 결과는 720×405다. 표시된 절대 해상도 구현으로 보고하면 안 된다.
3. 정확한 가변 폭은 PageState·프로젝트·autosave·CRDT·stage·좌표 변환·삽입·export 계약 확장이 필요하다.
4. 새 적용 콜백은 실제 커밋 수락을 `boolean` 또는 `Promise<boolean>`으로 반환해야 한다.
5. 현재 `setCanvasH`와 `applyMagicResizePreset`의 공개 타입은 `void`라 거절 결과를 UI가 알 수 없다.

| 차단/제약 | 현재 근거와 연결 시 처리 |
| --- | --- |
| 높이 상한 차이 | [UI 높이 클램프][canvas-size]는 360–6000, [문서 저장][project-file] 상한은 100000이다. |
| 맞춤 비율 초과 | 100×30000을 720px 폭으로 환산하면 216000이다. [커밋 admission][page-admission]은 거절한다. |
| 무음 축소 | 맞춤 높이를 `setCanvasH`에 바로 넘기면 6000까지 잘릴 수 있다. 실제 적용 크기와 거절을 알려야 한다. |
| 잠금·마스터 | 페이지 변경 게이트와 커밋 authority를 거쳐야 한다. 마스터에는 페이지 높이 적용을 하지 않는다. |
| 재배치 범위 | 기존 함수는 꼬리 고정점·꼬리 길이·애니메이션 키프레임·마스터·사용자 가이드를 모두 변환하지 않는다. |

마지막 제한은 [리사이즈 모듈][magic-resize]에 명시되어 있다.
잠긴 요소를 포함한 전체 재배치는 개별 요소 잠금 정책도 함께 확인해야 한다.

## 2. 컷 테두리를 네이티브 클리핑 프레임으로 연결

### current — 이미지와 네이티브 컷의 차이

`buildSmartEditorCutAsset`은 현재 [SVG 삽입 입력][smart-insertion]을 생성한다. 이 SVG는 `addCatalogElement`에서 일반 `ImageEl`이 되며, 네이티브 컷 마스크는 생성하지 않는다.
실제 컷 추가는 [runStudioAddFrame][frame-insert], 사선 컷은 [planStudioDiagonalSplitFrames][frame-plan]을 쓴다. 기존 명령은 `FrameEl`, 컷 폴더, 필요한 `canvasH` 변경을 원고에 함께 적용한다.

[FrameEl][element-model]은 bbox와 로컬 좌표 배열 `points`를 보존한다. [StudioFramePanel][primitive-nodes]은 이 좌표로 배경·테두리를 그린다.
[문서 렌더 레이어][document-layer]는 [studioFrameClip][frame-clip]으로 자식 콘텐츠를 자르며, [SVG export][svg-elements]도 같은 로컬 다각형을 polygon clip으로 직렬화한다.

### migration — 재사용 가능한 기하·삽입 경로

1. [buildEdEditableCutSvgPath][smart-engine]로 현재 둥근 코너 경로를 만든다.
2. [sampleBubblePathDataToPolygon][path-sampler]으로 `M/L/H/V/A/Q/C` 경로를 결정적으로 샘플링한다.
3. [buildFrameElFromPolygonStroke][frame-builder]로 자기교차·최소 면적·정점 수를 검사하고 로컬 좌표로 변환한다.
4. [createFrameFolderGroupForNewFrame][frame-folder]과 함께 프레임·폴더·높이 변경 계획을 만든다.
5. 최신 원고에 한 번 커밋하고 수락된 경우에만 선택과 완료 상태를 갱신한다.

위 프레임 빌더는 순수 함수가 있으나 조사 시 실제 편집 UI 호출은 확인하지 못했다. 샘플링은 곡선을 직선 조각으로 근사한다. 원래 꼭짓점별 반경 재편집에는 원본 파라미터 보존이 추가로 필요하다.

### target — 실제 차단 조건

**현재 클라이언트와 서버 CRDT 모두 `points.length === 8`만 허용한다.** 즉 4정점 사선 컷은 허용하지만, 둥근 경로의 다수 정점 샘플은 그대로 공유 원고에 넣을 수 없다.

- 클라이언트: [validateStudioCrdtSceneElementPayload][scene-schema]의 `points` 검사.
- 서버: [studio-crdt-root-schema][server-schema]의 동일한 8수치 검사.
- 공통 렌더 clip은 [frame-clip][frame-clip]에서 짝수 좌표 6–8192개를 허용한다.
- CRDT 장면 요소는 전체 16KiB 상한도 받는다. 좌표 수와 바이트 제한을 함께 검증해야 한다.

렌더 지원만으로 공유 저장 완료를 선언하지 않는다. 일반 다각형을 연결하려면 두 검증 경계와 왕복 테스트를 함께 확장해야 한다.

컷 폴더와 특정 프레임 클립은 별도 계약이다. [planBindSelectionToFrameFolder][frame-folder]는 그룹과 `noClip: false`를 설정하지만 특정 `frameClipId`를 부여하지 않는다.
기본 대상은 [containingPanel][element-geometry]의 중심점·bbox 판정이다. 명시적으로 묶을 때는 `frameClipId`를 사용하며, 누락·중복 대상은 다른 컷으로 자동 재연결하지 않는다.
`frameClipId`는 렌더 클립이지 편집 권한이 아니다. 기존 그림을 묶는 변경에는 요소·그룹 잠금도 적용한다.

## 3. 삽입 SVG의 말풍선·캐릭터 원본 재편집

### current — 저장되는 정보

[StudioSmartEditorAsset][smart-insertion]은 `{ svg, width, height, label }`만 갖는다. [말풍선 도구][bubble-entry] → [Host의 addCatalogElement][host] → `createCanvasImageElement`에서 SVG data URL을 `ImageEl.src`에 넣는다. 생성 파라미터를 저장하는 필드는 현재 없다.

재사용할 생성 상태와 UI는 이미 존재한다.

- [EdProceduralBubbleParams][smart-engine]: 형태·감정·크기·외곽선·꼬리 값.
- [EdSmartCharacterState][smart-engine]: 방향·머리/몸통 각도·소스 반전·16파츠 preset/color.
- [StudioSmartCharacterComposer][character-composer]: `state/onChange`를 받아 저장 상태를 다시 표시할 수 있다.
- [buildSmartCharacterSvgAsset][character-svg]: 현재 파라미터를 자체 SVG 도형으로 출력한다.

### migration — 재편집 원본과 출력 분리

[ImageEl][element-model]의 `bg3dScene`·`vrmScene`은 표시용 `src`와 정본 원본을 분리하는 기존 패턴이다. [StudioInspectorSceneEditActions][scene-edit]는 선택 이미지의 원본을 해당 편집기에 다시 전달한다. 맞춤 SVG도 이 구조와 Inspector 선택 게이트를 재사용할 수 있다.

목표 계약은 종류·schema 버전·생성기 버전·유한한 파라미터를 가진 명시적 원본이다. 단일 말풍선·합집합 구성별 파라미터/offset·모듈 캐릭터를 구분하고 SVG 주석에서 역추정하지 않는다.
재생성할 때 같은 요소의 출력과 원본을 한 커밋으로 바꾸며, 배치·크기·회전·외부 반전·폴더·클립은 보존한다. 이 원본 계약은 제안이며 현재 구현된 타입이 아니다.

### target — 저장·협업의 실제 차단 조건

| 경계 | 현재 동작 | 필요한 연결 |
| --- | --- | --- |
| 프로젝트·autosave | 일반 요소 필드를 보존하지만 새 원본 검증은 없다. | 종류·버전·범위·크기 parser를 저장/복구 경계에 둔다. |
| 로컬 이미지 CRDT | 기본적으로 topology reference다. | 새 원본이 자동 동기화된다고 가정하지 않는다. |
| 팀 소재 admission | 허용된 descriptor 키만 추출한다. | 승인 목록·schema·hydration을 함께 연결한다. |
| 이미지 CRDT | reference의 허용 edit keys만 전송한다. | 클라이언트·서버 검증과 projection을 맞춘다. |
| 불변 팀 원본 | 같은 ID의 `src` 교체를 거절한다. | 승인된 새 원본 버전 발행 경로가 필요하다. |

저장 경계 근거는 [프로젝트 parser][project-file], [autosave serializer][autosave], [studioElementToCrdtSceneElement][page-bridge]다.
[createStudioWorkAssetInitialImageDescriptor][asset-admission]는 `STUDIO_WORK_ASSET_REFERENCE_EDIT_KEYS`만 복사한다.
[공유 소재 계약][asset-contract]은 strict schema이며 **descriptor 전체 상한은 2KiB**다. 새 필드를 ImageEl에만 추가하면 팀 소재 설명에는 보존되지 않는다.
16파츠·합집합 전체 상태는 실제 직렬화 크기를 확인하고, 초과하면 별도 원본 참조 계약이 필요하다.

**`work-asset://` 원본은 같은 ID에서 새 SVG `src`로 교체할 수 없다.** [studioWorkAssetSourceReplacementReason][asset-guard]은 단일 patch를, `studioWorkAssetSourceTransitionReason`은 전체 배열 커밋을 보호한다.
[Host의 patchEl][host]과 [커밋 경계][commit-authority] 모두 이를 사용하므로 다른 쓰기 경로로 우회하지 않는다.
새 버전 발행 계약을 연결하기 전에는 해당 요소의 재편집 불가 이유를 표시해야 한다.

## 4. 공통 authority와 최소 수락 시나리오

### migration — 기존 쓰기 경계

[LiveCanvasBridge][canvas-bridge]의 `readPages`는 [View][editor-view]에서 최신 history ref를 읽는다. 새 계획은 렌더 시점 `pages` 사본 대신 이 정본에서 계산하고 `commit`/`commitPages`의 boolean 결과를 소비한다.
[커밋 경계][commit-authority]는 저장·검토 잠금·담당 범위·CRDT admission·history/journal을 처리한다.
[Inspector 정책][inspector-policy]의 페이지/선택 게이트와 요소·그룹 잠금은 UI에도 반영한다.
지연 import·합집합 계산에는 [mutation ticket][mutation-authority]과 대상 페이지·요소·runtime 변경 검사를 적용한다.

### target — 수락 시나리오, 모두 미실행

| 기능 | 최소 수락 시나리오 |
| --- | --- |
| 대지 | 프리셋 적용 후 실제 크기·요소 배치를 확인하고 한 번의 undo로 함께 복원한다. |
| 대지 | 비율 적용과 절대 해상도를 구분하며, 상한·잠금·마스터 거절 시 문서와 성공 표시가 바뀌지 않는다. |
| 네이티브 컷 | 둥근 다각형을 클라이언트·서버 CRDT와 프로젝트 파일로 왕복하고 좌표가 보존된다. |
| 네이티브 컷 | 화면·SVG export가 같은 콘텐츠를 자르고 프레임·폴더·높이를 한 번에 undo한다. |
| 네이티브 컷 | 잘못된 명시 클립, 자기교차·과다 좌표·payload 초과가 무변경으로 거절된다. |
| SVG 재편집 | 저장·재열기 후 말풍선/합집합/16파츠 상태가 복원되고 같은 요소 ID와 배치가 유지된다. |
| SVG 재편집 | 계정·문서·페이지·선택 변경 또는 편집 중 원본 변경 뒤 늦은 결과를 적용하지 않는다. |
| SVG 재편집 | 팀 소재 admission/복구에서 원본이 사라지지 않고 불변 source 교체 제한을 준수한다. |

이 기록은 소스 읽기 조사다. 후속 코드·원본 UI 대조·브라우저·출력 검증 완료를 의미하지 않는다.

[smart-panel]: ../../apps/web/src/domains/creator/lettering/StudioSmartBubbleCharacterPanel.tsx
[bubble-entry]: ../../apps/web/src/domains/creator/lettering/StudioBubbleToolPopoverBody.tsx
[smart-engine]: ../../apps/web/src/domains/creator/lettering/studio-smart-editor-magic-suite.ts
[page-state]: ../../apps/web/src/domains/creator/studio-page-state.ts
[canvas-width]: ../../apps/web/src/domains/creator/canvas/studio-canvas-constants.ts
[page-payload]: ../../apps/web/src/domains/creator/live/studio-crdt-page-payload.ts
[scene-entry]: ../../apps/web/src/domains/creator/StudioSceneToolPopoverBody.tsx
[canvas-resizer]: ../../apps/web/src/domains/creator/canvas/StudioCanvasResizer.tsx
[host]: ../../apps/web/src/domains/creator/StudioCuttoonEditorHost.tsx
[magic-resize]: ../../apps/web/src/domains/creator/studio-magic-resize.ts
[canvas-size]: ../../apps/web/src/domains/creator/canvas/studio-canvas-size.ts
[project-file]: ../../apps/web/src/domains/creator/studio-project-file.ts
[page-admission]: ../../apps/web/src/domains/creator/page/studio-page-set-commit-admission.ts
[smart-insertion]: ../../apps/web/src/domains/creator/lettering/studio-smart-editor-insertion.ts
[frame-insert]: ../../apps/web/src/domains/creator/studio-cuttoon-edit/studio-host-wave6-content-insert-helpers.ts
[frame-plan]: ../../apps/web/src/domains/creator/studio-cuttoon-edit/studio-host-canvas-element-helpers.ts
[element-model]: ../../apps/web/src/domains/creator/studio-element-model.ts
[primitive-nodes]: ../../apps/web/src/domains/creator/StudioKonvaPrimitiveNodes.tsx
[document-layer]: ../../apps/web/src/domains/creator/canvas/StudioCanvasViewportDocumentLayer.tsx
[frame-clip]: ../../packages/studio-project-model/src/frame-clip.ts
[svg-elements]: ../../apps/web/src/domains/creator/export/studio-svg-export-elements.ts
[path-sampler]: ../../apps/web/src/domains/creator/lettering/studio-bubble-custom-shape.ts
[frame-builder]: ../../apps/web/src/domains/creator/comic/studio-frame-polygon-author.ts
[frame-folder]: ../../apps/web/src/domains/creator/studio-frame-folder.ts
[scene-schema]: ../../apps/web/src/domains/creator/live/studio-crdt-scene-schema.ts
[server-schema]: ../../apps/api/src/modules/creator/studio-crdt-root-schema.ts
[element-geometry]: ../../apps/web/src/domains/creator/studio-element-geometry.ts
[character-composer]: ../../apps/web/src/domains/creator/lettering/StudioSmartCharacterComposer.tsx
[character-svg]: ../../apps/web/src/domains/creator/lettering/studio-smart-character-svg.ts
[scene-edit]: ../../apps/web/src/domains/creator/studio-cuttoon-editor/StudioInspectorSceneEditActions.tsx
[autosave]: ../../apps/web/src/domains/creator/studio-autosave.ts
[page-bridge]: ../../apps/web/src/domains/creator/live/studio-crdt-page-bridge.ts
[asset-admission]: ../../apps/web/src/domains/creator/studio-work-asset-admission.ts
[asset-contract]: ../../packages/contracts/src/studio-work-asset-contract.ts
[asset-guard]: ../../apps/web/src/domains/creator/studio-work-asset-edit-guard.ts
[commit-authority]: ../../apps/web/src/domains/creator/studio-cuttoon-editor/studio-deferred-stroke-commit.ts
[canvas-bridge]: ../../apps/web/src/domains/creator/studio-cuttoon-editor/studio-live-canvas-bridge-context.ts
[editor-view]: ../../apps/web/src/domains/creator/studio-cuttoon-editor/StudioCuttoonEditorView.tsx
[inspector-policy]: ../../apps/web/src/domains/creator/studio-inspector-interaction-policy.ts
[mutation-authority]: ../../apps/web/src/domains/creator/studio-cuttoon-editor/runtime/useStudioMutationAuthorityRuntime.ts
