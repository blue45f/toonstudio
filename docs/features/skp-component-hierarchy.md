# SKP 컴포넌트 계층과 공유 형상 가져오기

- 상태: `current` — 기능 브랜치 구현, 운영 배포 전
- 기준일: 2026-12-09

## 변경 이유와 실행 경로

기존 가져오기는 설치된 OpenSKP 1.8.0의 `buildScene` 결과를 재질별로 합쳤다. 그 결과 배치마다 월드 좌표로 구운 형상을 내보내 중첩 컴포넌트의 실제 부모·자식 관계가 사라졌다. 이름 목록과 SKP 장면 manifest가 있더라도 GLB 메시 계층을 대신할 수는 없었다.

이제 설치 모듈에 `buildInstancedScene`과 `toInstancedGLB`가 함께 있으면 그 경로를 사용한다. 공유 mesh resource는 한 번만 내보내고 각 배치의 부모 기준 행렬·자식 연결을 유지한다. 두 API가 모두 없는 구형 주입 모듈은 기존 평탄화 경로를 유지한다. 새 API의 파싱 실패를 평탄화 성공으로 바꾸지는 않는다.

OpenSKP의 현재 GLB writer는 이름·행렬·mesh·children만 기록한다. 툰스튜디오는 writer의 노드 개수, 전위 순회 연결, 행렬을 대조한 다음 각 노드의 `extras.toonstudioSkpNodeSource`에 다음 출처를 기록한다.

- 중복 이름·GUID에도 구분되는 배치 경로
- 정의 이름, GUID, 태그
- 원본 숨김 상태와 태그의 숨김 상태
- `dynamic_attributes`와 파서가 노출한 문자열 속성

일반·검증된 모델 소비자가 공유하는 GLTFLoader의 `afterRoot`에서 원본 숨김을 복원한다. 캐시에서 만들어지는 편집 클론은 이 표시 상태를 상속한다. 속성을 기록하는 것만으로 동적 구성요소 수식 실행이 구현됐다고 보지는 않는다.

## 정확성·용량 경계

보고서의 크기는 원본의 `bounds`가 아니라 실제 정점에 부모 변환을 누적해서 계산한다. 큰 위치 오프셋에서도 얇은 형상 정보가 남도록 월드 상세 분석은 Float64로 수행하고, 저장할 공유 로컬 정점은 원래 Float32 버퍼를 유지한다. 숨긴 배치와 그 자식은 표시 크기·표시 형상 통계, 실제 배치 고스트와 접지 경계에서 제외한다. 접지는 정점 버퍼를 복제하는 대신 GLB 루트 부모의 이동으로 적용한다.

계층은 50,000개 노드·128단계, 메타데이터는 8 MiB, 표시 배치는 8,000,000개 정점까지 검사한다. 숨김·미참조 정의도 writer가 인코딩하므로 모든 공유 리소스에 별도로 정점 8,000,000개·인덱스 24,000,000개·기하 버퍼 256 MiB 한도를 적용한다. 이후 기존 GLB 모델 예산도 적용되므로 이 한도가 모든 기기에서 허용된다는 뜻은 아니다. 150,000개 삼각형·450,000개 정점 이하에서는 기존 면 방향·겹침 검사를 실제 월드 정점에 적용한다. 이를 넘으면 해당 상세 검사가 생략됐다는 기존 경고를 기록한다.

순환 계층, 없는 공유 형상, 잘못된 인덱스, 비유한 수, 투영 행렬, 속성 오염 키, 용량 초과를 거부한다. glTF의 TRS로 표현할 수 없는 노드 자체의 shear와 Three의 분해 과정에서 바뀌는 0 배율 축도 다른 형상으로 바꾸지 않고 거부한다. 정상적인 미러·비균일 배율과 부모·자식 변환은 보존하며, 정상 로컬 TRS의 누적으로 생기는 월드 shear는 허용한다.

## 검증

`studio-bg3d-skp-instanced-scene.test.ts`는 설치된 OpenSKP writer로 실제 SKP 바이트를 만들고 가져오기 코어와 실제 Three.js GLTFLoader를 통과시킨다. 중첩 손잡이·문, 반복 배치, 미러·비균일 배율의 월드 경계를 독립적인 기존 flat 변환 결과와 대조한다. 반복 geometry의 공유, 배치 경로 유일성, 원본 OnClick 문자열, 숨긴 배치·태그, 실제 공통 로더의 숨김 복원, 접지, 손상 입력 거부도 확인한다.

저장소 루트에서 다음 명령으로 관련 회귀를 실행한다.

```sh
pnpm exec vitest run apps/web/src/domains/creator/bg3d/studio-bg3d-skp-instanced-scene.test.ts apps/web/src/domains/creator/bg3d/studio-bg3d-skp-conversion-core.test.ts apps/web/src/domains/creator/bg3d/studio-bg3d-skp-glb-scale.test.ts apps/web/src/domains/creator/bg3d/studio-bg3d-skp-import-copy.test.ts --maxWorkers=1
```

## 남은 범위

GLB `extras`의 숨김 표시는 툰스튜디오 소비자 계약이다. 이를 해석하지 않는 외부 glTF 뷰어에서 같은 숨김 상태가 보장되지는 않는다. 대규모 반복 배치는 메모리를 공유하지만 드로 콜이 자동으로 GPU instancing으로 합쳐지는 것은 아니다. SKP 스타일선·느슨한 곡선, 모든 Dynamic Component 수식의 실행, 원본 앱과의 픽셀·조작 비교는 이 변경의 완료 범위에 포함하지 않는다.

## 근거

- [OpenSKP 공식 저장소](https://github.com/iamahsanmehmood/openskp)와 설치된 `openskp@1.8.0`의 `dist/index.d.ts`, `dist/index.mjs`
- [SketchUp OnClick 함수 문서](https://help.sketchup.com/en/sketchup/dynamic-components-onclick-function-examples)
- 구현: `studio-bg3d-skp-conversion-core.ts`, `studio-bg3d-skp-instanced-scene.ts`, `studio-bg3d-skp-node-source.ts`, `studio-bg3d-gltf-loader.ts`
