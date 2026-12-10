# 배경 장면의 지역 조명

- 상태: `current` — 개발 브랜치의 실제 편집·렌더·캡처 경로에 연결. 운영 배포 및 실제 GPU 화면 검증은 별도다.
- 작성일: 2026-12-09
- 범위: 이전 임시 작업에서 유실된 코드를 복구한 결과가 아니라, 현재 main 구조와 공개 사양을 읽고 다시 구현한 기능이다.

## 연결된 기능

조명 스튜디오의 지역 조명 패널에서 점·스팟·사각 조명을 추가하고 이름, 켜기/끄기, 색, 세기, 월드 좌표를 편집한다. 스팟은 목표 좌표, 범위, 반각, 가장자리 부드러움을 제공한다. 사각 조명은 목표 좌표, 너비·높이·면 회전을 제공한다. 숫자는 입력 중인 draft를 유지하고 확정 때 기존 조명 문서 명령으로 전달한다. 색상은 기존 gesture의 끝에서 history를 확정한다. 캡처·배치·복원·물리 편집 잠금은 조명 스튜디오의 기존 disabled 포트를 따른다.

`lighting.localLights`는 선택 필드다. 필드가 없는 이전 문서는 직렬화 바이트가 유지된다. 새 컷은 지역 조명이 없어도 `[]`를 저장해 나중 컷에서 이전 조명을 상속하지 않는다. 이전 부분 컷의 필드 누락은 계속 상속을 뜻한다. 기존 문서 JSON·프로젝트 저장·컷 적용·통합 undo/redo가 같은 정본 배열을 쓴다.

입력은 최대 16개, 활성 지역 그림자 최대 4개로 제한한다. 위치는 각 축 ±10,000m, 점·스팟 범위는 0.1–1,000m이며 중복 ID, 잘못된 수치·색, 같은 위치를 바라보는 목표, accessor·추가 필드를 거부한다. 배열과 좌표의 getter 또는 사용자 iterator를 실행하지 않는다.

`StudioBg3dLocalLights`가 실제 Three `PointLight`, `SpotLight`, `RectAreaLight`를 만든다. 스팟 목표도 같은 월드 그룹에 연결한다. 지역 그림자 맵은 장치 품질 설정과 1024px 중 작은 값으로 제한하고 장면/장치 그림자 끄기를 따른다. 4개 제한은 지역 조명에 적용되며, 기존 태양 그림자의 품질 정책은 그대로다. 제거 시 소유한 그림자 target을 dispose한다. 사각 조명에 필요한 LTC uniform을 최초 사용 때 초기화한다.

지역 조명 설정과 빈 배열도 동결 캡처 환경 지문에 들어간다. 실제 생산자가 설정 적용을 보고해야 캡처 준비 영수증이 발급된다. 컷 전환, 조명 변경, 생산자 해제는 이전 영수증을 폐기하며, 실제 소유 조명의 세기·좌표·목표·표시값 변조도 검사한다. 기존 원본 캡처와 배치는 같은 장면·영수증을 사용한다.

## 엔진과 출력의 경계

- 현재 활성 지역 조명은 일반 Three WebGL 화면·출력에 연결되어 있다. WebGPU·AR 생산자는 실패 영수증과 오류 안내를 제공하고, Babylon 출력은 `unsupported-scene-feature`로 거부한다. 지원하지 않는 엔진에서 지역 조명을 조용히 빼고 성공 처리하지 않는다.
- Three 사각 조명은 PBR 재질 전용이며 그림자 지원이 없다. 기본/unlit/선화 재질을 PBR로 강제 교체하지 않는다.
- 지역 조명은 장면 광원으로 beauty에 반영한다. 깊이·법선·ID 패스에 화면 효과를 합성하지 않는다.
- 일반 프로젝트 문서에 지역 조명은 보존된다. 현재 별도 GLB 장면 내보내기는 지역 조명을 정본 scene metadata에 보관하며, 새 지역 조명을 GLB 조명 확장으로 재구성하는 경로는 아직 연결하지 않았다.
- 실제 GPU 픽셀, WebGL XR, 1440×900/375×812 화면, 전체 Web 타입검사·빌드·원격 CI는 이 트랙의 단위 테스트로 검증한 범위가 아니다. 통합 담당이 별도로 확인한다.

## 검증

모든 Vitest는 `pnpm_config_verify_deps_before_run=warn node node_modules/vitest/vitest.mjs run … --maxWorkers=1`로 실행했다.

| 실행 묶음 | 결과 | 범위 |
| --- | --- | --- |
| 신규 계약·실제 Three 객체·준비 영수증·UI 4 suites | 25 tests PASS, 17.20초 | 실제 Three 객체와 lifecycle; GPU draw 자체는 미실행 |
| 계약·UI 재실행 + 기존 조명·환경·legacy hash 6 suites | 91 tests PASS, 17.96초 | accessor/iterator 거부 1건 추가 포함 |
| 장면 문서·배경/태양 회귀 2 suites | 62 tests PASS, 5.30초 | 새 컷의 빈 지역 조명 및 이전 배경·태양 동작 |

신규 테스트는 총 26개다. 위 실행 묶음에는 중복 실행이 있으므로 합계를 고유 테스트 수로 쓰지 않는다. 이전 대표 문서 SHA-256 `c286ab40d4c6b78ef26be344debd3535fa00fed6653869f76eb82efb941e983b`를 유지했다. 이전 바이트 fixture에서는 새 컷 snapshot의 선택 필드를 제거하며 해시 기준값은 바꾸지 않았다.

## 공개 사양 근거

- [ABLUR 2.3.8 공식 릴리스 노트](https://ablur.studio/releasenote/?bmode=view&idx=168739350): 점·스팟·사각 조명, 색·세기·범위, 여러 조명 배치와 비활성 기능의 공개 설명. 공개 설명만으로 수치 범위·렌더 수식의 완전한 동일성을 주장하지 않는다.
- [Three PointLight](https://threejs.org/docs/pages/PointLight.html), [SpotLight](https://threejs.org/docs/pages/SpotLight.html): 거리 감쇠, 스팟 목표의 scene 연결, cone과 그림자 동작.
- [Three RectAreaLight](https://threejs.org/docs/pages/RectAreaLight.html), [RectAreaLightUniformsLib](https://threejs.org/docs/pages/RectAreaLightUniformsLib.html): PBR/그림자 제약과 WebGL LTC 초기화.
