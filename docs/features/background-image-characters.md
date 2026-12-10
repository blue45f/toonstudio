# 배경 장면의 이미지 캐릭터와 카메라 방향

- 상태: `migration` — 소스와 관련 검증을 통합 중이다. 운영 반영이나 공개 제품 전체 기능의 동등성을 뜻하지 않는다.
- 기준일: 2026-12-09
- 범위: 배경 모델 보관함의 이미지 가져오기, 실제 Three 표시·캡처, 장면 정본·히스토리, 표준 GLB 출력

## 가져오기와 저장 경로

`StudioBg3dAssetLibraryPanelWithPresets`의 기존 로컬 가져오기 영역에 `StudioBg3dImageCharacterPanel`을 연결했다. PNG·JPEG·정지 WebP, 이미지의 키, 투명 여백 제거, 고정·세운 카메라 방향·화면 방향을 선택한다. 입력은 각 변 4,096px 이하, 파일 16MiB 이하다. APNG·애니메이션 WebP·전부 투명한 이미지·잘못된 헤더·범위 밖 치수는 장면 변경 전에 거부한다.

`studio-bg3d-image-character-import.ts`는 헤더를 먼저 검사하고 브라우저의 ICC·EXIF 변환을 적용한 뒤 WebGL2로 straight-alpha RGBA8을 읽는다. Canvas 2D의 premultiply 왕복으로 alpha=1의 RGB가 손실되지 않는다. 사용한 bitmap·texture·framebuffer·context는 작업 후 정리한다.

`studio-bg3d-image-character-asset.ts`는 alpha가 0보다 큰 픽셀의 경계를 찾고, 네 정점의 실제 미터 치수와 발 중심을 가진 평면을 만든다. UV 방향과 PNG 원본 RGBA를 GLB 안에 기록한다. 외부 이미지 URL에 의존하지 않는다. 재질은 `KHR_materials_unlit`, 양면, 연속 `BLEND`를 사용한다. 표시 재질의 alphaTest·depthWrite를 기하 출력 때문에 바꾸지 않는다.

생성 파일은 기존 `onImportFiles` → 검증·staging → CAS/모델 보관함 → 실제 장면 배치 경로로 들어간다. 별도 저장소나 다운로드만 하는 경로를 만들지 않았다. 위쪽 이용 권리 입력, 현재 문서·계정·작업 권한, AbortSignal을 유지한다. 비동기 변환 도중 문서·계정·권리·잠금이 바뀌거나 사용자가 취소하면 이전 결과를 새 장면에 적용하지 않는다. 기존 저장 단계 이후 취소된 파일의 보관함 정책도 유지한다.

검증된 이미지 판은 새 첨부 파일에만 `authored-metres`를 부여하고 기존 정규화 배율을 상쇄한다. 가져오기·반복 배치·세션 폴백 모두 같은 방향 기본값과 접지를 적용한다. 평면 Z=0 예외는 명시된 이미지 metadata와 실제 단일 quad 정점을 함께 검증한 경우에만 배치 고스트에 작은 두께를 준다. 실제 geometry와 X/Y 치수는 수정하지 않는다. 일반 퇴화 모델의 차단은 유지한다.

## 방향·정본·실제 렌더

| 경계 | 구현 |
| --- | --- |
| 편집 UI | 모델 탭의 `StudioBg3dModelFacingPanel`에서 선택 모델 또는 그룹 자손을 함께 변경한다. 44px 컨트롤과 한국어·영어 문구를 사용한다. |
| 저장·undo | 선택 필드 `billboard: upright 또는 camera`를 strict parser·runtime organization·기존 명령 히스토리로 왕복한다. 고정 방향은 키를 제거하며 이전 장면에는 기본 필드를 추가하지 않는다. 잠금·세션 오류는 명령 전에 거부한다. |
| 실제 표시 | `StudioBg3dCustomModelMesh`가 실제 clone과 선택 표시를 `StudioBg3dModelFacing`으로 감싼다. 정본 transform을 읽는 바깥 group과 자식 오브젝트 계층은 유지한다. |
| 세운 방향 | 월드 Y를 유지하고 카메라를 향한다. 평행 카메라는 카메라 전방을, 원근 카메라는 위치를 사용한다. 수직 관찰·반사 배율의 경계도 처리한다. |
| 화면 방향 | 카메라 평면과 나란하게 표시한다. 부모의 비균일 배율을 보정하면서 월드 치수와 이미지 발 기준점을 유지한다. |
| 캡처 | WebGL·WebGPU의 실제 동기 draw 범위에서 캡처 카메라를 적용한다. 임시 타일·고정 컷 카메라를 사용하고 GPU fence를 기다리기 전에 이전 표시 행렬을 복원한다. 중첩 6패스도 역순 복원한다. |
| 자원 소유권 | 캐시 원본·geometry·texture는 빌보드 때문에 수정하지 않는다. 등록 해제 시 표시 행렬과 자동 갱신 상태를 돌려놓는다. 임시 기하·그림자 재질만 해제한다. |

## 투명도와 출력

표준 Basic·Lambert·Phong·Standard·Toon 재질은 `studio-bg3d-alpha-geometry.ts`와 WebGPU node helper로 map, alphaMap, opacity, side, wireframe, displacement와 clipping을 전달한다. 깊이·노멀은 가장 앞의 가시 표면을 사용한다. 투명·MASK의 cutoff는 `max(source.alphaTest, 1/255)`이며 불투명 재질은 색상 텍스처의 alpha를 구멍으로 해석하지 않는다. WebGPU의 경계 비교 차이는 Float32 cutoff를 맞춰 처리한다.

표시용 연속 BLEND와 기하 출력을 분리한다. 그림자는 `studio-bg3d-alpha-shadows.ts`가 소유한 depth/distance 재질을 사용하며 현재 재질 슬롯의 alpha를 따른다. 기존 사용자 그림자 재질을 덮어쓰지 않는다. 6패스는 밑색 alpha와 그림자 피복을 유지하고 양면 BLEND 렌더가 내부적으로 갱신하는 `Material.version`만 작화 변경 판정에서 제외한다. 실제 opacity·alphaTest·side·map 연결·텍스처 업로드·변환 변경은 계속 거부한다. 등록된 MToon은 기존 전용 기하 경로를 유지한다.

GLB는 현재 저장 카메라의 방향을 표준 노드 transform에 고정해서 내보낸다. 외부 GLB 뷰어에서 카메라 추적 동작까지 재현한다고 주장하지 않는다. 단일 이미지의 실제 quad·PNG·BLEND·UV·발 기준점과 재가져오기용 metadata를 보존한다. 편집 방향과 undo 관계를 보존하는 형식은 장면 정본이다.

다음 제한은 명시적으로 남아 있다.

- 비균일 모델/부모 배율의 보정 행렬이 GLB TRS로 표현되지 않는 경우 `billboard-nonuniform-parent-shear`로 거부한다. 모든 축의 배율을 같게 하거나 고정 방향으로 내보낼 수 있다. 화면 표시 자체의 비균일 배율 보정은 지원한다.
- 사용자 shader/onBeforeCompile, alphaHash, 가산 블렌딩·물리 투과 및 6패스의 변위 등 미표현 경로를 지원한다고 보고하지 않는다. Babylon artifact의 표면 편집·카메라 추적도 차단한다.
- DoF는 공통 alpha-aware factory를 별도 DepthTexture 제출에 사용하는 효과 구현과 통합한다. 이 문서의 독립 이미지 검증 결과를 통합 DoF 픽셀 결과로 간주하지 않는다.
- 절단면·선택 출력과 결합할 때는 선택 가시성 → 캡처 billboard → 절단면 cap → 기하/효과 → draw → 역순 복원이 필요하다. 최종 통합 게이트에서 별도로 확인한다.

## 검증 근거

`e2e/fixtures/studio-bg3d-image-character-probe.ts`는 실제 이미지 디코더, GLTFLoader, WebGLRenderer, 제품 캡처 어댑터와 shader를 호출한다. CPU mock으로 픽셀을 생성하지 않는다. `e2e/run-studio-bg3d-image-character-probe.mjs`는 필요한 fixture만 메모리에 묶고 loopback HTTP로 실행한다. 앱 전체 빌드·public 복사·브라우저 설치·외부 업로드를 하지 않는다.

```sh
PLAYWRIGHT_EXECUTABLE_PATH=/tmp/chromium \
STUDIO_BG3D_IMAGE_PROBE_REPORT=/tmp/bg3d-image-character-probe-report.json \
node e2e/run-studio-bg3d-image-character-probe.mjs
```

이 환경의 Chromium 158·ANGLE SwiftShader·WebGL2에서 실제 실행한 결과는 다음과 같다. 하드웨어 GPU 증거는 아니다.

| 검사 | 실제 결과 |
| --- | --- |
| PNG 디코딩 | 원본 400 RGBA 바이트 차이 0 |
| JPEG·정지 WebP | 실제 codec 디코딩·치수·불투명 alpha 확인 |
| alpha=1 | `[37,149,229,1]` 원색 보존 |
| alpha=128 | `[230,30,10,128]` 원색 보존 |
| 투명 구멍 | beauty `[0,0,0,0]`, depth `1`, normal alpha `0`, 6패스 밑색 alpha `0` |
| 실제 그림자 | 가린 픽셀 밝기 `71`, 이미지 구멍으로 통과한 픽셀 `215` |
| 카메라 범위 | 캡처 카메라로 출력하고 일반·중첩 6패스 뒤 기존 뷰포트 방향 복원 |
| 선택 객체 출력 통합 | 선택만 출력할 때 뒤쪽 바닥이 beauty·depth·6패스에서 제외되며, 선택 제외에서 이미지 그림자도 제거됨 |
| 타일과 그림자 복원 | 64×64 전체 출력과 64×32 타일 두 장의 RGBA 차이 0, 원본 shadow target과 갱신 플래그 보존 |
| 브라우저 오류 | console error·pageerror 0 |

통합 실행의 [JSON 보고서](../evidence/background-authoring/image-and-object-scope-webgl.json)를 함께 보관한다.

설치된 Mac Chrome 등의 하드웨어 환경은 `PLAYWRIGHT_CHANNEL=chrome STUDIO_BG3D_REQUIRE_NATIVE_GPU=1 node e2e/run-studio-bg3d-image-character-probe.mjs`로 실행할 수 있다. 이 옵션은 확인되지 않은 장치와 소프트웨어 GPU를 성공으로 처리하지 않는다.

단위 회귀는 실제 GLB 읽기·이미지 PNG 바이트·metric gate·원본 소유권·그룹 명령 undo/redo·레거시 필드·권리/취소 경쟁·GLB 방향/실패 정책·기하 자원 복원을 검증한다. 데스크톱/모바일 통합 UI, 하드웨어 WebGL·WebGPU 픽셀, 전체 타입·번들·CI·운영 배포는 별도 통합 결과가 필요하다.
