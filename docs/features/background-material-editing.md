# 배경 모델의 공유 재질과 표면 편집

- 상태: `migration` — 소스와 관련 회귀 검증을 통합하는 단계다. 운영 반영이나 공개 제품의 전 기능 동등성을 뜻하지 않는다.
- 기준일: 2026-12-09
- 범위: `/studio/bg3d`의 모델 탭, 검증된 GLB 원본, Three 모델 인스턴스, 장면 정본과 기존 명령 히스토리

## 공개 동작 근거

[공식 재질 가이드](https://ablur.studio/guide/?bmode=view&idx=162465850)는 선택 물체의 재질 목록, 화면에서 재질 선택, 공유 재질 변경, 이미지·색상·UV 조절, 표면 칠하기와 선택 표면의 독립 재질화를 설명한다. [2.4.2 변경 기록](https://ablur.studio/releasenote/?bmode=view&idx=172142651)은 추출·칠하기 명칭과 개인 재질 보관함을 설명한다. 해당 기록을 현재 최신 버전이라고 단정하지 않는다. 이전 [가이드 주소](https://ablur.studio/guide/?bmode=view&idx=39599253)는 조사 시 게시물을 제공하지 않아 추가 동작의 근거로 사용하지 않았다.

공개 설명을 동작 기준으로 삼았으며, 원본 앱 코드나 유료 자산을 이 저장소로 복사하지 않았다.

## 실제 연결

| 기능 | 현재 구현과 연결 |
| --- | --- |
| 모델·그룹 재질 목록 | `StudioBg3dGlbTexturePaintMount`가 모델 탭에 `StudioBg3dMaterialPanel`을 렌더한다. `useStudioBg3dMaterialEditor`는 현재 정본과 검증된 원본 캐시를 읽고 선택 그룹의 자손까지 실제 메시 슬롯을 나열한다. |
| 화면에서 추출·칠하기 | `StudioBg3dEditorSceneGraph` → `StudioBg3dCustomModelMesh`의 실제 클릭을 사용한다. 가장 가까운 물체 소유자, 모든 부모의 표시 상태, 메시 경로와 `face.materialIndex`를 확인한다. |
| 선택 물체 전체 교체 | 추출한 재질 또는 개인 재질을 선택 모델의 모든 실제 슬롯에 적용한다. 그룹·컴포넌트의 자손도 포함한다. 선택 밖의 표면은 그대로 두고, 잠긴 대상이나 호환되지 않는 UV가 하나라도 있으면 전체 명령을 거부한다. |
| 공유 편집 | 원본 파일 SHA-256과 실제 GLTF material index가 같은 표면에 같은 정의를 적용한다. GLTF 인덱스가 없는 런타임 자료에서는 원본 `Material` 객체 참조의 결정적 순서를 사용한다. 파일명·재질명·Three UUID는 공유 판정에 사용하지 않는다. |
| 기존 물체 재질 유지 | 물체 전체 override가 있는 모델은 파일 해시·정본 노드 ID·원본 재질 인덱스로 별도 인스턴스 재질을 식별한다. 추출·고유화가 기존 색과 PBR 값을 원본으로 되돌리지 않는다. |
| 선택 표면 고유화 | 선택한 메시의 선택 슬롯에만 장면 내부 고유 ID를 배정한다. 다른 슬롯과 연결 복제 물체의 슬롯을 일괄 교체하지 않는다. 이후 같은 고유 ID를 칠한 표면은 다시 공유 편집한다. |
| 값·텍스처 편집 | 색상 합성 방식과 강도, 지원 재질의 반사·발광, 투명 재질의 불투명도, 양면·와이어프레임, 이미지 교체, UV 크기·오프셋·회전이 실제 렌더 재질에 적용된다. 입력 초안은 적용 버튼에서 한 번 커밋한다. |
| 저장·재열기·실행 취소 | 선택 필드 `materialEditing`과 모델의 `materialSlots`를 기존 정본에 저장한다. `commitStudioBg3dMaterialEdit`는 기존 명령 히스토리와 canonical replacement를 사용한다. 미사용 레거시 장면에는 새 키를 만들지 않는다. |
| 실제 Three 렌더 | `useStudioBg3dModelSurfaceMaterials`가 물체 override → 누락 텍스처 처리 → 표면 재질 → 기존 텍스처 페인트 → 선화 순서로 설치하고 역순으로 해제한다. 표면 준비가 완료된 뒤에만 모델 준비 상태를 알린다. |
| GLB 내보내기 | `studio-bg3d-scene-glb-graph.ts`가 뷰포트와 같은 재질 적용 함수를 사용한다. 지원 속성을 GLB의 실제 재질·UV에 구워 저장한다. 편집용 공유 ID와 장면 명령 히스토리를 GLB에서 재구성한다는 의미는 아니다. 편집 관계를 보존하는 형식은 장면 정본이다. |
| 개인 재질함 | `StudioBg3dMaterialPanel` 안의 `StudioBg3dPersonalMaterialsPanel`이 현재 표면 저장, 목록, 이름 변경, 제거, 선택 모델 전체 적용에 연결된다. `useStudioBg3dPersonalMaterials`는 계정·세션·선택 왕복·revision·renderer·작업 잠금을 확인한다. 보관함은 사용자 의도 시점에 지연 로드한다. |

## 데이터와 원본 소유권

`contracts/studio-bg3d-material-editing.ts`와 `studio-bg3d-material-slots.ts`가 원본 해시, 재질 키, ID, 슬롯 연결, 수치 범위와 이미지 입력을 검증한다. 장면 정본의 기존 strict parser가 알 수 없는 키와 손실되는 정규화 결과를 거부한다. 이미지에는 외부 URL을 저장하지 않는다.

표면 재질 변경은 대상 전체의 원본, 잠금과 부모 잠금, UV 채널, 정점 색상, 지원 셰이더를 먼저 확인한다. 실제 렌더 적용도 모든 새 재질과 텍스처를 준비한 뒤에만 메시를 교체한다. 실패 시 임시 자원을 해제하고 일부 표면만 설치하지 않는다. 캐시 원본의 재질, geometry, 텍스처, `Source.version`을 수정하거나 소유하지 않은 원본 자원을 해제하지 않는다.

재질 이미지는 1개당 128 KiB 이하, 가로·세로 각각 2,048px 이하의 PNG·JPEG·WebP이며 실제 디코딩 크기를 확인한다. 공유 정의는 256개, 물체당 명시적 슬롯 연결은 2,048개로 제한한다. 전체 문서의 기존 320 KiB 한도가 먼저 걸릴 수 있으므로 한도 초과는 커밋 전에 거부한다.

다른 물체에 칠한 원본 재질의 GLB는 마지막 원본 물체를 삭제해도 의존 첨부 파일로 유지한다. 사용 중인 원본의 보관함 삭제는 저장소 삭제 전에 중단한다. 원본 메시를 바꾸는 인플레이스 최적화와 기존 면 재편집은 재질 슬롯 관계를 안전하게 다시 연결할 수 없는 경우 작업 전에 거부한다.

## 개인 재질의 보관과 다른 프로젝트 적용

개인 재질은 같은 브라우저의 같은 계정에서 프로젝트를 바꾸어 사용한다. 구조화된 재질·UV·이미지와 원본 해시·권리는 기존 SQLite authority의 `materials-manifest-v1`에, 원본 GLB는 기존 OPFS CAS에 둔다. 메모리나 localStorage로 조용히 대체하여 영구 저장 완료를 표시하지 않는다. 현재 제한은 이 브라우저의 보관함 전체 128개 항목, canonical JSON 8 MiB이며, 한 장면에 적용할 때는 기존 256개 정의·320 KiB 문서 예산이 별도로 적용된다.

원본 모델을 재질함에서 분리하여 삭제하는 기능은 제공하지 않는다. 원본의 검증된 모델 manifest와 이용 권리가 함께 보존된다. 배포 자산의 원본을 아직 개인 모델 보관함에 저장하지 않았다면 기존 `sourceReceipt` 가져오기 경로로 보관한다. 현재 원본의 해시·권리·출처 제한을 다시 확인하며, 서비스 안에서만 허용된 재질을 파일로 내보낼 권한을 새로 만들지 않는다.

원본 모델 보관과 개인 재질 저장은 기존 저장소의 두 명령이다. 원본 보관까지 성공하고 개인 재질 저장이 실패하면, 다른 창이 채택했을 수 있는 원본 모델을 자동 삭제하지 않고 보관함에 남았다고 안내한다. 이 경우 개인 재질과 장면 표면은 추가·변경하지 않는다.

재질 저장과 모델 삭제는 같은 라이브러리 잠금 아래에서 서로의 manifest를 다시 읽는다. 개인 재질함에서 참조하는 모델의 삭제는 **“개인 재질함에서 먼저 제거”**라는 이유와 함께 중단한다. 가져오기 실패 보상도 해당 원본을 재질함이 채택했으면 지우지 않는다. 재질함에서 한 항목을 제거할 때는 재질함의 참조만 갱신하며, 원본 모델·다른 계정의 보관 항목·다른 장면의 CAS owner는 유지한다. 장면에 이미 적용한 재질도 이 제거 동작의 영향을 받지 않는다.

다른 프로젝트에 적용할 때 `studio-bg3d-material-library-runtime.ts`는 실제 원본 바이트를 기존 admission과 GLTF 로더로 준비하고 모든 대상 슬롯을 검사한다. 저장한 사용자 이미지도 먼저 해독해 크기를 확인한다. 원본 모델을 화면에 새로 배치하지 않고 재질 의존 첨부 파일로 추가하며, 대상 프로젝트의 새 `local:` 재질 ID로 한 번만 커밋한다. 다른 프로젝트에서 사용하던 ID나 이름을 공유 판정에 사용하지 않는다. 실행 취소는 적용 전 정본으로 돌아가고 다시 실행에 필요한 원본 캐시는 유지한다. 준비·검증·history 게시가 실패하면 우리 작업이 준비한 캐시와 binding만 정리한다.

같은 원본이 배포 ID와 sourceReceipt 복사본 ID로 이미 장면에 있으면, 해시·권리뿐 아니라 같은 출처 origin 또는 확인된 parent 관계와 파일 내보내기 제한까지 대조하여 기존 첨부 연결을 재사용한다. 같은 파일명이나 같은 바이트만으로 다른 출처의 권한을 합치지 않는다. 후속 목록 새로고침 실패나 게시 직후 취소는 이미 성공한 저장·장면 적용을 실패한 것처럼 표시하지 않는다.

개인 재질함은 기기 간 동기화·다른 브라우저로 전달·외부 재질 파일 포맷 가져오기를 뜻하지 않는다. 계정별 목록과 작업 소유 경계를 제공하며, 공유 브라우저의 로컬 데이터를 암호화하는 별도 보안 저장소로 주장하지 않는다.

## 출력 정책과 남은 차이

| 항목 | 현재 경계 |
| --- | --- |
| 일반 beauty 색상 출력 | 실제 뷰포트 메시의 편집 재질을 사용한다. 재질 변화는 모델 준비 상태를 거쳐 캡처에 전달된다. |
| 깊이·노멀·6패스 | 표준 재질의 map·alphaMap·불투명도·양면·와이어프레임을 실제 기하 패스로 전달한다. 연속 alpha의 beauty는 유지하고 깊이·노멀·그림자는 `max(alphaTest, 1/255)`의 첫 가시 표면을 사용한다. WebGL 6패스의 밑색·그림자도 같은 이미지 피복을 따른다. 사용자 셰이더, alphaHash, 비표준 블렌딩·물리 투과 등 미표현 속성은 계속 명시 오류로 중단한다. |
| GLB 표현 한계 | 기존 내보내기 계약에 따라 와이어프레임, BLEND와 alpha cutoff의 혼합 및 표현 불가능한 텍스처 변환은 실패한다. 별도 오류 없이 속성을 버리지 않는다. |
| Babylon artifact | 새 표면 재질 정의를 아직 소비하지 않으므로 지원하지 않는 artifact로 거부한다. Three WebGL/WebGPU 경로의 구현을 Babylon의 동등 구현으로 보고하지 않는다. |
| 특수 셰이더 | MToon, 사용자 `onBeforeCompile` 셰이더와 비표준 재질을 지원한다고 주장하지 않는다. 비동기 CC0 전체 override의 표면 추출도 현재 제외한다. |
| 개인 재질 보관함 | 같은 브라우저·계정의 프로젝트 사이에서 실제 모델 원본을 보존해 사용한다. 외부 재질 파일 포맷, 기기 간 동기화와 원본 모델의 독립 삭제는 지원하지 않는다. |
| 원본 형식 | 실제 GLB의 메시/재질 슬롯이 기준이다. SKP 변환 보존은 별도 가져오기 구현과 통합 검증이 필요하다. |
| 실환경 검증 | 후속 [이미지 캐릭터 검증](background-image-characters.md)에서 Chromium 158·WebGL2·ANGLE SwiftShader의 실제 픽셀, alpha hole과 그림자를 확인했다. 하드웨어 GPU·WebGPU 픽셀, 통합 데스크톱·모바일 접근성, CI·배포는 별도 게이트다. |

## 회귀 검증 범위

- `studio-bg3d-material-editing-plan.test.ts`: 해시/원본 참조 기반 공유, 선택 표면 고유화, 그룹·부모 잠금, 문서 왕복, 원본 의존성, 잘못된 슬롯·이미지·UV 입력과 레거시 바이트.
- `studio-bg3d-material-instance.test.ts`: 기존 물체 override 보존, 원본 재질과 독립 인스턴스의 분리, 공유 변경과 삭제 후 보존.
- `studio-bg3d-material-application.test.ts`: 실제 Three 메시 적용, 원본 비변경, UV 행렬, 자원 정리, 실제 hit와 기하 패스 선택적 제한.
- `studio-bg3d-material-editor-controller.test.ts`: 실제 GLB 캐시, live runtime authority, 한 명령 커밋, undo/redo, revision·세션·backend 경계.
- `useStudioBg3dMaterialEditor.test.tsx`, `useStudioBg3dModelSurfaceMaterials.test.tsx`, `StudioBg3dMaterialPanel.test.tsx`: 실제 컨트롤러 연결, 추출·칠하기, 입력 초안, 비동기 이미지 경쟁, 준비 상태, 44px 컨트롤과 번역.
- `studio-bg3d-material-glb.test.ts`: 실제 내보낸 binary를 검증하고 GLTF 로더로 다시 열어 재질 값 비교, 미표현 속성 및 stale binding 실패.
- `studio-bg3d-material-library-repository.test.ts`: 실제 SQLite WASM·CAS codec, 원본 권리 대조, 계정별 목록, 삭제와 저장 경쟁, import compensation, owner 유지, 쓰기 실패와 strict schema. 파일 시스템은 명시적인 메모리 테스트 seam이므로 브라우저 OPFS 영속성 증거와 구분한다.
- `studio-bg3d-material-library-runtime.test.ts`: 다른 실제 GLB를 가진 장면에 원본 admission·Three 재질·GLB 그래프·정본 재열기·undo/redo 연결, 새 공유 ID, 잠금·history 실패와 자원 소유권.
- `studio-bg3d-material-library-source.test.ts`: 원본 복사 경계에서 기존 sourceReceipt 전달, 권리 변경·제한 상승 거부, 후속 저장 실패 시 다른 장면이 채택할 수 있는 원본 보존. 배포 카탈로그 원격 접근 자체의 실환경 검증은 아니다.
- `useStudioBg3dPersonalMaterials.test.tsx`, `StudioBg3dPersonalMaterialsPanel.test.tsx`: 실제 패널 명령, 계정·세션·선택 왕복·revision·잠금·취소 경계, 지연 로드, 이름 초안, 44px 버튼과 한국어·영어 UI. 브라우저 실제 화면과 접근성 게이트는 통합 단계에서 별도 실행한다.
- 기존 장면 runtime·삭제·GLB 그래프·인플레이스 교체·면 재편집 회귀는 각 연결 경계를 함께 검증한다.

검증 횟수와 커밋 SHA는 실제 실행 결과에 따라 통합 보고에서 기록한다.
