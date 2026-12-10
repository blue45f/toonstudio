# 3D 배경 고정점 돌리 줌

상태: `current` · 기준일: 2026-12-09

## 현재 제공하는 동작

3D 배경 편집기의 카메라 탐색 패널과 Pro 구도·렌즈 패널에 **고정점 돌리 줌**을 연결했다. 기존 화각 프리셋에 더해, 보이는 물체의 실제 표면을 누른 채 위아래로 움직여 화각과 카메라 거리를 연속으로 바꾼다. 선택한 표면점의 화면 위치와 해당 깊이 평면의 크기를 유지하면서 앞뒤 배경의 원근이 달라진다.

공개 기능 비교 기준은 [ABLUR Studio 2.6.1 릴리스 안내](https://www.ablur.studio/releasenote/?bmode=view&idx=176151988)의 고정점 돌리 줌이다. 이 문서는 ToonStudio의 구현 범위와 검증을 설명하며, ABLUR의 내부 구현 또는 모든 입력 장치에서의 동일 동작을 확인했다는 뜻은 아니다.

### 사용 순서

1. Three 기반 단일 원근 뷰에서 **고정점 돌리 줌**을 누른다.
2. 도형 또는 가져온 모델의 보이는 면을 누른 채 위아래로 드래그한다. 위로 움직이면 화각이 넓어지고 카메라가 가까워진다. 아래로 움직이면 화각이 좁아지고 카메라가 멀어진다.
3. 포인터를 놓으면 변경을 하나의 카메라 명령으로 확정한다. 중간에 오래 멈춰도 여러 실행 취소 항목으로 나누지 않는다.
4. **Esc** 또는 **돌리 줌 취소**를 누르면 같은 소유자의 미확정 카메라를 시작 상태로 되돌린다.

키보드에서는 도구를 켠 뒤 **Enter** 또는 **화면 중앙을 고정점으로 선택**으로 중앙 표면을 선택한다. **↑/↓**는 화각을 2°씩, **Shift+↑/↓**는 0.25°씩 조절한다. **Enter** 또는 **돌리 줌 적용**으로 확정한다. 실행 버튼에 포커스가 남아 있어도 이 키를 처리하며, 텍스트 입력이나 중첩 편집기의 예약 키는 유지한다. 터치와 펜도 동일한 포인터 경로를 사용하고 모든 버튼은 최소 44×44 CSS px이다. 안내는 한국어·영어 번역에 등록했다.

빈 하늘, 클리핑된 면, 보이지 않는 객체를 누르면 고정점이 없다는 안내를 표시하고 선택 대기 상태를 유지한다. 임의의 바닥 평면을 고정점으로 대신 사용하지 않는다. 두 번째 손가락, 포인터 취소·캡처 상실, 창 포커스 상실, 입력 호스트 해제는 드래그를 취소한다.

## 카메라 계산과 저장

`studio-bg3d-dolly-zoom.ts`는 카메라 위치 P, 단위 시선 F, 기존 궤도 거리 D, 선택점 Q의 깊이 d = dot(Q−P, F)를 사용한다. 기존 화각 a에서 새 화각 b로 바꿀 때 비율 r = tan(a/2) / tan(b/2)로 계산하고, P′ = P + F·d·(1−r), T′ = T + F·(d−D)·(1−r)로 위치와 시선 대상을 함께 이동한다. 새 궤도 거리는 rD, 선택점 깊이는 rd가 된다. 화면 중앙에서 벗어난 점도 시선 방향을 바꾸지 않아 화면의 같은 곳에 남는다.

기존 카메라의 roll/up, zoom, lensShift와 2점 투시 잠금을 보존한다. 화각은 기존 편집 계약인 10°~120° 안에서 조절하며 근거리 클리핑·최소 궤도 거리·좌표 예산을 넘는 미리보기는 적용하지 않는다. 마지막 유효한 구도를 유지하고 범위 안내를 표시한다.

`StudioBg3dDollyZoomController`는 드래그 동안 뷰포트에만 미리보기를 적용한다. 정본 문서와 명령 이력은 확정할 때 기존 `commitCameraLensView`를 통해 한 번 변경한다. 도형·모델의 실제 메시 교차점은 기존 section surface picker를 재사용하며 모델의 하위 메시와 월드 변환을 반영한다.

## 작업 간 경계

소유권은 정본 revision, 문서·도형·모델 배열, 모달 세션, 뷰포트 API, 실제 카메라 객체와 마지막 미리보기 뷰를 함께 확인한다. 새 카메라나 세션을 다른 작업이 소유하면 이전 작업의 취소가 이를 덮어쓰지 않는다. 반면 같은 카메라를 소유한 상태에서 캡처 등 권한만 잠기면 취소 시 원래 뷰로 복원한다. 미리보기 계속 허용 조건과 취소 복원 소유권 조건을 분리했다.

돌리 줌 활성 중에는 일반 OrbitControls와 객체·공유 캐릭터 TransformControls, 카메라 탐색, 장면 캡처·삽입, 클립보드·스마트 배치 및 편집 준비 상태를 잠근다. 재질 편집·개인 재질 적용·Facing·SKP 조작·inplace 도구·모델 가져오기와 삭제는 이벤트 시점의 동기 `isActive()`를 확인한다. GLB·도형 페인트는 모드 진입, 패널 변경, 포인터 입력, 획 게시 시점에서 같은 경계를 확인한다.

누락 텍스처 재연결·원본 재조회는 대기 중 작업 수를 동기로 노출하여 돌리 시작과 서로 배제한다. 비동기 응답 뒤에도 잠금을 확인하고, 게시할 수 없어진 새 텍스처는 폐기한다. 저품질 재열기와 2D 복귀는 돌리 미리보기를 먼저 취소한다. 뷰포트 교체도 기존 카메라를 기억하기 전에 취소하므로 미확정 카메라가 다음 뷰포트에 복원되지 않는다.

## 소스와 검증 범위

핵심 모듈은 `apps/web/src/domains/creator/bg3d/` 아래에 있다.

| 책임 | 파일 |
| --- | --- |
| 카메라 수식과 화각 변환 | `studio-bg3d-dolly-zoom.ts` |
| 미리보기·확정·취소·소유권 | `studio-bg3d-dolly-zoom-controller.ts` |
| 포인터·키보드·중단 정리 | `studio-bg3d-dolly-zoom-input.ts` |
| 실제 Three surface picking | `StudioBg3dDollyZoomPointer.tsx` |
| 편집기 수명과 뷰포트 교체 | `useStudioBg3dDollyZoom.ts` |
| 사용자 컨트롤과 번역 | `StudioBg3dDollyZoomControls.tsx`, `studio-bg3d-dolly-zoom-i18n.ts` |

대응 테스트는 실제 Three `PerspectiveCamera`·`OrbitControls`에 화각을 적용하여 고정점과 같은 깊이 평면의 투영을 검증한다. 실제 명령 이력 어댑터로 한 번 확정·undo/redo를 확인하고 DOM 입력 및 React 호스트 테스트로 터치, 키보드, 미스, 권한 상실, 세션 교체와 뷰포트 교체를 검사한다. 재질/Facing·SKP·모델 가져오기/삭제·페인트·누락 텍스처·리소스 복구 회귀는 미확정 미리보기와 충돌하는 변경이 정본에 먼저 게시되지 않는지 확인한다.

현재 검증은 순수 계산·Three 카메라·DOM·React·명령 이력 수준이다. 전체 편집기의 실제 WebGL 실행, 실물 모바일/펜 장치, WebGPU·XR의 성공 근거로 확대하지 않는다. 최종 실행한 테스트와 정상 커밋 훅 결과는 통합 검증 문서에 기록한다.

2026-12-09 구현 검증에서는 핵심·변경 경계 15 suites / 102 tests가 통과했고, 탐색 이력과의 동기 배제 보완 뒤 관련 5 suites / 19 tests가 통과했다. 두 실행의 중복과 추가된 hook 회귀를 반영하면 19 suites / 116 tests다. 변경 TypeScript/TSX 38파일에 저장소의 typed ESLint 설정을 적용해 오류·경고 0개를 확인했다. 전체 앱 typecheck나 브라우저 WebGL 통과로 대체하지 않는다.

핵심 회귀를 다시 실행하려면 저장소 루트에서 기존 설치 의존성을 사용한다. 아래 명령은 로컬 테스트이며 원격 저장소나 배포를 변경하지 않는다.

```bash
pnpm_config_verify_deps_before_run=warn NODE_OPTIONS=--max-old-space-size=1536 \
node node_modules/vitest/vitest.mjs run \
  apps/web/src/domains/creator/bg3d/studio-bg3d-dolly-zoom.test.ts \
  apps/web/src/domains/creator/bg3d/studio-bg3d-dolly-zoom-controller.test.ts \
  apps/web/src/domains/creator/bg3d/studio-bg3d-dolly-zoom-input.test.ts \
  apps/web/src/domains/creator/bg3d/StudioBg3dDollyZoomControls.test.tsx \
  apps/web/src/domains/creator/bg3d/useStudioBg3dDollyZoom.test.tsx \
  apps/web/src/domains/creator/bg3d/studio-bg3d-missing-texture-host.test.tsx \
  apps/web/src/domains/creator/bg3d/useStudioBg3dPrimitivePaintHost.test.tsx \
  apps/web/src/domains/creator/bg3d/useStudioBg3dGlbTexturePaintHost.test.tsx \
  apps/web/src/domains/creator/bg3d/studio-bg3d-resource-recovery-host.test.tsx \
  apps/web/src/domains/creator/bg3d/studio-bg3d-editor-model-import-actions.delete.test.ts \
  apps/web/src/domains/creator/bg3d/studio-bg3d-material-editor-controller.test.ts \
  apps/web/src/domains/creator/bg3d/studio-bg3d-skp-interaction-command.test.ts \
  apps/web/src/domains/creator/bg3d/StudioBg3dSectionPointer.test.tsx \
  apps/web/src/domains/creator/bg3d/studio-bg3d-lens-composition.test.ts \
  apps/web/src/domains/creator/bg3d/StudioBg3dCameraNavigationPanel.test.tsx \
  apps/web/src/domains/creator/bg3d/studio-bg3d-camera-navigation-controller.test.ts \
  apps/web/src/domains/creator/bg3d/studio-bg3d-camera-navigation-shot-scope.test.ts \
  apps/web/src/domains/creator/bg3d/studio-bg3d-camera-navigation-input.test.ts \
  apps/web/src/domains/creator/bg3d/StudioBg3dCameraNavigationBridge.test.tsx \
  --maxWorkers=1
```

## 제한과 후속 확인

- 단일 원근 Three 카메라에서 제공한다. 정사영, Quad view, XR 세션에서는 실행하지 않는다.
- 배경 장면의 도형·가져온 모델을 대상으로 한다. 별도 공유 캐릭터 표면은 배경 객체 맵에 포함되어야 선택할 수 있다.
- 기하학 표면 교차와 재질 visibility/opacity, section clipping을 적용한다. 알파 텍스처의 투명 픽셀을 GPU로 판정하는 화면 픽셀 선택은 제공하지 않는다.
- 고정점 깊이 평면의 크기를 유지한다. 깊이가 다른 물체의 투영 크기는 돌리 줌 원근 효과에 따라 달라진다.
- 드래그 도중 외부에서 정본이나 카메라를 교체하면 해당 새 소유권을 우선하여 드래그를 종료한다.
