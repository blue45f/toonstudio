# 3D 장면 심도·블룸·색 보정

상태: `current` — 작업 브랜치의 정본·UI·Three WebGL2 경로 연결. 실제 GPU·전체 타입·운영 반영 검증은 통합 단계 대기.

기록일: 2026-12-09

## 연결 범위

카메라·환경 편집과 전문 작업공간의 **심도·블룸·색 보정** 패널은 같은 `render.effects` 정본을 편집한다. 별도 미리보기 저장소를 만들지 않으며, 최신 장면을 읽는 명령 포트를 통해 실행 취소·다시 실행에 참여한다. 캡처·복원·물리 작업 중에는 UI와 명령 양쪽에서 변경을 막는다. 이전 전문 작업공간의 요약 메시지만 갱신하던 후처리 탭은 이 포트에 연결했다. 포트가 없는 단독 패널은 준비 상태와 비활성 컨트롤을 표시한다.

| 설정 | 정본 단위·범위 | 실제 소비 경로 |
| --- | --- | --- |
| 심도 | 초점면 거리 0.1–1000m, F 값 0.7–64, 최대 반경 0–32px/1080p | 실제 원근 카메라 렌즈·센서·줌·crop과 별도 깊이 텍스처 |
| 블룸 | 선형 밝기 기준 0–10, 세기 0–3, 반경 1–32px/1080p | HDR 밝은 영역 추출, 가로·세로 분리 Gaussian blur |
| 색 보정 | 밝기 −2–2EV, 대비·채도 0–2 | 선형 RGB에서 밝기, 18% 회색 중심 대비, 휘도 기반 채도 |

처리 순서는 **DoF → Bloom → 색 보정 → 기존 tone mapping·출력 색 공간 변환**이다. 현재 canvas viewport와 일반 beauty 캡처가 같은 셰이더 모듈을 사용한다. 다른 Scene과 명시적 render target은 viewport wrapper가 가로채지 않으므로 depth·normal·ID 패스의 색을 후처리하지 않는다.

## 저장·컷·캡처 계약

`render.effects`는 선택 필드다. 기존 문서에는 새 키를 생성하지 않는다. 새 컷은 꺼진 상태를 `effects: null`로 명시하고, 켜진 상태는 전체 설정을 복사한다. 옛 부분 컷에서 이 키가 없으면 기존과 같이 현재 장면 값을 상속한다. 과거 대표 문서 fixture는 새 컷 필드를 제외한 당시 저장 구조로 검사한다.

설정은 장면 생산자가 identity registry에 등록한다. 가져온 모델의 `userData`·GLTF extras는 효과 실행 설정으로 사용하지 않는다. 설정은 동결한 캡처 환경 지문에 포함되고, 실제 viewport 적용·실패·해제 상태는 환경 영수증으로 확인한다. 지원하지 않는 환경을 준비 완료로 게시하지 않는다.

beauty 캡처는 효과가 적용된 `rgba`와 효과 전 표시색 `unprocessedRgba`를 별도로 반환한다. 두 배열의 크기·형식과 모든 alpha byte가 같은지 검증하고 소유 복사본을 만든다. 선화·톤 계산, Live Ink 선화, 판 분리, 배치 LT는 원본을 사용하고 beauty PNG는 효과 후 픽셀을 사용한다. 6패스의 flat/shadow 등 데이터용 color 캡처에는 효과를 적용하지 않는다. 활성 효과의 출력 실패를 화면 복사나 CPU 합성 그림으로 바꾸지 않는다.

## 반투명 표면과 자원 수명

DoF의 깊이는 beauty target의 depth buffer를 그대로 쓰지 않는다. BLEND 재질은 `depthWrite=false`일 수 있으므로, 색상 재질을 변경하지 않는 별도의 기하 패스가 alpha coverage를 반영해 첫 표면 깊이를 제출한다. 일반 표준 재질은 map alpha·alphaMap·opacity와 기존 cutoff, side·displacement·clipping을 보존하고, 등록 MToon 본체는 기존 전용 기하 factory를 사용한다. OPAQUE 재질의 무시되는 texture alpha를 새 구멍으로 만들지 않는다. 사용자 셰이더나 지원하지 않는 투명 기하의 깊이는 추정하지 않고 DoF를 명시적으로 거부한다.

따라서 원본 이미지와 GLB의 BLEND 재질은 그대로이며, DoF를 위해 캐시나 편집 clone의 alphaTest·depthWrite를 덮어쓰지 않는다. 이 동작은 이미지 가져오기 파이프라인 자체를 구현했다는 뜻은 아니다. 해당 트랙에서 만든 표준 재질도 동일 경계를 소비한다.

viewport·capture의 render target, scissor, viewport, clear state, XR 상태와 임시 기하 재질은 실패해도 복원한다. 깊이 전용 draw는 그림자 업데이트를 하지 않는다. 캡처는 이미 제출한 두 GPU readback을 모두 배수한 뒤 target·material을 해제하며, 화면 패스의 공유 geometry는 해제하지 않는다. 효과를 끄거나 장면이 해제되면 wrapper의 자기 소유권을 확인하고 자원을 반납한다.

## 현재 제한과 검증 범위

- WebGL2와 `EXT_color_buffer_float`를 지원하는 일반 화면·단일 캡처가 대상이다. 최대 4,194,304픽셀과 장치 texture 크기를 모두 검사한다.
- 활성 효과가 있는 WebGPU·Babylon·XR·타일 출력은 지원하지 않는다. 로그·역방향 depth renderer도 거부한다. DoF만 원근 카메라를 요구하며, 직교 카메라에서 블룸·색 보정은 사용할 수 있다.
- DoF는 얇은 렌즈 CoC와 24개 주변 표본을 사용하는 화면 공간 근사다. 반투명 겹침의 여러 깊이층, 가려진 배경 복원, 물리적 조리개 모양, 전경 실루엣 확장은 구현하지 않았다. 강한 흐림에는 표본 무늬나 경계 오차가 남을 수 있다.
- 출력 alpha를 그대로 유지하므로 완전히 투명한 영역으로 번짐을 확장하지 않는다. 블룸과 DoF가 투명 배경의 실루엣을 넓혀 주지는 않는다.
- 공개 기능 설명을 바탕으로 사양을 재구성했다. 손실된 이전 구현의 바이트 복구, 타 제품의 내부 셰이더 복제나 수치상 완전 일치를 주장하지 않는다.
- 관련 10 suites / 112 tests와 후속 기존 출력·문서 회귀 7 suites / 135 tests가 단일 worker로 통과했다. 두 그룹에 중복 suite가 있으므로 합계를 고유 테스트 수로 보고하지 않는다. 이 중 WebGL 검증은 실제 Three 카메라·ShaderMaterial·target과 IO mock을 사용한다. 실제 픽셀 품질, PC 1440×900·모바일 375×812 UI, 네이티브 GPU, 전체 타입·빌드·원격 CI와 운영 배포는 이 단위 검증만으로 통과한 것으로 보고하지 않는다.

## 근거

- [공개 핵심 기능 가이드](https://ablur.studio/core-features): 밝기·색·블룸과 F 값·초점 거리 조절의 사용자 기능 범위.
- [NVIDIA GPU Gems 3, Chapter 28](https://developer.nvidia.com/gpugems/gpugems3/part-iv-image-effects/chapter-28-practical-post-process-depth-field): 얇은 렌즈와 CoC, 단일 화면 깊이 기반 DoF의 한계. 본 구현의 수치 fixture는 50mm, 센서 높이 24mm, F2, 초점 5m, 1080px에서 CoC 반경 계수 5.681818…px를 고정한다. NVIDIA의 전체 알고리즘을 그대로 재현한 구현은 아니다.
- [Three OutputPass](https://threejs.org/docs/pages/OutputPass.html), [DepthTexture](https://threejs.org/docs/pages/DepthTexture.html): 마지막 tone mapping·색 공간 전환과 기하 깊이 저장 경계.
